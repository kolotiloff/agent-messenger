package supervisor

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/mcp"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

type taskHarness struct {
	t                    *testing.T
	root, folder, logDir string
	st                   *core.Store
	errc                 chan error
	cancel               context.CancelFunc
}

// newTaskHarness prepares a project "Game" with a folder, registers the test
// binary as the Claude and Codex worker (messenger-only profile), and starts
// a client with the given launcher. The worker behaves as mode says.
func newTaskHarness(t *testing.T, mode string, launcher Launcher) *taskHarness {
	t.Helper()
	isolateUser(t)
	old := core.TemporaryFolder
	core.TemporaryFolder = func(string) bool { return false }
	t.Cleanup(func() { core.TemporaryFolder = old })
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	root, err := os.MkdirTemp("", "tk")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(root) })
	h := &taskHarness{t: t, root: root, logDir: mkdir(t, filepath.Join(t.TempDir(), "log"))}
	h.folder = mkdir(t, filepath.Join(t.TempDir(), "game"))
	// The store keeps the folder with symlinks resolved (/tmp is a link on
	// macOS), and the worker runs there.
	if h.folder, err = filepath.EvalSymlinks(h.folder); err != nil {
		t.Fatal(err)
	}
	t.Setenv("MESSENGER_TASK_FIXTURE", mode)
	t.Setenv("MESSENGER_TASK_LOG", filepath.Join(h.logDir, "runs.jsonl"))
	t.Setenv("MESSENGER_TASK_DIR", h.logDir)
	st, err := core.Open(filepath.Join(root, dbName))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	h.st = st
	if err := st.CreateProject("Game", h.folder); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"claude", "codex", "cursor"} {
		if err := st.SetComputerAgent(p, self, "", "messenger-only"); err != nil {
			t.Fatal(err)
		}
	}
	h.start(launcher)
	return h
}

func (h *taskHarness) start(launcher Launcher) {
	ctx, cancel := context.WithCancel(context.Background())
	h.cancel = cancel
	h.errc = make(chan error, 1)
	go func() { h.errc <- Run(ctx, h.root, launcher) }()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if socketAccepts(h.root) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	h.t.Fatal("command socket was not created")
}

func (h *taskHarness) stop() {
	h.t.Helper()
	_, _ = control.Call(h.root, control.Request{Cmd: "shutdown"})
	select {
	case <-h.errc:
	case <-time.After(10 * time.Second):
		h.cancel()
		h.t.Fatal("supervisor did not exit")
	}
}

func (h *taskHarness) startTask(op, provider, text string) string {
	h.t.Helper()
	id, created, err := h.st.StartTask(core.StartTaskRequest{Project: "Game", OpID: op, Provider: provider, Text: text})
	if err != nil || !created {
		h.t.Fatalf("start %v %v", created, err)
	}
	return id
}

