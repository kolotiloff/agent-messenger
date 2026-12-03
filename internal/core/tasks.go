package core

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

// The task model (D-021, D-025, D-026). A task belongs to a project and runs
// in that project's folder on one computer. Each task has its own worker
// conversation; a question ends a run, and the answer resumes the same
// conversation by exact ID in a new run. A new task always gets a new
// conversation. Nothing is retried automatically.
//
// Task states:
//
//	running           a run is recorded (intent), launching or running
//	waiting_coordinator  the last verified run asked the coordinator
//	waiting_owner     the last verified run asked the owner
//	done              the last verified run reported; never resumed again
//	failed            a run exited cleanly but was invalid (no disposition,
//	                  non-zero exit, provider error, wrong identity)
//	interrupted       the client restarted while a run was launching or
//	                  running; the outcome is unknown
//	blocked           the evidence after a run is unclear (the process group
//	                  is not empty, or it could not be observed)
//	cancelled         cancelled before or between runs, or the cancelled
//	                  run's process was observed to exit
//
// Run states: intent (recorded, nothing launched), launching (committed
// before exec), running (process recorded), then finished, failed,
// interrupted, blocked or cancelled. A run's receipt works only while the run
// is running and its conversation identity is bound.
const taskSchema = `
CREATE TABLE IF NOT EXISTS projects (
 name TEXT PRIMARY KEY,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_folders (
 project TEXT NOT NULL REFERENCES projects(name),
 computer TEXT NOT NULL,
 folder TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY (project, computer)
);
CREATE TABLE IF NOT EXISTS computer_agents (
 computer TEXT NOT NULL,
 provider TEXT NOT NULL,
 cli_path TEXT NOT NULL,
 environment TEXT NOT NULL DEFAULT '',
 profile TEXT NOT NULL DEFAULT 'worker',
 updated_at TEXT NOT NULL,
 PRIMARY KEY (computer, provider)
);
CREATE TABLE IF NOT EXISTS tasks (
 id TEXT PRIMARY KEY,
 project TEXT NOT NULL REFERENCES projects(name),
 op_id TEXT NOT NULL,
 computer TEXT NOT NULL,
 provider TEXT NOT NULL,
 cli_path TEXT NOT NULL,
 environment TEXT NOT NULL,
 profile TEXT NOT NULL,
 folder TEXT NOT NULL,
 title TEXT NOT NULL,
 text TEXT NOT NULL,
 state TEXT NOT NULL,
 session_id TEXT,
 detail TEXT NOT NULL DEFAULT '',
 cancel_requested INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 finished_at TEXT,
 UNIQUE (project, op_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS tasks_session ON tasks(provider, environment, session_id) WHERE session_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS task_runs (
 id TEXT PRIMARY KEY,
 task_id TEXT NOT NULL REFERENCES tasks(id),
 ordinal INTEGER NOT NULL,
 kind TEXT NOT NULL,
 input TEXT NOT NULL,
 receipt TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL,
 reservation TEXT,
 pid INTEGER,
 pgid INTEGER,
 start_token TEXT,
 boot_id TEXT,
 identity_bound INTEGER NOT NULL DEFAULT 0,
 read_seen INTEGER NOT NULL DEFAULT 0,
 exit_observed INTEGER NOT NULL DEFAULT 0,
 exit_code INTEGER,
 group_empty INTEGER NOT NULL DEFAULT 0,
 provider_ok INTEGER NOT NULL DEFAULT 0,
 disposition TEXT,
 disposition_text TEXT,
 detail TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 finished_at TEXT,
 UNIQUE (task_id, ordinal)
);
CREATE INDEX IF NOT EXISTS task_runs_intent_order ON task_runs(created_at) WHERE state='intent';
CREATE INDEX IF NOT EXISTS tasks_state ON tasks(state);
CREATE INDEX IF NOT EXISTS task_runs_state ON task_runs(state, task_id);
CREATE TABLE IF NOT EXISTS task_questions (
 id TEXT PRIMARY KEY,
 task_id TEXT NOT NULL REFERENCES tasks(id),
 run_id TEXT NOT NULL UNIQUE REFERENCES task_runs(id),
 audience TEXT NOT NULL,
 text TEXT NOT NULL,
 state TEXT NOT NULL,
 answer TEXT,
 answer_op TEXT UNIQUE,
 answered_by TEXT,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS task_questions_open ON task_questions(task_id) WHERE state='open';
CREATE TABLE IF NOT EXISTS task_owner_notes (
 id TEXT PRIMARY KEY,
 task_id TEXT NOT NULL REFERENCES tasks(id),
 op_id TEXT NOT NULL UNIQUE,
 text TEXT NOT NULL,
 state TEXT NOT NULL,
 run_id TEXT,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS task_owner_notes_task ON task_owner_notes(task_id, state);
CREATE TABLE IF NOT EXISTS task_events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 project TEXT NOT NULL,
 task_id TEXT NOT NULL,
 audience TEXT NOT NULL,
 kind TEXT NOT NULL,
 text TEXT NOT NULL,
 question_id TEXT,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS task_events_project ON task_events(project, seq);
` + taskLaunchEventsIndex + `
CREATE TABLE IF NOT EXISTS coordinator_connections (
 project TEXT PRIMARY KEY,
 last_seen TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS coordinator_chats (
 project TEXT PRIMARY KEY,
 chat TEXT NOT NULL,
 since TEXT NOT NULL
);
`

// Bounds on stored text. A report is bounded so wait and the window stay
// responsive; the limit is far above the old 2000-character reply.
const (
	MaxTaskText        = 20000
	MaxDispositionText = 20000
	MaxTaskTitle       = 120
	maxProjectName     = 64
)

// Dispositions a worker run can end with (exactly one per run).
const (
	DispositionReport   = "report"
	DispositionAsk      = "ask"
	DispositionAskOwner = "ask_owner"
)

// Audiences of task events. The coordinator's wait returns only coordinator
// events of its project; owner questions go to the window (D-024).
// AudienceLog holds events the coordinator caused itself (a start, its
// answer); they are history for the window and never wake its wait.
const (
	AudienceCoordinator = "coordinator"
	AudienceOwner       = "owner"
	AudienceLog         = "log"
)

// TaskProviders are the agents a task can run.
var TaskProviders = map[string]bool{"claude": true, "codex": true, "cursor": true, "antigravity": true}

var projectNamePattern = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N} ._-]*$`)

// TemporaryFolder reports whether a folder is in a system temporary
// directory, which macOS empties on reboot. Tests replace it.
var TemporaryFolder = func(path string) bool {
	candidates := []string{os.TempDir(), "/tmp", "/private/tmp", "/var/folders", "/private/var/folders", "/var/tmp", "/private/var/tmp"}
	for _, dir := range candidates {
		if resolved, err := filepath.EvalSymlinks(dir); err == nil {
			candidates = append(candidates, resolved)
		}
	}
	for _, dir := range candidates {
		dir = filepath.Clean(dir)
		if dir == "" || dir == "/" {
			continue
		}
		if path == dir || strings.HasPrefix(path, dir+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

// Task is one row of tasks with its newest run.
type Task struct {
	ID, Project, Computer, Provider, Profile, Folder, Title, Text, State string
	SessionID, Detail, CreatedAt, UpdatedAt, FinishedAt                  string
	CLI, Environment                                                     string
	Model, RanModel                                                      string
	// FailureReason and FailureReset explain a failed task (T-034): the
	// failure class the provider reported and its limit reset time (RFC 3339).
	// They never cause a retry.
	FailureReason, FailureReset string
	SenderAgent, SenderModel    string
	CancelRequested             bool
	// FromNetwork marks a task another computer started (T-037). This
	// computer runs it; only the other computer's coordinator manages it.
	FromNetwork bool
	// FullAccess lifts the agent's own permission checks and sandbox for
	// this task's runs (T-054, D-065), copied from the agent at start.
	FullAccess           bool
	RequestedAccess      string
	Version              int
	OpenQuestion         *TaskQuestion
	archiveState         string
	archiveVersion       int64
	launchedSession      bool
	remoteTerminalReport bool
	TeamRefusal          string `json:"-"`
	teamOrigin           bool
}

// TaskQuestion is a question that a verified run asked.
type TaskQuestion struct {
	ID       string `json:"id"`
	TaskID   string `json:"task_id"`
	Audience string `json:"audience"`
	Text     string `json:"text"`
	State    string `json:"state"`
}

// TaskRun is one worker run of a task.
type TaskRun struct {
	ID, TaskID, Kind, Input, Receipt, State, Reservation string
	Ordinal                                              int
	Observation                                          platform.Observation
	Disposition, DispositionText, Detail                 string
}

// TaskEvent is one replayable event. Seq is the cursor.
type TaskEvent struct {
	Seq        int64  `json:"seq"`
	TaskID     string `json:"task_id"`
	Kind       string `json:"kind"`
	Text       string `json:"text"`
	QuestionID string `json:"question_id,omitempty"`
	CreatedAt  string `json:"created_at"`
}

// ComputerAgent is an agent program registered on a computer.
type ComputerAgent struct {
	Computer, Provider, CLI, Environment, Profile string
	// Models are the model names the owner listed for this agent (T-043).
	Models []string
	// Paused: the owner turned the agent off on its card (T-061).
	Paused bool
}

func randomID() (string, error) {
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf[:]), nil
}

// NewSessionUUID returns a random version 4 UUID for a new Claude conversation.
func NewSessionUUID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	h := hex.EncodeToString(b[:])
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:], nil
}

// LocalComputer returns this data directory's computer ID, created once.
func (s *Store) LocalComputer() (string, error) {
	var id string
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		id, err = localComputer(tx)
		return err
	})
	return id, err
}

func localComputer(tx *sql.Tx) (string, error) {
	var id string
	err := tx.QueryRow(`SELECT value FROM meta WHERE key='computer_id'`).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	id, err = randomID()
	if err != nil {
		return "", err
	}
	id = "computer-" + id[:12]
	_, err = tx.Exec(`INSERT INTO meta(key,value) VALUES ('computer_id',?)`, id)
	return id, err
}

// ValidProjectName accepts short human names: letters, digits, spaces, dots,
// dashes and underscores.
func ValidProjectName(name string) bool {
	return name != "" && strings.TrimSpace(name) == name && utf8.RuneCountInString(name) <= maxProjectName && projectNamePattern.MatchString(name)
}

// CanonicalFolder resolves a project folder: an existing absolute directory,
// not a temporary one.
func CanonicalFolder(folder string) (string, error) {
	if !filepath.IsAbs(folder) {
		return "", fmt.Errorf("%w: the folder must be an absolute path", ErrRejected)
	}
	resolved, err := filepath.EvalSymlinks(folder)
	if err != nil {
		return "", fmt.Errorf("%w: the folder does not exist", ErrRejected)
	}
	info, err := os.Stat(resolved)
	if err != nil || !info.IsDir() {
		return "", fmt.Errorf("%w: not a folder", ErrRejected)
	}
	if TemporaryFolder(resolved) {
		return "", fmt.Errorf("%w: temporary folders are emptied on reboot; choose another folder", ErrRejected)
	}
	if resolved == "/" {
		return "", fmt.Errorf("%w: choose a project folder, not the disk root", ErrRejected)
	}
	return resolved, nil
}

// CreateProject creates a project with its folder on this computer. Creating
// an existing project with the same folder is a no-op.
func (s *Store) CreateProject(name, folder string) error {
	if !ValidProjectName(name) {
		return fmt.Errorf("%w: invalid project name", ErrRejected)
	}
	folder, err := CanonicalFolder(folder)
	if err != nil {
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		var existing int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM projects WHERE name=? AND removed_at IS NULL`, name).Scan(&existing); err != nil {
			return err
		}
		// A new project may not take a name another project shows (T-065).
		var shown int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM projects WHERE name<>? AND removed_at IS NULL AND title<>'' AND lower(title)=lower(?)`, name, name).Scan(&shown); err != nil {
			return err
		}
		if shown != 0 {
			return fmt.Errorf("%w: проект с таким названием уже есть", ErrRejected)
		}
		if existing != 0 {
			var old string
			err := tx.QueryRow(`SELECT folder FROM project_folders WHERE project=? AND computer=?`, name, computer).Scan(&old)
			if err == nil && old == folder {
				if s.split != nil {
					return s.ensureSplitProject(tx, name, folder, computer)
				}
				return nil
			}
			return fmt.Errorf("%w: a project with this name already exists", ErrRejected)
		}
		at := now()
		// A removed project of the same name comes back with its history.
		res, err := tx.Exec(`UPDATE projects SET removed_at=NULL WHERE name=? AND removed_at IS NOT NULL`, name)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			if _, err := tx.Exec(`INSERT INTO projects(name,created_at) VALUES (?,?)`, name, at); err != nil {
				return err
			}
		}
		_, err = tx.Exec(`INSERT INTO project_folders(project,computer,folder,updated_at) VALUES (?,?,?,?)`, name, computer, folder, at)
		if err == nil && s.split != nil {
			return s.ensureSplitProject(tx, name, folder, computer)
		}
		return err
	})
}

// RemoveProject takes a project out of the window (T-055, D-066). It refuses
// while any task of the project is unfinished or has a run that is not
// closed, so nothing that may still run or wait is hidden. The tasks and
// their runs stay in the database; only the project's folders and its
// coordinator mark are dropped. Creating the project again brings it back.
func (s *Store) RemoveProject(name string) error {
	return s.tx(func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM projects WHERE name=? AND removed_at IS NULL`, name).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return fmt.Errorf("%w: unknown project", ErrRejected)
		}
		var open int
		ctx := context.Background()
		var source projectRouteQuerier = tx
		if s.split != nil {
			file, err := splitTaskProjectFile(ctx, tx, name)
			if err != nil {
				return err
			}
			source, err = s.split.open(file)
			if err != nil {
				return err
			}
		}
		if err := source.QueryRowContext(ctx, `SELECT COUNT(*) FROM tasks t WHERE t.project=? AND (`+activeWorkWhere+`)`, name).Scan(&open); err != nil {
			return err
		}
		if open != 0 {
			return fmt.Errorf("%w: у проекта есть незавершённые задачи (%d); отмените их или дождитесь конца", ErrRejected, open)
		}
		if _, err := tx.Exec(`UPDATE projects SET removed_at=? WHERE name=?`, now(), name); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM project_folders WHERE project=?`, name); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM coordinator_connections WHERE project=?`, name)
		return err
	})
}

// SetProjectFolder changes the project's folder on this computer. Only new
// tasks use it; each task keeps the folder it recorded (D-025).
func (s *Store) SetProjectFolder(name, folder string) error {
	folder, err := CanonicalFolder(folder)
	if err != nil {
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM projects WHERE name=? AND removed_at IS NULL`, name).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return fmt.Errorf("%w: unknown project", ErrRejected)
		}
		_, err = tx.Exec(`INSERT INTO project_folders(project,computer,folder,updated_at) VALUES (?,?,?,?) ON CONFLICT(project,computer) DO UPDATE SET folder=excluded.folder,updated_at=excluded.updated_at`, name, computer, folder, now())
		return err
	})
}

// SetProjectTitle renames a project in the window (T-065). Only the shown
// name changes: tasks, the coordinator chat and other computers keep the name
// the project was created with, so nothing linked to it breaks. A title may
// not repeat another project's name or title; the project's own name clears
// the rename.
func (s *Store) SetProjectTitle(name, title string) error {
	title = strings.TrimSpace(title)
	if title == "" || utf8.RuneCountInString(title) > maxProjectName || !utf8.ValidString(title) || strings.IndexFunc(title, unicode.IsControl) >= 0 {
		return fmt.Errorf("%w: название проекта — от 1 до %d символов, в одну строку", ErrRejected, maxProjectName)
	}
	return s.tx(func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM projects WHERE name=? AND removed_at IS NULL`, name).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return fmt.Errorf("%w: unknown project", ErrRejected)
		}
		rows, err := tx.Query(`SELECT name,title FROM projects WHERE name<>? AND removed_at IS NULL`, name)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var other, otherTitle string
			if err := rows.Scan(&other, &otherTitle); err != nil {
				return err
			}
			if strings.EqualFold(other, title) || strings.EqualFold(otherTitle, title) {
				return fmt.Errorf("%w: проект с таким названием уже есть", ErrRejected)
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if title == name {
			title = ""
		}
		_, err = tx.Exec(`UPDATE projects SET title=? WHERE name=?`, title, name)
		return err
	})
}

// MaxWorkerRules bounds the owner's rules for a project's workers: they are
// read on every run, so they stay short.
const MaxWorkerRules = 2000

