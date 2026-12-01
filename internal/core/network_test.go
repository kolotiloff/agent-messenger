package core

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

const testBroker = "brk-00000000000000aa"

// netPair is two computers of one network: a starts tasks, b runs them.
type netPair struct {
	a, b taskFixture
	seq  int64
}

func newNetPair(t *testing.T) *netPair {
	t.Helper()
	p := &netPair{a: newTaskFixture(t), b: newTaskFixture(t)}
	agents := []NetAgent{{Agent: "claude"}, {Agent: "codex"}}
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Agents: agents}}); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.SetNetwork(testBroker, "dev-b", []NetPeer{{ID: HostPeerID, Name: "Студия", Host: true, Age: 1, Agents: agents}}); err != nil {
		t.Fatal(err)
	}
	return p
}

// HostPeerID is the broker's name for the hosting computer.
const HostPeerID = "host"

// carry delivers every waiting message of one side to the other, as the
// supervisor does through the broker. It returns the delivered messages.
func (p *netPair) carry(t *testing.T, fromA bool) []NetIncoming {
	t.Helper()
	from, to, sender := p.a.st, p.b.st, HostPeerID
	if !fromA {
		from, to, sender = p.b.st, p.a.st, "dev-b"
	}
	pending, err := from.NetPending(testBroker, 100)
	if err != nil {
		t.Fatal(err)
	}
	var out []NetIncoming
	for _, m := range pending {
		p.seq++
		in := NetIncoming{Seq: p.seq, From: sender, OpID: m.OpID, Body: m.Body}
		if err := to.ApplyNet(testBroker, in); err != nil {
			t.Fatal(err)
		}
		if err := from.NetDeliverySent(m); err != nil {
			t.Fatal(err)
		}
		out = append(out, in)
	}
	return out
}

func (p *netPair) startRemote(t *testing.T, op, provider, text string) string {
	t.Helper()
	id, created, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: op, Computer: "dev-b", Provider: provider, Text: text})
	if err != nil || !created {
		t.Fatalf("start %v %v", created, err)
	}
	return id
}

func (p *netPair) mirror(t *testing.T, origin string) Task {
	t.Helper()
	project, err := p.b.st.projectStore("Game")
	if err != nil {
		t.Fatal(err)
	}
	tasks, err := p.b.st.Tasks("Game", 50)
	if err != nil {
		t.Fatal(err)
	}
	for _, tk := range tasks {
		var o string
		if err := project.db.QueryRow(`SELECT COALESCE(origin_task,'') FROM tasks WHERE id=?`, tk.ID).Scan(&o); err != nil {
			t.Fatal(err)
		}
		if o == origin {
			return tk
		}
	}
	t.Fatalf("no mirror of %s", origin)
	return Task{}
}

// D-056: a computer accepts tasks of its network until its owner turns that
// off.
func TestWindowTaskGoesDirectlyToOwner(t *testing.T) {
	for _, target := range []string{"local", "remote", "older remote"} {
		t.Run(target, func(t *testing.T) {
			origin := newTaskFixture(t)
			worker := origin
			request := StartTaskRequest{Project: "Game", OpID: "window-1", Provider: "claude", Text: "Build the menu", ByOwner: true}
			var network *netPair
			if target != "local" {
				network = newNetPair(t)
				origin, worker = network.a, network.b
				request.Computer = "dev-b"
			}
			id, created, err := origin.st.StartTask(request)
			if err != nil || !created {
				t.Fatalf("start %q %v: %v", id, created, err)
			}
			if again, created, err := origin.st.StartTask(request); again != id || created || err != nil {
				t.Fatalf("repeated start %q %v: %v", again, created, err)
			}
			workerID := id
			if network != nil {
				network.carry(t, true)
				workerID = network.mirror(t, id).ID
				if target == "older remote" {
					// An older client ignores the direct-task field on the wire.
					project, err := worker.st.projectStore("Game")
					if err != nil {
						t.Fatal(err)
					}
					if _, err := project.db.Exec("UPDATE tasks SET sender_agent='' WHERE id=?", workerID); err != nil {
						t.Fatal(err)
					}
				}
				network.carry(t, false)
			}
			run := worker.launch(t, workerID, worker.sessionOf(t, workerID))
			worker.dispose(t, run, DispositionAsk, "Use green?")
			if _, err := worker.st.FinishTaskRun(run.ID, cleanExit); err != nil {
				t.Fatal(err)
			}
			if network != nil {
				network.carry(t, false)
			}
			feed, err := origin.st.TaskFeed(id)
			if err != nil || feed.Task.State != "waiting_owner" || feed.Task.OwnerQuestion == nil ||
				feed.Items[0].Author != AudienceOwner || feed.Items[len(feed.Items)-1].Audience != AudienceOwner {
				t.Fatalf("question feed %+v: %v", feed, err)
			}
			question := feed.Task.OwnerQuestion.ID
			if err := origin.st.AnswerTask(id, question, "external", "blue", AudienceCoordinator); !errors.Is(err, ErrRejected) {
				t.Fatalf("coordinator answer: %v", err)
			}
			if err := origin.st.WindowAnswer(id, question, "window-answer", "green"); err != nil {
				t.Fatal(err)
			}
			if network != nil {
				network.carry(t, true)
			}
			run = worker.launch(t, workerID, worker.sessionOf(t, workerID))
			brief, err := worker.st.ReadTask(run.ID, run.Receipt, false)
			if err != nil || brief.Answer != "green" {
				t.Fatalf("answer %+v: %v", brief, err)
			}
			if target != "older remote" && !strings.Contains(brief.Note, "Answer their latest message in their language") {
				t.Fatalf("owner conversation instructions missing: %q", brief.Note)
			}
			worker.dispose(t, run, DispositionReport, "Menu ready")
			if _, err := worker.st.FinishTaskRun(run.ID, cleanExit); err != nil {
				t.Fatal(err)
			}
			if network != nil {
				network.carry(t, false)
			}
			feed, err = origin.st.TaskFeed(id)
			if err != nil || feed.Task.State != "done" || feed.Items[len(feed.Items)-1].Kind != "report" {
				t.Fatalf("report feed %+v: %v", feed, err)
			}
			if events := origin.events(t, AudienceCoordinator, 0); len(events) != 0 {
				t.Fatalf("coordinator received %+v", events)
			}
			if events := origin.events(t, AudienceOwner, 0); !strings.Contains(kinds(events), "report") {
				t.Fatalf("owner did not receive the report: %+v", events)
			}
		})
	}
}

