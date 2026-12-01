package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"
)

// WindowAttachment describes the saved file without putting its bytes in the transcript.
type WindowAttachment struct {
	Path    string `json:"path"`
	Dir     bool   `json:"dir,omitempty"`
	ImageID string `json:"image_id,omitempty"`
	Preview string `json:"preview,omitempty"`
}

const WindowAttachmentImagePrefix = "attachment|"

func windowAttachmentFiles(tx *sql.Tx, task, source string) ([]TaskAttachment, error) {
	var raw []byte
	var err error
	kind, key, _ := strings.Cut(source, ".")
	switch kind {
	case "task":
		return getTaskAttachments(tx, task)
	case "note":
		err = tx.QueryRow(`SELECT a.payload FROM message_attachments a JOIN task_owner_notes n
 ON n.task_id=a.task_id AND n.op_id=a.op_id WHERE a.task_id=? AND n.id=? AND n.state<>'deleted'`, task, key).Scan(&raw)
	case "input":
		err = tx.QueryRow(`SELECT a.payload FROM message_attachments a JOIN task_runs r
 ON r.task_id=a.task_id AND r.op_id=a.op_id WHERE a.task_id=? AND r.id=? AND r.kind IN ('answer','continue')`, task, key).Scan(&raw)
	case "event":
		err = tx.QueryRow(`SELECT a.payload FROM task_events e LEFT JOIN task_questions q
 ON q.id=e.question_id AND q.task_id=e.task_id AND e.kind='answered'
 JOIN message_attachments a ON a.task_id=e.task_id AND a.op_id=CASE
 WHEN e.kind='answered' THEN q.answer_op
 WHEN e.kind='continued' AND substr(e.question_id,1,11)='attachment.' THEN substr(e.question_id,12)
 WHEN e.kind='continued' AND e.question_id IS NULL AND NOT EXISTS (
   SELECT 1 FROM task_events other WHERE other.task_id=e.task_id AND other.kind=e.kind AND other.text=e.text AND other.seq<>e.seq
 ) THEN (SELECT CASE WHEN COUNT(*)=1 THEN substr(MAX(m.key),14) END FROM meta m
   WHERE substr(m.key,1,13)='net_continue:' AND m.value=e.task_id||char(10)||e.text) END
 WHERE e.task_id=? AND e.seq=?`, task, key).Scan(&raw)
	default:
		return nil, nil
	}
	if errors.Is(err, sql.ErrNoRows) || err == nil && len(raw) == 0 {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var files []TaskAttachment
	err = json.Unmarshal(raw, &files)
	return files, err
}

var windowAttachmentImageTypes = map[string]bool{"image/bmp": true, "image/avif": true}

func WindowImageType(kind string) bool {
	return TaskImageTypes[kind] || windowAttachmentImageTypes[kind]
}

func windowAttachmentImageType(file TaskAttachment) string {
	if file.Dir || len(file.Data) == 0 {
		return ""
	}
	kind := http.DetectContentType(file.Data)
	if WindowImageType(kind) {
		return kind
	}
	if len(file.Data) >= 16 && string(file.Data[4:12]) == "ftypavif" {
		return "image/avif"
	}
	return ""
}

func windowAttachmentText(data []byte) string {
	if len(data) > 1024 {
		data = data[:1024]
		start := len(data) - 1
		for start > 0 && !utf8.RuneStart(data[start]) {
			start--
		}
		if !utf8.FullRune(data[start:]) {
			data = data[:start]
		}
	}
	if !utf8.Valid(data) || strings.ContainsFunc(string(data), func(r rune) bool {
		return r <= 0x1f && r != '\t' && r != '\n' && r != '\r' || r == 0x7f
	}) {
		return ""
	}
	text := strings.NewReplacer("\r\n", "\n", "\r", "\n").Replace(string(data))
	if strings.TrimSpace(text) == "" {
		return ""
	}
	lines := strings.SplitN(text, "\n", 6)
	return strings.Join(lines[:min(5, len(lines))], "\n")
}

func addWindowAttachments(tx *sql.Tx, feed *TaskFeed) error {
	for i := range feed.Items {
		item := &feed.Items[i]
		if item.sourceID == "" || len(item.Attachments) != 0 || item.Kind != "task" && item.Kind != "note" && item.Kind != "answer" {
			continue
		}
		files, err := windowAttachmentFiles(tx, feed.Task.ID, item.sourceID)
		if err != nil {
			return err
		}
		directories := make(map[string]bool)
		for index, file := range files {
			if root, _, grouped := strings.Cut(file.Path, "/"); grouped || file.Dir {
				if !directories[root] {
					item.Attachments = append(item.Attachments, WindowAttachment{Path: root, Dir: true})
					directories[root] = true
				}
				continue
			}
			attachment := WindowAttachment{Path: file.Path, Dir: file.Dir}
			if windowAttachmentImageType(file) != "" {
				attachment.ImageID = WindowAttachmentImagePrefix + feed.Task.ID + "|" + item.sourceID + "|" + strconv.Itoa(index)
			} else {
				attachment.Preview = windowAttachmentText(file.Data)
			}
			item.Attachments = append(item.Attachments, attachment)
		}
	}
	return nil
}

// withPreviewAttachmentStore follows the active project's read-only route.
// A local preview can render attachments saved by an older running client.
func withPreviewAttachmentStore(ctx context.Context, root, task string, read func(*sql.Tx) error) error {
	reader, err := OpenTaskEventReader(filepath.Join(root, "queue.sqlite"))
	if err != nil {
		return err
	}
	defer reader.Close()
	if err := reader.selectGeneration(); err != nil {
		return err
	}
	db := reader.db
	if reader.computer != nil {
		_, file, err := taskProjectFile(ctx, reader.computer, task)
		if err != nil {
			return err
		}
		db, err = openReadOnlyDatabase(filepath.Join(root, reader.generation, file))
		if err != nil {
			return err
		}
		defer db.Close()
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	return read(tx)
}

// PreviewWindowAttachments augments only items already returned by the local
// client. The older response does not serialize its database source keys.
func PreviewWindowAttachments(ctx context.Context, root string, feed *TaskFeed) error {
	for _, item := range feed.Items {
		if len(item.Attachments) == 0 && (item.Kind == "task" || item.NoteID != "" || item.Kind == "answer") {
			return withPreviewAttachmentStore(ctx, root, feed.Task.ID, func(tx *sql.Tx) error {
				return addPreviewAttachments(tx, feed)
			})
		}
	}
	return nil
}

func addPreviewAttachments(tx *sql.Tx, feed *TaskFeed) error {
	for i := range feed.Items {
		item := &feed.Items[i]
		if len(item.Attachments) != 0 {
			continue
		}
		var key string
		var err error
		switch {
		case item.Kind == "task":
			item.sourceID = "task"
		case item.Kind == "note" && item.NoteID != "":
			item.sourceID = "note." + item.NoteID
		case item.Kind == "answer" && item.Run > 0:
			err = tx.QueryRow(`SELECT id FROM task_runs WHERE task_id=? AND ordinal=? AND kind IN ('answer','continue')`, feed.Task.ID, item.Run).Scan(&key)
			if key != "" {
				item.sourceID = "input." + key
			}
		case item.Kind == "answer":
			err = tx.QueryRow(`SELECT COALESCE(CASE WHEN COUNT(*)=1 THEN CAST(MAX(seq) AS TEXT) END,'')
 FROM task_events WHERE task_id=? AND kind IN ('answered','continued') AND text=? AND created_at=?`, feed.Task.ID, item.Text, item.At).Scan(&key)
			if key != "" {
				item.sourceID = "event." + key
			}
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
	}
	return addWindowAttachments(tx, feed)
}

// WindowAttachmentImage opens an image from a specific message in a local task.
func (s *Store) WindowAttachmentImage(id string) (string, []byte, error) {
	return windowAttachmentImage(id, func(task string, read func(*sql.Tx) error) error {
		scoped, err := s.storeForTask(task)
		if err != nil {
			return err
		}
		return scoped.tx(read)
	})
}

func PreviewWindowAttachmentImage(ctx context.Context, root, id string) (string, []byte, error) {
	return windowAttachmentImage(id, func(task string, read func(*sql.Tx) error) error {
		return withPreviewAttachmentStore(ctx, root, task, read)
	})
}

func windowAttachmentImage(id string, read func(string, func(*sql.Tx) error) error) (string, []byte, error) {
	ref, ok := strings.CutPrefix(id, WindowAttachmentImagePrefix)
	parts := strings.Split(ref, "|")
	if !ok || len(parts) != 3 || parts[0] == "" || parts[1] == "" {
		return "", nil, ErrRejected
	}
	index, err := strconv.Atoi(parts[2])
	if err != nil || index < 0 || index >= MaxTaskAttachmentItems {
		return "", nil, ErrRejected
	}
	var kind string
	var data []byte
	err = read(parts[0], func(tx *sql.Tx) error {
		files, err := windowAttachmentFiles(tx, parts[0], parts[1])
		if err != nil {
			return err
		}
		if index >= len(files) {
			return ErrRejected
		}
		file := files[index]
		kind = windowAttachmentImageType(file)
		if kind == "" {
			return ErrRejected
		}
		data = file.Data
		return nil
	})
	return kind, data, err
}
