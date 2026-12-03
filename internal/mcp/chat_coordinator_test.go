package mcp

import (
	"context"
	"io"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

func TestChatCoordinatorReceivesRemoteReport(t *testing.T) {
	for _, layout := range []string{"legacy", "split", "remote-legacy", "remote-split"} {
		t.Run(layout, func(t *testing.T) {
			root := t.TempDir()
			path := filepath.Join(root, "queue.sqlite")
			origin := newCoordinatorStoreAt(t, root)
			if layout == "split" || layout == "remote-split" {
				if err := core.ActivateProjectStorage(context.Background(), path); err != nil {
					t.Fatal(err)
				}
				var err error
				origin, err = core.Open(path)
				if err != nil {
					t.Fatal(err)
				}
				defer origin.Close()
			}
			worker := newCoordinatorStore(t)
			const broker = "brk-00000000000000aa"
			if err := origin.SetNetwork(broker, "host", []core.NetPeer{{ID: "dev-b", Name: "Runner", Age: 1, Agents: []core.NetAgent{{Agent: "codex"}}}}); err != nil {
				t.Fatal(err)
			}
			if err := worker.SetNetwork(broker, "dev-b", []core.NetPeer{{ID: "host", Name: "Origin", Host: true, Age: 1}}); err != nil {
				t.Fatal(err)
			}
			var seq int64
			carry := func(from, to *core.Store, sender, recipient string) {
				t.Helper()
				pending, err := from.NetPending(broker, 100)
				if err != nil {
					t.Fatal(err)
				}
				count := 0
				for _, m := range pending {
					if m.To != recipient {
						continue
					}
					count++
					seq++
					if err := to.ApplyNet(broker, core.NetIncoming{Seq: seq, From: sender, OpID: m.OpID, Body: m.Body}); err != nil {
						t.Fatal(err)
					}
					if err := from.NetDeliverySent(m); err != nil {
						t.Fatal(err)
					}
				}
				if count == 0 {
					t.Fatalf("no delivery from %s to %s", sender, recipient)
				}
			}

			request := core.StartTaskRequest{Project: "Game", OpID: "direct", Provider: "codex", ByOwner: true, Text: "Ты координатор проекта. Поручи проверку Runner."}
			requester := origin
			if layout == "remote-legacy" || layout == "remote-split" {
				requester = newCoordinatorStore(t)
				request.Computer = "host"
				if err := requester.SetNetwork(broker, "owner-computer", []core.NetPeer{{ID: "host", Name: "Origin", Host: true, Age: 1, Version: "1.0.17-preview.184", Agents: []core.NetAgent{{Agent: "codex"}}}}); err != nil {
					t.Fatal(err)
				}
			}
			requestID, _, err := requester.StartTask(request)
			if err != nil {
				t.Fatal(err)
			}
			id := requestID
			if requester != origin {
				carry(requester, origin, "owner-computer", "host")
				mirrors, err := origin.Tasks("Game", 10)
				if err != nil || len(mirrors) != 1 || !mirrors[0].FromNetwork {
					t.Fatalf("remote coordinator chat: %+v, %v", mirrors, err)
				}
				id = mirrors[0].ID
				carry(origin, requester, "host", "owner-computer")
			}
			var standalone *coordClient
			var standaloneChat string
			if requester != origin {
				standalone = startCoordinator(t, requester, "Game")
				if msg, ok := standalone.tool("wait", map[string]any{"after": 0, "timeout_seconds": 1}, nil); !ok {
					t.Fatalf("standalone wait: %s", msg)
				}
				standaloneChat, err = requester.CoordinatorChat("Game")
				if err != nil || standaloneChat == "" {
					t.Fatalf("missing standalone coordinator: %v", err)
				}
			}
			intents, err := origin.NextTaskRunIntents(10)
			if err != nil || len(intents) != 1 {
				t.Fatalf("intents = %v, %v", intents, err)
			}
			run, _, err := origin.BeginTaskRun(intents[0], "res")
			if err != nil {
				t.Fatal(err)
			}
			workerPath, err := origin.WorkerTaskDatabase(path, id)
			if err != nil {
				t.Fatal(err)
			}
			client := startCoordinatorClient(t, func(in io.Reader, out io.Writer) error {
				return serveTaskRun(workerPath, run.ID, run.Receipt, path, in, out)
			})
			client.send(99, "initialize", map[string]any{"protocolVersion": "2025-06-18"})
			handshake, _ := client.expect(99, 5*time.Second)
			instructions := handshake["result"].(map[string]any)["instructions"].(string)
			if !strings.Contains(instructions, "team- id") || !strings.Contains(instructions, "approve each task") {
				t.Fatal("opted-in chat instructions omit team routing or receiver approval")
			}
			client.send(100, "tools/list", nil)
			frame, _ := client.expect(100, 5*time.Second)
			var names []string
			for _, tool := range frame["result"].(map[string]any)["tools"].([]any) {
				names = append(names, tool.(map[string]any)["name"].(string))
			}
			if !slices.Contains(names, "start_task") || !slices.Contains(names, "read_task") || slices.Contains(names, "update_messenger") {
				t.Fatalf("chat tools = %v", names)
			}
			if _, ok := client.tool("list_agents", nil, nil); ok {
				t.Fatal("coordination was available before identity binding")
			}
			if err := origin.RecordTaskRunProcess(run.ID, platform.Observation{PID: 9, PGID: 9, StartToken: "s", BootID: "b"}); err != nil {
				t.Fatal(err)
			}
			if err := origin.BindTaskSession(run.ID, "019a0000-0000-7000-8000-000000000001"); err != nil {
				t.Fatal(err)
			}
			var brief core.TaskBrief
			if msg, ok := client.tool("read_task", nil, &brief); !ok || brief.TaskID != id {
				t.Fatalf("read_task: %s", msg)
			}
			var before waitResult
			if msg, ok := client.tool("tasks", nil, &before); !ok {
				t.Fatalf("tasks: %s", msg)
			}
			var assignment struct {
				TaskID string `json:"task_id"`
			}
			if msg, ok := client.tool("start_task", map[string]any{"op_id": "delegate", "agent": "codex", "computer": "dev-b", "text": "Check the fixture."}, &assignment); !ok {
				t.Fatalf("start_task: %s", msg)
			}
			carry(origin, worker, "host", "dev-b")
			mirrors, err := worker.Tasks("Game", 10)
			if err != nil || len(mirrors) != 1 || !mirrors[0].FromNetwork {
				t.Fatalf("remote assignment: %+v, %v", mirrors, err)
			}
			finishRun(t, worker, mirrors[0].ID, core.DispositionReport, "Remote fixture passed.")
			carry(worker, origin, "dev-b", "host")
			var reply waitResult
			if msg, ok := client.tool("wait", map[string]any{"after": before.Cursor, "timeout_seconds": 1}, &reply); !ok {
				t.Fatalf("wait: %s", msg)
			}
			if !slices.ContainsFunc(reply.Events, func(e core.TaskEvent) bool {
				return e.TaskID == assignment.TaskID && e.Kind == "report" && e.Text == "Remote fixture passed."
			}) {
				t.Fatalf("report was not delivered to the original chat: %+v", reply.Events)
			}
			if standalone != nil {
				if active, err := requester.CoordinatorChat("Game"); err != nil || active != standaloneChat {
					t.Fatalf("the remote chat replaced the standalone coordinator: %v", err)
				}
				var localReply waitResult
				if msg, ok := standalone.tool("wait", map[string]any{"after": 0, "timeout_seconds": 1}, &localReply); !ok {
					t.Fatalf("standalone wait after remote report: %s", msg)
				}
				if slices.ContainsFunc(localReply.Events, func(e core.TaskEvent) bool {
					return e.TaskID == assignment.TaskID || e.Text == "Remote fixture passed."
				}) {
					t.Fatal("the worker report was forwarded to the other computer's coordinator")
				}
			}
			if msg, ok := client.tool("report", map[string]any{"text": "Runner verified the fixture."}, nil); !ok {
				t.Fatalf("owner report: %s", msg)
			}
			if _, ok := client.tool("list_agents", nil, nil); ok {
				t.Fatal("coordination remained available after reporting")
			}
			if _, err := origin.FinishTaskRun(run.ID, core.RunEvidence{ExitObserved: true, GroupEmpty: true, ProviderOK: true}); err != nil {
				t.Fatal(err)
			}
			if requester != origin {
				carry(origin, requester, "host", "owner-computer")
			}
			events, _, err := requester.TaskEvents("Game", core.AudienceOwner, 0, 20)
			if err != nil || !slices.ContainsFunc(events, func(e core.TaskEvent) bool {
				return e.TaskID == requestID && e.Kind == "report" && e.Text == "Runner verified the fixture."
			}) {
				t.Fatalf("owner did not see the result in the direct task: %+v, %v", events, err)
			}
		})
	}
}

func TestExternalCoordinatorKeepsItsReportAndWorkerPermissions(t *testing.T) {
	root := t.TempDir()
	store := newCoordinatorStoreAt(t, root)
	path := filepath.Join(root, "queue.sqlite")
	coordinator := startCoordinator(t, store, "Game")
	coordinator.send(99, "initialize", map[string]any{
		"protocolVersion": "2024-11-05",
		"clientInfo":      map[string]any{"name": "claude-code", "version": "fixture"},
		"capabilities":    map[string]any{},
	})
	initialized, _ := coordinator.expect(99, 5*time.Second)
	if initialized["result"] == nil {
		t.Fatalf("external coordinator initialize: %v", initialized)
	}
	var before waitResult
	if msg, ok := coordinator.tool("tasks", nil, &before); !ok {
		t.Fatalf("tasks: %s", msg)
	}
	var assignment struct {
		TaskID string `json:"task_id"`
	}
	if msg, ok := coordinator.tool("start_task", map[string]any{
		"op_id": "external", "agent": "codex", "text": "Ты координатор. Проверь результат.",
	}, &assignment); !ok {
		t.Fatalf("start_task: %s", msg)
	}
	intents, err := store.NextTaskRunIntents(10)
	if err != nil || len(intents) != 1 {
		t.Fatalf("intents = %v, %v", intents, err)
	}
	run, _, err := store.BeginTaskRun(intents[0], "res")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.RecordTaskRunProcess(run.ID, platform.Observation{PID: 9, PGID: 9, StartToken: "s", BootID: "b"}); err != nil {
		t.Fatal(err)
	}
	if err := store.BindTaskSession(run.ID, "019a0000-0000-7000-8000-000000000002"); err != nil {
		t.Fatal(err)
	}
	worker := startCoordinatorClient(t, func(in io.Reader, out io.Writer) error {
		return serveTaskRun(path, run.ID, run.Receipt, path, in, out)
	})
	worker.send(100, "tools/list", nil)
	frame, _ := worker.expect(100, 5*time.Second)
	for _, tool := range frame["result"].(map[string]any)["tools"].([]any) {
		if tool.(map[string]any)["name"] == "start_task" {
			t.Fatal("an assigned worker advertised coordinator tools")
		}
	}
	if _, ok := worker.tool("start_task", map[string]any{"op_id": "unexpected", "agent": "codex", "text": "Unexpected child."}, nil); ok {
		t.Fatal("an assigned worker could coordinate")
	}
	if msg, ok := worker.tool("read_task", nil, nil); !ok {
		t.Fatalf("read_task: %s", msg)
	}
	if msg, ok := worker.tool("report", map[string]any{"text": "Fixture passed."}, nil); !ok {
		t.Fatalf("report: %s", msg)
	}
	if _, err := store.FinishTaskRun(run.ID, core.RunEvidence{ExitObserved: true, GroupEmpty: true, ProviderOK: true}); err != nil {
		t.Fatal(err)
	}
	var reply waitResult
	if msg, ok := coordinator.tool("wait", map[string]any{"after": before.Cursor, "timeout_seconds": 1}, &reply); !ok {
		t.Fatalf("wait: %s", msg)
	}
	if !slices.ContainsFunc(reply.Events, func(e core.TaskEvent) bool {
		return e.TaskID == assignment.TaskID && e.Kind == "report" && e.Text == "Fixture passed."
	}) {
		t.Fatalf("external coordinator did not receive its report: %+v", reply.Events)
	}
}