// SetProjectWorkerRules stores the owner's rules for the project's workers
// (T-050). Tasks started afterwards carry them; an empty text removes them.
func (s *Store) SetProjectWorkerRules(name, rules string) error {
	rules = strings.TrimSpace(rules)
	if utf8.RuneCountInString(rules) > MaxWorkerRules || strings.ContainsRune(rules, 0) || !utf8.ValidString(rules) {
		return fmt.Errorf("%w: указания исполнителям — до %d символов", ErrRejected, MaxWorkerRules)
	}
	return s.tx(func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE projects SET worker_rules=? WHERE name=?`, rules, name)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: unknown project", ErrRejected)
		}
		return nil
	})
}

// ProjectWorkerRules returns the project's worker rules.
func (s *Store) ProjectWorkerRules(name string) (string, error) {
	var rules string
	err := s.db.QueryRow(`SELECT worker_rules FROM projects WHERE name=?`, name).Scan(&rules)
	if errors.Is(err, sql.ErrNoRows) {
		return "", fmt.Errorf("%w: unknown project", ErrRejected)
	}
	return rules, err
}

// Project is a project with its folder on this computer.
type Project struct {
	Name string `json:"name"`
	// Title is the name shown in the window: the owner's rename, or Name.
	Title  string `json:"title"`
	Folder string `json:"folder"`
}

// Projects lists the projects and their folders on this computer.
func (s *Store) Projects() ([]Project, error) {
	var out []Project
	err := s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		rows, err := tx.Query(`SELECT p.name,CASE WHEN p.title='' THEN p.name ELSE p.title END,COALESCE(f.folder,'') FROM projects p LEFT JOIN project_folders f ON f.project=p.name AND f.computer=? WHERE p.removed_at IS NULL ORDER BY p.created_at,p.name`, computer)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p Project
			if err := rows.Scan(&p.Name, &p.Title, &p.Folder); err != nil {
				return err
			}
			out = append(out, p)
		}
		return rows.Err()
	})
	return out, err
}

// SetComputerAgent registers an agent program on this computer. profile is
// "worker" (normal tools, D-023) or "messenger-only" (automated tests).
func (s *Store) SetComputerAgent(provider, cli, environment, profile string) error {
	return s.setComputerAgent(provider, cli, environment, profile, nil)
}

// RegisterComputerAgent uses the installation default only for a new
// registration. Discovery of a new executable preserves a saved agent's settings.
func (s *Store) RegisterComputerAgent(provider, cli string, defaultEnvironment func() (string, error)) error {
	return s.setComputerAgent(provider, cli, "", "worker", defaultEnvironment)
}

func (s *Store) setComputerAgent(provider, cli, environment, profile string, defaultEnvironment func() (string, error)) error {
	if !TaskProviders[provider] {
		return fmt.Errorf("%w: unsupported agent", ErrRejected)
	}
	if provider == "antigravity" {
		if environment != "" || profile != "worker" {
			return fmt.Errorf("%w: Antigravity requires its standard CLI profile", ErrRejected)
		}
	}
	if profile != "worker" && profile != "messenger-only" {
		return fmt.Errorf("%w: unknown profile", ErrRejected)
	}
	if _, err := canonicalCLI(cli); err != nil {
		return fmt.Errorf("%w: the agent program must be an absolute path to an executable", ErrRejected)
	}
	// Keep the installer command link when available: an agent's own update
	// moves its link to a new release, and the next task must follow it.
	// The resolved file stayed on the old release (T-207).
	cli = grokBuildCLI(provider, filepath.Clean(cli))
	if environment != "" {
		var err error
		if environment, err = CanonicalEnvironment(environment); err != nil {
			return err
		}
	}
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		if defaultEnvironment != nil {
			res, err := tx.Exec(`UPDATE computer_agents SET cli_path=?, updated_at=? WHERE computer=? AND provider=?`, cli, now(), computer, provider)
			if err != nil {
				return err
			}
			n, err := res.RowsAffected()
			if err != nil || n != 0 {
				return err
			}
			environment, err = defaultEnvironment()
			if err != nil {
				return err
			}
		}
		// A newly connected worker agent may run any command (owner, D-067);
		// saving it again keeps the owner's later choice.
		full := 0
		if profile == "worker" && provider != "antigravity" {
			full = 1
		}
		// Starting model lists, so the coordinator sees them from the start
		// (T-061, T-098). A list the owner saved is never replaced here.
		models, err := coordinatorModelList(tx, computer, provider)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO computer_agents(computer,provider,cli_path,environment,profile,updated_at,full_access,models) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(computer,provider) DO UPDATE SET cli_path=excluded.cli_path,environment=excluded.environment,profile=excluded.profile,updated_at=excluded.updated_at`,
			computer, provider, cli, environment, profile, now(), full, models)
		return err
	})
}

// ComputerAgents lists the agents registered on this computer.
func (s *Store) ComputerAgents() ([]ComputerAgent, error) {
	var out []ComputerAgent
	err := s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		rows, err := tx.Query(`SELECT computer,provider,cli_path,environment,profile,models,paused FROM computer_agents WHERE computer=? ORDER BY provider`, computer)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a ComputerAgent
			var models string
			if err := rows.Scan(&a.Computer, &a.Provider, &a.CLI, &a.Environment, &a.Profile, &models, &a.Paused); err != nil {
				return err
			}
			a.CLI = grokBuildCLI(a.Provider, a.CLI)
			a.Models = splitModels(models)
			out = append(out, a)
		}
		return rows.Err()
	})
	return out, err
}

func insertTaskEvent(tx *sql.Tx, project, task, audience, kind, text, question string, senders ...MessageSender) error {
	return insertTaskEventWithChanges(tx, project, task, audience, kind, text, question, nil, senders...)
}

func insertTaskEventWithChanges(tx *sql.Tx, project, task, audience, kind, text, question string, changes []ReportFileChange, senders ...MessageSender) error {
	link, err := taskLink(tx, task)
	if err != nil {
		return err
	}
	// The event of a task another computer started is history here: this
	// computer's coordinator neither started nor manages it. The other
	// computer gets it with its real audience.
	if link.byOwner && audience == AudienceCoordinator {
		audience = AudienceOwner
	}
	sent := audience
	if link.origin != nil {
		audience = AudienceLog
	}
	sender := coordinatorSender(AudienceCoordinator, senders)
	if _, err := tx.Exec(`INSERT INTO task_events(project,task_id,audience,kind,text,question_id,created_at,sender_agent,sender_model,report_file_changes) VALUES (?,?,?,?,?,?,?,?,?,?)`,
		project, task, audience, kind, text, nullString(sql.NullString{String: question, Valid: question != ""}), now(), sender.Agent, sender.Model, encodeReportFileChanges(changes)); err != nil {
		return err
	}
	// The coordinator also learns of a worker's question to the owner and
	// of the owner's answer, for reading only: the owner answers it
	// (T-099, coordinator's item 13). It is recorded where the task is
	// managed, so a task of another computer gets it on that computer.
	if !link.byOwner && link.origin == nil && audience == AudienceOwner && (kind == "question" || kind == "answered") {
		copyKind := "owner_question"
		if kind == "answered" {
			copyKind = "owner_answered"
		}
		if _, err := tx.Exec(`INSERT INTO task_events(project,task_id,audience,kind,text,question_id,created_at) VALUES (?,?,?,?,?,?,?)`,
			project, task, AudienceCoordinator, copyKind, text, nullString(sql.NullString{String: question, Valid: question != ""}), now()); err != nil {
			return err
		}
	}
	// An event of a task another computer started also goes back to it,
	// in the same transaction (T-037). History events and answers stay
	// here: the other computer records its own.
	if link.origin == nil || sent == AudienceLog || kind == "answered" {
		return nil
	}
	return forwardTaskEvent(tx, *link.origin, task, sent, kind, text, question, changes)
}

// RenameTask edits the title on the originating computer. Its next shared
// snapshot carries the new title while task and conversation IDs stay stable.
func (s *Store) RenameTask(id, previous, title string) error {
	title = strings.TrimSpace(title)
	if !validTaskTitle(title) {
		return fmt.Errorf("%w: название задачи должно занимать одну строку до %d символов", ErrRejected, MaxTaskTitle)
	}
	return s.taskTx(id, func(_ *sql.Tx, tx *sql.Tx) error {
		return renameTaskTx(tx, id, previous, title, nil)
	})
}

// A remote request compares a title revision as well as the displayed
// title, so a change away from and back to the same title is still a conflict.
func renameTaskTx(tx *sql.Tx, id, previous, title string, expected *int64) error {
	var current, project string
	var version, titleVersion int64
	err := tx.QueryRow(`SELECT title,version,origin_title_version,project FROM tasks
 WHERE id=? AND origin_peer IS NULL AND (? OR hidden_at IS NULL)`, id, expected == nil).
		Scan(&current, &version, &titleVersion, &project)
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("%w: название можно изменить на компьютере, который создал задачу", ErrRejected)
	}
	if err != nil {
		return err
	}
	if expected != nil && (titleVersion != *expected || current != previous) {
		return fmt.Errorf("%w: название задачи уже изменилось", ErrRejected)
	}
	if current == title {
		return nil
	}
	if current != previous {
		return fmt.Errorf("%w: название задачи уже изменилось", ErrRejected)
	}
	if _, err := tx.Exec(`UPDATE tasks SET title=?,origin_title_version=?,version=version+1 WHERE id=?`, title, version+1, id); err != nil {
		return err
	}
	if err := advanceTaskHistoryEdit(tx, project); err != nil {
		return err
	}
	links, err := taskLink(tx, id)
	if err != nil || links.remote == nil {
		return err
	}
	remote := links.remote
	return enqueueNet(tx, remote.broker, remote.peer, fmt.Sprintf("rename.%s.%d", id, version+1), id,
		netBody{Kind: "rename_task", Task: id, Title: title, TitleVersion: version + 1})
}

func validTaskTitle(title string) bool {
	return title != "" && utf8.ValidString(title) && utf8.RuneCountInString(title) <= MaxTaskTitle && strings.IndexFunc(title, unicode.IsControl) < 0
}

func applyTaskTitle(tx *sql.Tx, from netLink, body netBody) error {
	if body.TitleVersion <= 0 || body.Title != strings.TrimSpace(body.Title) || !validTaskTitle(body.Title) {
		return nil
	}
	var project string
	err := tx.QueryRow(`UPDATE tasks SET title=?,origin_title_version=?,version=version+1
 WHERE origin_broker=? AND origin_peer=? AND origin_task=? AND origin_title_version<? RETURNING project`,
		body.Title, body.TitleVersion, from.broker, from.peer, from.task, body.TitleVersion).Scan(&project)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return advanceTaskHistoryEdit(tx, project)
}

func taskTitle(title, text string) string {
	title = strings.TrimSpace(title)
	if title == "" {
		title = strings.TrimSpace(strings.SplitN(text, "\n", 2)[0])
	}
	if utf8.RuneCountInString(title) > MaxTaskTitle {
		r := []rune(title)
		title = string(r[:MaxTaskTitle-1]) + "…"
	}
	return title
}

// StartTaskRequest is one start_task call. OpID makes it idempotent: a
// repeated call with the same OpID returns the same task and launches nothing
// new; the same OpID with different arguments is refused (D-022).
type StartTaskRequest struct {
	Project, OpID, Computer, Provider, Title, Text string
	// Access is empty for the executor default, standard, or full within its policy.
	Access string
	// Sender metadata describe the assigning chat, independently of the worker.
	SenderAgent, SenderModel string
	// ByOwner starts a direct conversation from the window.
	ByOwner bool
	// remoteCoordinator is set only by admission of an explicit network start.
	remoteCoordinator bool
	teamCheckout      string
	// Model is the worker's model; empty means the CLI's own default.
	Model string
	// Rules are the project's worker rules of the computer that started the
	// task (T-050). StartTask fills them; they travel with a remote task.
	Rules string
	// Lock explicitly names a shared resource (T-072): a task with a
	// lock does not launch while an earlier open task with the same lock
	// runs on the same computer. Empty means no lock.
	Lock        string
	Attachments []TaskAttachment
}

// MessageSender identifies the coordinator chat that wrote one task message.
type MessageSender struct {
	Agent, Model string
	Computer     string
}

func coordinatorSender(by string, senders []MessageSender) MessageSender {
	if by != AudienceCoordinator || len(senders) == 0 {
		return MessageSender{}
	}
	agent, model := taskSender(senders[0].Agent, senders[0].Model)
	return MessageSender{Agent: agent, Model: model}
}

func taskSender(agent, model string) (string, string) {
	if !TaskProviders[agent] {
		return "", ""
	}
	return agent, clip(strings.Join(strings.Fields(model), " "), 80)
}

func startTaskSender(r StartTaskRequest) (string, string) {
	if r.ByOwner {
		return AudienceOwner, ""
	}
	return taskSender(r.SenderAgent, r.SenderModel)
}

// ValidTaskModel accepts a CLI model ID or an explicit Messenger effort selection.
func ValidTaskModel(name string) bool { _, _, err := modelcatalog.Split(name); return err == nil }

// StartTask records a task and its first run's launch intent in one
// transaction, before anything is launched. The task runs in the project's
// folder on the chosen computer; a computer without a folder for the project,
// or without the agent, refuses it. A task for another computer of the
// network is sent to it (network.go). It returns the task ID and whether it
// was newly created.
func (s *Store) StartTask(r StartTaskRequest) (string, bool, error) {
	if s.split != nil {
		return startSplitTask(context.Background(), s.db, s.split.open, r)
	}
	r, err := normalizeStartTask(r)
	if err != nil {
		return "", false, err
	}
	var id string
	var created bool
	err = s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		if r.Computer == "" {
			r.Computer = computer
		}
		id, err = existingStartTask(tx, r)
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		r.Rules, err = startProjectRules(tx, r.Project)
		if err != nil {
			return err
		}
		if r.Computer != computer {
			id, err = startRemoteTask(tx, r)
		} else {
			id, err = startLocalTask(tx, r, computer, nil, false)
		}
		created = err == nil
		return err
	})
	return id, created, err
}

func ValidTaskAccess(access string) bool {
	return access == "" || access == "standard" || access == "full"
}

func normalizeStartTask(r StartTaskRequest) (StartTaskRequest, error) {
	if !ValidTaskAccess(r.Access) {
		return r, fmt.Errorf("%w: invalid task access", ErrRejected)
	}
	r.Text = strings.TrimSpace(r.Text)
	if r.OpID == "" || len(r.OpID) > 128 || r.Text == "" || utf8.RuneCountInString(r.Text) > MaxTaskText {
		return r, fmt.Errorf("%w: start_task needs an operation id and a task text of 1..%d characters", ErrRejected, MaxTaskText)
	}
	if !TaskProviders[r.Provider] {
		return r, fmt.Errorf("%w: unsupported agent %q", ErrRejected, r.Provider)
	}
	r.Model = strings.TrimSpace(r.Model)
	if !ValidTaskModel(r.Model) {
		return r, fmt.Errorf("%w: model must be a CLI ID or a selection such as gpt-6-astra[effort=high]", ErrRejected)
	}
	lock, ok := normalizeLock(r.Lock)
	if !ok {
		return r, fmt.Errorf("%w: lock must be a short one-line resource name (at most %d characters)", ErrRejected, MaxTaskLock)
	}
	r.Lock = lock
	var err error
	if r.Attachments, err = normalizeTaskAttachments(r.Attachments); err != nil {
		return r, err
	}
	return r, nil
}

func existingStartTask(tx *sql.Tx, r StartTaskRequest) (string, error) {
	var id string
	var old struct{ computer, provider, title, text, model, lock, sender, access string }
	err := tx.QueryRow(`SELECT id,computer,provider,title,text,COALESCE(model,''),resource,COALESCE(sender_agent,''),requested_access FROM tasks WHERE project=? AND op_id=?`, r.Project, r.OpID).Scan(&id, &old.computer, &old.provider, &old.title, &old.text, &old.model, &old.lock, &old.sender, &old.access)
	if err != nil {
		return id, err
	}
	if old.access != r.Access || old.computer != r.Computer || old.provider != r.Provider || old.text != r.Text || old.title != taskTitle(r.Title, r.Text) || old.model != r.Model || old.lock != r.Lock || (old.sender == AudienceOwner) != r.ByOwner {
		return id, fmt.Errorf("%w: this operation id was used for a different task", ErrRejected)
	}
	files, err := getTaskAttachments(tx, id)
	if err != nil {
		return id, err
	}
	if !sameTaskAttachments(files, r.Attachments) {
		return id, fmt.Errorf("%w: this operation id was used with different attachments", ErrRejected)
	}
	return id, nil
}

func startProjectRules(tx *sql.Tx, project string) (string, error) {
	var rules string
	err := tx.QueryRow(`SELECT worker_rules FROM projects WHERE name=? AND removed_at IS NULL`, project).Scan(&rules)
	if errors.Is(err, sql.ErrNoRows) {
		err = fmt.Errorf("%w: unknown project", ErrRejected)
	}
	return rules, err
}

