package localui

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

func TestAgentRegistrationDistinguishesOmittedAndExplicitEnvironment(t *testing.T) {
	root := t.TempDir()
	cli := filepath.Join(root, "agent")
	for _, tc := range []struct {
		environment *string
		cmd         string
	}{
		{nil, "agent-register"},
		{new(string), "agent-set"},
		{&root, "agent-set"},
	} {
		payload := map[string]string{"provider": "codex", "cli": cli}
		if tc.environment != nil {
			payload["environment"] = *tc.environment
		}
		raw, _ := json.Marshal(payload)
		req, ok := decodeTaskMutation("/api/agent-set", json.NewDecoder(strings.NewReader(string(raw))))
		if !ok || req.Cmd != tc.cmd || req.CLI != cli || (tc.environment != nil && req.Environment != *tc.environment) {
			t.Fatalf("wrong request for %s: %+v", raw, req)
		}
	}
}

func TestAgentSetupReceiptAndRegistration(t *testing.T) {
	root := t.TempDir()
	cli := filepath.Join(root, "a CLI.exe")
	os.WriteFile(cli, []byte("fake"), 0700)
	launched, registered := 0, 0
	old := startTerminalFunc
	startTerminalFunc = func(argv, env []string) error { launched++; return nil }
	t.Cleanup(func() { startTerminalFunc = old })
	call := func(_ context.Context, r control.Request) (control.Response, error) {
		if r.Cmd != "agent-register" || r.CLI != cli || r.Environment != "" {
			t.Fatalf("unexpected registration: %+v", r)
		}
		registered++
		return control.Response{OK: true}, nil
	}
	handler := func() http.Handler {
		return newDesktopHandler(actionHost, "secret", call, func(context.Context) any { return nil }, nil, Desktop{setupRoot: root})
	}
	h := handler()
	begin := func() setupState {
		w := postAction(h, "agent-install", `{"provider":"codex","action":"install"}`)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var st setupState
		json.Unmarshal(w.Body.Bytes(), &st)
		return st
	}
	st := begin()
	if !st.OK || st.State != "unknown" || launched != 1 || registered != 0 {
		t.Fatal(st, launched, registered)
	}
	if second := begin(); second.ID != st.ID || launched != 1 {
		t.Fatal("duplicate launched", second)
	}
	h = handler()
	begin()
	if launched != 1 {
		t.Fatal("window restart repeated installation")
	}
	dir := (&agentSetup{root: root}).dir("codex", "install")
	os.WriteFile(filepath.Join(dir, "result"), []byte("found\n"+cli+"\n"), 0600)
	body, _ := json.Marshal(setupInput{Provider: "codex", Action: "install", ID: st.ID})
	for i := 0; i < 2; i++ {
		w := postAction(h, "agent-setup-finish", string(body))
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		json.Unmarshal(w.Body.Bytes(), &st)
		if !st.OK || st.State != "connected" {
			t.Fatal(st)
		}
	}
	if registered != 1 {
		t.Fatal("registration repeated", registered)
	}
	if fresh := begin(); fresh.ID == st.ID || launched != 2 {
		t.Fatal("explicit new attempt failed", fresh)
	}
	for _, body := range []string{`{"provider":"other","action":"install"}`, `{"provider":"codex","action":"find"}`, `{"provider":"codex","action":"install","url":"https://example.com"}`} {
		if w := postAction(h, "agent-install", body); w.Code == 200 {
			t.Fatal("invalid install accepted", body)
		}
	}
}

func TestAgentSetupUnknownIsNotRetried(t *testing.T) {
	root := t.TempDir()
	cli := filepath.Join(root, "cli.exe")
	os.WriteFile(cli, []byte("fake"), 0700)
	s := &agentSetup{root: root}
	dir := s.dir("claude", "find")
	os.MkdirAll(dir, 0700)
	os.WriteFile(filepath.Join(dir, "id"), []byte("fictional"), 0600)
	os.WriteFile(filepath.Join(dir, "result"), []byte("found\n"+cli+"\n"), 0600)
	calls := 0
	call := func(_ context.Context, r control.Request) (control.Response, error) {
		calls++
		return control.Response{}, errors.New("lost reply")
	}
	for i := 0; i < 2; i++ {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/api/agent-setup-finish", nil)
		s.serve(w, r, json.NewDecoder(strings.NewReader(`{"provider":"claude","action":"find","id":"fictional"}`)), call, true)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
	}
	if calls != 1 || s.status("claude", "find").State != "unconfirmed" {
		t.Fatal("uncertain registration retried", calls)
	}
	os.WriteFile(filepath.Join(dir, "result"), []byte("found\nrelative-path\n"), 0600)
	if s.status("claude", "find").State != "failed" {
		t.Fatal("relative path accepted")
	}
}

