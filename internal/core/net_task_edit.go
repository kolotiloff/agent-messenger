package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

const (
	taskEditRequestKind   = "task_edit_request"
	taskEditResultKind    = "task_edit_result"
	taskEditSharedKey     = "net_task_edits_shared"
	taskEditUnknownReason = "Связь с компьютером-источником потеряна. Результат изменения неизвестен."
)

const taskEditRequestsSchema = `
CREATE TABLE IF NOT EXISTS net_task_edits (
 id TEXT PRIMARY KEY,
 broker TEXT NOT NULL,
 peer TEXT NOT NULL,
 task TEXT NOT NULL,
 body TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending',
 reason TEXT NOT NULL DEFAULT ''
);`

const taskEditReceiptsSchema = `
CREATE TABLE IF NOT EXISTS net_task_edit_receipts (
 broker TEXT NOT NULL,
 peer TEXT NOT NULL,
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 state TEXT NOT NULL,
 reason TEXT NOT NULL,
 PRIMARY KEY(broker,peer,id)
);`

// TaskEdit is an explicit request to the computer that published a task.
type TaskEdit struct {
	ID         string `json:"id"`
	Peer       string `json:"peer"`
	Task       string `json:"task"`
	Action     string `json:"action"`
	FinishedAt string `json:"finished_at,omitempty"`
	Previous   string `json:"previous,omitempty"`
	Title      string `json:"title,omitempty"`
	Version    int64  `json:"version"`
}

type TaskEditStatus struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
}

func (r TaskEdit) valid() bool {
	if !netRef.MatchString(r.ID) || !netRef.MatchString(r.Task) || !netRef.MatchString(r.Peer) || r.Version < 0 {
		return false
	}
	switch r.Action {
	case "rename":
		return r.FinishedAt == "" && validTaskTitle(r.Title) && len(r.Previous) <= 4*MaxTaskTitle
	case "archive", "restore":
		_, err := time.Parse(time.RFC3339Nano, r.FinishedAt)
		return r.Title == "" && r.Previous == "" && err == nil
	default:
		return false
	}
}

// RecordSharedTaskEdits limits inbound edits to tasks this computer published
// in the current network. A peer cannot make a private task editable by ID.
func (s *Store) RecordSharedTaskEdits(broker string, tasks []NetTask) error {
	ids := make([]string, 0, len(tasks))
	for _, t := range tasks {
		if t.Edit != nil {
			ids = append(ids, t.ID)
		}
	}
	raw, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		current, err := currentBroker(tx)
		if err != nil || current != broker {
			return err
		}
		return setMeta(tx, taskEditSharedKey, string(raw))
	})
}

// sharedEditTask looks through the original list, including entries that
// WindowView suppresses because the local computer has an executor mirror.
func sharedEditTask(tx *sql.Tx, peer, id string) (NetTask, error) {
	var raw string
	err := tx.QueryRow(`SELECT tasks FROM net_tasks WHERE peer=?`, peer).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return NetTask{}, nil
	}
	if err != nil {
		return NetTask{}, err
	}
	var tasks []NetTask
	if err := json.Unmarshal([]byte(raw), &tasks); err != nil {
		return NetTask{}, err
	}
	for _, t := range tasks {
		if t.ID == id {
			return t, nil
		}
	}
	return NetTask{}, nil
}

func (s *Store) RequestTaskEdit(r TaskEdit) (TaskEditStatus, error) {
	r.Title = strings.TrimSpace(r.Title)
	if !r.valid() {
		return TaskEditStatus{}, fmt.Errorf("%w: некорректное изменение задачи", ErrRejected)
	}
	body := netBody{Kind: taskEditRequestKind, Task: r.Task, OpID: r.ID, Event: r.Action,
		Title: r.Title, Text: r.Previous, FinishedAt: r.FinishedAt}
	if r.Action == "rename" {
		body.TitleVersion = r.Version
	} else {
		body.ArchiveVersion = r.Version
	}
	raw, err := json.Marshal(r)
	if err != nil {
		return TaskEditStatus{}, err
	}
	var status TaskEditStatus
	err = s.tx(func(tx *sql.Tx) error {
		var previous string
		err := tx.QueryRow(`SELECT body FROM net_task_edits WHERE id=?`, r.ID).
			Scan(&previous)
		if err == nil {
			if previous != string(raw) {
				return fmt.Errorf("%w: этот номер запроса уже использован", ErrRejected)
			}
			status, err = taskEditStatus(tx, r.ID)
			return err
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		broker, err := currentBroker(tx)
		if err != nil {
			return err
		}
		if _, found, err := netPeer(tx, r.Peer); err != nil {
			return err
		} else if broker == "" || !found {
			return fmt.Errorf("%w: компьютер-источник вне текущей сети", ErrRejected)
		}
		t, err := sharedEditTask(tx, r.Peer, r.Task)
		if err != nil {
			return err
		}
		if t.Edit == nil {
			return fmt.Errorf("%w: компьютер-источник не опубликовал поддержку изменения этой задачи", ErrRejected)
		}
		if r.Action == "rename" && (r.Version != t.Edit.Title || r.Previous != t.Title) ||
			r.Action != "rename" && (r.Version != t.Edit.Archive || r.FinishedAt != t.FinishedAt || !finishedTask(t.State) || t.Archived != (r.Action == "restore")) {
			return fmt.Errorf("%w: задача уже изменилась. Откройте меню задачи заново", ErrRejected)
		}
		if _, err := tx.Exec(`INSERT INTO net_task_edits(id,broker,peer,task,body) VALUES (?,?,?,?,?)`,
			r.ID, broker, r.Peer, r.Task, string(raw)); err != nil {
			return err
		}
		status.State = "pending"
		return enqueueNet(tx, broker, r.Peer, taskEditRequestOp(r.ID), r.ID, body)
	})
	return status, err
}

func taskEditRequestOp(id string) string { return "task.edit." + id }

func (s *Store) TaskEditStatus(id string) (TaskEditStatus, error) {
	var result TaskEditStatus
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		result, err = taskEditStatus(tx, id)
		return err
	})
	return result, err
}

