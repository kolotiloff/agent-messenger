package localui

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// The removal script asks first, removes the native install's launcher and
// versions folder, and leaves the sign-in folder alone.
func TestUninstallScriptRemovesOnlyTheProgram(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the PowerShell variant is not run here")
	}
	for _, fixture := range []struct {
		provider, command, folder, link, extra string
	}{
		{"claude", "claude", ".local/share/claude", "versions/1.0/claude", ""},
		{"codex", "codex", ".codex/packages/standalone", "current/bin/codex", "codex-code-mode-host"},
		{"cursor", "cursor-agent", ".local/share/cursor-agent", "versions/1.0/cursor-agent", "agent"},
	} {
		t.Run(fixture.provider, func(t *testing.T) {
			home := t.TempDir()
			folder := filepath.Join(home, fixture.folder)
			target := filepath.Join(folder, fixture.link)
			versions := filepath.Dir(target)
			bin := filepath.Join(home, ".local", "bin")
			profile := filepath.Join(home, "."+fixture.provider)
			for _, d := range []string{versions, bin, profile} {
				if err := os.MkdirAll(d, 0o700); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(target, []byte("#!/bin/sh\n"), 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(target, filepath.Join(bin, fixture.command)); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(profile, "settings.json"), []byte("{}"), 0o600); err != nil {
				t.Fatal(err)
			}
			dir := t.TempDir()
			if fixture.extra != "" {
				extraTarget := target
				if fixture.provider == "codex" {
					extraTarget = filepath.Join(versions, fixture.extra)
					if err := os.WriteFile(extraTarget, []byte("#!/bin/sh\n"), 0o700); err != nil {
						t.Fatal(err)
					}
				}
				if err := os.Symlink(extraTarget, filepath.Join(bin, fixture.extra)); err != nil {
					t.Fatal(err)
				}
			}
			script, argv := uninstallScript(runtime.GOOS, fixture.provider, dir)
			script = strings.ReplaceAll(script, "/opt/homebrew/bin /usr/local/bin", shellLine([]string{filepath.Join(dir, "no-global-tools")}, nil))
			if err := os.WriteFile(filepath.Join(dir, "uninstall.sh"), []byte(script), 0o600); err != nil {
				t.Fatal(err)
			}
			run := func(answer string) string {
				cmd := exec.Command(argv[0], argv[1:]...)
				cmd.Env = []string{"HOME=" + home, "PATH=/usr/bin:/bin"}
				cmd.Stdin = strings.NewReader(answer + "\n")
				out, err := cmd.CombinedOutput()
				if err != nil {
					t.Fatalf("%v: %s", err, out)
				}
				return string(out)
			}
			if out := run("n"); !strings.Contains(out, "ничего не удалено") {
				t.Fatalf("refusal: %s", out)
			}
			if _, err := os.Lstat(filepath.Join(bin, fixture.command)); err != nil {
				t.Fatal("removed after a refusal")
			}
			if out := run("y"); !strings.Contains(out, "CLI удалён") {
				t.Fatalf("removal: %s", out)
			}
			if _, err := os.Lstat(filepath.Join(bin, fixture.command)); !os.IsNotExist(err) {
				t.Fatal("launcher kept")
			}
			if fixture.extra != "" {
				if _, err := os.Lstat(filepath.Join(bin, fixture.extra)); !os.IsNotExist(err) {
					t.Fatal("companion launcher kept")
				}
			}
			if _, err := os.Stat(folder); !os.IsNotExist(err) {
				t.Fatal("versions folder kept")
			}
			if _, err := os.Stat(filepath.Join(profile, "settings.json")); err != nil {
				t.Fatal("sign-in folder touched")
			}
			if out := run("y"); !strings.Contains(out, "удалять нечего") {
				t.Fatalf("second run: %s", out)
			}
		})
	}
}

// The Windows script never opens a web page and asks before removing.
func TestUninstallScriptWindowsAsks(t *testing.T) {
	for _, p := range []string{"claude", "codex", "cursor"} {
		script, _ := uninstallScript("windows", p, `C:\x`)
		if !strings.Contains(script, "Read-Host") || strings.Contains(script, "Start-Process") || strings.Contains(script, "http") {
			t.Fatalf("%s: %s", p, script)
		}
	}
}

