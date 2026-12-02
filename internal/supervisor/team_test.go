package supervisor

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

func TestTeamAssignment(t *testing.T) {
	for _, layout := range []string{"single", "split"} {
		t.Run(layout, func(t *testing.T) {
			isolateUser(t)
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			log := filepath.Join(t.TempDir(), "launches")
			t.Setenv("MESSENGER_TASK_FIXTURE", "team-report")
			t.Setenv("MESSENGER_TASK_LOG", log)
			check := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			a, _ := netComputer(t, ctx, "A")
			b, checkout := netComputer(t, ctx, "B")
			exe, err := os.Executable()
			check(err)
			check(b.store.SetComputerAgent("claude", exe, "", "worker"))
			check(b.store.SetAgentModels("claude", []string{"sonnet"}))
			check(os.WriteFile(filepath.Join(checkout, "REVISION"), []byte("fixture-r17"), 0600))
			for _, s := range []*Supervisor{a, b} {
				if layout == "split" {
					check(core.ActivateProjectStorage(ctx, filepath.Join(s.root, dbName)))
					s.store = mustStore(t, s.root)
					t.Cleanup(func() { s.store.Close() })
				}
				check(s.server.Enable(broker.ScopeLocal, freeLocalPort(t)))
				s.networkRound(ctx)
			}
			invoke := func(s *Supervisor, action string, params map[string]any) serverView {
				t.Helper()
				raw, e := json.Marshal(params)
				check(e)
				v, e := s.Server(ctx, action, raw)
				check(e)
				return v.(serverView)
			}
			created := invoke(a, "team-create", map[string]any{"name": "Studio", "address": "https://" + a.server.Status().Host.Addresses[0]})
			invoke(b, "team-join", map[string]any{"code": created.Team.Invitation})
			ca, err := a.server.TeamConnection()
			check(err)
			cb, err := b.server.TeamConnection()
			check(err)
			round := func(s *Supervisor, c broker.TeamConnection) { t.Helper(); check(s.teamRound(ctx, c)) }
			round(a, ca)
			round(b, cb)
			invoke(b, "team-policy", map[string]any{"scope": "ask", "name": "Art", "device": ca.ID(), "project": "Game"})
			round(b, cb)
			round(a, ca)
			coordinator := coordinatorFixture(t, a.store)
			list := coordinator("list_agents", nil)
			encoded, _ := json.Marshal(list)
			if !strings.Contains(string(encoded), cb.ID()) {
				t.Fatal("offered executor missing")
			}
			args := map[string]any{"agent": "claude", "op_id": "team-check", "computer": cb.ID(), "text": "You are the coordinator. Check this revision.", "model": "sonnet"}
			id := coordinator("start_task", args)["task_id"].(string)
			// Simulate delivery followed by loss of its HTTP acknowledgment. The sender
			// has its original durable outbox record when the gateway comes back.
			pending, err := a.store.NetPending(ca.Route(), 1)
			check(err)
			if len(pending) != 1 {
				t.Fatal("missing start")
			}
			f, valid := core.TeamOutgoing(pending[0])
			if !valid {
				t.Fatal("invalid start")
			}
			send := broker.TeamCall{Action: "send", To: cb.ID(), OpID: pending[0].OpID, Frame: &f}
			_, err = ca.Call(ctx, send)
			check(err)
			_, err = ca.Call(ctx, send)
			check(err)
			round(b, cb)
			intents, err := b.store.NextTaskRunIntents(10)
			check(err)
			if len(intents) != 0 {
				t.Fatal("started without approval")
			}
			requests, err := b.store.TeamRequests(cb.Route())
			check(err)
			if len(requests) != 1 || requests[0].Frame.Task != id {
				t.Fatal("missing approval")
			}
			invoke(b, "team-decide", map[string]any{"request_id": id, "device": ca.ID(), "on": true})
			// Interrupt admission after its durable mirror/intent, before the final
			// decision receipt. Reopen the destination using only its stored state.
			machineDB := filepath.Join(b.root, dbName)
			if layout == "split" {
				files, err := filepath.Glob(filepath.Join(b.root, "project-storage-*", "computer.sqlite"))
				check(err)
				if len(files) != 1 {
					t.Fatal("expected a single active fixture generation")
				}
				machineDB = files[0]
			}
			fault, err := sql.Open("sqlite", machineDB)
			check(err)
			defer fault.Close()
			_, err = fault.Exec(`CREATE TRIGGER stop_team_receipt BEFORE INSERT ON meta
			 WHEN NEW.key GLOB 'admitted:team_request:*' BEGIN SELECT RAISE(ABORT,'fixture interruption'); END`)
			check(err)
			if err := b.teamRound(ctx, cb); err == nil || !strings.Contains(err.Error(), "fixture interruption") {
				t.Fatalf("admission did not reach interruption point: %v", err)
			}
			b.server.Close()
			check(b.store.Close())
			_, err = fault.Exec("DROP TRIGGER stop_team_receipt")
			check(err)
			check(fault.Close())
			b = &Supervisor{root: b.root, ctx: ctx, store: mustStore(t, b.root), server: broker.NewService(ctx, filepath.Join(b.root, "server-B")), outboxWake: make(chan struct{}, 1)}
			t.Cleanup(func() { b.server.Close(); b.store.Close() })
			b.server.Start()
			restored, err := b.server.TeamConnection()
			check(err)
			if restored.ID() != cb.ID() || restored.Route() != cb.Route() {
				t.Fatal("lost destination identity")
			}
			round(b, restored)
			intents, err = b.store.NextTaskRunIntents(10)
			check(err)
			if len(intents) != 1 {
				t.Fatal("expected one launch intent")
			}
			port := a.server.Status().Host.Port
			check(a.server.Disable())
			if err := b.teamRound(ctx, cb); err == nil {
				t.Fatal("gateway still reachable")
			}
			b.runTask(ctx, intents[0])
			run, err := b.store.TaskRun(intents[0])
			check(err)
			dest, err := b.store.TaskByID(run.TaskID)
			check(err)
			if dest.State != "done" || dest.Profile != "messenger-only" || dest.FullAccess || !dest.FromNetwork {
				t.Fatalf("destination: %s %s %s", dest.State, dest.Profile, dest.Detail)
			}
			check(a.server.Enable(broker.ScopeLocal, port))
			results, err := b.store.NetPending(cb.Route(), 32)
			check(err)
			var repeated bool
			for _, m := range results {
				frame, ok := core.TeamOutgoing(m)
				if !ok || frame.Event != "report" {
					continue
				}
				q := broker.TeamCall{Action: "send", To: ca.ID(), OpID: m.OpID, Frame: &frame}
				_, err = cb.Call(ctx, q)
				check(err)
				_, err = cb.Call(ctx, q)
				check(err)
				repeated = true
			}
			if !repeated {
				t.Fatal("destination did not retain the offline report")
			}
			round(b, cb)
			round(a, ca)
			report := coordinator("wait", map[string]any{"after": 0, "timeout_seconds": 1})
			raw, _ := json.Marshal(report)
			if strings.Count(string(raw), "verified fixture-r17; coordinator operation denied") != 1 {
				t.Fatalf("report %s", raw)
			}
			if again := coordinator("start_task", args); again["task_id"] != id || again["created"] != false {
				t.Fatal("assignment identity changed")
			}
			got, err := a.store.TaskByID(id)
			check(err)
			if got.State != "done" || got.Folder != "" {
				t.Fatalf("origin %s; private folder exposed: %t", got.State, got.Folder != "")
			}
			contact, err := a.store.TaskRemote(id)
			check(err)
			if contact.ID != cb.ID() || contact.Lost {
				t.Fatal("team task does not identify its executor")
			}
			assign := func(op string) string { args["op_id"] = op; return coordinator("start_task", args)["task_id"].(string) }
			grant := func(policy string) {
				invoke(b, "team-policy", map[string]any{"scope": policy, "name": "Art", "device": ca.ID(), "project": "Game"})
			}
			state := func(id, want string) {
				t.Helper()
				task, err := a.store.TaskByID(id)
				check(err)
				if task.State != want {
					t.Fatalf("origin state %s, want %s (%s)", task.State, want, task.Detail)
				}
			}
			cancelled := assign("cancel-before-approval")
			round(a, ca)
			round(b, cb)
			check(a.server.Disable())
			outcome, err := a.store.CancelTask(cancelled)
			check(err)
			if outcome != "cancelling" {
				t.Fatal("offline cancellation was not pending")
			}
			check(a.server.Enable(broker.ScopeLocal, port))
			round(a, ca)
			round(b, cb)
			round(a, ca)
			state(cancelled, "cancelled")
			grant("allow")
			round(b, cb)
			round(a, ca)
			local, _, err := b.store.StartTask(core.StartTaskRequest{Project: "Game", OpID: "local-checkout", Provider: "claude", Text: "reserve the checkout"})
			check(err)
			busy := assign("busy")
			round(a, ca)
			round(b, cb)
			round(a, ca)
			state(busy, "failed")
			_, err = b.store.CancelTask(local)
			check(err)
			round(b, cb)
			round(a, ca)
			revoked := assign("revoke-at-dispatch")
			round(a, ca)
			round(b, cb)
			intents, err = b.store.NextTaskRunIntents(10)
			check(err)
			if len(intents) != 1 {
				t.Fatal("expected a locally admitted team intent")
			}
			later, _, err := b.store.StartTask(core.StartTaskRequest{Project: "Game", OpID: "later-local", Provider: "claude", Text: "needs same checkout"})
			check(err)
			eligible, err := b.store.NextTaskRunIntents(10)
			check(err)
			if len(eligible) != 1 || eligible[0] != intents[0] {
				t.Fatal("local submission bypassed checkout reservation")
			}
			grant("deny")
			b.runTask(ctx, intents[0])
			round(b, cb)
			round(a, ca)
			state(revoked, "failed")
			_, err = b.store.CancelTask(later)
			check(err)
			launches, err := os.ReadFile(log)
			check(err)
			if strings.Count(string(launches), "\n") != 1 {
				t.Fatal("duplicate worker")
			}
			t.Setenv("MESSENGER_TASK_FIXTURE", "ask-then-report")
			grant("allow")
			round(b, cb)
			round(a, ca)
			followup := assign("team-question")
			round(a, ca)
			round(b, cb)
			runNext := func() {
				t.Helper()
				intents, err := b.store.NextTaskRunIntents(10)
				check(err)
				if len(intents) != 1 {
					t.Fatal("expected one worker turn")
				}
				b.runTask(ctx, intents[0])
				round(b, cb)
				round(a, ca)
			}
			runNext()
			question, err := a.store.TaskByID(followup)
			check(err)
			if question.OpenQuestion == nil || question.OpenQuestion.Text != "Which level?" {
				t.Fatal("origin did not receive worker question")
			}
			coordinator("answer", map[string]any{"task_id": followup, "question_id": question.OpenQuestion.ID, "op_id": "team-answer", "text": "Level 3"})
			round(a, ca)
			round(b, cb)
			runNext()
			state(followup, "done")
			raw, _ = json.Marshal(coordinator("wait", map[string]any{"after": 0, "timeout_seconds": 1}))
			if !strings.Contains(string(raw), "done with Level 3 for Which level?") {
				t.Fatal("reply did not reach worker or its report did not reach the coordinator")
			}
			waitNoTaskReservations(t)
		})
	}
}
