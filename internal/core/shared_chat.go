package core

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	SharedChatPageBytes = 64 << 10
	sharedChatPageParts = 24
	sharedChatPartBytes = 8 << 10
)

// SharedChatPart is plain transcript content. Parts of the same message can
// span pages. Keys bind page boundaries to the actual transcript at the source.
type SharedChatPart struct {
	ID       string   `json:"id,omitempty"`
	Revision string   `json:"revision,omitempty"`
	Key      string   `json:"key"`
	Message  int      `json:"message"`
	Item     FeedItem `json:"item"`
}

type SharedChatPage struct {
	State    string           `json:"state"`
	Retained bool             `json:"retained,omitempty"`
	Watch    bool             `json:"watch,omitempty"`
	Known    string           `json:"known,omitempty"`
	After    string           `json:"after,omitempty"`
	Before   string           `json:"before,omitempty"`
	Previous string           `json:"previous,omitempty"`
	Start    int              `json:"start"`
	Parts    []SharedChatPart `json:"parts,omitempty"`
}

// SharedChatSource verifies the locally selected route before any network read.
func (s *Store) SharedChatSource(broker, peer, task string) (string, error) {
	return s.sharedChatSource(broker, peer, task, false)
}

func (s *Store) SharedNoteSource(broker, peer, task string) (string, error) {
	return s.sharedChatSource(broker, peer, task, true)
}

func (s *Store) sharedChatSource(broker, peer, task string, write bool) (string, error) {
	state := "unavailable"
	if !netRef.MatchString(task) || !netRef.MatchString(peer) {
		return state, nil
	}
	err := s.tx(func(tx *sql.Tx) error {
		current, err := currentBroker(tx)
		if err != nil || current != broker {
			return err
		}
		row, err := publishedPeerTask(tx, peer, task)
		if row.ID == "" && err == nil && !write {
			row, err = retainedChat(tx, broker, peer, task)
		}
		if err != nil || row.ID == "" {
			return err
		}
		if !row.Chat || (write && !row.ChatWrite) {
			state = "unsupported"
			return nil
		}
		p, found, err := netPeer(tx, peer)
		if err == nil && found && !p.Reconnecting && (p.Age >= 0 && p.Age < 45 || p.ContactAge != nil && *p.ContactAge < 45) {
			state = "ready"
		} else if err == nil && !write {
			state = "offline"
		}
		return err
	})
	return state, err
}

// ConsumeSharedChatDelivery advances only the mailbox cursor. Reads do not
// create tasks, modify routes or require durable operation receipts.
func (s *Store) ConsumeSharedChatDelivery(broker string, seq int64) (bool, error) {
	return s.consumeChatDelivery(broker, seq, nil)
}

func (s *Store) consumeChatDelivery(broker string, seq int64, apply func(*sql.Tx) error) (bool, error) {
	var fresh bool
	err := s.tx(func(tx *sql.Tx) error {
		current, err := currentBroker(tx)
		if err != nil || current != broker {
			return err
		}
		old, err := metaValue(tx, "net_cursor:"+broker)
		if err != nil || seq <= atoi64(old) {
			return err
		}
		if apply != nil {
			if err := apply(tx); err != nil {
				return err
			}
		}
		fresh = true
		return advanceNetCursor(tx, broker, seq)
	})
	return fresh, err
}