// A Windows fixture uses the same file layout as the standalone installers,
// without touching the runner's user profile or using a package manager.
func TestWindowsUninstallNative(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("requires Windows PowerShell and directory junctions")
	}
	for _, fixture := range []struct{ label, provider string }{
		{"claude", "claude"}, {"codex", "codex"}, {"cursor", "cursor"}, {"legacy-cursor", "cursor"},
	} {
		t.Run(fixture.label, func(t *testing.T) {
			provider := fixture.provider
			home := t.TempDir()
			local := filepath.Join(home, "AppData", "Local")
			t.Setenv("USERPROFILE", home)
			t.Setenv("LOCALAPPDATA", local)
			t.Setenv("CODEX_HOME", "")
			t.Setenv("CODEX_INSTALL_DIR", "")
			bin := filepath.Join(home, ".local", "bin")
			folder := filepath.Join(home, ".local", "share", "claude")
			name := provider
			switch provider {
			case "codex":
				folder = filepath.Join(home, ".codex", "packages", "standalone")
				bin = filepath.Join(local, "Programs", "OpenAI", "Codex", "bin")
			case "cursor":
				bin = filepath.Join(local, "cursor-agent")
				folder = bin
				name = "cursor-agent"
			}
			fileDir := bin
			extension := ".exe"
			names := append([]string{name}, map[string][]string{"codex": {"codex-code-mode-host"}, "cursor": {"agent"}}[provider]...)
			if fixture.label == "legacy-cursor" {
				name, extension = "agent", ".cmd"
				names = []string{name}
			}
			if provider == "codex" {
				fileDir = filepath.Join(folder, "current", "bin")
				if err := os.MkdirAll(filepath.Dir(bin), 0o700); err != nil {
					t.Fatal(err)
				}
			}
			for _, path := range []string{fileDir, folder} {
				if err := os.MkdirAll(path, 0o700); err != nil {
					t.Fatal(err)
				}
			}
			for _, cli := range names {
				if err := os.WriteFile(filepath.Join(fileDir, cli+extension), []byte("fixture"), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			settings := filepath.Join(home, "."+provider+"-settings.json")
			if err := os.WriteFile(settings, []byte("{}"), 0o600); err != nil {
				t.Fatal(err)
			}
			script, argv := uninstallScript(runtime.GOOS, provider, home)
			if provider == "codex" {
				cmd := exec.Command(argv[0], "-NoProfile", "-Command", "New-Item -ItemType Junction -Path $env:KOTEL_TEST_JUNCTION -Target $env:KOTEL_TEST_TARGET | Out-Null")
				cmd.Env = append(os.Environ(), "KOTEL_TEST_JUNCTION="+bin, "KOTEL_TEST_TARGET="+fileDir)
				if out, err := cmd.CombinedOutput(); err != nil {
					t.Fatalf("junction: %v: %s", err, out)
				}
			}
			// Make the test use the installer locations even when the host
			// also has an agent on its actual user or machine PATH.
			script = windowsFixturePATH(script)
			path := filepath.Join(home, "uninstall.ps1")
			if err := os.WriteFile(path, []byte("\ufeff"+script), 0o600); err != nil {
				t.Fatal(err)
			}
			for _, answer := range []string{"n", "y"} {
				cmd := exec.Command(argv[0], append([]string{"-NoProfile"}, argv[1:]...)...)
				cmd.Env = append(os.Environ(), "PATH="+filepath.Join(home, "empty-path"))
				cmd.Stdin = strings.NewReader(answer + "\r\n")
				out, err := cmd.CombinedOutput()
				if err != nil {
					t.Fatalf("%v: %s", err, out)
				}
				t.Logf("answer %s: %s", answer, out)
				_, err = os.Lstat(filepath.Join(bin, name+extension))
				if answer == "n" && err != nil || answer == "y" && !os.IsNotExist(err) {
					t.Fatalf("after %s: %v", answer, err)
				}
			}
			if _, err := os.Lstat(folder); !os.IsNotExist(err) {
				t.Fatal("installation folder kept")
			}
			if provider == "codex" {
				if _, err := os.Lstat(bin); !os.IsNotExist(err) {
					t.Fatal("junction kept")
				}
			}
			if _, err := os.Stat(settings); err != nil {
				t.Fatal("settings touched", err)
			}
		})
	}
}
