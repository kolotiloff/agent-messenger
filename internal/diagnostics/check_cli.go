package diagnostics

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	"github.com/kolotiloff/agent-messenger/internal/cliprobe"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/supervisor"
)

type CheckState = cliprobe.CheckState

type CLICheck struct {
	SchemaVersion  int        `json:"schema_version"`
	CheckedAt      string     `json:"checked_at"`
	Provider       string     `json:"provider"`
	CLI            string     `json:"cli"`
	Environment    string     `json:"environment"`
	OS             string     `json:"os"`
	Version        CheckState `json:"version"`
	Authentication CheckState `json:"authentication"`
	Session        string     `json:"session"`
	Compatibility  string     `json:"messenger_compatibility"`
	AuthScope      string     `json:"auth_scope"`
	ProbeAttempts  int        `json:"probe_command_attempts"`
	// T-139: the version this release was checked against and how the
	// installed one compares ("tested", "newer", "older"; empty: unknown).
	TestedVersion string `json:"tested_version,omitempty"`
	Tested        string `json:"tested,omitempty"`
}

type probeRunner func(context.Context, string, string, []string, []string) cliprobe.Output

func CheckCLI(ctx context.Context, provider, cli, environment string) (CLICheck, error) {
	return checkCLI(ctx, provider, cli, environment, runtime.GOOS, cliprobe.Run)
}

func checkCLI(ctx context.Context, provider, cli, environment, goos string, runner probeRunner) (CLICheck, error) {
	r := CLICheck{SchemaVersion: 1, CheckedAt: time.Now().UTC().Format(time.RFC3339Nano), Provider: provider, OS: goos,
		Version: CheckState{State: "unknown"}, Authentication: CheckState{State: "not_checked"},
		Session: "not_checked", Compatibility: "not_checked", AuthScope: "selected_profile_and_inherited_environment"}
	if !core.TaskProviders[provider] || !filepath.IsAbs(cli) || !filepath.IsAbs(environment) {
		return r, fmt.Errorf("нужны provider claude|codex|grok-build|antigravity и явные абсолютные пути --cli и --environment")
	}
	canonical, err := core.CanonicalEnvironment(environment)
	if provider == "antigravity" {
		standard, profileErr := DefaultProfile(provider)
		if profileErr != nil || (filepath.Clean(environment) != standard && canonical != standard) {
			return r, fmt.Errorf("Antigravity использует стандартный профиль CLI")
		}
		canonical = standard
	} else if err != nil {
		return r, fmt.Errorf("каталог профиля должен существовать")
	}
	resolved, err := filepath.EvalSymlinks(cli)
	if err != nil {
		return r, fmt.Errorf("выбранный CLI недоступен")
	}
	info, err := os.Stat(resolved)
	if err != nil || !info.Mode().IsRegular() {
		return r, fmt.Errorf("выбранный CLI должен быть обычным файлом")
	}
	r.CLI, r.Environment = resolved, canonical
	// The neutral temporary cwd avoids loading instructions from the caller's
	// project. Credentials remain in the explicitly selected CLI environment.
	dir, err := os.MkdirTemp("", "messenger-check-")
	if err != nil {
		return r, fmt.Errorf("не удалось создать временный каталог проверки")
	}
	defer os.RemoveAll(dir)
	env := supervisor.ProfileEnvironment(os.Environ(), provider, canonical)
	program := []string{resolved}
	if provider == "cursor" {
		program = adapters.CursorProgram(resolved) // node.exe and index.js on Windows (D-052)
	}
	probe := func(args ...string) cliprobe.Output {
		return runner(ctx, program[0], dir, env, append(append([]string(nil), program[1:]...), args...))
	}
	r.ProbeAttempts++
	version, reason := cliprobe.Version(provider, probe("--version"))
	if reason != "" {
		r.Version.Reason = reason
		return r, nil
	}
	r.Version = CheckState{State: "reported", Value: version}
	if r.Tested = Tested(provider, version); r.Tested != "" {
		r.TestedVersion = TestedCLI[provider]
	}
	// The login request runs for any recognized version (D-051): it only
	// reads the CLI's own status, and anything but the exact known answer is
	// reported as unknown.
	current, err := os.Stat(resolved)
	if err != nil || !os.SameFile(info, current) || info.Size() != current.Size() || !info.ModTime().Equal(current.ModTime()) {
		r.Authentication.Reason = "executable_changed"
		return r, nil
	}
	if ctx.Err() != nil {
		r.Authentication.Reason = "timeout_or_cancelled"
		return r, nil
	}
	r.ProbeAttempts++
	r.Authentication = cliprobe.ParseAuthentication(provider, probe(cliprobe.AuthenticationArgs(provider)...))
	return r, nil
}
