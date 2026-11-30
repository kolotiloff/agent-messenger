package supervisor

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

func TestTaskMetadataAcrossLocalBroker(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the fake CLI is a shell script")
	}
	for _, split := range []bool{false, true} {
		name := "single"
		if split {
			name = "split"
		}
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			host, _ := netComputer(t, ctx, "host")
			member, _ := netComputer(t, ctx, "member")
			if split {
				for _, sup := range []*Supervisor{host, member} {
					if err := sup.store.Close(); err != nil {
						t.Fatal(err)
					}
					path := filepath.Join(sup.root, dbName)
					if err := core.ActivateProjectStorage(ctx, path); err != nil {
						t.Fatal(err)
					}
					sup.store = mustStore(t, sup.root)
					st := sup.store
					t.Cleanup(func() { st.Close() })
					if !st.UsesProjectStorage() {
						t.Fatal("project storage was not activated")
					}
				}
			}
			if err := host.server.Enable(broker.ScopeLocal, freeLocalPort(t)); err != nil {
				t.Fatal(err)
			}
			invite, err := host.server.Invite(host.server.Status().Host.Addresses[0])
			if err != nil {
				t.Fatal(err)
			}
			if err := member.server.Connect(ctx, invite.Code, "Fixture member"); err != nil {
				t.Fatal(err)
			}
			host.server.ReportPresence(ctx)
			member.server.ReportPresence(ctx)
			host.server.ReportPresence(ctx)
			member.server.ReportPresence(ctx)
			round := func(sup *Supervisor) {
				t.Helper()
				sup.round(t, 0)
				sup.networkRound(ctx)
				if problem := sup.networkProblem(); problem != "" {
					t.Fatal(problem)
				}
			}
			round(host)
			round(member)

			origin, observer := host, member
			if split {
				origin, observer = member, host
			}
			nOrigin, ok := origin.server.Network()
			if !ok {
				t.Fatal("origin is not in the network")
			}
			nObserver, ok := observer.server.Network()
			if !ok {
				t.Fatal("observer is not in the network")
			}
			id := finishMetadataFixture(t, ctx, origin)
			before, err := origin.store.TaskByID(id)
			if err != nil || before.State != "done" || before.SessionID == "" {
				t.Fatalf("finished task without session: %+v, %v", before, err)
			}
			originalFeed, err := origin.store.TaskFeed(id)
			if err != nil {
				t.Fatal(err)
			}
			round(origin)
			round(observer)
			shared := func() core.NetTask {
				t.Helper()
				view, err := observer.store.WindowView("Game", "")
				if err != nil || len(view.Shared) != 1 || view.Shared[0].Peer != nOrigin.Self || len(view.Shared[0].Tasks) != 1 {
					t.Fatalf("observer view: %+v, %v", view.Shared, err)
				}
				return view.Shared[0].Tasks[0]
			}
			edit := func(op, action, title string) core.TaskEdit {
				t.Helper()
				current := shared()
				if current.ID != id || current.Edit == nil {
					t.Fatalf("missing capability: %+v", current)
				}
				r := core.TaskEdit{ID: op, Peer: nOrigin.Self, Task: id, Action: action, Title: title}
				if action == "rename" {
					r.Version, r.Previous = current.Edit.Title, current.Title
				} else {
					r.Version, r.FinishedAt = current.Edit.Archive, current.FinishedAt
				}
				return r
			}
			status := func(op, want string) {
				t.Helper()
				got, err := observer.TaskEditStatus(op)
				if err != nil || got.State != want {
					t.Fatalf("%s: got %+v, %v; want %s", op, got, err, want)
				}
			}
			queue := func(r core.TaskEdit) core.NetOutgoing {
				t.Helper()
				got, err := observer.RequestTaskEdit(r)
				if err != nil || got.State != "pending" {
					t.Fatalf("request: %+v, %v", got, err)
				}
				messages, err := observer.store.NetPending(nObserver.BrokerID, 10)
				if err != nil || len(messages) != 1 {
					t.Fatalf("outbox: %+v, %v", messages, err)
				}
				return messages[0]
			}
			originTask := func() core.Task {
				t.Helper()
				current, err := origin.store.TaskByID(id)
				if err != nil || current.ID != id || current.SessionID != before.SessionID {
					t.Fatalf("task lost its identity or session: %+v, %v", current, err)
				}
				return current
			}

			r := edit("rename", "rename", "New title")
			message := queue(r)
			notices := func(want string) {
				t.Helper()
				got, err := observer.TaskEditNotices()
				if err != nil {
					t.Fatal(err)
				}
				if want == "" {
					if len(got) != 0 {
						t.Fatalf("expected no notices: %+v", got)
					}
				} else if len(got) != 1 || got[0].ID != r.ID || got[0].State != want || got[0].Title != before.Title {
					t.Fatalf("expected notice %s: %+v", want, got)
				}
			}
			notices("pending")
			round(observer)
			// The origin's client is not exchanging messages yet. The
			// broker is up and the observer must keep the old title.
			status(r.ID, "pending")
			if originTask().Title != before.Title || shared().Title != before.Title {
				t.Fatal("a queued edit changed a title")
			}
			// A capability downgrade makes the result unknown temporarily.
			advertised := shared()
			withoutEdit := advertised
			withoutEdit.Edit = nil
			if err := observer.store.SetNetTasks([]core.NetPeerTasks{{Peer: nOrigin.Self, Tasks: []core.NetTask{withoutEdit}}}); err != nil {
				t.Fatal(err)
			}
			notices("unknown")
			ack := func(state string) {
				if err := observer.AcknowledgeTaskEdit(r.ID, state); err != nil {
					t.Fatal(err)
				}
			}
			ack("unknown")
			notices("")
			if err := observer.store.SetNetTasks([]core.NetPeerTasks{{Peer: nOrigin.Self, Tasks: []core.NetTask{advertised}}}); err != nil {
				t.Fatal(err)
			}
			notices("pending")
			round(origin)
			round(observer)
			status(r.ID, "committed")
			ack("unknown") // A late dismissal cannot dismiss a newer outcome.
			notices("committed")
			ack("committed")
			notices("")
			if originTask().Title != r.Title || shared().Title != r.Title {
				t.Fatal("committed title missing on one side")
			}
			round(origin) // acknowledge the request before replaying it
			if err := observer.server.Send(ctx, nObserver, nOrigin.Self, message.OpID, message.Body); err != nil {
				t.Fatal(err)
			}
			beforeReplay := originTask()
			round(origin)
			round(observer)
			if got := originTask(); got.Version != beforeReplay.Version {
				t.Fatalf("replay changed the task revision: %d -> %d", beforeReplay.Version, got.Version)
			}
			if got, err := observer.RequestTaskEdit(r); err != nil || got.State != "committed" {
				t.Fatalf("local retry: %+v, %v", got, err)
			}
			r.Title = "Different request"
			if _, err := observer.RequestTaskEdit(r); !errors.Is(err, core.ErrRejected) {
				t.Fatalf("reused operation ID with different arguments: %v", err)
			}

			stale := edit("stale", "rename", "Stale title")
			queue(stale)
			for _, change := range [][2]string{{"New title", "Local title"}, {"Local title", "New title"}} {
				if err := origin.RenameTask(id, change[0], change[1]); err != nil {
					t.Fatal(err)
				}
			}
			round(observer)
			round(origin)
			round(observer)
			status(stale.ID, "refused")
			if originTask().Title != "New title" {
				t.Fatal("stale rename overwrote a newer revision")
			}

			staleArchive := edit("stale-archive", "archive", "")
			queue(staleArchive)
			if err := origin.SetTaskArchive(id, "archive", 0); err != nil {
				t.Fatal(err)
			}
			if err := origin.SetTaskArchive(id, "restore", 1); err != nil {
				t.Fatal(err)
			}
			round(observer)
			round(origin)
			round(observer)
			status(staleArchive.ID, "refused")
			if archived, v := originTask().Archive(); archived || v != 2 {
				t.Fatalf("stale archive changed the origin: archived=%v version=%d", archived, v)
			}

			for _, action := range []string{"archive", "restore"} {
				r := edit(action, action, "")
				queue(r)
				round(observer)
				round(origin)
				round(observer)
				status(r.ID, "committed")
				archived, version := originTask().Archive()
				if want := action == "archive"; archived != want || shared().Archived != want || version != r.Version+1 {
					t.Fatalf("%s: origin archived=%v version=%d, observer=%+v", action, archived, version, shared())
				}
			}

			hidden, _, err := origin.store.StartTask(core.StartTaskRequest{Project: "Game", OpID: "hidden", Provider: "codex", Text: "Unshared task"})
			if err != nil {
				t.Fatal(err)
			}
			// Bypass submission to check that the source itself enforces
			// scope even for a request from an authenticated peer.
			raw, err := json.Marshal(map[string]any{"kind": "task_edit_request", "task": hidden, "op_id": "private", "event": "rename",
				"title": "Unauthorized title", "text": "Unshared task"})
			if err != nil {
				t.Fatal(err)
			}
			if err := observer.server.Send(ctx, nObserver, nOrigin.Self, "task.edit.private", raw); err != nil {
				t.Fatal(err)
			}
			round(origin)
			if got, err := origin.store.TaskByID(hidden); err != nil || got.Title != "Unshared task" {
				t.Fatalf("unpublished task was changed: %+v, %v", got, err)
			}

			r = edit("remove", "remove", "")
			if _, err := observer.RequestTaskEdit(r); !errors.Is(err, core.ErrRejected) {
				t.Fatalf("remote removal accepted: %v", err)
			}
			legacy := shared()
			legacy.Edit = nil
			if err := observer.store.SetNetTasks([]core.NetPeerTasks{{Peer: nOrigin.Self, Tasks: []core.NetTask{legacy}}}); err != nil {
				t.Fatal(err)
			}
			if _, err := observer.RequestTaskEdit(core.TaskEdit{ID: "old", Peer: nOrigin.Self, Task: id, Action: "rename", Previous: legacy.Title, Title: "Unsupported"}); !errors.Is(err, core.ErrRejected) {
				t.Fatalf("edit sent to a computer without capability: %v", err)
			}
			feed, err := origin.store.TaskFeed(id)
			if err != nil || feed.Task.ID != id || feed.Task.Title != "New title" || !reflect.DeepEqual(originalFeed.Items, feed.Items) {
				t.Fatalf("unexpected conversation changes: %+v, %v", feed, err)
			}
			stats, err := origin.store.UsageStats(time.Now().Add(-time.Hour), time.Local, "")
			if err != nil || len(stats.Recent) != 1 || stats.Recent[0].ID != id || stats.Recent[0].Title != "New title" {
				t.Fatalf("statistics did not pick up rename: %+v, %v", stats.Recent, err)
			}

			mirrored, _, err := origin.store.StartTask(core.StartTaskRequest{
				Project: "Game", OpID: "fixture-mirror-metadata", Computer: nObserver.Self, Provider: "codex", Text: "Origin with executor",
			})
			if err != nil {
				t.Fatal(err)
			}
			round(origin)
			round(observer)
			view, err := observer.store.WindowView("Game", "")
			if err != nil || len(view.MirrorEdits) != 1 || len(view.Tasks) != 1 {
				t.Fatalf("executor does not get a target for its mirror: %+v, %v", view, err)
			}
			mirror := view.Tasks[0]
			target := view.MirrorEdits[mirror.ID]
			if target.Task != mirrored || target.Peer != nOrigin.Self || target.Edit == nil {
				t.Fatalf("wrong mirror edit target: %+v", target)
			}
			r = core.TaskEdit{ID: "mirror", Peer: target.Peer, Task: target.Task, Action: "rename",
				Title: "Renamed from executor", Previous: mirror.Title, Version: target.Edit.Title}
			queue(r)
			round(observer)
			round(origin)
			round(observer)
			status(r.ID, "committed")
			for sup, task := range map[*Supervisor]string{origin: mirrored, observer: mirror.ID} {
				if got, err := sup.store.TaskByID(task); err != nil || got.Title != r.Title {
					t.Fatalf("mirror rename missing: %+v, %v", got, err)
				}
			}
			if !split {
				if err := host.server.Revoke(nObserver.Self); err != nil {
					t.Fatal(err)
				}
				if err := observer.server.Send(ctx, nObserver, nOrigin.Self, message.OpID, message.Body); !errors.Is(err, broker.ErrRevoked) {
					t.Fatalf("revoked sender was allowed to submit: %v", err)
				}
			}
		})
	}
}