// startLocalTask records a task of this computer and its first run's launch
// intent. origin is set for a task another computer started (T-037).
func startLocalTask(tx *sql.Tx, r StartTaskRequest, computer string, origin *netLink, coordinatorModel bool) (string, error) {
	if r.teamCheckout != "" {
		if err := refuseBusyCheckout(tx, r.teamCheckout); err != nil {
			return "", err
		}
	}
	setup, err := prepareLocalTask(tx, r, computer, origin != nil, coordinatorModel)
	if err != nil {
		return "", err
	}
	return recordLocalTask(tx, r, computer, origin, setup)
}

type localTaskConfig struct {
	folder     string
	agent      ComputerAgent
	fullAccess bool
}

func prepareLocalTask(tx *sql.Tx, r StartTaskRequest, computer string, fromNetwork, coordinatorModel bool) (localTaskConfig, error) {
	var cfg localTaskConfig
	if err := tx.QueryRow(`SELECT folder FROM project_folders WHERE project=? AND computer=?`, r.Project, computer).Scan(&cfg.folder); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return cfg, fmt.Errorf("%w: this computer has no folder for the project; the owner chooses it in the window", ErrRejected)
		}
		return cfg, err
	}
	if r.teamCheckout != "" && cfg.folder != r.teamCheckout {
		return cfg, fmt.Errorf("%w: team checkout changed", ErrRejected)
	}
	if info, err := os.Stat(cfg.folder); err != nil || !info.IsDir() {
		return cfg, fmt.Errorf("%w: the project folder is missing on this computer", ErrRejected)
	}
	if pending, err := hasPendingUpdate(tx); err != nil {
		return cfg, err
	} else if pending {
		return cfg, fmt.Errorf("%w: this computer is waiting to install a Messenger update and takes no new tasks", ErrRejected)
	}
	var models string
	var fullAccess int
	var paused int
	if err := tx.QueryRow(`SELECT cli_path,environment,profile,models,full_access,paused FROM computer_agents WHERE computer=? AND provider=?`, computer, r.Provider).Scan(&cfg.agent.CLI, &cfg.agent.Environment, &cfg.agent.Profile, &models, &fullAccess, &paused); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return cfg, fmt.Errorf("%w: agent %s is not set up on this computer", ErrRejected, adapters.ProviderTitle(r.Provider))
		}
		return cfg, err
	}
	if paused != 0 {
		return cfg, errAgentPaused(r.Provider)
	}
	if link := agentLinkFor(r.Provider, cfg.agent.CLI); link != "" {
		cfg.agent.CLI = link
		if _, err := tx.Exec(`UPDATE computer_agents SET cli_path=? WHERE computer=? AND provider=?`, link, computer, r.Provider); err != nil {
			return cfg, err
		}
	}
	if r.teamCheckout != "" {
		cfg.agent.Profile = "messenger-only"
	}
	if coordinatorModel {
		if _, _, err := modelcatalog.Resolve(r.Provider, r.Model); err != nil {
			return cfg, fmt.Errorf("%w: %v", ErrRejected, err)
		}
	} else if err := modelAllowed(r.Provider, r.Model, splitModels(models)); err != nil {
		return cfg, err
	}
	cfg.fullAccess = fullAccess != 0 && r.Access != "standard"
	if cfg.fullAccess && fromNetwork {
		// Network tasks also need the owner's explicit permission (T-094).
		on, err := netFullAccess(tx)
		if err != nil {
			return cfg, err
		}
		cfg.fullAccess = on
	}
	return cfg, nil
}

func recordLocalTask(tx *sql.Tx, r StartTaskRequest, computer string, origin *netLink, cfg localTaskConfig) (string, error) {
	id, err := randomID()
	if err != nil {
		return "", err
	}
	id = "task-" + id[:16]
	var session sql.NullString
	if r.Provider == "claude" {
		// Claude takes a caller-chosen ID, recorded before launch. Codex and
		// Cursor issue their own; it is bound once from the first run's events.
		uuid, err := NewSessionUUID()
		if err != nil {
			return "", err
		}
		session = sql.NullString{String: uuid, Valid: true}
	}
	at := now()
	sender, senderModel := startTaskSender(r)
	if _, err := tx.Exec(`INSERT INTO tasks(id,project,op_id,computer,provider,cli_path,environment,profile,folder,title,text,state,session_id,created_at,updated_at,model,sender_agent,sender_model,requested_access) VALUES (?,?,?,?,?,?,?,?,?,?,?,'running',?,?,?,?,?,?,?)`,
		id, r.Project, r.OpID, computer, r.Provider, cfg.agent.CLI, cfg.agent.Environment, cfg.agent.Profile, cfg.folder, taskTitle(r.Title, r.Text), r.Text, nullString(session), at, at, r.Model, sender, senderModel, r.Access); err != nil {
		return "", err
	}
	if cfg.fullAccess {
		if _, err := tx.Exec(`UPDATE tasks SET full_access=1 WHERE id=?`, id); err != nil {
			return "", err
		}
	}
	if r.Rules != "" {
		if _, err := tx.Exec(`UPDATE tasks SET rules=? WHERE id=?`, r.Rules, id); err != nil {
			return "", err
		}
	}
	if r.Lock != "" {
		if _, err := tx.Exec(`UPDATE tasks SET resource=? WHERE id=?`, r.Lock, id); err != nil {
			return "", err
		}
	}
	if origin != nil {
		if _, err := tx.Exec(`UPDATE tasks SET origin_broker=?,origin_peer=?,origin_task=? WHERE id=?`, origin.broker, origin.peer, origin.task, id); err != nil {
			return "", err
		}
	}
	if err := putTaskAttachments(tx, id, r.Attachments); err != nil {
		return "", err
	}
	if err := insertTaskRun(tx, id, 1, "start", r.Text); err != nil {
		return "", err
	}
	if r.ByOwner && (origin == nil || r.remoteCoordinator) {
		if err := enableChatCoordinator(tx, r.Project, id, r.Text); err != nil {
			return "", err
		}
	}
	return id, insertTaskEvent(tx, r.Project, id, AudienceLog, "started", taskTitle(r.Title, r.Text), "")
}

func insertTaskRun(tx *sql.Tx, task string, ordinal int, kind, input string, senders ...MessageSender) error {
	id, err := randomID()
	if err != nil {
		return err
	}
	receipt, err := randomID()
	if err != nil {
		return err
	}
	run := "run-" + id[:16]
	sender := coordinatorSender(AudienceCoordinator, senders)
	if kind == "continue" && len(senders) > 0 && senders[0].Agent == AudienceOwner {
		sender = MessageSender{Agent: AudienceOwner}
	}
	if _, err = tx.Exec(`INSERT INTO task_runs(id,task_id,ordinal,kind,input,receipt,state,created_at,sender_agent,sender_model) VALUES (?,?,?,?,?,?,'intent',?,?,?)`, run, task, ordinal, kind, input, receipt, now(), sender.Agent, sender.Model); err != nil {
		return err
	}
	// An automatic continuation takes one message from the queue. Answers
	// and explicit continuations still take the pending context with them.
	if ordinal > 1 {
		if _, err := tx.Exec(`UPDATE task_owner_notes SET state='pending',run_id=NULL WHERE task_id=? AND state='steer_requested'`, task); err != nil {
			return err
		}
		var note string
		if kind == "note" {
			if err := tx.QueryRow(`SELECT id FROM task_owner_notes
 WHERE task_id=? AND state='pending' ORDER BY rowid LIMIT 1`, task).Scan(&note); err != nil {
				return err
			}
		}
		if err := notifyPendingOwnerNotes(tx, task, "delivered", note); err != nil {
			return err
		}
		notes, err := tx.Exec(`UPDATE task_owner_notes SET run_id=?, state=CASE
 WHEN EXISTS(SELECT 1 FROM task_shared_notes WHERE operation=task_owner_notes.op_id) THEN 'sent'
 ELSE 'delivered' END WHERE task_id=? AND state='pending' AND (?='' OR id=?)`, run, task, note, note)
		if err != nil {
			return err
		}
		changed, err := notes.RowsAffected()
		if err != nil || changed == 0 {
			return err
		}
		return enableChatCoordinatorFromNotes(tx, task, run)
	}
	return err
}

const taskColumns = `id,project,computer,provider,profile,folder,title,text,state,COALESCE(session_id,''),detail,created_at,updated_at,COALESCE(finished_at,''),cli_path,environment,cancel_requested,version,COALESCE(model,''),COALESCE(ran_model,''),COALESCE(failure_reason,''),COALESCE(failure_reset,''),origin_peer IS NOT NULL,full_access,sender_agent,sender_model,requested_access,archive_state,archive_version,
CASE WHEN session_id IS NOT NULL AND state IN ('cancelled','interrupted','blocked')
 THEN EXISTS(SELECT 1 FROM task_runs WHERE task_id=tasks.id AND ordinal=1 AND (identity_bound=1 OR pid IS NOT NULL))
 ELSE session_id IS NOT NULL END,
CASE WHEN state='cancelled' AND detail LIKE '` + remoteCloseUnconfirmedPrefix + `%' AND remote_task IS NOT NULL AND origin_peer IS NULL
 THEN EXISTS(SELECT 1 FROM task_events WHERE project=tasks.project AND task_id=tasks.id AND kind='late_report'
   AND rtrim(created_at,'Z')>=rtrim(tasks.finished_at,'Z'))
 ELSE 0 END`

func scanTask(scan func(...any) error) (Task, error) {
	var t Task
	var cancel, origin, full int
	err := scan(&t.ID, &t.Project, &t.Computer, &t.Provider, &t.Profile, &t.Folder, &t.Title, &t.Text, &t.State, &t.SessionID, &t.Detail, &t.CreatedAt, &t.UpdatedAt, &t.FinishedAt, &t.CLI, &t.Environment, &cancel, &t.Version, &t.Model, &t.RanModel, &t.FailureReason, &t.FailureReset, &origin, &full, &t.SenderAgent, &t.SenderModel, &t.RequestedAccess, &t.archiveState, &t.archiveVersion, &t.launchedSession, &t.remoteTerminalReport)
	t.CancelRequested, t.FromNetwork, t.FullAccess = cancel != 0, origin != 0, full != 0
	return t, err
}

func openQuestion(tx interface{ QueryRow(string, ...any) *sql.Row }, task string) (*TaskQuestion, error) {
	var q TaskQuestion
	err := tx.QueryRow(`SELECT id,task_id,audience,text,state FROM task_questions WHERE task_id=? AND state='open' ORDER BY rowid DESC LIMIT 1`, task).Scan(&q.ID, &q.TaskID, &q.Audience, &q.Text, &q.State)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &q, nil
}

// TaskByID reads one task with its open question.
func (s *Store) TaskByID(id string) (Task, error) {
	if s.split != nil {
		project, err := s.storeForTask(id)
		if err != nil {
			return Task{}, err
		}
		return project.TaskByID(id)
	}
	// Read the task and question from one snapshot while a worker writes.
	tx, err := s.db.BeginTx(context.Background(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Task{}, err
	}
	defer tx.Rollback()
	t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, id).Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return Task{}, fmt.Errorf("%w: unknown task", ErrRejected)
	}
	if err != nil {
		return t, err
	}
	t.OpenQuestion, err = openQuestion(tx, id)
	return t, err
}

// Tasks lists a project's tasks, newest first. An empty project lists all.
func (s *Store) Tasks(project string, limit int) ([]Task, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	if s.split != nil {
		if project != "" {
			store, err := s.projectStore(project)
			if err != nil {
				return nil, err
			}
			return store.Tasks(project, limit)
		}
		return s.splitTasks(limit)
	}
	var out []Task
	err := s.tx(func(tx *sql.Tx) error {
		rows, err := tx.Query(`SELECT `+taskColumns+` FROM tasks WHERE (?='' OR project=?) ORDER BY created_at DESC, rowid DESC LIMIT ?`, project, project, limit)
		if err != nil {
			return err
		}
		for rows.Next() {
			t, err := scanTask(rows.Scan)
			if err != nil {
				rows.Close()
				return err
			}
			out = append(out, t)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for i := range out {
			if out[i].OpenQuestion, err = openQuestion(tx, out[i].ID); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

func (s *Store) splitTasks(limit int) ([]Task, error) {
	files, err := splitProjectFiles(context.Background(), s.db)
	if err != nil {
		return nil, err
	}
	var tasks []Task
	for _, file := range files {
		db, err := s.split.open(file)
		if err != nil {
			return nil, err
		}
		inProject, err := (&Store{db: db}).Tasks("", limit)
		if err != nil {
			return nil, err
		}
		tasks = append(tasks, inProject...)
		sort.SliceStable(tasks, func(i, j int) bool {
			return tasks[i].CreatedAt > tasks[j].CreatedAt
		})
		tasks = tasks[:min(len(tasks), limit)]
	}
	return tasks, nil
}

const runColumns = `id,task_id,ordinal,kind,input,receipt,state,COALESCE(reservation,''),COALESCE(pid,0),COALESCE(pgid,0),COALESCE(start_token,''),COALESCE(boot_id,''),COALESCE(disposition,''),COALESCE(disposition_text,''),detail`

func scanRun(scan func(...any) error) (TaskRun, error) {
	var r TaskRun
	err := scan(&r.ID, &r.TaskID, &r.Ordinal, &r.Kind, &r.Input, &r.Receipt, &r.State, &r.Reservation, &r.Observation.PID, &r.Observation.PGID, &r.Observation.StartToken, &r.Observation.BootID, &r.Disposition, &r.DispositionText, &r.Detail)
	return r, err
}

// TaskRuns lists a task's runs in order.
func (s *Store) TaskRuns(task string) ([]TaskRun, error) {
	var out []TaskRun
	err := s.tx(func(tx *sql.Tx) error {
		rows, err := tx.Query(`SELECT `+runColumns+` FROM task_runs WHERE task_id=? ORDER BY ordinal`, task)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			r, err := scanRun(rows.Scan)
			if err != nil {
				return err
			}
			out = append(out, r)
		}
		return rows.Err()
	})
	return out, err
}

// TaskRun reads one run.
func (s *Store) TaskRun(id string) (TaskRun, error) {
	if s.split != nil {
		project, err := s.storeForRun(id)
		if err != nil {
			return TaskRun{}, err
		}
		return project.TaskRun(id)
	}
	var r TaskRun
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		r, err = scanRun(tx.QueryRow(`SELECT `+runColumns+` FROM task_runs WHERE id=?`, id).Scan)
		return err
	})
	return r, err
}

// NextTaskRunIntents lists runs that are recorded but not launched, oldest
// first. Reading them never launches anything.
func (s *Store) NextTaskRunIntents(limit int) ([]string, error) {
	if s.split != nil {
		return s.nextSplitRunIntents(limit)
	}
	// A task with a lock waits while an earlier open task with the same
	// lock is on this computer (T-072).
	rows, err := s.db.Query(`SELECT r.id FROM task_runs r JOIN tasks t ON t.id=r.task_id WHERE r.state='intent' AND t.state='running'
 AND NOT EXISTS (`+lockHolderQuery+`)
 ORDER BY r.created_at,r.rowid LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return out, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func runTask(tx *sql.Tx, run string) (TaskRun, Task, error) {
	r, err := scanRun(tx.QueryRow(`SELECT `+runColumns+` FROM task_runs WHERE id=?`, run).Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return r, Task{}, fmt.Errorf("%w: unknown run", ErrRejected)
	}
	if err != nil {
		return r, Task{}, err
	}
	t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, r.TaskID).Scan)
	return r, t, err
}

func setRunState(tx *sql.Tx, run, state, detail string, from ...string) error {
	var current string
	if err := tx.QueryRow(`SELECT state FROM task_runs WHERE id=?`, run).Scan(&current); err != nil {
		return err
	}
	if !contains(from, current) {
		return fmt.Errorf("%w: run is %s", ErrRejected, current)
	}
	_, err := tx.Exec(`UPDATE task_runs SET state=?,detail=? WHERE id=?`, state, detail, run)
	return err
}

func setTaskState(tx *sql.Tx, task, state, detail string) error {
	// A task that stops keeps the owner's waiting notes as undelivered;
	// nothing sends them again by itself (T-085).
	switch state {
	case "done", "failed", "cancelled", "blocked", "interrupted":
		if err := notifyPendingOwnerNotes(tx, task, "undelivered", ""); err != nil {
			return err
		}
		if err := updateSharedNotes(tx, task, "", "undelivered"); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE task_owner_notes SET state='undelivered' WHERE task_id=? AND state='pending'`, task); err != nil {
			return err
		}
	}
	finished := sql.NullString{}
	if finishedTask(state) {
		finished = sql.NullString{String: now(), Valid: true}
	}
	_, err := tx.Exec(`UPDATE tasks SET state=?,detail=?,updated_at=?,version=version+1,finished_at=COALESCE(?,finished_at),failure_reason=NULL,failure_reset=NULL,
context_snapshot=CASE WHEN state<>'running' AND ?='running' AND context_snapshot IS NOT NULL
 THEN json_object('ordinal',json_extract(context_snapshot,'$.ordinal')+1,'sequence',0) ELSE context_snapshot END,
remote_live_tokens=CASE WHEN ?='running' THEN remote_live_tokens END,
hidden_at=CASE WHEN archive_state='removed' THEN COALESCE(hidden_at,?) ELSE hidden_at END WHERE id=?`, state, detail, now(), nullString(finished), state, state, nullString(finished), task)
	return err
}

// Failure reasons a run can report (T-034). They match the adapters'
// classes; anything else is stored as "other".
var failureReasons = map[string]bool{"usage_limit": true, "rate_limit": true, "overload": true, "sign_in": true, "other": true}

// failedRunWhy says in plain words why a run that ended was not accepted
// (T-091), so the owner knows what to do; the raw evidence follows it.
func failedRunWhy(ev RunEvidence, identity bool, disposition string) string {
	switch {
	case ev.Reason == "sign_in":
		return "the agent is not signed in on this computer"
	case ev.Reason == "overload":
		return "the model provider was overloaded before confirming the worker's turn"
	case ev.Reason == "usage_limit" || ev.Reason == "rate_limit":
		return "the agent stopped at a provider limit"
	case !ev.ExitObserved:
		return "the agent program's exit was not observed"
	case !identity:
		return "the agent answered in a different conversation than the one Messenger started, so its result cannot be trusted"
	case ev.ExitCode != 0:
		return fmt.Sprintf("the agent program stopped with an error (exit code %d)", ev.ExitCode)
	case !ev.ProviderOK:
		return "the agent did not report a successful end of its work; it may have crashed or been stopped"
	case disposition == "":
		return "the worker ended without sending its report or a question through Messenger (report, ask or ask_owner were never called); with the owner's consent continue_task asks the same conversation to send it"
	}
	return "the run was not accepted"
}

// failureNote is the coordinator line that explains a failure reason. It
// says what to tell the owner; nothing is ever started again by itself.
func failureNote(reason, reset string) string {
	switch reason {
	case "usage_limit":
		if reset != "" {
			return "Reason: usage limit; it resets at " + reset + ". Tell the owner the reset time; do not start this task again before it."
		}
		return "Reason: usage limit; no reset time was reported. Tell the owner; do not start this task again until they decide."
	case "rate_limit":
		return "Reason: rate limit. Tell the owner; do not start this task again by yourself."
	case "overload":
		return "Reason: the provider is overloaded. Tell the owner; do not start this task again by yourself."
	case "sign_in":
		return "Reason: the agent CLI is not signed in on this computer. Ask the owner to sign in."
	}
	return ""
}

// BeginTaskRun is committed BEFORE the reservation and exec. From here a
// crash leaves the run interrupted; it is never launched again.
func (s *Store) BeginTaskRun(run, reservation string) (TaskRun, Task, error) {
	if s.split != nil {
		ctx := context.Background()
		store, err := s.storeForRun(run)
		if err != nil {
			return TaskRun{}, Task{}, err
		}
		var project string
		if err := store.db.QueryRow("SELECT project FROM project_snapshot").Scan(&project); err != nil {
			return TaskRun{}, Task{}, err
		}
		r, t, err := beginSplitLocalRun(ctx, s.db, s.split.open, project, run, reservation)
		if err == nil {
			s.split.mu.Lock()
			s.split.runs[run] = projectMigrationFile(project)
			s.split.mu.Unlock()
		}
		return r, t, err
	}
	var r TaskRun
	var t Task
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		r, t, err = runTask(tx, run)
		if err != nil {
			return err
		}
		var conflict bool
		if err := tx.QueryRow(`SELECT EXISTS(`+lockHolderQuery+`) FROM tasks t WHERE t.id=?`, t.ID).Scan(&conflict); err != nil {
			return err
		}
		if conflict {
			return ErrRejected
		}
		return beginTaskRunTx(tx, tx, &r, &t, reservation)
	})
	return r, t, err
}

