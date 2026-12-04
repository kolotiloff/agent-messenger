package supervisor

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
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
			created := invoke(a, "team-create", map[string]any{"name": "Studio"})
			if created.Team.Gateway != a.server.Status().Host.Addresses[0] {
				t.Fatalf("default team gateway = %q", created.Team.Gateway)
			}
			invoke(b, "team-join", map[string]any{"code": created.Team.Invitation})
			ca, err := a.server.TeamConnection()
			check(err)
			cb, err := b.server.TeamConnection()
			check(err)
			round := func(s *Supervisor, c broker.TeamConnection) { t.Helper(); check(s.teamRound(ctx, c)) }
			round(a, ca)
			round(b, cb)
			if layout == "split" {
				view, err := b.pairedTeamPolicy(cb.ID(), nil)
				check(err)
				change := broker.TeamPolicySelection{Revision: view.Revision, Policy: "ask", Source: "*"}
				saved, err := b.pairedTeamPolicy(cb.ID(), &change)
				check(err)
				if saved.Policy != "ask" || saved.Source != "*" || saved.Revision == view.Revision {
					t.Fatal("network-wide permission was not saved")
				}
				change.Policy = "allow"
				if _, err := b.pairedTeamPolicy(cb.ID(), &change); err == nil {
					t.Fatal("stale grant overwrote the ask policy")
				}
			} else {
				invoke(b, "team-policy", map[string]any{"scope": "ask", "name": "Art", "device": ca.ID(), "project": "Game"})
			}
			check(b.store.CreateProject("Second", t.TempDir()))
			round(b, cb)
			round(a, ca)
			roster, err := a.store.TeamRoster()
			check(err)
			if len(roster.Peers) != 1 || slices.Contains(roster.Peers[0].Projects, "Second") != (layout == "split") {
				t.Fatalf("unexpected project availability after project creation: %+v", roster.Peers)
			}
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

// The creator's server is stopped before either of the two new assignments.
// One earlier start crosses the gateway change with its acknowledgement lost.
func TestTeamCreatorLeaves(t *testing.T)   { testTeamDeparture(t, true) }
func TestTeamRecipientLeaves(t *testing.T) { testTeamDeparture(t, false) }

