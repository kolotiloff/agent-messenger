package supervisor

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/core"
)

func TestCodexComposerCommandsUsesTheLocalLaunchRoute(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("fixture uses a POSIX shell")
	}
	previous := core.TemporaryFolder
	core.TemporaryFolder = func(string) bool { return false }
	t.Cleanup(func() { core.TemporaryFolder = previous })
	root, project := t.TempDir(), t.TempDir()
	store := mustStore(t, root)
	defer store.Close()
	if err := store.CreateProject("Game", project); err != nil {
		t.Fatal(err)
	}
	cli := filepath.Join(root, "fake-codex")
	const script = `#!/bin/sh
[ "$1 $2 $3" = "app-server --listen stdio://" ] || exit 1
while IFS= read -r line; do
  case "$line" in
    *'"method":"initialize"'*) printf '%s\n' '{"id":1,"result":{"userAgent":"fixture"}}' ;;
    *'"method":"initialized"'*) ;;
    *'"method":"model/list"'*) printf '%s\n' '{"id":2,"result":{"data":[{"model":"fixture","supportedReasoningEfforts":[{"reasoningEffort":"medium"}]}]}}' ;;
    *'"id":3,"method":"account/rateLimits/read"'*) printf '%s\n' '{"id":3,"result":{"rateLimits":{"primary":{"usedPercent":12}}}}' ;;
    *'"id":2,"method":"account/rateLimits/read"'*) printf '%s\n' '{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":12}}}}' ;;
    *) exit 1 ;;
  esac
done
`
	if err := os.WriteFile(cli, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	s := &Supervisor{store: store, root: root}
	for _, tt := range []struct {
		profile, project         string
		paused, reasoning, usage bool
	}{
		{"worker", "Game", false, true, true},
		{"worker", "missing", false, false, true},
		{"messenger-only", "Game", false, false, true},
		{"worker", "Game", true, false, false},
	} {
		if err := store.SetComputerAgent("codex", cli, "", tt.profile); err != nil {
			t.Fatal(err)
		}
		if err := store.SetAgentPaused("codex", tt.paused); err != nil {
			t.Fatal(err)
		}
		got, err := s.CodexComposerCommands(context.Background(), tt.project, "fixture")
		if err != nil || got.Usage != tt.usage || (len(got.Reasoning) > 0) != tt.reasoning {
			t.Fatalf("%+v: capabilities %+v, error %v", tt, got, err)
		}
	}
}