func beginTaskRunTx(machine, tx *sql.Tx, r *TaskRun, t *Task, reservation string) error {
	if t.State != "running" {
		return fmt.Errorf("%w: task is %s", ErrRejected, t.State)
	}
	if p, err := isPaused(machine); err != nil || p {
		if err == nil {
			err = ErrPaused
		}
		return err
	}
	if t.FromNetwork {
		links, err := taskLink(tx, t.ID)
		if err != nil {
			return err
		}
		if strings.HasPrefix(links.origin.broker, "team:") {
			g, err := checkTeamGrant(machine, *links.origin, t.Project)
			if err == nil {
				var models []string
				if models, err = teamModels(machine, g); err == nil {
					_, err = offeredTeamModel(models, t.Model)
				}
			}
			if err != nil && !errors.Is(err, ErrRejected) {
				return err
			}
			folder, pathErr := CanonicalFolder(t.Folder)
			if err != nil || pathErr != nil || folder != t.Folder || g.Folder != t.Folder || t.SenderAgent == AudienceOwner || t.FullAccess || t.Provider != "claude" || t.Profile != "messenger-only" {
				t.TeamRefusal = "командное разрешение на запуск отозвано"
			}
		}
	}
	if t.CancelRequested {
		if err := setRunState(tx, r.ID, "cancelled", "cancelled before launch", "intent"); err != nil {
			return err
		}
		if err := setTaskState(tx, t.ID, "cancelled", "cancelled before launch"); err != nil {
			return err
		}
		if err := insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "cancelled", "cancelled before the run started", ""); err != nil {
			return err
		}
		return ErrCancelled
	}
	// A follow-up or an answer is a new run the owner or coordinator
	// asked for now: it takes the agent's current «Любые команды», so
	// turning it on helps a task started before (T-056). Without the
	// agent row the task keeps what it had.
	if t.RequestedAccess != "" || r.Kind == "answer" || r.Kind == "continue" || r.Kind == "note" {
		var full int
		err := machine.QueryRow(`SELECT full_access FROM computer_agents WHERE computer=? AND provider=?`, t.Computer, t.Provider).Scan(&full)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if t.RequestedAccess == "standard" || (t.RequestedAccess != "" && errors.Is(err, sql.ErrNoRows)) {
			full = 0
			err = nil
		}
		if err == nil && full != 0 && t.FromNetwork {
			on, nerr := netFullAccess(machine)
			if nerr != nil {
				return nerr
			}
			if !on {
				full = 0
			}
		}
		if err == nil && (full != 0) != t.FullAccess {
			if _, err := tx.Exec(`UPDATE tasks SET full_access=? WHERE id=?`, full, t.ID); err != nil {
				return err
			}
			t.FullAccess = full != 0
		}
	}
	if cli := grokBuildCLI(t.Provider, t.CLI); cli != t.CLI {
		if _, err := tx.Exec(`UPDATE tasks SET cli_path=? WHERE id=?`, cli, t.ID); err != nil {
			return err
		}
		t.CLI = cli
	}
	if err := setRunState(tx, r.ID, "launching", "process may start; never launched again", "intent"); err != nil {
		return err
	}
	_, err := tx.Exec(`UPDATE task_runs SET reservation=?, launched_at=? WHERE id=?`, reservation, now(), r.ID)
	r.State, r.Reservation = "launching", reservation
	return err
}

// ErrCancelled means the task was cancelled before the run launched.
var ErrCancelled = errors.New("task cancelled")

// TaskRunNotStarted is only for a definite OS refusal before the executable
// ran. The task fails; nothing is launched again automatically.
func (s *Store) TaskRunNotStarted(run, reason string) error {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return err
		}
		err = project.TaskRunNotStarted(run, reason)
		if err == nil {
			s.split.forgetRun(run)
		}
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		r, t, err := runTask(tx, run)
		if err != nil {
			return err
		}
		if r.Observation.PID != 0 {
			return fmt.Errorf("%w: a process was recorded", ErrRejected)
		}
		if err := setRunState(tx, run, "failed", "not started: "+reason, "launching"); err != nil {
			return err
		}
		if err := setTaskState(tx, t.ID, "failed", "the agent program did not start: "+reason); err != nil {
			return err
		}
		return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "failed", "the agent program did not start: "+reason, "")
	})
}

// RecordTaskRunProcess stores the observed process. Tools stay closed until
// the conversation identity is bound.
func (s *Store) RecordTaskRunProcess(run string, obs platform.Observation) error {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return err
		}
		return project.RecordTaskRunProcess(run, obs)
	}
	if obs.PID <= 0 || obs.PGID <= 1 || obs.StartToken == "" || obs.BootID == "" {
		return fmt.Errorf("%w: incomplete process observation", ErrRejected)
	}
	return s.tx(func(tx *sql.Tx) error {
		if err := setRunState(tx, run, "running", "process observed", "launching"); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE task_runs SET pid=?,pgid=?,start_token=?,boot_id=? WHERE id=?`, obs.PID, obs.PGID, obs.StartToken, obs.BootID, run); err != nil {
			return err
		}
		return reportFirstTaskLaunch(tx, run)
	})
}

// SetTaskRunModel records the model a run's CLI reported at its start
// (T-108). It is shown to people only and decides nothing.
func (s *Store) SetTaskRunModel(run, model string) error {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return err
		}
		return project.SetTaskRunModel(run, model)
	}
	model = strings.TrimSpace(model)
	if model == "" || len(model) > 120 {
		return nil
	}
	return s.tx(func(tx *sql.Tx) error { return setTaskRunModel(tx, run, model) })
}

// ClearTaskRunModel removes the previous observation when a new process
// resumes a task, since its CLI defaults may have changed.
func (s *Store) ClearTaskRunModel(run string) error {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return err
		}
		return project.ClearTaskRunModel(run)
	}
	return s.tx(func(tx *sql.Tx) error { return setTaskRunModel(tx, run, "") })
}

func setTaskRunModel(tx *sql.Tx, run, model string) error {
	var task, previous string
	err := tx.QueryRow(`SELECT t.id,COALESCE(t.ran_model,'') FROM task_runs r JOIN tasks t ON t.id=r.task_id WHERE r.id=?
AND NOT EXISTS (SELECT 1 FROM task_runs newer WHERE newer.task_id=t.id AND newer.ordinal>r.ordinal AND newer.launched_at IS NOT NULL)`, run).Scan(&task, &previous)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if previous == model {
		return nil
	}
	if _, err := tx.Exec(`UPDATE tasks SET ran_model=?,version=version+1 WHERE id=?`, model, task); err != nil {
		return err
	}
	if _, _, err := modelcatalog.SplitReported(model); err != nil {
		return nil
	}
	link, err := taskLink(tx, task)
	if err != nil || link.origin == nil {
		return err
	}
	op, err := randomID()
	if err != nil {
		return err
	}
	origin := link.origin
	return enqueueNet(tx, origin.broker, origin.peer, "ran_model."+op, task, netBody{Kind: "ran_model", Task: origin.task, Model: model})
}

// BindTaskSession checks the conversation ID the CLI reported. A Claude task
// and every resumed run must match the recorded ID exactly. A new Codex task
// binds the first ID once; an ID already bound to another task is refused.
func (s *Store) BindTaskSession(run, session string) error {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return err
		}
		return project.BindTaskSession(run, session)
	}
	if session == "" || len(session) > 128 || strings.TrimSpace(session) != session {
		return fmt.Errorf("%w: invalid conversation id", ErrRejected)
	}
	return s.tx(func(tx *sql.Tx) error {
		r, t, err := runTask(tx, run)
		if err != nil {
			return err
		}
		if r.State != "running" {
			return fmt.Errorf("%w: run is %s", ErrRejected, r.State)
		}
		var bound int
		if err := tx.QueryRow(`SELECT identity_bound FROM task_runs WHERE id=?`, run).Scan(&bound); err != nil {
			return err
		}
		if bound != 0 {
			var current string
			_ = tx.QueryRow(`SELECT COALESCE(session_id,'') FROM tasks WHERE id=?`, t.ID).Scan(&current)
			if current == session {
				return nil
			}
			return fmt.Errorf("%w: a second conversation id was reported", ErrIdentity)
		}
		if t.SessionID == "" {
			if (t.Provider != "codex" && t.Provider != "cursor" && t.Provider != "antigravity") || r.Ordinal != 1 {
				return fmt.Errorf("%w: no recorded conversation to resume", ErrIdentity)
			}
			var other int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM tasks WHERE provider=? AND environment=? AND session_id=?`, t.Provider, t.Environment, session).Scan(&other); err != nil {
				return err
			}
			if other != 0 {
				return fmt.Errorf("%w: conversation already belongs to another task", ErrIdentity)
			}
			if _, err := tx.Exec(`UPDATE tasks SET session_id=? WHERE id=? AND session_id IS NULL`, session, t.ID); err != nil {
				return err
			}
		} else if t.SessionID != session {
			return fmt.Errorf("%w: expected the recorded conversation", ErrIdentity)
		}
		_, err = tx.Exec(`UPDATE task_runs SET identity_bound=1 WHERE id=?`, run)
		return err
	})
}

// ErrIdentity means the CLI used a different conversation than recorded.
var ErrIdentity = errors.New("conversation identity mismatch")

// taskRunForReceipt finds the run a worker tool call belongs to. Its tools
// work only while the run is running and its identity is bound; a receipt of
// a finished run is refused.
func taskRunForReceipt(tx *sql.Tx, run, receipt string) (TaskRun, Task, error) {
	r, t, err := runTask(tx, run)
	if err != nil {
		return r, t, err
	}
	var bound int
	if err := tx.QueryRow(`SELECT identity_bound FROM task_runs WHERE id=?`, run).Scan(&bound); err != nil {
		return r, t, err
	}
	if receipt == "" || receipt != r.Receipt || r.State != "running" || bound != 1 {
		return r, t, fmt.Errorf("%w: this run's tools are closed", ErrRejected)
	}
	return r, t, nil
}

// TaskBrief is what read_task returns to the worker.
type TaskBrief struct {
	TaskID   string `json:"task_id"`
	Project  string `json:"project"`
	Folder   string `json:"folder"`
	Title    string `json:"title"`
	Task     string `json:"task,omitempty"`
	Answer   string `json:"answer,omitempty"`
	Question string `json:"question,omitempty"`
	Run      int    `json:"run"`
	// Note is set on a resumed run whose task text was left out (T-033).
	Note string `json:"note,omitempty"`
	// Rules are the owner's standing rules for this project's workers
	// (T-050), given on every run.
	Rules string `json:"rules,omitempty"`
	// FollowUp is the coordinator's new request on a run that continues a
	// finished task (T-051).
	FollowUp string `json:"follow_up,omitempty"`
	// OwnerNotes is what the owner wrote while the task worked (T-085);
	// HeldReport is the report that was not sent because of them.
	OwnerNotes  string           `json:"owner_notes,omitempty"`
	HeldReport  string           `json:"held_report,omitempty"`
	Attachments []TaskAttachment `json:"-"`
}

// continuedTaskNote tells a continued worker what this run is.
const continuedTaskNote = "This run continues the same conversation after you finished the task. Do what follow_up asks; the task text is the one from your first read_task."

// unreadTaskNote replaces continuedTaskNote when no earlier run read the task
// (T-212).
const unreadTaskNote = "This run continues a task whose earlier run ended before it read the task, so task holds the full task text. Do the task, taking follow_up into account."

// ownerNoteTaskNote tells a worker why its run goes on after its report.
const ownerNoteTaskNote = "This run continues the same conversation. The owner (or the coordinator, where a note starts with «From the coordinator») wrote to you while you worked (owner_notes), " +
	"so your report (held_report) was not sent yet. Take what the owner wrote into account, then end the run as before " +
	"with exactly one report, ask or ask_owner; the report should cover the whole task."

// ownerNotesAlsoNote is added when owner notes come with an answer or a
// follow-up.
const ownerNotesAlsoNote = "The owner or the coordinator also wrote to you while you worked: see owner_notes."

// resumedTaskNote tells a resumed worker where its task text is.
const resumedTaskNote = "This run continues the same conversation, which already has the task from your first read_task. " +
	"Call read_task with include_task: true only if you no longer have it."