func TestRemoteTaskKeepsTheAssigningChat(t *testing.T) {
	for _, sender := range []MessageSender{{Agent: "claude", Model: "claude-opus-5-5"}, {Agent: "antigravity"}} {
		t.Run(sender.Agent, func(t *testing.T) {
			p := newNetPair(t)
			id, _, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "sender", Computer: "dev-b", Provider: "codex", Text: "Build", SenderAgent: sender.Agent, SenderModel: sender.Model})
			if err != nil {
				t.Fatal(err)
			}
			p.carry(t, true)
			for _, source := range []struct {
				st *Store
				id string
			}{{p.a.st, id}, {p.b.st, p.mirror(t, id).ID}} {
				feed, err := source.st.TaskFeed(source.id)
				if err != nil || len(feed.Items) == 0 || feed.Items[0].SenderAgent != sender.Agent || feed.Items[0].SenderModel != sender.Model {
					t.Fatalf("feed %+v, err %v", feed, err)
				}
			}
		})
	}
}

func TestRemoteTaskIsAcceptedByDefault(t *testing.T) {
	p := newNetPair(t)
	if on, err := p.b.st.NetAccept(); err != nil || !on {
		t.Fatalf("default %v %v", on, err)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	p.carry(t, true)
	p.mirror(t, id)
}

func TestRemoteTaskIsRefusedUnlessTheOwnerAllows(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(false); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	task, _ := p.a.st.TaskByID(id)
	if task.State != "running" || task.Computer != "dev-b" || task.SessionID != "" {
		t.Fatalf("remote task %+v", task)
	}
	// Nothing runs on the origin.
	if runs, _ := p.a.st.NextTaskRunIntents(10); len(runs) != 0 {
		t.Fatalf("origin has runs %v", runs)
	}
	p.carry(t, true)
	if tasks, _ := p.b.st.Tasks("Game", 10); len(tasks) != 0 {
		t.Fatalf("task accepted while not allowed: %+v", tasks)
	}
	p.carry(t, false)
	task, _ = p.a.st.TaskByID(id)
	if task.State != "failed" || !strings.Contains(task.Detail, "refused") {
		t.Fatalf("refused task %+v", task)
	}
	if got := kinds(p.a.events(t, AudienceCoordinator, 0)); got != "failed" {
		t.Fatalf("events %s", got)
	}
}

func TestRemoteTaskStartRefusals(t *testing.T) {
	p := newNetPair(t)
	for _, tc := range []struct{ computer, agent string }{{"dev-unknown", "codex"}, {"dev-b", "claude"}} {
		if tc.agent == "claude" {
			agents := []NetAgent{{Agent: "codex"}}
			if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Agents: agents}}); err != nil {
				t.Fatal(err)
			}
		}
		if _, _, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "x-" + tc.computer + tc.agent, Computer: tc.computer, Provider: tc.agent, Text: "t"}); !errors.Is(err, ErrRejected) {
			t.Fatalf("%+v accepted: %v", tc, err)
		}
	}
	if err := p.a.st.SetNetwork("", "", nil); err != nil {
		t.Fatal(err)
	}
	if _, _, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "no-net", Computer: "dev-b", Provider: "codex", Text: "t"}); !errors.Is(err, ErrRejected) {
		t.Fatalf("no network: %v", err)
	}
	if pending, _ := p.a.st.NetPending(testBroker, 10); len(pending) != 0 {
		t.Fatalf("refused starts queued messages %+v", pending)
	}
}

