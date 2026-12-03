package supervisor

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/journal"
)

// networkInterval is how often the client sends its task messages and reads
// the messages of other computers (T-037).
const networkInterval = 3 * time.Second

const networkStreamInterval = 350 * time.Millisecond

// peersEvery is how many rounds pass between updates of the list of the
// network's computers that the coordinator reads.
const peersEvery = 5

type netState struct {
	mu      sync.Mutex
	problem string
	broker  string
	round   int
	// fullNoted are mailboxes already reported as full, so the journal does
	// not repeat the same line every round (T-174).
	fullNoted map[string]bool
}

func firstProblem(parts ...string) string {
	for _, p := range parts {
		if p != "" {
			return p
		}
	}
	return ""
}

func (s *Supervisor) networkProblem() string {
	s.net.mu.Lock()
	defer s.net.mu.Unlock()
	return s.net.problem
}

func (s *Supervisor) setNetworkProblem(p string) {
	s.net.mu.Lock()
	old := s.net.problem
	s.net.problem = p
	s.net.mu.Unlock()
	if p != old {
		if p == "" {
			journal.Printf("network: problem cleared (was: %s)", old)
		} else {
			journal.Printf("network: problem: %s", p)
		}
	}
}

// peerName is the name of another computer of the network for the
// journal, or a short form of its id.
func (s *Supervisor) peerName(id string) string {
	if s.server != nil {
		for _, p := range s.server.Status().Peers {
			if p.ID == id {
				return "«" + p.Name + "»"
			}
		}
	}
	if len(id) > 8 {
		id = id[:8]
	}
	return "computer " + id
}

// runNetwork exchanges task messages with the network until ctx ends.
func (s *Supervisor) runNetwork(ctx context.Context, interval time.Duration) {
	regular := time.NewTicker(interval)
	defer regular.Stop()
	stream := time.NewTicker(networkStreamInterval)
	defer stream.Stop()

	fullRound := func() bool {
		s.networkRound(ctx)
		// Operations that track contact and acceptance keep their normal cadence.
		_, _ = s.store.NoteUnaccepted(time.Now())
		if kind, err := s.store.NoteNetworkContact(time.Now()); err == nil && kind != "" {
			journal.Printf("network: %s", kind)
		}
		if s.server == nil || s.networkProblem() != "" {
			return false
		}
		if _, ok := s.server.Network(); !ok {
			return false
		}
		return s.store.HasRunningNetworkTasks(ctx)
	}
	// The watch can carry unread messages. This loop stays the sole consumer
	// of the durable inbox cursor and can send while an inbox request waits.
	var watched broker.Network
	type watchResult struct {
		messages []broker.Message
		err      error
	}
	var inboxReady <-chan watchResult
	var stopWatch context.CancelFunc
	var watchDone sync.WaitGroup
	var retryWatchAt time.Time
	refreshWatch := func(acknowledge broker.Network) {
		if s.server == nil {
			return
		}
		n, _ := s.server.Network()
		if n != watched {
			if stopWatch != nil {
				stopWatch()
			}
			watched, inboxReady, retryWatchAt = n, nil, time.Time{}
		}
		if n == (broker.Network{}) || inboxReady != nil || time.Now().Before(retryWatchAt) {
			return
		}
		watchCtx, cancel := context.WithCancel(ctx)
		stopWatch = cancel
		result := make(chan watchResult, 1)
		inboxReady = result
		watchDone.Add(1)
		go func() {
			defer watchDone.Done()
			defer cancel()
			cursor, err := s.store.NetCursor(n.BrokerID)
			var batch []broker.Message
			if err == nil && n == acknowledge {
				// Acknowledge only committed work. The main loop can flush worker
				// output while this request fetches any intervening messages.
				batch, err = s.server.Inbox(watchCtx, n, cursor)
			}
			for err == nil && len(batch) == 0 {
				ready, messages, waitErr := s.server.WaitInboxPage(watchCtx, n, cursor)
				batch = messages
				err = waitErr
				if ready {
					break
				}
			}
			result <- watchResult{batch, err}
		}()
	}
	defer func() {
		if stopWatch != nil {
			stopWatch()
		}
		watchDone.Wait()
	}()

	streaming := fullRound()
	refreshWatch(broker.Network{})
	for {
		select {
		case <-ctx.Done():
			return
		case <-regular.C:
			streaming = fullRound()
			refreshWatch(broker.Network{})
		case <-s.networkWake:
			streaming = fullRound()
			refreshWatch(broker.Network{})
		case <-s.outboxWake:
			if s.server != nil {
				if n, ok := s.server.Network(); ok {
					s.setNetworkProblem(s.sendOutbox(ctx, n))
					if inboxReady == nil {
						streaming = s.networkProblem() == "" && s.store.HasRunningNetworkTasks(ctx)
					}
				}
			}
		case result := <-inboxReady:
			err := result.err
			inboxReady = nil
			if errors.Is(err, broker.ErrNoInboxWatch) {
				// A broker can be upgraded without changing this network.
				retryWatchAt = time.Now().Add(time.Minute)
			}
			if err != nil {
				// Ordinary polling continues after a watch error. Transient
				// failures retry the watch on the next regular round.
				continue
			}
			var acknowledge broker.Network
			if current, ok := s.server.Network(); ok && current == watched {
				var problem string
				if len(result.messages) == 0 {
					problem = s.exchangeNetworkMessages(ctx, current)
				} else {
					problem = s.applyInbox(ctx, current, result.messages)
					if problem == "" {
						acknowledge = current
						problem = s.sendNetworkReplies(ctx, current, "")
					}
				}
				s.setNetworkProblem(problem)
			}
			// A failing apply must not spin on the same durable message.
			if s.networkProblem() == "" {
				refreshWatch(acknowledge)
			}
		case <-stream.C:
			if !streaming {
				continue
			}
			n, ok := s.server.Network()
			s.net.mu.Lock()
			currentBroker := s.net.broker
			s.net.mu.Unlock()
			if !ok || n.BrokerID != currentBroker {
				streaming = false
				continue
			}
			var problem string
			if inboxReady == nil {
				problem = s.exchangeNetworkMessages(ctx, n)
			} else {
				// Older local writers may commit without waking the queue.
				problem = s.sendOutbox(ctx, n)
			}
			s.setNetworkProblem(problem)
			streaming = problem == ""
		}
	}
}

