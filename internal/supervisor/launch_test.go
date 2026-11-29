package supervisor

import (
	"os"
	"path/filepath"
	"testing"
)

func TestManagedAgentProfileSelectsSeparateHistory(t *testing.T) {
	root := t.TempDir()
	for provider, key := range map[string]string{"claude": "CLAUDE_CONFIG_DIR", "codex": "CODEX_HOME", "cursor": "CURSOR_CONFIG_DIR"} {
		t.Run(provider, func(t *testing.T) {
			dir, err := PrepareAgentProfile(root, provider)
			if err != nil {
				t.Fatal(err)
			}
			if again, err := PrepareAgentProfile(root, provider); err != nil || again != dir {
				t.Fatalf("profile changed on reopen: %q %v", again, err)
			}
			parent := []string{key + "=shared-config", "CURSOR_DATA_DIR=shared-data"}
			env := ProfileEnvironment(parent, provider, dir)
			if got := envValue(env, key); got != dir {
				t.Fatalf("profile override = %q", got)
			}
			if provider == "cursor" {
				if got := envValue(env, "CURSOR_DATA_DIR"); got != dir {
					t.Fatalf("new history directory = %q", got)
				}
				legacy := ProfileEnvironment(parent, provider, t.TempDir())
				if got := envValue(legacy, "CURSOR_DATA_DIR"); got != "shared-data" {
					t.Fatalf("previous history directory = %q", got)
				}
			}
		})
	}
}

func TestProfileEnvReplacesInheritedProfile(t *testing.T) {
	parent := []string{"HOME=/users/me", "CODEX_HOME=/wrong", "CLAUDE_CONFIG_DIR=/also-wrong", "PATH=/bin"}
	env := profileEnv(parent, "codex", "/profiles/codex-a")
	if got := envValue(env, "CODEX_HOME"); got != "/profiles/codex-a" {
		t.Fatalf("CODEX_HOME = %s", got)
	}
	if got := envValue(env, "CLAUDE_CONFIG_DIR"); got != "/also-wrong" {
		t.Fatalf("unrelated profile changed: %s", got)
	}
	claude := profileEnv(parent, "claude", "/profiles/claude-a")
	if got := envValue(claude, "CLAUDE_CONFIG_DIR"); got != "/profiles/claude-a" {
		t.Fatalf("CLAUDE_CONFIG_DIR = %s", got)
	}
	cursor := profileEnv(parent, "cursor", "/profiles/cursor-a")
	if got := envValue(cursor, "CURSOR_CONFIG_DIR"); got != "/profiles/cursor-a" {
		t.Fatalf("CURSOR_CONFIG_DIR = %s", got)
	}
}

func TestStandardProfileDoesNotOverrideLogin(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	claudeDir := filepath.Join(home, ".claude")
	if err := os.Mkdir(claudeDir, 0o700); err != nil {
		t.Fatal(err)
	}
	resolved, err := filepath.EvalSymlinks(claudeDir)
	if err != nil {
		t.Fatal(err)
	}
	parent := []string{"HOME=" + home, "CLAUDE_CONFIG_DIR=/other-profile", "PATH=/bin"}
	env := profileEnv(parent, "claude", resolved)
	if got := envValue(env, "CLAUDE_CONFIG_DIR"); got != "" {
		t.Fatalf("standard Claude profile set CLAUDE_CONFIG_DIR=%s", got)
	}
	custom := filepath.Join(home, "claude-alt")
	if err := os.Mkdir(custom, 0o700); err != nil {
		t.Fatal(err)
	}
	customResolved, err := filepath.EvalSymlinks(custom)
	if err != nil {
		t.Fatal(err)
	}
	alt := profileEnv(parent, "claude", customResolved)
	if got := envValue(alt, "CLAUDE_CONFIG_DIR"); got != customResolved {
		t.Fatalf("custom profile = %s", got)
	}
}

func envValue(env []string, key string) string {
	prefix := key + "="
	var found string
	for _, item := range env {
		if len(item) >= len(prefix) && item[:len(prefix)] == prefix {
			found = item[len(prefix):]
		}
	}
	return found
}
