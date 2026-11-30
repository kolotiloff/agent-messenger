// Indexed pages for completed transcripts. These rows are disposable read
// models. The canonical task log continues to own every event and attachment.
package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"strings"
)

const transcriptPageSchema = `CREATE TABLE IF NOT EXISTS transcript_pages(
 task TEXT NOT NULL, kind TEXT NOT NULL, version TEXT NOT NULL, boundary TEXT NOT NULL, data BLOB NOT NULL,
 PRIMARY KEY(task,kind,version,boundary));`
const localPageBytes = 64 << 10

type transcriptPage struct {
	boundary string
	data     []byte
}

func (s *Store) cachedTranscriptPage(id, kind, version, boundary string, into any) (bool, error) {
	var raw []byte
	err := s.db.QueryRow(`SELECT data FROM transcript_pages WHERE task=? AND kind=? AND version=? AND boundary=?`, id, kind, version, boundary).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, json.Unmarshal(raw, into)
}

func (s *Store) saveTranscriptPages(id, kind, version string, pages []transcriptPage) error {
	if len(pages) > 512 {
		return nil
	}
	return s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM transcript_pages WHERE task=? AND kind=? AND version<>?`, id, kind, version); err != nil {
			return err
		}
		stmt, err := tx.Prepare(`INSERT OR IGNORE INTO transcript_pages VALUES(?,?,?,?,?)`)
		if err != nil {
			return err
		}
		defer stmt.Close()
		for _, p := range pages {
			if _, err := stmt.Exec(id, kind, version, p.boundary, p.data); err != nil {
				return err
			}
		}
		_, err = tx.Exec(`DELETE FROM transcript_pages WHERE rowid <= (SELECT rowid FROM transcript_pages ORDER BY rowid DESC LIMIT 1 OFFSET 512)`)
		return err
	})
}

type archivedItems struct {
	Items  []FeedItem `json:"items"`
	Before string     `json:"before,omitempty"`
}

func archivedPages(items []FeedItem, end int) ([]transcriptPage, archivedItems, error) {
	var pages []transcriptPage
	var selected archivedItems
	for stop := len(items); stop > 0; {
		start, used := stop, 64
		for start > 0 && stop-start < 64 {
			data, err := json.Marshal(items[start-1])
			if err != nil {
				return nil, selected, err
			}
			if start < stop && used+len(data) > localPageBytes {
				break
			}
			start--
			used += len(data) + 1
		}
		page := archivedItems{Items: items[start:stop]}
		if start > 0 {
			page.Before = strconv.Itoa(start)
		}
		key := ""
		if stop != len(items) {
			key = strconv.Itoa(stop)
		}
		if stop == end || end == 0 && key == "" {
			selected = page
		}
		raw, err := json.Marshal(page)
		if err != nil {
			return nil, selected, err
		}
		// Oversized individual rows retain the existing full-item read path.
		if len(raw) <= localPageBytes+1024 && len(pages) < 512 {
			pages = append(pages, transcriptPage{key, raw})
		} else if stop == end && len(pages) == 512 && len(raw) <= localPageBytes+1024 {
			pages[len(pages)-1] = transcriptPage{key, raw}
		}
		stop = start
	}
	return pages, selected, nil
}

func (s *Store) ArchivedTaskPage(id, boundary, known string) (TaskFeed, error) {
	if s.split != nil {
		scope, err := s.storeForTask(id)
		if err != nil {
			return TaskFeed{}, err
		}
		return scope.ArchivedTaskPage(id, boundary, known)
	}
	header, task, err := s.taskFeedHeader(id)
	if err != nil {
		return header, err
	}
	if !finishedTask(task.State) {
		return s.TaskFeedDelta(id, "")
	}
	before, err := s.feedPosition(id)
	if err != nil {
		return header, err
	}
	raw, _ := json.Marshal(before)
	version := sharedChatKey(raw)
	header.HistoryVersion = version
	header.OwnerThread = task.SenderAgent == AudienceOwner
	if known == version && boundary == "" {
		header.HistoryState = "unchanged"
		return header, nil
	}
	if boundary != "" && known != version {
		header.HistoryState = "changed"
		return header, nil
	}
	if !before.Remote && (boundary == "" || strings.HasPrefix(boundary, "r.")) {
		result, ok, err := s.archivedRunPage(header, task, before, boundary)
		if err != nil {
			return header, err
		}
		if ok {
			return result, nil
		}
		if boundary != "" {
			header.HistoryState = "changed"
			return header, nil
		}
	}
	var page archivedItems
	ok, err := s.cachedTranscriptPage(id, "local", version, boundary, &page)
	if err != nil {
		return header, err
	}
	if !ok {
		end := 0
		if boundary != "" {
			end, err = strconv.Atoi(boundary)
			if err != nil || end <= 0 {
				return header, ErrRejected
			}
		}
		feed, err := s.TaskFeed(id)
		if err != nil {
			return header, err
		}
		after, err := s.feedPosition(id)
		if err != nil {
			return header, err
		}
		if after != before {
			if boundary != "" {
				header.HistoryState = "changed"
				return header, nil
			}
			return feed, nil
		}
		pages, p, err := archivedPages(feed.Items, end)
		if err != nil {
			return header, err
		}
		if p.Items == nil && boundary != "" {
			header.HistoryState = "changed"
			return header, nil
		}
		if len(pages) > 1 {
			if err := s.saveTranscriptPages(id, "local", version, pages); err != nil {
				return header, err
			}
		}
		page = p
	}
	header.Items, header.HistoryBefore = page.Items, page.Before
	return header, nil
}

var errArchiveChanged = errors.New("archive changed while reading")

type runItemPage struct {
	before int64
	older  bool
	seq    []int64
}

// The common single-run archive has a canonical sequence index. Its tail
// and previous pages can be read directly even on the very first open.
func (s *Store) archivedRunPage(header TaskFeed, task Task, pos feedPosition, boundary string) (TaskFeed, bool, error) {
	var simple bool
	err := s.db.QueryRow(`SELECT NOT EXISTS(SELECT 1 FROM task_runs WHERE task_id=? LIMIT 1 OFFSET 1)
 AND NOT EXISTS(SELECT 1 FROM task_owner_notes WHERE task_id=? AND state<>'deleted')`, task.ID, task.ID).Scan(&simple)
	if err != nil || !simple {
		return header, false, err
	}
	p := runItemPage{before: math.MaxInt64, older: boundary != ""}
	if p.older {
		p.before, err = strconv.ParseInt(strings.TrimPrefix(boundary, "r."), 10, 64)
		if err != nil || p.before <= 0 {
			return header, false, ErrRejected
		}
	}
	f, err := s.buildTaskFeed(header, task, false, &p)
	if errors.Is(err, errArchiveChanged) {
		return header, false, nil
	}
	if err != nil {
		return header, false, err
	}
	latest, err := s.feedPosition(task.ID)
	if err != nil {
		return header, false, err
	}
	if latest != pos {
		return header, false, nil
	}
	// The leading task and possible resumed input are emitted once, on
	// the oldest page. One extra journal row proves there is an older page.
	first := 1
	if len(f.Items) > 1 && f.Items[1].Kind == "answer" {
		first++
	}
	start := 0
	if len(p.seq) == 61 {
		start = first + 1
	}
	used := 0
	for i := len(f.Items) - 1; i >= start; i-- {
		data, err := json.Marshal(f.Items[i])
		if err != nil {
			return header, false, err
		}
		if i < len(f.Items)-1 && used+len(data) > localPageBytes && i >= first && i < first+len(p.seq) {
			start = i + 1
			break
		}
		used += len(data) + 1
	}
	if start > 0 {
		cut := p.seq[start-first-1] + 1
		if start-first < len(p.seq) {
			cut = p.seq[start-first]
		}
		f.HistoryBefore = "r." + strconv.FormatInt(cut, 10)
		f.Items = f.Items[start:]
	}
	return f, true, nil
}