func TestSetupFindRecoversMissingInstallReceipt(t *testing.T) {
	for _, uncertain := range []bool{false, true} {
		t.Run(map[bool]string{false: "confirmed", true: "lost-reply"}[uncertain], func(t *testing.T) {
			root := t.TempDir()
			cli := filepath.Join(root, "codex.exe")
			os.WriteFile(cli, []byte("fake; never executed"), 0700)
			s := &agentSetup{root: root}
			installDir := s.dir("codex", "install")
			os.MkdirAll(installDir, 0700)
			os.WriteFile(filepath.Join(installDir, "id"), []byte("old-install"), 0600)
			launched, registered := 0, 0
			old := startTerminalFunc
			startTerminalFunc = func(argv, env []string) error { launched++; return nil }
			t.Cleanup(func() { startTerminalFunc = old })
			call := func(_ context.Context, r control.Request) (control.Response, error) {
				registered++
				if uncertain {
					return control.Response{}, errors.New("lost reply")
				}
				return control.Response{OK: true}, nil
			}
			h := newDesktopHandler(actionHost, "secret", call, func(context.Context) any { return nil }, nil, Desktop{setupRoot: root})
			postAction(h, "agent-install", `{"provider":"codex","action":"install"}`)
			if launched != 0 || s.status("codex", "install").State != "unknown" {
				t.Fatal("missing receipt was retried or called running")
			}
			w := postAction(h, "agent-find", `{"provider":"codex","action":"find"}`)
			var find setupState
			json.Unmarshal(w.Body.Bytes(), &find)
			if launched != 1 || find.ID == "" {
				t.Fatal(w.Body.String())
			}
			os.WriteFile(filepath.Join(s.dir("codex", "find"), "result"), []byte("found\n"+cli+"\n"), 0600)
			body, _ := json.Marshal(setupInput{Provider: "codex", Action: "find", ID: find.ID})
			postAction(h, "agent-setup-finish", string(body))
			want := "recovered"
			if uncertain {
				want = "unknown"
			}
			// A restarted window reads the same result. Recovery never asserts
			// that the original installer finished or retries a lost registration.
			s = &agentSetup{root: root}
			if got := s.status("codex", "install").State; got != want {
				t.Fatalf("install state %s want %s", got, want)
			}
			postAction(h, "agent-setup-finish", string(body))
			if !uncertain {
				// A late installer receipt cannot register again after recovery.
				os.WriteFile(filepath.Join(installDir, "result"), []byte("found\n"+cli+"\n"), 0600)
				postAction(h, "agent-setup-finish", `{"provider":"codex","action":"install","id":"old-install"}`)
				postAction(h, "agent-install", `{"provider":"codex","action":"install"}`)
			}
			if registered != 1 || launched != 1 {
				t.Fatal("repeated setup", registered, launched)
			}
		})
	}
}

