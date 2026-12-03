package supervisor

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

// fakeClaudeMCP stands in for `claude mcp add --scope local NAME -- CMD ARGS`.
// Like Claude, it writes the server under the folder it runs in, into
// ~/.claude.json, and keeps everything else in that file.
func fakeClaudeMCP(mode string) int {
	cwd, _ := os.Getwd()
	if log := os.Getenv("MESSENGER_CLAUDE_MCP_LOG"); log != "" {
		f, _ := os.OpenFile(log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		fmt.Fprintf(f, "%s\x00%s\n", cwd, strings.Join(os.Args[1:], "\x00"))
		f.Close()
	}
	switch mode {
	case "fail":
		fmt.Fprintln(os.Stderr, "MCP server messenger already exists in local config")
		return 1
	case "silent":
		return 0
	}
	a := os.Args[1:]
	if len(a) == 5 && a[0] == "mcp" && a[1] == "remove" && a[2] == "--scope" && a[3] == "local" {
		home, _ := os.UserHomeDir()
		path := filepath.Join(home, ".claude.json")
		settings := map[string]any{}
		raw, _ := os.ReadFile(path)
		_ = json.Unmarshal(raw, &settings)
		projects, _ := settings["projects"].(map[string]any)
		project, _ := projects[cwd].(map[string]any)
		servers, _ := project["mcpServers"].(map[string]any)
		if servers[a[4]] == nil {
			fmt.Fprintln(os.Stderr, "No MCP server found")
			return 1
		}
		delete(servers, a[4])
		raw, _ = json.MarshalIndent(settings, "", "  ")
		if err := os.WriteFile(path, raw, 0o600); err != nil {
			return 3
		}
		return 0
	}
	if len(a) < 7 || a[0] != "mcp" || a[1] != "add" || a[2] != "--scope" || a[3] != "local" || a[5] != "--" {
		fmt.Fprintln(os.Stderr, "unexpected arguments")
		return 2
	}
	home, _ := os.UserHomeDir()
	path := filepath.Join(home, ".claude.json")
	settings := map[string]any{}
	if raw, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(raw, &settings)
	}
	projects, _ := settings["projects"].(map[string]any)
	if projects == nil {
		projects = map[string]any{}
	}
	project, _ := projects[cwd].(map[string]any)
	if project == nil {
		project = map[string]any{}
	}
	servers, _ := project["mcpServers"].(map[string]any)
	if servers == nil {
		servers = map[string]any{}
	}
	servers[a[4]] = map[string]any{"type": "stdio", "command": a[6], "args": a[7:], "env": map[string]any{}}
	project["mcpServers"], projects[cwd], settings["projects"] = servers, project, projects
	raw, _ := json.MarshalIndent(settings, "", "  ")
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		return 3
	}
	fmt.Println("Added stdio MCP server messenger to local config")
	return 0
}

type linkFixture struct {
	sup             *Supervisor
	folder, home    string
	log, messenger  string
	project, config string
}

func newLinkFixture(t *testing.T, withClaude bool) linkFixture {
	t.Helper()
	isolateUser(t)
	home, _ := os.UserHomeDir()
	root := t.TempDir()
	st := mustStore(t, root)
	old := core.TemporaryFolder
	core.TemporaryFolder = func(string) bool { return false }
	t.Cleanup(func() { core.TemporaryFolder = old })
	folder, err := filepath.EvalSymlinks(mkdir(t, filepath.Join(t.TempDir(), "game")))
	if err != nil {
		t.Fatal(err)
	}
	if err := st.CreateProject("Game", folder); err != nil {
		t.Fatal(err)
	}
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	if withClaude {
		if err := st.SetComputerAgent("claude", exe, "", "worker"); err != nil {
			t.Fatal(err)
		}
	}
	f := linkFixture{sup: &Supervisor{store: st, root: root}, folder: folder, home: home, messenger: exe, project: "Game",
		log: filepath.Join(t.TempDir(), "calls"), config: filepath.Join(home, ".claude.json")}
	t.Setenv("MESSENGER_CLAUDE_MCP_LOG", f.log)
	// Background repairs end before the store closes.
	t.Cleanup(f.sup.bg.Wait)
	return f
}