func testTeamDeparture(t *testing.T, creator bool) {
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
	exe, err := os.Executable()
	check(err)
	network := func(name string) *Supervisor {
		t.Helper()
		s, checkout := netComputer(t, ctx, name)
		check(s.store.SetComputerAgent("claude", exe, "", "worker"))
		check(s.store.SetAgentModels("claude", []string{"sonnet"}))
		check(os.WriteFile(filepath.Join(checkout, "REVISION"), []byte(name), 0600))
		check(s.server.Enable(broker.ScopeLocal, freeLocalPort(t)))
		s.networkRound(ctx)
		return s
	}
	a, b, c := network("A"), network("B"), network("C")
	conn := func(s *Supervisor) broker.TeamConnection {
		t.Helper()
		v, err := s.server.TeamConnection()
		check(err)
		return v
	}
	action := func(s *Supervisor, kind string, data map[string]any) error {
		t.Helper()
		raw, err := json.Marshal(data)
		check(err)
		_, err = s.Server(ctx, kind, raw)
		return err
	}
	syncTeam := func(s *Supervisor) { t.Helper(); check(s.teamRound(ctx, conn(s))) }
	check(action(a, "team-create", map[string]any{"name": "Session", "address": "https://" + a.server.Status().Host.Addresses[0]}))
	if err := action(a, "team-leave", map[string]any{"revision": "stale-membership"}); err == nil || conn(a).Key == "" {
		t.Fatal("a stale departure confirmation must preserve the current membership")
	}
	old := conn(a)
	for _, s := range []*Supervisor{b, c} {
		check(action(s, "team-join", map[string]any{"code": old.Link()}))
		syncTeam(s)
	}
	bc, cc := conn(b), conn(c)
	syncTeam(b)
	grant := func(s *Supervisor, name, source string) {
		check(action(s, "team-policy", map[string]any{"scope": "allow", "name": name, "device": source, "project": "Game"}))
		syncTeam(s)
	}
	grant(b, "Beta", cc.ID())
	grant(c, "Gamma", bc.ID())
	syncTeam(b)
	for _, s := range []*Supervisor{a, b} {
		if action(s, "team-dissolve", nil) == nil {
			t.Fatal("server accepted removed disband action")
		}
	}
	bCoordinator, cCoordinator := coordinatorFixture(t, b.store), coordinatorFixture(t, c.store)
	start := func(call func(string, map[string]any) map[string]any, op, target string) string {
		t.Helper()
		return call("start_task", map[string]any{"op_id": op, "agent": "claude", "model": "sonnet", "computer": target, "text": "Check revision"})["task_id"].(string)
	}
	if !creator {
		syncTeam(a)
		grant(a, "Alpha", bc.ID())
		syncTeam(b)
		start(bCoordinator, "to-departing", cc.ID())
		start(bCoordinator, "to-owner", old.ID())
		before, err := b.store.NetPending(bc.Route(), 32)
		check(err)
		if len(before) != 2 {
			t.Fatalf("queued %d starts", len(before))
		}
		check(action(c, "team-leave", nil))
		for i := 0; i < 2; i++ {
			syncTeam(b)
		}
		after, err := b.store.NetPending(bc.Route(), 32)
		check(err)
		if len(after) != 1 || after[0].OpID != before[0].OpID {
			t.Fatal("expected only the original start for the departed recipient")
		}
		frame, ok := core.TeamOutgoing(before[1])
		if !ok {
			t.Fatal("invalid outgoing frame")
		}
		ack, err := bc.Call(ctx, broker.TeamCall{Action: "lookup", To: old.ID(), OpID: before[1].OpID, Frame: &frame})
		check(err)
		if !ack.Recorded {
			t.Fatal("active recipient's start was not delivered")
		}
		check(action(c, "team-join", map[string]any{"code": old.Link()}))
		rejoined := conn(c)
		if rejoined.ID() == cc.ID() {
			t.Fatal("rejoined network reused its revoked membership")
		}
		if err := c.leaveTeam(ctx, cc.ID()); err == nil {
			t.Fatal("stale leave disconnected a rejoined network")
		}
		current, err := c.pairedTeamPolicy(rejoined.ID(), nil)
		check(err)
		if current.Policy != "deny" {
			t.Fatal("old grant survived departure")
		}
		_, err = c.pairedTeamPolicy(rejoined.ID(), &broker.TeamPolicySelection{Revision: current.Revision, Policy: "ask", Source: "*"})
		check(err)
		syncTeam(c)
		return
	}
	first := start(bCoordinator, "before-leave", cc.ID())
	pending, err := b.store.NetPending(bc.Route(), 32)
	check(err)
	if len(pending) != 1 {
		t.Fatal("missing original start")
	}
	frame, ok := core.TeamOutgoing(pending[0])
	if !ok {
		t.Fatal("invalid queued start")
	}
	q := broker.TeamCall{Action: "send", To: cc.ID(), OpID: pending[0].OpID, Frame: &frame}
	_, err = bc.Call(ctx, q)
	check(err)
	check(action(a, "team-leave", nil))
	if !conn(a).Leaving {
		t.Fatal("departure not persisted")
	}
	// Restart the departing gateway while the transfer is still frozen.
	a.server.Close()
	a.server.Start()
	plan, err := bc.Call(ctx, broker.TeamCall{Action: "sync"})
	check(err)
	if plan.Move == nil {
		t.Fatal("missing durable handoff plan")
	}
	other := bc
	if plan.Move.Successor == bc.ID() {
		other = cc
	}
	for _, forbidden := range []broker.TeamCall{
		{Action: "transfer-page", MoveID: plan.Move.ID}, {Action: "finish", MoveID: plan.Move.ID},
		{Action: "ready", MoveID: "an-earlier-transfer"}, q,
	} {
		if _, err := other.Call(ctx, forbidden); err == nil {
			t.Fatalf("gateway accepted %s during handoff", forbidden.Action)
		}
	}
	for i := 0; i < 8 && conn(a).Key != ""; i++ {
		syncTeam(a)
		for _, s := range []*Supervisor{b, c} {
			member := conn(s)
			// A follower has already saved its new address while the new gateway
			// may still be installing. Its next sync at that address can be refused.
			err := s.teamRound(ctx, member)
			if err != nil && !(member.BrokerID != old.BrokerID && !member.Owner && strings.Contains(err.Error(), "(403)")) {
				t.Fatal(err)
			}
		}
	}
	if conn(a).Key != "" {
		t.Fatal("creator still enrolled")
	}
	a.server.Close()
	owner, follower := b, c
	if conn(c).Owner {
		owner, follower = c, b
	}
	if !conn(owner).Owner || conn(follower).Owner || conn(b).Address != conn(c).Address || conn(b).Address == old.Address {
		t.Fatal("incorrect successor")
	}
	for _, s := range []*Supervisor{b, c} {
		s.server.Close()
		s.server.Start()
		syncTeam(s)
	}
	if conn(b).ID() != bc.ID() || conn(c).ID() != cc.ID() || conn(b).Route() != bc.Route() || conn(c).Route() != cc.Route() {
		t.Fatal("membership or assignment route changed")
	}
	q.Action = "lookup"
	reply, err := conn(b).Call(ctx, q)
	check(err)
	if !reply.Recorded {
		t.Fatal("old mailbox lost committed start")
	}
	foreign := old
	foreign.Address, foreign.Fingerprint, foreign.BrokerID = conn(b).Address, conn(b).Fingerprint, conn(b).BrokerID
	if _, err = foreign.Call(ctx, broker.TeamCall{Action: "sync", Offer: broker.TeamOffer{Name: "A", Network: "A"}}); err == nil {
		t.Fatal("departed network still authorized")
	}
	if _, err = foreign.Call(ctx, broker.TeamCall{Action: "join"}); err == nil {
		t.Fatal("old invitation accepted")
	}
	finish := func(from, to *Supervisor, id, revision string, call func(string, map[string]any) map[string]any) {
		t.Helper()
		syncTeam(from)
		syncTeam(to)
		runs, err := to.store.NextTaskRunIntents(10)
		check(err)
		if len(runs) != 1 {
			t.Fatalf("expected one reservation, got %d", len(runs))
		}
		to.runTask(ctx, runs[0])
		syncTeam(to)
		syncTeam(from)
		task, err := from.store.TaskByID(id)
		check(err)
		if task.State != "done" {
			t.Fatalf("origin state %s: %s", task.State, task.Detail)
		}
		report := call("wait", map[string]any{"after": 0, "timeout_seconds": 1})
		reports := 0
		for _, item := range report["events"].([]any) {
			e := item.(map[string]any)
			if e["task_id"] == id && e["kind"] == "report" && e["text"] == "verified "+revision+"; coordinator operation denied" {
				reports++
			}
		}
		if reports != 1 {
			t.Fatalf("expected one originating report, got %d", reports)
		}
		run, err := to.store.TaskRun(runs[0])
		check(err)
		for store, taskID := range map[*core.Store]string{from.store: id, to.store: run.TaskID} {
			history, err := store.WindowTaskHistory("Game", "", "", "")
			check(err)
			found := false
			for _, task := range history.Tasks {
				if task.ID == taskID && task.State == "done" {
					found = true
				}
			}
			if !found {
				t.Fatal("completed coordinator assignment missing from local project history")
			}
		}
	}
	finish(b, c, first, "C", bCoordinator)
	finish(b, c, start(bCoordinator, "after-forward", cc.ID()), "C", bCoordinator)
	finish(c, b, start(cCoordinator, "after-reverse", bc.ID()), "B", cCoordinator)
	launches, err := os.ReadFile(log)
	check(err)
	if strings.Count(string(launches), "\n") != 3 {
		t.Fatal("duplicate or missing worker launch")
	}
	check(action(follower, "team-leave", nil))
	syncTeam(owner)
	if conn(owner).Key == "" {
		t.Fatal("one member leaving closed the team")
	}
	check(action(owner, "team-leave", nil))
	if conn(follower).Key != "" || conn(owner).Key != "" {
		t.Fatal("departed networks still enrolled")
	}
}
