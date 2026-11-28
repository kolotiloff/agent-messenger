package core

import (
	"errors"
	"strings"
	"testing"
)

// T-113: the coordinator continues a finished task of another computer; the
// same worker conversation resumes there and its report comes back.
func TestRemoteTaskContinue(t *testing.T) {
	p := newNetPair(t)
	agents := []NetAgent{{Agent: "claude"}, {Agent: "codex"}}
	setPeerVersion := func(v string) {
		t.Helper()
		if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Agents: agents, Version: v}}); err != nil {
			t.Fatal(err)
		}
	}
	setPeerVersion("0.0.0-preview.60")
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	p.carry(t, true)
	m := p.mirror(t, id)
	p.carry(t, false)
	if err := p.a.st.ContinueTask(id, "c0", "more", AudienceCoordinator); !errors.Is(err, ErrRejected) {
		t.Fatalf("continued a running task: %v", err)
	}
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000b1")
	checkLive := func(want *int64) {
		t.Helper()
		feed, err := p.a.st.TaskFeed(id)
		if err != nil {
			t.Fatal(err)
		}
		var got *int64
		if feed.Task.Quiet != nil {
			got = feed.Task.Quiet.LiveTokens
		}
		if want == nil && got != nil || want != nil && (got == nil || *got != *want) {
			t.Fatalf("remote live tokens: quiet=%+v, want %v", feed.Task.Quiet, want)
		}
	}
	tokens := int64(12500)
	if err := p.b.st.NoteLiveTokens(r.ID, tokens); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.NoteLiveTokens(r.ID, tokens-1); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	checkLive(&tokens)
	if err := p.b.st.AppendTaskRunItem(r.ID, "tool", "applied_file_change", "level1.cs", "+4 −1"); err != nil {
		t.Fatal(err)
	}
	p.b.dispose(t, r, DispositionReport, "Level 1 is built")
	if _, err := p.b.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	checkLive(nil)
	if task, _ := p.a.st.TaskByID(id); task.State != "done" {
		t.Fatalf("done %+v", task)
	}
	// An older computer would drop the message: refused here.
	setPeerVersion("0.0.0-preview.59")
	if err := p.a.st.ContinueTask(id, "c1", "Add level 2", AudienceCoordinator); !errors.Is(err, ErrRejected) || !strings.Contains(err.Error(), "older") {
		t.Fatalf("older computer: %v", err)
	}
	setPeerVersion("0.0.0-preview.60")
	sender := MessageSender{Agent: "cursor", Model: "composer-2.5"}
	if err := p.a.st.ContinueTaskChecked(id, "c1", "Add level 2", AudienceCoordinator, nil, sender); err != nil {
		t.Fatal(err)
	}
	// Repeating after a lost response sends nothing new.
	if err := p.a.st.ContinueTask(id, "c1", "Add level 2", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	if task, _ := p.a.st.TaskByID(id); task.State != "running" {
		t.Fatalf("continued %+v", task)
	}
	sent := p.carry(t, true)
	if len(sent) != 1 {
		t.Fatalf("continue messages %+v", sent)
	}
	// Read twice, it opens one run.
	if err := p.b.st.ApplyNet(testBroker, sent[0]); err != nil {
		t.Fatal(err)
	}
	assertTaskMessageSender(t, p.a.st, id, "answer", "Add level 2", sender)
	assertTaskMessageSender(t, p.b.st, m.ID, "answer", "Add level 2", sender)
	r2 := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000b1")
	tokens = 800
	if err := p.b.st.NoteLiveTokens(r2.ID, tokens); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	checkLive(&tokens)
	brief, err := p.b.st.ReadTask(r2.ID, r2.Receipt, false)
	if err != nil || r2.Kind != "continue" || brief.FollowUp != "Add level 2" {
		t.Fatalf("brief %+v %+v %v", r2, brief, err)
	}
	if err := p.b.st.AppendTaskRunItem(r2.ID, "tool", "applied_file_change", "level2.cs", ""); err != nil {
		t.Fatal(err)
	}
	p.b.dispose(t, r2, DispositionReport, "Level 2 is built")
	if _, err := p.b.st.FinishTaskRun(r2.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	events := p.a.events(t, AudienceCoordinator, 0)
	if task.State != "done" || events[len(events)-1].Text != "Level 2 is built" {
		t.Fatalf("second report %+v %+v", task, events)
	}
	feed, err := p.a.st.TaskFeed(id)
	if err != nil {
		t.Fatal(err)
	}
	want := []ReportFileChange{{Path: "level1.cs", Counts: "+4 −1"}, {Path: "level2.cs"}}
	var reports int
	for _, item := range feed.Items {
		if item.Kind != "report" {
			continue
		}
		if reports >= len(want) || len(item.FileChanges) != 1 || item.FileChanges[0] != want[reports] {
			t.Fatalf("file changes of report %d: %+v", reports, item.FileChanges)
		}
		reports++
	}
	if reports != len(want) {
		t.Fatalf("got %d reports, want %d", reports, len(want))
	}
	if err := p.b.st.ContinueTask(m.ID, "c-b", "x", AudienceCoordinator); !errors.Is(err, ErrRejected) {
		t.Fatalf("b's coordinator continued a's task: %v", err)
	}
}

func assertTaskMessageSender(t *testing.T, st *Store, task, kind, text string, sender MessageSender) {
	t.Helper()
	feed, err := st.TaskFeed(task)
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, item := range feed.Items {
		if item.Kind == kind && item.Text == text {
			if item.Author != AudienceCoordinator || item.SenderAgent != sender.Agent || item.SenderModel != sender.Model {
				t.Fatalf("wrong author for %q: %+v", text, item)
			}
			count++
		}
	}
	if count != 1 {
		t.Fatalf("found %d copies of %q", count, text)
	}
}

// A computer that cannot continue the task says why; the task goes back to
// how it was, and the coordinator hears it.
func TestRemoteTaskContinueRefused(t *testing.T) {
	p := newNetPair(t)
	agents := []NetAgent{{Agent: "codex"}}
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Agents: agents, Version: "0.0.0-preview.60"}}); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	p.carry(t, true)
	m := p.mirror(t, id)
	p.carry(t, false)
	// It was stopped on b before any conversation was recorded.
	if _, err := p.b.st.CancelTask(m.ID); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	if task, _ := p.a.st.TaskByID(id); task.State != "cancelled" {
		t.Fatalf("cancelled mirror is reported as %s", task.State)
	}
	if err := p.a.st.ContinueTask(id, "c1", "more", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	events := p.a.events(t, AudienceCoordinator, 0)
	if task.State != "cancelled" || events[len(events)-1].Kind != "continue_refused" || !strings.Contains(events[len(events)-1].Text, "Ноутбук did not continue") {
		t.Fatalf("refused %+v %+v", task, events)
	}
}

