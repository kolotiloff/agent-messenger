package supervisor

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

// Coordinator connection from the window (T-039, D-050, T-160, D-123). For
// Claude the window asks the client to run `claude mcp add --scope local` in
// the project folder. For Codex it writes only the messenger table in the
// project's .codex/config.toml and does not run the Codex CLI. The result is
// read back from that agent's own config; an unclear result is shown, never
// retried.

// coordinatorAddTimeout bounds one `claude mcp add` run.
const coordinatorAddTimeout = 30 * time.Second

// Window states of the coordinator connection besides the adapters.Link*
// ones.
const (
	linkNoFolder = "no_folder" // the project has no folder on this computer
	linkNoClaude = "no_claude" // Claude Code is not connected under «Агенты»
	linkNoCursor = "no_cursor" // Cursor is not connected under «Агенты»
	linkNoCodex  = "no_codex"  // Codex is not connected under «Агенты»
	linkFailed   = "failed"    // the last attempt did not leave the entry
)

// CoordinatorLinkView is the coordinator connection as the window shows it.
type CoordinatorLinkView struct {
	State      string `json:"state"`
	Detail     string `json:"detail,omitempty"`
	ServerName string `json:"server_name,omitempty"`
}

var coordinatorConnect sync.Mutex

type coordinatorTarget struct {
	folder, cli, codexCLI, cursorCLI, messenger, config string
}

func (s *Supervisor) coordinatorTarget(project string) (coordinatorTarget, CoordinatorLinkView, bool) {
	projects, err := s.store.Projects()
	if err != nil {
		return coordinatorTarget{}, CoordinatorLinkView{State: adapters.LinkUnknown, Detail: err.Error()}, false
	}
	if project == "" && len(projects) > 0 {
		project = projects[0].Name
	}
	var t coordinatorTarget
	for _, p := range projects {
		if p.Name == project {
			t.folder = p.Folder
			break
		}
	}
	if t.folder == "" {
		return coordinatorTarget{}, CoordinatorLinkView{State: linkNoFolder}, false
	}
	agents, err := s.store.ComputerAgents()
	if err != nil {
		return t, CoordinatorLinkView{State: adapters.LinkUnknown, Detail: err.Error()}, false
	}
	for _, a := range agents {
		t.setCLI(a.Provider, a.CLI)
	}
	return s.resolveCoordinatorTarget(t)
}

func (t *coordinatorTarget) setCLI(provider, path string) {
	switch provider {
	case "claude":
		t.cli = path
	case "codex":
		t.codexCLI = path
	case "cursor":
		t.cursorCLI = path
	}
}

func (s *Supervisor) resolveCoordinatorTarget(t coordinatorTarget) (coordinatorTarget, CoordinatorLinkView, bool) {
	if t.folder == "" {
		return t, CoordinatorLinkView{State: linkNoFolder}, false
	}
	messenger, err := CoordinatorProgram(s.root)
	if err != nil {
		return t, CoordinatorLinkView{State: adapters.LinkUnknown, Detail: err.Error()}, false
	}
	t.messenger = messenger
	home, err := os.UserHomeDir()
	if err != nil {
		return t, CoordinatorLinkView{State: adapters.LinkUnknown, Detail: err.Error()}, false
	}
	t.config = adapters.ClaudeUserConfig(home, os.Environ())
	return t, CoordinatorLinkView{}, true
}

func (s *Supervisor) readCoordinatorLink(project string, t coordinatorTarget) CoordinatorLinkView {
	state, name, err := adapters.ClaudeCoordinatorEntry(t.config, t.folder, t.messenger, s.root, project)
	view := CoordinatorLinkView{State: state, ServerName: name}
	if err != nil {
		view.Detail = err.Error()
	}
	if state == adapters.LinkMissing && t.cli == "" {
		view.State = linkNoClaude
	}
	return view
}

// CoordinatorLinkState reports, without changing anything, whether the
// project's folder is connected to this Messenger in Claude.
func (s *Supervisor) CoordinatorLinkState(project string) CoordinatorLinkView {
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	return s.readCoordinatorLink(project, t)
}

