package supervisor

import (
	"context"
	"encoding/json"
	"errors"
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
	Watch  bool                   `json:"watch,omitempty"`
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
	broker, peer, task, kind, before string
	reply                            chan sharedChatMessage
}

type sharedWatchKey struct{ broker, self, peer, task, known, after string }

type sharedWatch struct {
	users  int
	done   chan struct{}
	cancel context.CancelFunc
	page   core.SharedChatPage
	err    error
}

type sharedChatReads struct {
	open      map[sharedWatchKey]*sharedWatch
	mu        sync.Mutex
	pending   map[string]sharedChatRead
	watches   map[string]int
	watching  int
	checking  bool
	busyReply bool
}

// SharedTaskChat reads a page through the mailbox. Pending reads belong to
// this process and are discarded on timeout or shutdown.
func (s *Supervisor) SharedTaskChat(ctx context.Context, peer, task, before, known, after string) (core.SharedChatPage, error) {
	return s.readSharedTaskChat(ctx, peer, task, before, known, after, false)
}

func (s *Supervisor) WatchSharedTaskChat(ctx context.Context, peer, task, known, after string) (core.SharedChatPage, error) {
	return s.readSharedTaskChat(ctx, peer, task, "", known, after, true)
}

func (s *Supervisor) readSharedTaskChat(ctx context.Context, peer, task, before, known, after string, watch bool) (core.SharedChatPage, error) {
	unavailable := core.SharedChatPage{State: "unavailable"}
	if s.server == nil {
		return core.SharedChatPage{State: "offline"}, nil
	}
	if len(before) > 64 || len(known) > 32 || len(after) > 64 || (before != "" && (known != "" || after != "")) {
		return unavailable, nil
	}
	network, ok := s.server.Network()
	if !ok {
		return core.SharedChatPage{State: "offline"}, nil
	}
	state, err := s.store.SharedChatSource(network.BrokerID, peer, task)
	if err != nil || state != "ready" {
		return core.SharedChatPage{State: state}, err
	}
	if watch {
		return s.joinSharedWatch(ctx, network, peer, task, known, after)
	}
	return s.fetchSharedPage(ctx, network, peer, task, before, known, after, false)
}

// Readers with the same cursor share a mailbox exchange. Closing one window
// cancels its own wait. The last reader also cancels the network exchange.
func (s *Supervisor) joinSharedWatch(ctx context.Context, network broker.Network, peer, task, known, after string) (core.SharedChatPage, error) {
	r := &s.sharedChat
	key := sharedWatchKey{network.BrokerID, network.Self, peer, task, known, after}
	r.mu.Lock()
	w := r.open[key]
	if w == nil {
		if len(r.open) >= 16 {
			r.mu.Unlock()
			return core.SharedChatPage{State: "busy"}, nil
		}
		call, cancel := context.WithCancel(s.ctx)
		w = &sharedWatch{done: make(chan struct{}), cancel: cancel}
		if r.open == nil {
			r.open = make(map[sharedWatchKey]*sharedWatch)
		}
		r.open[key] = w
		s.bg.Add(1)
		go func() {
			defer s.bg.Done()
			defer cancel()
			w.page, w.err = s.fetchSharedPage(call, network, peer, task, "", known, after, true)
			r.mu.Lock()
			if r.open[key] == w {
				delete(r.open, key)
			}
			close(w.done)
			r.mu.Unlock()
		}()
	}
	w.users++
	r.mu.Unlock()
	defer func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		w.users--
		if w.users == 0 && r.open[key] == w {
			delete(r.open, key)
			w.cancel()
		}
	}()
	select {
	case <-w.done:
		return w.page, w.err
	case <-ctx.Done():
		return core.SharedChatPage{State: "timeout"}, nil
	}
}

func (s *Supervisor) fetchSharedPage(ctx context.Context, network broker.Network, peer, task, before, known, after string, watch bool) (core.SharedChatPage, error) {
	reply, state, err := s.exchangeSharedChat(ctx, network, peer, "chat-request:", sharedChatReply,
		sharedChatMessage{Kind: sharedChatRequest, Watch: watch, Task: task, Before: before, Known: known, After: after}, sharedChatWait)
	if reply.Page != nil {
		return *reply.Page, nil
	}
	return core.SharedChatPage{State: state}, err
}