// networkRound makes one exchange: it records the network's computers for
// the coordinator, sends the outbox in order and applies new messages. A
// message that could not be sent stays and goes first next round; that is
// a delivery retry the broker and the receiver deduplicate, never a second
// start, answer or cancel.
func (s *Supervisor) networkRound(ctx context.Context) {
	if s.server == nil {
		s.setNetworkProblem(s.answerUpdateRequests(""))
		return
	}
	n, ok := s.server.Network()
	s.net.mu.Lock()
	changed := n.BrokerID != s.net.broker
	refresh := changed || s.net.round%peersEvery == 0
	s.net.broker = n.BrokerID
	s.net.round++
	s.net.mu.Unlock()
	if changed {
		if ok {
			journal.Printf("network: connected to a server")
		} else {
			journal.Printf("network: not connected to a server")
		}
	}
	if !ok {
		if changed {
			_ = s.store.SetNetwork("", "", nil)
		}
		s.setNetworkProblem(s.answerUpdateRequests(""))
		return
	}
	if refresh {
		var peers []core.NetPeer
		for _, p := range s.server.Status().Peers {
			np := core.NetPeer{ID: p.ID, Name: p.Name, Host: p.Host, Age: p.Age, ContactAge: p.ContactAge, Version: p.Version, Computer: p.Computer, UpdatePending: p.UpdatePending, UpdateRequestID: p.UpdateRequestID}
			if r := p.Ready; r != nil {
				np.Ready = &core.NetReady{Accept: r.Accept, Projects: r.Projects}
			}
			if o := p.Outbox; o != nil {
				np.Outbox = &core.NetOutbox{Waiting: o.Waiting, OldestAge: o.OldestAge}
			}
			if w := p.Workers; w != nil {
				np.Workers = &core.NetWorkers{Runs: make([]core.NetWorkerRun, 0, len(w.Runs))}
				for _, r := range w.Runs {
					np.Workers.Runs = append(np.Workers.Runs, core.NetWorkerRun(r))
				}
			}
			if u := p.Usage; u != nil {
				np.Usage = make([]core.UsageDayAgent, 0, len(u.Days))
				for _, d := range u.Days {
					np.Usage = append(np.Usage, core.UsageDayAgent(d))
				}
			}
			for _, a := range p.Agents {
				na := core.NetAgent{Agent: a.Agent, Running: a.Running, Waiting: a.Waiting, Models: a.Models, Authenticated: a.Authenticated}
				if l := a.Limit; l != nil {
					na.Limit = &core.AgentLimit{State: l.State, UsedPercent: l.UsedPercent, Window: l.Window, ResetsAt: l.ResetsAt, ObservedAt: l.ObservedAt, Source: l.Source}
					for _, w := range l.Windows {
						na.Limit.Windows = append(na.Limit.Windows, core.LimitWindow{Window: w.Window, UsedPercent: w.UsedPercent, ResetsAt: w.ResetsAt})
					}
				}
				np.Agents = append(np.Agents, na)
			}
			peers = append(peers, np)
		}
		if err := s.store.SetNetwork(n.BrokerID, n.Self, peers); err != nil {
			s.setNetworkProblem("список компьютеров сети не записан: " + err.Error())
			return
		}
	}
	problem := s.exchangeNetworkMessages(ctx, n)
	if refresh {
		if p := s.shareTasks(ctx, n); problem == "" {
			problem = p
		}
	}
	s.setNetworkProblem(problem)
}