func TestRemoteTaskQuestionAnswerReport(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	// The same operation again returns the same task and sends nothing new.
	if again, created, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "op1", Computer: "dev-b", Provider: "codex", Text: "Build level 1"}); err != nil || created || again != id {
		t.Fatalf("repeat %s %v %v", again, created, err)
	}
	start := p.carry(t, true)
	if len(start) != 1 {
		t.Fatalf("start messages %+v", start)
	}
	m := p.mirror(t, id)
	if m.State != "running" || m.Provider != "codex" || m.Folder != p.b.folder || m.Text != "Build level 1" {
		t.Fatalf("mirror %+v", m)
	}
	// A start read twice creates nothing new.
	if err := p.b.st.ApplyNet(testBroker, start[0]); err != nil {
		t.Fatal(err)
	}
	if tasks, _ := p.b.st.Tasks("Game", 10); len(tasks) != 1 {
		t.Fatalf("duplicate mirror %+v", tasks)
	}
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	if task.Folder != p.b.folder || task.State != "running" {
		t.Fatalf("accepted %+v", task)
	}

	// The worker on b asks the owner.
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000b1")
	p.b.dispose(t, r, DispositionAskOwner, "Which level?")
	if _, err := p.b.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	m, _ = p.b.st.TaskByID(m.ID)
	if m.OpenQuestion == nil || !m.FromNetwork {
		t.Fatalf("question on b %+v", m)
	}
	// b's own coordinator and owner are not asked: the task is a's.
	if got := kinds(p.b.events(t, AudienceCoordinator, 0)) + kinds(p.b.events(t, AudienceOwner, 0)); got != "" {
		t.Fatalf("b's audiences got %s", got)
	}
	// Nobody answers it on b: the computer that started it does.
	if err := p.b.st.AnswerTask(m.ID, m.OpenQuestion.ID, "b1", "here", AudienceOwner); !errors.Is(err, ErrRejected) {
		t.Fatalf("local answer to another computer's task: %v", err)
	}
	p.carry(t, false)
	task, _ = p.a.st.TaskByID(id)
	if task.State != "waiting_owner" || task.OpenQuestion == nil || task.OpenQuestion.ID != m.OpenQuestion.ID || task.OpenQuestion.Text != "Which level?" {
		t.Fatalf("question on a %+v %+v", task, task.OpenQuestion)
	}
	owner := p.a.events(t, AudienceOwner, 0)
	if kinds(owner) != "question" || owner[0].QuestionID != task.OpenQuestion.ID {
		t.Fatalf("owner events %+v", owner)
	}
	if runs, _ := p.a.st.NextTaskRunIntents(10); len(runs) != 0 {
		t.Fatalf("question opened a run on a %v", runs)
	}
	feed, err := p.a.st.TaskFeed(id)
	if err != nil || feed.Task.OwnerQuestion == nil || feed.Task.Remote == nil || feed.Task.Remote.Name != "Ноутбук" {
		t.Fatalf("feed %+v %v", feed.Task, err)
	}

	if err := p.a.st.WindowAnswer(id, task.OpenQuestion.ID, "w1", "Level 2"); err != nil {
		t.Fatal(err)
	}
	if task, _ = p.a.st.TaskByID(id); task.State != "running" {
		t.Fatalf("answered %+v", task)
	}
	answer := p.carry(t, true)
	if len(answer) != 1 {
		t.Fatalf("answer messages %+v", answer)
	}
	// An answer read twice opens one run.
	if err := p.b.st.ApplyNet(testBroker, answer[0]); err != nil {
		t.Fatal(err)
	}
	if runs, _ := p.b.st.NextTaskRunIntents(10); len(runs) != 1 {
		t.Fatalf("runs on b %v", runs)
	}
	r2 := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000b1")
	brief, err := p.b.st.ReadTask(r2.ID, r2.Receipt, false)
	if err != nil || brief.Answer != "Level 2" {
		t.Fatalf("brief %+v %v", brief, err)
	}
	if err := p.b.st.RecordDisposition(r2.ID, r2.Receipt, DispositionReport, "Level 2 is built"); err != nil {
		t.Fatal(err)
	}
	if _, err := p.b.st.db.Exec(`UPDATE task_runs SET launched_at=? WHERE id=?`, time.Now().UTC().Add(-3*time.Minute).Format(time.RFC3339Nano), r.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := p.b.st.FinishTaskRun(r2.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	task, _ = p.a.st.TaskByID(id)
	if task.State != "done" || task.OpenQuestion != nil {
		t.Fatalf("done %+v", task)
	}
	since := time.Now().Add(-time.Hour)
	sender, err := p.a.st.UsageStats(since, time.Local, "dev-b")
	if err != nil {
		t.Fatal(err)
	}
	worker, err := p.b.st.UsageStats(since, time.Local, "local")
	if err != nil {
		t.Fatal(err)
	}
	from, to := sender.Ranked["longest"], worker.Ranked["longest"]
	if len(from) != 1 || len(to) != 1 || from[0].ID != id || from[0].DurationMS == nil || to[0].DurationMS == nil ||
		*from[0].DurationMS != *to[0].DurationMS || *from[0].DurationMS < 180000 {
		t.Fatalf("worker duration: %+v, sender duration: %+v", to, from)
	}
	events := p.a.events(t, AudienceCoordinator, 0)
	if kinds(events) != "owner_question,owner_answered,report" || events[2].Text != "Level 2 is built" || events[1].Text != "Level 2" {
		t.Fatalf("report %+v", events)
	}
	feed, _ = p.a.st.TaskFeed(id)
	var got []string
	for _, it := range feed.Items {
		got = append(got, it.Kind+":"+it.Author)
	}
	if strings.Join(got, ",") != "task:coordinator,accepted:messenger,question:worker,answer:owner,report:worker" {
		t.Fatalf("feed items %v", got)
	}
}

func TestRemoteTaskCancel(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	// Cancelled before its start left: cancelled at once, nothing is sent.
	early := p.startRemote(t, "early", "codex", "Never sent")
	if state, err := p.a.st.CancelTask(early); err != nil || state != "cancelled" {
		t.Fatalf("early cancel %s %v", state, err)
	}
	if pending, _ := p.a.st.NetPending(testBroker, 10); len(pending) != 0 {
		t.Fatalf("withdrawn start still queued %+v", pending)
	}

	id := p.startRemote(t, "op", "codex", "Long job")
	p.carry(t, true)
	p.carry(t, false)
	m := p.mirror(t, id)
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000c1")
	if state, err := p.a.st.CancelTask(id); err != nil || state != "cancelling" {
		t.Fatalf("cancel %s %v", state, err)
	}
	// A repeated cancel sends nothing new.
	if state, _ := p.a.st.CancelTask(id); state != "cancelling" {
		t.Fatalf("repeat cancel %s", state)
	}
	if task, _ := p.a.st.TaskByID(id); task.State != "running" {
		t.Fatalf("cancelled before the other computer confirmed: %+v", task)
	}
	assertCancelState := func(want string) {
		t.Helper()
		feed, err := p.a.st.TaskFeed(id)
		if err != nil || feed.Task.Remote == nil || feed.Task.Remote.CancelState != want {
			t.Fatalf("stop status: %+v, want %s (%v)", feed.Task.Remote, want, err)
		}
	}
	assertCancelState("queued")
	before, err := p.a.st.WindowChanges(context.Background(), "Game", id)
	if err != nil {
		t.Fatal(err)
	}
	if sent := p.carry(t, true); len(sent) != 1 {
		t.Fatalf("cancel messages %+v", sent)
	}
	assertCancelState("sent")
	after, err := p.a.st.WindowChanges(context.Background(), "Game", id)
	if err != nil || after.Window == before.Window {
		t.Fatalf("broker receipt did not wake the window: %+v %v", after, err)
	}
	if runs, _ := p.b.st.CancelRequestedRuns(); len(runs) != 1 || runs[0].ID != r.ID {
		t.Fatalf("cancel not requested on b %+v", runs)
	}
	ev := cleanExit
	ev.Cancelled = true
	if _, err := p.b.st.FinishTaskRun(r.ID, ev); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	if task, _ := p.a.st.TaskByID(id); task.State != "cancelled" {
		t.Fatalf("not cancelled %+v", task)
	}
}

func TestRemoteAnswerAfterTheOwnerThereCancelled(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op", "codex", "Ask")
	p.carry(t, true)
	p.carry(t, false)
	m := p.mirror(t, id)
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000d1")
	p.b.dispose(t, r, DispositionAsk, "Which?")
	if _, err := p.b.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	if task.State != "waiting_coordinator" || task.OpenQuestion == nil {
		t.Fatalf("waiting %+v", task)
	}
	// The owner of b stops the work on b, while a answers.
	if state, err := p.b.st.CancelTask(m.ID); err != nil || state != "cancelled" {
		t.Fatalf("cancel on b %s %v", state, err)
	}
	if err := p.a.st.AnswerTask(id, task.OpenQuestion.ID, "a1", "This one", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	p.carry(t, false)
	task, _ = p.a.st.TaskByID(id)
	if task.State != "cancelled" {
		t.Fatalf("after cancel on b %+v", task)
	}
}

func TestUndeliverableMessages(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	// A start whose recipient left: it never ran there.
	id := p.startRemote(t, "gone", "codex", "x")
	pending, _ := p.a.st.NetPending(testBroker, 10)
	if err := p.a.st.NetUndeliverable(pending[0].Seq); err != nil {
		t.Fatal(err)
	}
	if task, _ := p.a.st.TaskByID(id); task.State != "failed" {
		t.Fatalf("undeliverable start %+v", task)
	}
	// A cancel that cannot arrive: the outcome there is unknown.
	id = p.startRemote(t, "op", "codex", "y")
	p.carry(t, true)
	p.carry(t, false)
	if _, err := p.a.st.CancelTask(id); err != nil {
		t.Fatal(err)
	}
	pending, _ = p.a.st.NetPending(testBroker, 10)
	if err := p.a.st.NetUndeliverable(pending[0].Seq); err != nil {
		t.Fatal(err)
	}
	if task, _ := p.a.st.TaskByID(id); task.State != "blocked" {
		t.Fatalf("undeliverable cancel %+v", task)
	}
}

func TestNetPeersAndAcceptSetting(t *testing.T) {
	p := newNetPair(t)
	peers, err := p.a.st.NetPeers()
	if err != nil || len(peers) != 1 || peers[0].Name != "Ноутбук" || len(peers[0].Agents) != 2 {
		t.Fatalf("peers %+v %v", peers, err)
	}
	if err := p.b.st.SetNetAccept(false); err != nil {
		t.Fatal(err)
	}
	if on, _ := p.b.st.NetAccept(); on {
		t.Fatal("still accepting after turning it off")
	}
	agents, err := p.a.st.ProjectAgents("Game")
	if err != nil {
		t.Fatal(err)
	}
	list := agents["computers"].([]ComputerSummary)
	if len(list) != 2 || list[1].Computer != "dev-b" || list[1].This || !list[1].Online {
		t.Fatalf("list_agents %+v", list)
	}
}

// D-055: the computer that started a task sees that it was accepted and the
// worker's progress lines from the computer that runs it.
func TestRemoteTaskProgressReachesTheStarter(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	p.carry(t, true)
	p.carry(t, false)
	m := p.mirror(t, id)
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000b1")
	p.carry(t, false) // first launch observation
	if err := p.b.st.AppendTaskRunItem(r.ID, "thinking_start", "first", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.AppendTaskRunItem(r.ID, "thinking_end", "first", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.AppendTaskRunItem(r.ID, "text", "", "Reading the level files", ""); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.AppendTaskRunItem(r.ID, "command_start", "cmd-1", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.AppendTaskRunItem(r.ID, "tool", "Команда", "ls levels", "List level files"); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.AppendTaskRunItem(r.ID, "command_end", "cmd-1", "", ""); err != nil {
		t.Fatal(err)
	}
	sent := p.carry(t, false)
	if len(sent) != 6 {
		t.Fatalf("progress messages %d", len(sent))
	}
	// A message read twice is applied once.
	if err := p.a.st.ApplyNet(testBroker, sent[0]); err != nil {
		t.Fatal(err)
	}
	f, err := p.a.st.TaskFeed(id)
	if err != nil {
		t.Fatal(err)
	}
	var kinds []string
	for _, it := range f.Items {
		kinds = append(kinds, it.Kind+":"+it.Text)
	}
	want := "task:Build level 1|accepted:Ноутбук|thinking_start:|thinking_end:|text:Reading the level files|command_start:|tool:ls levels|command_end:"
	if got := strings.Join(kinds, "|"); got != want {
		t.Fatalf("feed\n got %s\nwant %s", got, want)
	}
	if f.Items[6].Title != "Команда" || f.Items[6].Description != "List level files" {
		t.Fatalf("tool title %+v", f.Items[6])
	}
	if f.Items[5].Title != "cmd-1" || f.Items[7].Title != "cmd-1" {
		t.Fatalf("command activity %+v %+v", f.Items[5], f.Items[7])
	}
	// Progress is for the window only: the coordinator gets no event for it.
	for _, e := range p.a.events(t, AudienceCoordinator, 0) {
		if e.Kind == "text" || e.Kind == "tool" || e.Kind == "progress" {
			t.Fatalf("coordinator event %+v", e)
		}
	}
	// A task of this computer sends nothing.
	before, _ := p.a.st.NetPending(testBroker, 100)
	local := p.a.start(t, "op-local", "codex", "Local work")
	lr := p.a.launch(t, local, "019a0000-0000-7000-8000-0000000000c1")
	if err := p.a.st.AppendTaskRunItem(lr.ID, "text", "", "local line", ""); err != nil {
		t.Fatal(err)
	}
	if after, _ := p.a.st.NetPending(testBroker, 100); len(after) != len(before) {
		t.Fatalf("a local item was sent: %d -> %d", len(before), len(after))
	}
}

// T-094, D-109: a task of another computer takes the agent's «Любые
// команды» unless the owner turned that off for network tasks.
func TestRemoteTaskFullAccessFollowsTheNetworkSwitch(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetAgentFullAccess("codex", true); err != nil {
		t.Fatal(err)
	}
	if on, err := p.b.st.NetFullAccess(); err != nil || !on {
		t.Fatalf("default %v %v", on, err)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	p.carry(t, true)
	if m := p.mirror(t, id); !m.FullAccess {
		t.Fatalf("network task without full access by default: %+v", m)
	}
	if err := p.b.st.SetNetFullAccess(false); err != nil {
		t.Fatal(err)
	}
	id2 := p.startRemote(t, "op2", "codex", "Build level 2")
	p.carry(t, true)
	if m := p.mirror(t, id2); m.FullAccess {
		t.Fatalf("network task with full access after it was turned off: %+v", m)
	}
	// A local task of b still has it.
	local := p.b.start(t, "op-local", "codex", "Local work")
	if lt, _ := p.b.st.TaskByID(local); !lt.FullAccess {
		t.Fatalf("local task %+v", lt)
	}
	if err := p.b.st.SetNetFullAccess(true); err != nil {
		t.Fatal(err)
	}
	id3 := p.startRemote(t, "op3", "codex", "Build level 3")
	p.carry(t, true)
	if m := p.mirror(t, id3); !m.FullAccess {
		t.Fatalf("allowed network task %+v", m)
	}
}

// Audit 2026-11-09: a message with ids that could not travel back is
// ignored, and an op id the broker would refuse is replaced by a stable one,
// so one message can never stop the outbox.
func TestBadNetIdsCannotBlockTheOutbox(t *testing.T) {
	p := newNetPair(t)
	for i, task := range []string{"a b", strings.Repeat("x", 150), ""} {
		body := `{"kind":"start","task":"` + task + `","project":"Game","provider":"codex","text":"x"}`
		if err := p.b.st.ApplyNet(testBroker, NetIncoming{Seq: int64(i + 1), From: HostPeerID, OpID: "op-bad-" + string(rune('a'+i)), Body: []byte(body)}); err != nil {
			t.Fatal(err)
		}
	}
	if pending, _ := p.b.st.NetPending(testBroker, 100); len(pending) != 0 {
		t.Fatalf("replies queued for bad ids: %+v", pending)
	}
	if tasks, _ := p.b.st.Tasks("Game", 10); len(tasks) != 0 {
		t.Fatalf("tasks %+v", tasks)
	}
	for _, op := range []string{"reply.dev b.task", strings.Repeat("y", 200), "ok.op-1"} {
		got := safeNetOp(op)
		if !netOpID.MatchString(got) || safeNetOp(op) != got {
			t.Fatalf("%q -> %q", op, got)
		}
		if op == "ok.op-1" && got != op {
			t.Fatalf("valid op changed: %q", got)
		}
	}
}

// T-092: after a restart the computers of the network stay listed as
// reconnecting, and a task for one is accepted and waits for it.
func TestPeersStayListedWhileReconnecting(t *testing.T) {
	p := newNetPair(t)
	// The server restarted: b is listed but has not reported yet.
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: -1}}); err != nil {
		t.Fatal(err)
	}
	peers, _ := p.a.st.NetPeers()
	if len(peers) != 1 || !peers[0].Reconnecting || len(peers[0].Agents) != 2 {
		t.Fatalf("peers %+v", peers)
	}
	// This computer restarted and has no list yet.
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, nil); err != nil {
		t.Fatal(err)
	}
	view, err := p.a.st.ProjectAgents("Game")
	if err != nil {
		t.Fatal(err)
	}
	computers := view["computers"].([]ComputerSummary)
	if len(computers) != 2 || !computers[1].Reconnecting || computers[1].Online {
		t.Fatalf("list_agents %+v", computers)
	}
	id := p.startRemote(t, "op1", "codex", "Build level 1")
	if pending, _ := p.a.st.NetPending(testBroker, 10); len(pending) != 1 {
		t.Fatalf("start not queued for %s: %+v", id, pending)
	}
	// Back: the flag goes.
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Agents: []NetAgent{{Agent: "codex"}}}}); err != nil {
		t.Fatal(err)
	}
	if peers, _ := p.a.st.NetPeers(); len(peers) != 1 || peers[0].Reconnecting {
		t.Fatalf("back %+v", peers)
	}
	// Gone longer than the grace: dropped.
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := p.a.st.db.Exec(`UPDATE net_peers SET missing_since='2000-01-01T00:00:00Z'`); err != nil {
		t.Fatal(err)
	}
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, nil); err != nil {
		t.Fatal(err)
	}
	if peers, _ := p.a.st.NetPeers(); len(peers) != 0 {
		t.Fatalf("stale peer kept %+v", peers)
	}
	// Another network forgets the old computers at once.
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Agents: []NetAgent{{Agent: "codex"}}}}); err != nil {
		t.Fatal(err)
	}
	if err := p.a.st.SetNetwork("brk-00000000000000bb", HostPeerID, nil); err != nil {
		t.Fatal(err)
	}
	if peers, _ := p.a.st.NetPeers(); len(peers) != 0 {
		t.Fatalf("other network %+v", peers)
	}
}

