package core

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// T-207: `codex update` moves the command link to a new release; the next
// task must run the new release, not the file the link pointed at when the
// agent was connected.
func TestAgentFollowsItsCommandLink(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("command links are a macOS and Linux install")
	}
	f := newTaskFixture(t)
	// macOS keeps temporary folders behind /var -> /private/var.
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	release := func(version string) string {
		p := filepath.Join(dir, "releases", version, "codex")
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}
		return p
	}
	old, next := release("0.155.1"), release("0.170.0")
	bin := filepath.Join(dir, "bin")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(bin, "codex")
	if err := os.Symlink(old, link); err != nil {
		t.Fatal(err)
	}
	saved := agentLinkDirs
	agentLinkDirs = func() []string { return []string{bin} }
	defer func() { agentLinkDirs = saved }()
	agentCLI := func() string {
		agents, _ := f.st.ComputerAgents()
		for _, a := range agents {
			if a.Provider == "codex" {
				return a.CLI
			}
		}
		return ""
	}
	// Connected through its link: the link is kept.
	if err := f.st.SetComputerAgent("codex", link, "", "messenger-only"); err != nil {
		t.Fatal(err)
	}
	if got := agentCLI(); got != link {
		t.Fatalf("stored %q, want the link", got)
	}
	// An agent stored before the fix kept the resolved file; the next task
	// takes the link that still points there.
	if _, err := f.st.db.Exec(`UPDATE computer_agents SET cli_path=? WHERE provider='codex'`, old); err != nil {
		t.Fatal(err)
	}
	task, _, err := f.st.StartTask(StartTaskRequest{Project: "Game", OpID: "op-link", Provider: "codex", Text: "x"})
	if err != nil {
		t.Fatal(err)
	}
	if got, _ := f.st.TaskByID(task); got.CLI != link || agentCLI() != link {
		t.Fatalf("task CLI %q, agent %q", got.CLI, agentCLI())
	}
	// After the update the link points at the new release; it runs that.
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(next, link); err != nil {
		t.Fatal(err)
	}
	if resolved, _ := filepath.EvalSymlinks(agentCLI()); resolved != next {
		t.Fatalf("link resolves to %q", resolved)
	}
	// A file no link points at stays as it is.
	if got := agentLinkFor("codex", old); got != "" {
		t.Fatalf("unlinked file replaced by %q", got)
	}
}

func TestGrokBuildInstallerUpdate(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Unix installer layout")
	}
	f := newTaskFixture(t)
	home := realDir(t, t.TempDir())
	t.Setenv("HOME", home)
	versions := filepath.Join(home, ".local", "share", "cursor-agent", "versions")
	writeCLI := func(dir string) string {
		t.Helper()
		p := filepath.Join(mkdir(t, dir), "cursor-agent")
		if err := os.WriteFile(p, []byte("#!/bin/sh\n[ \"$1\" = --version ] || exit 2\necho "+filepath.Base(dir)+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
		return p
	}
	old := writeCLI(filepath.Join(versions, "2026.11.05-old"))
	next := writeCLI(filepath.Join(versions, "2026.12.02-new"))
	link := filepath.Join(mkdir(t, filepath.Join(home, ".local", "bin")), "cursor-agent")
	setLink := func(target string) {
		t.Helper()
		if err := os.Symlink(target, link+".new"); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(link+".new", link); err != nil {
			t.Fatal(err)
		}
	}
	setLink(old)
	if err := f.st.SetComputerAgent("cursor", old, "", "worker"); err != nil {
		t.Fatal(err)
	}
	registered := func() string {
		t.Helper()
		var path string
		if err := f.st.db.QueryRow(`SELECT cli_path FROM computer_agents WHERE provider='cursor'`).Scan(&path); err != nil {
			t.Fatal(err)
		}
		return path
	}
	if got := registered(); got != link {
		t.Fatalf("registration kept %q, want %q", got, link)
	}
	id := f.start(t, "saved", "cursor", "old queued task")
	if _, err := f.st.db.Exec(`UPDATE tasks SET cli_path=? WHERE id=?`, old, id); err != nil {
		t.Fatal(err)
	}
	if _, err := f.st.db.Exec(`UPDATE computer_agents SET cli_path=? WHERE provider='cursor'`, old); err != nil {
		t.Fatal(err)
	}
	setLink(next)
	if err := os.Remove(old); err != nil {
		t.Fatal(err)
	}
	window, err := f.st.WindowView("Game", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, agent := range window.Agents {
		if agent.Agent == "cursor" && agent.CLI != link {
			t.Fatalf("window uses %q, want %q", agent.CLI, link)
		}
	}
	presence, _, err := f.st.Presence()
	if err != nil {
		t.Fatal(err)
	}
	for _, agent := range presence {
		if agent.Agent == "cursor" && agent.CLI != link {
			t.Fatalf("presence checks %q, want %q", agent.CLI, link)
		}
	}
	runs, err := f.st.TaskRuns(id)
	if err != nil || len(runs) != 1 {
		t.Fatalf("saved runs %v: %v", runs, err)
	}
	_, task, err := f.st.BeginTaskRun(runs[0].ID, "saved-reservation")
	if err != nil || task.CLI != link {
		t.Fatalf("launch uses %q: %v", task.CLI, err)
	}
	version, err := exec.Command(task.CLI, "--version").Output()
	if err != nil || strings.TrimSpace(string(version)) != filepath.Base(filepath.Dir(next)) {
		t.Fatalf("saved task launcher reported %q: %v", version, err)
	}
	id = f.start(t, "new", "cursor", "new task")
	task, err = f.st.TaskByID(id)
	if err != nil || task.CLI != link || registered() != link {
		t.Fatalf("new task uses %q: %v", task.CLI, err)
	}
	custom := writeCLI(filepath.Join(home, "custom"))
	if got := grokBuildCLI("cursor", custom); got != custom {
		t.Fatalf("changed custom installation to %q", got)
	}
	setLink(custom)
	if got := grokBuildCLI("cursor", old); got != old {
		t.Fatalf("adopted unrelated executable %q", got)
	}
}
