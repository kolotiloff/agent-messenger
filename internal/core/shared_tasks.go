package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	brokerapi "github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
)

// Shared task lists (T-047, D-080). Every computer of a network sends the
// tasks it started in the last days and keeps the latest lists of the other
// computers; the window shows them read-only. A task that another computer
// started and that runs here is not shared by this computer (its origin
// shares it), and the window hides another computer's task that already has
// a mirror here, so no task shows twice.

// Limits of what one computer shares; the broker refuses a list over them.
const (
	MaxSharedTasks  = 50
	MaxSharedTitle  = 200
	MaxSharedReport = 800
)

const sharedChatCacheSchema = `
CREATE TABLE IF NOT EXISTS shared_chat_readers (
 broker TEXT NOT NULL, peer TEXT NOT NULL, task TEXT NOT NULL, PRIMARY KEY(broker,peer,task)
);
CREATE TABLE IF NOT EXISTS shared_chat_catalog (
 broker TEXT NOT NULL, peer TEXT NOT NULL, task TEXT NOT NULL, project TEXT NOT NULL,
 name TEXT NOT NULL, summary TEXT NOT NULL, checked INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(broker,peer,task)
);
CREATE TABLE IF NOT EXISTS shared_chat_pages (
 broker TEXT NOT NULL, peer TEXT NOT NULL, task TEXT NOT NULL, boundary TEXT NOT NULL,
 page BLOB NOT NULL, PRIMARY KEY(broker,peer,task,boundary)
);
CREATE TRIGGER IF NOT EXISTS am_retained_chat_removed AFTER DELETE ON shared_chat_catalog BEGIN
 INSERT INTO window_revisions(scope,item,revision) VALUES('window','',1)
 ON CONFLICT(scope,item) DO UPDATE SET revision=revision+1;
END;
`

const netTasksSchema = sharedChatCacheSchema + `CREATE TABLE IF NOT EXISTS net_tasks (
 peer TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 age INTEGER NOT NULL,
 tasks TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS net_tasks_hidden (
 peer TEXT NOT NULL,
 task TEXT NOT NULL,
 at TEXT NOT NULL,
 PRIMARY KEY(peer, task)
);`

// NetTask is one task of a computer's shared list.
type NetTask struct {
	ID            string                      `json:"id"`
	Project       string                      `json:"project"`
	Title         string                      `json:"title"`
	Agent         string                      `json:"agent"`
	State         string                      `json:"state"`
	CreatedAt     string                      `json:"created_at"`
	StartedAt     string                      `json:"started_at,omitempty"`
	PendingLaunch bool                        `json:"pending_launch,omitempty"`
	WaitsForLock  string                      `json:"waits_for_lock,omitempty"`
	Model         string                      `json:"model,omitempty"`
	FinishedAt    string                      `json:"finished_at,omitempty"`
	Archived      bool                        `json:"archived,omitempty"`
	Edit          *brokerapi.TaskEditRevision `json:"edit,omitempty"`
	ChatWrite     bool                        `json:"chat_write,omitempty"`
	Chat          bool                        `json:"chat,omitempty"`
	KeepOpen      bool                        `json:"keep_open,omitempty"`
	Report        string                      `json:"report,omitempty"`
	Tokens        int64                       `json:"tokens,omitempty"`
	// RunsOnPeer and RunsOn: the computer the task was sent to (T-186).
	RunsOnPeer string `json:"runs_on_peer,omitempty"`
	RunsOn     string `json:"runs_on,omitempty"`
}

// NetPeerTasks is another computer's shared list. Age is in seconds.
type NetPeerTasks struct {
	Peer  string    `json:"peer"`
	Name  string    `json:"name"`
	Age   int       `json:"age"`
	Tasks []NetTask `json:"tasks"`
}