// T-093: list_agents explains empty models and a missing limit.
func TestListAgentsExplainsEmptyFields(t *testing.T) {
	p := newNetPair(t)
	view, _ := p.a.st.ProjectAgents("Game")
	other := view["computers"].([]ComputerSummary)[1]
	for _, a := range other.Agents {
		if a.LimitNote == "" || (a.Agent == "codex" && a.ModelsNote == "") {
			t.Fatalf("agent %+v", a)
		}
	}
	if other.Folder != "" || !strings.Contains(other.Note, "older Messenger") {
		t.Fatalf("computer %+v", other)
	}
}

// Row 26: when the other computer refuses an answer and its question is
// still open there, the question opens here again instead of blocking the
// task, and a second answer goes through.
func TestRefusedAnswerOpensTheQuestionAgain(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op", "codex", "Ask")
	p.carry(t, true)
	p.carry(t, false)
	m := p.mirror(t, id)
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000d2")
	p.b.dispose(t, r, DispositionAsk, "Which?")
	if _, err := p.b.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	q := task.OpenQuestion.ID
	if err := p.a.st.AnswerTask(id, q, "a1", "This one", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	// The answer is lost on the way; b refuses it as a computer before 0.61
	// did, with no state.
	pending, _ := p.a.st.NetPending(testBroker, 10)
	for _, msg := range pending {
		if err := p.a.st.NetSent(msg.Seq); err != nil {
			t.Fatal(err)
		}
	}
	body, _ := json.Marshal(netBody{Kind: "answer_refused", Task: id, Question: q, Reason: "rejected: this question is for the owner"})
	p.seq++
	if err := p.a.st.ApplyNet(testBroker, NetIncoming{Seq: p.seq, From: "dev-b", OpID: "refused-1", Body: body}); err != nil {
		t.Fatal(err)
	}
	task, _ = p.a.st.TaskByID(id)
	if task.State != "waiting_coordinator" || task.OpenQuestion == nil || task.OpenQuestion.ID != q {
		t.Fatalf("after the refusal %+v", task)
	}
	// A second answer reaches b and the worker goes on.
	if err := p.a.st.AnswerTask(id, q, "a2", "That one", AudienceCoordinator); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	if mt, _ := p.b.st.TaskByID(m.ID); mt.State != "running" {
		t.Fatalf("copy on b %+v", mt)
	}
	// An answer refused because it was already answered there keeps the
	// old rule: blocked, nothing retried.
	body, _ = json.Marshal(netBody{Kind: "answer_refused", Task: id, Question: q, Reason: "rejected: this question was already answered", State: "answered"})
	p.seq++
	if err := p.a.st.ApplyNet(testBroker, NetIncoming{Seq: p.seq, From: "dev-b", OpID: "refused-2", Body: body}); err != nil {
		t.Fatal(err)
	}
	if task, _ = p.a.st.TaskByID(id); task.State != "blocked" {
		t.Fatalf("after an answered refusal %+v", task)
	}
}

// T-174: messages to a computer that is not in the network are retired once
// they have waited out the reconnect grace. A listed computer keeps its
// mail, and a message that is still young is kept too.
func TestReleaseAbsentOutbox(t *testing.T) {
	p := newNetPair(t)
	id, _, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "live", Computer: "dev-b", Provider: "codex", Text: "stay"})
	if err != nil {
		t.Fatal(err)
	}
	old := time.Now().UTC().Add(-reconnectGrace - time.Minute).Format(time.RFC3339Nano)
	young := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339Nano)
	insert := func(op, to, kind, at string) {
		t.Helper()
		if _, err := p.a.st.db.Exec(`INSERT INTO net_outbox(broker,recipient,op_id,kind,task_id,body,created_at) VALUES (?,?,?,?,?,?,?)`,
			testBroker, to, op, kind, id, `{"kind":"`+kind+`"}`, at); err != nil {
			t.Fatal(err)
		}
	}
	insert("progress.old", "dev-28b4", "progress", old)
	insert("progress.young", "dev-28b4", "progress", young)
	insert("progress.listed", "dev-b", "progress", old)
	n, recipients, err := p.a.st.ReleaseAbsentOutbox(time.Now())
	if err != nil || n != 1 || len(recipients) != 1 || recipients[0] != "dev-28b4" {
		t.Fatalf("released %d %v %v", n, recipients, err)
	}
	pending, err := p.a.st.NetPending(testBroker, 20)
	if err != nil {
		t.Fatal(err)
	}
	left := map[string]bool{}
	for _, m := range pending {
		left[m.OpID] = true
	}
	if left["progress.old"] || !left["progress.young"] || !left["progress.listed"] || !left["start."+id] {
		t.Fatalf("outbox %+v", pending)
	}
}