// RemoveCoordinator removes this project's own MCP registration and reads the
// config back. It shares the install lock with user actions and stale repairs.
func (s *Supervisor) RemoveCoordinator(project, agent string) (any, error) {
	if !core.ValidProjectName(project) {
		return nil, errors.New("нужен проект")
	}
	coordinatorConnect.Lock()
	defer coordinatorConnect.Unlock()
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return CoordinatorLinkView{State: linkFailed, Detail: "Настройки проекта недоступны. " + view.Detail}, nil
	}
	read := s.readClaudeLocalLink
	var remove func() error
	switch agent {
	case "claude":
		remove = func() error {
			if t.cli == "" {
				return errors.New("Claude Code недоступен. Проверьте его путь в настройках агентов.")
			}
			ctx, cancel := context.WithTimeout(context.Background(), coordinatorAddTimeout)
			defer cancel()
			var output bytes.Buffer
			args := adapters.ClaudeRemoveCoordinatorArgs(t.cli, view.ServerName)
			err := runClaudeMCP(ctx, t.folder, args, &output)
			if err != nil && strings.TrimSpace(output.String()) != "" {
				return errors.New(strings.TrimSpace(output.String()))
			}
			return err
		}
	case "codex":
		read = s.readCodexLink
		remove = func() error {
			return adapters.RemoveCodexCoordinator(adapters.CodexProjectConfig(t.folder), t.messenger, s.root, project)
		}
	case "cursor":
		read = s.readCursorLink
		remove = func() error {
			return adapters.RemoveCursorCoordinator(adapters.CursorProjectConfig(t.folder), t.messenger, s.root, project)
		}
	case "antigravity":
		read = s.readAntigravityLink
		remove = func() error {
			return adapters.RemoveAntigravityCoordinator(adapters.AntigravityProjectConfig(t.folder), t.messenger, s.root, project)
		}
	default:
		return nil, errors.New("неизвестный MCP-плагин")
	}
	view = read(project, t)
	switch view.State {
	case adapters.LinkMissing, linkNoClaude, linkNoCodex, linkNoCursor:
		return view, nil
	case adapters.LinkConnected, adapters.LinkStale:
	default:
		return CoordinatorLinkView{State: linkFailed, Detail: "Не удалось подтвердить, что эта запись MCP принадлежит Kotel для текущего проекта."}, nil
	}
	removeErr := remove()
	after := read(project, t)
	switch after.State {
	case adapters.LinkMissing, linkNoClaude, linkNoCodex, linkNoCursor:
		return after, nil
	}
	detail := "Не удалось подтвердить удаление записи MCP."
	if removeErr != nil {
		detail = removeErr.Error()
		if len(detail) > 600 {
			detail = detail[:600] + "…"
		}
	}
	return CoordinatorLinkView{State: linkFailed, Detail: detail}, nil
}

func (s *Supervisor) readClaudeLocalLink(project string, t coordinatorTarget) CoordinatorLinkView {
	state, name, err := adapters.ClaudeLocalCoordinatorEntry(t.config, t.folder, t.messenger, s.root, project)
	view := CoordinatorLinkView{State: state, ServerName: name}
	if err != nil {
		view.Detail = err.Error()
	}
	return view
}

// ConnectCoordinator is the window's «Установить» (control command
// coordinator-connect). agent is "claude" (the default), "codex", "cursor" or "antigravity".
func (s *Supervisor) ConnectCoordinator(project, agent string) (any, error) {
	switch agent {
	case "", "claude":
		return s.connectCoordinator(project), nil
	case "codex":
		return s.connectCodexCoordinator(project), nil
	case "cursor":
		return s.connectCursorCoordinator(project), nil
	case "antigravity":
		return s.connectAntigravityCoordinator(project), nil
	default:
		return CoordinatorLinkView{State: linkFailed, Detail: "Координатором может быть Claude Code, Codex, Grok Build или Google Antigravity."}, nil
	}
}

