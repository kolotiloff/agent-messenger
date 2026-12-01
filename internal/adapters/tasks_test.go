package adapters

import (
	"encoding/json"
	"strings"
	"testing"
)

const testUUID = "0b6f1d3e-5a1c-4c2e-9f00-1234567890ab"

func taskSpec(provider, profile, session string, resume bool) TaskRunSpec {
	return TaskRunSpec{Provider: provider, CLI: "/bin/agent", Messenger: "/bin/messenger", DB: "/data/queue.sqlite", RunID: "run-1", Receipt: "r1", Session: session, Resume: resume, Profile: profile}
}

func joined(args []string) string { return "\x00" + strings.Join(args, "\x00") + "\x00" }

func TestClaudeTaskArgs(t *testing.T) {
	args, err := TaskArgs(taskSpec("claude", ProfileWorker, testUUID, false))
	if err != nil {
		t.Fatal(err)
	}
	j := joined(args)
	for _, want := range []string{"\x00--session-id\x00" + testUUID + "\x00", "\x00-p\x00", "mcp__kotel_task__read_task,mcp__kotel_task__report,mcp__kotel_task__ask,mcp__kotel_task__ask_owner", "\"task-mcp\",\"--db\",\"/data/queue.sqlite\",\"--run\",\"run-1\",\"--receipt\",\"r1\"", "\x00--permission-mode\x00acceptEdits\x00"} {
		if !strings.Contains(j, want) {
			t.Errorf("missing %q in %v", want, args)
		}
	}
	// The worker profile keeps the project's tools and settings (D-023).
	for _, banned := range []string{"\x00--tools\x00", "--setting-sources", "--strict-mcp-config", "--resume", "--continue"} {
		if strings.Contains(j, banned) {
			t.Errorf("worker profile has %q", banned)
		}
	}
	if args[len(args)-1] != TaskWorkerPrompt {
		t.Fatal("worker prompt missing")
	}
	args, err = TaskArgs(taskSpec("claude", ProfileMessengerOnly, testUUID, true))
	if err != nil {
		t.Fatal(err)
	}
	j = joined(args)
	if !strings.Contains(j, "\x00--resume\x00"+testUUID+"\x00") || strings.Contains(j, "--session-id") || !strings.Contains(j, "\x00--tools\x00\x00") || args[len(args)-1] != TaskTestPrompt {
		t.Fatalf("messenger-only resume %v", args)
	}
	if _, err := TaskArgs(taskSpec("claude", ProfileWorker, "", false)); err == nil {
		t.Fatal("Claude task without a recorded id")
	}
}

func TestOwnerChatTaskPromptRequestsOnePublicAnswer(t *testing.T) {
	prompt := taskPrompt(TaskRunSpec{OwnerChat: true})
	if !strings.Contains(prompt, "normal final assistant message") || strings.Contains(prompt, "Copy that reply verbatim") {
		t.Fatalf("direct chat prompt: %s", prompt)
	}
	coordinator := taskPrompt(TaskRunSpec{OwnerChat: true, CoordinatorDB: "coordinator.db"})
	if !strings.Contains(coordinator, "Copy that reply verbatim") || !strings.Contains(coordinator, "end the turn silently") {
		t.Fatalf("coordinator chat prompt: %s", coordinator)
	}
	if got := taskPrompt(TaskRunSpec{Profile: ProfileMessengerOnly, OwnerChat: true}); got != TaskTestPrompt {
		t.Fatalf("test worker prompt changed: %s", got)
	}
	if got := taskPrompt(TaskRunSpec{}); got != TaskWorkerPrompt {
		t.Fatalf("delegated worker prompt changed: %s", got)
	}
}