func taskEditStatus(tx *sql.Tx, id string) (TaskEditStatus, error) {
	var result TaskEditStatus
	var broker, peer, task string
	err := tx.QueryRow(`SELECT broker,peer,task,state,reason FROM net_task_edits WHERE id=?`, id).
		Scan(&broker, &peer, &task, &result.State, &result.Reason)
	if errors.Is(err, sql.ErrNoRows) {
		return TaskEditStatus{State: "missing"}, nil
	}
	if err != nil || result.State != "pending" {
		return result, err
	}
	current, err := currentBroker(tx)
	if err != nil {
		return result, err
	}
	_, found, err := netPeer(tx, peer)
	if err != nil {
		return result, err
	}
	if current != broker || !found {
		return TaskEditStatus{State: "unknown", Reason: taskEditUnknownReason}, nil
	}
	shared, err := sharedEditTask(tx, peer, task)
	if err == nil && shared.ID != "" && shared.Edit == nil {
		return TaskEditStatus{State: "unknown", Reason: "Компьютер-источник больше не сообщает о поддержке изменений. Результат неизвестен."}, nil
	}
	return result, err
}

func applyTaskEditDelivery(machine *sql.Tx, s *Store, broker string, m NetIncoming, b netBody) error {
	current, err := currentBroker(machine)
	if err != nil || current != broker || !netRef.MatchString(b.OpID) {
		return err
	}
	if b.Kind == taskEditResultKind {
		if b.State != "committed" && b.State != "refused" || len(b.Reason) > 1024 {
			return nil
		}
		_, err := machine.Exec(`UPDATE net_task_edits SET state=?,reason=?
 WHERE id=? AND broker=? AND peer=? AND task=? AND state IN ('pending','unknown')`,
			b.State, b.Reason, b.OpID, broker, m.From, b.Task)
		return err
	}
	if m.OpID != taskEditRequestOp(b.OpID) {
		return nil
	}
	r := TaskEdit{ID: b.OpID, Peer: m.From, Task: b.Task, Action: b.Event, Title: b.Title, Previous: b.Text, FinishedAt: b.FinishedAt, Version: b.TitleVersion}
	if r.Action != "rename" {
		r.Version = b.ArchiveVersion
	}
	if !r.valid() || strings.TrimSpace(r.Title) != r.Title {
		return nil
	}
	peer, found, err := netPeer(machine, m.From)
	if err != nil {
		return err
	}
	result, err := machine.Exec(`INSERT INTO net_applied(broker,sender,op_id,applied_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING`,
		broker, m.From, m.OpID, now())
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n == 0 {
		return err
	}
	if !found || peer.Reconnecting {
		return replyTaskEdit(machine, broker, r, "refused", "Компьютер, отправивший запрос, не в текущем списке подключённых компьютеров.")
	}
	raw, err := metaValue(machine, taskEditSharedKey)
	if err != nil {
		return err
	}
	var shared []string
	if raw != "" {
		if err := json.Unmarshal([]byte(raw), &shared); err != nil {
			return err
		}
	}
	if !slices.Contains(shared, r.Task) {
		return replyTaskEdit(machine, broker, r, "refused", "Компьютер-источник больше не публикует эту задачу.")
	}

	if s.split == nil {
		return commitTaskEdit(machine, broker, r)
	}
	ctx := context.Background()
	project, file, err := taskProjectFile(ctx, machine, r.Task)
	if errors.Is(err, ErrRejected) {
		return replyTaskEdit(machine, broker, r, "refused", "Компьютер-источник больше не публикует эту задачу.")
	}
	if err != nil {
		return err
	}
	db, err := s.split.open(file)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := checkSplitProject(ctx, tx, project); err != nil {
		return err
	}
	if err := commitTaskEdit(tx, broker, r); err != nil {
		return err
	}
	return tx.Commit()
}

func commitTaskEdit(tx *sql.Tx, broker string, r TaskEdit) error {
	var seen bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM net_task_edit_receipts WHERE broker=? AND peer=? AND id=?)`,
		broker, r.Peer, r.ID).Scan(&seen); err != nil || seen {
		return err
	}
	err := savepoint(tx, func() error {
		if r.Action == "rename" {
			return renameTaskTx(tx, r.Task, r.Previous, r.Title, &r.Version)
		}
		return changeTaskArchiveTx(tx, r.Task, r.Action, r.Version, r.FinishedAt)
	})
	state, reason := "committed", ""
	if errors.Is(err, ErrRejected) {
		state, reason = "refused", refusalText(err)
	} else if err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO net_task_edit_receipts(broker,peer,id,task_id,state,reason) VALUES (?,?,?,?,?,?)`,
		broker, r.Peer, r.ID, r.Task, state, reason); err != nil {
		return err
	}
	return replyTaskEdit(tx, broker, r, state, reason)
}

func replyTaskEdit(tx *sql.Tx, broker string, r TaskEdit, state, reason string) error {
	op := "task.edit.result." + broker + "." + r.Peer + "." + r.ID
	return enqueueNet(tx, broker, r.Peer, op, r.Task, netBody{
		Kind: taskEditResultKind, Task: r.Task, OpID: r.ID, State: state, Reason: reason,
	})
}
