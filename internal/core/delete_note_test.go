package core

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

func ownerNoteForTest(t *testing.T, s *Store, task, text string) FeedItem {
	t.Helper()
	feed, err := s.TaskFeed(task)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range feed.Items {
		if item.Kind == "note" && item.Text == text {
			return item
		}
	}
	return FeedItem{}
}

func TestDeleteQueuedOwnerNote(t *testing.T) {
	f := newTaskFixture(t)
	id := f.start(t, "start", "claude", "Initial task")
	r := f.launch(t, id, f.sessionOf(t, id))
	files := []TaskAttachment{{Path: "notes.txt", Data: []byte("fixture")}}
	send := func() error {
		return f.st.AddOwnerMessageWithAttachments(id, "", "note", "Withdraw me", files)
	}
	if err := send(); err != nil {
		t.Fatal(err)
	}
	note := ownerNoteForTest(t, f.st, id, "Withdraw me")
	if note.DeletableNote == "" || note.NoteID != note.DeletableNote || note.State != "pending" {
		t.Fatalf("queued note: %+v", note)
	}
	if len(note.NoteFiles) != 1 || note.NoteFiles[0].Path != files[0].Path || string(note.NoteFiles[0].Data) != "fixture" {
		t.Fatalf("queued note files: %+v", note.NoteFiles)
	}
	another := f.start(t, "different-task", "claude", "Second task")
	if err := f.st.DeleteOwnerNote(another, note.DeletableNote); !errors.Is(err, ErrRejected) {
		t.Fatalf("note was addressed through another task: %v", err)
	}
	for range 2 {
		if err := f.st.DeleteOwnerNote(id, note.DeletableNote); err != nil {
			t.Fatal(err)
		}
	}
	if err := send(); err != nil {
		t.Fatalf("send replay: %v", err)
	}
	files[0].Data = []byte("different file")
	if err := send(); !errors.Is(err, ErrRejected) {
		t.Fatalf("accepted different attachments with the same operation ID: %v", err)
	}
	var text string
	var attachments int
	if err := f.st.db.QueryRow(`SELECT text,(SELECT length(payload) FROM message_attachments WHERE task_id=?) FROM task_owner_notes WHERE id=?`,
		id, note.DeletableNote).Scan(&text, &attachments); err != nil || text != deletedNoteFingerprint("Withdraw me") || attachments != 0 {
		t.Fatalf("stored note after deletion and replay: %q, attachments %d, %v", text, attachments, err)
	}
	if removed := ownerNoteForTest(t, f.st, id, "Withdraw me"); removed.Kind != "" {
		t.Fatalf("deleted note in feed: %+v", removed)
	}
	f.dispose(t, r, DispositionReport, "Complete")
	if _, err := f.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	if task, err := f.st.TaskByID(id); err != nil || task.State != "done" {
		t.Fatalf("withdrawn note caused another turn: %+v, %v", task, err)
	}
}

func TestRemoteNoteDeletionWithoutConfirmationPreservesMessage(t *testing.T) {
	p := newNetPair(t)
	if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Age: 1, Version: "1.0.17-preview.204", Agents: []NetAgent{{Agent: "codex"}}}}); err != nil {
		t.Fatal(err)
	}
	id := p.startRemote(t, "start", "codex", "Initial task")
	p.carry(t, true)
	p.carry(t, false)
	if err := p.a.st.AddOwnerNote(id, "note", "Still visible"); err != nil {
		t.Fatal(err)
	}
	p.carry(t, true)
	p.carry(t, false)
	note := ownerNoteForTest(t, p.a.st, id, "Still visible")
	if err := p.a.st.DeleteOwnerNote(id, note.DeletableNote); err != nil {
		t.Fatal(err)
	}
	out, err := p.a.st.NetPending(testBroker, 10)
	if err != nil || len(out) != 1 {
		t.Fatalf("expected one deletion request, got %d, %v", len(out), err)
	}
	if err := p.a.st.NetDeliveryRefused(out[0]); err != nil {
		t.Fatal(err)
	}
	current := ownerNoteForTest(t, p.a.st, id, "Still visible")
	if current.State != "delete_unknown" || current.DeletableNote != "" {
		t.Fatalf("unconfirmed deletion: %+v", current)
	}
	if err := p.a.st.DeleteOwnerNote(id, note.DeletableNote); !errors.Is(err, ErrRejected) {
		t.Fatalf("allowed reissuing an unconfirmed request: %v", err)
	}
}

