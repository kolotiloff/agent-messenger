package core

import (
	"errors"
	"testing"
)

func TestChatCoordinatorRequiresOwnerDirective(t *testing.T) {
	pair := newNetPair(t)
	if _, _, err := pair.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "legacy-peer", Provider: "codex", ByOwner: true, Computer: "dev-b", Text: "Ты координатор проекта."}); !errors.Is(err, ErrRejected) {
		t.Fatalf("legacy peer accepted a coordinator chat: %v", err)
	}
	if err := pair.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Name: "Ноутбук", Age: 1, Version: "1.0.17-preview.184", Agents: []NetAgent{{Agent: "codex"}}}}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name  string
		text  string
		owner bool
		peer  string
		want  bool
	}{
		{"local-owner", "  ТЫ КООРДИНАТОР, передай задачу. ", true, "", true},
		{"quoted", "«Ты координатор»", true, "", false},
		{"question", "Ты координатор?", true, "", false},
		{"different-role", "Ты координаторский помощник", true, "", false},
		{"project-role", "Ты координатор проекта. Проверь статус.", true, "", true},
		{"delegated", "Ты координатор", false, "", false},
		{"remote-delegated", "Ты координатор", false, "dev-b", false},
		{"remote-owner", "Ты координатор проекта. Проверь статус.", true, "dev-b", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := pair.a
			id, _, err := f.st.StartTask(StartTaskRequest{Project: "Game", OpID: tc.name, Provider: "codex", ByOwner: tc.owner, Computer: tc.peer, Text: tc.text})
			if err != nil {
				t.Fatal(err)
			}
			if tc.peer != "" {
				feed, err := pair.a.st.TaskFeed(id)
				if err != nil || feed.Task.ChatCoordinator != tc.want {
					t.Fatalf("origin coordinator badge = %v, %v", feed.Task.ChatCoordinator, err)
				}
				pair.carry(t, true)
				id, f = pair.mirror(t, id).ID, pair.b
			}
			run := f.launch(t, id, "fixture-session-"+tc.name)
			got, err := f.st.ChatCoordinatorRun(run.ID, run.Receipt, true)
			if err != nil || (got.ID == id) != tc.want {
				t.Fatalf("grant = %q, %v, want %v for %q", got.ID, err, tc.want, id)
			}
			got, err = f.st.ChatCoordinatorRun(run.ID, "other-receipt", true)
			if err != nil || got.ID != "" {
				t.Fatalf("invalid receipt: %q, %v", got.ID, err)
			}
		})
	}
}

func TestChatCoordinatorGrantSurvivesContinuation(t *testing.T) {
	for _, timing := range []string{"queued note", "new turn"} {
		t.Run(timing, func(t *testing.T) {
			f := newTaskFixture(t)
			id, _, err := f.st.StartTask(StartTaskRequest{Project: "Game", OpID: "first", Provider: "codex", ByOwner: true, Text: "Обычный чат"})
			if err != nil {
				t.Fatal(err)
			}
			const session = "fixture-session"
			run := f.launch(t, id, session)
			promote := func() {
				t.Helper()
				if err := f.st.AddOwnerNote(id, "grant", "Теперь ты координатор!"); err != nil {
					t.Fatal(err)
				}
			}
			if timing == "queued note" {
				promote()
			}
			got, err := f.st.ChatCoordinatorRun(run.ID, run.Receipt, true)
			if err != nil || got.ID != "" {
				t.Fatalf("unexpected grant during the current turn: %q, %v", got.ID, err)
			}
			f.dispose(t, run, DispositionReport, "First reply")
			if _, err := f.st.FinishTaskRun(run.ID, cleanExit); err != nil {
				t.Fatal(err)
			}
			if timing == "new turn" {
				promote()
			}
			next := f.launch(t, id, session)
			got, err = f.st.ChatCoordinatorRun(next.ID, next.Receipt, true)
			if err != nil || got.ID != id || f.sessionOf(t, id) != session {
				t.Fatalf("continuation lost its grant or session: %q, %v", got.ID, err)
			}
			got, err = f.st.ChatCoordinatorRun(run.ID, run.Receipt, true)
			if err != nil || got.ID != "" {
				t.Fatalf("finished run kept its grant: %q, %v", got.ID, err)
			}
		})
	}
}