// SharedTasks lists the tasks this computer started since the given time,
// newest first, at most MaxSharedTasks, with the start of the report.
func (s *Store) SharedTasks(since time.Time) ([]NetTask, error) {
	out := []NetTask{}
	broker, err := currentBroker(s.db)
	if err != nil {
		return nil, err
	}
	if s.split == nil {
		tasks, err := tasksForSharing(s.db, since, broker)
		if err != nil {
			return nil, err
		}
		out = tasks
	} else {
		err := s.eachProjectStore(func(project *Store) error {
			tasks, err := tasksForSharing(project.db, since, broker)
			out = append(out, tasks...)
			return err
		})
		if err != nil {
			return nil, err
		}
		sort.SliceStable(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
		out = out[:min(len(out), MaxSharedTasks)]
	}
	err = s.tx(func(tx *sql.Tx) error {
		names := make(map[string]string)
		for i := range out {
			id := out[i].RunsOnPeer
			if id == "" {
				continue
			}
			name, found := names[id]
			if !found {
				name = clip(peerName(tx, id), MaxComputerName)
				names[id] = name
			}
			out[i].RunsOnPeer, out[i].RunsOn = clip(id, 64), name
		}
		return nil
	})
	return out, err
}

// A task sent in an earlier network is left out: its peer id there may
// name another computer of this one (linkComputer).
func tasksForSharing(db *sql.DB, since time.Time, broker string) ([]NetTask, error) {
	rows, err := db.Query(`SELECT t.id,t.project,t.title,t.provider,t.state,t.created_at,COALESCE(t.finished_at,''),t.archive_state='archived', t.archive_state='' AND COALESCE(t.sender_agent,'')='owner',t.usage_input+t.usage_output,COALESCE(t.remote_peer,''),
 COALESCE(CASE WHEN launch.kind='launch_observed' THEN launch.text END,
  (SELECT MIN(launched_at) FROM task_runs WHERE task_id=t.id),''),
 COALESCE(t.state='running' AND launch.kind='launch_queued',0),
 CASE WHEN t.state='running' AND launch.kind='launch_queued' THEN launch.text ELSE '' END,
 COALESCE(t.ran_model,''),t.origin_title_version,t.archive_version,
 COALESCE((SELECT r.disposition_text FROM task_runs r WHERE r.task_id=t.id AND r.disposition='report' ORDER BY r.ordinal DESC LIMIT 1),
  (SELECT i.text FROM remote_task_items i WHERE i.task_id=t.id AND i.kind='report' ORDER BY i.seq DESC LIMIT 1),'')
 FROM tasks t LEFT JOIN task_events launch ON t.remote_peer IS NOT NULL AND launch.seq=(
  SELECT seq FROM task_events WHERE task_id=t.id AND kind IN ('launch_queued','launch_observed') ORDER BY seq DESC LIMIT 1)
 WHERE t.origin_peer IS NULL AND t.hidden_at IS NULL AND t.created_at>=?
 AND (t.remote_peer IS NULL OR t.remote_broker=?) ORDER BY t.created_at DESC, t.rowid DESC LIMIT ?`,
		since.UTC().Format(time.RFC3339Nano), broker, MaxSharedTasks)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []NetTask{}
	for rows.Next() {
		var t NetTask
		revision := brokerapi.TaskEditRevision{}
		if err := rows.Scan(&t.ID, &t.Project, &t.Title, &t.Agent, &t.State, &t.CreatedAt, &t.FinishedAt, &t.Archived, &t.KeepOpen, &t.Tokens, &t.RunsOnPeer, &t.StartedAt,
			&t.PendingLaunch, &t.WaitsForLock, &t.Model, &revision.Title, &revision.Archive, &t.Report); err != nil {
			return nil, err
		}
		if _, _, err := modelcatalog.SplitReported(t.Model); err != nil {
			t.Model = ""
		}
		t.Edit = &revision
		t.Chat, t.ChatWrite = true, true
		t.Title, t.Report = clip(t.Title, MaxSharedTitle), clip(t.Report, MaxSharedReport)
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	store := &Store{db: db}
	for i := range out {
		task := &out[i]
		if task.RunsOnPeer == "" && task.State == "running" && task.StartedAt == "" {
			pending, err := runPendingLaunch(db, task.ID)
			if err != nil {
				return nil, err
			}
			task.PendingLaunch = pending
			if pending {
				task.WaitsForLock, err = store.waitingLock(task.ID)
				if err != nil {
					return nil, err
				}
			}
		}
	}
	return out, nil
}

// SetNetTasks replaces the other computers' lists.
func (s *Store) SetNetTasks(peers []NetPeerTasks) error {
	return s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM net_tasks`); err != nil {
			return err
		}
		at := now()
		for _, p := range peers {
			if p.Tasks == nil {
				p.Tasks = []NetTask{}
			}
			raw, _ := json.Marshal(p.Tasks)
			if _, err := tx.Exec(`INSERT INTO net_tasks(peer,name,age,tasks,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(peer) DO UPDATE SET name=excluded.name,age=excluded.age,tasks=excluded.tasks,updated_at=excluded.updated_at`, p.Peer, p.Name, p.Age, string(raw), at); err != nil {
				return err
			}
		}
		// A published list is authoritative for the current read grant.
		// Evict bytes when its grant expires, including unopened conversations.
		_, err := tx.Exec(`DELETE FROM shared_chat_pages AS c WHERE NOT EXISTS (SELECT 1 FROM shared_chat_catalog a WHERE a.broker=c.broker AND a.peer=c.peer AND a.task=c.task) AND NOT EXISTS (
 SELECT 1 FROM net_tasks n, json_each(n.tasks) j WHERE n.peer=c.peer
 AND json_extract(j.value,'$.id')=c.task AND json_extract(j.value,'$.chat')=1)`)
		return err
	})
}

// HideTask removes a finished task of this computer from the list (T-131).
// The task stays in the database; the window and the shared list leave it
// out, so the other computers drop it with their next list. A task that
// has not finished is refused: the owner stops it first.
func (s *Store) HideTask(id string) error {
	return s.taskTx(id, func(_ *sql.Tx, tx *sql.Tx) error {
		var state, archive string
		err := tx.QueryRow(`SELECT state,archive_state FROM tasks WHERE id=?`, id).Scan(&state, &archive)
		if errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("%w: unknown task", ErrRejected)
		}
		if err != nil {
			return err
		}
		if !finishedTask(state) {
			return fmt.Errorf("%w: stop the task before removing it", ErrRejected)
		}
		if archive == archiveStored {
			return fmt.Errorf("%w: архивную задачу можно убрать только из архива", ErrRejected)
		}
		_, err = tx.Exec(`UPDATE tasks SET hidden_at=COALESCE(hidden_at,?) WHERE id=?`, now(), id)
		return err
	})
}

// HideNetTask removes another computer's task from this window's list
// (T-131). It only changes what this computer shows: the task and its
// computer are left as they are, so the owner can drop a task that looks
// stuck without touching anything that may still run there.
func (s *Store) HideNetTask(peer, task string) error {
	if peer == "" || task == "" {
		return errors.New("task not specified")
	}
	return s.tx(func(tx *sql.Tx) error {
		if err := forgetSharedChat(tx, peer, task); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO net_tasks_hidden(peer,task,at) VALUES (?,?,?) ON CONFLICT(peer,task) DO NOTHING`, peer, task, now())
		return err
	})
}

