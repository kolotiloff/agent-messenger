package adapters

import (
	"errors"
	"path/filepath"
	"strconv"
	"sync"

	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
)

func antigravityTaskArgs(s TaskRunSpec) ([]string, error) {
	if s.Profile != ProfileWorker {
		return nil, errors.New("Antigravity requires the normal worker profile")
	}
	if s.Resume && !uuidPattern.MatchString(s.Session) {
		return nil, errors.New("a resumed Antigravity task needs its recorded conversation UUID")
	}
	if !s.Resume && s.Session != "" {
		return nil, errors.New("a new Antigravity task must not name a conversation")
	}
	model, effort, err := modelcatalog.Resolve(s.Provider, s.Model)
	if err != nil {
		return nil, err
	}
	args := []string{s.CLI, "--output-format", "stream-json", "--disable-slash-commands"}
	if !s.FullAccess {
		args = append(args, "--sandbox")
	}
	if model != "" {
		args = append(args, "--model", model)
	}
	if effort != "" {
		args = append(args, "--effort", effort)
	}
	if s.Resume {
		args = append(args, "--conversation", s.Session)
	}
	return append(args, "-p", taskPrompt(s)), nil
}

var antigravityConfigMu sync.Mutex

// EnsureAntigravityTaskServer installs the shared stdio worker entry. The
// run's receipt is passed through the CLI's process environment.
func EnsureAntigravityTaskServer(profile, messenger string) error {
	if !filepath.IsAbs(profile) || !filepath.IsAbs(messenger) {
		return errors.New("Antigravity profile and worker program need absolute paths")
	}
	antigravityConfigMu.Lock()
	defer antigravityConfigMu.Unlock()
	return ensureWorkerMCPConfig(filepath.Join(profile, "config", "mcp_config.json"), messenger, antigravityTaskEntry, false)
}

func antigravityTaskEntry(messenger string) map[string]any {
	tools := make(map[string]any, len(TaskToolNames)+len(ChatCoordinatorToolNames))
	for _, names := range [][]string{TaskToolNames, ChatCoordinatorToolNames} {
		for _, name := range names {
			tools[name] = map[string]bool{"eager": true}
		}
	}
	return map[string]any{
		"command": messenger,
		"args":    []string{"task-mcp", "--from-env"},
		"tools":   tools,
	}
}

func parseAntigravityEvent(e map[string]any, r *TaskEventResult, note func(string)) {
	switch e["event"] {
	case "init":
		id, _ := e["conversation_id"].(string)
		if !uuidPattern.MatchString(id) || r.Session != "" || r.Failure != "" {
			r.Failure = "Antigravity did not report a valid initial conversation UUID"
			return
		}
		note(id)
		init, _ := e["init"].(map[string]any)
		if model, _ := init["model"].(string); len(model) <= 120 {
			r.Model = model
		}
	case "step_update":
		step, _ := e["step_update"].(map[string]any)
		if id, _ := step["conversation_id"].(string); r.Session != "" {
			note(id)
		}
		if step["step_type"] == "agent_response" {
			text, _ := step["text_delta"].(string)
			r.noteText(text)
		}
	case "result":
		result, _ := e["result"].(map[string]any)
		id, _ := result["conversation_id"].(string)
		status, _ := result["status"].(string)
		if r.Session != "" {
			note(id)
		}
		if r.Completed {
			r.Failure = "Antigravity reported more than one result"
			return
		}
		text, _ := result["response"].(string)
		r.noteText(text)
		if status == "SUCCESS" && r.Session != "" && id == r.Session && r.Failure == "" && !r.Conflicting {
			r.Completed = true
			return
		}
		r.Failure = "Antigravity did not confirm a successful result for the worker conversation"
		if detail, _ := result["error"].(string); detail != "" {
			r.noteFailure(detail, taskNow())
		}
	}
}

func antigravityFeedEntries(e map[string]any) []FeedEntry {
	if e["event"] != "step_update" {
		return nil
	}
	step, _ := e["step_update"].(map[string]any)
	if step["step_type"] == "agent_response" {
		if text, _ := step["text_delta"].(string); text != "" {
			return []FeedEntry{{Kind: "text_delta", Text: text}}
		}
	}
	if step["step_type"] != "tool" || step["tool_name"] != "run_command" {
		return nil
	}
	index, ok := step["step_index"].(float64)
	if !ok || index < 0 || index != float64(int(index)) {
		return nil
	}
	id := "agy-" + strconv.Itoa(int(index))
	info, _ := step["tool_info"].(map[string]any)
	params, _ := info["parameters"].(map[string]any)
	command, _ := params["CommandLine"].(string)
	switch step["state"] {
	case "ACTIVE":
		return []FeedEntry{{Kind: "command_start", Title: id, Text: command}}
	case "DONE":
		feed := []FeedEntry{{Kind: "command_end", Title: id}}
		if command != "" {
			feed = append(feed, FeedEntry{Kind: "tool", Title: "command_execution", Text: command})
		}
		return feed
	}
	return nil
}