// ReadTask returns the task and, for a resumed run, the question and answer.
// A resumed run continues the same conversation, so the task text is left
// out unless includeTask asks for it (T-033).
func (s *Store) ReadTask(run, receipt string, includeTask bool) (TaskBrief, error) {
	var b TaskBrief
	err := s.tx(func(tx *sql.Tx) error {
		r, t, err := taskRunForReceipt(tx, run, receipt)
		if err != nil {
			return err
		}
		plainChat, err := plainOwnerChat(tx, t)
		if err != nil {
			return err
		}
		b = TaskBrief{TaskID: t.ID, Project: t.Project, Folder: t.Folder, Title: t.Title, Task: t.Text, Run: r.Ordinal}
		if err := tx.QueryRow(`SELECT rules FROM tasks WHERE id=?`, t.ID).Scan(&b.Rules); err != nil {
			return err
		}
		// T-212: when no earlier run read the task (the first one failed
		// before it could), the conversation lacks it: give it in full.
		var readBefore int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM task_runs WHERE task_id=? AND ordinal<? AND read_seen=1`, t.ID, r.Ordinal).Scan(&readBefore); err != nil {
			return err
		}
		unread := r.Ordinal > 1 && readBefore == 0
		includeTask = includeTask || unread
		if r.Kind == "answer" {
			if !includeTask {
				b.Task, b.Note = "", resumedTaskNote
			}
			b.Answer = r.Input
			_ = tx.QueryRow(`SELECT text FROM task_questions WHERE task_id=? AND state='answered' ORDER BY rowid DESC LIMIT 1`, t.ID).Scan(&b.Question)
		}
		if r.Kind == "continue" {
			if !includeTask {
				b.Task = ""
			}
			b.Note, b.FollowUp = continuedTaskNote, r.Input
			if unread {
				b.Note = unreadTaskNote
			}
		}
		if r.Kind == "note" {
			if !includeTask {
				b.Task = ""
			}
			b.Note = ownerNoteTaskNote
			if plainChat {
				b.Note = "This run continues the same conversation. Take the latest owner_notes into account when replying. The previous reply is in held_report."
			}
			_ = tx.QueryRow(`SELECT COALESCE(disposition_text,'') FROM task_runs WHERE task_id=? AND ordinal=?`, t.ID, r.Ordinal-1).Scan(&b.HeldReport)
		}
		if b.Attachments, err = getTaskAttachments(tx, t.ID); err != nil {
			return err
		}
		if b.Attachments, err = appendRunAttachments(tx, r, b.Attachments); err != nil {
			return err
		}
		if b.OwnerNotes, err = ownerNotesOf(tx, r.ID); err != nil {
			return err
		}
		if b.OwnerNotes != "" && r.Kind != "note" {
			b.Note = strings.TrimSpace(b.Note + " " + ownerNotesAlsoNote)
		}
		if plainChat {
			b.Note = strings.TrimSpace(b.Note + " This is a direct conversation with the owner. Answer their latest message in their language with a normal final assistant message.")
		} else if t.SenderAgent == AudienceOwner {
			b.Note = strings.TrimSpace(b.Note + " This is a direct conversation with the owner. Answer their latest message in their language. " +
				"For a conversational question, put the actual answer in report.text. Skip task receipts, delivery confirmations and boilerplate about files or tests. " +
				"For requested work, report the result and relevant checks. Use ask_owner for clarification. The owner sees the report as your reply.")
		}
		seen, err := tx.Exec(`UPDATE task_runs SET read_seen=1 WHERE id=? AND read_seen=0`, run)
		if err != nil || b.OwnerNotes == "" {
			return err
		}
		if count, err := seen.RowsAffected(); err != nil || count == 0 {
			return err
		}
		return updateSharedNotes(tx, t.ID, run, "delivered")
	})
	return b, err
}

// RecordDisposition stores the run's one terminal disposition provisionally.
// It is published only when the run is verified (FinishTaskRun). A second
// disposition is refused; repeating the identical one is a no-op.
func (s *Store) RecordDisposition(run, receipt, kind, text string) error {
	return s.RecordDispositionImages(run, receipt, kind, text, nil)
}

// RecordDispositionImages records a report or question with the pictures
// the worker attached (T-175). They are kept with the run and published
// with it.
func (s *Store) RecordDispositionImages(run, receipt, kind, text string, images []TaskImageFile) error {
	text = strings.TrimSpace(text)
	types, err := checkTaskImages(images)
	if err != nil {
		return err
	}
	if kind != DispositionReport && kind != DispositionAsk && kind != DispositionAskOwner {
		return fmt.Errorf("%w: unknown disposition", ErrRejected)
	}
	if text == "" || utf8.RuneCountInString(text) > MaxDispositionText {
		return fmt.Errorf("%w: text must be 1..%d characters", ErrRejected, MaxDispositionText)
	}
	return s.tx(func(tx *sql.Tx) error {
		r, _, err := taskRunForReceipt(tx, run, receipt)
		if err != nil {
			return err
		}
		var read int
		if err := tx.QueryRow(`SELECT read_seen FROM task_runs WHERE id=?`, run).Scan(&read); err != nil {
			return err
		}
		if read != 1 {
			return fmt.Errorf("%w: call read_task first", ErrRejected)
		}
		if r.Disposition != "" {
			if r.Disposition == kind && r.DispositionText == text {
				return nil
			}
			return fmt.Errorf("%w: this run already ended with %s; only one report or question per run", ErrRejected, r.Disposition)
		}
		if _, err = tx.Exec(`UPDATE task_runs SET disposition=?,disposition_text=? WHERE id=?`, kind, text, run); err != nil {
			return err
		}
		return insertTaskImages(tx, r.TaskID, run, images, types)
	})
}

// RunEvidence is what the supervisor observed after a run's process ended.
type RunEvidence struct {
	ExitObserved bool
	ExitCode     int
	// GroupEmpty: the process group was signalled after the exit and was then
	// observed empty. False when it could not be observed.
	GroupEmpty bool
	ProviderOK bool
	Detail     string
	// Reason is the failure class the provider reported (T-034) and ResetAt
	// its limit reset time in RFC 3339; both are only explanations.
	Reason, ResetAt string
	// Cancelled: the run was stopped on request.
	Cancelled bool
	// LastText is the worker's last message; it is shown only when the run
	// failed without a report (T-056).
	LastText string
	// FinalText is the worker's last message in full (T-087).
	FinalText string
	// ReplyText is the completed public reply, when the provider supplied one.
	ReplyText string
	// Usage is what the run spent, when its provider reported it (T-058).
	// It only informs the owner.
	Usage *TaskUsage
	// Leftover names what still runs in the run's group after the worker's
	// own process exited and the group was signalled (D-147). Set only when
	// those processes were listed and the worker is not among them.
	Leftover string
}

// FinishTaskRun verifies a run in one transaction: it revokes the receipt,
// and publishes the disposition only when identity, provider completion, exit
// 0, an empty group and exactly one disposition are all present. An ordinary
// owner chat may supply its disposition as a completed public reply. A cleanly
// observed but invalid run fails the task; unclear evidence blocks it. It
// returns the run's final state; "finished", "failed" and "cancelled" mean the
// process group was observed empty, or the worker's own exit was observed
// after its report and only named leftovers remain (D-147), so the caller may
// retire the reservation.
func (s *Store) FinishTaskRun(run string, ev RunEvidence) (string, error) {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return "", err
		}
		return project.FinishTaskRun(run, ev)
	}
	var final string
	err := s.tx(func(tx *sql.Tx) error {
		r, t, err := runTask(tx, run)
		if err != nil {
			return err
		}
		if r.State != "running" && r.State != "launching" {
			return fmt.Errorf("%w: run is %s", ErrRejected, r.State)
		}
		var bound int
		if err := tx.QueryRow(`SELECT identity_bound FROM task_runs WHERE id=?`, run).Scan(&bound); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE task_runs SET exit_observed=?,exit_code=?,group_empty=?,provider_ok=?,finished_at=? WHERE id=?`,
			boolInt(ev.ExitObserved), sql.NullInt64{Int64: int64(ev.ExitCode), Valid: ev.ExitObserved}, boolInt(ev.GroupEmpty), boolInt(ev.ProviderOK), now(), run); err != nil {
			return err
		}
		// D-147 (Q-030): once the worker recorded its report or question and
		// its own process exited, processes it left behind do not keep the
		// run open; they are named instead.
		leftover := ev.ExitObserved && !ev.GroupEmpty && !ev.Cancelled && ev.Leftover != "" && r.Disposition != ""
		clean := ev.ExitObserved && (ev.GroupEmpty || leftover)
		if err := closeRunSteers(tx, t.ID, run); err != nil {
			return err
		}
		verified := clean && bound == 1 && ev.ExitCode == 0 && ev.ProviderOK
		var plainChat, acceptedReply bool
		if verified && !ev.Cancelled && r.Disposition == "" {
			plainChat, err = plainOwnerChat(tx, t)
			if err != nil {
				return err
			}
			if reply := strings.TrimSpace(ev.ReplyText); plainChat && reply != "" {
				// Reuse the existing saved reply and delivery path, including
				// queued owner notes and reports to the initiating computer.
				r.Disposition, r.DispositionText = DispositionReport, clip(reply, MaxTaskOutput)
				if _, err := tx.Exec(`UPDATE task_runs SET disposition=?,disposition_text=? WHERE id=?`, r.Disposition, r.DispositionText, run); err != nil {
					return err
				}
				acceptedReply = true
			}
		}
		group := "empty group"
		if leftover {
			group = "worker exited, left running: " + ev.Leftover
		}
		var detail string
		switch {
		case !clean:
			final = "blocked"
			detail = "process exit or empty process group not observed; nothing is retried"
		case ev.Cancelled:
			final = "cancelled"
			detail = "cancelled; the process exited"
		case verified && r.Disposition != "":
			final = "finished"
			detail = "verified: identity, completion, exit 0, " + group + ", one " + r.Disposition
			if acceptedReply {
				detail = "verified: identity, completion, exit 0, " + group + ", final reply"
			}
		case plainChat:
			final = "failed"
			detail = "the agent finished without a final reply"
		case leftover:
			final = "failed"
			detail = failedRunWhy(ev, bound == 1, r.Disposition) + fmt.Sprintf(" (exit %d, identity %t, provider %t, disposition %q, %s)", ev.ExitCode, bound == 1, ev.ProviderOK, r.Disposition, group)
		default:
			final = "failed"
			detail = failedRunWhy(ev, bound == 1, r.Disposition) + fmt.Sprintf(" (exit %d, identity %t, provider %t, disposition %q)", ev.ExitCode, bound == 1, ev.ProviderOK, r.Disposition)
		}
		if ev.Detail != "" {
			detail += "; " + ev.Detail
		}
		if final == "failed" && r.Disposition == "" && ev.LastText != "" {
			if !plainChat {
				detail += "; no report"
			}
			detail += "; last worker message: " + ev.LastText
		}
		if err := setRunState(tx, run, final, detail, "running", "launching"); err != nil {
			return err
		}
		if leftover {
			if err := insertTaskEvent(tx, t.Project, t.ID, AudienceLog, "leftover", "the worker exited; still running on this computer: "+ev.Leftover, ""); err != nil {
				return err
			}
		}
		// T-058: add what the run spent before any event goes out, so a
		// task of another computer reports the new total with it.
		if err := addTaskUsage(tx, t.ID, ev.Usage); err != nil {
			return err
		}
		// T-087: keep the worker's full last message before any event, so
		// a task of another computer sends it ahead of its report.
		if final == "finished" || final == "failed" {
			output := ev.FinalText
			if acceptedReply {
				output = r.DispositionText
			}
			if err := saveTaskOutput(tx, t.ID, r.Ordinal, output); err != nil {
				return err
			}
		}
		switch final {
		case "finished":
			if held, err := holdForOwnerNotes(tx, t, r); err != nil || held {
				return err
			}
			return publishDisposition(tx, t, r, acceptedReply)
		case "cancelled":
			if err := setTaskState(tx, t.ID, "cancelled", "cancelled by request"); err != nil {
				return err
			}
			return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "cancelled", "the task was cancelled; its report, if any, was not published", "")
		case "failed":
			if err := setTaskState(tx, t.ID, "failed", detail); err != nil {
				return err
			}
			reason, reset := ev.Reason, ev.ResetAt
			if !failureReasons[reason] {
				reason = ""
			}
			if _, err := time.Parse(time.RFC3339, reset); err != nil || reason != "usage_limit" {
				reset = ""
			}
			if reason != "" {
				if _, err := tx.Exec(`UPDATE tasks SET failure_reason=?,failure_reset=? WHERE id=?`, reason, nullString(sql.NullString{String: reset, Valid: reset != ""}), t.ID); err != nil {
					return err
				}
			}
			text := "the run was not verified: " + detail
			if note := failureNote(reason, reset); note != "" {
				text += "\n" + note
			}
			if r.DispositionText != "" {
				text += "\nUnverified text from the worker:\n" + r.DispositionText
			}
			if text, err = withOutputNote(tx, t.ID, text); err != nil {
				return err
			}
			if text, err = withUsageNote(tx, t.ID, text); err != nil {
				return err
			}
			return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "failed", bound4000(text), "")
		default:
			if err := setTaskState(tx, t.ID, "blocked", detail); err != nil {
				return err
			}
			return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "blocked", detail, "")
		}
	})
	return final, err
}

func bound4000(text string) string {
	if utf8.RuneCountInString(text) > MaxDispositionText+1000 {
		return string([]rune(text)[:MaxDispositionText+1000])
	}
	return text
}

