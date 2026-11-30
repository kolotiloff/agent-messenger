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
	Key     string   `json:"key"`
	Message int      `json:"message"`
	Item    FeedItem `json:"item"`
}

type SharedChatPage struct {
	State    string           `json:"state"`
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
		}
		return err
	})
	return state, err
}

// ConsumeSharedChatDelivery advances only the mailbox cursor. Reads do not
// create tasks, modify routes or require durable operation receipts.
func (s *Store) ConsumeSharedChatDelivery(broker string, seq int64) (bool, error) {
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
	var allowed bool
	err := s.tx(func(tx *sql.Tx) error {
		current, err := currentBroker(tx)
		if err != nil || current != broker {
			return err
		}
		p, found, err := netPeer(tx, peer)
		if err != nil || !found || p.Reconnecting {
			return err
		}
		ids, err := publishedTaskIDs(tx)
		allowed = err == nil && slices.Contains(ids, task)
		return err
	})
	if err != nil || !allowed {
		return refused, err
	}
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
 WHERE id=? AND origin_peer IS NULL AND hidden_at IS NULL AND (remote_peer IS NULL OR remote_broker=?))`,
		task, broker).Scan(&visible)
	if err != nil || !visible {
		return refused, err
	}
	position, err := scope.feedPosition(task)
	if err != nil {
		return refused, err
	}
	raw, _ := json.Marshal(position)
	version := sharedChatKey(raw)
	if before == "" && known == version {
		return SharedChatPage{State: "unchanged"}, nil
	}
	feed, err := scope.TaskFeed(task)
	if err != nil {
		return refused, err
	}
	// If the feed changed during the read, the next refresh rebuilds it.
	return sharedChatPage(sharedChatParts(feed.Items), before, version, after), nil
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
			pending.Reset()
		}
		flush()
		if strings.TrimSpace(item.Text) == "" || ((item.Kind == "question" || item.Kind == "report") && !item.Verified) {
			continue
		}
		if item.Kind == "report" && len(messages) > 0 {
			last := messages[len(messages)-1]
			if last.Kind == "text" && last.Run == item.Run && (last.Title == "final_answer" || strings.TrimSpace(last.Text) == strings.TrimSpace(item.Text)) {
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
		for len(text) > 0 {
			end := min(len(text), sharedChatPartBytes)
			for end < len(text) && !utf8.RuneStart(text[end]) {
				end--
			}
			item.Text = text[:end]
			raw, _ := json.Marshal(item)
			_, _ = prefix.Write(raw)
			parts = append(parts, SharedChatPart{Key: hex.EncodeToString(prefix.Sum(nil)[:16]), Message: i, Item: item})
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
