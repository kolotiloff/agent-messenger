package supervisor

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

const (
	sharedChatRequest = "shared_chat_request"
	sharedChatReply   = "shared_chat_reply"
	sharedChatWait    = 8 * time.Second
)

type sharedChatMessage struct {
	Kind   string               `json:"kind"`
	Task   string               `json:"task"`
	ID     string               `json:"id"`
	Before string               `json:"before,omitempty"`
	After  string               `json:"after,omitempty"`
	Known  string               `json:"known,omitempty"`
	Page   *core.SharedChatPage `json:"page,omitempty"`
}

type sharedChatRead struct {
	broker, peer, task string
	reply              chan core.SharedChatPage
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
	id, err := core.NewSessionUUID()
	if err != nil {
		return unavailable, err
	}
	read := sharedChatRead{network.BrokerID, peer, task, make(chan core.SharedChatPage, 1)}
	s.sharedChat.mu.Lock()
	if len(s.sharedChat.pending) >= 16 {
		s.sharedChat.mu.Unlock()
		return core.SharedChatPage{State: "busy"}, nil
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

	ctx, cancel := context.WithTimeout(ctx, sharedChatWait)
	defer cancel()
	raw, _ := json.Marshal(sharedChatMessage{Kind: sharedChatRequest, Task: task, ID: id, Before: before, Known: known, After: after})
	if err := s.server.Send(ctx, network, peer, "chat-request:"+id, raw); err != nil {
		return unavailable, nil
	}
	select {
	case page := <-read.reply:
		return page, nil
	case <-ctx.Done():
		return core.SharedChatPage{State: "timeout"}, nil
	case <-s.ctx.Done():
		return unavailable, nil
	}
}

func (s *Supervisor) handleSharedChat(ctx context.Context, network broker.Network, m broker.Message) (bool, error) {
	var body sharedChatMessage
	if json.Unmarshal(m.Body, &body) != nil || (body.Kind != sharedChatRequest && body.Kind != sharedChatReply) {
		return false, nil
	}
	fresh, err := s.store.ConsumeSharedChatDelivery(network.BrokerID, m.Seq)
	if err != nil || !fresh {
		return true, err
	}
	switch body.Kind {
	case sharedChatReply:
		if m.OpID != "chat-reply:"+body.ID || body.Page == nil || len(m.Body) > core.SharedChatPageBytes {
			return true, nil
		}
		s.sharedChat.mu.Lock()
		read, ok := s.sharedChat.pending[body.ID]
		if ok && read.broker == network.BrokerID && read.peer == m.From && read.task == body.Task {
			delete(s.sharedChat.pending, body.ID)
			read.reply <- *body.Page
		}
		s.sharedChat.mu.Unlock()
	case sharedChatRequest:
		if len(m.Body) > 1024 || len(body.ID) != 36 || strings.ContainsAny(body.ID, "\r\n") || m.OpID != "chat-request:"+body.ID ||
			len(body.Before) > 64 || len(body.Known) > 32 || len(body.After) > 64 || (body.Before != "" && (body.Known != "" || body.After != "")) {
			return true, nil
		}
		// At is assigned by the broker. Drop old reads after a reconnect.
		at, err := time.Parse(time.RFC3339Nano, m.At)
		if err != nil || time.Since(at) > 2*sharedChatWait {
			return true, nil
		}
		page, err := s.store.ReadSharedChat(network.BrokerID, m.From, body.Task, body.Before, body.Known, body.After)
		if err != nil {
			page = core.SharedChatPage{State: "unavailable"}
		}
		raw, _ := json.Marshal(sharedChatMessage{Kind: sharedChatReply, Task: body.Task, ID: body.ID, Page: &page})
		if len(raw) <= core.SharedChatPageBytes {
			call, cancel := context.WithTimeout(ctx, time.Second)
			defer cancel()
			// A delayed or undelivered read expires in the requesting window.
			_ = s.server.Send(call, network, m.From, "chat-reply:"+body.ID, raw)
		}
	}
	return true, nil
}