func publishDisposition(tx *sql.Tx, t Task, r TaskRun, plainReply bool) error {
	switch r.Disposition {
	case DispositionReport:
		if err := setTaskState(tx, t.ID, "done", "reported"); err != nil {
			return err
		}
		text, err := withOutputNote(tx, t.ID, r.DispositionText)
		if err != nil {
			return err
		}
		if text, err = withUsageNote(tx, t.ID, text); err != nil {
			return err
		}
		if text, err = imagesNote(tx, r.ID, text); err != nil {
			return err
		}
		if err := forwardImages(tx, t.ID, r.ID); err != nil {
			return err
		}
		changes, err := runReportFileChanges(tx, r.ID)
		if err != nil {
			return err
		}
		if plainReply && t.FromNetwork {
			text = clipNetworkTaskText(text)
		}
		return insertTaskEventWithChanges(tx, t.Project, t.ID, AudienceCoordinator, "report", text, "", changes)
	case DispositionAsk, DispositionAskOwner:
		audience, state := AudienceCoordinator, "waiting_coordinator"
		if r.Disposition == DispositionAskOwner || t.SenderAgent == AudienceOwner {
			audience, state = AudienceOwner, "waiting_owner"
		}
		id, err := randomID()
		if err != nil {
			return err
		}
		id = "q-" + id[:16]
		if _, err := tx.Exec(`UPDATE task_questions SET state='superseded' WHERE task_id=? AND state='open'`, t.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO task_questions(id,task_id,run_id,audience,text,state,created_at) VALUES (?,?,?,?,?,'open',?)`, id, t.ID, r.ID, audience, r.DispositionText, now()); err != nil {
			return err
		}
		if err := setTaskState(tx, t.ID, state, "waiting for an answer"); err != nil {
			return err
		}
		text, err := imagesNote(tx, r.ID, r.DispositionText)
		if err != nil {
			return err
		}
		if err := forwardImages(tx, t.ID, r.ID); err != nil {
			return err
		}
		return insertTaskEvent(tx, t.Project, t.ID, audience, "question", text, id)
	}
	return fmt.Errorf("%w: unknown disposition", ErrRejected)
}

// AnswerTask answers the task's open question and records the next run's
// launch intent, which resumes the same conversation. opID makes it
// idempotent: repeating the same answer returns without a second run. The
// question must be the newest open one and addressed to by (coordinator or
// owner); a late or stale answer is refused.
func (s *Store) AnswerTask(task, question, opID, text, by string, senders ...MessageSender) error {
	return s.taskTx(task, func(machine, tx *sql.Tx) error {
		return answerTask(machine, tx, task, question, opID, text, by, false, false, senders...)
	})
}

// answerTask answers in tx. fromNetwork is set when the computer that
// started the task sends the answer; nobody else answers such a task.
// ownerOver lets the owner answer a question to the coordinator (T-125):
// the owner comes first, and the coordinator learns of it. The coordinator
// may answer a question to the owner, usually with the owner's own words
// from its chat (T-130).
// maxNetOpID bounds an op id built for a message from another computer.
const maxNetOpID = 1024

func answerTask(machine, tx *sql.Tx, task, question, opID, text, by string, fromNetwork, ownerOver bool, senders ...MessageSender) error {
	sender := coordinatorSender(by, senders)
	text = strings.TrimSpace(text)
	// An answer from the computer that started the task carries an op id
	// built here from the network, the computer and the message: with the
	// window's own id it passed 128 characters and the owner's answer was
	// refused (T-210). Only a local caller's id is limited.
	if opID == "" || (len(opID) > 128 && !fromNetwork) || len(opID) > maxNetOpID || text == "" || utf8.RuneCountInString(text) > MaxTaskText {
		return fmt.Errorf("%w: answer needs an operation id and 1..%d characters", ErrRejected, MaxTaskText)
	}
	if by != AudienceCoordinator && by != AudienceOwner {
		return fmt.Errorf("%w: unknown answerer", ErrRejected)
	}
	{
		var qTask, audience, state string
		var oldOp, oldAnswer sql.NullString
		err := tx.QueryRow(`SELECT task_id,audience,state,answer_op,answer FROM task_questions WHERE id=?`, question).Scan(&qTask, &audience, &state, &oldOp, &oldAnswer)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && qTask != task) {
			return fmt.Errorf("%w: unknown question for this task", ErrRejected)
		}
		if err != nil {
			return err
		}
		if state == "answered" {
			if oldOp.String == opID && oldAnswer.String == text {
				return nil
			}
			return fmt.Errorf("%w: this question was already answered", ErrRejected)
		}
		if state != "open" {
			return fmt.Errorf("%w: this question is no longer open", ErrRejected)
		}
		t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, task).Scan)
		if err != nil {
			return err
		}
		direct := t.SenderAgent == AudienceOwner
		if direct && by != AudienceOwner {
			return fmt.Errorf("%w: this question is for the owner", ErrRejected)
		}
		// The coordinator may answer a question to the owner: the owner often
		// answers it in the coordinator's chat (T-130, D-112). The task shows
		// who answered.
		if audience != by && !((ownerOver || direct) && by == AudienceOwner && audience == AudienceCoordinator) && !(by == AudienceCoordinator && audience == AudienceOwner) {
			return fmt.Errorf("%w: this question is for the %s", ErrRejected, audience)
		}
		want := "waiting_coordinator"
		if audience == AudienceOwner {
			want = "waiting_owner"
		}
		if t.State != want || t.CancelRequested {
			return fmt.Errorf("%w: task is %s", ErrRejected, t.State)
		}
		link, err := taskLink(tx, task)
		if err != nil {
			return err
		}
		if link.origin != nil && !fromNetwork {
			return fmt.Errorf("%w: another computer started this task; it is answered there", ErrRejected)
		}
		var used int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM task_questions WHERE answer_op=?`, opID).Scan(&used); err != nil {
			return err
		}
		if used != 0 {
			return fmt.Errorf("%w: this operation id was used for another answer", ErrRejected)
		}
		if link.remote != nil {
			return answerRemoteTask(machine, tx, t, *link.remote, question, opID, text, by, sender)
		}
		if t.SessionID == "" {
			return fmt.Errorf("%w: no recorded conversation to resume", ErrRejected)
		}
		var ordinal int
		if err := tx.QueryRow(`SELECT MAX(ordinal) FROM task_runs WHERE task_id=?`, task).Scan(&ordinal); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE task_questions SET state='answered',answer=?,answer_op=?,answered_by=? WHERE id=?`, text, opID, by, question); err != nil {
			return err
		}
		if err := insertTaskRun(tx, task, ordinal+1, "answer", text, sender); err != nil {
			return err
		}
		if by == AudienceOwner && !fromNetwork && t.SenderAgent == AudienceOwner {
			if err := enableChatCoordinator(tx, t.Project, task, text); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`UPDATE task_runs SET op_id=? WHERE task_id=? AND ordinal=? AND EXISTS (SELECT 1 FROM message_attachments WHERE task_id=? AND op_id=?)`, opID, task, ordinal+1, task, opID); err != nil {
			return err
		}
		if err := setTaskState(tx, task, "running", "answered; the same conversation resumes"); err != nil {
			return err
		}
		answeredFor := AudienceLog
		if by == AudienceOwner {
			answeredFor = AudienceOwner
		}
		return insertTaskEvent(tx, t.Project, task, answeredFor, "answered", text, question, sender)
	}
}

// ContinueTask sends a follow-up in the saved worker conversation.
// An operation ID makes repeating the same request safe.
func (s *Store) ContinueTask(task, opID, text, by string) error {
	return s.ContinueTaskChecked(task, opID, text, by, nil)
}

// WorkerGone tells whether the recorded worker of an interrupted run is
// certainly gone, and why; an error means it is not certain (D-108).
type WorkerGone func(platform.Observation) (string, error)

// ContinueTaskChecked also accepts an explicit follow-up after interruption
// or blockage once the old worker can be confirmed gone (D-108).
func (s *Store) ContinueTaskChecked(task, opID, text, by string, gone WorkerGone, senders ...MessageSender) error {
	text = strings.TrimSpace(text)
	if opID == "" || len(opID) > 128 || text == "" || utf8.RuneCountInString(text) > MaxTaskText {
		return fmt.Errorf("%w: continue needs an operation id and 1..%d characters", ErrRejected, MaxTaskText)
	}
	if by != AudienceCoordinator {
		return fmt.Errorf("%w: only the coordinator continues a task", ErrRejected)
	}
	return s.taskTx(task, func(machine, tx *sql.Tx) error {
		link, err := taskLink(tx, task)
		if err != nil {
			return err
		}
		if link.remote != nil {
			return continueRemoteTask(machine, tx, task, *link.remote, opID, text, coordinatorSender(by, senders), TaskContinuation{})
		}
		return continueTaskTx(machine, tx, task, opID, text, gone, false, coordinatorSender(by, senders), TaskContinuation{})
	})
}

func canResumeTask(state string) bool {
	return state == "done" || state == "failed" || state == "cancelled" || state == "interrupted" || state == "blocked"
}

// continueTaskTx continues a task that runs on this computer. fromNet is
// set when the computer that started it asked (T-113).
func continueTaskTx(machine, tx *sql.Tx, task, opID, text string, gone WorkerGone, fromNet bool, sender MessageSender, options TaskContinuation) error {
	var oldTask, oldInput string
	err := tx.QueryRow(`SELECT task_id,input FROM task_runs WHERE op_id=?`, opID).Scan(&oldTask, &oldInput)
	if err == nil {
		if oldTask == task && oldInput == text {
			return checkContinuationOptions(tx, task, opID, options)
		}
		return fmt.Errorf("%w: this operation id was used for another follow-up", ErrRejected)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, task).Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("%w: unknown task", ErrRejected)
	}
	if err != nil {
		return err
	}
	stuck := t.State == "interrupted" || t.State == "blocked"
	if t.archiveState == archiveRemoved || (!fromNet && t.archiveState == archiveStored && sender.Agent != AudienceOwner) {
		return fmt.Errorf("%w: продолжить можно после восстановления задачи из архива", ErrRejected)
	}
	if !canResumeTask(t.State) || (stuck && gone == nil) {
		return fmt.Errorf("%w: this task cannot be continued while it is %s", ErrRejected, t.State)
	}
	link, err := taskLink(tx, task)
	if err != nil {
		return err
	}
	if link.remote != nil || (link.origin != nil && !fromNet) {
		return fmt.Errorf("%w: another computer's coordinator manages this task", ErrRejected)
	}
	if !t.launchedSession {
		return fmt.Errorf("%w: no recorded conversation to continue; start a new task", ErrRejected)
	}
	var paused int
	if err := machine.QueryRow(`SELECT paused FROM computer_agents WHERE computer=? AND provider=?`, t.Computer, t.Provider).Scan(&paused); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if paused != 0 {
		return errAgentPaused(t.Provider)
	}
	if t.State == "interrupted" {
		if err := closeInterruptedRuns(tx, task, gone); err != nil {
			return err
		}
	}
	if t.State == "blocked" {
		if _, err := closeStuckRuns(tx, task, gone, "failed", "blocked; closed for a follow-up: "); err != nil {
			return err
		}
	}
	var open int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM task_runs WHERE task_id=? AND state IN ('intent','launching','running','blocked','interrupted')`, task).Scan(&open); err != nil {
		return err
	}
	if open != 0 {
		return fmt.Errorf("%w: a run of this task is not finished or its outcome is unclear", ErrRejected)
	}
	if options != (TaskContinuation{}) {
		if err := applyContinuationOptions(machine, tx, t, opID, options); err != nil {
			return err
		}
	}
	var ordinal int
	if err := tx.QueryRow(`SELECT MAX(ordinal) FROM task_runs WHERE task_id=?`, task).Scan(&ordinal); err != nil {
		return err
	}
	if err := insertTaskRun(tx, task, ordinal+1, "continue", text, sender); err != nil {
		return err
	}
	if sender.Agent == AudienceOwner && !fromNet && t.SenderAgent == AudienceOwner {
		if err := enableChatCoordinator(tx, t.Project, task, text); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE task_runs SET op_id=? WHERE task_id=? AND ordinal=?`, opID, task, ordinal+1); err != nil {
		return err
	}
	if err := setTaskState(tx, task, "running", "continued; the same conversation resumes"); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE tasks SET finished_at=NULL,cancel_requested=0 WHERE id=?`, task); err != nil {
		return err
	}
	if !fromNet && t.archiveState == archiveStored {
		if err := setTaskArchiveTx(tx, task, t.Project, "", t.archiveVersion+1, nil); err != nil {
			return err
		}
	}
	return insertTaskEvent(tx, t.Project, task, AudienceLog, "continued", text, "", sender)
}

// closeInterruptedRuns closes the task's interrupted runs as failed when
// their workers are certainly gone (D-108).
func closeInterruptedRuns(tx *sql.Tx, task string, gone WorkerGone) error {
	rows, err := tx.Query(`SELECT id,COALESCE(pid,0),COALESCE(pgid,0),COALESCE(start_token,''),COALESCE(boot_id,'') FROM task_runs WHERE task_id=? AND state='interrupted'`, task)
	if err != nil {
		return err
	}
	type run struct {
		id  string
		obs platform.Observation
	}
	var runs []run
	for rows.Next() {
		var r run
		if err := rows.Scan(&r.id, &r.obs.PID, &r.obs.PGID, &r.obs.StartToken, &r.obs.BootID); err != nil {
			rows.Close()
			return err
		}
		runs = append(runs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(runs) == 0 {
		return fmt.Errorf("%w: no interrupted run to close", ErrRejected)
	}
	whys := make([]string, len(runs))
	for i, r := range runs {
		why, err := gone(r.obs)
		if err != nil {
			return fmt.Errorf("%w: the interrupted worker may still run (%v); the task stays as it is", ErrRejected, err)
		}
		whys[i] = why
	}
	for i, r := range runs {
		if err := setRunState(tx, r.id, "failed", "interrupted; closed for a follow-up: "+whys[i], "interrupted"); err != nil {
			return err
		}
	}
	return nil
}

// ErrWorkerMayRun refuses to close a stuck task whose worker may still run.
var ErrWorkerMayRun = errors.New("the worker may still run")

// closeStuckRuns settles the blocked and interrupted runs of a task whose
// workers are certainly gone (D-120). A run that may still be starting or
// running, or a worker that may still run, refuses the whole close.
func closeStuckRuns(tx *sql.Tx, task string, gone WorkerGone, state, detail string) (string, error) {
	var open int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM task_runs WHERE task_id=? AND state IN ('intent','launching','running')`, task).Scan(&open); err != nil {
		return "", err
	}
	if open != 0 {
		return "", fmt.Errorf("%w: a run of this task may still be starting or running; the task stays as it is", ErrRejected)
	}
	rows, err := tx.Query(`SELECT id,COALESCE(pid,0),COALESCE(pgid,0),COALESCE(start_token,''),COALESCE(boot_id,'') FROM task_runs WHERE task_id=? AND state IN ('blocked','interrupted')`, task)
	if err != nil {
		return "", err
	}
	type run struct {
		id  string
		obs platform.Observation
	}
	var runs []run
	for rows.Next() {
		var r run
		if err := rows.Scan(&r.id, &r.obs.PID, &r.obs.PGID, &r.obs.StartToken, &r.obs.BootID); err != nil {
			rows.Close()
			return "", err
		}
		runs = append(runs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return "", err
	}
	whys := make([]string, len(runs))
	for i, r := range runs {
		why, err := gone(r.obs)
		if err != nil {
			return "", fmt.Errorf("%w: %w (%v); the task stays as it is", ErrRejected, ErrWorkerMayRun, err)
		}
		whys[i] = why
	}
	for i, r := range runs {
		if err := setRunState(tx, r.id, state, detail+whys[i], "blocked", "interrupted"); err != nil {
			return "", err
		}
	}
	if len(whys) == 0 {
		return "no run of it was left open", nil
	}
	return whys[0], nil
}

// CancelTask cancels a task. A task that is waiting, or whose run is only
// recorded, is cancelled at once. A launched run is stopped by the
// supervisor, which signals its process group; the task is cancelled when the
// exit is observed, or blocked if it cannot be. Finished tasks are refused.
// It returns the resulting state.
func (s *Store) CancelTask(task string) (string, error) {
	var state string
	err := s.taskTx(task, func(machine, tx *sql.Tx) error {
		var err error
		state, err = cancelTask(machine, tx, task, s.gone)
		return err
	})
	return state, err
}

// cancelTask cancels in tx and returns the resulting state.
func cancelTask(machine, tx *sql.Tx, task string, gone WorkerGone) (string, error) {
	var state string
	err := func() error {
		t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, task).Scan)
		if errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("%w: unknown task", ErrRejected)
		}
		if err != nil {
			return err
		}
		state = t.State
		if link, err := taskLink(tx, task); err != nil {
			return err
		} else if link.remote != nil && t.State != "cancelled" {
			state, err = cancelRemoteTask(machine, tx, t, *link.remote)
			return err
		}
		switch t.State {
		case "cancelled":
			return nil
		case "waiting_coordinator", "waiting_owner":
			if _, err := tx.Exec(`UPDATE task_questions SET state='superseded' WHERE task_id=? AND state='open'`, task); err != nil {
				return err
			}
			state = "cancelled"
			if err := setTaskState(tx, task, state, "cancelled while waiting for an answer"); err != nil {
				return err
			}
			return insertTaskEvent(tx, t.Project, task, AudienceCoordinator, "cancelled", "the task was cancelled", "")
		case "running":
			if _, err := tx.Exec(`UPDATE tasks SET cancel_requested=1,updated_at=?,version=version+1 WHERE id=?`, now(), task); err != nil {
				return err
			}
			var launched int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM task_runs WHERE task_id=? AND state IN ('launching','running')`, task).Scan(&launched); err != nil {
				return err
			}
			if launched == 0 {
				if _, err := tx.Exec(`UPDATE task_runs SET state='cancelled',detail='cancelled before launch' WHERE task_id=? AND state='intent'`, task); err != nil {
					return err
				}
				state = "cancelled"
				if err := setTaskState(tx, task, state, "cancelled before launch"); err != nil {
					return err
				}
				return insertTaskEvent(tx, t.Project, task, AudienceCoordinator, "cancelled", "the task was cancelled before its run started", "")
			}
			state = "cancelling"
			return nil
		case "blocked", "interrupted":
			// D-120: an explicit cancel (the owner's «Закрыть», the
			// coordinator's cancel_task, or the cancel of the computer that
			// gave the task) closes it once its worker is certainly gone.
			if gone == nil {
				return fmt.Errorf("%w: task is %s", ErrRejected, t.State)
			}
			why, err := closeStuckRuns(tx, task, gone, "cancelled", "closed by an explicit cancel: ")
			if err != nil {
				return err
			}
			state = "cancelled"
			if err := setTaskState(tx, task, state, "closed by an explicit cancel: "+why); err != nil {
				return err
			}
			return insertTaskEvent(tx, t.Project, task, AudienceCoordinator, "cancelled", "the task was closed; its worker is certainly gone ("+why+")", "")
		default:
			return fmt.Errorf("%w: task is %s", ErrRejected, t.State)
		}
	}()
	return state, err
}

// CancelRequestedRuns lists launched runs whose task asked to be cancelled.
func (s *Store) CancelRequestedRuns() ([]TaskRun, error) {
	if s.split != nil {
		var out []TaskRun
		err := s.eachProjectStore(func(project *Store) error {
			list, err := project.CancelRequestedRuns()
			out = append(out, list...)
			return err
		})
		return out, err
	}
	var out []TaskRun
	err := s.tx(func(tx *sql.Tx) error {
		rows, err := tx.Query(`SELECT r.id FROM task_runs r JOIN tasks t ON t.id=r.task_id WHERE t.cancel_requested=1 AND r.state='running'`)
		if err != nil {
			return err
		}
		var ids []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, id)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, id := range ids {
			r, err := scanRun(tx.QueryRow(`SELECT `+runColumns+` FROM task_runs WHERE id=?`, id).Scan)
			if err != nil {
				return err
			}
			out = append(out, r)
		}
		return nil
	})
	return out, err
}