func (f linkFixture) calls(t *testing.T) []string {
	raw, err := os.ReadFile(f.log)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	return strings.Split(strings.TrimSpace(string(raw)), "\n")
}

func TestWindowCoordinatorLinksUseSelectedProject(t *testing.T) {
	f := newLinkFixture(t, true)
	if err := f.sup.store.CreateProject("Site", t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if err := f.sup.store.SetComputerAgent("cursor", f.messenger, "", "worker"); err != nil {
		t.Fatal(err)
	}
	if state := f.sup.connectCursorCoordinator("Site"); state.State != adapters.LinkConnected {
		t.Fatalf("connect Cursor for Site: %+v", state)
	}
	raw, err := f.sup.WindowView(f.project)
	if err != nil {
		t.Fatal(err)
	}
	game := raw.(windowView)
	if game.CoordinatorLink.State != adapters.LinkMissing || game.CodexLink.State != linkNoCodex || game.CursorLink.State != adapters.LinkMissing {
		t.Fatalf("game links: Claude=%+v Codex=%+v Cursor=%+v", game.CoordinatorLink, game.CodexLink, game.CursorLink)
	}
	raw, err = f.sup.WindowView("Site")
	if err != nil {
		t.Fatal(err)
	}
	site := raw.(windowView)
	if site.CoordinatorLink.State != adapters.LinkMissing || site.CodexLink.State != linkNoCodex || site.CursorLink.State != adapters.LinkConnected {
		t.Fatalf("site links: Claude=%+v Codex=%+v Cursor=%+v", site.CoordinatorLink, site.CodexLink, site.CursorLink)
	}
}

func TestConnectAntigravityWritesOnlySelectedProjectConfig(t *testing.T) {
	f := newLinkFixture(t, false)
	site := t.TempDir()
	if err := f.sup.store.CreateProject("Site", site); err != nil {
		t.Fatal(err)
	}
	path := adapters.AntigravityProjectConfig(site)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"mcpServers":{"other":{"serverUrl":"https://example.com/mcp"}},"extra":9007199254740993}`), 0o600); err != nil {
		t.Fatal(err)
	}
	result, err := f.sup.ConnectCoordinator("Site", "antigravity")
	if err != nil || result.(CoordinatorLinkView).State != adapters.LinkConnected {
		t.Fatal(result, err)
	}
	siteServer := result.(CoordinatorLinkView).ServerName
	if !strings.HasPrefix(siteServer, "kotel-p-") {
		t.Fatalf("expected a project-specific name, got %q", siteServer)
	}
	raw, err := f.sup.WindowView("Site")
	if err != nil || raw.(windowView).AntigravityLink.ServerName != siteServer {
		t.Fatalf("window link: %v, %v", raw, err)
	}
	raw, err = f.sup.WindowView(f.project)
	if err != nil || raw.(windowView).AntigravityLink.State != adapters.LinkMissing {
		t.Fatalf("other project link: %v, %v", raw, err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Servers map[string]struct {
			Command   string
			Args      []string
			ServerURL string
			Tools     map[string]struct{ Eager bool }
		} `json:"mcpServers"`
		Extra json.Number
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		t.Fatal(err)
	}
	entry := cfg.Servers[siteServer]
	if !entry.Tools["tasks"].Eager || !entry.Tools["wait"].Eager {
		t.Fatal("initial discovery tools missing", entry.Tools)
	}
	if entry.Command != f.messenger || !slices.Equal(entry.Args, adapters.CoordinatorArgs(f.sup.root, "Site")) {
		t.Fatalf("unexpected Kotel entry: %+v", entry)
	}
	if cfg.Servers["other"].ServerURL != "https://example.com/mcp" || cfg.Extra.String() != "9007199254740993" {
		t.Fatalf("existing config changed: %s", data)
	}
	if _, err := os.Stat(filepath.Join(f.home, ".gemini", "config", "mcp_config.json")); !os.IsNotExist(err) {
		t.Fatal("touched global Antigravity config", err)
	}
	if len(f.calls(t)) != 0 {
		t.Fatal("connecting Antigravity ran a CLI")
	}

	// A second folder gets a separate server, even for a key that differs
	// only by case. The first file and its invocation stay in place.
	otherFolder := t.TempDir()
	if err := f.sup.store.CreateProject("site", otherFolder); err != nil {
		t.Fatal(err)
	}
	result, err = f.sup.ConnectCoordinator("site", "antigravity")
	if err != nil {
		t.Fatal(err)
	}
	otherLink := result.(CoordinatorLinkView)
	if otherLink.State != adapters.LinkConnected || !strings.HasPrefix(otherLink.ServerName, "kotel-p-") || otherLink.ServerName == siteServer {
		t.Fatalf("second project link: %+v", otherLink)
	}
	otherData, err := os.ReadFile(adapters.AntigravityProjectConfig(otherFolder))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(otherData, &cfg); err != nil {
		t.Fatal(err)
	}
	if otherEntry := cfg.Servers[otherLink.ServerName]; !slices.Equal(otherEntry.Args, adapters.CoordinatorArgs(f.sup.root, "site")) {
		t.Fatalf("second coordinator args: %v", otherEntry.Args)
	}
	if preserved, err := os.ReadFile(path); err != nil || string(preserved) != string(data) {
		t.Fatalf("first project config changed: %s, %v", preserved, err)
	}

	// A remote entry bearing the same name must never be claimed as our stdio server.
	conflict := strings.Replace(string(data), `"command":`, `"serverUrl":"https://example.com/foreign","command":`, 1)
	if err := os.WriteFile(path, []byte(conflict), 0o600); err != nil {
		t.Fatal(err)
	}
	result, err = f.sup.ConnectCoordinator("Site", "antigravity")
	if err != nil || result.(CoordinatorLinkView).State != adapters.LinkOther {
		t.Fatal(result, err)
	}
	preserved, err := os.ReadFile(path)
	if err != nil || string(preserved) != conflict {
		t.Fatalf("conflicting config changed: %s, %v", preserved, err)
	}
}

func TestConnectCoordinatorRunsClaudeInTheProjectFolder(t *testing.T) {
	f := newLinkFixture(t, true)
	t.Setenv("MESSENGER_CLAUDE_MCP_FIXTURE", "ok")
	// The owner's other settings stay as they are.
	if err := os.WriteFile(f.config, []byte(`{"numStartups":7,"projects":{"/other":{"mcpServers":{"github":{"command":"gh"}}}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.CoordinatorLinkState(f.project); got.State != adapters.LinkMissing {
		t.Fatalf("before: %+v", got)
	}
	if got := f.sup.connectCoordinator(f.project); got.State != adapters.LinkConnected {
		t.Fatalf("connect: %+v", got)
	}
	calls := f.calls(t)
	if len(calls) != 1 {
		t.Fatalf("calls %q", calls)
	}
	parts := strings.Split(calls[0], "\x00")
	want := append([]string{"mcp", "add", "--scope", "local", "kotel", "--", f.messenger}, adapters.CoordinatorArgs(f.sup.root, f.project)...)
	if real, _ := filepath.EvalSymlinks(f.folder); parts[0] != real && parts[0] != f.folder || strings.Join(parts[1:], "\x00") != strings.Join(want, "\x00") {
		t.Fatalf("call %q", parts)
	}
	raw, _ := os.ReadFile(f.config)
	if !strings.Contains(string(raw), `"numStartups": 7`) || !strings.Contains(string(raw), `"github"`) {
		t.Fatalf("other settings lost: %s", raw)
	}
	// Connected already: Claude is not run again.
	if got := f.sup.connectCoordinator(f.project); got.State != adapters.LinkConnected || len(f.calls(t)) != 1 {
		t.Fatalf("second connect: %+v %d", got, len(f.calls(t)))
	}
	view, err := f.sup.WindowView(f.project)
	if err != nil {
		t.Fatal(err)
	}
	wv := view.(windowView)
	if link := wv.CoordinatorLink; link == nil || link.State != adapters.LinkConnected {
		t.Fatalf("view: %+v", link)
	}
	if link := wv.CodexLink; link == nil || link.State != linkNoCodex {
		t.Fatalf("codex link: %+v", link)
	}
}

func TestConnectCodexWritesTheProjectConfig(t *testing.T) {
	f := newLinkFixture(t, false)
	if err := f.sup.store.SetComputerAgent("codex", f.messenger, "", "worker"); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.connectCodexCoordinator(f.project); got.State != adapters.LinkConnected {
		t.Fatalf("%+v", got)
	}
	if len(f.calls(t)) != 0 {
		t.Fatal("Codex connect ran a program")
	}
	path := filepath.Join(f.folder, ".codex", "config.toml")
	raw, err := os.ReadFile(path)
	if err != nil || !strings.Contains(string(raw), f.messenger) || !strings.Contains(string(raw), "tool_timeout_sec = 180") || strings.Contains(string(raw), "required") {
		t.Fatalf("%v %s", err, raw)
	}
	if got := f.sup.connectCodexCoordinator(f.project); got.State != adapters.LinkConnected {
		t.Fatalf("second: %+v", got)
	}
	other := "model = \"keep\"\n[mcp_servers.messenger]\ncommand = \"/not/ours\"\nargs = [\"no\"]\n"
	if err := os.WriteFile(path, []byte(other), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.connectCodexCoordinator(f.project); got.State != adapters.LinkOther {
		t.Fatalf("other: %+v", got)
	}
	if after, _ := os.ReadFile(path); string(after) != other {
		t.Fatalf("another entry changed:\n%s", after)
	}
}

func TestConnectCodexNeedsCodex(t *testing.T) {
	f := newLinkFixture(t, false)
	if got := f.sup.connectCodexCoordinator(f.project); got.State != linkNoCodex {
		t.Fatalf("%+v", got)
	}
	if _, err := os.Stat(filepath.Join(f.folder, ".codex", "config.toml")); !os.IsNotExist(err) {
		t.Fatal("wrote a Codex config without Codex")
	}
}

func TestConnectCodexLeavesATurnedOffEntry(t *testing.T) {
	f := newLinkFixture(t, false)
	if err := f.sup.store.SetComputerAgent("codex", f.messenger, "", "worker"); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(f.folder, ".codex", "config.toml")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	body := "[mcp_servers.messenger]\ncommand = \"" + f.messenger + "\"\nargs = [\"--root\", \"" + f.sup.root + "\", \"coordinator\", \"--project\", \"Game\"]\nenabled = false\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.connectCodexCoordinator(f.project); got.State != adapters.LinkOff {
		t.Fatalf("%+v", got)
	}
	if after, _ := os.ReadFile(path); string(after) != body {
		t.Fatal("a turned-off entry was enabled")
	}
}

func TestWindowRepairsAStaleCodexEntryOnce(t *testing.T) {
	f := newLinkFixture(t, false)
	if err := f.sup.store.SetComputerAgent("codex", f.messenger, "", "worker"); err != nil {
		t.Fatal(err)
	}
	program := filepath.Join(t.TempDir(), "messenger")
	if err := os.WriteFile(program, []byte("program"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := WriteProgramPath(f.sup.root, program); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(f.folder, ".codex", "config.toml")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(f.sup.root, "runtimes", strings.Repeat("a", 64), "messenger")
	body := "keep = 1\n[mcp_servers.messenger]\ncommand = \"" + old + "\"\nargs = [\"--root\", \"" + f.sup.root + "\", \"coordinator\", \"--project\", \"Game\"]\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.CodexCoordinatorLinkState(f.project); got.State != adapters.LinkStale {
		t.Fatalf("before: %+v", got)
	}
	if _, err := f.sup.WindowView(f.project); err != nil {
		t.Fatal(err)
	}
	f.sup.bg.Wait()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), "keep = 1") || !strings.Contains(string(raw), program) || strings.Contains(string(raw), old) {
		t.Fatalf("repair:\n%s", raw)
	}
	if len(f.calls(t)) != 0 {
		t.Fatal("the repair ran a program")
	}
}

func TestConnectCoordinatorNeedsClaude(t *testing.T) {
	f := newLinkFixture(t, false)
	t.Setenv("MESSENGER_CLAUDE_MCP_FIXTURE", "ok")
	if got := f.sup.connectCoordinator(f.project); got.State != linkNoClaude || len(f.calls(t)) != 0 {
		t.Fatalf("%+v", got)
	}
}

func TestConnectCoordinatorNeverReplacesAnotherEntry(t *testing.T) {
	f := newLinkFixture(t, true)
	t.Setenv("MESSENGER_CLAUDE_MCP_FIXTURE", "ok")
	other := map[string]any{"projects": map[string]any{f.folder: map[string]any{"mcpServers": map[string]any{
		"messenger": map[string]any{"type": "stdio", "command": "/somewhere/else", "args": []string{"coordinator", "--project", "Game"}},
	}}}}
	raw, _ := json.Marshal(other)
	if err := os.WriteFile(f.config, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.connectCoordinator(f.project); got.State != adapters.LinkOther || len(f.calls(t)) != 0 {
		t.Fatalf("%+v", got)
	}
	if after, _ := os.ReadFile(f.config); string(after) != string(raw) {
		t.Fatal("another entry was changed")
	}
}

// T-117: an entry this Messenger made for an earlier program file, such as
// the client's copy of an old version, is replaced by one that starts the
// program file the owner installed.
func TestStaleCoordinatorEntryIsReplaced(t *testing.T) {
	f := newLinkFixture(t, true)
	t.Setenv("MESSENGER_CLAUDE_MCP_FIXTURE", "ok")
	program := filepath.Join(t.TempDir(), "messenger")
	if err := os.WriteFile(program, []byte("program"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := WriteProgramPath(f.sup.root, program); err != nil {
		t.Fatal(err)
	}
	stale := map[string]any{"numStartups": 2, "projects": map[string]any{f.folder: map[string]any{"mcpServers": map[string]any{
		"messenger": map[string]any{"type": "stdio", "command": filepath.Join(f.sup.root, "runtimes", strings.Repeat("a", 64), "messenger"), "args": adapters.CoordinatorArgs(f.sup.root, f.project)},
		"other":     map[string]any{"command": "keep"},
	}}}}
	raw, _ := json.Marshal(stale)
	if err := os.WriteFile(f.config, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.CoordinatorLinkState(f.project); got.State != adapters.LinkStale {
		t.Fatalf("before: %+v", got)
	}
	if got := f.sup.connectCoordinator(f.project); got.State != adapters.LinkConnected {
		t.Fatalf("repair: %+v", got)
	}
	calls := f.calls(t)
	if len(calls) != 2 || !strings.Contains(calls[0], "remove") || !strings.Contains(calls[1], "\x00"+program+"\x00") {
		t.Fatalf("calls %q", calls)
	}
	after, _ := os.ReadFile(f.config)
	if !strings.Contains(string(after), `"keep"`) {
		t.Fatalf("another server was lost: %s", after)
	}
}

func TestConnectCoordinatorReportsAndNeverRetries(t *testing.T) {
	for _, mode := range []string{"fail", "silent"} {
		t.Run(mode, func(t *testing.T) {
			f := newLinkFixture(t, true)
			t.Setenv("MESSENGER_CLAUDE_MCP_FIXTURE", mode)
			got := f.sup.connectCoordinator(f.project)
			if got.State != linkFailed || got.Detail == "" || len(f.calls(t)) != 1 {
				t.Fatalf("%+v calls %d", got, len(f.calls(t)))
			}
			if mode == "fail" && !strings.Contains(got.Detail, "already exists") {
				t.Fatalf("Claude's message lost: %q", got.Detail)
			}
		})
	}
}

func TestConnectCursorWritesOnlyProjectConfig(t *testing.T) {
	f := newLinkFixture(t, false)
	if got := f.sup.CursorCoordinatorLinkState(f.project); got.State != linkNoCursor {
		t.Fatal(got)
	}
	if got := f.sup.connectCursorCoordinator(f.project); got.State != linkNoCursor {
		t.Fatal(got)
	}
	if _, err := os.Stat(adapters.CursorProjectConfig(f.folder)); !os.IsNotExist(err) {
		t.Fatal("wrote without registered Cursor", err)
	}
	if err := f.sup.store.SetComputerAgent("cursor", f.messenger, "", "worker"); err != nil {
		t.Fatal(err)
	}
	result, err := f.sup.ConnectCoordinator(f.project, "cursor")
	if err != nil || result.(CoordinatorLinkView).State != adapters.LinkConnected || result.(CoordinatorLinkView).ServerName != adapters.CoordinatorServerName {
		t.Fatal(result, err)
	}
	view, err := f.sup.WindowView(f.project)
	if err != nil || view.(windowView).CursorLink.State != adapters.LinkConnected || view.(windowView).CursorLink.ServerName != adapters.CoordinatorServerName {
		t.Fatal(view, err)
	}
	if len(f.calls(t)) != 0 {
		t.Fatal("Cursor connection ran a CLI")
	}
	if _, err := os.Stat(filepath.Join(f.home, ".cursor", "mcp.json")); !os.IsNotExist(err) {
		t.Fatal("changed global Cursor config", err)
	}
	path := adapters.CursorProjectConfig(f.folder)
	current, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	legacy := strings.Replace(string(current), `"kotel":`, `"messenger":`, 1)
	if err := os.WriteFile(path, []byte(legacy), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.connectCursorCoordinator(f.project); got.State != adapters.LinkConnected || got.ServerName != "messenger" {
		t.Fatal(got)
	}
	if raw, _ := os.ReadFile(path); string(raw) != legacy {
		t.Fatal("legacy connection changed")
	}
	foreign := `{"mcpServers":{"messenger":{"command":"other","args":["different"]}}}`
	if err := os.WriteFile(path, []byte(foreign), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := f.sup.connectCursorCoordinator(f.project); got.State != adapters.LinkOther {
		t.Fatal(got)
	}
	if raw, _ := os.ReadFile(path); string(raw) != foreign {
		t.Fatal("changed foreign entry")
	}
}

func TestRemoveCoordinatorOnlyChangesItsProjectEntry(t *testing.T) {
	t.Setenv("MESSENGER_CLAUDE_MCP_FIXTURE", "ok")
	for _, provider := range []string{"claude", "codex", "cursor", "antigravity"} {
		t.Run(provider, func(t *testing.T) {
			f := newLinkFixture(t, true)
			if err := f.sup.store.SetComputerAgent("codex", f.messenger, "", "worker"); err != nil {
				t.Fatal(err)
			}
			if err := f.sup.store.SetComputerAgent("cursor", f.messenger, "", "worker"); err != nil {
				t.Fatal(err)
			}

			config := f.config
			foreign := fmt.Sprintf(`{"projects":{%q:{"mcpServers":{"keep":{"command":"custom"},"kotel":{"command":"foreign"}}}}}`, f.folder)
			other := fmt.Sprintf(`{"projects":{%q:{"mcpServers":{"keep":{"command":"custom"}}}}}`, f.folder)
			switch provider {
			case "codex":
				config = adapters.CodexProjectConfig(f.folder)
				other = "[mcp_servers.keep]\ncommand = \"custom\"\n"
				foreign = other + "\n[mcp_servers.kotel]\ncommand = \"foreign\"\n"
			case "cursor", "antigravity":
				config = adapters.CursorProjectConfig(f.folder)
				if provider == "antigravity" {
					config = adapters.AntigravityProjectConfig(f.folder)
				}
				other = `{"mcpServers":{"keep":{"command":"custom"}},"other":123456789012345678901}`
				foreign = strings.Replace(other, `"keep":`, `"kotel":{"command":"foreign"},"keep":`, 1)
			}
			if err := os.MkdirAll(filepath.Dir(config), 0o700); err != nil {
				t.Fatal(err)
			}
			write := func(content string) {
				t.Helper()
				if err := os.WriteFile(config, []byte(content), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			read := func() string {
				t.Helper()
				raw, err := os.ReadFile(config)
				if err != nil {
					t.Fatal(err)
				}
				return string(raw)
			}
			remove := func(expected string) {
				t.Helper()
				result, err := f.sup.RemoveCoordinator(f.project, provider)
				if err != nil || result.(CoordinatorLinkView).State != expected {
					t.Fatalf("remove: %+v, %v", result, err)
				}
			}

			write(foreign)
			remove(linkFailed)
			if got := read(); got != foreign {
				t.Fatalf("foreign entry changed: %q", got)
			}
			write(other)
			result, err := f.sup.ConnectCoordinator(f.project, provider)
			if err != nil || result.(CoordinatorLinkView).State != adapters.LinkConnected {
				t.Fatalf("install: %+v, %v", result, err)
			}
			remove(adapters.LinkMissing)
			after := read()
			if strings.Contains(after, "kotel") || !strings.Contains(after, "custom") {
				t.Fatalf("unrelated server lost or Kotel kept: %q", after)
			}
			if provider == "codex" && !strings.HasPrefix(after, other) {
				t.Fatalf("unrelated TOML changed: %q", after)
			}
			if (provider == "cursor" || provider == "antigravity") && !strings.Contains(after, "123456789012345678901") {
				t.Fatalf("unrelated JSON value changed: %q", after)
			}
			remove(adapters.LinkMissing)
			if got := read(); got != after {
				t.Fatalf("already removed config changed: %q", got)
			}
		})
	}
}

func TestMacCoordinatorProgramKeepsInstalledRegistrations(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("uses the Mac data directory layout")
	}
	f := newLinkFixture(t, false)
	root := filepath.Join(f.home, "Library", "Application Support", "AgentMessenger")
	rel := filepath.Join("Kotel.app", "Contents", "Resources", "kotel")
	installed := filepath.Join(f.home, "Applications", rel)
	legacy := filepath.Join(f.home, "Applications", "Agent Messenger.app")
	review := filepath.Join(f.home, "Review", rel)
	for _, program := range []string{installed, review} {
		if err := os.MkdirAll(filepath.Dir(program), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(program, nil, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink("./Kotel.app", legacy); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("kotel", filepath.Join(filepath.Dir(installed), "messenger")); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(root, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := WriteProgramPath(root, review); err != nil {
		t.Fatal(err)
	}
	program, err := CoordinatorProgram(root)
	if err != nil || program != installed {
		t.Fatalf("coordinator program = %q, %v", program, err)
	}
	if got := macCoordinatorProgram(f.sup.root, review); got != review {
		t.Fatalf("custom data directory should keep the recorded program, got %q", got)
	}

	args, err := json.Marshal(adapters.CoordinatorArgs(root, f.project))
	if err != nil {
		t.Fatal(err)
	}
	entry := func(command string) string {
		return fmt.Sprintf(`{"command":%q,"args":%s}`, command, args)
	}
	claude := fmt.Sprintf(`{"projects":{%q:{"mcpServers":{"kotel":%s}}}}`, f.folder, entry(installed))
	codex := adapters.CodexCoordinatorBlock(filepath.Join(legacy, "Contents", "Resources", "kotel"), root, f.project)
	grok := fmt.Sprintf(`{"mcpServers":{"messenger":%s}}`, entry(filepath.Join(legacy, "Contents", "Resources", "messenger")))
	for path, content := range map[string]string{f.config: claude, adapters.CodexProjectConfig(f.folder): codex, adapters.CursorProjectConfig(f.folder): grok} {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	s := Supervisor{root: root}
	target := coordinatorTarget{folder: f.folder, config: f.config, messenger: program}
	for agent, read := range map[string]func(string, coordinatorTarget) CoordinatorLinkView{
		"claude": s.readCoordinatorLink, "codex": s.readCodexLink, "cursor": s.readCursorLink,
	} {
		if v := read(f.project, target); v.State != adapters.LinkConnected {
			t.Errorf("%s: %+v", agent, v)
		}
	}
}
