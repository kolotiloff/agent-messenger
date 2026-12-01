package supervisor

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

func TestSharedChatAcrossThreeClients(t *testing.T) {
	for _, split := range []bool{false, true} {
		name := "single"
		if split {
			name = "split"
		}
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			a, _ := netComputer(t, ctx, "origin")
			b, _ := netComputer(t, ctx, "executor")
			c, _ := netComputer(t, ctx, "reader")
			if split {
				for _, sup := range []*Supervisor{a, b, c} {
					if err := sup.store.Close(); err != nil {
						t.Fatal(err)
					}
					if err := core.ActivateProjectStorage(ctx, filepath.Join(sup.root, dbName)); err != nil {
						t.Fatal(err)
					}
					sup.store = mustStore(t, sup.root)
					t.Cleanup(func() { sup.store.Close() })
				}
			}
			host, _ := netComputer(t, ctx, "dedicated-broker")
			if err := host.server.Enable(broker.ScopeLocal, freeLocalPort(t)); err != nil {
				t.Fatal(err)
			}
			for name, sup := range map[string]*Supervisor{"Origin": a, "Executor": b, "Reader": c} {
				invite, err := host.server.Invite(host.server.Status().Host.Addresses[0])
				if err != nil {
					t.Fatal(err)
				}
				if err := sup.server.Connect(ctx, invite.Code, name); err != nil {
					t.Fatal(err)
				}
				sup.server.ReportPresence(ctx)
				sup.networkRound(ctx)
			}
			a.server.ReportPresence(ctx)
			b.server.ReportPresence(ctx)
			c.server.ReportPresence(ctx)
			a.round(t, 0)
			a.networkRound(ctx)
			executor, ok := b.server.Network()
			if !ok {
				t.Fatal("executor is not connected")
			}
			if err := b.store.SetNetAccept(true); err != nil {
				t.Fatal(err)
			}
			route := core.StartTaskRequest{Project: "Game", Provider: "codex", Computer: executor.Self, Text: "First message", OpID: "shared-task"}
			id, _, err := a.store.StartTask(route)
			if err != nil {
				t.Fatal(err)
			}
			a.networkRound(ctx)
			b.networkRound(ctx)
			a.networkRound(ctx)
			runs, err := b.store.NextTaskRunIntents(10)
			if err != nil || len(runs) != 1 {
				t.Fatalf("expected executor run, got %v: %v", runs, err)
			}
			run := runs[0]
			firstRun, _, err := b.store.BeginTaskRun(run, "fixture-reservation")
			if err != nil {
				t.Fatal(err)
			}
			if err := b.store.RecordTaskRunProcess(run, platform.Observation{PID: 7, PGID: 7, StartToken: "fixture", BootID: "fixture"}); err != nil {
				t.Fatal(err)
			}
			session, err := core.NewSessionUUID()
			if err != nil {
				t.Fatal(err)
			}
			if err := b.store.BindTaskSession(run, session); err != nil {
				t.Fatal(err)
			}
			for i := 0; i < 52; i++ {
				if err := b.store.AppendTaskRunItem(run, "text", "commentary", "Previous worker message", ""); err != nil {
					t.Fatal(err)
				}
			}
			if err := b.store.AppendTaskRunItem(run, "text_delta", "", "Latest worker response", ""); err != nil {
				t.Fatal(err)
			}
			if err := b.store.AppendTaskRunItem(run, "tool", "shell", "PRIVATE_LOG", ""); err != nil {
				t.Fatal(err)
			}
			b.networkRound(ctx)
			a.round(t, 0)
			a.networkRound(ctx)
			c.round(t, 0)
			c.networkRound(ctx)
			// Create a task after publication. Knowing its address must not
			// give a paired peer access to its text.
			route.Computer, route.OpID, route.Text = "", "unpublished", "PRIVATE_TASK"
			private, _, err := a.store.StartTask(route)
			if err != nil {
				t.Fatal(err)
			}
			origin, _ := a.server.Network()
			reader, _ := c.server.Network()
			p, err := a.store.ReadSharedChat(origin.BrokerID, reader.Self, private, "", "", "")
			if err != nil || p.State != "unavailable" || len(p.Parts) != 0 {
				t.Fatalf("unpublished task leaked to reader: %+v %v", p, err)
			}
			if state, err := c.store.SharedChatSource(origin.BrokerID, origin.Self, id); err != nil || state != "ready" {
				peers, _ := c.store.NetPeers()
				view, _ := c.store.WindowView("Game", "")
				t.Fatalf("reader route: %s %v peers=%+v shared=%+v", state, err, peers, view.Shared)
			}
			if page, err := a.store.ReadSharedChat(origin.BrokerID, reader.Self, id, "", "", ""); err != nil || page.State != "ready" {
				t.Fatalf("origin read: %s %v", page.State, err)
			}
			note := core.SharedNote{Task: private, ID: "unpublished-note", Text: "Must not appear"}
			if result, err := a.store.AcceptSharedNote(origin.BrokerID, reader.Self, note); err != nil || result.State != "refused" {
				t.Fatalf("unpublished task accepted a note: %+v %v", result, err)
			}
			var loops sync.WaitGroup
			networkCtx, stop := context.WithCancel(ctx)
			executorCtx, stopExecutor := context.WithCancel(networkCtx)
			executorDone := make(chan struct{})
			defer stopExecutor()
			for _, sup := range []*Supervisor{a, b, c} {
				loops.Add(1)
				go func(sup *Supervisor) {
					defer loops.Done()
					if sup == b {
						defer close(executorDone)
						sup.runNetwork(executorCtx, 75*time.Millisecond)
						return
					}
					sup.runNetwork(networkCtx, 75*time.Millisecond)
				}(sup)
			}
			defer func() { stop(); loops.Wait() }()
			read := func(before, known, after string) core.SharedChatPage {
				t.Helper()
				page, err := c.SharedTaskChat(ctx, origin.Self, id, before, known, after)
				if err != nil {
					t.Fatal(err)
				}
				return page
			}
			started := time.Now()
			tail := read("", "", "")
			rawTail, _ := json.Marshal(tail)
			t.Logf("first page: %d JSON bytes, %v with 75ms loopback rounds", len(rawTail), time.Since(started))
			if tail.State != "ready" || tail.Before == "" || tail.Parts[len(tail.Parts)-1].Item.Text != "Latest worker response" {
				t.Fatalf("unexpected tail: %+v", tail)
			}
			middle := read(tail.Before, "", "")
			if middle.State != "ready" || middle.Start <= 0 || middle.Before == "" || middle.Before == tail.Before {
				t.Fatalf("missing second older boundary: state=%s start=%d", middle.State, middle.Start)
			}
			early := read(middle.Before, "", "")
			if early.State != "ready" || early.Start != 0 || early.Before != "" || early.Parts[0].Item.Text != "First message" {
				t.Fatalf("unexpected start: %+v", early)
			}
			for cursor, want := range map[string]core.SharedChatPage{"": tail, tail.Before: middle, middle.Before: early} {
				cached, err := c.CachedSharedTaskChat(origin.Self, id, cursor)
				if err != nil || cached.Known != want.Known || cached.Start != want.Start ||
					cached.Before != want.Before || len(cached.Parts) != len(want.Parts) {
					t.Fatalf("cache changed a source boundary: state=%s start=%d err=%v", cached.State, cached.Start, err)
				}
			}
			if still := read("", tail.Known, tail.After); still.State != "unchanged" || len(still.Parts) != 0 {
				t.Fatalf("unchanged tail was resent: %+v", still)
			}
			waiting := make(chan core.SharedChatPage, 1)
			go func() {
				page, _ := c.WatchSharedTaskChat(ctx, origin.Self, id, tail.Known, tail.After)
				waiting <- page
			}()
			tab, closeTab := context.WithCancel(ctx)
			defer closeTab()
			closed := make(chan core.SharedChatPage, 1)
			go func() {
				page, _ := c.WatchSharedTaskChat(tab, origin.Self, id, tail.Known, tail.After)
				closed <- page
			}()
			until := time.Now().Add(3 * time.Second)
			for {
				a.sharedChat.mu.Lock()
				active := a.sharedChat.watching
				a.sharedChat.mu.Unlock()
				c.sharedChat.mu.Lock()
				joined := false
				for _, w := range c.sharedChat.open {
					joined = joined || w.users == 2
				}
				c.sharedChat.mu.Unlock()
				if active == 1 && joined {
					break
				}
				if time.Now().After(until) {
					t.Fatal("origin never registered a transcript watch")
				}
				time.Sleep(time.Millisecond)
			}
			closeTab()
			if page := <-closed; page.State != "timeout" {
				t.Fatalf("closed tab did not release its wait: %s", page.State)
			}
			if err := b.store.AppendTaskRunItem(run, "text_delta", "", " grows", ""); err != nil {
				t.Fatal(err)
			}
			b.WakeTaskQueues()
			select {
			case got := <-waiting:
				if !got.Watch || got.State != "ready" || len(got.Parts) != 1 || got.Parts[0].ID != tail.Parts[len(tail.Parts)-1].ID || !strings.HasSuffix(got.Parts[0].Item.Text, "response grows") {
					t.Fatalf("live suffix did not revise the same message: %s", got.State)
				}
			case <-time.After(3 * time.Second):
				t.Fatal("committed text waited for watch expiry")
			}

			note = core.SharedNote{Task: id, ID: "observer-note", Text: "Message from the third computer"}
			wireID, err := core.NewSessionUUID()
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := json.Marshal(sharedChatMessage{Kind: sharedNoteRequest, Task: id, ID: wireID, Note: &note})
			// No waiter is registered for the first reply. Retrying uses the
			// same durable operation, with a fresh mailbox request ID.
			if err := c.server.Send(ctx, reader, origin.Self, "chat-note-request:"+wireID, raw); err != nil {
				t.Fatal(err)
			}
			findNote := func(state string) core.SharedChatPart {
				t.Helper()
				deadline := time.Now().Add(4 * time.Second)
				for time.Now().Before(deadline) {
					page := read("", "", "")
					for _, part := range page.Parts {
						if part.Item.Kind == "note" && part.Item.Text == note.Text && part.Item.State == state {
							return part
						}
					}
				}
				t.Fatalf("note did not reach state %s", state)
				return core.SharedChatPart{}
			}
			if queued := findNote("sent"); queued.Item.SenderComputer != "Reader" {
				t.Fatalf("unexpected sender: %+v", queued)
			}
			note.Peer = origin.Self
			if result, err := c.SendSharedTaskNote(ctx, note); err != nil || result.State != "queued" {
				t.Fatalf("retry: %+v %v", result, err)
			}
			conflict := note
			conflict.Text = "Different payload"
			if result, err := c.SendSharedTaskNote(ctx, conflict); err != nil || result.State != "refused" {
				t.Fatalf("conflicting retry: %+v %v", result, err)
			}
			var remoteTask string
			deadline := time.Now().Add(4 * time.Second)
			for time.Now().Before(deadline) && remoteTask == "" {
				window, err := b.store.WindowView("Game", "")
				if err != nil {
					t.Fatal(err)
				}
				for _, task := range window.Tasks {
					feed, err := b.store.TaskFeed(task.ID)
					if err != nil {
						t.Fatal(err)
					}
					for _, item := range feed.Items {
						if item.Kind == "note" && item.Text == note.Text && item.State == "pending" {
							remoteTask = task.ID
						}
					}
				}
				time.Sleep(25 * time.Millisecond)
			}
			if remoteTask == "" {
				t.Fatal("executor did not queue the note")
			}
			openWorker := func(run string) *core.Store {
				t.Helper()
				db, err := b.store.WorkerTaskDatabase(filepath.Join(b.root, dbName), remoteTask)
				if err != nil {
					t.Fatal(err)
				}
				worker, err := core.OpenTaskRunStore(ctx, db, run)
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { worker.Close() })
				return worker
			}
			firstWorker := openWorker(run)
			if _, err := firstWorker.ReadTask(run, firstRun.Receipt, true); err != nil {
				t.Fatal(err)
			}
			if err := firstWorker.RecordDisposition(run, firstRun.Receipt, core.DispositionReport, "First turn completed"); err != nil {
				t.Fatal(err)
			}
			if _, err := b.store.FinishTaskRun(run, core.RunEvidence{ExitObserved: true, GroupEmpty: true, ProviderOK: true}); err != nil {
				t.Fatal(err)
			}
			next, err := b.store.NextTaskRunIntents(10)
			if err != nil || len(next) != 1 {
				t.Fatalf("next run: %v %v", next, err)
			}
			followup, _, err := b.store.BeginTaskRun(next[0], "next-reservation")
			if err != nil {
				t.Fatal(err)
			}
			if err := b.store.RecordTaskRunProcess(followup.ID, platform.Observation{PID: 8, PGID: 8, StartToken: "next", BootID: "fixture"}); err != nil {
				t.Fatal(err)
			}
			if err := b.store.BindTaskSession(followup.ID, session); err != nil {
				t.Fatal(err)
			}
			findNote("sent")
			brief, err := openWorker(followup.ID).ReadTask(followup.ID, followup.Receipt, false)
			if err != nil || brief.OwnerNotes != "From computer Reader: "+note.Text {
				t.Fatalf("worker brief (expected one note): %+v %v", brief, err)
			}
			findNote("delivered")
			feed, err := a.store.TaskFeed(id)
			if err != nil {
				t.Fatal(err)
			}
			var count int
			for _, item := range feed.Items {
				if item.Kind == "note" {
					count++
				}
			}
			if count != 1 {
				t.Fatalf("origin recorded %d notes", count)
			}
			stopExecutor()
			<-executorDone
			if page := read("", "", ""); page.State != "ready" || len(page.Parts) == 0 {
				t.Fatal("PC3 could not read the saved mirror after PC1 stopped")
			}

			if err := host.server.Revoke(reader.Self); err != nil {
				t.Fatal(err)
			}
			deadline = time.Now().Add(4 * time.Second)
			for {
				cached, err := c.CachedSharedTaskChat(origin.Self, id, "")
				if err != nil {
					t.Fatal(err)
				}
				if cached.State == "missing" {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("revoked reader still has a cached transcript")
				}
				time.Sleep(10 * time.Millisecond)
			}

		})
	}
}