func TestTaskReplyText(t *testing.T) {
	var codex TaskEventResult
	ParseTaskEvent("codex", []byte(`{"type":"item.text_delta","delta":"A partial reply"}`), &codex)
	ParseTaskEvent("codex", []byte(`{"type":"item.completed","item":{"type":"agent_message","phase":"commentary","text":"Looking."}}`), &codex)
	if codex.ReplyText != "" || codex.LastText != "Looking." {
		t.Fatalf("progress became a reply: %+v", codex)
	}
	ParseTaskEvent("codex", []byte(`{"type":"item.completed","item":{"type":"agent_message","phase":"final_answer","text":"What should I check?"}}`), &codex)
	ParseTaskEvent("codex", []byte(`{"type":"item.completed","item":{"type":"agent_message","phase":"commentary","text":"Done streaming."}}`), &codex)
	if codex.ReplyText != "What should I check?" || codex.LastText != "Done streaming." {
		t.Fatalf("lost the final reply: %+v", codex)
	}
	for _, provider := range []string{"claude", "cursor"} {
		var result TaskEventResult
		ParseTaskEvent(provider, []byte(`{"type":"result","subtype":"success","result":"What should I check?"}`), &result)
		if !result.Completed || result.ReplyText != "What should I check?" {
			t.Fatalf("%s reply: %+v", provider, result)
		}
	}
}

func TestCodexTaskArgs(t *testing.T) {
	args, err := TaskArgs(taskSpec("codex", ProfileWorker, "", false))
	if err != nil {
		t.Fatal(err)
	}
	j := joined(args)
	if !strings.Contains(j, "\x00exec\x00--json\x00") || !strings.Contains(j, "\x00--sandbox\x00workspace-write\x00") || strings.Contains(j, "--ignore-user-config") || strings.Contains(j, "\x00resume\x00") {
		t.Fatalf("new worker run %v", args)
	}
	args, err = TaskArgs(taskSpec("codex", ProfileMessengerOnly, "019a0000-0000-7000-8000-000000000001", true))
	if err != nil {
		t.Fatal(err)
	}
	j = joined(args)
	if !strings.Contains(j, "\x00resume\x00019a0000-0000-7000-8000-000000000001\x00") || !strings.Contains(j, "--ignore-user-config") || strings.Contains(j, "--last") {
		t.Fatalf("resume %v", args)
	}
	if _, err := TaskArgs(taskSpec("codex", ProfileWorker, "", true)); err == nil {
		t.Fatal("resume without a thread id")
	}
	if _, err := TaskArgs(taskSpec("codex", ProfileWorker, "019a0000-0000-7000-8000-000000000001", false)); err == nil {
		t.Fatal("new run naming a thread")
	}
	if _, err := TaskArgs(taskSpec("gemini", ProfileWorker, "", false)); err == nil {
		t.Fatal("unknown agent accepted")
	}
	if _, err := TaskArgs(taskSpec("codex", "full", "", false)); err == nil {
		t.Fatal("unknown profile accepted")
	}
}

func TestParseTaskEvents(t *testing.T) {
	var r TaskEventResult
	for _, line := range []string{
		`{"type":"system","subtype":"init","session_id":"` + testUUID + `"}`,
		`{"type":"assistant","session_id":"` + testUUID + `","message":{"content":[{"type":"tool_use","name":"Bash"}]}}`,
		`{"type":"result","subtype":"success","is_error":false,"session_id":"` + testUUID + `"}`,
	} {
		ParseTaskEvent("claude", []byte(line), &r)
	}
	// Normal tool use is allowed; only identity and completion are checked.
	if r.Session != testUUID || !r.Completed || r.Conflicting || r.Failure != "" {
		t.Fatalf("claude %+v", r)
	}
	r = TaskEventResult{}
	ParseTaskEvent("claude", []byte(`{"type":"system","session_id":"a"}`), &r)
	ParseTaskEvent("claude", []byte(`{"type":"result","subtype":"error_max_turns","is_error":true,"session_id":"b"}`), &r)
	if !r.Conflicting || r.Completed || r.Failure == "" {
		t.Fatalf("claude failure %+v", r)
	}
	r = TaskEventResult{}
	for _, line := range []string{`{"type":"thread.started","thread_id":"t1"}`, `{"type":"item.completed","item":{"type":"command_execution"}}`, `{"type":"turn.completed"}`} {
		ParseTaskEvent("codex", []byte(line), &r)
	}
	if r.Session != "t1" || !r.Completed {
		t.Fatalf("codex %+v", r)
	}
	r = TaskEventResult{}
	ParseTaskEvent("codex", []byte(`{"type":"thread.started","thread_id":"t1"}`), &r)
	ParseTaskEvent("codex", []byte(`{"type":"turn.failed"}`), &r)
	ParseTaskEvent("codex", []byte(`{"type":"turn.completed"}`), &r)
	if r.Completed || r.Failure == "" {
		t.Fatalf("codex failure %+v", r)
	}
}