// ReadSharedChat serves a read-only page of a task this computer published.
func (s *Store) ReadSharedChat(broker, peer, task, before, known, after string) (SharedChatPage, error) {
	refused := SharedChatPage{State: "unavailable"}
	if !netRef.MatchString(task) || !netRef.MatchString(peer) {
		return refused, nil
	}
	var err error
	scope := s
	if s.split != nil {
		scope, err = s.storeForTask(task)
		if errors.Is(err, ErrRejected) || errors.Is(err, sql.ErrNoRows) {
			return refused, nil
		}
		if err != nil {
			return refused, err
		}
	}
	var visible bool
	err = scope.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM tasks
 WHERE id=? AND origin_peer IS NULL AND hidden_at IS NULL AND archive_state<>'removed' AND (remote_peer IS NULL OR remote_broker=?))`,
		task, broker).Scan(&visible)
	if err != nil || !visible {
		return refused, err
	}
	var allowed, stalePeer bool
	err = s.tx(func(tx *sql.Tx) error {
		current, err := currentBroker(tx)
		if err != nil || current != broker {
			return err
		}
		p, found, err := netPeer(tx, peer)
		if err != nil || !found || p.Reconnecting {
			stalePeer = err == nil
			return err
		}
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM shared_chat_readers WHERE broker=? AND peer=? AND task=?)`, broker, peer, task).Scan(&allowed); err != nil || allowed {
			return err
		}
		ids, err := publishedTaskIDs(tx)
		if err != nil {
			return err
		}
		allowed = slices.Contains(ids, task)
		if !allowed {
			return nil
		}
		_, err = tx.Exec(`INSERT OR IGNORE INTO shared_chat_readers VALUES(?,?,?)`, broker, peer, task)
		return err
	})
	if stalePeer {
		return SharedChatPage{State: "busy"}, nil
	}
	if err != nil || !allowed {
		return refused, err
	}
	if known == SharedChatAccessCheck {
		return SharedChatPage{State: "authorized", Retained: true}, nil
	}
	position, err := scope.feedPosition(task)
	if err != nil {
		return refused, err
	}
	raw, _ := json.Marshal(position)
	version := sharedChatKey(raw)
	if before == "" && known == version {
		return SharedChatPage{State: "unchanged", Retained: true}, nil
	}
	var cached SharedChatPage
	if ok, err := scope.cachedTranscriptPage(task, "shared", version, before, &cached); err != nil {
		return refused, err
	} else if ok {
		return trimCachedTail(cached, after), nil
	}
	feed, err := scope.taskFeed(task, true)
	if err != nil {
		return refused, err
	}
	latest, err := scope.feedPosition(task)
	if err != nil {
		return refused, err
	}
	if latest != position {
		return SharedChatPage{State: "busy"}, nil
	}
	parts := sharedChatParts(feed.Items)
	if finishedTask(feed.Task.State) && len(parts) > sharedChatPageParts {
		var pages []transcriptPage
		for key := ""; len(pages) < 512; {
			p := sharedChatPage(parts, key, version, "")
			p.Retained = true
			raw, err := json.Marshal(p)
			if err != nil {
				return refused, err
			}
			pages = append(pages, transcriptPage{key, raw})
			if p.Before == "" || p.Before == key {
				break
			}
			key = p.Before
		}
		if err := scope.saveTranscriptPages(task, "shared", version, pages); err != nil {
			return refused, err
		}
	}
	page := sharedChatPage(parts, before, version, after)
	page.Retained = true
	return page, nil
}

func sharedChatKey(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:16])
}