func TestNetDescribeRefusalReason(t *testing.T) {
	desc, _ := NetDescribe([]byte(`{"kind":"refused","task":"task-94272a3f26ba57b1","reason":"the project folder is missing on this computer"}`))
	if desc != "refused task-94272a3f26ba57b1 because: the project folder is missing on this computer" {
		t.Fatal(desc)
	}
}

// A computer the server still lists but that has not reported for longer
// than the reconnect grace (asleep) keeps its mail: its task is not failed.
func TestReleaseAbsentOutboxKeepsAsleepComputer(t *testing.T) {
	p := newNetPair(t)
	id, _, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "asleep", Computer: "dev-b", Provider: "codex", Text: "stay"})
	if err != nil {
		t.Fatal(err)
	}
	agents := []NetAgent{{Agent: "codex"}}
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1200, Agents: agents}}); err != nil {
		t.Fatal(err)
	}
	if _, err := p.a.st.db.Exec(`UPDATE net_outbox SET created_at=?`, time.Now().UTC().Add(-reconnectGrace-time.Minute).Format(time.RFC3339Nano)); err != nil {
		t.Fatal(err)
	}
	if n, _, err := p.a.st.ReleaseAbsentOutbox(time.Now()); err != nil || n != 0 {
		t.Fatalf("released %d %v", n, err)
	}
	var state string
	if err := p.a.st.db.QueryRow(`SELECT state FROM tasks WHERE id=?`, id).Scan(&state); err != nil || state != "running" {
		t.Fatalf("task %s %v", state, err)
	}
}