func TestCodexReconnectNeedsConfirmedCompletion(t *testing.T) {
	const reconnect = `{"type":"error","message":"Reconnecting... 4/5 (Selected model is at capacity. Please try a different model.)"}`
	const terminal = `{"type":"turn.failed","error":{"message":"Stream disconnected"}}`
	const completed = `{"type":"turn.completed","usage":{"input_tokens":12}}`
	const fatal = `{"type":"error","message":"Unexpected protocol error"}`
	for _, tc := range []struct {
		name   string
		lines  []string
		ok     bool
		reason string
	}{
		{"recovered", []string{reconnect, completed}, true, ""},
		{"lost after reconnect", []string{reconnect}, false, ReasonOverload},
		{"terminal failure", []string{reconnect, terminal, completed}, false, ReasonOverload},
		{"fatal before reconnect", []string{fatal, reconnect, completed}, false, ReasonOther},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var got TaskEventResult
			for _, line := range tc.lines {
				ParseTaskEvent("codex", []byte(line), &got)
			}
			if got.Completed != tc.ok || (got.Failure == "") != tc.ok || got.Reason != tc.reason {
				t.Fatalf("result %+v", got)
			}
		})
	}
}

func TestConfirmedFileChangeFeed(t *testing.T) {
	for _, tc := range []struct{ provider, event, path, counts string }{
		{"codex", `{"type":"item.completed","item":{"type":"file_change","status":"completed","changes":[{"path":"docs/guide.md"}]}}`, "docs/guide.md", ""},
		{"codex", `{"type":"item.completed","item":{"type":"file_change","status":"completed","changes":[{"path":"docs/guide.md","diff":"--- a/docs/guide.md\n+++ b/docs/guide.md\n@@ -1,2 +1,3 @@\n Context\n-old\n+++new\n+example\n"}]}}`, "docs/guide.md", "+2 −1"},
		{"codex", `{"type":"item.completed","item":{"type":"file_change","status":"failed","changes":[{"path":"docs/guide.md"}]}}`, "", ""},
		{"cursor", `{"type":"tool_call","subtype":"completed","tool_call":{"writeToolCall":{"result":{"success":{"path":"docs/a.md","linesCreated":5}}}}}`, "docs/a.md", ""},
		{"cursor", `{"type":"tool_call","subtype":"completed","tool_call":{"readToolCall":{"result":{"success":{"path":"docs/a.md"}}}}}`, "", ""},
		{"claude", `{"type":"user","message":{"content":[{"type":"tool_result"}]},"tool_use_result":{"filePath":"a.md","structuredPatch":[{"lines":[" context","-old","+new","+more"]}]}}`, "a.md", "+2 −1"},
		{"claude", `{"type":"user","message":{"content":[{"type":"tool_result","is_error":true}]},"tool_use_result":{"filePath":"a.md","structuredPatch":[{"lines":["+new"]}]}}`, "", ""},
	} {
		var path, counts string
		for _, entry := range TaskFeedEntries(tc.provider, []byte(tc.event)) {
			if entry.Title == "applied_file_change" {
				path, counts = entry.Text, entry.Description
			}
		}
		if path != tc.path || counts != tc.counts {
			t.Errorf("%s: got (%q, %q), want (%q, %q)", tc.provider, path, counts, tc.path, tc.counts)
		}
	}
}

