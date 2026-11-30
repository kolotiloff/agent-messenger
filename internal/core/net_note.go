package core

import (
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// Notes to a worker on another computer (T-149). The note
// travels as a "note" message; that computer keeps it for the mirror task
// like a local note, so the worker reads it when its current run ends. A
// refusal there comes back as note_refused. Only a computer whose version
// reads the message gets one: an older one would drop it.

// netNoteSince is the first build that reads a "note" message.
const netNoteSince = 67

// peerAtLeast says whether a reported version is the given preview build or
// newer. A version this code cannot read is assumed newer; none is older.
func peerAtLeast(version string, build int) bool {
	if version == "" {
		return false
	}
	m := previewBuild.FindStringSubmatch(version)
	if m == nil {
		return true
	}
	n, err := strconv.Atoi(m[1])
	return err == nil && n >= build
}

// noteRemoteTask sends a note to the computer that runs the
// task. The note is kept here too, marked sent, for the window and for a
// repeated call with the same op id.
func noteRemoteTask(machine, tx *sql.Tx, t Task, remote netLink, opID, text, author string, sender MessageSender) error {
	switch {
	case t.CancelRequested:
		return fmt.Errorf("%w: the task is being cancelled", ErrRejected)
	case t.State == "waiting_coordinator":
		return fmt.Errorf("%w: the worker asked you a question; answer it with answer", ErrRejected)
	case t.State == "waiting_owner":
		return fmt.Errorf("%w: the worker asked the owner a question and waits for the answer", ErrRejected)
	case t.State != "running":
		return fmt.Errorf("%w: only a working task takes messages; this one is %s", ErrRejected, t.State)
	}
	broker, err := metaValue(machine, "net_broker")
	if err != nil {
		return err
	}
	peer, found, err := netPeer(machine, remote.peer)
	if err != nil {
		return err
	}
	if broker == "" || broker != remote.broker || !found || peer.Age < 0 || peer.Age > PeerFresh {
		return fmt.Errorf("%w: no contact with the computer that runs this task; the note was not sent", ErrRejected)
	}
	if !peerAtLeast(peer.Version, netNoteSince) {
		return fmt.Errorf("%w: %s runs an older Messenger that does not take notes for its workers; update it", ErrRejected, peer.Name)
	}
	id, err := randomID()
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO task_owner_notes(id,task_id,op_id,text,state,created_at,author,sender_agent,sender_model) VALUES (?,?,?,?,'sent',?,?,?,?)`, "note-"+id[:16], t.ID, opID, text, now(), author, sender.Agent, sender.Model); err != nil {
		return err
	}
	msg := netBody{Kind: "note", Task: t.ID, OpID: opID, Text: text, SenderAgent: sender.Agent, SenderModel: sender.Model, NoteComputer: sender.Computer}
	// Older executors interpret an owner note as a follow-up to a
	// finished task. Send shared notes as coordinator notes on that wire;
	// newer executors recover the actual author from NoteComputer.
	if author == AudienceOwner && sender.Computer == "" {
		msg.By = AudienceOwner
	}
	if err := enqueueTaskMessage(machine, tx, remote, "note."+opID, t.ID, opID, msg); err != nil {
		return err
	}
	if author == AudienceOwner {
		return ownerNoteEvent(tx, t, text, sender.Computer)
	}
	return nil
}

// applyNote keeps another computer's note for the mirror of its
// task, or tells that computer why not.
func applyNote(machine, tx *sql.Tx, from netLink, b netBody) error {
	t, ok, err := mirrorTask(tx, from)
	if err != nil || !ok {
		return err
	}
	computer := clip(strings.Join(strings.Fields(b.NoteComputer), " "), MaxComputerName)
	shared := computer != "" && netRef.MatchString(b.OpID) && strings.HasPrefix(b.OpID, "shn-")
	author := AudienceCoordinator
	if b.By == AudienceOwner || shared {
		author = AudienceOwner
	}
	err = savepoint(tx, func() error {
		if shared && (t.State != "running" || t.CancelRequested || len(b.Attachments) != 0) {
			return fmt.Errorf("%w: the task no longer accepts this message", ErrRejected)
		}
		op := remoteNoteOp(from, b.OpID)
		return withMessageAttachments(tx, t.ID, op, "note", b.Text, b.Attachments, func() error {
			if err := addNoteTx(machine, tx, t.ID, "", op, b.Text, author, true, nil, MessageSender{Agent: b.SenderAgent, Model: b.SenderModel}); err != nil {
				return err
			}
			if !shared {
				return nil
			}
			_, err := tx.Exec(`INSERT INTO task_shared_notes(operation,task_id,computer,remote_op)
 VALUES (?,?,?,?) ON CONFLICT(operation) DO NOTHING`, op, t.ID, computer, b.OpID)
			return err
		})
	})
	if errors.Is(err, ErrRejected) {
		return enqueueNet(tx, from.broker, from.peer, "note-refused."+b.OpID, t.ID, netBody{Kind: "note_refused", Task: from.task, OpID: b.OpID, Reason: refusalText(err)})
	}
	if err != nil || shared || author != AudienceOwner {
		return err
	}
	// Older clients ignore this acknowledgement. A sender offers deletion
	// only once a receiver that supports it has confirmed a queued note.
	var pending bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM task_owner_notes WHERE task_id=? AND op_id=? AND author=? AND state='pending')`, t.ID, remoteNoteOp(from, b.OpID), AudienceOwner).Scan(&pending); err != nil || !pending {
		return err
	}
	return sendNoteState(tx, from, t.ID, b.OpID, "queued_remote")
}

// noteRefused marks the coordinator's note undelivered and tells it why.
func noteRefused(tx *sql.Tx, t Task, name string, b netBody) error {
	if _, err := tx.Exec(`UPDATE task_owner_notes SET state='undelivered' WHERE task_id=? AND op_id=? AND state='sent'`, t.ID, b.OpID); err != nil {
		return err
	}
	return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "note_refused", name+" did not pass your note to the worker: "+clip(b.Reason, 2000), "")
}