func sharedChatParts(items []FeedItem) []SharedChatPart {
	var messages []FeedItem
	var pending strings.Builder
	var stream FeedItem
	flush := func() {
		if pending.Len() > 0 {
			stream.Text = pending.String()
			messages = append(messages, stream)
			pending.Reset()
		}
	}
	for _, item := range items {
		if item.Description == "after_report" || item.Title == "work_plan" {
			continue
		}
		switch item.Kind {
		case "text_delta":
			if pending.Len() > 0 && stream.Run != item.Run {
				flush()
			}
			if pending.Len() == 0 {
				stream = item
				stream.Kind = "text"
			}
			pending.WriteString(item.Text)
			continue
		case "text", "question", "report", "task", "note", "answer":
		default:
			continue
		}
		if pending.Len() > 0 && (item.Kind == "text" || item.Kind == "report" || item.Kind == "question") &&
			stream.Run == item.Run && strings.TrimSpace(item.Text) != "" {
			item.sourceID = stream.sourceID
			pending.Reset()
		}
		flush()
		if strings.TrimSpace(item.Text) == "" || ((item.Kind == "question" || item.Kind == "report") && !item.Verified) {
			continue
		}
		if item.Kind == "report" && len(messages) > 0 {
			last := messages[len(messages)-1]
			if last.Kind == "text" && last.Run == item.Run && (last.Title == "final_answer" || strings.TrimSpace(last.Text) == strings.TrimSpace(item.Text)) {
				item.sourceID = last.sourceID
				messages = messages[:len(messages)-1]
			}
		}
		messages = append(messages, item)
	}
	flush()
	var parts []SharedChatPart
	prefix := sha256.New()
	for i, message := range messages {
		text := strings.ToValidUTF8(message.Text, "\uFFFD")
		// Include only public message fields; no image IDs, local paths, or tool logs.
		item := FeedItem{Kind: message.Kind, Author: message.Author, At: message.At, SenderAgent: message.SenderAgent,
			SenderModel: message.SenderModel, SenderComputer: message.SenderComputer, State: message.State, Run: message.Run, Verified: message.Verified}
		item.Text = text
		revisionData, _ := json.Marshal(item)
		revision := sharedChatKey(revisionData)
		var id string
		if message.sourceID != "" {
			id = sharedChatKey([]byte(message.sourceID))
		}
		for len(text) > 0 {
			end := min(len(text), sharedChatPartBytes)
			for end < len(text) && !utf8.RuneStart(text[end]) {
				end--
			}
			item.Text = text[:end]
			raw, _ := json.Marshal(item)
			_, _ = prefix.Write(raw)
			parts = append(parts, SharedChatPart{ID: id, Revision: revision, Key: hex.EncodeToString(prefix.Sum(nil)[:16]), Message: i, Item: item})
			text = text[end:]
		}
	}
	return parts
}

func sharedChatBoundary(parts []SharedChatPart, token string) (int, bool) {
	number, key, ok := strings.Cut(token, ".")
	n, err := strconv.Atoi(number)
	return n, ok && err == nil && n > 0 && n <= len(parts) && parts[n-1].Key == key
}

func sharedChatPage(parts []SharedChatPart, before, version, after string) SharedChatPage {
	end := len(parts)
	if before != "" {
		n, ok := sharedChatBoundary(parts, before)
		if !ok {
			return SharedChatPage{State: "changed"}
		}
		end = n
	}
	start, bytes := end, 512 // reserve space for cursors and the mailbox envelope
	for start > 0 && end-start < sharedChatPageParts {
		raw, _ := json.Marshal(parts[start-1])
		if bytes+len(raw)+1 > SharedChatPageBytes {
			break
		}
		start--
		bytes += len(raw) + 1
	}
	if n, ok := sharedChatBoundary(parts, after); ok && before == "" && n >= start && n < end {
		start = n
	}
	page := SharedChatPage{State: "ready", Start: start, Parts: parts[start:end], Known: version}
	if start > 0 {
		page.Previous = parts[start-1].Key
		page.Before = strconv.Itoa(start) + "." + page.Previous
	}
	if before == "" && end > 1 {
		// The final part may grow or be replaced by the verified report.
		page.After = strconv.Itoa(end-1) + "." + parts[end-2].Key
	}
	return page
}

// A retained tail still accepts the original positional/prefix cursor.
func trimCachedTail(page SharedChatPage, after string) SharedChatPage {
	number, key, ok := strings.Cut(after, ".")
	n, err := strconv.Atoi(number)
	index := n - page.Start
	if ok && err == nil && index > 0 && index < len(page.Parts) && page.Parts[index-1].Key == key {
		page.Start, page.Previous, page.Before = n, key, after
		page.Parts = page.Parts[index:]
	}
	return page
}
