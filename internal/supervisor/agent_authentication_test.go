package supervisor

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/core"
)

func TestRegisteredAuthenticationUsesWorkerProfile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell launcher fixture")
	}
	profile := t.TempDir()
	t.Setenv("TEST_KOTEL_PROFILE", profile)
	cli := filepath.Join(t.TempDir(), "codex")
	const script = `#!/bin/sh
case "$*" in
  --version) printf 'codex-cli 1.2.3\n' ;;
  'login status')
    if [ "$CODEX_HOME" = "$TEST_KOTEL_PROFILE" ]; then
      printf 'Logged in using ChatGPT\n' >&2
    else
      printf 'Not logged in\n' >&2
      exit 1
    fi ;;
  *) exit 2 ;;
esac
`
	if err := os.WriteFile(cli, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	agent := core.ComputerAgent{Provider: "codex", CLI: cli, Environment: profile}
	if !probeRegisteredAuthentication(context.Background(), agent) {
		t.Fatal("the registered profile should be authenticated")
	}

	now := time.Now()
	cache := agentAuthenticationCache{agents: map[string]agentAuthentication{
		agent.Provider: {cli: cli, environment: profile, expires: now.Add(agentAuthInterval)},
	}}
	presence := core.AgentPresence{Agent: agent.Provider, CLI: cli, Environment: profile}
	if !cache.confirmed(presence, now) || cache.confirmed(presence, now.Add(agentAuthInterval)) {
		t.Fatal("only the current check should be accepted")
	}
	presence.Environment = t.TempDir()
	agent.Environment = presence.Environment
	if cache.confirmed(presence, now) || probeRegisteredAuthentication(context.Background(), agent) {
		t.Fatal("a different profile should have its own confirmation")
	}
}