// T-186: the giver's shared list says where a sent task runs, so a third
// computer shows the same place as the giver.
func TestSharedTaskSaysWhereItRuns(t *testing.T) {
	p := newNetPair(t)
	id := p.startRemote(t, "where", "codex", "Build")
	local, _, err := p.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "here", Provider: "codex", Text: "Local"})
	if err != nil {
		t.Fatal(err)
	}
	mine, err := p.a.st.SharedTasks(time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]NetTask{}
	for _, task := range mine {
		got[task.ID] = task
	}
	if r := got[id]; r.RunsOnPeer != "dev-b" || r.RunsOn == "" {
		t.Fatalf("sent task %+v", r)
	}
	if l := got[local]; l.RunsOnPeer != "" || l.RunsOn != "" {
		t.Fatalf("local task %+v", l)
	}
}

// T-210: the window's op id ("window-<question>-<uuid>") is wrapped twice on
// the way to the computer that runs the task and passed 128 characters
// there; the owner's answer was refused.
func TestRemoteAnswerWithLongWindowOpID(t *testing.T) {
	p := newNetPair(t)
	if err := p.b.st.SetNetAccept(true); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "op", "codex", "Ask")
	p.carry(t, true)
	p.carry(t, false)
	m := p.mirror(t, id)
	r := p.b.launch(t, m.ID, "019a0000-0000-7000-8000-0000000000d2")
	p.b.dispose(t, r, DispositionAsk, "Which?")
	if _, err := p.b.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	task, _ := p.a.st.TaskByID(id)
	if task.OpenQuestion == nil {
		t.Fatalf("no question %+v", task)
	}
	op := "window-" + task.OpenQuestion.ID + "-" + strings.Repeat("0123456789abcdef", 6)
	if len(op) > 128 {
		t.Fatalf("test op id %d characters", len(op))
	}
	sender := MessageSender{Agent: "codex", Model: "gpt-6.2-sol"}
	if err := p.a.st.AnswerTask(id, task.OpenQuestion.ID, op, "This one", AudienceCoordinator, sender); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	p.carry(t, false)
	if mm, _ := p.b.st.TaskByID(m.ID); mm.State != "running" && mm.State != "queued" {
		t.Fatalf("answer not taken there %+v", mm)
	}
	if task, _ = p.a.st.TaskByID(id); task.State == "blocked" || task.OpenQuestion != nil {
		t.Fatalf("answer refused %+v", task)
	}
	assertTaskMessageSender(t, p.a.st, id, "answer", "This one", sender)
	assertTaskMessageSender(t, p.b.st, m.ID, "answer", "This one", sender)
}