// connectCoordinator connects the project's folder in Claude. It does
// nothing when the entry is already there, and it never replaces a
// "messenger" entry that starts something else.
func (s *Supervisor) connectCoordinator(project string) CoordinatorLinkView {
	coordinatorConnect.Lock()
	defer coordinatorConnect.Unlock()
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	before := s.readCoordinatorLink(project, t)
	if t.cli == "" || (before.State != adapters.LinkMissing && before.State != adapters.LinkStale) {
		return before
	}
	ctx, cancel := context.WithTimeout(context.Background(), coordinatorAddTimeout)
	defer cancel()
	var out bytes.Buffer
	run := func(args []string) error {
		return runClaudeMCP(ctx, t.folder, args, &out)
	}
	var runErr error
	if before.State == adapters.LinkStale {
		// Our own entry for an earlier program file (T-117): Claude's add
		// does not replace an entry, so it is removed first.
		runErr = run(adapters.ClaudeRemoveCoordinatorArgs(t.cli, before.ServerName))
	}
	if runErr == nil {
		runErr = run(adapters.ClaudeAddCoordinatorArgs(t.cli, before.ServerName, t.messenger, s.root, project))
	}
	after := s.readCoordinatorLink(project, t)
	if after.State == adapters.LinkConnected {
		return after
	}
	// Unknown is not success, and nothing is retried: the window shows what
	// happened and offers the manual command.
	detail := strings.TrimSpace(out.String())
	if len(detail) > 600 {
		detail = detail[:600] + "…"
	}
	switch {
	case ctx.Err() != nil:
		detail = "Claude не ответил за 30 секунд. " + detail
	case runErr != nil && !errors.As(runErr, new(*exec.ExitError)):
		detail = runErr.Error()
	}
	if detail == "" {
		detail = "Claude не сообщил об ошибке, но подключения в его настройках нет."
	}
	return CoordinatorLinkView{State: linkFailed, Detail: detail}
}

func runClaudeMCP(ctx context.Context, folder string, args []string, output *bytes.Buffer) error {
	cmd := exec.CommandContext(ctx, args[0], args[1:]...)
	cmd.Dir = folder
	cmd.WaitDelay = time.Second
	platform.HideConsole(cmd)
	cmd.Stdout, cmd.Stderr = output, output
	return cmd.Run()
}

func (s *Supervisor) readCodexLink(project string, t coordinatorTarget) CoordinatorLinkView {
	state, err := adapters.CodexCoordinatorLink(adapters.CodexProjectConfig(t.folder), t.messenger, s.root, project)
	view := CoordinatorLinkView{State: state}
	if err != nil {
		view.Detail = err.Error()
	}
	if state == adapters.LinkMissing && t.codexCLI == "" {
		view.State = linkNoCodex
	}
	return view
}

// CodexCoordinatorLinkState reports whether the project folder's Codex
// config starts this Messenger. It changes nothing.
func (s *Supervisor) CodexCoordinatorLinkState(project string) CoordinatorLinkView {
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	return s.readCodexLink(project, t)
}

// connectCodexCoordinator writes the messenger table into the project
// folder's .codex/config.toml (D-123). It does not run Codex.
func (s *Supervisor) connectCodexCoordinator(project string) CoordinatorLinkView {
	coordinatorConnect.Lock()
	defer coordinatorConnect.Unlock()
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	before := s.readCodexLink(project, t)
	if before.State != adapters.LinkMissing && before.State != adapters.LinkStale {
		return before
	}
	// A registered Codex program is required before writing, as Claude is
	// required before its own command runs. A missing file with no program
	// is already no_codex; a stale file is left as it is.
	if t.codexCLI == "" {
		if before.State == adapters.LinkMissing {
			return CoordinatorLinkView{State: linkNoCodex}
		}
		return before
	}
	if err := adapters.EnsureCodexCoordinator(adapters.CodexProjectConfig(t.folder), t.messenger, s.root, project); err != nil {
		detail := err.Error()
		if len(detail) > 600 {
			detail = detail[:600] + "…"
		}
		return CoordinatorLinkView{State: linkFailed, Detail: detail}
	}
	after := s.readCodexLink(project, t)
	if after.State != adapters.LinkConnected {
		return CoordinatorLinkView{State: linkFailed, Detail: "Codex не записал подключение."}
	}
	return after
}

func (s *Supervisor) readCursorLink(project string, t coordinatorTarget) CoordinatorLinkView {
	state, name, err := adapters.CursorCoordinatorLink(adapters.CursorProjectConfig(t.folder), t.messenger, s.root, project)
	view := CoordinatorLinkView{State: state, ServerName: name}
	if err != nil {
		view.Detail = err.Error()
	}
	if state == adapters.LinkMissing && t.cursorCLI == "" {
		view.State = linkNoCursor
	}
	return view
}