func (s *Supervisor) exchangeNetworkMessages(ctx context.Context, n broker.Network) string {
	// Send, read, then send any replies produced by the incoming messages.
	problem := s.sendOutbox(ctx, n)
	if p := s.readInbox(ctx, n); problem == "" {
		problem = p
	}
	return s.sendNetworkReplies(ctx, n, problem)
}

func (s *Supervisor) sendNetworkReplies(ctx context.Context, n broker.Network, problem string) string {
	if p := s.answerLogRequests(n.BrokerID); problem == "" {
		problem = p
	}
	if p := s.answerUpdateRequests(n.BrokerID); problem == "" {
		problem = p
	}
	if problem == "" {
		problem = s.sendOutbox(ctx, n)
	}
	return problem
}

// sharedDays is how far back a computer shares the tasks it started.
const sharedDays = 7

// shareTasks sends the tasks this computer started and keeps the lists of
// the other computers (T-047). A broker older than shared lists is not a
// problem: the window then shows no lists.
func (s *Supervisor) shareTasks(ctx context.Context, n broker.Network) string {
	mine, err := s.store.SharedTasks(time.Now().AddDate(0, 0, -sharedDays))
	if err != nil {
		return "список задач не читается: " + err.Error()
	}
	list := make([]broker.SharedTask, 0, len(mine))
	for _, t := range mine {
		list = append(list, broker.SharedTask(t))
	}
	peers, err := s.server.ShareTasks(ctx, n, list)
	switch {
	case errors.Is(err, broker.ErrNoSharedTasks), errors.Is(err, broker.ErrNetworkChanged):
		return ""
	case err != nil:
		return "общий список задач не получен: " + err.Error()
	}
	if err := s.store.RecordSharedTaskEdits(n.BrokerID, mine); err != nil {
		return "права на изменение общих задач не записаны: " + err.Error()
	}
	out := make([]core.NetPeerTasks, 0, len(peers))
	for _, p := range peers {
		pt := core.NetPeerTasks{Peer: p.Peer, Name: p.Name, Age: p.Age, Tasks: make([]core.NetTask, 0, len(p.Tasks))}
		for _, t := range p.Tasks {
			pt.Tasks = append(pt.Tasks, core.NetTask(t))
		}
		out = append(out, pt)
	}
	if err := s.store.SetNetTasks(out); err != nil {
		return "общий список задач не записан: " + err.Error()
	}
	s.verifyRetainedChats(ctx, n)
	s.preparePublishedTranscripts(ctx, mine)
	return ""
}

