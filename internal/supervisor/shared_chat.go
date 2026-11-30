package supervisor

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/journal"
)

const (
	sharedChatRequest   = "shared_chat_request"
	sharedChatReply     = "shared_chat_reply"
	sharedNoteRequest   = "shared_note_request"
	sharedNoteReply     = "shared_note_reply"
	sharedChatWait      = 15 * time.Second
	sharedChatReplyWait = 5 * time.Second
	sharedNoteWait      = 8 * time.Second
)

type sharedChatMessage struct {
	Kind   string                 `json:"kind"`
	Task   string                 `json:"task"`
	ID     string                 `json:"id"`
	Before string                 `json:"before,omitempty"`
	After  string                 `json:"after,omitempty"`
	Known  string                 `json:"known,omitempty"`
	Page   *core.SharedChatPage   `json:"page,omitempty"`
	Note   *core.SharedNote       `json:"note,omitempty"`
	Result *core.SharedNoteResult `json:"result,omitempty"`
}

type sharedChatRead struct {
	broker, peer, task, kind string
	reply                    chan sharedChatMessage
}

type sharedChatReads struct {
	mu      sync.Mutex
	pending map[string]sharedChatRead
}

// SharedTaskChat reads a page through the mailbox. Pending reads belong to
// this process and are discarded on timeout or shutdown.
func (s *Supervisor) SharedTaskChat(ctx context.Context, peer, task, before, known, after string) (core.SharedChatPage, error) {
	unavailable := core.SharedChatPage{State: "unavailable"}
	if s.server == nil || len(before) > 64 || len(known) > 32 || len(after) > 64 || (before != "" && (known != "" || after != "")) {
		return unavailable, nil
	}
	network, ok := s.server.Network()
	if !ok {
		return unavailable, nil
	}
	state, err := s.store.SharedChatSource(network.BrokerID, peer, task)
	if err != nil || state != "ready" {
		return core.SharedChatPage{State: state}, err
	}
	reply, state, err := s.exchangeSharedChat(ctx, network, peer, "chat-request:", sharedChatReply,
		sharedChatMessage{Kind: sharedChatRequest, Task: task, Before: before, Known: known, After: after}, sharedChatWait)
	if reply.Page != nil {
		return *reply.Page, nil
	}
	return core.SharedChatPage{State: state}, err
}

func (s *Supervisor) SendSharedTaskNote(ctx context.Context, note core.SharedNote) (core.SharedNoteResult, error) {
	unconfirmed := core.SharedNoteResult{State: "unconfirmed"}
	if s.server == nil || !note.Valid() {
		return unconfirmed, nil
	}
	network, ok := s.server.Network()
	if !ok {
		return unconfirmed, nil
	}
	state, err := s.store.SharedNoteSource(network.BrokerID, note.Peer, note.Task)
	if err != nil || state != "ready" {
		return unconfirmed, err
	}
	peer := note.Peer
	note.Peer = ""
	reply, _, err := s.exchangeSharedChat(ctx, network, peer, "chat-note-request:", sharedNoteReply,
		sharedChatMessage{Kind: sharedNoteRequest, Task: note.Task, Note: &note}, sharedNoteWait)
	if reply.Result != nil {
		return *reply.Result, nil
	}
	return unconfirmed, err
}

func (s *Supervisor) exchangeSharedChat(ctx context.Context, network broker.Network, peer, prefix, replyKind string, body sharedChatMessage, wait time.Duration) (sharedChatMessage, string, error) {
	id, err := core.NewSessionUUID()
	if err != nil {
		return sharedChatMessage{}, "unavailable", err
	}
	body.ID = id
	read := sharedChatRead{network.BrokerID, peer, body.Task, replyKind, make(chan sharedChatMessage, 1)}
	s.sharedChat.mu.Lock()
	if len(s.sharedChat.pending) >= 16 {
		s.sharedChat.mu.Unlock()
		return sharedChatMessage{}, "busy", nil
	}
	if s.sharedChat.pending == nil {
		s.sharedChat.pending = make(map[string]sharedChatRead)
	}
	s.sharedChat.pending[id] = read
	s.sharedChat.mu.Unlock()
	defer func() {
		s.sharedChat.mu.Lock()
		delete(s.sharedChat.pending, id)
		s.sharedChat.mu.Unlock()
	}()

	ctx, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	raw, err := json.Marshal(body)
	if err != nil {
		return sharedChatMessage{}, "unavailable", err
	}
	if err := s.server.Send(ctx, network, peer, prefix+id, raw); err != nil {
		return sharedChatMessage{}, "unavailable", nil
	}
	select {
	case reply := <-read.reply:
		return reply, "", nil
	case <-ctx.Done():
		return sharedChatMessage{}, "timeout", nil
	case <-s.ctx.Done():
		return sharedChatMessage{}, "unavailable", nil
	}
}