type MirrorTaskEdit struct {
	Peer       string                      `json:"peer"`
	Task       string                      `json:"task"`
	Edit       *brokerapi.TaskEditRevision `json:"edit"`
	FinishedAt string                      `json:"finished_at,omitempty"`
}

// projectNetTasks returns the other computers' tasks of a project, leaving
// out the computers with none, the tasks that run here and the tasks the
// owner removed from the list.
// Mirror targets are separate because the window already has their local rows.
func projectNetTasks(tx *sql.Tx, project string, split bool, mirrors *map[string]MirrorTaskEdit) ([]NetPeerTasks, error) {
	rows, err := tx.Query(`SELECT peer,name,age,tasks,updated_at FROM net_tasks ORDER BY name, peer`)
	if err != nil {
		return nil, err
	}
	var all []NetPeerTasks
	for rows.Next() {
		var p NetPeerTasks
		var list, at string
		if err := rows.Scan(&p.Peer, &p.Name, &p.Age, &list, &at); err != nil {
			rows.Close()
			return nil, err
		}
		if json.Unmarshal([]byte(list), &p.Tasks) != nil {
			continue
		}
		if when, err := time.Parse(time.RFC3339Nano, at); err == nil {
			p.Age += int(time.Since(when) / time.Second)
		}
		all = append(all, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	routes := "tasks"
	if split {
		routes = "task_storage_routes"
	}
	for i, p := range all {
		var keep []NetTask
		for _, t := range p.Tasks {
			if t.Project != project {
				continue
			}
			var mirror string
			var hidden bool
			if err := tx.QueryRow(`SELECT COALESCE((SELECT id FROM `+routes+` WHERE origin_peer=? AND origin_task=? AND project=?
 AND origin_broker=(SELECT value FROM meta WHERE key='net_broker')),''),
 EXISTS(SELECT 1 FROM net_tasks_hidden WHERE peer=? AND task=?)`, p.Peer, t.ID, project, p.Peer, t.ID).Scan(&mirror, &hidden); err != nil {
				return nil, err
			}
			if mirror == "" && !hidden {
				keep = append(keep, t)
			}
			if mirrors != nil && mirror != "" && t.Edit != nil {
				if *mirrors == nil {
					*mirrors = make(map[string]MirrorTaskEdit)
				}
				(*mirrors)[mirror] = MirrorTaskEdit{Peer: p.Peer, Task: t.ID, Edit: t.Edit, FinishedAt: t.FinishedAt}
			}
		}
		all[i].Tasks = keep
	}
	if err := appendRetainedChats(tx, project, routes, &all); err != nil {
		return nil, err
	}
	out := []NetPeerTasks{}
	for _, p := range all {
		if len(p.Tasks) > 0 {
			out = append(out, p)
		}
	}
	return out, nil
}