// Prepare at most one uncached finished conversation per publication round.
func (s *Supervisor) preparePublishedTranscripts(ctx context.Context, tasks []core.NetTask) {
	if len(tasks) == 0 || !s.preparingTranscripts.CompareAndSwap(false, true) {
		return
	}
	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		defer s.preparingTranscripts.Store(false)
		if s.store.HasRunningNetworkTasks(ctx) || len(s.tasks.workers()) != 0 {
			return
		}
		for _, t := range tasks {
			if ctx.Err() != nil {
				return
			}
			if !t.Chat || (t.State != "done" && t.State != "failed" && t.State != "cancelled") {
				continue
			}
			prepared, err := s.store.PreparePublishedTranscript(ctx, t.ID)
			if err != nil {
				if ctx.Err() == nil {
					journal.Printf("archive: could not prepare a published transcript")
				}
				return
			}
			if prepared {
				return
			}
		}
	}()
}

func (s *Supervisor) sendOutbox(ctx context.Context, n broker.Network) string {
	// A mailbox aimed at a computer that has left is not kept forever, and
	// it does not stop this computer from reporting its agents (T-173, T-174).
	if retired, recipients, err := s.store.ReleaseAbsentOutbox(time.Now()); err != nil {
		return "очередь к отсутствующему компьютеру не снята: " + err.Error()
	} else if retired > 0 {
		journal.Printf("network: %d messages to %s are no longer sent: that computer is not in the network", retired, strings.Join(recipients, ", "))
	}
	// A computer whose mailbox is full waits; messages to the others still
	// go, each recipient's in order (audit 2026-11-09). Its messages are
	// left out of the next batch, so however many wait for it, they never
	// hold back the others (T-137).
	var full []string
	problem := ""
	for round := 0; round < 50; round++ {
		const batchSize = broker.SendBatchLimit
		pending, err := s.store.NetPendingExcept(n.BrokerID, batchSize, full)
		if err != nil {
			return "очередь сообщений не читается: " + err.Error()
		}
		if len(pending) == 0 {
			return problem
		}
		fullNow := false
		for index := 0; index < len(pending); {
			m := pending[index]
			if slices.Contains(full, m.To) {
				index++
				continue
			}
			messages := queuedForRecipient(pending[index:])
			confirmed, err := s.server.SendQueued(ctx, n, m.To, messages)
			for _, sent := range pending[index : index+confirmed] {
				if desc, progress := core.NetDescribe(sent.Body); !progress {
					journal.Printf("sent to %s: %s", s.peerName(sent.To), desc)
				}
				if saveErr := s.store.NetDeliverySent(sent); saveErr != nil {
					return "очередь сообщений не обновлена: " + saveErr.Error()
				}
			}
			if confirmed > 0 {
				s.net.mu.Lock()
				delete(s.net.fullNoted, m.To)
				s.net.mu.Unlock()
				index += confirmed
			}
			if err == nil {
				continue
			}
			m = pending[index]
			index++
			desc, _ := core.NetDescribe(m.Body)
			switch {
			case errors.Is(err, broker.ErrRecipient), errors.Is(err, broker.ErrBadMessage):
				// Sending it again now cannot help: a reply about another
				// computer's task waits for that computer (T-146); anything
				// else is dropped, never retried.
				journal.Printf("not delivered (a task reply waits for that computer, anything else is dropped): to %s: %s: %v", s.peerName(m.To), desc, err)
				err = s.store.NetDeliveryRefused(m)
			case errors.Is(err, broker.ErrNetworkChanged):
				return ""
			case errors.Is(err, broker.ErrMailboxFull):
				s.net.mu.Lock()
				if s.net.fullNoted == nil {
					s.net.fullNoted = map[string]bool{}
				}
				first := !s.net.fullNoted[m.To]
				s.net.fullNoted[m.To] = true
				s.net.mu.Unlock()
				if first {
					journal.Printf("mailbox of %s is full; its messages wait, first: %s", s.peerName(m.To), desc)
				}
				full = append(full, m.To)
				fullNow = true
				problem = "задачи не отправлены: " + err.Error()
				continue
			default:
				journal.Printf("send failed, kept for the next round: to %s: %s: %v", s.peerName(m.To), desc, err)
				return "задачи не отправлены: " + err.Error()
			}
			if err != nil {
				return "очередь сообщений не обновлена: " + err.Error()
			}
		}
		if !fullNow && len(pending) < batchSize {
			return problem
		}
		// The same network loop owns both cursors. Service the inbox
		// between outbound batches even when progress keeps arriving.
		if incoming := s.readInbox(ctx, n); incoming != "" {
			return incoming
		}
	}
	return problem
}