// interruptInheritedTaskRuns runs at startup. A run that was launching or
// running belonged to the previous client: its outcome is unknown, its
// reservation stays, and its task is interrupted. It is never relaunched.
func interruptInheritedTaskRuns(tx *sql.Tx) error {
	rows, err := tx.Query(`SELECT r.id,r.task_id,t.project FROM task_runs r JOIN tasks t ON t.id=r.task_id WHERE r.state IN ('launching','running')`)
	if err != nil {
		return err
	}
	type item struct{ run, task, project string }
	var items []item
	for rows.Next() {
		var i item
		if err := rows.Scan(&i.run, &i.task, &i.project); err != nil {
			rows.Close()
			return err
		}
		items = append(items, i)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, i := range items {
		const why = "the client restarted during this run; the outcome is unknown and nothing is retried"
		if err := closeRunSteers(tx, i.task, i.run); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE task_runs SET state='interrupted',detail=?,finished_at=? WHERE id=?`, why, now(), i.run); err != nil {
			return err
		}
		if err := setTaskState(tx, i.task, "interrupted", why); err != nil {
			return err
		}
		if err := insertTaskEvent(tx, i.project, i.task, AudienceCoordinator, "interrupted", why, ""); err != nil {
			return err
		}
	}
	return nil
}

// InterruptInheritedTaskRuns marks the previous client's runs interrupted.
func (s *Store) InterruptInheritedTaskRuns() error {
	if s.split != nil {
		return s.eachProjectStore(func(project *Store) error { return project.InterruptInheritedTaskRuns() })
	}
	return s.tx(interruptInheritedTaskRuns)
}

// TaskEvents returns a project's events after the cursor for one audience,
// at most limit. Reading never moves anything: a caller that repeats the
// same cursor gets the same events again.
func (s *Store) TaskEvents(project, audience string, after int64, limit int) ([]TaskEvent, int64, error) {
	scoped, err := s.projectStore(project)
	if err != nil {
		return nil, after, err
	}
	if audience == AudienceCoordinator {
		if err := s.drainProjectNotices(project, scoped); err != nil {
			return nil, after, err
		}
	}
	return readTaskEvents(context.Background(), scoped.db, project, audience, after, limit)
}

// TaskListVersion changes whenever a project's task list or its events may
// have changed: a new event, a new task, or any task state change (every such
// update bumps tasks.version). It lets the coordinator skip an unchanged list
// (T-032).
func (s *Store) TaskListVersion(project string) (string, error) {
	scoped, err := s.projectStore(project)
	if err != nil {
		return "", err
	}
	if err := s.drainProjectNotices(project, scoped); err != nil {
		return "", err
	}
	var seq sql.NullInt64
	var count, sum, waiting int64
	if s.split == nil {
		err = scoped.db.QueryRow(`SELECT (SELECT MAX(seq) FROM task_events WHERE project=?), COUNT(*), COALESCE(SUM(version),0),
 COUNT(CASE WHEN t.state='running' AND t.resource<>'' AND EXISTS (`+lockHolderQuery+`) THEN 1 END)
 FROM tasks t WHERE t.project=?`, project, project).Scan(&seq, &count, &sum, &waiting)
		return fmt.Sprintf("%d.%d.%d.%d", seq.Int64, count, sum, waiting), err
	}
	err = scoped.db.QueryRow(`SELECT (SELECT MAX(seq) FROM task_events WHERE project=?), COUNT(*), COALESCE(SUM(version),0) FROM tasks WHERE project=?`, project, project).Scan(&seq, &count, &sum)
	if err != nil {
		return "", err
	}
	rows, err := scoped.db.Query(`SELECT id FROM tasks WHERE project=? AND state='running' AND resource<>''`, project)
	if err != nil {
		return "", err
	}
	var candidates []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return "", err
		}
		candidates = append(candidates, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return "", err
	}
	for _, id := range candidates {
		resource, _, err := s.ProjectTaskLock(project, id)
		if err != nil {
			return "", err
		}
		if resource != "" {
			waiting++
		}
	}
	return fmt.Sprintf("%d.%d.%d.%d", seq.Int64, count, sum, waiting), nil
}

// LatestTaskEvent returns the newest event sequence number of a project.
func (s *Store) LatestTaskEvent(project string) (int64, error) {
	scoped, err := s.projectStore(project)
	if err != nil {
		return 0, err
	}
	if err := s.drainProjectNotices(project, scoped); err != nil {
		return 0, err
	}
	var seq sql.NullInt64
	err = scoped.db.QueryRow(`SELECT MAX(seq) FROM task_events WHERE project=?`, project).Scan(&seq)
	return seq.Int64, err
}

// RetireTaskReservation forgets the run's reservation ID after the caller has
// removed it from the registry. It is only for runs whose exit and empty
// group were observed.
func (s *Store) TaskRunReservationRetired(run string) error {
	if s.split != nil {
		project, err := s.storeForRun(run)
		if err != nil {
			return err
		}
		err = project.TaskRunReservationRetired(run)
		if err == nil {
			s.split.forgetRun(run)
		}
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		var state string
		if err := tx.QueryRow(`SELECT state FROM task_runs WHERE id=?`, run).Scan(&state); err != nil {
			return err
		}
		if state != "finished" && state != "failed" && state != "cancelled" {
			return fmt.Errorf("%w: run is %s", ErrRejected, state)
		}
		_, err := tx.Exec(`UPDATE task_runs SET detail=detail||'; reservation retired' WHERE id=?`, run)
		return err
	})
}

// TouchCoordinator records that a coordinator chat is connected to the
// project. The window shows how to connect one until this is set.
func (s *Store) TouchCoordinator(project string) error {
	_, err := s.db.Exec(`INSERT INTO coordinator_connections(project,last_seen) VALUES (?,?) ON CONFLICT(project) DO UPDATE SET last_seen=excluded.last_seen`, project, now())
	return err
}

// ClaimCoordinator makes chat the project's active coordinator chat (T-090)
// and returns the chat it replaced, or "", with the process that served that
// chat as recorded (empty when not recorded). The newest chat that acts is
// the coordinator; the one before is told so by its wait. self is the
// process serving chat.
func (s *Store) ClaimCoordinator(project, chat string, self platform.Observation) (string, platform.Observation, error) {
	var old string
	var oldProc platform.Observation
	err := s.tx(func(tx *sql.Tx) error {
		err := tx.QueryRow(`SELECT chat,pid,start_token,boot_id FROM coordinator_chats WHERE project=?`, project).Scan(&old, &oldProc.PID, &oldProc.StartToken, &oldProc.BootID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if old == chat {
			old, oldProc = "", platform.Observation{}
			// The relay can replace the process while keeping the same chat.
			return refreshCoordinatorProcess(tx, project, chat, self)
		}
		_, err = tx.Exec(`INSERT INTO coordinator_chats(project,chat,since,pid,start_token,boot_id) VALUES (?,?,?,?,?,?) ON CONFLICT(project) DO UPDATE SET chat=excluded.chat,since=excluded.since,pid=excluded.pid,start_token=excluded.start_token,boot_id=excluded.boot_id`,
			project, chat, now(), self.PID, clip(self.StartToken, 128), clip(self.BootID, 128))
		return err
	})
	return old, oldProc, err
}

// RefreshCoordinatorProcess reconnects a relay to the chat it already owns.
// Initializing a different chat must never claim the project.
func (s *Store) RefreshCoordinatorProcess(project, chat string, self platform.Observation) error {
	return s.tx(func(tx *sql.Tx) error { return refreshCoordinatorProcess(tx, project, chat, self) })
}

func refreshCoordinatorProcess(tx *sql.Tx, project, chat string, self platform.Observation) error {
	if self.PID <= 0 || self.StartToken == "" || self.BootID == "" {
		return nil
	}
	start, boot := clip(self.StartToken, 128), clip(self.BootID, 128)
	_, err := tx.Exec(`UPDATE coordinator_chats SET pid=?,start_token=?,boot_id=? WHERE project=? AND chat=? AND (pid<>? OR start_token<>? OR boot_id<>?)`,
		self.PID, start, boot, project, chat, self.PID, start, boot)
	return err
}

// CoordinatorChat returns the project's active coordinator chat, or "".
func (s *Store) CoordinatorChat(project string) (string, error) {
	var chat string
	err := s.db.QueryRow(`SELECT chat FROM coordinator_chats WHERE project=?`, project).Scan(&chat)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return chat, err
}

// CoordinatorLastSeen returns when a coordinator last called this project, or "".
func (s *Store) CoordinatorLastSeen(project string) (string, error) {
	var at string
	err := s.db.QueryRow(`SELECT last_seen FROM coordinator_connections WHERE project=?`, project).Scan(&at)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return at, err
}

// AgentSummary is one agent of a computer as list_agents shows it.
type AgentSummary struct {
	AgentName string `json:"agent_name,omitempty"`
	Agent     string `json:"agent"`
	Profile   string `json:"profile"`
	// Running counts known active tasks of this project on this agent.
	Running int `json:"running"`
	// Waiting counts known tasks of this project waiting for an answer.
	Waiting int `json:"waiting"`
	// Models are the names the owner listed; for Codex and Cursor only
	// these may be passed to start_task (T-043).
	Models       []string              `json:"models"`
	ModelOptions []modelcatalog.Option `json:"model_options,omitempty"`
	// Limit is the last usage-limit state the agent reported (T-044).
	Limit *AgentLimit `json:"limit,omitempty"`
	// FullAccess: the owner allowed this agent any command (T-054). Only
	// known for this computer.
	FullAccess bool `json:"full_access,omitempty"`
	// ModelsNote and LimitNote explain an empty models list and a missing
	// limit (T-093).
	ModelsNote string `json:"models_note,omitempty"`
	LimitNote  string `json:"limit_note,omitempty"`
}

// explain fills the notes of an agent with no models or no limit (T-093).
func (a *AgentSummary) explain() {
	a.AgentName = adapters.ProviderTitle(a.Agent)
	a.ModelOptions = modelcatalog.Describe(a.Agent, a.Models)
	if len(a.Models) == 0 && a.Agent != "claude" {
		a.ModelsNote = "the owner listed no models for this agent on that computer (window, agent settings): leave model out to use the agent's own default"
	}
	if a.Limit == nil {
		a.LimitNote = "no limit reported yet: it appears after a worker task of this agent on that computer"
		if a.Agent == "codex" {
			a.LimitNote = "Codex limit not checked yet on that computer: Messenger 0.80 or newer reads it from the Codex account every 10 minutes, without a model call"
		}
	}
}

// ComputerSummary is one computer as list_agents shows it for a project.
type ComputerSummary struct {
	Computer string         `json:"computer"`
	Name     string         `json:"name"`
	This     bool           `json:"this"`
	Online   bool           `json:"online"`
	Folder   string         `json:"folder,omitempty"`
	Agents   []AgentSummary `json:"agents"`
	// Reconnecting: see NetPeer.Reconnecting (T-092).
	Reconnecting bool   `json:"reconnecting,omitempty"`
	Note         string `json:"note,omitempty"`
	// AcceptsTasks and HasProject are another computer's readiness as it
	// reported it (T-070); left out when it did not report them.
	AcceptsTasks *bool `json:"accepts_tasks,omitempty"`
	HasProject   *bool `json:"has_project,omitempty"`
	// OutboxDelayed: the computer's oldest unsent message has waited this
	// many minutes (T-150).
	OutboxDelayed int `json:"outbox_delayed_minutes,omitempty"`
	// Version is the Messenger version the computer runs (T-158); empty
	// for another computer that did not report it.
	Version string `json:"messenger_version,omitempty"`
	// UpdatePending: the computer is waiting to install a Messenger update
	// and takes no new tasks (T-155).
	UpdatePending bool `json:"update_pending,omitempty"`
	// UpdateAvailable: a newer release than Version exists (T-158). The
	// coordinator's server sets it from this computer's update channel.
	UpdateAvailable bool `json:"update_available,omitempty"`
	// Server: this computer runs the network's server (T-036). It is still
	// an ordinary computer: its agents take tasks like any other's.
	Server bool `json:"server,omitempty"`
}

// ProjectAgents lists the computers for a project: this one, then the other
// computers of its network with the agents they reported. A computer without
// the project's folder refuses the project's tasks (D-025); for another
// computer that is only known when it answers.
func (s *Store) ProjectAgents(project string) (map[string]any, error) {
	var c ComputerSummary
	var catalog map[string][]string
	type agentOnComputer struct{ computer, agent string }
	activity := map[agentOnComputer]AgentSummary{}
	err := s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		name, err := computerName(tx)
		if err != nil {
			return err
		}
		catalog, err = coordinatorModelLists(tx, computer)
		if err != nil {
			return err
		}
		c = ComputerSummary{Computer: computer, Name: name, This: true, Online: true, Agents: []AgentSummary{}, Version: buildinfo.Version}
		// The hosting computer is "host" in its own network (broker.HostPeer).
		var self string
		if err := tx.QueryRow(`SELECT COALESCE((SELECT value FROM meta WHERE key='net_self'),'')`).Scan(&self); err != nil {
			return err
		}
		c.Server = self == "host"
		if pending, err := hasPendingUpdate(tx); err != nil {
			return err
		} else {
			c.UpdatePending = pending
		}
		err = tx.QueryRow(`SELECT folder FROM project_folders WHERE project=? AND computer=?`, project, computer).Scan(&c.Folder)
		if errors.Is(err, sql.ErrNoRows) {
			c.Note = "no folder for this project on this computer; it refuses the project's tasks"
		} else if err != nil {
			return err
		}
		if c.UpdatePending {
			c.Note = strings.TrimSpace("waiting to install a Messenger update: it takes no new tasks. " + c.Note)
		}
		broker, err := metaValue(tx, "net_broker")
		if err != nil {
			return err
		}
		query := `SELECT computer,provider,COUNT(CASE WHEN state='running' THEN 1 END),
 COUNT(CASE WHEN state IN ('waiting_coordinator','waiting_owner') THEN 1 END)
 FROM tasks WHERE project=? AND state IN ('running','waiting_coordinator','waiting_owner')
 AND (remote_peer IS NULL OR remote_broker=?) GROUP BY computer,provider`
		if err := s.visitProjectTaskRows(tx, project, query, []any{project, broker}, func(rows *sql.Rows) error {
			for rows.Next() {
				var key agentOnComputer
				var counts AgentSummary
				if err := rows.Scan(&key.computer, &key.agent, &counts.Running, &counts.Waiting); err != nil {
					return err
				}
				activity[key] = counts
			}
			return rows.Err()
		}); err != nil {
			return err
		}
		shared, err := projectNetTasks(tx, project, s.split != nil, nil)
		if err != nil {
			return err
		}
		for _, peer := range shared {
			if peer.Age < 0 || peer.Age > PeerFresh {
				continue
			}
			for _, task := range peer.Tasks {
				key := agentOnComputer{peer.Peer, task.Agent}
				if task.RunsOnPeer != "" {
					key.computer = task.RunsOnPeer
				}
				counts := activity[key]
				switch task.State {
				case "running":
					counts.Running++
				case "waiting_coordinator", "waiting_owner":
					counts.Waiting++
				}
				activity[key] = counts
			}
		}
		rows, err := tx.Query(`SELECT a.provider,a.profile,a.models,a.limit_state,a.full_access FROM computer_agents a WHERE a.computer=? AND a.paused=0 ORDER BY a.provider`, computer)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a AgentSummary
			var models, limit string
			if err := rows.Scan(&a.Agent, &a.Profile, &models, &limit, &a.FullAccess); err != nil {
				return err
			}
			counts := activity[agentOnComputer{computer, a.Agent}]
			a.Running, a.Waiting = counts.Running, counts.Waiting
			a.Models = splitModels(models)
			a.Limit = limitView(parseAgentLimit(limit), time.Now())
			a.explain()
			c.Agents = append(c.Agents, a)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	// T-150: this computer's own replies may be late too.
	if b, err := s.OutboxBacklog(); err != nil {
		return nil, err
	} else if b.Waiting > 0 && time.Duration(b.OldestAge)*time.Second >= OutboxDelayedAfter {
		c.OutboxDelayed = b.OldestAge / 60
	}
	list := []ComputerSummary{c}
	peers, err := s.NetPeers()
	if err != nil {
		return nil, err
	}
	for _, p := range peers {
		o := ComputerSummary{Computer: p.ID, Name: p.Name, Online: p.Age >= 0 && p.Age <= PeerFresh, Agents: []AgentSummary{}, Version: p.Version, UpdatePending: p.UpdatePending, Server: p.Host,
			Note: "another computer of the network: it runs the task only if its owner allows tasks from other computers and it has this project's folder; otherwise the task fails with its reason"}
		if r := p.Ready; r != nil {
			has := false
			for _, name := range r.Projects {
				has = has || name == project
			}
			accept := r.Accept
			o.AcceptsTasks, o.HasProject = &accept, &has
			switch {
			case !accept:
				o.Note = "its owner turned off tasks from other computers: a task started there fails"
			case !has:
				o.Note = "it has no project named exactly like this one with a folder (projects are matched by their exact name on every computer): a task started there fails"
			default:
				o.Note = ""
			}
		}
		if o.UpdatePending {
			o.Note = strings.TrimSpace("waiting to install a Messenger update: it takes no new tasks. " + o.Note)
		}
		for _, a := range p.Agents {
			models := a.Models
			if usesCoordinatorModels(p.Version) {
				models = catalog[a.Agent]
			}
			if models == nil {
				models = []string{}
			}
			counts := activity[agentOnComputer{p.ID, a.Agent}]
			as := AgentSummary{Agent: a.Agent, Running: counts.Running, Waiting: counts.Waiting, Models: models, Limit: limitView(a.Limit, time.Now())}
			as.explain()
			o.Agents = append(o.Agents, as)
		}
		if p.Ready == nil {
			o.Note = "it runs an older Messenger that does not say whether it takes tasks or has this project's folder; a task there fails with its reason if not. Its folder path is never shown here."
		}
		if p.Reconnecting {
			o.Reconnecting = true
			o.Note = strings.TrimSpace("reconnecting after a restart: a task for it is accepted and waits on the server until it is back. " + o.Note)
		}
		if o.Online {
			o.OutboxDelayed = p.OutboxDelayedMinutes()
		}
		list = append(list, o)
	}
	roster, err := s.TeamRoster()
	if err != nil {
		return nil, err
	}
	for _, p := range roster.eligible(project) {
		yes := true
		list = append(list, ComputerSummary{Computer: p.ID, Name: p.Network + " / " + p.Name, Online: true, AcceptsTasks: &yes, HasProject: &yes, Agents: []AgentSummary{{Agent: "claude", AgentName: adapters.ProviderTitle("claude"), Profile: "messenger-only", Models: p.Models}}, Note: "Team executor. Admission and checkout belong to the receiving network."})
	}
	out := map[string]any{"project": project, "computers": list}
	// Coordinator feedback 2026-11-10: the free machines without a wait.
	if idle := idleComputers(list); len(idle) > 0 {
		out["idle_computers"] = idle
	}
	if note, err := s.networkStale(time.Now()); err != nil {
		return nil, err
	} else if note != "" {
		out["network_note"] = note
	}
	return out, nil
}

// idleComputers names the online computers that can take this project's
// tasks and have no known running task of this project.
func idleComputers(list []ComputerSummary) []string {
	var out []string
	for _, c := range list {
		if !c.Online || c.Reconnecting || c.UpdatePending || (c.This && c.Folder == "") ||
			(c.AcceptsTasks != nil && !*c.AcceptsTasks) || (c.HasProject != nil && !*c.HasProject) || len(c.Agents) == 0 {
			continue
		}
		busy := false
		for _, a := range c.Agents {
			busy = busy || a.Running > 0
		}
		if !busy {
			out = append(out, c.Name)
		}
	}
	return out
}

// netStaleAfter is how long the list of the network's computers may go
// without a refresh before list_agents says it is out of date (row 24).
const netStaleAfter = 2 * time.Minute

// networkStale explains why every other computer looks offline when this
// computer's client has not refreshed the network's list for a while.
func (s *Store) networkStale(at time.Time) (string, error) {
	var broker, newest string
	if err := s.db.QueryRow(`SELECT COALESCE((SELECT value FROM meta WHERE key='net_broker'),''),COALESCE((SELECT MAX(updated_at) FROM net_peers),'')`).Scan(&broker, &newest); err != nil {
		return "", err
	}
	if broker == "" || newest == "" {
		return "", nil
	}
	when, err := time.Parse(time.RFC3339Nano, newest)
	if err != nil || at.Sub(when) < netStaleAfter {
		return "", nil
	}
	return fmt.Sprintf("this computer has not heard from the server for %d minutes (its Messenger is not running, or the link to the server is down), so online and the states of other computers' tasks are out of date; tell the owner", int(at.Sub(when)/time.Minute)), nil
}

// Default model selections are researched starting points (T-171), not entitlements.
var (
	DefaultClaudeModels = modelcatalog.Defaults("claude")
	DefaultCodexModels  = modelcatalog.Defaults("codex")
	DefaultCursorModels = modelcatalog.Defaults("cursor")
)

const previousCodexDefaults = "gpt-6-luna[effort=high]\ngpt-6.1-sol[effort=medium]\ngpt-6-astra[effort=medium]\ngpt-6-astra[effort=high]"

// refreshDefaultModels upgrades only unchanged old starter lists, once.
// Customized and intentionally empty lists, and recorded tasks, remain untouched.
func refreshDefaultModels(db *sql.DB) error {
	if err := migrateModelDefaults(db, "default_models_t171", map[string]string{
		"claude": "opus\nsonnet\nhaiku",
		"codex":  "gpt-6-luna\ngpt-6.1-terra\ngpt-6.1-sol\ngpt-6-astra",
		"cursor": "composer-2.5-fast\ngrok-4.7-high-fast\nclaude-opus-5-thinking-high",
	}); err != nil {
		return err
	}
	return migrateModelDefaults(db, "default_models_t195", map[string]string{"codex": previousCodexDefaults})
}

func migrateModelDefaults(db *sql.DB, key string, old map[string]string) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var done string
	err = tx.QueryRow(`SELECT value FROM meta WHERE key=?`, key).Scan(&done)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	for provider, previous := range old {
		if _, err := tx.Exec(`UPDATE computer_agents SET models=? WHERE provider=? AND models=?`, strings.Join(modelcatalog.Defaults(provider), "\n"), provider, previous); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES (?,'1')`, key); err != nil {
		return err
	}
	return tx.Commit()
}

// fillDefaultModels gives agents that were set up before T-098 with an
// empty model list the starting list once (T-109, owner's request). A list
// the owner empties later stays empty: the meta key marks it done.
func fillDefaultModels(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var done string
	err = tx.QueryRow(`SELECT value FROM meta WHERE key='default_models_filled'`).Scan(&done)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	for provider, models := range map[string][]string{"claude": DefaultClaudeModels, "codex": DefaultCodexModels, "cursor": DefaultCursorModels} {
		if _, err := tx.Exec(`UPDATE computer_agents SET models=? WHERE provider=? AND models=''`, strings.Join(models, "\n"), provider); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES ('default_models_filled','1')`); err != nil {
		return err
	}
	return tx.Commit()
}

// errAgentPaused refuses work for an agent the owner turned off on its card.
func errAgentPaused(provider string) error {
	return fmt.Errorf("%w: agent %s is turned off on this computer by its owner", ErrRejected, adapters.ProviderTitle(provider))
}

// SetAgentPaused turns an agent of this computer off or on from its card
// (T-061). A turned-off agent keeps its settings, takes no new tasks or
// follow-ups and is hidden from the coordinator and the other computers;
// tasks already running go on.
func (s *Store) SetAgentPaused(provider string, paused bool) error {
	v := 0
	if paused {
		v = 1
	}
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		res, err := tx.Exec(`UPDATE computer_agents SET paused=?,updated_at=? WHERE computer=? AND provider=?`, v, now(), computer, provider)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: agent %s is not set up on this computer", ErrRejected, adapters.ProviderTitle(provider))
		}
		return nil
	})
}

// SetAgentFullAccess turns «Разрешить любые команды» on or off for an agent
// of this computer (T-054, D-065). New tasks of the agent take it; started
// tasks keep what they started with.
func (s *Store) SetAgentFullAccess(provider string, on bool) error {
	v := 0
	if on {
		v = 1
	}
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		res, err := tx.Exec(`UPDATE computer_agents SET full_access=?,updated_at=? WHERE computer=? AND provider=?`, v, now(), computer, provider)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: agent %s is not set up on this computer", ErrRejected, adapters.ProviderTitle(provider))
		}
		return nil
	})
}

// SetAllAgentsFullAccess turns «Любые команды» on or off for every agent set
// up on this computer at once (T-056). Other computers keep their own setting:
// each computer decides for itself.
func (s *Store) SetAllAgentsFullAccess(on bool) error {
	v := 0
	if on {
		v = 1
	}
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		res, err := tx.Exec(`UPDATE computer_agents SET full_access=?,updated_at=? WHERE computer=?`, v, now(), computer)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: no agents are set up on this computer", ErrRejected)
		}
		return nil
	})
}

// MaxAgentModels bounds the model names the owner lists for one agent.
const MaxAgentModels = 12

// SetAgentModels records the model names the owner listed for an agent of
// this computer (T-043). Blank and repeated names are dropped; an empty list
// clears it.
func (s *Store) SetAgentModels(provider string, models []string) error {
	clean, err := normalizeAgentModels(provider, models)
	if err != nil {
		return err
	}
	return s.tx(func(tx *sql.Tx) error { return setAgentModels(tx, provider, clean) })
}

func normalizeAgentModels(provider string, models []string) (string, error) {
	if !TaskProviders[provider] {
		return "", fmt.Errorf("%w: unknown agent %q", ErrRejected, provider)
	}
	clean := []string{}
	seen := map[string]bool{}
	for _, m := range models {
		m = strings.TrimSpace(m)
		if m == "" || seen[m] {
			continue
		}
		if _, _, err := modelcatalog.Resolve(provider, m); err != nil {
			return "", fmt.Errorf("%w: %q is not a valid model selection", ErrRejected, m)
		}
		seen[m] = true
		clean = append(clean, m)
	}
	if len(clean) > MaxAgentModels {
		return "", fmt.Errorf("%w: at most %d models per agent", ErrRejected, MaxAgentModels)
	}
	return strings.Join(clean, "\n"), nil
}

func setAgentModels(tx *sql.Tx, provider, models string) error {
	computer, err := localComputer(tx)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE computer_agents SET models=?,updated_at=? WHERE computer=? AND provider=?`,
		models, now(), computer, provider); err != nil {
		return err
	}
	return setMeta(tx, "coordinator_models:"+provider, models)
}

// An agent can be configured for coordination even when its CLI is only
// installed on other computers. Existing local agent lists take precedence.
func coordinatorModelList(tx *sql.Tx, computer, provider string) (string, error) {
	var models string
	err := tx.QueryRow(`SELECT COALESCE(
		(SELECT models FROM computer_agents WHERE computer=? AND provider=?),
		(SELECT value FROM meta WHERE key=?), ?)`,
		computer, provider, "coordinator_models:"+provider, strings.Join(modelcatalog.Defaults(provider), "\n")).Scan(&models)
	return models, err
}

func coordinatorModelLists(tx *sql.Tx, computer string) (map[string][]string, error) {
	lists := make(map[string][]string, len(TaskProviders))
	for provider := range TaskProviders {
		models, err := coordinatorModelList(tx, computer, provider)
		if err != nil {
			return nil, err
		}
		lists[provider] = splitModels(models)
	}
	return lists, nil
}

func splitModels(s string) []string {
	out := []string{}
	for _, m := range strings.Split(s, "\n") {
		if m = strings.TrimSpace(m); m != "" {
			out = append(out, m)
		}
	}
	return out
}

// modelAllowed checks a start_task model against the owner's list. Claude
// takes its own names (opus, sonnet, haiku) and full model names; Codex and
// Cursor take only a listed name, because an unknown one fails the run.
func modelAllowed(provider, model string, listed []string) error {
	if _, _, err := modelcatalog.Resolve(provider, model); err != nil {
		return fmt.Errorf("%w: %v", ErrRejected, err)
	}
	if model == "" || provider == "claude" {
		return nil
	}
	for _, m := range listed {
		if m == model {
			return nil
		}
	}
	if len(listed) == 0 {
		return fmt.Errorf("%w: the owner listed no models for %s on this computer; leave model out to use its default", ErrRejected, provider)
	}
	if near := nearModel(model, listed); near != "" {
		// Coordinator feedback 2026-11-12: the owner's list had a typo of the
		// right name, and the task was refused with no hint.
		return fmt.Errorf("%w: model %q is not in the owner's list for %s, but the list has %q, which differs by a letter or two: if that is a typo in the list, ask the owner to fix it on the agent's card; otherwise use one of: %s, or leave model out", ErrRejected, model, provider, near, strings.Join(listed, ", "))
	}
	return fmt.Errorf("%w: model %q is not in the owner's list for %s: %s; use one of these or leave model out", ErrRejected, model, provider, strings.Join(listed, ", "))
}

// nearModel finds a listed name at most two letters away from model, the
// closest first: a likely typo on one side or the other.
func nearModel(model string, listed []string) string {
	best, bestD := "", 3
	for _, m := range listed {
		if d := editDistance(strings.ToLower(model), strings.ToLower(m), bestD); d < bestD {
			best, bestD = m, d
		}
	}
	return best
}

// editDistance counts single-letter edits between a and b, giving up at
// limit.
func editDistance(a, b string, limit int) int {
	ra, rb := []rune(a), []rune(b)
	if d := len(ra) - len(rb); d >= limit || -d >= limit {
		return limit
	}
	prev := make([]int, len(rb)+1)
	cur := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur[0] = i
		low := cur[0]
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
			low = min(low, cur[j])
		}
		if low >= limit {
			return limit
		}
		prev, cur = cur, prev
	}
	return min(prev[len(rb)], limit)
}

