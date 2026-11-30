package core

import (
	"errors"
	"path/filepath"
	"testing"
)

func TestClaimSteerNoteAfterStoreClose(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "store.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	if id, _, err := store.ClaimSteerNote("finished-run"); err == nil || id != "" {
		t.Fatalf("claim after close: %q %v", id, err)
	}
}

func TestSteerRemoteOwnerNoteOnce(t *testing.T) {
	p := newNetPair(t)
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Age: 1, Version: "1.0.18-preview.220", Agents: []NetAgent{{Agent: "codex"}}}}); err != nil {
		t.Fatal(err)
	}
	agents, err := p.b.st.ComputerAgents()
	if err != nil {
		t.Fatal(err)
	}
	for _, agent := range agents {
		if agent.Provider == "codex" {
			if err := p.b.st.SetComputerAgent(agent.Provider, agent.CLI, agent.Environment, "worker"); err != nil {
				t.Fatal(err)
			}
		}
	}
	task := p.startRemote(t, "start", "codex", "Initial work")
	p.carry(t, true)
	mirror := p.mirror(t, task)
	p.carry(t, false)
	run := p.b.launch(t, mirror.ID, "019a0000-0000-7000-8000-0000000000b1")
	if err := p.a.st.AddOwnerNote(task, "redirect", "Use blue"); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	p.carry(t, false)
	note := ownerNoteForTest(t, p.a.st, task, "Use blue")
	for range 2 {
		if err := p.a.st.SteerOwnerNote(task, note.NoteID); err != nil {
			t.Fatal(err)
		}
	}
	if err := p.a.st.DeleteOwnerNote(task, note.NoteID); !errors.Is(err, ErrRejected) {
		t.Fatalf("recall during steer: %v", err)
	}
	p.carry(t, true)
	id, text, err := p.b.st.ClaimSteerNote(run.ID)
	if err != nil || id == "" || text != "Use blue" {
		t.Fatalf("claim: %q %q %v", id, text, err)
	}
	if duplicate, _, err := p.b.st.ClaimSteerNote(run.ID); err != nil || duplicate != "" {
		t.Fatalf("steer repeated: %q %v", duplicate, err)
	}
	p.carry(t, false)
	if state := ownerNoteForTest(t, p.a.st, task, text).State; state != "steer_requested" {
		t.Fatalf("unconfirmed steer: %s", state)
	}
	if err := p.b.st.ConfirmSteerNote(run.ID, id); err != nil {
		t.Fatal(err)
	}
	p.carry(t, false)
	if state := ownerNoteForTest(t, p.a.st, task, text).State; state != "steered" {
		t.Fatalf("confirmed steer: %s", state)
	}
	brief, err := p.b.st.ReadTask(run.ID, run.Receipt, false)
	if err != nil || brief.OwnerNotes != "" {
		t.Fatalf("steered note also reached the task tool: %q %v", brief.OwnerNotes, err)
	}
}