func (s *Supervisor) handleSharedChat(ctx context.Context, network broker.Network, m broker.Message) (bool, error) {
	var body sharedChatMessage
	if json.Unmarshal(m.Body, &body) != nil || (body.Kind != sharedChatRequest && body.Kind != sharedChatReply && body.Kind != sharedNoteRequest && body.Kind != sharedNoteReply) {
		return false, nil
	}
	if body.Kind == sharedNoteRequest && len(m.Body) <= broker.MaxMessageBody &&
		validSharedChatRequest(m, "chat-note-request:", body.ID, sharedNoteWait) && body.Note != nil &&
		body.Note.Peer == "" && body.Note.Task == body.Task && body.Note.Valid() {
		result, err := s.store.AcceptSharedNote(network.BrokerID, m.From, *body.Note)
		if err != nil {
			return true, err
		}
		fresh, err := s.store.ConsumeSharedChatDelivery(network.BrokerID, m.Seq)
		if err == nil && fresh {
			s.sendSharedChatReply(ctx, network, m.From, "chat-note-reply:", sharedChatMessage{
				Kind: sharedNoteReply, Task: body.Task, ID: body.ID, Result: &result,
			})
		}
		return true, err
	}
	fresh, err := s.store.ConsumeSharedChatDelivery(network.BrokerID, m.Seq)
	if err != nil || !fresh {
		return true, err
	}
	switch body.Kind {
	case sharedChatReply, sharedNoteReply:
		validPage := body.Kind == sharedChatReply && m.OpID == "chat-reply:"+body.ID &&
			body.Page != nil && len(m.Body) <= core.SharedChatPageBytes
		validNote := body.Kind == sharedNoteReply && m.OpID == "chat-note-reply:"+body.ID &&
			body.Result != nil && (body.Result.State == "queued" || body.Result.State == "refused") && len(m.Body) <= 1024
		if !validPage && !validNote {
			return true, nil
		}
		s.sharedChat.mu.Lock()
		read, ok := s.sharedChat.pending[body.ID]
		if ok && read.broker == network.BrokerID && read.peer == m.From && read.task == body.Task && read.kind == body.Kind {
			delete(s.sharedChat.pending, body.ID)
			read.reply <- body
		}
		s.sharedChat.mu.Unlock()
	case sharedChatRequest:
		if len(m.Body) > 1024 || !validSharedChatRequest(m, "chat-request:", body.ID, sharedChatWait) ||
			len(body.Before) > 64 || len(body.Known) > 32 || len(body.After) > 64 || (body.Before != "" && (body.Known != "" || body.After != "")) {
			return true, nil
		}
		page, err := s.store.ReadSharedChat(network.BrokerID, m.From, body.Task, body.Before, body.Known, body.After)
		if err != nil {
			journal.Printf("shared chat: could not read the requested transcript")
			page = core.SharedChatPage{State: "unavailable"}
		}
		s.sendSharedChatReply(ctx, network, m.From, "chat-reply:", sharedChatMessage{Kind: sharedChatReply, Task: body.Task, ID: body.ID, Page: &page})
	}
	return true, nil
}

func validSharedChatRequest(m broker.Message, prefix, id string, wait time.Duration) bool {
	// The broker assigns At. An expired request must not enqueue a late note.
	at, err := time.Parse(time.RFC3339Nano, m.At)
	return err == nil && time.Since(at) <= 2*wait && len(id) == 36 &&
		!strings.ContainsAny(id, "\r\n") && m.OpID == prefix+id
}

func (s *Supervisor) sendSharedChatReply(ctx context.Context, network broker.Network, peer, prefix string, body sharedChatMessage) {
	raw, err := json.Marshal(body)
	if err != nil || len(raw) > core.SharedChatPageBytes {
		return
	}
	wait := time.Second
	if body.Kind == sharedChatReply {
		// A network member opens a fresh TLS connection to send the page.
		wait = sharedChatReplyWait
	}
	call, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	if err := s.server.Send(call, network, peer, prefix+body.ID, raw); err != nil && body.Kind == sharedChatReply && ctx.Err() == nil {
		journal.Printf("shared chat: could not send the transcript page through the broker")
	}
}
