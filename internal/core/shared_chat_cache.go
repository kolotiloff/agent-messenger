package core

import (
	"database/sql"
	"encoding/json"
	"errors"
)

// CachedSharedChat reads pages for this membership's published and retained chats.
func (s *Store) CachedSharedChat(peer, task, boundary string) (SharedChatPage, error) {
	page := SharedChatPage{State: "missing"}
	var raw []byte
	err := s.db.QueryRow(`SELECT page FROM shared_chat_pages WHERE broker=(SELECT value FROM meta WHERE key='net_broker') AND peer=? AND task=? AND boundary=?
 AND NOT EXISTS (SELECT 1 FROM net_tasks_hidden WHERE peer=? AND task=?)`, peer, task, boundary, peer, task).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return page, nil
	}
	if err != nil {
		return page, err
	}
	err = json.Unmarshal(raw, &page)
	page.restoreBefore()
	return page, err
}

// A live suffix is itself a valid (short) tail page. Its previous boundary
// still allows the reader to fetch earlier parts from the source.
func (s *Store) RecordSharedChatPage(broker, self, peer, task, boundary string, page SharedChatPage) error {
	return s.tx(func(tx *sql.Tx) error { return recordSharedChatPage(tx, broker, self, peer, task, boundary, page) })
}

// ConsumeSharedChatPage applies an authenticated reply and its mailbox cursor
// in the same machine database transaction on both storage layouts.
func (s *Store) ConsumeSharedChatPage(broker, self, peer, task, boundary string, seq int64, page SharedChatPage) (bool, error) {
	return s.consumeChatDelivery(broker, seq, func(tx *sql.Tx) error { return recordSharedChatPage(tx, broker, self, peer, task, boundary, page) })
}

func recordSharedChatPage(tx *sql.Tx, broker, self, peer, task, boundary string, page SharedChatPage) error {
	current, err := currentBroker(tx)
	if err != nil || current != broker {
		return err
	}
	member, err := metaValue(tx, "net_self")
	if err != nil || member != self {
		return err
	}
	if page.State == "unavailable" || page.State == "unsupported" {
		return forgetSharedChat(tx, peer, task)
	}
	if page.State != "ready" {
		return nil
	}
	row, err := publishedPeerTask(tx, peer, task)
	if row.ID == "" && err == nil {
		row, err = retainedChat(tx, broker, peer, task)
	}
	if err != nil || !row.Chat {
		return err
	}
	if page.Retained {
		var hidden bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM net_tasks_hidden WHERE peer=? AND task=?)`, peer, task).Scan(&hidden); err != nil || hidden {
			return err
		}
		row.ChatWrite = false
		row.Edit = nil
		raw, err := json.Marshal(row)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO shared_chat_catalog(broker,peer,task,project,name,summary,checked) VALUES(?,?,?,?,COALESCE((SELECT name FROM net_tasks WHERE peer=?),?),?,unixepoch())
 ON CONFLICT(broker,peer,task) DO UPDATE SET summary=excluded.summary,checked=excluded.checked`, broker, peer, task, row.Project, peer, peer, string(raw))
		if err != nil {
			return err
		}
	}
	page.restoreBefore()
	if boundary == "" && page.Start > 0 {
		// Preserve the overlapping prefix of a previously cached tail.
		var raw []byte
		err := tx.QueryRow(`SELECT page FROM shared_chat_pages WHERE broker=? AND peer=? AND task=? AND boundary=''`, broker, peer, task).Scan(&raw)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		var prev SharedChatPage
		if err == nil && json.Unmarshal(raw, &prev) == nil {
			prev.restoreBefore()
			n := page.Start - prev.Start
			if n > 0 && n <= len(prev.Parts) && prev.Parts[n-1].Key == page.Previous {
				combined := append(prev.Parts[:n:n], page.Parts...)
				merged := page
				merged.Parts, merged.Before, merged.Start, merged.Previous = combined, prev.Before, prev.Start, prev.Previous
				data, err := json.Marshal(merged)
				if err == nil && len(combined) <= sharedChatPageParts && len(data) <= SharedChatPageBytes {
					page = merged
				} else if page.Before != "" {
					prev.Parts = prev.Parts[:n]
					prev.After = ""
					prefix, err := json.Marshal(prev)
					if err != nil {
						return err
					}
					if _, err := tx.Exec(`INSERT OR REPLACE INTO shared_chat_pages VALUES(?,?,?,?,?)`, broker, peer, task, page.Before, prefix); err != nil {
						return err
					}
				}
			}
		}
	}
	raw, err := json.Marshal(page)
	if err != nil || len(raw) > SharedChatPageBytes {
		return err
	}
	_, err = tx.Exec(`INSERT OR REPLACE INTO shared_chat_pages(broker,peer,task,boundary,page) VALUES(?,?,?,?,?)`, broker, peer, task, boundary, raw)
	if err != nil {
		return err
	}
	// Keep the most recent snapshot of each retained chat available offline.
	// Older pages and snapshots from legacy sources share a 512-page budget.
	_, err = tx.Exec(`DELETE FROM shared_chat_pages WHERE rowid IN (
 SELECT p.rowid FROM shared_chat_pages p WHERE p.boundary<>'' OR NOT EXISTS
 (SELECT 1 FROM shared_chat_catalog c WHERE (c.broker,c.peer,c.task)=(p.broker,p.peer,p.task))
 ORDER BY p.rowid DESC LIMIT -1 OFFSET 512)`)
	return err
}
