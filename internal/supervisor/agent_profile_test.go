package supervisor

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

func TestFirstInstallAgentProfiles(t *testing.T) {
	for _, fresh := range []bool{true, false} {
		label := "upgrade"
		if fresh {
			label = "first install"
		}
		t.Run(label, func(t *testing.T) {
			root, err := core.CanonicalEnvironment(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			queue := filepath.Join(root, dbName)
			open := func() *core.Store {
				store, err := core.Open(queue)
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { store.Close() })
				return store
			}
			cli, err := os.Executable()
			if err != nil {
				t.Fatal(err)
			}
			expected := map[string]string{"claude": "", "codex": "", "cursor": ""}
			if !fresh {
				legacy := open()
				expected["codex"] = root
				for _, provider := range []string{"claude", "codex"} {
					if err := legacy.SetComputerAgent(provider, cli, expected[provider], "messenger-only"); err != nil {
						t.Fatal(err)
					}
				}
				if err := legacy.Close(); err != nil {
					t.Fatal(err)
				}
			}
			if err := initializeAgentProfiles(root, queue); err != nil {
				t.Fatal(err)
			}
			store := open()
			if err := platform.DismissWindowSetup(root); err != nil {
				t.Fatal(err)
			}
			// The installation default survives a restart and wizard dismissal.
			if err := initializeAgentProfiles(root, queue); err != nil {
				t.Fatal(err)
			}
			s := &Supervisor{root: root, store: store}
			for _, provider := range []string{"claude", "codex", "cursor"} {
				if fresh {
					expected[provider] = filepath.Join(root, "agent-profiles", provider)
				}
				if err := s.RegisterAgent(provider, cli); err != nil {
					t.Fatal(err)
				}
			}
			check := func() {
				t.Helper()
				agents, err := store.ComputerAgents()
				if err != nil || len(agents) != len(expected) {
					t.Fatalf("registrations: %v, %v", agents, err)
				}
				for _, agent := range agents {
					if agent.Environment != expected[agent.Provider] {
						t.Errorf("%s: got profile %q, want %q", agent.Provider, agent.Environment, expected[agent.Provider])
					}
				}
			}
			check()
			if hasSeparateCursorHistory(expected["cursor"]) != fresh {
				t.Fatal("unexpected Cursor history override")
			}
			if !fresh {
				if _, err := os.Stat(filepath.Join(root, "agent-profiles")); !os.IsNotExist(err) {
					t.Fatalf("upgrade created agent profiles: %v", err)
				}
			}
			expected["claude"] = ""
			expected["codex"] = root
			for _, provider := range []string{"claude", "codex"} {
				if err := store.SetComputerAgent(provider, cli, expected[provider], "messenger-only"); err != nil {
					t.Fatal(err)
				}
			}
			for _, provider := range []string{"claude", "codex", "cursor"} {
				if err := s.RegisterAgent(provider, cli); err != nil {
					t.Fatal(err)
				}
			}
			check()
			agents, err := store.ComputerAgents()
			if err != nil {
				t.Fatal(err)
			}
			for _, agent := range agents {
				if agent.Provider != "cursor" && agent.Profile != "messenger-only" {
					t.Errorf("%s: registration replaced worker settings", agent.Provider)
				}
			}
		})
	}
}