func TestDeleteOwnerNoteAcrossComputers(t *testing.T) {
	for _, layout := range []string{"shared", "project"} {
		t.Run(layout, func(t *testing.T) {
			p := newNetPair(t)
			if layout == "project" {
				for _, fixture := range []*taskFixture{&p.a, &p.b} {
					root := filepath.Join(t.TempDir(), "layout")
					if err := StageProjectMigration(context.Background(), fixture.path, root); err != nil {
						t.Fatal(err)
					}
					st, err := openSplitStore(context.Background(), root)
					if err != nil {
						t.Fatal(err)
					}
					t.Cleanup(func() { st.Close() })
					fixture.st = st
				}
			}
			if err := p.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{{ID: "dev-b", Age: 1, Version: "1.0.17-preview.204", Agents: []NetAgent{{Agent: "codex"}}}}); err != nil {
				t.Fatal(err)
			}
			id := p.startRemote(t, "start", "codex", "Initial task")
			p.carry(t, true)
			mirror := p.mirror(t, id)
			p.carry(t, false)
			const session = "019a0000-0000-7000-8000-0000000000b1"
			run := p.b.launch(t, mirror.ID, session)

			send := func(op, message string) {
				t.Helper()
				if err := p.a.st.AddOwnerNote(id, op, message); err != nil {
					t.Fatal(err)
				}
				note := ownerNoteForTest(t, p.a.st, id, message)
				if note.State != "sent" || note.DeletableNote != "" {
					t.Fatalf("enabled deletion before executor confirmed the note: %+v", note)
				}
			}
			send("first", "Withdraw me")
			send("second", "Too late")
			p.carry(t, true)
			if note := ownerNoteForTest(t, p.b.st, mirror.ID, "Withdraw me"); note.State != "pending" || note.DeletableNote != "" || note.NoteID != "" {
				t.Fatalf("executor can delete sender's note: %+v", note)
			}
			p.carry(t, false)
			first := ownerNoteForTest(t, p.a.st, id, "Withdraw me")
			second := ownerNoteForTest(t, p.a.st, id, "Too late")
			if first.DeletableNote == "" || second.DeletableNote == "" {
				t.Fatalf("confirmed queued notes: %+v, %+v", first, second)
			}
			if err := p.a.st.DeleteOwnerNote(id, first.DeletableNote); err != nil {
				t.Fatal(err)
			}
			if note := ownerNoteForTest(t, p.a.st, id, "Withdraw me"); note.State != "deleting" || note.DeletableNote != "" || note.NoteID != first.DeletableNote {
				t.Fatalf("note vanished before confirmation: %+v", note)
			}
			p.carry(t, true)
			p.carry(t, false)
			if note := ownerNoteForTest(t, p.a.st, id, "Withdraw me"); note.Kind != "" {
				t.Fatalf("note visible after confirmation: %+v", note)
			}
			if err := p.a.st.DeleteOwnerNote(id, second.DeletableNote); err != nil {
				t.Fatal(err)
			}
			// Let the worker claim the second note before it gets the request.
			worker := p.b
			if worker.st.split != nil {
				var err error
				worker.st, err = worker.st.storeForRun(run.ID)
				if err != nil {
					t.Fatal(err)
				}
			}
			worker.dispose(t, run, DispositionReport, "Complete")
			if _, err := p.b.st.FinishTaskRun(run.ID, cleanExit); err != nil {
				t.Fatal(err)
			}
			p.carry(t, true)
			p.carry(t, false)
			if note := ownerNoteForTest(t, p.a.st, id, "Too late"); note.State != "delete_refused" || note.DeletableNote != "" {
				t.Fatalf("late request did not retain the note: %+v", note)
			}
			next := p.b.launch(t, mirror.ID, session)
			brief, err := worker.st.ReadTask(next.ID, next.Receipt, false)
			if err != nil || brief.OwnerNotes != "Too late" {
				t.Fatalf("worker received %q, %v", brief.OwnerNotes, err)
			}
		})
	}
}