func (h *taskHarness) waitState(id string, states ...string) core.Task {
	h.t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	var task core.Task
	for time.Now().Before(deadline) {
		var err error
		task, err = h.st.TaskByID(id)
		if err != nil {
			h.t.Fatal(err)
		}
		for _, s := range states {
			if task.State == s {
				return task
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	runs, _ := h.st.TaskRuns(id)
	h.t.Fatalf("task %s is %s (%s), want %v; runs %+v", id, task.State, task.Detail, states, runs)
	return task
}

type loggedRun struct {
	Args        []string `json:"args"`
	Cwd         string   `json:"cwd"`
	WorkerRun   string   `json:"worker_run"`
	Sandbox     string   `json:"sandbox"`
	Resumed     string   `json:"resumed"`
	Environment string   `json:"environment"`
	CursorData  string   `json:"cursor_data"`
}

func (h *taskHarness) runs() []loggedRun {
	raw, _ := os.ReadFile(filepath.Join(h.logDir, "runs.jsonl"))
	var out []loggedRun
	for _, line := range strings.Split(strings.TrimSpace(string(raw)), "\n") {
		if line == "" {
			continue
		}
		var r loggedRun
		if json.Unmarshal([]byte(line), &r) == nil {
			out = append(out, r)
		}
	}
	return out
}

func taskReservations(t *testing.T) []recordedRun {
	t.Helper()
	runs, err := loadRuns()
	if err != nil {
		t.Fatal(err)
	}
	var out []recordedRun
	for _, r := range runs {
		if r.TaskRunID != "" {
			out = append(out, r)
		}
	}
	return out
}

// waitNoTaskReservations waits for the client to retire the reservations: it
// does so just after the verified state is committed, so a test that saw the
// final state may still find them for a moment.
func waitNoTaskReservations(t *testing.T) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		r := taskReservations(t)
		if len(r) == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("reservations %+v", r)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func coordinatorEvents(t *testing.T, st *core.Store) []core.TaskEvent {
	t.Helper()
	events, _, err := st.TaskEvents("Game", core.AudienceCoordinator, 0, 100)
	if err != nil {
		t.Fatal(err)
	}
	return events
}

func hasArgs(args []string, want ...string) bool {
	joined := "\x00" + strings.Join(args, "\x00") + "\x00"
	return strings.Contains(joined, "\x00"+strings.Join(want, "\x00")+"\x00")
}

func TestCodexWorkerReportsItsDefaultModel(t *testing.T) {
	h := newTaskHarness(t, "report-model", AdapterLauncher{AllowTasks: true})
	cli, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if err := h.st.SetComputerAgent("codex", cli, h.logDir, "messenger-only"); err != nil {
		t.Fatal(err)
	}
	id := h.startTask("model", "codex", "Work on the grid")
	h.waitState(id, "done")
	deadline := time.Now().Add(5 * time.Second)
	var task core.Task
	for time.Now().Before(deadline) {
		task, err = h.st.TaskByID(id)
		if err != nil {
			t.Fatal(err)
		}
		if task.RanModel != "" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if task.Model != "" || task.RanModel != "gpt-6.2-astra[effort=high]" {
		t.Fatalf("default request and reported model: %+v", task)
	}
	waitNoTaskReservations(t)
	h.stop()
}

func TestCodexTaskStreamsBeforeCompletion(t *testing.T) {
	h := newTaskHarness(t, "stream", AdapterLauncher{AllowTasks: true})
	defer h.stop()
	cli, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if err := h.st.SetComputerAgent("codex", cli, "", "worker"); err != nil {
		t.Fatal(err)
	}
	id := h.startTask("stream", "codex", "Report")
	deadline := time.Now().Add(5 * time.Second)
	for {
		feed, err := h.st.TaskFeed(id)
		if err != nil {
			t.Fatal(err)
		}
		if len(feed.Items) > 2 {
			if len(feed.Items) != 3 || feed.Items[1].Kind != "text_delta" || feed.Items[1].Text != "Первый " ||
				feed.Items[2].Kind != "text_delta" || feed.Items[2].Text != "ответ" {
				t.Fatalf("expected only the two public fragments, got %+v", feed.Items)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("no public fragment before the worker completed")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err := os.WriteFile(filepath.Join(h.logDir, "finish-stream"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	h.waitState(id, "done")
	feed, err := h.st.TaskFeed(id)
	if err != nil {
		t.Fatal(err)
	}
	var fullText string
	for _, item := range feed.Items {
		if item.Kind == "text" {
			fullText = item.Text
		}
	}
	if fullText != "Первый ответ" {
		t.Fatalf("missing final text: %+v", feed.Items)
	}
	waitNoTaskReservations(t)
}

func TestCodexPersonalChatAcceptsFinalAppServerReply(t *testing.T) {
	h := newTaskHarness(t, "plain-chat-reply", AdapterLauncher{AllowTasks: true})
	defer h.stop()
	cli, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if err := h.st.SetComputerAgent("codex", cli, "", "worker"); err != nil {
		t.Fatal(err)
	}
	id, _, err := h.st.StartTask(core.StartTaskRequest{
		Project: "Game", Provider: "codex", OpID: "direct", Text: "тестовый запрос раз 2-3", ByOwner: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	h.waitState(id, "done")
	feed, err := h.st.TaskFeed(id)
	if err != nil {
		t.Fatal(err)
	}
	last := feed.Items[len(feed.Items)-1]
	if !feed.Task.CanContinue || !feed.Task.KeepOpen || last.Kind != "report" || !last.Verified || last.Text != "Что именно проверить?" {
		t.Fatalf("direct chat: %+v", feed)
	}

	assigned := h.startTask("assignment", "codex", "Check the menu")
	h.waitState(assigned, "failed")
	events := coordinatorEvents(t, h.st)
	lastEvent := events[len(events)-1]
	if lastEvent.TaskID != assigned || lastEvent.Kind != "failed" || !strings.Contains(lastEvent.Text, "ended without sending its report") {
		t.Fatalf("coordinator events: %+v", events)
	}
	waitNoTaskReservations(t)
}

func TestTaskWorkerReportsAndIsVerified(t *testing.T) {
	for _, provider := range []string{"claude", "codex", "cursor"} {
		t.Run(provider, func(t *testing.T) {
			h := newTaskHarness(t, "report", AdapterLauncher{AllowTasks: true})
			id := h.startTask("op-1", provider, "Fix the menu")
			task := h.waitState(id, "done")
			events := coordinatorEvents(t, h.st)
			last := events[len(events)-1]
			if last.Kind != "report" || last.Text != "done: Fix the menu" {
				t.Fatalf("events %+v", events)
			}
			runs := h.runs()
			if len(runs) != 1 || runs[0].Cwd != h.folder {
				t.Fatalf("runs %+v", runs)
			}
			// D-050: the coordinator server lists no tools inside a worker run.
			if runs[0].WorkerRun == "" {
				t.Fatal("the worker run is not marked")
			}
			if provider == "claude" && !hasArgs(runs[0].Args, "--session-id", task.SessionID) {
				t.Fatalf("Claude did not get its recorded id: %v", runs[0].Args)
			}
			if provider != "claude" && (task.SessionID == "" || hasArgs(runs[0].Args, "resume") || strings.Contains(strings.Join(runs[0].Args, " "), "--resume")) {
				t.Fatalf("%s identity %q args %v", provider, task.SessionID, runs[0].Args)
			}
			// Exit and an empty group were observed: the reservation is retired.
			waitNoTaskReservations(t)
			h.stop()
		})
	}
}

// Start a normal worker through the supervisor so the persisted task policy
// is checked at the actual process boundary, including the default case.
func TestRequestedTaskAccessReachesWorkerProcess(t *testing.T) {
	for _, provider := range []struct {
		name           string
		standard, full []string
	}{
		{"claude", []string{"--permission-mode", "acceptEdits"}, []string{"--permission-mode", "bypassPermissions"}},
		{"codex", []string{"workspace-write"}, []string{"danger-full-access"}},
		{"cursor", []string{"--sandbox", "enabled"}, []string{"--sandbox", "disabled"}},
	} {
		t.Run(provider.name, func(t *testing.T) {
			h := newTaskHarness(t, "report", AdapterLauncher{AllowTasks: true})
			defer h.stop()
			cli, err := os.Executable()
			if err != nil {
				t.Fatal(err)
			}
			if err := h.st.SetComputerAgent(provider.name, cli, "", "worker"); err != nil {
				t.Fatal(err)
			}
			for index, test := range []struct {
				access    string
				allowFull bool
				want      []string
			}{
				{"full", false, provider.standard},
				{"standard", true, provider.standard},
				{"", true, provider.full},
			} {
				if err := h.st.SetAgentFullAccess(provider.name, test.allowFull); err != nil {
					t.Fatal(err)
				}
				id, _, err := h.st.StartTask(core.StartTaskRequest{Project: "Game", OpID: fmt.Sprintf("access-%d", index), Provider: provider.name, Text: "Report", Access: test.access})
				if err != nil {
					t.Fatal(err)
				}
				h.waitState(id, "done")
				runs := h.runs()
				if len(runs) != index+1 {
					t.Fatalf("expected %d runs, got %d", index+1, len(runs))
				}
				if provider.name == "codex" {
					if runs[index].Sandbox != test.want[0] {
						t.Fatalf("access %q, full allowed %t: sandbox %q, want %q", test.access, test.allowFull, runs[index].Sandbox, test.want[0])
					}
				} else if !hasArgs(runs[index].Args, test.want...) {
					t.Fatalf("access %q, full allowed %t: missing worker flags %v", test.access, test.allowFull, test.want)
				}
			}
			waitNoTaskReservations(t)
		})
	}
}

// The worker's last line is read even when it exits right after writing it.
func TestTaskOutputIsReadToTheEnd(t *testing.T) {
	for i := 0; i < 3; i++ {
		h := newTaskHarness(t, "chatty", AdapterLauncher{AllowTasks: true})
		id := h.startTask(fmt.Sprintf("op-%d", i), "codex", "Fix the menu")
		h.waitState(id, "done")
		h.stop()
	}
}

func TestTaskQuestionResumesTheSameConversation(t *testing.T) {
	for _, test := range []struct{ provider, profile string }{
		{"claude", "messenger-only"}, {"codex", "messenger-only"}, {"cursor", "messenger-only"},
		{"claude", "worker"}, {"codex", "worker"}, {"cursor", "worker"},
	} {
		provider := test.provider
		t.Run(provider+"/"+test.profile, func(t *testing.T) {
			h := newTaskHarness(t, "ask-then-report", AdapterLauncher{AllowTasks: true})
			defer h.stop()
			cli, err := os.Executable()
			if err != nil {
				t.Fatal(err)
			}
			environment, err := PrepareAgentProfile(h.root, provider)
			if err != nil {
				t.Fatal(err)
			}
			if err := h.st.SetComputerAgent(provider, cli, environment, test.profile); err != nil {
				t.Fatal(err)
			}
			id := h.startTask("op-1", provider, "Build level")
			task := h.waitState(id, "waiting_coordinator")
			if task.OpenQuestion == nil || task.OpenQuestion.Text != "Which level?" {
				t.Fatalf("question %+v", task.OpenQuestion)
			}
			// Waiting for an answer runs no process.
			time.Sleep(200 * time.Millisecond)
			if len(h.runs()) != 1 {
				t.Fatal("a run started while waiting")
			}
			if err := h.st.SetComputerAgent(provider, cli, "", test.profile); err != nil {
				t.Fatal(err)
			}
			if err := h.st.AnswerTask(id, task.OpenQuestion.ID, "ans-1", "Level 2", core.AudienceCoordinator); err != nil {
				t.Fatal(err)
			}
			if err := h.st.AnswerTask(id, task.OpenQuestion.ID, "ans-1", "Level 2", core.AudienceCoordinator); err != nil {
				t.Fatal(err)
			}
			done := h.waitState(id, "done")
			events := coordinatorEvents(t, h.st)
			if last := events[len(events)-1]; last.Text != "done with Level 2 for Which level?" {
				t.Fatalf("report %+v", last)
			}
			runs := h.runs()
			if len(runs) != 2 {
				t.Fatalf("runs %d", len(runs))
			}
			for _, run := range runs {
				if run.Environment != environment || (provider == "cursor" && run.CursorData != environment) {
					t.Fatalf("task lost its original profile: %+v", run)
				}
			}
			if task.SessionID == "" || done.SessionID != task.SessionID {
				t.Fatal("task session binding changed")
			}
			resumeFlag := []string{"--resume", done.SessionID}
			switch provider {
			case "codex":
				resumeFlag = []string{"resume", done.SessionID}
			case "cursor":
				resumeFlag = []string{"--resume=" + done.SessionID}
			}
			if provider == "codex" && test.profile == "worker" {
				if runs[1].Resumed != task.SessionID || done.SessionID != task.SessionID {
					t.Fatalf("worker did not resume the same conversation")
				}
			} else if !hasArgs(runs[1].Args, resumeFlag...) {
				t.Fatalf("second run did not resume the same conversation: %v", runs[1].Args)
			}
		})
	}
}

// The coordinator's model choice reaches the CLI on the first run and on
// the resumed run, so an answer never switches the worker to the default.
func TestTaskModelReachesEveryRun(t *testing.T) {
	for _, c := range []struct {
		provider, model string
		flag            []string
	}{
		{"claude", "opus", []string{"--model", "opus"}},
		{"codex", "gpt-5.1-codex", []string{"-c", `model="gpt-5.1-codex"`}},
		{"cursor", "gpt-5", []string{"--model", "gpt-5"}},
	} {
		t.Run(c.provider, func(t *testing.T) {
			h := newTaskHarness(t, "ask-then-report", AdapterLauncher{AllowTasks: true})
			// Codex and Cursor take only a model the owner listed (T-043).
			if err := h.st.SetAgentModels(c.provider, []string{c.model}); err != nil {
				t.Fatal(err)
			}
			id, _, err := h.st.StartTask(core.StartTaskRequest{Project: "Game", OpID: "op-m", Provider: c.provider, Text: "Build level", Model: c.model})
			if err != nil {
				t.Fatal(err)
			}
			task := h.waitState(id, "waiting_coordinator")
			if err := h.st.AnswerTask(id, task.OpenQuestion.ID, "ans-1", "Level 2", core.AudienceCoordinator); err != nil {
				t.Fatal(err)
			}
			h.waitState(id, "done")
			runs := h.runs()
			if len(runs) != 2 || !hasArgs(runs[0].Args, c.flag...) || !hasArgs(runs[1].Args, c.flag...) {
				t.Fatalf("model missing from runs %+v", runs)
			}
			h.stop()
		})
	}
}

func TestTaskOwnerQuestionWaitsForTheOwner(t *testing.T) {
	h := newTaskHarness(t, "ask-owner", AdapterLauncher{AllowTasks: true})
	id := h.startTask("op-1", "claude", "Clean up")
	task := h.waitState(id, "waiting_owner")
	for _, e := range coordinatorEvents(t, h.st) {
		if e.Kind == "question" {
			t.Fatal("the coordinator got the owner's question")
		}
	}
	if err := h.st.AnswerTask(id, task.OpenQuestion.ID, "own-1", "yes", core.AudienceOwner); err != nil {
		t.Fatal(err)
	}
	h.waitState(id, "done")
	h.stop()
}

func TestTaskFailuresAreNotRetried(t *testing.T) {
	for _, mode := range []string{"exit1", "no-disposition", "wrong-session", "two-dispositions"} {
		t.Run(mode, func(t *testing.T) {
			h := newTaskHarness(t, mode, AdapterLauncher{AllowTasks: true})
			id := h.startTask("op-1", "claude", "x")
			want := "failed"
			if mode == "two-dispositions" {
				want = "done" // the second call is refused; the first report stands
			}
			h.waitState(id, want)
			time.Sleep(300 * time.Millisecond)
			if n := len(h.runs()); n != 1 {
				t.Fatalf("%d runs; nothing may be retried", n)
			}
			for _, e := range coordinatorEvents(t, h.st) {
				if e.Kind == "report" && want == "failed" {
					t.Fatal("unverified report published")
				}
			}
			waitNoTaskReservations(t)
			h.stop()
		})
	}
}

func TestTaskFailureKeepsCLIErrorOutput(t *testing.T) {
	for _, provider := range []string{"cursor", "codex", "claude"} {
		t.Run(provider, func(t *testing.T) {
			h := newTaskHarness(t, "stderr-only", AdapterLauncher{AllowTasks: true})
			id := h.startTask("op-1", provider, "x")
			h.waitState(id, "failed")
			found := false
			for _, e := range coordinatorEvents(t, h.st) {
				if e.Kind != "failed" {
					continue
				}
				if strings.Contains(e.Text, "REDACTION_TEST_MARKER") {
					t.Fatalf("a key reached the coordinator: %s", e.Text)
				}
				if strings.Contains(e.Text, "model claude-opus-5-thinking-hig is not available") {
					found = true
				}
			}
			if !found {
				t.Fatal("the failed event does not carry the CLI's error output")
			}
			waitNoTaskReservations(t)
			h.stop()
		})
	}
	t.Run("limit", func(t *testing.T) {
		h := newTaskHarness(t, "stderr-limit", AdapterLauncher{AllowTasks: true})
		id := h.startTask("op-1", "cursor", "x")
		h.waitState(id, "failed")
		time.Sleep(300 * time.Millisecond)
		if n := len(h.runs()); n != 1 {
			t.Fatalf("%d runs; a limit is never retried", n)
		}
		task, err := h.st.TaskByID(id)
		if err != nil || task.FailureReason != "usage_limit" || task.FailureReset == "" {
			t.Fatalf("task %+v %v", task, err)
		}
		list, err := h.st.ProjectAgents("Game")
		if err != nil {
			t.Fatal(err)
		}
		var limit *core.AgentLimit
		for _, a := range list["computers"].([]core.ComputerSummary)[0].Agents {
			if a.Agent == "cursor" {
				limit = a.Limit
			}
		}
		if limit == nil || limit.State != "exhausted" || limit.ResetsAt != task.FailureReset {
			t.Fatalf("cursor limit %+v", limit)
		}
		waitNoTaskReservations(t)
		h.stop()
	})
}

func TestCodexCapacityAfterRecordedReport(t *testing.T) {
	for _, tc := range []struct {
		mode, state, event string
	}{
		{"reconnect-report", "done", "report"},
		{"capacity-report", "failed", "failed"},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			h := newTaskHarness(t, tc.mode, AdapterLauncher{AllowTasks: true})
			id := h.startTask("op-capacity", "codex", "work")
			h.waitState(id, tc.state)
			waitNoTaskReservations(t)
			h.stop()
			task, err := h.st.TaskByID(id)
			if err != nil {
				t.Fatal(err)
			}
			if tc.state == "failed" && task.FailureReason != "overload" {
				t.Fatalf("failure reason %q", task.FailureReason)
			}
			events := coordinatorEvents(t, h.st)
			if len(events) != 1 || events[0].Kind != tc.event || !strings.Contains(events[0].Text, "work summary") {
				t.Fatalf("coordinator events %+v", events)
			}
			if tc.state == "failed" && !strings.Contains(events[0].Text, "Unverified text from the worker:") {
				t.Fatalf("unconfirmed report was not labelled: %s", events[0].Text)
			}
			if runs := h.runs(); len(runs) != 1 {
				t.Fatalf("expected one run, got %d", len(runs))
			}
		})
	}
}

func TestJournalRecordsRunsWithoutTaskText(t *testing.T) {
	h := newTaskHarness(t, "stderr-only", AdapterLauncher{AllowTasks: true})
	id := h.startTask("op-1", "cursor", "secret task text about level seven")
	h.waitState(id, "failed")
	waitNoTaskReservations(t)
	var text string
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		raw, _ := os.ReadFile(filepath.Join(h.root, "events.log"))
		text = string(raw)
		if strings.Contains(text, id+": ended failed") {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	for _, want := range []string{"client started", id + ": launching Grok Build", id + ": worker started", id + ": ended failed", "model claude-opus-5-thinking-hig is not available"} {
		if !strings.Contains(text, want) {
			t.Fatalf("journal has no %q:\n%s", want, text)
		}
	}
	if strings.Contains(text, "level seven") {
		t.Fatalf("the task text reached the journal:\n%s", text)
	}
	// get_log gives the journal, cleaned.
	tail, err := logTail(h.root, 50)
	if err != nil || !strings.Contains(tail, id+": ended failed") {
		t.Fatalf("log tail %q %v", tail, err)
	}
	if strings.Contains(redactLog(tail), "REDACTION_TEST_MARKER") {
		t.Fatal("a key in the shared log")
	}
	h.stop()
}

func TestTaskUsageLimitIsExplainedNotRetried(t *testing.T) {
	for _, provider := range []string{"claude", "codex", "cursor"} {
		t.Run(provider, func(t *testing.T) {
			h := newTaskHarness(t, "usage-limit", AdapterLauncher{AllowTasks: true})
			id := h.startTask("op-1", provider, "x")
			h.waitState(id, "failed")
			time.Sleep(300 * time.Millisecond)
			if n := len(h.runs()); n != 1 {
				t.Fatalf("%d runs; a limit is never retried", n)
			}
			task, err := h.st.TaskByID(id)
			if err != nil || task.FailureReason != "usage_limit" {
				t.Fatalf("task %+v %v", task, err)
			}
			if provider == "claude" && task.FailureReset != "2025-11-07T18:00:00Z" {
				t.Fatalf("claude reset %q", task.FailureReset)
			}
			if provider != "claude" {
				at, err := time.Parse(time.RFC3339, task.FailureReset)
				if err != nil || at.Local().Hour() != 18 || at.Local().Minute() != 12 {
					t.Fatalf("%s reset %q %v", provider, task.FailureReset, err)
				}
			}
			found := false
			for _, e := range coordinatorEvents(t, h.st) {
				if e.Kind == "failed" && strings.Contains(e.Text, "Reason: usage limit; it resets at "+task.FailureReset) {
					found = true
				}
			}
			if !found {
				t.Fatal("the failed event does not explain the limit")
			}
			// T-044: the coordinator sees the agent's limit in list_agents.
			list, err := h.st.ProjectAgents("Game")
			if err != nil {
				t.Fatal(err)
			}
			var limit *core.AgentLimit
			for _, a := range list["computers"].([]core.ComputerSummary)[0].Agents {
				if a.Agent == provider {
					limit = a.Limit
				}
			}
			if limit == nil || limit.State != "exhausted" || limit.ResetsAt != task.FailureReset || limit.ObservedAt == "" {
				t.Fatalf("%s limit %+v", provider, limit)
			}
			waitNoTaskReservations(t)
			h.stop()
		})
	}
}

// leftoverHarness runs a worker that starts a child ignoring the polite
// stop and keeping the worker's output open, then exits.
func leftoverHarness(t *testing.T, mode string) *taskHarness {
	oldWait, oldGrace := taskGroupWait, taskOutputGrace
	taskGroupWait, taskOutputGrace = 500*time.Millisecond, 500*time.Millisecond
	t.Cleanup(func() { taskGroupWait, taskOutputGrace = oldWait, oldGrace })
	h := newTaskHarness(t, mode, AdapterLauncher{AllowTasks: true})
	t.Cleanup(func() {
		if raw, err := os.ReadFile(filepath.Join(h.logDir, "child.pid")); err == nil {
			if pid, err := strconv.Atoi(string(raw)); err == nil {
				if p, err := os.FindProcess(pid); err == nil {
					_ = p.Kill()
				}
			}
		}
	})
	return h
}

// D-147 (Q-030): the worker reported and its own process exited; the child
// it left does not keep the run open, and it is named.
func TestTaskWithLeftoverProcessClosesAfterItsReport(t *testing.T) {
	h := leftoverHarness(t, "leave-child")
	id := h.startTask("op-1", "claude", "x")
	h.waitState(id, "done")
	waitNoTaskReservations(t)
	if runtime.GOOS != "windows" {
		// On Windows the job's hard stop ends the child too (D-043).
		events, _, err := h.st.TaskEvents("Game", core.AudienceLog, 0, 100)
		if err != nil {
			t.Fatal(err)
		}
		named := false
		for _, e := range events {
			named = named || (e.Kind == "leftover" && strings.Contains(e.Text, "sleep"))
		}
		if !named {
			t.Fatalf("leftover not named: %+v", events)
		}
	}
	reported := false
	for _, e := range coordinatorEvents(t, h.st) {
		reported = reported || e.Kind == "report"
	}
	if !reported {
		t.Fatal("report not published")
	}
	h.stop()
}

// Without a report or question a leftover still keeps the run blocked.
func TestTaskWithLeftoverProcessAndNoReportIsBlocked(t *testing.T) {
	h := leftoverHarness(t, "leave-child-silent")
	id := h.startTask("op-1", "claude", "x")
	if runtime.GOOS == "windows" {
		// The job is empty after its hard stop: the run fails without a report.
		h.waitState(id, "failed")
		waitNoTaskReservations(t)
		h.stop()
		return
	}
	h.waitState(id, "blocked")
	if r := taskReservations(t); len(r) != 1 {
		t.Fatalf("blocked run must keep its reservation: %+v", r)
	}
	h.stop()
}

func TestRunAfterFinalMessageIsDescribedNotClosed(t *testing.T) {
	old := taskLingerAfter.Swap(int64(100 * time.Millisecond))
	t.Cleanup(func() { taskLingerAfter.Store(old) })
	h := newTaskHarness(t, "final-then-stay", AdapterLauncher{AllowTasks: true})
	id := h.startTask("op-1", "claude", "x")
	var q *core.RunQuiet
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var err error
		if q, err = h.st.TaskRunQuiet(id); err != nil {
			t.Fatal(err)
		}
		if q != nil && q.FinalAt != "" && len(q.Processes) > 0 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if q == nil || q.FinalAt == "" || q.OutputAt == "" || len(q.Processes) == 0 {
		t.Fatalf("quiet run not described: %+v", q)
	}
	worker := false
	for _, p := range q.Processes {
		worker = worker || p.Worker
	}
	if !worker {
		t.Fatalf("the worker itself is not marked: %+v", q.Processes)
	}
	// The final message alone never ends the run (D-021, Q-030).
	if task, err := h.st.TaskByID(id); err != nil || task.State != "running" {
		t.Fatalf("run closed on the final message: %+v %v", task, err)
	}
	view, err := h.st.TaskFeed(id)
	if err != nil || view.Task.Quiet == nil || view.Task.Quiet.FinalAt == "" {
		t.Fatalf("window view lacks the quiet run: %+v %v", view.Task.Quiet, err)
	}
	if _, err := h.st.CancelTask(id); err != nil {
		t.Fatal(err)
	}
	h.waitState(id, "cancelled")
	if q, err := h.st.TaskRunQuiet(id); err != nil || q != nil {
		t.Fatalf("a closed run is still described: %+v %v", q, err)
	}
	waitNoTaskReservations(t)
	h.stop()
}

func TestCodexExitDelayDeliversSavedReportThenVerifiesExit(t *testing.T) {
	old := taskLingerAfter.Swap(int64(100 * time.Millisecond))
	t.Cleanup(func() { taskLingerAfter.Store(old) })
	h := newTaskHarness(t, "final-then-exit", AdapterLauncher{AllowTasks: true})
	id := h.startTask("op-1", "codex", "x")
	deadline := time.Now().Add(10 * time.Second)
	var warningSeq int64
	for warningSeq == 0 && time.Now().Before(deadline) {
		for _, e := range coordinatorEvents(t, h.st) {
			if e.Kind == core.TaskEventWorkerStillRunning && e.TaskID == id {
				warningSeq = e.Seq
				if !strings.HasSuffix(e.Text, "\nfinished") {
					t.Fatalf("saved report missing from exit warning: %+v", e)
				}
				if task, err := h.st.TaskByID(id); err != nil || task.State != "running" {
					t.Fatalf("early report closed the task: %+v %v", task, err)
				}
				if r := taskReservations(t); len(r) != 1 {
					t.Fatalf("early report released the reservation: %+v", r)
				}
				idle, err := h.st.IdleComputers("Game", []core.TaskEvent{e})
				if err != nil || len(idle) != 0 {
					t.Fatalf("exit warning freed computer: %v %v", idle, err)
				}
			}
		}
		if warningSeq == 0 {
			time.Sleep(20 * time.Millisecond)
		}
	}
	if warningSeq == 0 {
		t.Fatal("no exit warning")
	}
	h.waitState(id, "done")
	warnings, reports := 0, 0
	for _, e := range coordinatorEvents(t, h.st) {
		switch e.Kind {
		case core.TaskEventWorkerStillRunning:
			warnings++
		case "report":
			if e.Seq <= warningSeq || e.Text != "finished" {
				t.Fatalf("unexpected report: %+v", e)
			}
			reports++
		}
	}
	if warnings != 1 || reports != 1 {
		t.Fatalf("got %d warnings and %d reports", warnings, reports)
	}
	waitNoTaskReservations(t)
	h.stop()
}

func TestCodexQuietAdvisorySkipsCommandsAndRearmsOnOutput(t *testing.T) {
	s, _ := netComputer(t, context.Background(), "quiet")
	task, _, err := s.store.StartTask(core.StartTaskRequest{Project: "Game", OpID: "op", Provider: "codex", Text: "Run the checks"})
	if err != nil {
		t.Fatal(err)
	}
	runs, err := s.store.NextTaskRunIntents(1)
	if err != nil || len(runs) != 1 {
		t.Fatalf("run intents %v %v", runs, err)
	}
	run := runs[0]
	if _, _, err := s.store.BeginTaskRun(run, "fixture"); err != nil {
		t.Fatal(err)
	}
	obs, err := platform.ReadObservation(os.Getpid())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.store.RecordTaskRunProcess(run, obs); err != nil {
		t.Fatal(err)
	}
	at := time.Now()
	live := s.tasks.started(run, task)
	var notified int64
	assertNotices := func(want int) {
		t.Helper()
		count := 0
		for _, event := range coordinatorEvents(t, s.store) {
			if event.Kind == core.TaskEventWorkerQuiet {
				count++
			}
		}
		if count != want {
			t.Fatalf("got %d quiet advisories, want %d", count, want)
		}
	}
	live.lastOutput.Store(at.UnixNano())
	live.activeCommands.Store(1)
	s.observeCodexSilence(run, live, obs, at.Add(taskQuietAfter), &notified)
	assertNotices(0)
	live.activeCommands.Store(0)
	s.observeCodexSilence(run, live, obs, at.Add(taskQuietAfter), &notified)
	s.observeCodexSilence(run, live, obs, at.Add(taskQuietAfter+time.Minute), &notified)
	assertNotices(1)
	resumed := at.Add(taskQuietAfter + 2*time.Minute)
	live.lastOutput.Store(resumed.UnixNano())
	s.observeCodexSilence(run, live, obs, resumed.Add(time.Minute), &notified)
	assertNotices(1)
	s.observeCodexSilence(run, live, obs, resumed.Add(taskQuietAfter), &notified)
	live.turnEnded.Store(true)
	live.lastOutput.Store(resumed.Add(taskQuietAfter).UnixNano())
	s.observeCodexSilence(run, live, obs, resumed.Add(2*taskQuietAfter), &notified)
	assertNotices(2)
	if row, err := s.store.TaskByID(task); err != nil || row.State != "running" || row.CancelRequested {
		t.Fatalf("quiet advisory changed the task: %+v %v", row, err)
	}
}

func TestCancelStopsARunningTask(t *testing.T) {
	for _, provider := range []string{"claude", "codex"} {
		t.Run(provider, func(t *testing.T) {
			h := newTaskHarness(t, "slow", AdapterLauncher{AllowTasks: true})
			if provider == "codex" {
				cli, err := os.Executable()
				if err != nil {
					t.Fatal(err)
				}
				if err := h.st.SetComputerAgent(provider, cli, "", "worker"); err != nil {
					t.Fatal(err)
				}
			}
			id := h.startTask("op-1", provider, "x")
			h.waitState(id, "running")
			deadline := time.Now().Add(5 * time.Second)
			for len(h.runs()) == 0 && time.Now().Before(deadline) {
				time.Sleep(20 * time.Millisecond)
			}
			if state, err := h.st.CancelTask(id); err != nil || (state != "cancelling" && state != "cancelled") {
				t.Fatalf("cancel %s %v", state, err)
			}
			h.waitState(id, "cancelled")
			waitNoTaskReservations(t)
			h.stop()
		})
	}
}

func TestTasksNeedPermissionAndAnOpenQueue(t *testing.T) {
	h := newTaskHarness(t, "report", AdapterLauncher{AllowModels: true})
	id := h.startTask("op-1", "claude", "x")
	time.Sleep(300 * time.Millisecond)
	if len(h.runs()) != 0 {
		t.Fatal("a worker started without --allow-tasks")
	}
	h.stop()
	if err := h.st.Pause(); err != nil {
		t.Fatal(err)
	}
	h.start(AdapterLauncher{AllowTasks: true})
	time.Sleep(300 * time.Millisecond)
	if len(h.runs()) != 0 {
		t.Fatal("a worker started while paused")
	}
	if r, _ := control.Call(h.root, control.Request{Cmd: "resume"}); !r.OK {
		t.Fatal("resume failed")
	}
	h.waitState(id, "done")
	h.stop()
}

func TestRestartInterruptsARunningTask(t *testing.T) {
	for _, provider := range []string{"claude", "codex"} {
		t.Run(provider, func(t *testing.T) {
			h := newTaskHarness(t, "slow", AdapterLauncher{AllowTasks: true})
			if provider == "codex" {
				cli, err := os.Executable()
				if err != nil {
					t.Fatal(err)
				}
				if err := h.st.SetComputerAgent(provider, cli, "", "worker"); err != nil {
					t.Fatal(err)
				}
			}
			id := h.startTask("op-1", provider, "x")
			deadline := time.Now().Add(5 * time.Second)
			for len(h.runs()) == 0 && time.Now().Before(deadline) {
				time.Sleep(20 * time.Millisecond)
			}
			time.Sleep(200 * time.Millisecond)
			h.stop()
			h.start(AdapterLauncher{AllowTasks: true})
			task := h.waitState(id, "interrupted")
			time.Sleep(300 * time.Millisecond)
			if len(h.runs()) != 1 {
				t.Fatal("interrupted task relaunched")
			}
			reservations := taskReservations(t)
			if len(reservations) != 1 {
				t.Fatalf("reservation of an interrupted run removed: %+v", reservations)
			}
			_ = platform.SignalGroup(reservations[0].PGID)
			_ = task
			h.stop()
		})
	}
}

// End to end on one computer: the coordinator's MCP server records a task,
// the client launches the worker, and wait returns the verified report.
func coordinatorFixture(t *testing.T, st *core.Store) func(string, map[string]any) map[string]any {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	go func() { _ = mcp.ServeCoordinator(st, "Game", inR, outW); outW.Close() }()
	t.Cleanup(func() { inW.Close(); outR.Close() })
	lines := bufio.NewScanner(outR)
	lines.Buffer(make([]byte, 64*1024), 4*1024*1024)
	id := 0
	return func(name string, args map[string]any) map[string]any {
		id++
		raw, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
		if _, err := inW.Write(append(raw, '\n')); err != nil {
			t.Fatal(err)
		}
		for lines.Scan() {
			var f struct {
				ID     int `json:"id"`
				Result struct {
					Content []struct{ Text string } `json:"content"`
					IsError bool                    `json:"isError"`
				} `json:"result"`
			}
			if json.Unmarshal(lines.Bytes(), &f) != nil || f.ID != id {
				continue
			}
			if f.Result.IsError || len(f.Result.Content) == 0 {
				t.Fatalf("%s failed: %+v", name, f.Result)
			}
			var out map[string]any
			if err := json.Unmarshal([]byte(f.Result.Content[0].Text), &out); err != nil {
				t.Fatal(err)
			}
			return out
		}
		t.Fatal("server closed")
		return nil
	}
}

func TestCoordinatorStartsATaskAndWaitsForItsReport(t *testing.T) {
	h := newTaskHarness(t, "ask-then-report", AdapterLauncher{AllowTasks: true})
	call := coordinatorFixture(t, h.st)
	started := call("start_task", map[string]any{"op_id": "plan-1", "agent": "codex", "text": "Build the level"})
	task := started["task_id"].(string)
	w := call("wait", map[string]any{"after": 0, "timeout_seconds": 20})
	events := w["events"].([]any)
	question := events[0].(map[string]any)
	if question["kind"] != "question" || question["text"] != "Which level?" {
		t.Fatalf("first event %+v", question)
	}
	call("answer", map[string]any{"task_id": task, "question_id": question["question_id"], "op_id": "ans-1", "text": "Level 3"})
	w = call("wait", map[string]any{"after": w["cursor"], "timeout_seconds": 20})
	report := w["events"].([]any)[0].(map[string]any)
	if report["kind"] != "report" || report["text"] != "done with Level 3 for Which level?" {
		t.Fatalf("report %+v", report)
	}
	h.stop()
}

// D-049: a Cursor mcp.json Messenger cannot read is left alone and the run
// does not start.
func TestCursorTaskDoesNotStartOverABrokenMCPConfig(t *testing.T) {
	h := newTaskHarness(t, "report", AdapterLauncher{AllowTasks: true})
	home, _ := os.UserHomeDir()
	path := filepath.Join(home, ".cursor", "mcp.json")
	mkdir(t, filepath.Dir(path))
	if err := os.WriteFile(path, []byte("{broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	id := h.startTask("op-1", "cursor", "Fix the menu")
	h.waitState(id, "failed", "blocked")
	if raw, _ := os.ReadFile(path); string(raw) != "{broken" {
		t.Fatal("the owner's mcp.json was changed")
	}
	if len(h.runs()) != 0 {
		t.Fatal("Cursor started")
	}
	h.stop()
}
