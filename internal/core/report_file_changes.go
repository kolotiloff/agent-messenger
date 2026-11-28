package core

import (
	"database/sql"
	"encoding/json"
	"regexp"
	"strings"
)

const maxReportChanges = 64

var reportChangeCounts = regexp.MustCompile(`^\+[0-9]{1,9} −[0-9]{1,9}$`)

// ReportFileChange records a confirmed tool action from the run that published
// a report. Counts are optional because some providers only supply paths.
type ReportFileChange struct {
	Path   string `json:"path"`
	Counts string `json:"counts,omitempty"`
}

func boundReportChanges(changes []ReportFileChange) []ReportFileChange {
	var out []ReportFileChange
	for _, change := range changes {
		if len(out) == maxReportChanges {
			break
		}
		if strings.TrimSpace(change.Path) == "" || len(change.Path) > 512 || strings.ContainsAny(change.Path, "\x00\r\n") {
			continue
		}
		if !reportChangeCounts.MatchString(change.Counts) {
			change.Counts = ""
		}
		out = append(out, change)
	}
	return out
}

func runReportFileChanges(tx *sql.Tx, run string) ([]ReportFileChange, error) {
	rows, err := tx.Query(`SELECT text,description FROM task_run_items
WHERE run_id=? AND kind='tool' AND title='applied_file_change' ORDER BY seq`, run)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var changes []ReportFileChange
	for rows.Next() {
		var change ReportFileChange
		if err := rows.Scan(&change.Path, &change.Counts); err != nil {
			return nil, err
		}
		changes = append(changes, change)
	}
	return boundReportChanges(changes), rows.Err()
}

func (b netBody) reportChanges() []ReportFileChange {
	if b.Event != "report" {
		return nil
	}
	return boundReportChanges(b.FileChanges)
}

func encodeReportFileChanges(changes []ReportFileChange) string {
	if len(changes) == 0 {
		return ""
	}
	raw, _ := json.Marshal(changes)
	return string(raw)
}

func decodeReportFileChanges(raw string) []ReportFileChange {
	var changes []ReportFileChange
	_ = json.Unmarshal([]byte(raw), &changes)
	return changes
}