func TestSetupClosedTerminalRecordsInterruption(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX terminal hangup")
	}
	dir := t.TempDir()
	home := filepath.Join(dir, "home")
	bin := filepath.Join(dir, "fake-tools")
	os.MkdirAll(bin, 0700)
	// Only this fake child signals its own wrapper. No real terminal or CLI.
	installer := `mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\nexit 0\n' > "$HOME/.local/bin/codex"
chmod +x "$HOME/.local/bin/codex"
kill -HUP "$PPID"
`
	os.WriteFile(filepath.Join(dir, "fake-installer"), []byte(installer), 0600)
	os.WriteFile(filepath.Join(bin, "curl"), []byte("#!/bin/sh\ncp \"$AM_TEST_INSTALLER\" \"$4\"\n"), 0700)
	script, _ := setupScript("darwin", "codex", "install", dir)
	script = strings.ReplaceAll(script, "/opt/homebrew/bin /usr/local/bin", shellLine([]string{filepath.Join(dir, "no-global-tools")}, nil))
	path := filepath.Join(dir, "setup.sh")
	os.WriteFile(path, []byte(script), 0600)
	cmd := exec.Command("/bin/sh", path)
	cmd.Env = append(os.Environ(), "HOME="+home, "PATH="+bin+":/usr/bin:/bin", "AM_TEST_INSTALLER="+filepath.Join(dir, "fake-installer"))
	if out, err := cmd.CombinedOutput(); err == nil {
		t.Fatal("hangup returned success", string(out))
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "result"))
	if string(raw) != "interrupted\n\n" {
		t.Fatalf("hangup receipt %q", raw)
	}
	s := &agentSetup{root: t.TempDir()}
	receiptDir := s.dir("codex", "install")
	if err := os.MkdirAll(receiptDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(receiptDir, "id"), []byte("interrupted-install"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(receiptDir, "result"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	if got := s.status("codex", "install").State; got != "interrupted" {
		t.Fatalf("interrupted receipt reported %s", got)
	}
	script, _ = setupScript("darwin", "codex", "find", dir)
	os.WriteFile(path, []byte(script), 0600)
	cmd = exec.Command("/bin/sh", path)
	cmd.Env = append(os.Environ(), "HOME="+home, "PATH=/usr/bin:/bin")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	}
	raw, _ = os.ReadFile(filepath.Join(dir, "result"))
	if string(raw) != "found\n"+filepath.Join(home, ".local", "bin", "codex")+"\n" {
		t.Fatalf("recovery receipt %q", raw)
	}
}

func TestSetupScriptsWithFakeInstaller(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX script; Windows search is tested separately")
	}
	for _, provider := range []string{"claude", "codex", "cursor", "antigravity"} {
		for _, fail := range []bool{false, true} {
			t.Run(provider+map[bool]string{false: "-success", true: "-failure"}[fail], func(t *testing.T) {
				dir := t.TempDir()
				home := filepath.Join(dir, "home with ' quote")
				bin := filepath.Join(home, ".local", "bin")
				os.MkdirAll(bin, 0700)
				name := provider
				if name == "cursor" {
					name = "cursor-agent"
				} else if name == "antigravity" {
					name = "agy"
				}
				fake := filepath.Join(dir, "fake-tools")
				os.Mkdir(fake, 0700)
				installer := `#!/bin/sh
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\nexit 0\n' > "$HOME/.local/bin/` + name + `"
chmod +x "$HOME/.local/bin/` + name + `"
`
				if fail {
					installer += "exit 7\n"
				}
				fixture := filepath.Join(dir, "fake-installer")
				os.WriteFile(fixture, []byte(installer), 0700)
				url := map[string]string{"claude": "https://claude.ai/install.sh", "codex": "https://chatgpt.com/codex/install.sh", "cursor": "https://cursor.com/install", "antigravity": "https://antigravity.google/cli/install.sh"}[provider]
				os.WriteFile(filepath.Join(fake, "curl"), []byte("#!/bin/sh\n[ \"$2\" = \"$AM_TEST_INSTALLER_URL\" ] || exit 1\ncp \"$AM_TEST_INSTALLER\" \"$4\"\n"), 0700)
				script, _ := setupScript(runtime.GOOS, provider, "install", dir)
				script = strings.ReplaceAll(script, "/opt/homebrew/bin /usr/local/bin", shellLine([]string{filepath.Join(dir, "no-global-tools")}, nil))
				path := filepath.Join(dir, "setup.sh")
				os.WriteFile(path, []byte(script), 0700)
				cmd := exec.Command("/bin/sh", path)
				cmd.Env = append(os.Environ(), "HOME="+home, "PATH="+fake+":/usr/bin:/bin", "AM_TEST_INSTALLER="+fixture, "AM_TEST_INSTALLER_URL="+url)
				out, err := cmd.CombinedOutput()
				if !fail && err != nil {
					t.Fatalf("%v %s", err, out)
				}
				raw, _ := os.ReadFile(filepath.Join(dir, "result"))
				want := "found\n" + filepath.Join(bin, name) + "\n"
				if fail {
					want = "failed\n\n"
				}
				if string(raw) != want {
					t.Fatalf("%q want %q (%s)", raw, want, out)
				}
				// Find uses the same terminal PATH but never downloads or runs an installer.
				script, _ = setupScript(runtime.GOOS, provider, "find", dir)
				if strings.Contains(script, "curl") {
					t.Fatal("find installs")
				}
				os.WriteFile(path, []byte(script), 0700)
				cmd = exec.Command("/bin/sh", path)
				cmd.Env = append(os.Environ(), "HOME="+home, "PATH="+bin+":/usr/bin:/bin")
				if out, err = cmd.CombinedOutput(); err != nil {
					t.Fatal(err, string(out))
				}
				raw, _ = os.ReadFile(filepath.Join(dir, "result"))
				if string(raw) != "found\n"+filepath.Join(bin, name)+"\n" {
					t.Fatal(string(raw))
				}
			})
		}
	}
}

func TestWindowsSetupFind(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("PowerShell execution requires Windows")
	}
	dir := filepath.Join(t.TempDir(), "тест ' path")
	os.Mkdir(dir, 0700)
	cli := filepath.Join(dir, "codex.exe")
	os.WriteFile(cli, []byte("fake; never executed"), 0700)
	script, argv := setupScript("windows", "codex", "find", dir)
	os.WriteFile(filepath.Join(dir, "setup.ps1"), []byte("\ufeff"+script), 0600)
	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Env = append(os.Environ(), "PATH="+dir)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "result"))
	if string(raw) != "found\n"+cli+"\n" {
		t.Fatalf("receipt %q", raw)
	}
}

