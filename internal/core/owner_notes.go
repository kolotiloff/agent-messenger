package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// Owner notes (T-085, Q-026 a): the owner writes to a worker while it works.
// The note waits; as soon as the current run ends, the same conversation
// continues with it. A report that ends that run is held, not sent to the
// coordinator; a question goes out as usual and the note travels with its
// answer. A task that stops keeps its waiting notes as undelivered: nothing
// sends them again by itself.

// AddOwnerNote records the owner's message to a task given by this computer.
// A finished task with a recorded conversation can start another turn.
// opID makes it idempotent. A worker that asked the coordinator has ended
// its step and waits: the owner's message answers that question at once,
// instead of waiting for the coordinator (T-125).
func (s *Store) AddOwnerNote(task, opID, text string) error {
	return s.addNote(task, "", opID, text, AudienceOwner)
}

// AddCoordinatorNote records the coordinator's message to a working task of
// its project on this computer (T-114). It travels like the owner's note,
// marked as the coordinator's. A worker that waits for the coordinator gets
// an answer instead; one that asked the owner waits for the owner.
func (s *Store) AddCoordinatorNote(project, task, opID, text string, senders ...MessageSender) error {
	if project == "" {
		return fmt.Errorf("%w: no project", ErrRejected)
	}
	return s.addNote(task, project, opID, text, AudienceCoordinator, senders...)
}

func (s *Store) addNote(task, project, opID, text, author string, senders ...MessageSender) error {
	return s.taskTx(task, func(machine, tx *sql.Tx) error {
		gone := s.gone
		if gone == nil {
			gone = CheckWorkerGone
		}
		return addNoteTx(machine, tx, task, project, opID, text, author, false, gone, senders...)
	})
}

