package supervisor

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"sync"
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
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			a, _ := netComputer(t, ctx, "origin")
			b, _ := netComputer(t, ctx, "executor")
			c, _ := netComputer(t, ctx, "reader")
			if split {
				if err := a.store.Close(); err != nil {
					t.Fatal(err)
				}
				if err := core.ActivateProjectStorage(ctx, filepath.Join(a.root, dbName)); err != nil {
					t.Fatal(err)
				}
				a.store = mustStore(t, a.root)
				t.Cleanup(func() { a.store.Close() })
			}
			if err := a.server.Enable(broker.ScopeLocal, freeLocalPort(t)); err != nil {
				t.Fatal(err)
			}
			for name, sup := range map[string]*Supervisor{"Executor": b, "Reader": c} {
				invite, err := a.server.Invite(a.server.Status().Host.Addresses[0])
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
			if _, _, err := b.store.BeginTaskRun(run, "fixture-reservation"); err != nil {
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
			for i := 0; i < 28; i++ {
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
			var loops sync.WaitGroup
			networkCtx, stop := context.WithCancel(ctx)
			for _, sup := range []*Supervisor{a, b, c} {
				loops.Add(1)
				go func(sup *Supervisor) {
					defer loops.Done()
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
			early := read(tail.Before, "", "")
			if early.State != "ready" || early.Start != 0 || early.Parts[0].Item.Text != "First message" {
				t.Fatalf("unexpected older page: %+v", early)
			}
			if still := read("", tail.Known, tail.After); still.State != "unchanged" || len(still.Parts) != 0 {
				t.Fatalf("unchanged tail was resent: %+v", still)
			}
			if err := b.store.AppendTaskRunItem(run, "text_delta", "", " grows", ""); err != nil {
				t.Fatal(err)
			}
			for {
				got := read("", tail.Known, tail.After)
				if got.State == "unchanged" && ctx.Err() == nil {
					continue
				}
				if got.State != "ready" || len(got.Parts) != 1 || !strings.HasSuffix(got.Parts[0].Item.Text, "response grows") {
					t.Fatalf("live suffix: %+v", got)
				}
				break
			}
		})
	}
}