// Group only consecutive operations already waiting for one recipient. A
// single new fragment is sent immediately. Conservatively bound the JSON
// wire size (including escaping) so large messages use the single endpoint.
func queuedForRecipient(pending []core.NetOutgoing) []broker.OutgoingMessage {
	var batch []broker.OutgoingMessage
	bytes := 0
	for _, m := range pending {
		if m.To != pending[0].To || len(batch) == broker.SendBatchLimit {
			break
		}
		bytes += len(m.OpID) + len(m.Body) + 64
		if len(batch) > 0 && bytes > broker.MaxMessageBody/6 {
			break
		}
		batch = append(batch, broker.OutgoingMessage{OpID: m.OpID, Body: m.Body})
	}
	return batch
}

func (s *Supervisor) readInbox(ctx context.Context, n broker.Network) string {
	for batch := 0; batch < 8; batch++ {
		cursor, err := s.store.NetCursor(n.BrokerID)
		if err != nil {
			return "сообщения сети не читаются: " + err.Error()
		}
		messages, err := s.server.Inbox(ctx, n, cursor)
		if errors.Is(err, broker.ErrRevoked) {
			if clearErr := s.store.DropSharedChatAccess(n.BrokerID, n.Self, ""); clearErr != nil {
				return clearErr.Error()
			}
			s.notifyWindowChanges()
		}
		if errors.Is(err, broker.ErrNetworkChanged) {
			return ""
		}
		if err != nil {
			return "сообщения сети не получены: " + err.Error()
		}
		if problem := s.applyInbox(ctx, n, messages); problem != "" {
			return problem
		}
		if len(messages) < broker.InboxBatch {
			return ""
		}
	}
	return ""
}

// applyInbox is called only by the network loop. A periodic read may
// already have committed part of a watch response while it was in flight.
func (s *Supervisor) applyInbox(ctx context.Context, n broker.Network, messages []broker.Message) string {
	if len(messages) == 0 {
		return ""
	}
	cursor, err := s.store.NetCursor(n.BrokerID)
	if err != nil {
		return "сообщения сети не читаются: " + err.Error()
	}
	for _, m := range messages {
		if m.Seq <= cursor {
			continue
		}
		handled, err := s.handleSharedChat(ctx, n, m)
		if err != nil {
			return "сообщение сети не применено: " + err.Error()
		}
		if handled {
			continue
		}
		if desc, progress := core.NetDescribe(m.Body); !progress {
			journal.Printf("received from %s: %s", s.peerName(m.From), desc)
		}
		if err := s.store.ApplyNet(n.BrokerID, core.NetIncoming{Seq: m.Seq, From: m.From, OpID: m.OpID, Body: m.Body}); err != nil {
			return "сообщение сети не применено: " + err.Error()
		}
		if core.IsNetSteerRequest(m.Body) {
			s.tasks.wakeSteer("")
		}
	}
	if messages[len(messages)-1].Seq > cursor {
		s.wakeTaskDispatch()
		s.notifyWindowChanges()
	}
	return ""
}
