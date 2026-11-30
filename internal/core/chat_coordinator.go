package core

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"
)

const chatCoordinatorEnabled = "chat_coordinator_enabled"
const chatCoordinatorStartKind = "start_chat_coordinator"

func peerReadsChatCoordinator(version string) bool {
	if previewBuild.MatchString(version) {
		return peerBuildAtLeast(version, 184)
	}
	var major, minor, patch int
	if n, err := fmt.Sscanf(version, "%d.%d.%d", &major, &minor, &patch); err != nil || n != 3 {
		return false
	}
	if version != fmt.Sprintf("%d.%d.%d", major, minor, patch) {
		return false
	}
	return major > 1 || major == 1 && (minor > 0 || patch >= 18)
}

func isChatCoordinatorRequest(text string) bool {
	text = strings.ToLower(strings.TrimSpace(text))
	for _, directive := range []string{"ты координатор", "ты — координатор", "теперь ты координатор", "you are the coordinator", "you are now the coordinator"} {
		rest, found := strings.CutPrefix(text, directive)
		if !found {
			continue
		}
		for _, project := range []string{" проекта", " of the project"} {
			if tail, found := strings.CutPrefix(rest, project); found {
				rest = tail
				break
			}
		}
		if strings.TrimSpace(rest) == "" {
			return true
		}
		first, _ := utf8.DecodeRuneInString(strings.TrimLeft(rest, " \t"))
		return strings.ContainsRune(".,:!\n\r", first)
	}
	return false
}

func enableChatCoordinator(tx *sql.Tx, project, task, text string) error {
	if !isChatCoordinatorRequest(text) {
		return nil
	}
	_, err := tx.Exec(`INSERT INTO task_events(project,task_id,audience,kind,text,created_at)
 SELECT ?,?,?,?,'',? WHERE NOT EXISTS (SELECT 1 FROM task_events WHERE task_id=? AND kind=?)`,
		project, task, AudienceLog, chatCoordinatorEnabled, now(), task, chatCoordinatorEnabled)
	return err
}

func enableChatCoordinatorFromNotes(tx *sql.Tx, task, run string) error {
	rows, err := tx.Query(`SELECT t.project,n.text FROM task_owner_notes n JOIN tasks t ON t.id=n.task_id
 WHERE n.task_id=? AND n.run_id=? AND n.author=? AND t.sender_agent=? AND t.origin_peer IS NULL`, task, run, AudienceOwner, AudienceOwner)
	if err != nil {
		return err
	}
	var project, directive string
	for rows.Next() {
		var text string
		if err := rows.Scan(&project, &text); err != nil {
			rows.Close()
			return err
		}
		if isChatCoordinatorRequest(text) {
			directive = text
			break
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	return enableChatCoordinator(tx, project, task, directive)
}

// plainOwnerChat identifies conversations that can finish with a normal reply.
func plainOwnerChat(tx *sql.Tx, t Task) (bool, error) {
	if t.SenderAgent != AudienceOwner || t.Profile != "worker" {
		return false, nil
	}
	var coordinator bool
	err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM task_events WHERE task_id=? AND kind=?)`,
		t.ID, chatCoordinatorEnabled).Scan(&coordinator)
	return !coordinator, err
}

// ChatCoordinatorRun checks the owner's grant in the same database as the
// run. Discovery is possible before identity binding, but using a tool is not.
func (s *Store) ChatCoordinatorRun(run, receipt string, useTool bool) (Task, error) {
	if receipt == "" {
		return Task{}, nil
	}
	store, err := s.storeForRun(run)
	if err != nil {
		return Task{}, err
	}
	var granted Task
	err = store.db.QueryRow(`SELECT t.id,t.project,t.provider FROM task_runs r JOIN tasks t ON t.id=r.task_id
 WHERE r.id=? AND r.receipt=? AND r.state IN ('launching','running')
 AND (NOT ? OR (r.state='running' AND r.identity_bound=1))
 AND t.sender_agent=? AND t.cancel_requested=0 AND COALESCE(r.disposition,'')=''
 AND EXISTS (SELECT 1 FROM task_events e WHERE e.task_id=t.id AND e.kind=?)`,
		run, receipt, useTool, AudienceOwner, chatCoordinatorEnabled).Scan(&granted.ID, &granted.Project, &granted.Provider)
	if errors.Is(err, sql.ErrNoRows) {
		return Task{}, nil
	}
	return granted, err
}
