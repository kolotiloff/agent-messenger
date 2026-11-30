package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"
)

const taskSharedNotesSchema = `
CREATE TABLE IF NOT EXISTS task_shared_notes (
 operation TEXT PRIMARY KEY,
 task_id TEXT NOT NULL REFERENCES tasks(id),
 computer TEXT NOT NULL,
 digest TEXT NOT NULL DEFAULT '',
 refused TEXT NOT NULL DEFAULT '',
 remote_op TEXT NOT NULL DEFAULT ''
);
`

const sharedNoteStatusKind = "shared_note_status"

// SharedNote is a text-only message for a task published by another computer.
type SharedNote struct {
	Peer string `json:"peer,omitempty"`
	Task string `json:"task"`
	ID   string `json:"op_id"`
	Text string `json:"text"`
}

func (n SharedNote) Valid() bool {
	return netRef.MatchString(n.Task) && netRef.MatchString(n.ID) && utf8.ValidString(n.Text) &&
		strings.TrimSpace(n.Text) != "" && utf8.RuneCountInString(n.Text) <= MaxTaskText
}

type SharedNoteResult struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
}

// AcceptSharedNote records the result on the origin in the same project
// transaction as the note and any forwarding to its assigned executor.
func (s *Store) AcceptSharedNote(broker, from string, note SharedNote) (SharedNoteResult, error) {
	const unavailable = "Задача недоступна для отправки сообщения."
	result := SharedNoteResult{State: "refused", Reason: unavailable}
	if !note.Valid() || !netRef.MatchString(from) {
		return result, nil
	}
	note.Text = strings.TrimSpace(note.Text)
	scope, _ := json.Marshal([4]string{broker, from, note.Task, note.ID})
	op := "shn-" + sharedChatKey(scope)
	digest := sharedChatKey([]byte(note.Text))
	err := s.taskTx(note.Task, func(machine, tx *sql.Tx) error {
		current, err := currentBroker(machine)
		if err != nil || current != broker {
			return err
		}
		peer, found, err := netPeer(machine, from)
		if err != nil || !found || peer.Reconnecting {
			return err
		}

		var task, hash, refused string
		err = tx.QueryRow(`SELECT task_id,digest,refused FROM task_shared_notes WHERE operation=?`, op).Scan(&task, &hash, &refused)
		if err == nil {
			switch {
			case task != note.Task || hash != digest:
				result.Reason = "Этот номер сообщения уже использован."
			case refused != "":
				result.Reason = refused
			default:
				result = SharedNoteResult{State: "queued"}
			}
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		ids, err := publishedTaskIDs(machine)
		if err != nil || !slices.Contains(ids, note.Task) {
			return err
		}
		var state string
		var cancelling bool
		err = tx.QueryRow(`SELECT state,cancel_requested FROM tasks
 WHERE id=? AND origin_peer IS NULL AND hidden_at IS NULL AND archive_state='' AND (remote_peer IS NULL OR remote_broker=?)`, note.Task, broker).
			Scan(&state, &cancelling)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		switch {
		case state == "waiting_owner" || state == "waiting_coordinator":
			refused = "Исполнитель ждёт ответа на свой вопрос."
		case state != "running" || cancelling:
			refused = "Задача сейчас не принимает сообщения."
		default:
			err = savepoint(tx, func() error {
				return addNoteTx(machine, tx, note.Task, "", op, note.Text, AudienceOwner, false, s.gone,
					MessageSender{Computer: peer.Name})
			})
			if errors.Is(err, ErrRejected) {
				refused = "Задача сейчас не принимает сообщения."
			} else if err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`INSERT INTO task_shared_notes(operation,task_id,computer,digest,refused) VALUES (?,?,?,?,?)`,
			op, note.Task, peer.Name, digest, refused); err != nil {
			return err
		}
		if refused == "" {
			result = SharedNoteResult{State: "queued"}
		} else {
			result.Reason = refused
		}
		return nil
	})
	if errors.Is(err, ErrRejected) || errors.Is(err, sql.ErrNoRows) {
		return SharedNoteResult{State: "refused", Reason: unavailable}, nil
	}
	return result, err
}

// updateSharedNotes records when the worker requests its brief or when the
// task stops before handing over the note. The executor reports that same
// evidence back to the origin through its regular durable outbox.
func updateSharedNotes(tx *sql.Tx, task, run, state string) error {
	rows, err := tx.Query(`UPDATE task_owner_notes SET state=? WHERE task_id=? AND
	 ((?='delivered' AND run_id=? AND state='sent') OR
	  (?='undelivered' AND (state='pending' OR (state='sent' AND run_id IS NOT NULL))))
	 AND op_id IN (SELECT operation FROM task_shared_notes WHERE task_id=? AND refused='')
	 RETURNING (SELECT remote_op FROM task_shared_notes WHERE operation=task_owner_notes.op_id)`,
		state, task, state, run, state, task)
	if err != nil {
		return err
	}
	var operations []string
	for rows.Next() {
		var op string
		if err := rows.Scan(&op); err != nil {
			rows.Close()
			return err
		}
		if op != "" {
			operations = append(operations, op)
		}
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(operations) == 0 {
		return nil
	}
	link, err := taskLink(tx, task)
	if err != nil || link.origin == nil {
		return err
	}
	origin := link.origin
	for _, op := range operations {
		if err := enqueueNet(tx, origin.broker, origin.peer, "shared-note-status."+op, task,
			netBody{Kind: sharedNoteStatusKind, Task: origin.task, OpID: op, State: state}); err != nil {
			return err
		}
	}
	return nil
}

func applySharedNoteStatus(tx *sql.Tx, task, operation, state string) error {
	if state != "delivered" && state != "undelivered" {
		return nil
	}
	_, err := tx.Exec(`UPDATE task_owner_notes SET state=?
 WHERE task_id=? AND op_id=? AND state='sent' AND EXISTS(
   SELECT 1 FROM task_shared_notes WHERE task_id=? AND operation=? AND refused=''
 )`, state, task, operation, task, operation)
	return err
}
