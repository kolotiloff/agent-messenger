package adapters

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestAntigravityPreservesExistingCoordinatorNames(t *testing.T) {
	for _, name := range []string{"kotel", "messenger", "kotel-game"} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			path := filepath.Join(root, "mcp_config.json")
			program := filepath.Join(root, "kotel")
			servers := map[string]any{
				name:    map[string]any{"command": program, "args": CoordinatorArgs(root, "Game")},
				"other": map[string]string{"command": "custom"},
			}
			raw, err := json.Marshal(map[string]any{"mcpServers": servers})
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, raw, 0o600); err != nil {
				t.Fatal(err)
			}
			state, registered, err := AntigravityCoordinatorLink(path, program, root, "Game")
			if err != nil || state != LinkConnected || registered != name {
				t.Fatalf("existing coordinator: %s, %q, %v", state, registered, err)
			}
			if err := EnsureAntigravityCoordinator(path, program, root, "Game"); err != nil {
				t.Fatal(err)
			}
			if got, err := os.ReadFile(path); err != nil || string(got) != string(raw) {
				t.Fatalf("existing coordinator changed: %q, %v", got, err)
			}
			if err := RemoveAntigravityCoordinator(path, program, root, "Game"); err != nil {
				t.Fatal(err)
			}
			got, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			var saved struct {
				Servers map[string]map[string]string `json:"mcpServers"`
			}
			if err := json.Unmarshal(got, &saved); err != nil {
				t.Fatal(err)
			}
			if len(saved.Servers) != 1 || saved.Servers["other"]["command"] != "custom" {
				t.Fatalf("removal changed other MCP entries: %s", got)
			}
		})
	}
}
