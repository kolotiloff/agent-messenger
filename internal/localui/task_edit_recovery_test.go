package localui

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

type taskEditOps interface {
	RequestTaskEdit(core.TaskEdit) (core.TaskEditStatus, error)
	TaskEditStatus(string) (core.TaskEditStatus, error)
	TaskEditNotices() ([]core.TaskEditNotice, error)
	AcknowledgeTaskEdit(string, string) error
}

type taskEditClient struct {
	control.Handler
	taskEditOps
}

func TestTaskEditRecoveryOnNewPort(t *testing.T) {
	// Keep the Unix socket path within the macOS limit.
	root, err := os.MkdirTemp("", "am-edit-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(root) })
	database := filepath.Join(root, "fixture.sqlite")
	store, err := core.Open(database)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.SetNetwork("broker", "observer", []core.NetPeer{{ID: "origin", Name: "Origin"}}); err != nil {
		t.Fatal(err)
	}
	if err := store.SetNetTasks([]core.NetPeerTasks{{Peer: "origin", Tasks: []core.NetTask{{
		ID: "task", Project: "Game", Title: "Original title", Edit: &broker.TaskEditRevision{},
	}}}}); err != nil {
		t.Fatal(err)
	}
	startClient := func(store *core.Store) net.Listener {
		t.Helper()
		listener, err := control.Listen(root)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { listener.Close() })
		go control.Serve(listener, taskEditClient{taskEditOps: store})
		return listener
	}
	listener := startClient(store)

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	first, closeFirst := startTaskEditWindow(t, ctx, root)
	conn, err := net.DialTimeout("tcp4", first.Host, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := conn.SetWriteDeadline(time.Now().Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	edit := core.TaskEdit{ID: "edit", Peer: "origin", Task: "task", Action: "rename", Previous: "Original title", Title: "Renamed"}
	if err := taskEditWindowRequest(t, first, "/api/task-metadata-submit", edit).Write(conn); err != nil {
		t.Fatal(err)
	}
	// Wait for SQLite while leaving the HTTP response unread.
	deadline := time.Now().Add(3 * time.Second)
	for {
		status, err := store.TaskEditStatus(edit.ID)
		if err != nil {
			t.Fatal(err)
		}
		if status.State == "pending" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("edit did not reach SQLite: %+v", status)
		}
		time.Sleep(10 * time.Millisecond)
	}
	conn.Close()
	second, _ := startTaskEditWindow(t, ctx, root)
	if first.Host == second.Host {
		t.Fatal("both windows use the same origin")
	}
	closeFirst()
	listener.Close()
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	resumed, err := core.Open(database)
	if err != nil {
		t.Fatal(err)
	}
	defer resumed.Close()
	startClient(resumed)

	notices := func(want string) {
		t.Helper()
		var got []core.TaskEditNotice
		callTaskEditWindow(t, second, "/api/task-metadata-notices", struct{}{}, &got)
		if want == "" {
			if len(got) != 0 {
				t.Fatalf("expected no notices: %+v", got)
			}
		} else if len(got) != 1 || got[0].ID != edit.ID || got[0].State != want || got[0].Title != edit.Previous {
			t.Fatalf("expected notice %s in reopened window: %+v", want, got)
		}
	}
	notices("pending")
	if err := resumed.ApplyNet("broker", core.NetIncoming{Seq: 1, From: "origin", OpID: "result.edit", Body: json.RawMessage(
		`{"kind":"task_edit_result","task":"task","op_id":"edit","state":"committed"}`,
	)}); err != nil {
		t.Fatal(err)
	}
	notices("committed")
	callTaskEditWindow(t, second, "/api/task-metadata-ack", map[string]string{"id": edit.ID, "state": "committed"}, nil)
	notices("")
	var legacy core.TaskEditStatus
	callTaskEditWindow(t, second, "/api/task-metadata-status", map[string]string{"id": edit.ID}, &legacy)
	if legacy.State != "committed" {
		t.Fatalf("legacy lookup lost the recorded result: %+v", legacy)
	}
	messages, err := resumed.NetPending("broker", 10)
	if err != nil || len(messages) != 1 || messages[0].OpID != "task.edit."+edit.ID {
		t.Fatalf("expected the original request only: %+v, %v", messages, err)
	}
}

func startTaskEditWindow(t *testing.T, ctx context.Context, root string) (*url.URL, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithCancel(ctx)
	t.Cleanup(cancel)
	in, out := io.Pipe()
	go func() { out.CloseWithError(Run(ctx, root, 0, out)) }()
	line, err := bufio.NewReader(in).ReadString('\n')
	in.Close()
	if err != nil {
		t.Fatal(err)
	}
	address, err := url.Parse(strings.TrimSpace(line))
	if err != nil {
		t.Fatal(err)
	}
	return address, cancel
}

func taskEditWindowRequest(t *testing.T, window *url.URL, route string, body any) *http.Request {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	origin := window.Scheme + "://" + window.Host
	req, err := http.NewRequest(http.MethodPost, origin+route, strings.NewReader(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Origin", origin)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+window.Fragment)
	return req
}

func callTaskEditWindow(t *testing.T, window *url.URL, route string, body, result any) {
	t.Helper()
	client := http.Client{Timeout: 3 * time.Second}
	reply, err := client.Do(taskEditWindowRequest(t, window, route, body))
	if err != nil {
		t.Fatal(err)
	}
	defer reply.Body.Close()
	var payload struct {
		OK     bool
		Result json.RawMessage
	}
	if err := json.NewDecoder(reply.Body).Decode(&payload); err != nil || reply.StatusCode != http.StatusOK || !payload.OK {
		t.Fatalf("%s: expected a successful window response, got status %d, decode error %v", route, reply.StatusCode, err)
	}
	if result != nil {
		if err := json.Unmarshal(payload.Result, result); err != nil {
			t.Fatal(err)
		}
	}
}
