package adapters

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
)

// CodexTaskServerArgs preserves the task-scoped MCP configuration while using
// the transport that exposes incremental public assistant messages.
func CodexTaskServerArgs(s TaskRunSpec) []string {
	return appendCodexTaskConfig([]string{s.CLI, "app-server", "--listen", "stdio://"}, s)
}

type codexTaskThread struct {
	Thread struct {
		ID     string
		Status struct{ Type string }
	}
	Cwd            string
	ApprovalPolicy string
	Sandbox        struct{ Type string }
}

type codexTaskTurn struct {
	ID, Status string
	Error      struct{ Message string }
}

// StreamCodexTask runs one turn inside the supervisor's existing worker
// process group. It binds the exact session before starting the turn, when
// task MCP calls first become possible. A terminal event is separate from
// observing the app-server's exit, which the supervisor still owns.
type CodexTaskEvents struct {
	StartupStage func(string)
	TurnStarted  func()
	SteerWake    <-chan struct{}
	ClaimSteer   func() (string, string, error)
	ConfirmSteer func(string) error
}

func StreamCodexTask(in io.Writer, out io.Reader, s TaskRunSpec, cwd, version string, bind func(string) error, emit func([]byte), events CodexTaskEvents) error {
	rpc := NewCodexRPC(in, out)
	// Keep draining shutdown output until the worker exits or the
	// supervisor closes its pipe. A full pipe could prevent normal exit.
	defer func() { go func() { _ = rpc.Drain(nil) }() }()
	ctx := context.Background()
	if _, err := rpc.Call(ctx, "initialize", CodexInitializeParams(version)); err != nil {
		return err
	}
	if events.StartupStage != nil {
		events.StartupStage("initialized")
	}
	if err := rpc.Notify("initialized"); err != nil {
		return err
	}
	sandbox, policy := "workspace-write", "workspaceWrite"
	if s.FullAccess {
		sandbox, policy = "danger-full-access", "dangerFullAccess"
	}
	params := map[string]any{"cwd": cwd, "sandbox": sandbox, "approvalPolicy": "never"}
	method := "thread/start"
	if s.Resume {
		method = "thread/resume"
		params["threadId"] = s.Session
		params["excludeTurns"] = true
	}
	model, effort, err := modelcatalog.Resolve(s.Provider, s.Model)
	if err != nil {
		return err
	}
	if model != "" {
		params["model"] = model
	}
	stream := codexTaskStream{thread: s.Session, resumed: s.Resume, write: emit}
	raw, err := rpc.call(ctx, method, params, func(frame codexFrame) error {
		if s.Resume && frame.Method == "thread/tokenUsage/updated" {
			stream.accept(frame)
		}
		return nil
	})
	if err != nil {
		return err
	}
	var thread codexTaskThread
	if json.Unmarshal(raw, &thread) != nil || !uuidPattern.MatchString(thread.Thread.ID) ||
		(s.Resume && thread.Thread.ID != s.Session) || thread.Thread.Status.Type != "idle" || !samePath(thread.Cwd, cwd) ||
		thread.ApprovalPolicy != "never" || thread.Sandbox.Type != policy {
		return fmt.Errorf("%w: unexpected worker thread or permissions", ErrCodexProtocol)
	}
	if events.StartupStage != nil {
		events.StartupStage(method)
	}
	threadID := thread.Thread.ID
	if err := bind(threadID); err != nil {
		return err
	}
	stream.thread = threadID
	params = map[string]any{"threadId": threadID, "input": []map[string]any{
		{"type": "text", "text": taskPrompt(s), "text_elements": []any{}},
	}}
	if model != "" {
		params["model"] = model
	}
	if effort != "" {
		params["effort"] = effort
	}
	// A turn notification can precede the start response. Keep the relevant
	// frames until the response identifies the exact turn.
	var pending []codexFrame
	var pendingBytes int
	raw, err = rpc.call(ctx, "turn/start", params, func(frame codexFrame) error {
		if !codexTaskNotification(frame.Method) {
			return nil
		}
		pendingBytes += len(frame.Params)
		if pendingBytes > 16<<20 {
			return fmt.Errorf("%w: worker events exceed startup buffer", ErrCodexProtocol)
		}
		pending = append(pending, frame)
		return nil
	})
	if err != nil {
		return err
	}
	var started struct{ Turn codexTaskTurn }
	if json.Unmarshal(raw, &started) != nil || started.Turn.ID == "" {
		return fmt.Errorf("%w: worker turn has no identity", ErrCodexProtocol)
	}
	stream.turn = started.Turn.ID
	if events.TurnStarted != nil {
		events.TurnStarted()
	}
	for _, frame := range pending {
		if stream.accept(frame) {
			return nil
		}
	}
	return stream.readTurn(rpc, events)
}

