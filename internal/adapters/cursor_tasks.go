package adapters

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
)

// Cursor task runs (T-012, D-049).
//
// Cursor CLI takes MCP servers only from its own mcp.json, not from the
// command line. Kotel keeps one entry there that starts
// `messenger task-mcp --from-env`. The run's database, run ID and receipt
// reach it through AGENT_MESSENGER_TASK, which the entry passes on with
// Cursor's ${env:NAME} interpolation. In a Cursor session that Messenger did
// not start the variable is empty and the server lists no tools.

// TaskEnvVariable names the variable that carries a Cursor run to its tools.
const TaskEnvVariable = "AGENT_MESSENGER_TASK"

// WorkerRunVariable marks every worker run's environment (D-050). A worker
// opened in the project folder may load the owner's coordinator connection;
// the standalone coordinator server lists no tools when it sees this variable.
const WorkerRunVariable = "AGENT_MESSENGER_WORKER_RUN"

// TaskEnv returns worker-specific settings without editing the owner's profile.
func TaskEnv(s TaskRunSpec) []string {
	if s.Provider == "claude" {
		_, effort, err := modelcatalog.Resolve(s.Provider, s.Model)
		if err == nil && effort != "" {
			return []string{"CLAUDE_CODE_EFFORT_LEVEL=" + effort}
		}
	}
	if s.Provider != "cursor" && s.Provider != "antigravity" {
		return nil
	}
	values := map[string]string{"db": s.DB, "run": s.RunID, "receipt": s.Receipt}
	if s.CoordinatorDB != "" {
		values["coordinator_db"] = s.CoordinatorDB
	}
	raw, _ := json.Marshal(values)
	if s.Provider == "cursor" {
		return append(CursorProgramEnv(s.CLI), TaskEnvVariable+"="+string(raw))
	}
	return []string{TaskEnvVariable + "=" + string(raw)}
}

func cursorTaskEntry(messenger string) map[string]any {
	return map[string]any{
		"command": messenger,
		"args":    []string{"task-mcp", "--from-env"},
		"env":     map[string]string{TaskEnvVariable: "${env:" + TaskEnvVariable + "}"},
	}
}

// EnsureCursorTaskServer installs Kotel's worker entry and migrates the
// previous managed entry. Custom entries and invalid files are preserved.
func EnsureCursorTaskServer(path, messenger string) error {
	if !filepath.IsAbs(path) || !filepath.IsAbs(messenger) {
		return errors.New("cursor mcp.json and messenger need absolute paths")
	}
	return ensureWorkerMCPConfig(path, messenger, cursorTaskEntry, true)
}

