package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

type codexWakeTarget struct{ cli, socket, thread string }

var codexThreadID = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

// Resolve the thread in the coordinator's shell, where Codex sets its identity.
// Never choose the newest thread or start an App Server on the owner's behalf.
func currentCodexWakeTarget() (*codexWakeTarget, error) {
	thread := os.Getenv("CODEX_THREAD_ID")
	if !codexThreadID.MatchString(thread) {
		return nil, errors.New("current shell has no Codex thread identity")
	}
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		dir, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		home = filepath.Join(dir, ".codex")
	}
	cli, err := exec.LookPath("codex")
	if err != nil {
		return nil, err
	}
	socket, err := filepath.EvalSymlinks(filepath.Join(home, "app-server-control", "app-server-control.sock"))
	if err != nil {
		return nil, fmt.Errorf("locate local Codex App Server: %w", err)
	}
	t := &codexWakeTarget{cli: cli, thread: thread, socket: socket}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	help, err := exec.CommandContext(ctx, cli, "queue", "--help").Output()
	if err != nil || !strings.Contains(string(help), "--resume") || !strings.Contains(string(help), "--remote") {
		return nil, errors.New("Codex queue with remote resume is unavailable")
	}
	return t, t.checkThread(false)
}

// Check the exact thread on the same Unix socket used for delivery. A saved
// thread on disk can belong to a different App Server.
func (t *codexWakeTarget) checkThread(allowUnloaded bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	d := websocket.Dialer{NetDialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", t.socket)
	}}
	ws, _, err := d.DialContext(ctx, "ws://localhost/", nil)
	if err != nil {
		return fmt.Errorf("connect to local Codex App Server: %w", err)
	}
	defer ws.Close()
	deadline, _ := ctx.Deadline()
	ws.SetReadDeadline(deadline)
	ws.SetWriteDeadline(deadline)
	ws.SetReadLimit(8 << 20)
	call := func(id int, method string, params any) (json.RawMessage, error) {
		if err := ws.WriteJSON(map[string]any{"id": id, "method": method, "params": params}); err != nil {
			return nil, err
		}
		for {
			var reply struct {
				ID     int
				Result json.RawMessage
				Error  json.RawMessage
			}
			if err := ws.ReadJSON(&reply); err != nil {
				return nil, err
			}
			if reply.ID != id {
				continue
			}
			if len(reply.Error) > 0 {
				return nil, fmt.Errorf("Codex rejected %s", method)
			}
			return reply.Result, nil
		}
	}
	if _, err := call(1, "initialize", map[string]any{"clientInfo": map[string]string{"name": "kotel", "version": "1"}}); err != nil {
		return err
	}
	if err := ws.WriteJSON(map[string]any{"method": "initialized"}); err != nil {
		return err
	}
	result, err := call(2, "thread/read", map[string]any{"threadId": t.thread, "includeTurns": false})
	if err != nil {
		return err
	}
	var state struct {
		Thread struct {
			ID     string
			Status struct{ Type string }
		}
	}
	if err := json.Unmarshal(result, &state); err != nil {
		return err
	}
	status := state.Thread.Status.Type
	loaded := status == "active" || status == "idle"
	if state.Thread.ID != t.thread || !(loaded || (allowUnloaded && status == "notLoaded")) {
		return errors.New("this Codex thread is not loaded on the local App Server")
	}
	return nil
}

func (t *codexWakeTarget) notify(project string, after int64) error {
	// The server may unload an idle thread during a long watch. Its identity
	// was verified on this very endpoint when the watch was armed.
	if err := t.checkThread(true); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	msg := fmt.Sprintf("Kotel: a coordinator event is ready. Read wait on the MCP connection for project %q with if_owner=true, after=%d and timeout_seconds=1.", project, after)
	cmd := exec.CommandContext(ctx, t.cli, "queue", "--remote", "unix://"+t.socket, "--thread", t.thread, "--message", msg, "--resume")
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("Codex queue delivery uncertain: %w", err)
	}
	if strings.Contains(strings.ToLower(string(output)), "warning:") {
		return errors.New("Codex queue returned a warning; wake not confirmed")
	}
	return nil
}