func TestSharedChatReplyFromSlowBrokerConnection(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	reader, _ := netComputer(t, ctx, "reader")
	origin, _ := netComputer(t, ctx, "origin")
	if err := reader.server.Enable(broker.ScopeLocal, freeLocalPort(t)); err != nil {
		t.Fatal(err)
	}
	address := reader.server.Status().Host.Addresses[0]
	code, err := reader.server.Invite(address)
	if err != nil {
		t.Fatal(err)
	}
	invite, err := broker.ParseInvitation(code.Code)
	if err != nil {
		t.Fatal(err)
	}
	var slow atomic.Bool
	invite.Address = proxyBrokerConnections(t, address, func() {
		if slow.Load() {
			time.Sleep(1250 * time.Millisecond)
		}
	})
	if err := origin.server.Connect(ctx, invite.String(), "Origin"); err != nil {
		t.Fatal(err)
	}
	reader.server.ReportPresence(ctx)
	origin.server.ReportPresence(ctx)
	reader.server.ReportPresence(ctx)
	task, _, err := origin.store.StartTask(core.StartTaskRequest{
		Project: "Game", Provider: "codex", Text: "Shared transcript", OpID: "slow-transcript",
	})
	if err != nil {
		t.Fatal(err)
	}
	origin.round(t, 0)
	origin.networkRound(ctx)
	reader.round(t, 0)
	reader.networkRound(ctx)
	from, _ := origin.server.Network()
	to, _ := reader.server.Network()
	if state, err := reader.store.SharedChatSource(from.BrokerID, from.Self, task); err != nil || state != "ready" {
		t.Fatalf("reader route: %s %v", state, err)
	}
	if page, err := origin.store.ReadSharedChat(from.BrokerID, to.Self, task, "", "", ""); err != nil || page.State != "ready" {
		t.Fatalf("origin read: %s %v", page.State, err)
	}
	slow.Store(true)
	result := make(chan core.SharedChatPage, 1)
	go func() {
		page, _ := reader.SharedTaskChat(ctx, from.Self, task, "", "", "")
		result <- page
	}()
	receive := func(s *Supervisor, n broker.Network) {
		t.Helper()
		cursor, err := s.store.NetCursor(n.BrokerID)
		if err != nil {
			t.Fatal(err)
		}
		wait, stop := context.WithTimeout(ctx, 6*time.Second)
		defer stop()
		if ready, err := s.server.WaitInbox(wait, n, cursor); err != nil || !ready {
			t.Fatalf("inbox did not receive a message: %v", err)
		}
		if problem := s.readInbox(wait, n); problem != "" {
			t.Fatal(problem)
		}
	}
	receive(origin, from)
	receive(reader, to)
	page := <-result
	if page.State != "ready" || len(page.Parts) != 1 || page.Parts[0].Item.Text != "Shared transcript" {
		t.Fatalf("unexpected transcript: %+v", page)
	}
}