func TestWindowsSetupInstall(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("requires Windows PowerShell")
	}
	for _, fixture := range []struct{ provider, executable, installDir, url string }{
		{"claude", "claude.exe", `profile\.local\bin`, "https://claude.ai/install.ps1"},
		{"codex", "codex.exe", `local\Programs\OpenAI\Codex\bin`, "https://chatgpt.com/codex/install.ps1"},
		{"cursor", "cursor-agent.exe", `local\cursor-agent`, "https://cursor.com/install?win32=true"},
	} {
		t.Run(fixture.provider, func(t *testing.T) {
			dir := t.TempDir()
			profile := filepath.Join(dir, "profile")
			local := filepath.Join(dir, "local")
			cli := filepath.Join(dir, fixture.installDir, fixture.executable)
			t.Setenv("USERPROFILE", profile)
			t.Setenv("LOCALAPPDATA", local)
			t.Setenv("CODEX_INSTALL_DIR", "")
			t.Setenv("KOTEL_TEST_INSTALLER_URL", fixture.url)
			t.Setenv("KOTEL_TEST_INSTALLED_CLI", cli)
			t.Setenv("PATH", filepath.Join(dir, "empty-path"))
			script, argv := setupScript(runtime.GOOS, fixture.provider, "install", dir)
			// Ignore the host's PATH and replace the network response with a
			// script that still has to run to create the expected launcher.
			script = windowsFixturePATH(script)
			script = `function Invoke-WebRequest([switch]$UseBasicParsing, [string]$Uri, [string]$OutFile) {
 if ($Uri -cne $env:KOTEL_TEST_INSTALLER_URL) {throw 'Unexpected installer URL'}
 @'
$ErrorActionPreference='Stop'
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $env:KOTEL_TEST_INSTALLED_CLI) | Out-Null
Set-Content -LiteralPath $env:KOTEL_TEST_INSTALLED_CLI -Value 'fixture'
'@ | Set-Content -LiteralPath $OutFile
}
` + script
			if err := os.WriteFile(filepath.Join(dir, "setup.ps1"), []byte("\ufeff"+script), 0o600); err != nil {
				t.Fatal(err)
			}
			cmd := exec.Command(argv[0], append([]string{"-NoProfile"}, argv[1:]...)...)
			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("%v: %s", err, out)
			}
			raw, err := os.ReadFile(filepath.Join(dir, "result"))
			if err != nil || string(raw) != "found\n"+cli+"\n" {
				t.Fatalf("receipt %q: %v (%s)", raw, err, out)
			}
		})
	}
}

func windowsFixturePATH(script string) string {
	lines := strings.Split(script, "\n")
	for i, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), "$env:PATH=") {
			lines[i] = ""
		}
	}
	return strings.Join(lines, "\n")
}

func TestTrustUsesRegisteredCLIAndExactFolder(t *testing.T) {
	dir := t.TempDir()
	cli := filepath.Join(dir, "fake CLI.exe")
	os.WriteFile(cli, []byte("fake"), 0700)
	launched := 0
	old := startTerminalFunc
	startTerminalFunc = func(argv, env []string) error {
		launched++
		line := strings.Join(argv, " ") + strings.Join(env, " ")
		hasCLI := strings.Contains(line, cli)
		for _, v := range env {
			if strings.HasPrefix(v, "AM_TRUST_ARGS=") {
				var args []string
				json.Unmarshal([]byte(strings.TrimPrefix(v, "AM_TRUST_ARGS=")), &args)
				hasCLI = len(args) > 0 && args[0] == cli
			}
		}
		if !hasCLI || !strings.Contains(line, dir) {
			t.Fatalf("wrong CLI/folder: %q", line)
		}
		return nil
	}
	t.Cleanup(func() { startTerminalFunc = old })
	b, _ := json.Marshal(core.WindowView{Project: "fixture", Folder: dir, Agents: []core.WindowAgent{{Agent: "codex", CLI: cli}}})
	h := newHandler(actionHost, "secret", func(context.Context, control.Request) (control.Response, error) {
		return control.Response{OK: true, Overview: b}, nil
	}, func(context.Context) any { return nil })
	body, _ := json.Marshal(map[string]string{"provider": "codex", "project": "fixture", "folder": dir})
	if w := postAction(h, "agent-trust", string(body)); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, changes := range []map[string]string{{"provider": "claude", "project": "fixture", "folder": dir}, {"provider": "codex", "project": "fixture", "folder": filepath.Dir(dir)}} {
		body, _ = json.Marshal(changes)
		if w := postAction(h, "agent-trust", string(body)); w.Code == 200 {
			t.Fatal("wrong folder/provider accepted")
		}
	}
	if launched != 1 {
		t.Fatal(launched)
	}
}