// addNoteTx records a note. viaNet is a note that another
// computer sent for the mirror of its task (T-149); its op id is built
// here and may be longer.
func addNoteTx(machine, tx *sql.Tx, task, project, opID, text, author string, viaNet bool, gone WorkerGone, senders ...MessageSender) error {
	sender := coordinatorSender(author, senders)
	if len(senders) > 0 {
		sender.Computer = clip(strings.Join(strings.Fields(senders[0].Computer), " "), MaxComputerName)
	}
	text = strings.TrimSpace(text)
	if opID == "" || (len(opID) > 128 && !viaNet) || text == "" || utf8.RuneCountInString(text) > MaxTaskText {
		return fmt.Errorf("%w: a message needs an operation id and 1..%d characters", ErrRejected, MaxTaskText)
	}
	{
		var oldTask, oldText, oldState, oldAuthor string
		err := tx.QueryRow(`SELECT task_id,text,state,author FROM task_owner_notes WHERE op_id=?`, opID).Scan(&oldTask, &oldText, &oldState, &oldAuthor)
		if err == nil {
			if oldState == "deleted" {
				text = deletedNoteFingerprint(text)
			}
			if oldTask == task && oldAuthor == author && oldText == text {
				return nil
			}
			return fmt.Errorf("%w: this operation id was used for another message", ErrRejected)
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		var answered int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM task_questions WHERE task_id=? AND answer_op=? AND answer=?`, task, opID, text).Scan(&answered); err != nil {
			return err
		}
		if answered > 0 {
			return nil
		}
		t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, task).Scan)
		if errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("%w: unknown task", ErrRejected)
		}
		if err != nil {
			return err
		}
		if project != "" && t.Project != project {
			return fmt.Errorf("%w: unknown task", ErrRejected)
		}
		link, err := taskLink(tx, task)
		if err != nil {
			return err
		}
		if link.remote != nil {
			if author == AudienceOwner {
				old, err := metaValue(tx, "net_continue:"+opID)
				if err != nil {
					return err
				}
				if old != "" || canResumeTask(t.State) {
					return continueRemoteTask(machine, tx, task, *link.remote, opID, text, MessageSender{Agent: AudienceOwner}, TaskContinuation{})
				}
			}
			return noteRemoteTask(machine, tx, t, *link.remote, opID, text, author, sender)
		}
		if link.origin != nil && !viaNet {
			return fmt.Errorf("%w: this task came from another computer; its coordinator writes to it", ErrRejected)
		}
		if author == AudienceOwner {
			var oldTask, oldText string
			err := tx.QueryRow(`SELECT task_id,input FROM task_runs WHERE op_id=?`, opID).Scan(&oldTask, &oldText)
			if err == nil {
				if oldTask == task && oldText == text {
					return checkContinuationOptions(tx, task, opID, TaskContinuation{})
				}
				return fmt.Errorf("%w: this operation id was used for another follow-up", ErrRejected)
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			if canResumeTask(t.State) {
				return continueTaskTx(machine, tx, task, opID, text, gone, viaNet, MessageSender{Agent: AudienceOwner}, TaskContinuation{})
			}
		}
		if t.State == "waiting_owner" {
			if author == AudienceCoordinator {
				return fmt.Errorf("%w: the worker asked the owner a question and waits for the answer", ErrRejected)
			}
			return fmt.Errorf("%w: the worker asked you a question; answer it instead", ErrRejected)
		}
		if (author == AudienceCoordinator || viaNet) && t.State == "waiting_coordinator" && !t.CancelRequested {
			return fmt.Errorf("%w: the worker asked you a question; answer it with answer", ErrRejected)
		}
		if t.State == "waiting_coordinator" && !t.CancelRequested {
			var question string
			err := tx.QueryRow(`SELECT id FROM task_questions WHERE task_id=? AND audience=? AND state='open' ORDER BY rowid DESC LIMIT 1`, task, AudienceCoordinator).Scan(&question)
			if err == nil {
				return answerTask(machine, tx, task, question, opID, text, AudienceOwner, false, true)
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
		}
		if (t.State != "running" && t.State != "waiting_coordinator") || t.CancelRequested {
			return fmt.Errorf("%w: only a working task takes messages; this one is %s", ErrRejected, t.State)
		}
		var waiting int
		if err := tx.QueryRow(`SELECT COALESCE(SUM(LENGTH(text)),0) FROM task_owner_notes WHERE task_id=? AND state='pending'`, task).Scan(&waiting); err != nil {
			return err
		}
		if waiting+len(text) > 4*MaxTaskText {
			return fmt.Errorf("%w: too much is already waiting for the worker", ErrRejected)
		}
		var fileMessages int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM message_attachments AS a WHERE a.task_id=? AND (
 a.op_id=? OR a.op_id IN (SELECT op_id FROM task_owner_notes WHERE task_id=? AND state='pending')
 )`, task, opID, task).Scan(&fileMessages); err != nil {
			return err
		}
		if fileMessages > 4 {
			return fmt.Errorf("%w: too many messages with attachments are already waiting for the worker", ErrRejected)
		}
		id, err := randomID()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO task_owner_notes(id,task_id,op_id,text,state,created_at,author,sender_agent,sender_model) VALUES (?,?,?,?,'pending',?,?,?,?)`, "note-"+id[:16], task, opID, text, now(), author, sender.Agent, sender.Model); err != nil {
			return err
		}
		if author == AudienceCoordinator || viaNet {
			return nil
		}
		return ownerNoteEvent(tx, t, text, sender.Computer)
	}
}

func ownerNoteEvent(tx *sql.Tx, t Task, text, computer string) error {
	author := "The owner"
	if computer != "" {
		author = "Computer " + computer
	}
	return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "owner_note",
		author+" wrote to this worker; it reads this only when its current run ends (a worker CLI takes no input while it works) and then continues the same task:\n"+text, "")
}

// holdForOwnerNotes keeps a run's report back when the owner wrote while it
// worked, and records the next run of the same conversation instead.
func holdForOwnerNotes(tx *sql.Tx, t Task, r TaskRun) (bool, error) {
	if r.Disposition != DispositionReport || t.SessionID == "" {
		return false, nil
	}
	var waiting int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM task_owner_notes WHERE task_id=? AND state='pending'`, t.ID).Scan(&waiting); err != nil || waiting == 0 {
		return false, err
	}
	if err := insertTaskRun(tx, t.ID, r.Ordinal+1, "note", ""); err != nil {
		return false, err
	}
	return true, setTaskState(tx, t.ID, "running", "the owner wrote while it worked; the same conversation continues")
}