func TestTaskFeedEntries(t *testing.T) {
	partial := TaskFeedEntries("claude", []byte(`{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":" first"}}}`))
	if len(partial) != 1 || partial[0] != (FeedEntry{Kind: "text_delta", Text: " first"}) {
		t.Fatalf("claude partial text %+v", partial)
	}
	thinking := TaskFeedEntries("claude", []byte(`{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"internal"}}}`))
	if len(thinking) != 0 {
		t.Fatalf("private thinking appeared in the transcript: %+v", thinking)
	}

	got := TaskFeedEntries("claude", []byte(`{"type":"assistant","message":{"content":[{"type":"text","text":"Reading the code"},{"type":"tool_use","id":"bash-1","name":"Bash","input":{"command":"go test ./...","description":"Run the Go suite"}},{"type":"tool_use","name":"mcp__messenger_task__report","input":{"text":"x"}},{"type":"tool_use","name":"ToolSearch","input":{"query":"messenger"}}]}}`))
	if len(got) != 3 || got[0].Kind != "text" || got[1] != (FeedEntry{Kind: "command_start", Title: "bash-1"}) || got[2].Title != "Bash" || got[2].Text != "go test ./..." || got[2].Description != "Run the Go suite" {
		t.Fatalf("claude %+v", got)
	}
	got = TaskFeedEntries("claude", []byte(`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"bash-1"}]}}`))
	if len(got) != 1 || got[0] != (FeedEntry{Kind: "command_end", Title: "bash-1"}) {
		t.Fatalf("claude result %+v", got)
	}
	got = TaskFeedEntries("codex", []byte(`{"type":"item.started","item":{"type":"command_execution","id":"cmd-1","command":"ls"}}`))
	if len(got) != 1 || got[0] != (FeedEntry{Kind: "command_start", Title: "cmd-1", Text: "ls"}) {
		t.Fatalf("codex start %+v", got)
	}
	got = TaskFeedEntries("codex", []byte(`{"type":"item.completed","item":{"type":"command_execution","id":"cmd-1","command":"ls","exit_code":0}}`))
	if len(got) != 2 || got[0].Text != "ls" || got[1] != (FeedEntry{Kind: "command_end", Title: "cmd-1"}) {
		t.Fatalf("codex %+v", got)
	}
	if got := TaskFeedEntries("codex", []byte(`{"type":"item.completed","item":{"type":"mcp_tool_call","server":"messenger_task","tool":"report"}}`)); len(got) != 0 {
		t.Fatalf("worker tool shown %+v", got)
	}
}

func TestTaskFeedWorkPlans(t *testing.T) {
	var codex []FeedEntry
	stream := codexTaskStream{thread: "thread", turn: "turn", write: func(raw []byte) {
		codex = append(codex, TaskFeedEntries("codex", raw)...)
	}}
	stream.accept(codexFrame{Method: "turn/plan/updated", Params: json.RawMessage(
		`{"threadId":"thread","turnId":"turn","plan":[{"step":" Check   output ","status":"inProgress"}]}`,
	)})
	claude := TaskFeedEntries("claude", []byte(
		`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"TodoWrite","input":{"todos":[{"content":"Check output","status":"in_progress"}]}}]}}`,
	))
	want := FeedEntry{Kind: "tool", Title: "work_plan", Text: `[{"text":"Check output","status":"in_progress"}]`}
	for provider, entries := range map[string][]FeedEntry{"codex": codex, "claude": claude} {
		if len(entries) != 1 || entries[0] != want {
			t.Errorf("%s: got %+v, want %+v", provider, entries, want)
		}
	}
	var large []any
	for range 8 {
		large = append(large, map[string]any{"step": strings.Repeat("✔", 200), "status": "pending"})
	}
	clipped := workPlanEntry(large, "step")
	if len(clipped) != 1 || len(clipped[0].Text) > 950 || !json.Valid([]byte(clipped[0].Text)) {
		t.Fatalf("invalid bounded plan: %+v", clipped)
	}
}

func TestCodexTaskFeedShowsCoordinatorWaitOnceAtStart(t *testing.T) {
	var got []FeedEntry
	stream := codexTaskStream{write: func(raw []byte) { got = append(got, TaskFeedEntries("codex", raw)...) }}
	wait := json.RawMessage(`{"type":"mcpToolCall","id":"wait-1","server":"kotel","tool":"wait"}`)
	stream.item("item/started", wait)
	want := FeedEntry{Kind: "tool", Title: "kotel.wait"}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("wait start: %+v", got)
	}
	stream.item("item/completed", wait)
	if len(got) != 1 {
		t.Fatalf("duplicate wait: %+v", got)
	}
	stream.item("item/completed", json.RawMessage(`{"type":"mcpToolCall","id":"wait-2","server":"messenger","tool":"wait"}`))
	if len(got) != 2 || got[1] != want {
		t.Fatalf("wait completion without start: %+v", got)
	}
}

