// Indexed pages for completed transcripts. These rows are disposable read
// models. The canonical task log continues to own every event and attachment.
package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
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
		latest, err := readFeedPosition(tx, id)
		if err != nil || latest.version() != version {
			return err
		}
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

// A cold canonical merge prepares a few adjacent pages for scrolling.
const transcriptReadAhead = 4

func archivedPages(items []FeedItem, end int) ([]transcriptPage, archivedItems, error) {
	var pages []transcriptPage
	var selected archivedItems
	if end == 0 {
		end = len(items)
	}
	if end > len(items) {
		return nil, selected, nil
	}
	for stop, remaining := end, transcriptReadAhead; stop > 0 && remaining > 0; remaining-- {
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
		if stop == end {
			selected = page
		}
		raw, err := json.Marshal(page)
		if err != nil {
			return nil, selected, err
		}
		// Oversized individual rows retain the existing full-item read path.
		if len(raw) <= localPageBytes+1024 {
			pages = append(pages, transcriptPage{key, raw})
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
	version := before.version()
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
	if !before.Remote && (boundary == "" || strings.HasPrefix(boundary, "r.") || strings.HasPrefix(boundary, "m.")) {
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
		if len(pages) > 0 {
			if err := s.saveTranscriptPages(id, "local", version, pages); err != nil {
				return header, err
			}
		}
		page = p
	}
	header.Items, header.HistoryBefore = page.Items, page.Before
	return header, nil
}

// Positive journal keys occupy the range between the optional input (0)
// and the two terminal records. Run ordinals preserve canonical run order.
const (
	archiveDisposition int64 = math.MaxInt64 - 2
	archiveOutcome     int64 = math.MaxInt64 - 1
)

type runItemPage struct {
	ordinal      int
	before       int64
	previous     bool
	journalStart int
	journalRows  int
	keys         []int64
}

func archiveRunBoundary(end int, boundary string) (int, int64, error) {
	if boundary == "" {
		return end, math.MaxInt64, nil
	}
	fields := strings.Split(boundary, ".")
	if len(fields) == 2 && fields[0] == "r" { // previous single-run reader
		n, err := strconv.ParseInt(fields[1], 10, 64)
		if err == nil && n > 0 {
			return end, n, nil
		}
	}
	if len(fields) == 3 && fields[0] == "m" {
		ord, err := strconv.Atoi(fields[1])
		n, nerr := strconv.ParseInt(fields[2], 10, 64)
		if err == nil && nerr == nil && ord >= 0 && ord <= end && n >= 0 {
			return ord, n, nil
		}
	}
	return 0, 0, ErrRejected
}

func (s *Store) archivedRunPage(header TaskFeed, task Task, pos feedPosition, boundary string) (TaskFeed, bool, error) {
	var notes bool
	if err := s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM task_owner_notes WHERE task_id=? AND state<>'deleted')`, task.ID).Scan(&notes); err != nil || notes {
		return header, false, err
	}
	ord, before, err := archiveRunBoundary(pos.Ordinal, boundary)
	if err != nil {
		return header, false, err
	}
	var chunks [][]FeedItem
	count, used := 0, 64
	for {
		page := runItemPage{ordinal: ord, before: before}
		feed, err := s.buildTaskFeed(header, task, false, &page)
		if err != nil {
			return header, false, err
		}
		start, floor := len(feed.Items), 0
		if page.journalRows == 61 {
			// Keep one row of lookahead between this page and older journal rows.
			floor = page.journalStart + 1
		}
		for start > floor && count < 64 {
			raw, err := json.Marshal(feed.Items[start-1])
			if err != nil {
				return header, false, err
			}
			if count > 0 && used+len(raw)+1 > localPageBytes {
				break
			}
			used += len(raw) + 1
			count++
			start--
		}
		if start < len(feed.Items) {
			chunks = append(chunks, feed.Items[start:])
		}
		if start > 0 {
			cut := before
			if start < len(feed.Items) {
				cut = page.keys[start]
			}
			header.HistoryBefore = fmt.Sprintf("m.%d.%d", page.ordinal, cut)
			break
		}
		if !page.previous {
			break
		}
		ord, before = page.ordinal-1, math.MaxInt64
		if count == 64 || used >= localPageBytes {
			header.HistoryBefore = fmt.Sprintf("m.%d.%d", ord, before)
			break
		}
	}
	latest, err := s.feedPosition(task.ID)
	if err != nil || latest != pos {
		return header, false, err
	}
	header.Items = make([]FeedItem, 0, count)
	for i := len(chunks) - 1; i >= 0; i-- {
		header.Items = append(header.Items, chunks[i]...)
	}
	return header, true, nil
}