func ensureWorkerMCPConfig(path, messenger string, entry func(string) map[string]any, migrateLegacy bool) error {
	top := map[string]json.RawMessage{}
	raw, err := os.ReadFile(path)
	switch {
	case err == nil:
		if len(bytes.TrimSpace(raw)) > 0 {
			if err := json.Unmarshal(raw, &top); err != nil {
				return fmt.Errorf("%s is not valid JSON; Messenger does not change it: %w", path, err)
			}
		}
	case errors.Is(err, os.ErrNotExist):
	default:
		return err
	}
	if top == nil {
		return fmt.Errorf("%s: MCP configuration is not an object", path)
	}
	servers := map[string]json.RawMessage{}
	if existing, ok := top["mcpServers"]; ok && string(existing) != "null" {
		if err := json.Unmarshal(existing, &servers); err != nil {
			return fmt.Errorf("%s: mcpServers is not an object; Messenger does not change it", path)
		}
	}
	want, _ := json.Marshal(entry(messenger))
	current, exists := servers[TaskServerName]
	if exists && !managedTaskEntry(current, entry) {
		return fmt.Errorf("%s: MCP server %s is already configured", path, TaskServerName)
	}
	migrate := migrateLegacy && managedTaskEntry(servers[legacyTaskServerName], entry)
	if exists && !migrate && sameJSON(current, want) {
		return nil
	}
	if migrate {
		delete(servers, legacyTaskServerName)
	}
	servers[TaskServerName] = want
	encodedServers, _ := json.Marshal(servers)
	top["mcpServers"] = encodedServers
	out, err := json.MarshalIndent(top, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".mcp-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	mode := os.FileMode(0o600)
	if info, err := os.Stat(path); err == nil {
		mode = info.Mode().Perm()
	}
	_, err = tmp.Write(append(out, '\n'))
	if err == nil {
		err = tmp.Chmod(mode)
	}
	if err == nil {
		err = tmp.Sync()
	}
	if err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

func managedTaskEntry(raw json.RawMessage, build func(string) map[string]any) bool {
	var entry struct {
		Command string `json:"command"`
	}
	if json.Unmarshal(raw, &entry) != nil || !filepath.IsAbs(entry.Command) {
		return false
	}
	want, _ := json.Marshal(build(entry.Command))
	return sameJSON(raw, want)
}

func sameJSON(a, b []byte) bool {
	var x, y any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	ea, _ := json.Marshal(x)
	eb, _ := json.Marshal(y)
	return bytes.Equal(ea, eb)
}

// CursorConfigFiles are the mcp.json files a Cursor run may read: the
// default ~/.cursor, and the run's own profile folder (CURSOR_CONFIG_DIR)
// when it has one.
func CursorConfigFiles(home, profile string) []string {
	files := []string{filepath.Join(home, ".cursor", "mcp.json")}
	if profile != "" && filepath.Clean(profile) != filepath.Join(home, ".cursor") {
		files = append(files, filepath.Join(profile, "mcp.json"))
	}
	return files
}

func cursorTaskArgs(s TaskRunSpec) ([]string, error) {
	if s.Resume && s.Session == "" {
		return nil, errors.New("a resumed Grok Build task needs its recorded chat id")
	}
	if !s.Resume && s.Session != "" {
		return nil, errors.New("a new Grok Build task must not name a chat")
	}
	if s.Session != "" {
		if err := rejectLooseID(s.Session); err != nil {
			return nil, err
		}
		if strings.HasPrefix(s.Session, "-") {
			return nil, errors.New("invalid Grok Build chat id")
		}
	}
	args := append(CursorProgram(s.CLI), "-p", "--output-format", "stream-json", "--stream-partial-output", "--trust", "--approve-mcps")
	if s.Profile == ProfileMessengerOnly {
		// Tests: tools other than Messenger's are not approved, and the
		// sandbox stays on.
		args = append(args, "--sandbox", "enabled")
	} else {
		// D-023, D-028: a headless run cannot ask, so its actions are
		// approved, as for the other workers. The project's own Cursor
		// rules still apply. Without full access (D-065) the sandbox is
		// asked for explicitly, so a forced run never depends on the
		// owner's own sandbox setting.
		args = append(args, "--force")
		if s.FullAccess {
			args = append(args, "--sandbox", "disabled")
		} else {
			args = append(args, "--sandbox", "enabled")
		}
	}
	if s.Model != "" {
		args = append(args, "--model", s.Model)
	}
	if s.Resume {
		args = append(args, "--resume="+s.Session, taskPrompt(s))
		return args, ExplicitResume(args, s.Session)
	}
	return append(args, taskPrompt(s)), nil
}

// cursorToolCall returns the "<kind>ToolCall" object of a tool_call event.
func cursorToolCall(e map[string]any) (string, map[string]any) {
	call, _ := e["tool_call"].(map[string]any)
	for key, value := range call {
		if strings.HasSuffix(key, "ToolCall") {
			m, _ := value.(map[string]any)
			return key, m
		}
	}
	return "", nil
}

func parseCursorEvent(e map[string]any, kind string, r *TaskEventResult, note func(string)) {
	switch kind {
	case "system":
		if e["subtype"] == "init" {
			id, _ := e["session_id"].(string)
			note(id)
			r.noteModel(e)
		}
	case "result":
		id, _ := e["session_id"].(string)
		note(id)
		if text, _ := e["result"].(string); text != "" {
			r.noteReply(text)
		}
		cursorUsage(e, r)
		subtype, _ := e["subtype"].(string)
		isErr, _ := e["is_error"].(bool)
		if subtype == "success" && !isErr {
			if r.Failure == "" {
				r.Completed = true
			}
		} else {
			r.Completed = false
			r.Failure = "Grok Build result " + subtype
			text, _ := e["result"].(string)
			if text == "" {
				text = errorText(e)
			}
			r.noteFailure(text, taskNow())
		}
	case "error":
		r.Completed = false
		text := errorText(e)
		r.Failure = withErrorText("Grok Build error", text)
		r.noteFailure(text, taskNow())
	default:
		// Every other event names the same chat; a different one is a
		// conflict.
		if id, _ := e["session_id"].(string); id != "" {
			note(id)
		}
	}
}

func cursorFeedEntries(e map[string]any) []FeedEntry {
	switch e["type"] {
	case "thinking":
		switch e["subtype"] {
		case "delta":
			return []FeedEntry{{Kind: "thinking_start", Title: "thinking"}}
		case "completed":
			return []FeedEntry{{Kind: "thinking_end", Title: "thinking"}}
		}
	case "assistant":
		kind := "text"
		// Timestamped events without a model call ID contain new text.
		// The other forms are complete snapshots, replacing the preview.
		if e["timestamp_ms"] != nil && e["model_call_id"] == nil {
			kind = "text_delta"
		}
		var text strings.Builder
		message, _ := e["message"].(map[string]any)
		content, _ := message["content"].([]any)
		for _, c := range content {
			block, _ := c.(map[string]any)
			if block["type"] == "text" {
				part, _ := block["text"].(string)
				text.WriteString(part)
			}
		}
		if text.Len() > 0 && (kind == "text_delta" || strings.TrimSpace(text.String()) != "") {
			return []FeedEntry{{Kind: kind, Text: text.String()}}
		}
	case "tool_call":
		key, call := cursorToolCall(e)
		if e["subtype"] == "completed" && key == "writeToolCall" {
			result, _ := call["result"].(map[string]any)
			success, _ := result["success"].(map[string]any)
			if path, _ := success["path"].(string); path != "" {
				return []FeedEntry{{Kind: "tool", Title: "applied_file_change", Text: path}}
			}
		}
		if e["subtype"] == "completed" && key == "shellToolCall" {
			result, _ := call["result"].(map[string]any)
			success, _ := result["success"].(map[string]any)
			exitCode, _ := success["exitCode"].(float64)
			outcome := ""
			if result["error"] != nil || result["failure"] != nil || exitCode != 0 {
				outcome = "failed"
			}
			return commandEnd(nil, e["call_id"], outcome)
		}
		if e["subtype"] != "started" {
			return nil
		}
		args, _ := call["args"].(map[string]any)
		switch key {
		case "", "getMcpToolsToolCall":
			return nil
		case "mcpToolCall":
			server, _ := args["providerIdentifier"].(string)
			tool, _ := args["toolName"].(string)
			if isTaskServer(server) && !isCoordinatorActivity(tool) {
				return nil
			}
			return []FeedEntry{{Kind: "tool", Title: server + "." + tool}}
		case "shellToolCall":
			command, _ := args["command"].(string)
			description, _ := args["description"].(string)
			entries := appendCommandEvent(nil, "command_start", e["call_id"])
			return append(entries, FeedEntry{Kind: "tool", Title: "Команда", Text: command, Description: description})
		}
		return []FeedEntry{{Kind: "tool", Title: strings.TrimSuffix(key, "ToolCall"), Text: toolSummary(args)}}
	}
	return nil
}
