package supervisor

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

// Run with KOTEL_REMOTE_TIMING=1. Both clients are ordinary TLS members.
// Only the worker executable and the imposed network delay are synthetic.
func TestRemoteWorkerTiming(t *testing.T) {
	if os.Getenv("KOTEL_REMOTE_TIMING") != "1" {
		t.Skip("opt-in remote CLI transport timing")
	}
	scenario := os.Getenv("KOTEL_REMOTE_SCENARIO")
	workerMode, target := "remote-burst", "done"
	switch scenario {
	case "failed", "cancelled":
		workerMode += "-" + scenario
		target = scenario
	case "", "legacy", "asymmetric":
	default:
		t.Fatalf("unknown remote fixture scenario %q", scenario)
	}
	for _, agent := range []string{"codex", "cursor", "claude"} {
		t.Run(agent, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			defer cancel()
			origin, _ := netComputer(t, ctx, "origin")
			server, err := broker.Open(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer server.Close()
			var delayed atomic.Bool
			var sends atomic.Int32
			handler := server.Handler()
			endpoint := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if scenario == "legacy" && (r.URL.Path == "/v1/send-batch" || r.URL.Path == "/v1/inbox-watch") {
					http.NotFound(w, r)
					return
				}
				if delayed.Load() {
					if strings.HasPrefix(r.URL.Path, "/v1/send") {
						sends.Add(1)
					}
					delay := 80 * time.Millisecond
					if scenario == "asymmetric" && strings.HasPrefix(r.URL.Path, "/v1/inbox") {
						delay = 300 * time.Millisecond
					}
					time.Sleep(delay)
				}
				handler.ServeHTTP(w, r)
			}))
			defer endpoint.Close()
			address := strings.TrimPrefix(endpoint.URL, "https://")
			invite := func() string {
				t.Helper()
				code, err := server.Invite(address)
				if err != nil {
					t.Fatal(err)
				}
				inv, err := broker.ParseInvitation(code.Code)
				if err != nil {
					t.Fatal(err)
				}
				pin := sha256.Sum256(endpoint.Certificate().Raw)
				inv.Fingerprint = hex.EncodeToString(pin[:])
				return inv.String()
			}
			worker := newTaskHarness(t, workerMode, AdapterLauncher{AllowTasks: true})
			defer worker.stop()
			exe, err := os.Executable()
			if err != nil {
				t.Fatal(err)
			}
			if err := worker.st.SetComputerAgent(agent, exe, "", "worker"); err != nil {
				t.Fatal(err)
			}
			action := func(name string, in any) {
				t.Helper()
				raw, err := json.Marshal(in)
				if err != nil {
					t.Fatal(err)
				}
				out, err := control.CallContext(ctx, worker.root, control.Request{Cmd: "server", Action: name, Text: string(raw)})
				if err != nil || !out.OK {
					t.Fatalf("%s: %v %s", name, err, out.Error)
				}
			}
			action("connect", map[string]string{"code": invite(), "name": "Executor"})
			action("accept", map[string]bool{"on": true})
			if err := origin.server.Connect(ctx, invite(), "Origin"); err != nil {
				t.Fatal(err)
			}
			peer := ""
			for until := time.Now().Add(20 * time.Second); peer == ""; {
				origin.server.ReportPresence(ctx)
				origin.networkRound(ctx)
				peers, err := origin.store.NetPeers()
				if err != nil {
					t.Fatal(err)
				}
				for _, p := range peers {
					if p.Name == "Executor" && p.Ready != nil && p.Ready.Accept {
						peer = p.ID
					}
				}
				if time.Now().After(until) {
					t.Fatal("executor did not publish readiness")
				}
				if peer == "" {
					time.Sleep(50 * time.Millisecond)
				}
			}
			done := make(chan struct{})
			go func() { defer close(done); origin.runNetwork(ctx, 3*time.Second) }()
			defer func() { cancel(); <-done }()
			delayed.Store(true)
			start := time.Now()
			id, _, err := origin.store.StartTask(core.StartTaskRequest{Project: "Game", Computer: peer, Provider: agent, Text: "Remote probe", OpID: "remote-burst"})
			if err != nil {
				t.Fatal(err)
			}
			origin.WakeTaskQueues()
			var first, launched time.Duration
			stopped := false
			for {
				if launched == 0 && len(worker.runs()) > 0 {
					launched = time.Since(start)
				}
				feed, err := origin.store.TaskFeed(id)
				if err != nil {
					t.Fatal(err)
				}
				count := 0
				verified := false
				for _, it := range feed.Items {
					if it.Kind == "report" && it.Verified && it.Text == "remote probe complete" {
						verified = true
					}
					if strings.HasPrefix(it.Text, "fixture-line-") {
						if it.Text != "fixture-line-"+strconv.Itoa(count) {
							t.Fatalf("fragment %d out of order: %s", count, it.Text)
						}
						count++
					}
				}
				if first == 0 && count > 0 {
					first = time.Since(start)
				}
				if scenario == "cancelled" && !stopped && count == 16 {
					if _, err := origin.store.CancelTask(id); err != nil {
						t.Fatal(err)
					}
					origin.WakeTaskQueues()
					stopped = true
				}
				if feed.Task.State == target {
					if target == "done" && !verified {
						t.Fatal("verified worker report missing at origin")
					}
					if count != 16 || launched == 0 {
						t.Fatalf("incomplete visible reply: %d lines, launch %v", count, launched)
					}
					t.Logf("submit to worker entry %s, first text on origin %s, %s on origin %s, send requests %d", launched.Round(time.Millisecond), first.Round(time.Millisecond), target, time.Since(start).Round(time.Millisecond), sends.Load())
					break
				}
				if time.Since(start) > 30*time.Second || feed.Task.State == "failed" || feed.Task.State == "blocked" {
					t.Fatalf("remote task state %s, %d visible lines", feed.Task.State, count)
				}
				time.Sleep(10 * time.Millisecond)
			}
			waitNoTaskReservations(t)
		})
	}
}