func finishMetadataFixture(t *testing.T, ctx context.Context, s *Supervisor) string {
	t.Helper()
	cli := filepath.Join(s.root, "codex")
	if err := os.WriteFile(cli, []byte("#!/bin/sh\nprintf 'Fixture report\\n'\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	id, _, err := s.store.StartTask(core.StartTaskRequest{Project: "Game", OpID: "fixture-metadata", Provider: "codex", Text: "Original title", ByOwner: true})
	if err != nil {
		t.Fatal(err)
	}
	runs, err := s.store.NextTaskRunIntents(10)
	if err != nil || len(runs) != 1 {
		t.Fatalf("fixture runs: %v, %v", runs, err)
	}
	run, _, err := s.store.BeginTaskRun(runs[0], "fixture-reservation")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.store.RecordTaskRunProcess(run.ID, platform.Observation{PID: 7, PGID: 7, StartToken: "fixture", BootID: "fixture"}); err != nil {
		t.Fatal(err)
	}
	if err := s.store.BindTaskSession(run.ID, "019a0000-0000-7000-8000-000000000371"); err != nil {
		t.Fatal(err)
	}
	db, err := s.store.WorkerTaskDatabase(filepath.Join(s.root, dbName), id)
	if err != nil {
		t.Fatal(err)
	}
	worker, err := core.OpenTaskRunStore(ctx, db, run.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer worker.Close()
	if _, err := worker.ReadTask(run.ID, run.Receipt, false); err != nil {
		t.Fatal(err)
	}
	report, err := exec.CommandContext(ctx, cli).Output()
	if err != nil {
		t.Fatal(err)
	}
	if err := worker.RecordDisposition(run.ID, run.Receipt, core.DispositionReport, strings.TrimSpace(string(report))); err != nil {
		t.Fatal(err)
	}
	if _, err := s.store.FinishTaskRun(run.ID, core.RunEvidence{ExitObserved: true, GroupEmpty: true, ProviderOK: true}); err != nil {
		t.Fatal(err)
	}
	return id
}
