package broker

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"
)

const inboxWatchTime = 6 * time.Second

// ErrNoInboxWatch leaves older brokers on the ordinary mailbox polling path.
var ErrNoInboxWatch = errors.New("broker does not support inbox notifications")

type inboxWaiters struct {
	mu     sync.Mutex
	peers  map[string]*inboxWait
	remote map[string]bool
	public int
}

type inboxWait struct {
	ready chan struct{}
	users int
}

func (w *inboxWaiters) listen(peer string) (<-chan struct{}, func()) {
	w.mu.Lock()
	if w.peers == nil {
		w.peers = make(map[string]*inboxWait)
	}
	wait := w.peers[peer]
	if wait == nil {
		wait = &inboxWait{ready: make(chan struct{})}
		w.peers[peer] = wait
	}
	wait.users++
	w.mu.Unlock()
	return wait.ready, func() {
		w.mu.Lock()
		defer w.mu.Unlock()
		wait.users--
		if wait.users == 0 && w.peers[peer] == wait {
			delete(w.peers, peer)
		}
	}
}

func (w *inboxWaiters) notify(peer string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if wait := w.peers[peer]; wait != nil {
		delete(w.peers, peer)
		close(wait.ready)
	}
}

// Leave connection slots for writes and for clients that use polling.
func (w *inboxWaiters) reserveRemote(peer string, public bool) (func(), bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.remote[peer] || len(w.remote) >= maxConnectionsPerSource/2 || (public && w.public >= maxPublicConnections/2) {
		return nil, false
	}
	if w.remote == nil {
		w.remote = make(map[string]bool)
	}
	w.remote[peer] = true
	if public {
		w.public++
	}
	return func() {
		w.mu.Lock()
		defer w.mu.Unlock()
		delete(w.remote, peer)
		if public {
			w.public--
		}
	}, true
}

type inboxNotification struct {
	ServerTime string    `json:"server_time,omitempty"`
	BrokerID   string    `json:"broker_id"`
	DeviceID   string    `json:"device_id"`
	Ready      bool      `json:"ready"`
	Messages   []Message `json:"messages,omitempty"`
}

// Subscribe before reading the cursor gap to catch a send racing this call.
// Waiting holds no database connection or transaction and never acknowledges messages.
func (b *Broker) waitInbox(parent context.Context, peer string, after int64) (bool, error) {
	ctx, cancel := context.WithTimeout(parent, inboxWatchTime)
	defer cancel()
	for {
		change, release := b.inboxWaiters.listen(peer)
		var ready bool
		err := b.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM messages
 WHERE recipient=? AND seq>?)`, peer, after).Scan(&ready)
		if err == nil && !ready {
			select {
			case <-ctx.Done():
				err = ctx.Err()
			case <-change:
				release()
				continue
			}
		}
		release()
		if errors.Is(err, context.DeadlineExceeded) && parent.Err() == nil && ctx.Err() == context.DeadlineExceeded {
			return false, nil
		}
		return ready, err
	}
}

func (b *Broker) handleInboxWatch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	d, ok := b.authorized(w, r)
	if !ok {
		return
	}
	after, err := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	if err != nil || after < 0 {
		http.Error(w, "cursor", http.StatusBadRequest)
		return
	}
	release, ok := b.inboxWaiters.reserveRemote(d.ID, !localRequest(r))
	if !ok {
		http.Error(w, "watch capacity", http.StatusServiceUnavailable)
		return
	}
	defer release()
	ready, err := b.waitInbox(r.Context(), d.ID, after)
	if err != nil {
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
		return
	}
	out := inboxNotification{BrokerID: b.ID(), DeviceID: d.ID, Ready: ready}
	if ready && r.URL.Query().Get("messages") == "1" {
		out.Messages, err = b.peekInbox(d.ID, after)
		out.ServerTime = b.now().UTC().Format(time.RFC3339Nano)
		if err != nil {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
	}
	if member, err := b.member(d.ID); err != nil || !member {
		http.Error(w, "device", http.StatusUnauthorized)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// WaitInbox observes the current network without advancing its durable cursor.
func (s *Service) WaitInbox(ctx context.Context, n Network, after int64) (bool, error) {
	ready, _, err := s.waitInboxResponse(ctx, n, after, false)
	return ready, err
}

// WaitInboxPage asks for the first unread batch in the watch response.
// Older brokers return readiness alone. Both forms leave acknowledgements
// to the ordinary inbox exchange after the recipient commits its effects.
func (s *Service) WaitInboxPage(ctx context.Context, n Network, after int64) (bool, []Message, error) {
	return s.waitInboxResponse(ctx, n, after, true)
}

func (s *Service) waitInboxResponse(ctx context.Context, n Network, after int64, messages bool) (bool, []Message, error) {
	s.mu.Lock()
	current, ok := s.networkLocked()
	if !ok || current != n {
		s.mu.Unlock()
		return false, nil, ErrNetworkChanged
	}
	if b := s.broker; b != nil {
		s.mu.Unlock()
		ready, err := b.waitInbox(ctx, n.Self, after)
		var batch []Message
		if err == nil && ready && messages {
			batch, err = b.peekInbox(n.Self, after)
		}
		if current, ok := s.Network(); !ok || current != n {
			return false, nil, ErrNetworkChanged
		}
		return ready, batch, err
	}
	c := *s.member
	s.mu.Unlock()

	var out inboxNotification
	path := "/v1/inbox-watch?after=" + strconv.FormatInt(after, 10)
	if messages {
		path += "&messages=1"
	}
	code, err := call(ctx, pinnedClient(c.Fingerprint), http.MethodGet, c.Address, path, c.DeviceKey, nil, &out)
	if err != nil {
		return false, nil, err
	}
	switch {
	case code == http.StatusNotFound:
		return false, nil, ErrNoInboxWatch
	case code == http.StatusUnauthorized:
		return false, nil, ErrRevoked
	case code != http.StatusOK || out.BrokerID != n.BrokerID || out.DeviceID != n.Self:
		return false, nil, fmt.Errorf("сервер не сообщил о входящих (код %d)", code)
	}
	if current, ok := s.Network(); !ok || current != n {
		return false, nil, ErrNetworkChanged
	}
	alignInboxClock(out.Messages, out.ServerTime)
	return out.Ready, out.Messages, nil
}