// ownerNotesOf is the owner's notes delivered with a run, oldest first.
func ownerNotesOf(tx *sql.Tx, run string) (string, error) {
	rows, err := tx.Query(`SELECT n.text,n.author,COALESCE(s.computer,'') FROM task_owner_notes n
 LEFT JOIN task_shared_notes s ON s.operation=n.op_id WHERE n.run_id=? AND n.state NOT IN ('steer_requested','steer_inflight','steer_unknown','steered') ORDER BY n.created_at,n.rowid`, run)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var parts []string
	for rows.Next() {
		var text, author, computer string
		if err := rows.Scan(&text, &author, &computer); err != nil {
			return "", err
		}
		if computer != "" {
			text = "From computer " + computer + ": " + text
		} else if author == AudienceCoordinator {
			text = "From the coordinator: " + text
		}
		parts = append(parts, text)
	}
	return strings.Join(parts, "\n\n"), rows.Err()
}

// ownerNoteItems are the task's notes for the window, in time order.
func ownerNoteItems(tx *sql.Tx, task string, canDelete, canSteer bool) ([]FeedItem, error) {
	rows, err := tx.Query(`SELECT n.id,n.text,n.state,n.created_at,n.author,n.sender_agent,n.sender_model,COALESCE(s.computer,''),
 CASE WHEN ? AND s.operation IS NULL AND n.author=? AND n.state IN ('pending','queued_remote')
 THEN (SELECT a.payload FROM message_attachments a WHERE a.task_id=n.task_id AND a.op_id=n.op_id) END
 FROM task_owner_notes n LEFT JOIN task_shared_notes s ON s.operation=n.op_id WHERE n.task_id=? AND n.state<>'deleted' ORDER BY n.created_at,n.rowid`, canDelete, AudienceOwner, task)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []FeedItem
	for rows.Next() {
		it := FeedItem{Kind: "note", Author: AudienceOwner, Verified: true}
		var id string
		var files []byte
		if err := rows.Scan(&id, &it.Text, &it.State, &it.At, &it.Author, &it.SenderAgent, &it.SenderModel, &it.SenderComputer, &files); err != nil {
			return nil, err
		}
		it.sourceID = "note." + id
		if canDelete && it.Author == AudienceOwner && it.SenderComputer == "" {
			it.NoteID = id
			if it.State == "pending" || it.State == "queued_remote" {
				it.DeletableNote = id
				it.SteerableNote = canSteer && len(files) == 0
			}
			if len(files) != 0 {
				if err := json.Unmarshal(files, &it.NoteFiles); err != nil {
					return nil, err
				}
			}
		}
		out = append(out, it)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// The fractional part of RFC3339Nano is variable-width.
	sort.SliceStable(out, func(i, j int) bool {
		first, _ := time.Parse(time.RFC3339Nano, out[i].At)
		second, _ := time.Parse(time.RFC3339Nano, out[j].At)
		return first.Before(second)
	})
	return out, nil
}

// mergeByTime puts each note before the first item that came after it.
func mergeByTime(items, notes []FeedItem) []FeedItem {
	if len(notes) == 0 {
		return items
	}
	// Notes arrive sorted. The first later item for the next note can
	// never precede the insertion point of the previous note, even when
	// a run's own timestamps are out of order.
	result := make([]FeedItem, 0, len(items)+len(notes))
	result = append(result, items[0])
	remaining := items[1:]
	for _, note := range notes {
		sent, _ := time.Parse(time.RFC3339Nano, note.At)
		for len(remaining) > 0 {
			at, err := time.Parse(time.RFC3339Nano, remaining[0].At)
			if err == nil && at.After(sent) {
				break
			}
			result = append(result, remaining[0])
			remaining = remaining[1:]
		}
		result = append(result, note)
	}
	return append(result, remaining...)
}
