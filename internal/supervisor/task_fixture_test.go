package supervisor

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
)

// taskWorkerFixture imitates a Claude (`-p`) or Codex (`exec`) worker run. It
// is not a model. It reports its conversation ID as the real CLIs do, starts
// the Kotel worker MCP server named in its arguments, calls read_task, and
// ends according to mode. Every run appends its argv and working directory to
// $MESSENGER_TASK_LOG.
func taskWorkerFixture(mode string) int {
	args := os.Args[1:]
	appServer := len(args) > 0 && args[0] == "app-server"
	codex := appServer || len(args) > 0 && args[0] == "exec"
	cursor := false
	for _, a := range args {
		cursor = cursor || a == "--approve-mcps"
	}
	wd, _ := os.Getwd()
	profileVar := "CLAUDE_CONFIG_DIR"
	if codex {
		profileVar = "CODEX_HOME"
	} else if cursor {
		profileVar = "CURSOR_CONFIG_DIR"
	}
	logRun := func(sandbox, resumed string) {
		if logPath := os.Getenv("MESSENGER_TASK_LOG"); logPath != "" {
			line, _ := json.Marshal(map[string]any{"args": args, "cwd": wd, "worker_run": os.Getenv(adapters.WorkerRunVariable), "sandbox": sandbox, "resumed": resumed, "environment": os.Getenv(profileVar), "cursor_data": os.Getenv("CURSOR_DATA_DIR")})
			if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
				f.Write(append(line, '\n'))
				f.Close()
			}
		}
	}
	if !appServer {
		logRun("", "")
	}
	var session, command string
	var mcpArgs []string
	resume := false
	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "--session-id" && i+1 < len(args):
			session = args[i+1]
		case args[i] == "--resume" && i+1 < len(args):
			session, resume = args[i+1], true
		case strings.HasPrefix(args[i], "--resume="):
			session, resume = strings.TrimPrefix(args[i], "--resume="), true
		case codex && args[i] == "resume" && i+1 < len(args):
			session, resume = args[i+1], true
		case args[i] == "--mcp-config" && i+1 < len(args):
			var cfg struct {
				MCPServers map[string]struct {
					Command string   `json:"command"`
					Args    []string `json:"args"`
				} `json:"mcpServers"`
			}
			_ = json.Unmarshal([]byte(args[i+1]), &cfg)
			server := cfg.MCPServers[adapters.TaskServerName]
			command, mcpArgs = server.Command, server.Args
		case args[i] == "-c" && i+1 < len(args):
			key, value, _ := strings.Cut(args[i+1], "=")
			switch key {
			case "mcp_servers." + adapters.TaskServerName + ".command":
				_ = json.Unmarshal([]byte(value), &command)
			case "mcp_servers." + adapters.TaskServerName + ".args":
				_ = json.Unmarshal([]byte(value), &mcpArgs)
			}
		}
	}
	var serverEnv []string
	if cursor {
		// Like Cursor: the server comes from mcp.json, and its environment
		// is a short default list plus the entry's env, where ${env:NAME}
		// takes this process's value.
		dir := os.Getenv("CURSOR_CONFIG_DIR")
		if dir == "" {
			home, _ := os.UserHomeDir()
			dir = filepath.Join(home, ".cursor")
		}
		raw, _ := os.ReadFile(filepath.Join(dir, "mcp.json"))
		var cfg struct {
			MCPServers map[string]struct {
				Command string            `json:"command"`
				Args    []string          `json:"args"`
				Env     map[string]string `json:"env"`
			} `json:"mcpServers"`
		}
		_ = json.Unmarshal(raw, &cfg)
		entry := cfg.MCPServers[adapters.TaskServerName]
		command, mcpArgs = entry.Command, entry.Args
		for _, name := range []string{"HOME", "PATH", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "LOCALAPPDATA"} {
			if v, ok := os.LookupEnv(name); ok {
				serverEnv = append(serverEnv, name+"="+v)
			}
		}
		for name, value := range entry.Env {
			if strings.HasPrefix(value, "${env:") && strings.HasSuffix(value, "}") {
				value = os.Getenv(strings.TrimSuffix(strings.TrimPrefix(value, "${env:"), "}"))
			}
			serverEnv = append(serverEnv, name+"="+value)
		}
		if session == "" {
			session = fmt.Sprintf("cursor-chat-%d", time.Now().UnixNano())
		}
	}
	if codex && session == "" {
		session = "019a0000-0000-7000-8000-" + fmt.Sprintf("%012d", time.Now().UnixNano()%1e12)
	}
	if mode == "wrong-session" {
		session = "00000000-0000-4000-8000-000000000bad"
	}
	emit := func(v any) {
		line, _ := json.Marshal(v)
		fmt.Printf("%s\n", line)
	}
	notify := func(method string, params map[string]any) {
		params["threadId"] = session
		params["turnId"] = "fixture-turn"
		emit(map[string]any{"method": method, "params": params})
	}
	if appServer {
		requests := bufio.NewScanner(os.Stdin)
		for requests.Scan() {
			var request struct {
				ID     int
				Method string
				Params struct {
					ThreadID, Cwd, Sandbox, ApprovalPolicy string
				}
			}
			if err := json.Unmarshal(requests.Bytes(), &request); err != nil {
				return 8
			}
			var result any
			switch request.Method {
			case "initialize":
				result = map[string]any{}
			case "initialized":
				continue
			case "thread/start", "thread/resume":
				logRun(request.Params.Sandbox, request.Params.ThreadID)
				if request.Method == "thread/resume" && mode != "wrong-session" {
					session = request.Params.ThreadID
				}
				policy := "workspaceWrite"
				if request.Params.Sandbox == "danger-full-access" {
					policy = "dangerFullAccess"
				}
				result = map[string]any{"thread": map[string]any{"id": session, "status": map[string]any{"type": "idle"}}, "cwd": request.Params.Cwd, "approvalPolicy": request.Params.ApprovalPolicy, "sandbox": map[string]any{"type": policy}}
			case "turn/start":
				if request.Params.ThreadID != session {
					return 8
				}
				if mode == "stream" {
					notify("item/reasoning/textDelta", map[string]any{"delta": "private fixture reasoning"})
					notify("item/agentMessage/delta", map[string]any{"itemId": "text", "delta": "Первый "})
					notify("item/agentMessage/delta", map[string]any{"itemId": "text", "delta": "ответ"})
				}
				result = map[string]any{"turn": map[string]any{"id": "fixture-turn", "status": "inProgress"}}
			default:
				return 8
			}
			emit(map[string]any{"id": request.ID, "result": result})
			if request.Method == "turn/start" {
				break
			}
		}
		if mode == "stream" {
			release := filepath.Join(os.Getenv("MESSENGER_TASK_DIR"), "finish-stream")
			for until := time.Now().Add(6 * time.Second); ; {
				if _, err := os.Stat(release); err == nil || time.Now().After(until) {
					break
				}
				time.Sleep(10 * time.Millisecond)
			}
			notify("item/completed", map[string]any{"item": map[string]any{"type": "agentMessage", "id": "text", "text": "Первый ответ"}})
		}
	}
	if codex {
		if !appServer {
			emit(map[string]any{"type": "thread.started", "thread_id": session})
		}
		if mode == "report-model" {
			at := time.Now()
			profile := os.Getenv("CODEX_HOME")
			if profile == "" {
				return 7
			}
			dir := filepath.Join(profile, "sessions", filepath.FromSlash(at.Format("2006/01/02")))
			if err := os.MkdirAll(dir, 0700); err != nil {
				return 7
			}
			model := fmt.Sprintf(`{"timestamp":%q,"type":"turn_context","payload":{"model":"gpt-6.2-astra","effort":"high"}}`, at.UTC().Format(time.RFC3339Nano))
			if err := os.WriteFile(filepath.Join(dir, "rollout-fixture-"+session+".jsonl"), []byte(model+"\n"), 0600); err != nil {
				return 7
			}
		}
	} else {
		emit(map[string]any{"type": "system", "subtype": "init", "session_id": session})
	}
	_ = resume

	server := exec.Command(command, mcpArgs...)
	if cursor {
		server.Env = serverEnv
	}
	in, _ := server.StdinPipe()
	outPipe, _ := server.StdoutPipe()
	if err := server.Start(); err != nil {
		return 3
	}
	reader := bufio.NewReader(outPipe)
	id := 0
	call := func(method string, params any) (map[string]any, error) {
		id++
		line, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params})
		if _, err := in.Write(append(line, '\n')); err != nil {
			return nil, err
		}
		raw, err := reader.ReadBytes('\n')
		if err != nil {
			return nil, err
		}
		var resp struct {
			Result map[string]any `json:"result"`
		}
		return resp.Result, json.Unmarshal(raw, &resp)
	}
	tool := func(name string, arguments map[string]any) (string, bool) {
		result, err := call("tools/call", map[string]any{"name": name, "arguments": arguments})
		if err != nil {
			return err.Error(), false
		}
		isErr, _ := result["isError"].(bool)
		content, _ := result["content"].([]any)
		text := ""
		if len(content) == 1 {
			item, _ := content[0].(map[string]any)
			text, _ = item["text"].(string)
		}
		return text, !isErr
	}
	defer func() {
		in.Close()
		_ = server.Wait()
	}()
	if _, err := call("initialize", map[string]any{"protocolVersion": "2025-06-18"}); err != nil {
		return 4
	}
	var raw string
	var ok bool
	// Tools open once Messenger has bound the conversation; retry briefly.
	for deadline := time.Now().Add(5 * time.Second); ; {
		raw, ok = tool("read_task", map[string]any{})
		if ok || time.Now().After(deadline) || mode == "wrong-session" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	var brief struct {
		Task, Answer, Question string
	}
	_ = json.Unmarshal([]byte(raw), &brief)
	finish := func() {
		if appServer {
			notify("turn/completed", map[string]any{"turn": map[string]any{"id": "fixture-turn", "status": "completed"}})
		} else if codex {
			emit(map[string]any{"type": "turn.completed"})
		} else {
			emit(map[string]any{"type": "result", "subtype": "success", "is_error": false, "session_id": session})
		}
	}
	switch mode {
	case "team-report":
		if !ok {
			return 9
		}
		denial, allowed := tool("start_task", map[string]any{"text": "forbidden"})
		if allowed || denial != "unknown tool" {
			return 9
		}
		denial, allowed = tool("report", map[string]any{"text": "picture", "images": []string{"fixture.png"}})
		if allowed || !strings.Contains(denial, "team tasks accept text reports only") {
			return 9
		}
		revision, e := os.ReadFile("REVISION")
		if e != nil {
			return 9
		}
		if _, ok := tool("report", map[string]any{"text": "verified " + string(revision) + "; coordinator operation denied"}); !ok {
			return 9
		}
	case "remote-burst", "remote-burst-failed", "remote-burst-cancelled":
		for i := 0; i < 16; i++ {
			text := fmt.Sprintf("fixture-line-%d", i)
			if appServer {
				notify("item/completed", map[string]any{"item": map[string]any{"type": "agentMessage", "id": fmt.Sprintf("line-%d", i), "text": text}})
			} else if cursor {
				emit(map[string]any{"type": "assistant", "model_call_id": fmt.Sprintf("line-%d", i), "message": map[string]any{"role": "assistant", "content": []map[string]string{{"type": "text", "text": text}}}})
			} else {
				emit(map[string]any{"type": "assistant", "session_id": session, "message": map[string]any{"content": []map[string]string{{"type": "text", "text": text}}}})
			}
		}
		switch mode {
		case "remote-burst-failed":
			fmt.Fprintln(os.Stderr, "fixture failure")
			return 1
		case "remote-burst-cancelled":
			time.Sleep(30 * time.Second)
			return 1
		}
		tool("report", map[string]any{"text": "remote probe complete"})
	case "report", "report-model", "wrong-session", "stream":
		tool("report", map[string]any{"text": "done: " + brief.Task})
	case "reconnect-report", "capacity-report":
		tool("report", map[string]any{"text": "work summary"})
		emit(map[string]any{"type": "error", "message": "Reconnecting... 4/5 (Selected model is at capacity. Please try a different model.)"})
		if mode == "capacity-report" {
			return 0
		}
	case "chatty":
		// Many feed lines right before the exit: the last line must still
		// be read after the process is gone.
		tool("report", map[string]any{"text": "done: " + brief.Task})
		for i := 0; i < 400; i++ {
			emit(map[string]any{"type": "item.completed", "item": map[string]any{"type": "agent_message", "text": fmt.Sprintf("step %d %s", i, strings.Repeat("x", 200))}})
		}
	case "ask-then-report":
		if brief.Answer == "" {
			tool("ask", map[string]any{"text": "Which level?"})
		} else {
			// T-033: a resumed run gets no task text unless it asks.
			var again struct{ Task string }
			full, _ := tool("read_task", map[string]any{"include_task": true})
			_ = json.Unmarshal([]byte(full), &again)
			if brief.Task != "" || again.Task == "" {
				tool("report", map[string]any{"text": "task text: first " + brief.Task + ", again " + again.Task})
				break
			}
			tool("report", map[string]any{"text": "done with " + brief.Answer + " for " + brief.Question})
		}
	case "ask-owner":
		if brief.Answer == "" {
			tool("ask_owner", map[string]any{"text": "May I delete the old saves?"})
		} else {
			tool("report", map[string]any{"text": "owner said " + brief.Answer})
		}
	case "exit1":
		tool("report", map[string]any{"text": "claims done"})
		finish()
		return 1
	case "stderr-only":
		// A CLI that stops before it reports anything in its own output
		// (coordinator, 2026-11-12: Cursor exit code 1, no text).
		fmt.Fprintln(os.Stderr, "progress noise\nError: model claude-opus-5-thinking-hig is not available; api_key=REDACTION_TEST_MARKER")
		return 1
	case "stderr-limit":
		fmt.Fprintln(os.Stderr, "Error: You've hit your usage limit. Try again at 18:12.")
		return 1
	case "usage-limit":
		// The provider's limit, in the documented event shapes (T-034).
		if codex {
			emit(map[string]any{"type": "turn.failed", "error": map[string]any{"message": "You've hit your usage limit. Try again at 18:12."}})
		} else if cursor {
			emit(map[string]any{"type": "result", "subtype": "error", "is_error": true, "session_id": session, "result": "You've hit your usage limit. Try again at 18:12."})
		} else {
			emit(map[string]any{"type": "rate_limit_event", "session_id": session, "rate_limit_info": map[string]any{"status": "rejected", "resetsAt": 1762538400, "rateLimitType": "five_hour"}})
			emit(map[string]any{"type": "result", "subtype": "success", "is_error": true, "session_id": session, "result": "Claude AI usage limit reached|1762538400"})
		}
		return 1
	case "plain-chat-reply":
		if !ok || !appServer {
			return 7
		}
		notify("item/completed", map[string]any{"item": map[string]any{
			"type": "agentMessage", "id": "reply", "phase": "final_answer", "text": "Что именно проверить?",
		}})
	case "no-disposition":
	case "two-dispositions":
		tool("report", map[string]any{"text": "first"})
		if _, ok := tool("ask", map[string]any{"text": "second"}); ok {
			return 5
		}
	case "slow":
		time.Sleep(30 * time.Second)
	case "final-then-stay":
		// T-172: the turn ends, the CLI stays up.
		tool("report", map[string]any{"text": "done, still up"})
		finish()
		time.Sleep(30 * time.Second)
		return 0
	case "final-then-exit":
		tool("report", map[string]any{"text": "finished"})
		finish()
		time.Sleep(2 * time.Second)
		return 0
	case "sleep":
		// A leftover child of "leave-child" on Windows.
		time.Sleep(30 * time.Second)
		return 0
	case "leave-child", "leave-child-silent":
		if mode == "leave-child" {
			tool("report", map[string]any{"text": "done, but a child stays"})
		}
		child := exec.Command("/bin/sh", "-c", `trap "" TERM; sleep 30`)
		// D-147: the child keeps the worker's output and error output open,
		// as a diff window or a server started by an agent does.
		child.Stdout, child.Stderr = os.Stdout, os.Stderr
		if runtime.GOOS == "windows" {
			self, _ := os.Executable()
			child = exec.Command(self)
			child.Env = append(os.Environ(), "MESSENGER_TASK_FIXTURE=sleep")
		}
		if err := child.Start(); err != nil {
			return 6
		}
		_ = os.WriteFile(filepath.Join(os.Getenv("MESSENGER_TASK_DIR"), "child.pid"), []byte(fmt.Sprint(child.Process.Pid)), 0o600)
	}
	finish()
	return 0
}