// Delay new TLS connections without changing the broker certificate or protocol.
func proxyBrokerConnections(t *testing.T, address string, before func()) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			client, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer client.Close()
				before()
				server, err := net.DialTimeout("tcp", address, time.Second)
				if err != nil {
					return
				}
				defer server.Close()
				go func() {
					defer server.Close()
					_, _ = io.Copy(server, client)
				}()
				_, _ = io.Copy(client, server)
			}()
		}
	}()
	return listener.Addr().String()
}

func TestSaturatedArchiveReadDoesNotBlockIncomingCursor(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	host, _ := netComputer(t, ctx, "host")
	source, _ := netComputer(t, ctx, "source")
	if err := host.server.Enable(broker.ScopeLocal, freeLocalPort(t)); err != nil {
		t.Fatal(err)
	}
	address := host.server.Status().Host.Addresses[0]
	code, err := host.server.Invite(address)
	if err != nil {
		t.Fatal(err)
	}
	inv, err := broker.ParseInvitation(code.Code)
	if err != nil {
		t.Fatal(err)
	}
	var hold atomic.Bool
	dialing := make(chan struct{}, 2)
	release := make(chan struct{})
	defer close(release)
	inv.Address = proxyBrokerConnections(t, address, func() {
		if hold.Load() {
			select {
			case dialing <- struct{}{}:
			default:
			}
			<-release
		}
	})
	if err := source.server.Connect(ctx, inv.String(), "Source"); err != nil {
		t.Fatal(err)
	}
	n, _ := source.server.Network()
	if err := source.store.SetNetwork(n.BrokerID, n.Self, nil); err != nil {
		t.Fatal(err)
	}
	source.sharedChat.watches = map[string]int{broker.HostPeer: 2}
	hold.Store(true)
	result := make(chan error, 1)
	go func() {
		for i := int64(1); i <= 25; i++ {
			id, err := core.NewSessionUUID()
			if err != nil {
				result <- err
				return
			}
			raw, _ := json.Marshal(sharedChatMessage{Kind: sharedChatRequest, ID: id, Task: "task"})
			_, err = source.handleSharedChat(ctx, n, broker.Message{Seq: i, From: broker.HostPeer, OpID: "chat-request:" + id, At: time.Now().UTC().Format(time.RFC3339Nano), Body: raw})
			if err != nil {
				result <- err
				return
			}
		}
		result <- nil
	}()
	select {
	case <-dialing:
	case <-time.After(3 * time.Second):
		t.Fatal("no overload reply")
	}
	select {
	case err := <-result:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("slow overload reply held the consumer")
	}
	if got, err := source.store.NetCursor(n.BrokerID); err != nil || got != 25 {
		t.Fatalf("cursor %d, %v", got, err)
	}
	select {
	case <-dialing:
		t.Fatal("started another concurrent rejection")
	default:
	}
}
