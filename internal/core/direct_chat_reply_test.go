package core

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

const directChatSession = "019a0000-0000-7000-8000-000000000405"

func enableDirectChatWorker(t *testing.T, f taskFixture) {
	t.Helper()
	if err := f.st.SetComputerAgent("codex", filepath.Join(filepath.Dir(f.path), exeName("agent")), "", "worker"); err != nil {
		t.Fatal(err)
	}
}

func TestDirectChatReplyRoundTrip(t *testing.T) {
	for _, remote := range []bool{false, true} {
		name := "local"
		if remote {
			name = "remote"
		}
		t.Run(name, func(t *testing.T) {
			var origin, worker taskFixture
			var pair *netPair
			req := StartTaskRequest{Project: "Game", OpID: "start", Provider: "codex", Text: "тестовый запрос раз 2-3", ByOwner: true}
			if remote {
				pair = newNetPair(t)
				origin, worker = pair.a, pair.b
				req.Computer = "dev-b"
				peer := NetPeer{ID: req.Computer, Name: "Worker", Age: 1, Version: "1.0.17-preview.204", Agents: []NetAgent{{Agent: "codex"}}}
				if err := origin.st.SetNetwork(testBroker, HostPeerID, []NetPeer{peer}); err != nil {
					t.Fatal(err)
				}
			} else {
				origin = newTaskFixture(t)
				worker = origin
			}
			enableDirectChatWorker(t, worker)
			id, _, err := origin.st.StartTask(req)
			if err != nil {
				t.Fatal(err)
			}
			workerID := id
			if remote {
				pair.carry(t, true)
				workerID = pair.mirror(t, id).ID
			}

			run := worker.launch(t, workerID, directChatSession)
			if brief, err := worker.st.ReadTask(run.ID, run.Receipt, false); err != nil || !strings.Contains(brief.Note, "normal final assistant message") {
				t.Fatalf("direct chat brief %+v, %v", brief, err)
			}
			ev := cleanExit
			ev.ReplyText = "Что именно проверить?"
			if state, err := worker.st.FinishTaskRun(run.ID, ev); err != nil || state != "finished" {
				t.Fatalf("finish: %q, %v", state, err)
			}
			if _, err := worker.st.ReadTask(run.ID, run.Receipt, false); !errors.Is(err, ErrRejected) {
				t.Fatalf("old worker receipt still works: %v", err)
			}
			if remote {
				pair.carry(t, false)
			}
			feed, err := origin.st.TaskFeed(id)
			if err != nil || feed.Task.State != "done" || !feed.Task.CanContinue || !feed.Task.KeepOpen {
				t.Fatalf("finished chat %+v, %v", feed, err)
			}
			replies := 0
			for _, item := range feed.Items {
				if item.Kind == "outcome" {
					t.Fatalf("unexpected outcome: %+v", item)
				}
				if item.Kind == "report" && item.Verified && item.Text == ev.ReplyText {
					replies++
				}
			}
			if replies != 1 || len(origin.events(t, AudienceCoordinator, 0)) != 0 {
				t.Fatalf("unexpected reply delivery: %+v", feed.Items)
			}

			if err := origin.st.AddOwnerNote(id, "follow", "Проверь меню"); err != nil {
				t.Fatal(err)
			}
			if remote {
				pair.carry(t, true)
			}
			session := worker.sessionOf(t, workerID)
			if session != directChatSession {
				t.Fatalf("follow-up switched session to %q", session)
			}
			next := worker.launch(t, workerID, session)
			brief, err := worker.st.ReadTask(next.ID, next.Receipt, false)
			if err != nil || next.Ordinal != run.Ordinal+1 || brief.FollowUp != "Проверь меню" {
				t.Fatalf("follow-up: %+v, %+v, %v", next, brief, err)
			}
		})
	}
}

func TestDirectChatReplyRequiresVerifiedOrdinaryChat(t *testing.T) {
	for _, c := range []struct {
		name, disposition, want string
		change                  func(*StartTaskRequest, *RunEvidence, *string)
	}{
		{"coordinator assignment", "", "failed", func(req *StartTaskRequest, _ *RunEvidence, _ *string) { req.ByOwner = false }},
		{"opted in coordinator", "", "failed", func(req *StartTaskRequest, _ *RunEvidence, _ *string) {
			req.Text = "Ты координатор проекта."
		}},
		{"no reply", "", "failed", func(_ *StartTaskRequest, ev *RunEvidence, _ *string) { ev.ReplyText = " " }},
		{"provider failure", "", "failed", func(_ *StartTaskRequest, ev *RunEvidence, _ *string) { ev.ProviderOK = false }},
		{"process failure", "", "failed", func(_ *StartTaskRequest, ev *RunEvidence, _ *string) { ev.ExitCode = 1 }},
		{"unbound session", "", "failed", func(_ *StartTaskRequest, _ *RunEvidence, session *string) { *session = "" }},
		{"running processes", "", "blocked", func(_ *StartTaskRequest, ev *RunEvidence, _ *string) {
			ev.GroupEmpty, ev.Leftover = false, "helper 123"
		}},
		{"cancelled", "", "cancelled", func(_ *StartTaskRequest, ev *RunEvidence, _ *string) { ev.Cancelled = true }},
		{"explicit question", DispositionAskOwner, "finished", nil},
		{"explicit report", DispositionReport, "finished", nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			f := newTaskFixture(t)
			enableDirectChatWorker(t, f)
			req := StartTaskRequest{Project: "Game", OpID: "start", Provider: "codex", Text: "Check the menu", ByOwner: true}
			ev, session := cleanExit, directChatSession
			ev.ReplyText, ev.LastText = "Ordinary reply", "Agent output"
			if c.change != nil {
				c.change(&req, &ev, &session)
			}
			id, _, err := f.st.StartTask(req)
			if err != nil {
				t.Fatal(err)
			}
			run := f.launch(t, id, session)
			if c.disposition != "" {
				f.dispose(t, run, c.disposition, "Explicit message")
			}
			if state, err := f.st.FinishTaskRun(run.ID, ev); err != nil || state != c.want {
				t.Fatalf("finish: %q, %v; want %q", state, err, c.want)
			}
			saved, err := f.st.TaskRun(run.ID)
			if err != nil || saved.Disposition != c.disposition || (c.disposition != "" && saved.DispositionText != "Explicit message") {
				t.Fatalf("disposition: %+v, %v", saved, err)
			}
		})
	}
}
