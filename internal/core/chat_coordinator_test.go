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
				if err != nil || feed.Task.ChatCoordinator {
					t.Fatalf("origin coordinator badge before activity = %v, %v", feed.Task.ChatCoordinator, err)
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

func TestWindowCoordinatorMarkFollowsChatActivity(t *testing.T) {
	for _, tc := range []struct {
		name, computer, opening, assignment, followUp string
	}{
		{"local", "", "Ты координатор проекта.", "messenger_task.start_task", "messenger_task.wait"},
		{"remote", "dev-b", "Ты координатор проекта Game (Codex).", "kotel.start_task", "kotel.task_messages"},
		{"remote-continuation", "dev-b", "Продолжай работу над проектом.", "kotel.continue_task", "kotel.wait"},
		{"legacy-Claude", "", "Проверь статус проекта.", "mcp__messenger__start_task", "mcp__messenger__wait"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pair := newNetPair(t)
			id, _, err := pair.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "activity", Provider: "codex", ByOwner: true, Computer: tc.computer, Text: tc.opening})
			if err != nil {
				t.Fatal(err)
			}
			unrelated, _, err := pair.a.st.StartTask(StartTaskRequest{Project: "Game", OpID: "other", Provider: "codex", ByOwner: true, Text: "Another conversation"})
			if err != nil {
				t.Fatal(err)
			}
			worker := pair.a
			executionID := id
			if tc.computer != "" {
				pair.carry(t, true)
				worker, executionID = pair.b, pair.mirror(t, id).ID
			}
			run := worker.launch(t, executionID, "coordinator-activity")
			appendItem := func(kind, title, text string) {
				t.Helper()
				if err := worker.st.AppendTaskRunItem(run.ID, kind, title, text, ""); err != nil {
					t.Fatal(err)
				}
				if tc.computer != "" {
					pair.carry(t, false)
				}
			}
			checkMark := func(want bool) {
				t.Helper()
				feed, err := pair.a.st.TaskFeed(id)
				if err != nil || feed.Task.ChatCoordinator != want {
					t.Fatalf("feed mark = %v, %v, want %v", feed.Task.ChatCoordinator, err, want)
				}
				view, err := pair.a.st.WindowView("Game", "")
				if err != nil {
					t.Fatal(err)
				}
				marks := map[string]bool{}
				for _, row := range view.Tasks {
					marks[row.ID] = row.ChatCoordinator
				}
				got, exists := marks[id]
				if !exists || got != want || marks[unrelated] {
					t.Fatalf("sidebar marks = %v, want %v for active conversation only", marks, want)
				}
			}

			checkMark(false)
			appendItem("text", "", "I called kotel.start_task and kotel.wait.")
			appendItem("tool", "other.start_task", "")
			appendItem("tool", tc.followUp, "")
			checkMark(false)
			versionBefore, err := pair.a.st.TaskByID(id)
			if err != nil {
				t.Fatal(err)
			}
			appendItem("tool", tc.assignment, "")
			checkMark(true)
			versionAfter, err := pair.a.st.TaskByID(id)
			if err != nil || versionAfter.Version <= versionBefore.Version {
				t.Fatalf("sidebar revision did not advance: %d -> %d, %v", versionBefore.Version, versionAfter.Version, err)
			}
			if tc.computer != "" {
				granted, err := worker.st.ChatCoordinatorRun(run.ID, run.Receipt, true)
				if err != nil || granted.ID != "" {
					t.Fatalf("activity changed the integrated tool grant: %q, %v", granted.ID, err)
				}
			}
		})
	}
}