func (s *Supervisor) CachedSharedTaskChat(peer, task, before string) (core.SharedChatPage, error) {
	return s.store.CachedSharedChat(peer, task, before)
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
	read := sharedChatRead{network.BrokerID, peer, body.Task, replyKind, body.Before, make(chan sharedChatMessage, 1)}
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
		if replyKind == sharedChatReply && (errors.Is(err, broker.ErrRecipient) || errors.Is(err, broker.ErrRevoked)) {
			target := peer
			if errors.Is(err, broker.ErrRevoked) {
				target = ""
			}
			if err := s.store.DropSharedChatAccess(network.BrokerID, network.Self, target); err != nil {
				return sharedChatMessage{}, "unavailable", err
			}
			s.notifyWindowChanges()
			return sharedChatMessage{}, "unavailable", nil
		}
		return sharedChatMessage{}, "offline", nil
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
	if body.Kind == sharedChatReply && body.Page != nil && len(m.Body) <= core.SharedChatPageBytes && m.OpID == "chat-reply:"+body.ID {
		r := &s.sharedChat
		r.mu.Lock()
		read, ok := r.pending[body.ID]
		if ok && read.kind == body.Kind && read.broker == network.BrokerID && read.peer == m.From && read.task == body.Task {
			fresh, err := s.store.ConsumeSharedChatPage(network.BrokerID, network.Self, m.From, body.Task, read.before, m.Seq, *body.Page)
			if err == nil && fresh {
				delete(r.pending, body.ID)
				read.reply <- body
				if body.Page.State == "unavailable" || body.Page.State == "unsupported" {
					for id, other := range r.pending {
						if other.kind == read.kind && other.broker == read.broker && other.peer == read.peer && other.task == read.task {
							delete(r.pending, id)
							other.reply <- body
						}
					}
					s.notifyWindowChanges()
				}
			}
			r.mu.Unlock()
			return true, err
		}
		r.mu.Unlock()
	}

	fresh, err := s.store.ConsumeSharedChatDelivery(network.BrokerID, m.Seq)
	if err != nil || !fresh {
		return true, err
	}
	switch body.Kind {
	case sharedNoteReply:
		validNote := body.Kind == sharedNoteReply && m.OpID == "chat-note-reply:"+body.ID &&
			body.Result != nil && (body.Result.State == "queued" || body.Result.State == "refused") && len(m.Body) <= 1024
		if !validNote {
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
		if !s.startSharedChatRead(network, m, body) {
			s.sendSharedChatBusy(ctx, network, m.From, body)
		}
	}
	return true, nil
}

// One rejection can be in flight in addition to the read slots. A slow
// network must not hold the mailbox consumer while it explains overload.
// Additional read-only requests can retry within the reader's own budget.
func (s *Supervisor) sendSharedChatBusy(ctx context.Context, n broker.Network, peer string, request sharedChatMessage) {
	r := &s.sharedChat
	r.mu.Lock()
	if r.busyReply {
		r.mu.Unlock()
		return
	}
	r.busyReply = true
	r.mu.Unlock()
	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		defer func() { r.mu.Lock(); r.busyReply = false; r.mu.Unlock() }()
		page := core.SharedChatPage{State: "busy"}
		s.sendSharedChatReply(ctx, n, peer, "chat-reply:", sharedChatMessage{Kind: sharedChatReply, Task: request.Task, ID: request.ID, Page: &page})
	}()
}

func validSharedChatRequest(m broker.Message, prefix, id string, wait time.Duration) bool {
	// The broker assigns At. An expired request must not enqueue a late note.
	at, err := m.EnqueuedTime()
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

// The network loop consumes the durable request before starting a read-only
// watch. Bound watches globally and per reader so a quiet tab cannot occupy
// the mailbox consumer or keep the store open during shutdown.
func (s *Supervisor) startSharedChatRead(network broker.Network, msg broker.Message, body sharedChatMessage) bool {
	peer := msg.From
	r := &s.sharedChat
	r.mu.Lock()
	if r.watching >= 8 || r.watches[peer] >= 2 {
		r.mu.Unlock()
		return false
	}
	if r.watches == nil {
		r.watches = map[string]int{}
	}
	r.watches[peer]++
	r.watching++
	r.mu.Unlock()
	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		defer func() {
			r.mu.Lock()
			r.watching--
			r.watches[peer]--
			if r.watches[peer] == 0 {
				delete(r.watches, peer)
			}
			r.mu.Unlock()
		}()
		// Bound work by the remaining mailbox read budget. A small skew is
		// tolerated and a clock ahead of this host cannot extend the budget.
		sent, _ := msg.EnqueuedTime()
		budget := min(sharedChatWait, sharedChatWait+time.Second-time.Since(sent))
		if budget <= 0 {
			return
		}
		ctx, cancel := context.WithTimeout(s.ctx, budget)
		defer cancel()
		s.serveSharedChatPage(ctx, network, peer, body, body.Watch && body.Before == "" && body.Known != "")
	}()
	return true
}

func (s *Supervisor) serveSharedChatPage(ctx context.Context, network broker.Network, peer string, body sharedChatMessage, watch bool) {
	var deadline <-chan time.Time
	if watch {
		timer := time.NewTimer(4 * time.Second)
		defer timer.Stop()
		deadline = timer.C
	}
	for {
		change := s.windowChangesSignal()
		page, err := s.store.ReadSharedChat(network.BrokerID, peer, body.Task, body.Before, body.Known, body.After)
		if err != nil {
			journal.Printf("shared chat: could not read the requested transcript")
			page = core.SharedChatPage{State: "busy"}
		}
		if page.State == "unchanged" && deadline != nil {
			select {
			case <-ctx.Done():
				return
			case <-s.ctx.Done():
				return
			case <-change:
				continue
			case <-deadline:
				deadline = nil
				continue
			}
		}
		page.Watch = watch
		s.sendSharedChatReply(ctx, network, peer, "chat-reply:", sharedChatMessage{Kind: sharedChatReply, Task: body.Task, ID: body.ID, Page: &page})
		return
	}
}

func (s *Supervisor) verifyRetainedChats(ctx context.Context, n broker.Network) {
	r := &s.sharedChat
	r.mu.Lock()
	if r.checking {
		r.mu.Unlock()
		return
	}
	r.checking = true
	r.mu.Unlock()
	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		defer func() { r.mu.Lock(); r.checking = false; r.mu.Unlock() }()
		refs, err := s.store.TakeSharedChatChecks(n.BrokerID, n.Self)
		if err != nil {
			journal.Printf("shared chat: could not list retained grants")
			return
		}
		for _, ref := range refs {
			if ctx.Err() != nil {
				return
			}
			_, _, _ = s.exchangeSharedChat(ctx, n, ref.Peer, "chat-request:", sharedChatReply, sharedChatMessage{Kind: sharedChatRequest, Task: ref.Task, Known: core.SharedChatAccessCheck}, sharedChatWait)
		}
	}()
}