func TestRemoteResumeAndStopAgain(t *testing.T) {
	p := newNetPair(t)
	peer := NetPeer{ID: "dev-b", Name: "Worker", Age: 1, Agents: []NetAgent{{Agent: "codex"}}, Version: "1.0.16"}
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{peer}); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "start", "codex", "Build the level")
	p.carry(t, true)
	m := p.mirror(t, id)
	p.carry(t, false)
	session := "019a0000-0000-7000-8000-0000000000b1"
	run := p.b.launch(t, m.ID, session)
	for turn := 0; turn < 2; turn++ {
		p.carry(t, false)
		if state, err := p.a.st.CancelTask(id); err != nil || state != "cancelling" {
			t.Fatalf("stop turn %d: %s %v", turn, state, err)
		}
		p.carry(t, true)
		runs, err := p.b.st.CancelRequestedRuns()
		if err != nil || len(runs) != 1 || runs[0].ID != run.ID {
			t.Fatalf("expected stop for turn %d, got %+v %v", turn, runs, err)
		}
		exit := cleanExit
		exit.Cancelled = true
		if state, err := p.b.st.FinishTaskRun(run.ID, exit); err != nil || state != "cancelled" {
			t.Fatalf("finish stopped turn %d: %s %v", turn, state, err)
		}
		p.carry(t, false)
		task, err := p.a.st.TaskByID(id)
		if err != nil || task.State != "cancelled" || task.CancelRequested {
			t.Fatalf("unconfirmed stop on turn %d: %+v %v", turn, task, err)
		}
		if turn == 0 {
			if err := p.a.st.AddOwnerNote(id, "follow-up", "Continue"); err != nil {
				t.Fatal(err)
			}
			p.carry(t, true)
			run = p.b.launch(t, m.ID, session)
			if run.Kind != "continue" {
				t.Fatalf("expected a follow-up, got %+v", run)
			}
		}
	}
}

// T-159 (D-108): the coordinator continues an interrupted task of another
// computer. That computer closes the interrupted run only when its worker is
// certainly gone; otherwise it refuses and the task stays interrupted.
func TestRemoteInterruptedTaskContinue(t *testing.T) {
	p := newNetPair(t)
	agents := []NetAgent{{Agent: "codex"}}
	setPeerVersion := func(v string) {
		t.Helper()
		if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Agents: agents, Version: v}}); err != nil {
			t.Fatal(err)
		}
	}
	setPeerVersion("0.0.0-preview.75")
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	p.carry(t, true)
	p.carry(t, false)
	m := p.mirror(t, id)
	session := "019a0000-0000-7000-8000-0000000000d1"
	p.b.launch(t, m.ID, session)
	interrupt(t, p.b.st, m.ID)
	if _, err := p.a.st.db.Exec(`UPDATE tasks SET state='interrupted' WHERE id=?`, id); err != nil {
		t.Fatal(err)
	}

	// An older computer would not close the run: refused here, nothing sent.
	setPeerVersion("0.0.0-preview.74")
	if err := p.a.st.ContinueTask(id, "c0", "go on", AudienceCoordinator); !errors.Is(err, ErrRejected) || !strings.Contains(err.Error(), "interrupted") {
		t.Fatalf("older computer: %v", err)
	}
	setPeerVersion("0.0.0-preview.75")

	// The worker may still run there: refused, the task stays interrupted.
	p.b.st.SetWorkerCheck(stillThere)
	if err := p.a.st.ContinueTask(id, "c1", "go on", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	if task, _ := p.b.st.TaskByID(m.ID); task.State != "interrupted" {
		t.Fatalf("continued with a live worker: %s", task.State)
	}
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	events := p.a.events(t, AudienceCoordinator, 0)
	if task.State != "interrupted" || events[len(events)-1].Kind != "continue_refused" || !strings.Contains(events[len(events)-1].Text, "may still run") {
		t.Fatalf("refused %+v %s", task, kinds(events))
	}

	// Gone there: the same conversation resumes with the follow-up.
	p.b.st.SetWorkerCheck(goneOK)
	if err := p.a.st.ContinueTask(id, "c2", "go on", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	r := p.b.launch(t, m.ID, session)
	brief, err := p.b.st.ReadTask(r.ID, r.Receipt, false)
	if err != nil || r.Kind != "continue" || brief.FollowUp != "go on" {
		t.Fatalf("brief %+v %+v %v", r, brief, err)
	}
	p.b.dispose(t, r, DispositionReport, "Level 1 is built")
	if _, err := p.b.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	if task, _ := p.a.st.TaskByID(id); task.State != "done" {
		t.Fatalf("after the follow-up %+v", task)
	}
}
