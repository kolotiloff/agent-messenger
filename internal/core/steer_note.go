package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
)

const (
	steerNoteRequest = "note_steer"
	steerNoteSince   = 220
)

var errSteerUnavailable = fmt.Errorf("%w: Сейчас это сообщение нельзя передать в текущий ход", ErrRejected)

func (s *Store) SteerOwnerNote(task, note string) error {
	return s.taskTx(task, func(machine, tx *sql.Tx) error {
		link, err := taskLink(tx, task)
		if err != nil {
			return err
		}
		if link.origin != nil {
			return errSteerUnavailable
		}
		var op, state string
		err = tx.QueryRow(`SELECT op_id,state FROM task_owner_notes WHERE task_id=? AND id=? AND author=?
 AND NOT EXISTS(SELECT 1 FROM task_shared_notes WHERE operation=task_owner_notes.op_id)
 AND NOT EXISTS(SELECT 1 FROM message_attachments WHERE op_id=task_owner_notes.op_id)`, task, note, AudienceOwner).Scan(&op, &state)
		if errors.Is(err, sql.ErrNoRows) {
			return errSteerUnavailable
		}
		if err != nil {
			return err
		}
		if state == "steer_requested" || state == "steer_inflight" || state == "steer_unknown" || state == "steered" {
			return nil
		}
		if link.remote == nil {
			return requestLocalSteer(tx, task, op)
		}
		remote, err := remoteComputer(machine, tx, task, *link.remote)
		if err != nil {
			return err
		}
		if state != "queued_remote" || remote.Lost || !remote.CanSteerNotes {
			return errSteerUnavailable
		}
		if err := enqueueNet(tx, link.remote.broker, link.remote.peer, steerNoteRequest+"."+task+"."+op, task,
			netBody{Kind: steerNoteRequest, Task: task, OpID: op}); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE task_owner_notes SET state='steer_requested' WHERE id=?`, note)
		return err
	})
}

func requestLocalSteer(tx *sql.Tx, task, op string) error {
	result, err := tx.Exec(`UPDATE task_owner_notes SET state='steer_requested',
 run_id=(SELECT id FROM task_runs WHERE task_id=task_owner_notes.task_id AND state='running' AND identity_bound=1 ORDER BY ordinal DESC LIMIT 1)
 WHERE task_id=? AND op_id=? AND author=? AND state='pending'
 AND NOT EXISTS(SELECT 1 FROM task_shared_notes WHERE operation=task_owner_notes.op_id)
 AND NOT EXISTS(SELECT 1 FROM message_attachments WHERE op_id=task_owner_notes.op_id)
 AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND provider='codex' AND profile='worker' AND state='running' AND cancel_requested=0)
 AND EXISTS(SELECT 1 FROM task_runs WHERE task_id=? AND state='running' AND identity_bound=1)`,
		task, op, AudienceOwner, task, task)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return errSteerUnavailable
	}
	return err
}

// IsNetSteerRequest identifies a committed inbox message that can wake a
// live worker. ClaimSteerNote still checks the receipt and run identity.
func IsNetSteerRequest(raw []byte) bool {
	var body struct {
		Kind string `json:"kind"`
	}
	return json.Unmarshal(raw, &body) == nil && body.Kind == steerNoteRequest
}

func applyNoteSteer(tx *sql.Tx, from netLink, b netBody) error {
	if b.OpID == "" || len(b.OpID) > 128 {
		return nil
	}
	t, ok, err := mirrorTask(tx, from)
	if err != nil || !ok {
		return err
	}
	op, err := receivedNoteOp(tx, t.ID, b.OpID)
	if err != nil {
		return err
	}
	if err := requestLocalSteer(tx, t.ID, op); !errors.Is(err, ErrRejected) {
		return err
	}
	return sendNoteState(tx, from, t.ID, b.OpID, "steer_deferred")
}

// ClaimSteerNote records the uncertain outcome before the transport writes.
// Only a correlated provider item can mark this operation as delivered.
func (s *Store) ClaimSteerNote(run string) (id, text string, err error) {
	project, err := s.storeForRun(run)
	if err != nil {
		return "", "", err
	}
	var pending bool
	err = project.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM task_owner_notes WHERE run_id=? AND state='steer_requested')`, run).Scan(&pending)
	if err != nil || !pending {
		return "", "", err
	}
	err = project.tx(func(tx *sql.Tx) error {
		err := tx.QueryRow(`SELECT n.id,n.text FROM task_owner_notes n
 JOIN task_runs r ON r.task_id=n.task_id JOIN tasks t ON t.id=r.task_id
 WHERE r.id=? AND r.state='running' AND r.identity_bound=1 AND t.cancel_requested=0 AND n.run_id=r.id AND n.state='steer_requested'
 ORDER BY n.created_at,n.rowid LIMIT 1`, run).Scan(&id, &text)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE task_owner_notes SET state='steer_inflight' WHERE id=?`, id)
		return err
	})
	return
}

func (s *Store) ConfirmSteerNote(run, id string) error {
	project, err := s.storeForRun(run)
	if err != nil {
		return err
	}
	return project.tx(func(tx *sql.Tx) error {
		var task, op string
		err := tx.QueryRow(`UPDATE task_owner_notes SET state='steered' WHERE id=? AND run_id=? AND state='steer_inflight'
 RETURNING task_id,op_id`, id, run).Scan(&task, &op)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		return reportSteerState(tx, task, op, "steered")
	})
}

func reportSteerState(tx *sql.Tx, task, op, state string) error {
	original := originalNoteOp(op)
	if original == "" {
		return nil
	}
	link, err := taskLink(tx, task)
	if err != nil || link.origin == nil {
		return err
	}
	return sendNoteState(tx, *link.origin, task, original, state)
}

// A requested note was never written and can be queued for the next run.
// Once claimed, a note needs positive confirmation and cannot be replayed.
func closeRunSteers(tx *sql.Tx, task, run string) error {
	if _, err := tx.Exec(`UPDATE task_owner_notes SET state='pending',run_id=NULL WHERE run_id=? AND state='steer_requested'`, run); err != nil {
		return err
	}
	rows, err := tx.Query(`UPDATE task_owner_notes SET state='steer_unknown' WHERE run_id=? AND state='steer_inflight' RETURNING op_id`, run)
	if err != nil {
		return err
	}
	var ops []string
	for rows.Next() {
		var op string
		if err := rows.Scan(&op); err != nil {
			rows.Close()
			return err
		}
		ops = append(ops, op)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, op := range ops {
		if err := reportSteerState(tx, task, op, "steer_unknown"); err != nil {
			return err
		}
	}
	return nil
}