func TestCodexTaskFeedMessagePhases(t *testing.T) {
	for _, phase := range []string{"commentary", "final_answer", ""} {
		var got []FeedEntry
		stream := codexTaskStream{write: func(raw []byte) { got = append(got, TaskFeedEntries("codex", raw)...) }}
		item, err := json.Marshal(map[string]string{"type": "agentMessage", "text": "Hello", "phase": phase})
		if err != nil {
			t.Fatal(err)
		}
		stream.item("item/completed", item)
		if len(got) != 1 || got[0] != (FeedEntry{Kind: "text", Title: phase, Text: "Hello"}) {
			t.Fatalf("phase %q: %+v", phase, got)
		}
	}
}

func TestTaskFeedThinkingKeepsLifecycleAndPublicSummary(t *testing.T) {
	for _, tc := range []struct{ provider, event, kind, id string }{
		{"claude", `{"type":"stream_event","event":{"type":"content_block_start","index":1,"content_block":{"type":"thinking","thinking":"private"}}}`, "thinking_start", "1"},
		{"claude", `{"type":"stream_event","event":{"type":"content_block_stop","index":1}}`, "thinking_end", "1"},
		{"cursor", `{"type":"thinking","subtype":"delta","text":"private"}`, "thinking_start", "thinking"},
		{"cursor", `{"type":"thinking","subtype":"completed"}`, "thinking_end", "thinking"},
	} {
		got := TaskFeedEntries(tc.provider, []byte(tc.event))
		if len(got) != 1 || got[0] != (FeedEntry{Kind: tc.kind, Title: tc.id}) {
			t.Errorf("%s %s: %+v", tc.provider, tc.kind, got)
		}
	}
	var got []FeedEntry
	stream := codexTaskStream{thread: "thread-1", turn: "turn-1", write: func(raw []byte) { got = append(got, TaskFeedEntries("codex", raw)...) }}
	item := json.RawMessage(`{"type":"reasoning","id":"item-1","content":["private"],"summary":["public"]}`)
	stream.accept(codexFrame{Method: "item/reasoning/summaryTextDelta", Params: json.RawMessage(
		`{"threadId":"thread-1","turnId":"turn-1","itemId":"item-1","delta":"unused"}`),
	})
	stream.item("item/started", item)
	stream.item("item/completed", item)
	if len(got) != 2 || got[0] != (FeedEntry{Kind: "thinking_start", Title: "item-1"}) ||
		got[1] != (FeedEntry{Kind: "thinking_end", Title: "item-1", Text: "public"}) {
		t.Fatalf("reasoning markers: %+v", got)
	}
}

func TestCodexTaskServerReportsOnlyCurrentTurnUsage(t *testing.T) {
	for _, tc := range []struct {
		name          string
		resumed       bool
		replay        string
		first, second string
		want          Usage
	}{
		{"new", false, "", `"total":{"inputTokens":20,"cachedInputTokens":12,"outputTokens":2}`,
			`"total":{"inputTokens":53,"cachedInputTokens":34,"outputTokens":6}`, Usage{Input: 53, Cached: 34, Output: 6}},
		{"historical replay", true, `"total":{"inputTokens":100,"cachedInputTokens":60,"outputTokens":10}`,
			`"total":{"inputTokens":120,"cachedInputTokens":72,"outputTokens":12}`,
			`"total":{"inputTokens":153,"cachedInputTokens":94,"outputTokens":16}`, Usage{Input: 53, Cached: 34, Output: 6}},
		{"first update carries baseline", true, "",
			`"total":{"inputTokens":120,"cachedInputTokens":72,"outputTokens":12},"last":{"inputTokens":20,"cachedInputTokens":12,"outputTokens":2}`,
			`"total":{"inputTokens":153,"cachedInputTokens":94,"outputTokens":16}`, Usage{Input: 53, Cached: 34, Output: 6}},
		{"no trustworthy baseline", true, "", `"total":{"inputTokens":120,"cachedInputTokens":72,"outputTokens":12}`,
			`"total":{"inputTokens":153,"cachedInputTokens":94,"outputTokens":16}`, Usage{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var result TaskEventResult
			stream := codexTaskStream{thread: "thread", resumed: tc.resumed, write: func(raw []byte) {
				ParseTaskEvent("codex", raw, &result)
			}}
			usage := func(thread, turn, data string) {
				stream.accept(codexFrame{Method: "thread/tokenUsage/updated", Params: json.RawMessage(
					`{"threadId":"` + thread + `","turnId":"` + turn + `","tokenUsage":{` + data + `}}`)})
			}
			if tc.replay != "" {
				usage("thread", "previous", tc.replay)
			}
			stream.turn = "current"
			usage("thread", "current", tc.first)
			usage("thread", "current", tc.second)
			usage("other", "current", `"total":{"inputTokens":400}`)
			stream.accept(codexFrame{Method: "turn/completed", Params: json.RawMessage(
				`{"threadId":"thread","turn":{"id":"current","status":"completed"}}`)})
			if tc.want == (Usage{}) {
				if result.Usage != nil {
					t.Fatalf("unknown baseline reported usage: %+v", result.Usage)
				}
			} else if result.Usage == nil || *result.Usage != tc.want {
				t.Fatalf("usage = %+v, want %+v", result.Usage, tc.want)
			}
		})
	}
}