// CursorCoordinatorLinkState reports whether the project folder's Cursor
// config starts this Messenger. It changes nothing.
func (s *Supervisor) CursorCoordinatorLinkState(project string) CoordinatorLinkView {
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	return s.readCursorLink(project, t)
}

// connectCursorCoordinator writes the messenger entry into the project
// folder's .cursor/mcp.json (D-125). It does not run Cursor.
func (s *Supervisor) connectCursorCoordinator(project string) CoordinatorLinkView {
	coordinatorConnect.Lock()
	defer coordinatorConnect.Unlock()
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	before := s.readCursorLink(project, t)
	if before.State != adapters.LinkMissing && before.State != adapters.LinkStale {
		return before
	}
	// A registered Cursor program is required before writing, as Claude is
	// required before its own command runs. A missing file with no program
	// is already no_cursor; a stale file is left as it is.
	if t.cursorCLI == "" {
		if before.State == adapters.LinkMissing {
			return CoordinatorLinkView{State: linkNoCursor}
		}
		return before
	}
	if err := adapters.EnsureCursorCoordinator(adapters.CursorProjectConfig(t.folder), t.messenger, s.root, project); err != nil {
		detail := err.Error()
		if len(detail) > 600 {
			detail = detail[:600] + "…"
		}
		return CoordinatorLinkView{State: linkFailed, Detail: detail}
	}
	after := s.readCursorLink(project, t)
	if after.State != adapters.LinkConnected {
		return CoordinatorLinkView{State: linkFailed, Detail: "Grok Build не записал подключение."}
	}
	return after
}

func (s *Supervisor) readAntigravityLink(project string, t coordinatorTarget) CoordinatorLinkView {
	state, name, err := adapters.AntigravityCoordinatorLink(adapters.AntigravityProjectConfig(t.folder), t.messenger, s.root, project)
	view := CoordinatorLinkView{State: state, ServerName: name}
	if err != nil {
		view.Detail = err.Error()
	}
	return view
}

func (s *Supervisor) connectAntigravityCoordinator(project string) CoordinatorLinkView {
	coordinatorConnect.Lock()
	defer coordinatorConnect.Unlock()
	t, view, ok := s.coordinatorTarget(project)
	if !ok {
		return view
	}
	before := s.readAntigravityLink(project, t)
	if before.State != adapters.LinkMissing && before.State != adapters.LinkStale {
		return before
	}
	path := adapters.AntigravityProjectConfig(t.folder)
	if err := adapters.EnsureAntigravityCoordinator(path, t.messenger, s.root, project); err != nil {
		return CoordinatorLinkView{State: linkFailed, Detail: err.Error()}
	}
	after := s.readAntigravityLink(project, t)
	if after.State != adapters.LinkConnected {
		if after.Detail != "" {
			return CoordinatorLinkView{State: linkFailed, Detail: after.Detail}
		}
		return CoordinatorLinkView{State: linkFailed, Detail: "Не удалось подтвердить запись подключения Google Antigravity."}
	}
	return after
}

// staleRepairs remembers the projects whose stale coordinator entry this
// client already tried to replace: one try per project and client start, so
// a failure is not repeated by itself.
var staleRepairs sync.Map

// repairStaleCoordinator replaces, in the background, the project's
// coordinator entry when it starts an earlier program file (T-117, T-160).
// Claude, Codex and Cursor are each tried once per client start. A chat that is
// open keeps its running program until it reconnects; new chats and
// reconnects start the program file.
func (s *Supervisor) repairStaleCoordinator(project string) {
	if _, tried := staleRepairs.LoadOrStore(s.root+"\x00"+project, true); tried {
		return
	}
	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		t, _, ok := s.coordinatorTarget(project)
		if !ok {
			return
		}
		if t.cli != "" && s.readCoordinatorLink(project, t).State == adapters.LinkStale {
			s.connectCoordinator(project)
		}
		if t.codexCLI != "" && s.readCodexLink(project, t).State == adapters.LinkStale {
			s.connectCodexCoordinator(project)
		}
		if t.cursorCLI != "" && s.readCursorLink(project, t).State == adapters.LinkStale {
			s.connectCursorCoordinator(project)
		}
	}()
}