func (s *codexTaskStream) readTurn(rpc *CodexRPC, events CodexTaskEvents) error {
	ticker := time.NewTicker(350 * time.Millisecond)
	defer ticker.Stop()
	requests := make(map[string]bool)
	notes := make(map[string]bool)
	for {
		select {
		case frame, ok := <-rpc.frames:
			if !ok {
				return fmt.Errorf("app-server stopped before ending the worker turn: %w", rpc.readErr())
			}
			if frame.hasID() {
				id := string(frame.ID)
				if frame.Method != "" || !requests[id] {
					return fmt.Errorf("%w: unexpected worker server request or response", ErrCodexProtocol)
				}
				delete(requests, id)
				// The response acknowledges the request. Only the user item
				// establishes that the input made it into the turn.
				continue
			}
			if frame.Method == "item/completed" && len(notes) != 0 {
				var item struct {
					ThreadID, TurnID string
					Item             struct{ Type, ClientID string }
				}
				if json.Unmarshal(frame.Params, &item) == nil && item.ThreadID == s.thread &&
					item.TurnID == s.turn && item.Item.Type == "userMessage" && notes[item.Item.ClientID] {
					if events.ConfirmSteer(item.Item.ClientID) == nil {
						delete(notes, item.Item.ClientID)
					}
				}
			}
			if s.accept(frame) {
				return nil
			}
			continue
		case <-events.SteerWake:
		case <-ticker.C:
		}
		if events.ClaimSteer == nil || rpc.closed {
			continue
		}
		id, text, err := events.ClaimSteer()
		if err != nil || id == "" {
			continue
		}
		rpc.next++
		notes[id] = true
		err = rpc.write(map[string]any{"id": rpc.next, "method": "turn/steer", "params": map[string]any{
			"threadId": s.thread, "expectedTurnId": s.turn, "clientUserMessageId": id,
			"input": []map[string]any{{"type": "text", "text": text, "text_elements": []any{}}},
		}})
		if err == nil {
			requests[fmt.Sprint(rpc.next)] = true
		}
	}
}

func codexTaskNotification(method string) bool {
	switch method {
	case "item/agentMessage/delta", "item/started", "item/completed", "turn/plan/updated", "turn/completed", "thread/tokenUsage/updated", "error":
		return true
	case "item/reasoning/summaryTextDelta", "item/reasoning/summaryPartAdded", "item/reasoning/textDelta":
		return true
	}
	return false
}

type codexTaskStream struct {
	thread, turn string
	write        func([]byte)
	resumed      bool
	liveUsage    bool
	baseline     *codexTokenCounts
	usage        *codexTokenCounts
	waits        map[string]struct{}
	reasoning    map[string]struct{}
}

type codexTokenCounts struct {
	InputTokens, CachedInputTokens, OutputTokens int64
}

func (u codexTokenCounts) minus(base codexTokenCounts) (codexTokenCounts, bool) {
	delta := codexTokenCounts{
		u.InputTokens - base.InputTokens,
		u.CachedInputTokens - base.CachedInputTokens,
		u.OutputTokens - base.OutputTokens,
	}
	return delta, delta.InputTokens >= 0 && delta.CachedInputTokens >= 0 &&
		delta.CachedInputTokens <= delta.InputTokens && delta.OutputTokens >= 0
}

func (s *codexTaskStream) noteUsage(total, last *codexTokenCounts, turn string) {
	if total == nil {
		return
	}
	zero := codexTokenCounts{}
	if _, valid := total.minus(zero); !valid {
		return
	}
	if turn != s.turn || s.turn == "" {
		if s.resumed && !s.liveUsage && turn != "" {
			s.baseline = total
		}
		return
	}
	if !s.resumed {
		s.usage = total
		return
	}
	first := !s.liveUsage
	s.liveUsage = true
	if s.baseline == nil {
		// A resumed server may omit the historical replay. Its first live
		// update still describes both the absolute total and the increment.
		if !first || last == nil {
			return
		}
		if _, valid := last.minus(zero); !valid {
			return
		}
		base, valid := total.minus(*last)
		if !valid {
			return
		}
		s.baseline = &base
	}
	if delta, valid := total.minus(*s.baseline); valid {
		s.usage = &delta
	}
}

func (s *codexTaskStream) emit(event map[string]any) {
	raw, _ := json.Marshal(event)
	s.write(raw)
}

func (s *codexTaskStream) startReasoning(id string) {
	if id == "" {
		return
	}
	if _, seen := s.reasoning[id]; seen {
		return
	}
	if s.reasoning == nil {
		s.reasoning = make(map[string]struct{})
	}
	s.reasoning[id] = struct{}{}
	s.emit(map[string]any{"type": "item.started", "item": map[string]string{"type": "reasoning", "id": id}})
}