func TestTaskModelIsPassedToTheCLI(t *testing.T) {
	s := taskSpec("claude", ProfileWorker, testUUID, false)
	s.Model = "opus"
	args, err := TaskArgs(s)
	if err != nil || !strings.Contains(joined(args), "\x00--model\x00opus\x00") {
		t.Fatalf("claude model %v %v", args, err)
	}
	s = taskSpec("codex", ProfileWorker, "019a0000-0000-7000-8000-000000000001", true)
	s.Model = "gpt-5.1-codex"
	args, err = TaskArgs(s)
	j := joined(args)
	if err != nil || !strings.Contains(j, "\x00-c\x00model=\"gpt-5.1-codex\"\x00") || strings.Index(j, "model=") > strings.Index(j, "\x00resume\x00") {
		t.Fatalf("codex model %v %v", args, err)
	}
	// No model means the CLI's own default.
	args, _ = TaskArgs(taskSpec("claude", ProfileWorker, testUUID, false))
	if strings.Contains(joined(args), "--model") {
		t.Fatalf("default model named %v", args)
	}
	for _, bad := range []string{"-p", "--dangerously-skip-permissions", "a b", "x\"y", "a=b", strings.Repeat("a", 81)} {
		s := taskSpec("claude", ProfileWorker, testUUID, false)
		s.Model = bad
		if _, err := TaskArgs(s); err == nil {
			t.Errorf("model %q accepted", bad)
		}
	}
}

// T-075: a worker commits its change, and when it cannot it asks instead of
// finishing, so its conversation stays open.
func TestWorkerPromptKeepsAFailedCommitOpen(t *testing.T) {
	if strings.Contains(TaskWorkerPrompt, "unless") {
		t.Fatal("the commit rule has no exceptions")
	}
	for _, want := range []string{"commit", "cannot commit", "ask", "do not report"} {
		if !strings.Contains(TaskWorkerPrompt, want) {
			t.Fatalf("worker prompt lacks %q: %s", want, TaskWorkerPrompt)
		}
	}
}

// T-087: the last message is kept in full, line breaks included.
func TestFinalTextIsKeptWhole(t *testing.T) {
	long := strings.Repeat("line of the audit\n", 200)
	line, _ := json.Marshal(map[string]any{"type": "result", "session_id": "s", "result": long})
	var r TaskEventResult
	ParseTaskEvent("claude", line, &r)
	if r.FinalText != strings.TrimSpace(long) || len([]rune(r.LastText)) > lastTextLimit+1 {
		t.Fatalf("final %d last %d", len(r.FinalText), len(r.LastText))
	}
	codex, _ := json.Marshal(map[string]any{"type": "item.completed", "item": map[string]any{"type": "agent_message", "text": long}})
	var c TaskEventResult
	ParseTaskEvent("codex", codex, &c)
	if c.FinalText != strings.TrimSpace(long) {
		t.Fatal("codex final text")
	}
}

