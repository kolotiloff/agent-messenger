package adapters

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestAntigravityTaskResume(t *testing.T) {
	const id = "10000000-0000-4000-8000-000000000001"
	s := TaskRunSpec{
		Provider: "antigravity", CLI: "agy", Messenger: "messenger", DB: "test.db",
		RunID: "test-run", Receipt: "test-receipt", Profile: ProfileWorker,
		Model: "gemini-4-neon-high",
	}
	args, err := TaskArgs(s)
	if err != nil || slices.Contains(args, "--conversation") || !slices.Contains(args, "--sandbox") {
		t.Fatalf("new run argv = %q, error = %v", args, err)
	}
	s.Resume = true
	if _, err := TaskArgs(s); err == nil {
		t.Fatal("a resumed task accepted a missing conversation")
	}
	s.Session = id
	args, err = TaskArgs(s)
	if err != nil {
		t.Fatal(err)
	}
	i := slices.Index(args, "--conversation")
	if i < 0 || i+1 >= len(args) || args[i+1] != id || slices.Contains(args, "--continue") {
		t.Fatalf("resume argv = %q", args)
	}
}

func TestAntigravityTaskStream(t *testing.T) {
	const id = "10000000-0000-4000-8000-000000000001"
	init := []byte(`{"event":"init","conversation_id":"` + id + `","init":{"model":"gemini-4-neon-high"}}`)
	delta := []byte(`{"event":"step_update","step_update":{"conversation_id":"` + id + `","step_type":"agent_response","text_delta":"Done"}}`)
	result := []byte(`{"event":"result","result":{"conversation_id":"` + id + `","status":"SUCCESS","response":"Done."}}`)
	var r TaskEventResult
	for _, line := range [][]byte{init, delta, result} {
		ParseTaskEvent("antigravity", line, &r)
	}
	if !r.Completed || r.Conflicting || r.Failure != "" || r.Session != id || r.FinalText != "Done." || r.Model != "gemini-4-neon-high" {
		t.Fatalf("result = %+v", r)
	}
	feed := TaskFeedEntries("antigravity", delta)
	if len(feed) != 1 || feed[0].Kind != "text_delta" || feed[0].Text != "Done" {
		t.Fatalf("feed = %+v", feed)
	}
	var missingInit TaskEventResult
	ParseTaskEvent("antigravity", result, &missingInit)
	if missingInit.Completed || missingInit.Session != "" || missingInit.Failure == "" {
		t.Fatalf("unbound result = %+v", missingInit)
	}
	var wrongID TaskEventResult
	ParseTaskEvent("antigravity", init, &wrongID)
	ParseTaskEvent("antigravity", []byte(`{"event":"result","result":{"conversation_id":"10000000-0000-4000-8000-000000000002","status":"SUCCESS"}}`), &wrongID)
	if wrongID.Completed || !wrongID.Conflicting {
		t.Fatalf("mismatched result = %+v", wrongID)
	}
}

func TestAntigravityTaskServerPreservesMCPConfig(t *testing.T) {
	profile := t.TempDir()
	dir := filepath.Join(profile, "config")
	path := filepath.Join(dir, "mcp_config.json")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	const before = `{"mcpServers":{"other":{"command":"example"}}}`
	if err := os.WriteFile(path, []byte(before), 0600); err != nil {
		t.Fatal(err)
	}
	worker := filepath.Join(profile, "messenger")
	if err := EnsureAntigravityTaskServer(profile, worker); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var config struct {
		Servers map[string]struct {
			Command string
			Args    []string
		} `json:"mcpServers"`
	}
	if err := json.Unmarshal(data, &config); err != nil {
		t.Fatal(err)
	}
	entry := config.Servers[TaskServerName]
	if config.Servers["other"].Command != "example" || entry.Command != worker ||
		!slices.Equal(entry.Args, []string{"task-mcp", "--from-env"}) {
		t.Fatalf("unexpected MCP config: %s", data)
	}
}