func (s *codexTaskStream) accept(frame codexFrame) bool {
	if !codexTaskNotification(frame.Method) {
		return false
	}
	var event struct {
		ThreadID, TurnID, ItemID, Delta string
		Item, Plan                      json.RawMessage
		Turn                            codexTaskTurn
		Error                           struct{ Message string }
		WillRetry                       bool
		TokenUsage                      struct {
			Total, Last *codexTokenCounts
		}
	}
	if json.Unmarshal(frame.Params, &event) != nil || event.ThreadID != s.thread {
		return false
	}
	if frame.Method == "thread/tokenUsage/updated" {
		s.noteUsage(event.TokenUsage.Total, event.TokenUsage.Last, event.TurnID)
		return false
	}
	turn := event.TurnID
	if frame.Method == "turn/completed" {
		turn = event.Turn.ID
	}
	if turn != s.turn {
		return false
	}
	switch frame.Method {
	case "item/reasoning/summaryTextDelta", "item/reasoning/summaryPartAdded", "item/reasoning/textDelta":
		s.startReasoning(event.ItemID)
	case "item/agentMessage/delta":
		if event.ItemID != "" && event.Delta != "" {
			s.emit(map[string]any{"type": "item.text_delta", "delta": event.Delta})
		}
	case "item/started", "item/completed":
		s.item(frame.Method, event.Item)
	case "turn/plan/updated":
		s.emit(map[string]any{"type": "turn.plan_updated", "plan": event.Plan})
	case "error":
		// A retry notification alone is no terminal failure. If the
		// turn does fail, the terminal event supplies the final error.
		if !event.WillRetry {
			s.emit(map[string]any{"type": "error", "message": event.Error.Message})
		}
	case "turn/completed":
		if event.Turn.Status == "completed" {
			result := map[string]any{"type": "turn.completed"}
			if u := s.usage; u != nil {
				result["usage"] = map[string]int64{"input_tokens": u.InputTokens, "cached_input_tokens": u.CachedInputTokens, "output_tokens": u.OutputTokens}
			}
			s.emit(result)
		} else {
			message := event.Turn.Error.Message
			if message == "" {
				message = event.Turn.Status
			}
			s.emit(map[string]any{"type": "turn.failed", "message": message})
		}
		return true
	}
	return false
}

func (s *codexTaskStream) item(method string, raw json.RawMessage) {
	var item struct {
		Type, ID, Text, Command, Status, Server, Tool, Query, Phase string
		CommandActions                                              []struct{ Type, Name, Query, Path string }
		ExitCode                                                    *int
		Summary                                                     []string
		Changes                                                     []struct {
			Path string `json:"path"`
			Diff string `json:"diff,omitempty"`
		}
	}
	if json.Unmarshal(raw, &item) != nil {
		return
	}
	// A coordinator wait can run for minutes. Publish it when it starts and
	// keep the completion from duplicating the same action in the transcript.
	wait := item.Type == "mcpToolCall" && isCoordinatorWait(item.Server, item.Tool)
	if wait && item.ID != "" {
		if _, seen := s.waits[item.ID]; seen {
			if method == "item/completed" {
				delete(s.waits, item.ID)
			}
			return
		}
		if method == "item/started" {
			if s.waits == nil {
				s.waits = make(map[string]struct{})
			}
			s.waits[item.ID] = struct{}{}
			s.emit(map[string]any{"type": "coordinator.wait_started"})
			return
		}
		item.Server = CoordinatorServerName
	}
	event := map[string]any{"type": "item.completed"}
	if method == "item/started" {
		if item.Type == "reasoning" {
			s.startReasoning(item.ID)
			return
		}
		if item.Type != "commandExecution" {
			return
		}
		event["type"] = "item.started"
	}
	switch item.Type {
	case "agentMessage":
		event["item"] = map[string]any{"type": "agent_message", "text": item.Text, "phase": item.Phase}
	case "commandExecution":
		command := map[string]any{"type": "command_execution", "id": item.ID, "command": item.Command, "status": item.Status, "exit_code": item.ExitCode}
		if len(item.CommandActions) == 1 {
			action := item.CommandActions[0]
			switch action.Type {
			case "read":
				command["activity"] = "read:" + action.Name
			case "search":
				command["activity"] = "search:" + action.Query
			case "listFiles":
				command["activity"] = "list:" + action.Path
			}
		}
		event["item"] = command
	case "reasoning":
		event["item"] = map[string]any{"type": "reasoning", "id": item.ID, "summary": item.Summary}
	case "fileChange":
		event["item"] = map[string]any{"type": "file_change", "status": item.Status, "changes": item.Changes}
	case "mcpToolCall":
		event["item"] = map[string]any{"type": "mcp_tool_call", "server": item.Server, "tool": item.Tool}
	case "webSearch":
		event["item"] = map[string]any{"type": "web_search", "query": item.Query}
	case "contextCompaction":
		event["item"] = map[string]any{"type": "context_compaction"}
	default:
		return
	}
	s.emit(event)
}