// T-088: Claude's cache writes are kept apart from its reads.
func TestClaudeCacheWriteIsKept(t *testing.T) {
	line, _ := json.Marshal(map[string]any{"type": "result", "session_id": "s", "usage": map[string]any{"input_tokens": 18, "cache_creation_input_tokens": 55000, "cache_read_input_tokens": 375000, "output_tokens": 3200}})
	var r TaskEventResult
	ParseTaskEvent("claude", line, &r)
	if r.Usage == nil || r.Usage.Input != 430018 || r.Usage.CacheWrite != 55000 || r.Usage.Cached != 375000 || r.Usage.Output != 3200 {
		t.Fatalf("usage %+v", r.Usage)
	}
}

// T-108: the model a Claude worker reports at its start is kept.
func TestClaudeReportsItsModel(t *testing.T) {
	var r TaskEventResult
	ParseTaskEvent("claude", []byte(`{"type":"system","subtype":"init","session_id":"s-1","model":"claude-sonnet-test"}`), &r)
	ParseTaskEvent("claude", []byte(`{"type":"assistant","session_id":"s-1","message":{"content":[]}}`), &r)
	if r.Model != "claude-sonnet-test" {
		t.Fatalf("model %q", r.Model)
	}
}

// T-171: the stored selection must launch the intended model AND effort,
// both for a new task and for its exact-session continuation.
func TestExplicitModelEffortArgs(t *testing.T) {
	for _, provider := range []string{"claude", "codex", "cursor"} {
		for _, resume := range []bool{false, true} {
			session := ""
			if provider == "claude" || resume {
				session = testUUID
			}
			spec := taskSpec(provider, ProfileWorker, session, resume)
			switch provider {
			case "claude":
				spec.Model = "claude-fable-5-2[effort=high]"
			case "codex":
				spec.Model = "gpt-6-astra[effort=medium]"
			case "cursor":
				spec.Model = "grok-4.7-high"
			}
			args, err := TaskArgs(spec)
			if err != nil {
				t.Fatal(err)
			}
			got := joined(args)
			if strings.Contains(got, "[effort=") {
				t.Fatalf("selection leaked as model ID: %v", args)
			}
			want := []string{"--model\x00grok-4.7-high"}
			if provider == "claude" {
				if env := TaskEnv(spec); len(env) != 1 || env[0] != "CLAUDE_CODE_EFFORT_LEVEL=high" {
					t.Fatalf("effort environment: %v", env)
				}
				want = []string{"--model\x00claude-fable-5-2", "--effort\x00high"}
			}
			if provider == "codex" {
				want = []string{`model="gpt-6-astra"`, `model_reasoning_effort="medium"`}
			}
			for _, part := range want {
				if !strings.Contains(got, part) {
					t.Fatalf("missing %q: %v", part, args)
				}
			}
			if resume && !strings.Contains(got, session) {
				t.Fatal("lost exact session")
			}
		}
	}
	for _, bad := range []string{"gpt-6-astra[effort=H]", "x[effort=high,fast=true]", "x[effort=high]--yolo", "x[effort=high]\n", "x[effort=high][effort=low]"} {
		s := taskSpec("codex", ProfileWorker, "", false)
		s.Model = bad
		if _, err := TaskArgs(s); err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}
	s := taskSpec("cursor", ProfileWorker, "", false)
	s.Model = "grok-4.7[effort=high]"
	if _, err := TaskArgs(s); err == nil {
		t.Fatal("Cursor accepted a Messenger effort suffix")
	}
}

func TestBuiltInCoordinatorToolsAppearInTaskFeed(t *testing.T) {
	for _, tc := range []struct {
		provider, event, title string
	}{
		{"codex", `{"type":"item.completed","item":{"type":"mcp_tool_call","server":"messenger_task","tool":"start_task"}}`, "messenger_task.start_task"},
		{"claude", `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__messenger_task__wait","input":{"after":12}}]}}`, "mcp__messenger_task__wait"},
		{"cursor", `{"type":"tool_call","subtype":"started","tool_call":{"mcpToolCall":{"args":{"providerIdentifier":"messenger_task","toolName":"task_messages"}}}}`, "messenger_task.task_messages"},
	} {
		t.Run(tc.provider, func(t *testing.T) {
			got := TaskFeedEntries(tc.provider, []byte(tc.event))
			if len(got) != 1 || got[0].Kind != "tool" || got[0].Title != tc.title || got[0].Text != "" {
				t.Fatalf("coordinator tool entry = %+v", got)
			}
		})
	}
}