// RemoveComputerAgent disconnects an agent of this computer from the window
// (T-046). Its tasks keep their own copy of the program and profile; an
// agent with a running or waiting task is not removed.
func (s *Store) RemoveComputerAgent(provider string) error {
	return s.tx(func(tx *sql.Tx) error {
		computer, err := localComputer(tx)
		if err != nil {
			return err
		}
		var busy int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM tasks WHERE computer=? AND provider=? AND state IN ('running','waiting_coordinator','waiting_owner')`, computer, provider).Scan(&busy); err != nil {
			return err
		}
		if busy > 0 {
			return fmt.Errorf("%w: agent %s has %d unfinished tasks; stop or finish them first", ErrRejected, adapters.ProviderTitle(provider), busy)
		}
		res, err := tx.Exec(`DELETE FROM computer_agents WHERE computer=? AND provider=?`, computer, provider)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fmt.Errorf("%w: agent %s is not set up on this computer", ErrRejected, adapters.ProviderTitle(provider))
		}
		return nil
	})
}

// NewChatID names one coordinator chat (T-090).
func NewChatID() (string, error) {
	id, err := randomID()
	if err != nil {
		return "", err
	}
	return "chat-" + id[:16], nil
}

// idleKinds are the events after which a worker no longer runs.
var idleKinds = map[string]bool{"report": true, "failed": true, "cancelled": true, "blocked": true, "interrupted": true}

// IdleComputers names the computers where a task of these events stopped
// and that run no task of the project now (coordinator list row 31), so
// machines do not stand still between tasks unnoticed.
func (s *Store) IdleComputers(project string, events []TaskEvent) ([]string, error) {
	var completed []string
	for _, e := range events {
		if idleKinds[e.Kind] {
			completed = append(completed, e.TaskID)
		}
	}
	if len(completed) == 0 {
		return nil, nil
	}
	scoped, err := s.projectStore(project)
	if err != nil {
		return nil, err
	}
	// A report is already committed by this point. Reading its computer
	// must not wait for a writer just to populate the optional idle list.
	ctx := context.Background()
	options := &sql.TxOptions{ReadOnly: true}
	machine, err := s.db.BeginTx(ctx, options)
	if err != nil {
		return nil, err
	}
	defer machine.Rollback()
	tasks := machine
	if scoped != s {
		tasks, err = scoped.db.BeginTx(ctx, options)
		if err != nil {
			return nil, err
		}
		defer tasks.Rollback()
	}
	self, err := metaValue(machine, "computer_id")
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	var out []string
	for _, id := range completed {
		var computer string
		if err := tasks.QueryRow(`SELECT computer FROM tasks WHERE id=? AND project=?`, id, project).Scan(&computer); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			return nil, err
		}
		if seen[computer] {
			continue
		}
		seen[computer] = true
		var running bool
		if err := tasks.QueryRow(`SELECT EXISTS(SELECT 1 FROM tasks WHERE project=? AND computer=? AND state='running' AND COALESCE(origin_broker,'')='')`, project, computer).Scan(&running); err != nil {
			return nil, err
		}
		if running {
			continue
		}
		name := peerName(machine, computer)
		if computer == self {
			if name, err = computerName(machine); err != nil {
				return nil, err
			}
		}
		out = append(out, name)
	}
	return out, nil
}
