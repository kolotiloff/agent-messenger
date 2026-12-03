package broker

import (
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRosterSeparatesContactFromAgentReports(t *testing.T) {
	r := serve(t, t.TempDir())
	code, err := r.b.Invite(r.addr)
	if err != nil {
		t.Fatal(err)
	}
	invite, err := ParseInvitation(code.Code)
	if err != nil {
		t.Fatal(err)
	}
	member, err := Register(ctx(t), invite, "Runner")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.b.Report(member.DeviceID, Presence{}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.b.db.Exec(`UPDATE presence SET reported_at=? WHERE peer=?`, time.Now().UTC().Add(-time.Minute).Format(time.RFC3339), member.DeviceID); err != nil {
		t.Fatal(err)
	}
	if _, err := r.b.device(member.DeviceKey); err != nil {
		t.Fatal(err)
	}
	peers, err := r.b.Roster(nil)
	if err != nil || len(peers) != 1 || peers[0].Age < 60 || peers[0].ContactAge == nil || *peers[0].ContactAge >= 5 {
		t.Fatalf("recent contact with old report: %+v %v", peers, err)
	}
}

func TestPresenceRoster(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	host.SetPresence(func() (Presence, error) {
		return Presence{Name: "Mac Studio", Agents: []PresenceAgent{{Agent: "claude", Running: 1}, {Agent: "codex"}}, Coordinator: "claude-code"}, nil
	})
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex", Waiting: 2, Models: []string{"gpt-6-astra[effort=medium]", "gpt-6-astra[effort=high]"}}}}, nil
	})
	host.ReportPresence(ctx(t))
	member.ReportPresence(ctx(t))

	peers := member.Status().Peers
	if len(peers) != 1 || !peers[0].Host || peers[0].Name != "Mac Studio" || peers[0].Coordinator != "claude-code" || peers[0].Age < 0 || peers[0].Age > 5 {
		t.Fatalf("member sees %+v", peers)
	}
	if len(peers[0].Agents) != 2 || !reflect.DeepEqual(peers[0].Agents[0], PresenceAgent{Agent: "claude", Running: 1}) {
		t.Fatalf("host agents %+v", peers[0].Agents)
	}
	if ms := member.Status().Member; !ms.Reachable || ms.CheckedAt == "" {
		t.Fatalf("a report is a successful check: %+v", ms)
	}
	peers = host.Status().Peers
	if len(peers) != 1 || peers[0].Host || peers[0].Name != "Ноутбук" || len(peers[0].Agents) != 1 || peers[0].Agents[0].Waiting != 2 || !reflect.DeepEqual(peers[0].Agents[0].Models, []string{"gpt-6-astra[effort=medium]", "gpt-6-astra[effort=high]"}) {
		t.Fatalf("host sees %+v", peers)
	}

	// A device renames itself through its report, and every computer sees
	// the new name (D-061).
	member.SetPresence(func() (Presence, error) {
		return Presence{Name: "Ноут-Linux", Agents: []PresenceAgent{{Agent: "codex", Waiting: 2}}}, nil
	})
	member.ReportPresence(ctx(t))
	if peers = host.Status().Peers; len(peers) != 1 || peers[0].Name != "Ноут-Linux" {
		t.Fatalf("renamed device: %+v", peers)
	}
	if devices := host.Status().Host.Devices; len(devices) != 1 || devices[0].Name != "Ноут-Linux" {
		t.Fatalf("host's devices: %+v", devices)
	}
	if name := member.Status().Member.DeviceName; name != "Ноут-Linux" || member.MemberName() != name {
		t.Fatalf("member's own name: %q", name)
	}
	if reopened := newService(t, member.root); reopened.MemberName() != "Ноут-Linux" {
		t.Fatalf("the connection file keeps the name: %q", reopened.MemberName())
	}

	// A malformed report is refused and changes nothing.
	c := *member.member
	for _, body := range []any{
		map[string]any{"agents": []map[string]any{{"agent": "Not A Name"}}},
		map[string]any{"agents": []map[string]any{{"agent": "codex", "models": []string{"--yolo"}}}},
		map[string]any{"agents": []map[string]any{{"agent": "codex", "models": []string{"x[effort=high,flag=true]"}}}},
		map[string]any{"agents": []map[string]any{{"agent": "codex", "running": -1}}},
		map[string]any{"agents": []map[string]any{{"agent": "codex"}, {"agent": "codex"}}},
		map[string]any{"agents": []any{}, "extra": true},
	} {
		code, err := call(ctx(t), pinnedClient(c.Fingerprint), http.MethodPost, c.Address, "/v1/presence", c.DeviceKey, body, nil)
		if err != nil || code != http.StatusBadRequest {
			t.Fatalf("bad report %v: %d %v", body, code, err)
		}
	}
	if code, _ := call(ctx(t), pinnedClient(c.Fingerprint), http.MethodPost, c.Address, "/v1/presence", strings.Repeat("0", 64), Presence{}, nil); code != http.StatusUnauthorized {
		t.Fatalf("unknown key: %d", code)
	}
	if got := host.Status().Peers[0].Agents[0].Waiting; got != 2 {
		t.Fatalf("refused report changed the roster: %d", got)
	}

	// A revoked device is told so and leaves the roster.
	if err := host.Revoke(c.DeviceID); err != nil {
		t.Fatal(err)
	}
	if len(host.Status().Peers) != 0 {
		t.Fatal("revoked device still listed")
	}
	member.ReportPresence(ctx(t))
	if ms := member.Status().Member; ms.Reachable || ms.Error != ErrRevoked.Error() {
		t.Fatalf("revoked member %+v", ms)
	}
	if err := member.Disconnect(ctx(t)); err != nil {
		t.Fatal(err)
	}
	if len(member.Status().Peers) != 0 {
		t.Fatal("peers kept after disconnect")
	}
}

func TestPresenceOfUnreachableBrokerAges(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, _ := host.Invite(host.Status().Host.Addresses[0])
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	host.SetPresence(func() (Presence, error) { return Presence{Name: "Mac", Agents: []PresenceAgent{}}, nil })
	member.SetPresence(func() (Presence, error) { return Presence{Agents: []PresenceAgent{}}, nil })
	host.ReportPresence(ctx(t))
	member.ReportPresence(ctx(t))
	if len(member.Status().Peers) != 1 {
		t.Fatal("no roster")
	}
	if err := host.Disable(); err != nil {
		t.Fatal(err)
	}
	member.ReportPresence(ctx(t))
	st := member.Status()
	if st.Member.Reachable || st.Member.Error == "" {
		t.Fatalf("unreachable broker not shown: %+v", st.Member)
	}
	// The last list is kept and keeps ageing; it is not refreshed.
	member.mu.Lock()
	member.peersAt = member.peersAt.Add(-PresenceInterval * 10)
	member.mu.Unlock()
	if p := member.Status().Peers; len(p) != 1 || p[0].Age < 150 {
		t.Fatalf("stale roster %+v", p)
	}
}

func TestPresenceReadiness(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	ready := &PresenceReady{Accept: true, Projects: []string{"Game"}}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex"}}, Ready: ready}, nil
	})
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || !reflect.DeepEqual(peers[0].Ready, ready) {
		t.Fatalf("host sees %+v", peers)
	}

	// An older host refuses the field; the member still reports its agents.
	olderHost = func(p Presence) bool { return p.Ready != nil }
	t.Cleanup(func() { olderHost = nil })
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex", Running: 1}}, Ready: ready}, nil
	})
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || peers[0].Ready != nil || len(peers[0].Agents) != 1 || peers[0].Agents[0].Running != 1 {
		t.Fatalf("older host sees %+v", peers)
	}
	if ms := member.Status().Member; !ms.Reachable || ms.Error != "" {
		t.Fatalf("member after fallback %+v", ms)
	}

	bad := Presence{Agents: []PresenceAgent{}, Ready: &PresenceReady{Projects: []string{"a\nb"}}}
	if bad.valid() {
		t.Fatal("a project name with a line break passed")
	}
}

// T-078: a computer reports its program version; an older host refuses
// the field and the member reports without it, keeping its other fields.
func TestPresenceVersion(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	ready := &PresenceReady{Accept: true, Projects: []string{"Game"}}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex"}}, Ready: ready, Version: "0.0.0-preview.57"}, nil
	})
	host.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{}, Version: "0.0.0-preview.56"}, nil
	})
	host.ReportPresence(ctx(t))
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || peers[0].Version != "0.0.0-preview.57" {
		t.Fatalf("host sees %+v", peers)
	}
	if peers := member.Status().Peers; len(peers) != 1 || peers[0].Version != "0.0.0-preview.56" {
		t.Fatalf("member sees %+v", peers)
	}

	olderHost = func(p Presence) bool { return p.Version != "" }
	t.Cleanup(func() { olderHost = nil })
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex", Running: 1}}, Ready: ready, Version: "0.0.0-preview.58"}, nil
	})
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || peers[0].Version != "" || !reflect.DeepEqual(peers[0].Ready, ready) || peers[0].Agents[0].Running != 1 {
		t.Fatalf("older host sees %+v", peers)
	}
	if ms := member.Status().Member; !ms.Reachable || ms.Error != "" {
		t.Fatalf("member after fallback %+v", ms)
	}

	for _, bad := range []string{"0.1 beta", strings.Repeat("9", 65), "-1", "v1\n"} {
		if (Presence{Agents: []PresenceAgent{}, Version: bad}).valid() {
			t.Errorf("version %q passed", bad)
		}
	}
}

// T-150: a computer reports its unsent messages; the others see them, and
// an older host that refuses the field still gets the rest of the report.
func TestPresenceOutbox(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	outbox := &PresenceOutbox{Waiting: 4, OldestAge: 300}
	workers := &PresenceWorkers{Runs: []PresenceRun{{Task: "task-0123456789abcdef", OutputAge: 42}}}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex"}}, Version: "0.0.0-preview.67", Outbox: outbox, Workers: workers}, nil
	})
	host.SetPresence(func() (Presence, error) { return Presence{Agents: []PresenceAgent{}}, nil })
	host.ReportPresence(ctx(t))
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || !reflect.DeepEqual(peers[0].Outbox, outbox) || !reflect.DeepEqual(peers[0].Workers, workers) {
		t.Fatalf("host sees %+v", peers)
	}

	olderHost = func(p Presence) bool { return p.Outbox != nil || p.Workers != nil }
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || peers[0].Outbox != nil || peers[0].Workers != nil || peers[0].Version != "0.0.0-preview.67" {
		t.Fatalf("older host sees %+v", peers)
	}
	if ms := member.Status().Member; !ms.Reachable || ms.Error != "" {
		t.Fatalf("member after fallback %+v", ms)
	}

	for _, bad := range []PresenceOutbox{{Waiting: -1}, {OldestAge: -1}, {Waiting: maxOutboxWaiting + 1}, {OldestAge: maxOutboxAge + 1}} {
		if (Presence{Agents: []PresenceAgent{}, Outbox: &bad}).valid() {
			t.Errorf("outbox %+v passed", bad)
		}
	}
	many := make([]PresenceRun, maxPresenceRuns+1)
	for i := range many {
		many[i] = PresenceRun{Task: "task-1"}
	}
	for _, bad := range []PresenceWorkers{{Runs: many}, {Runs: []PresenceRun{{Task: "bad id"}}}, {Runs: []PresenceRun{{Task: "task-1", OutputAge: -1}}}} {
		if (Presence{Agents: []PresenceAgent{}, Workers: &bad}).valid() {
			t.Errorf("workers %d passed", len(bad.Runs))
		}
	}
}

// T-155: a computer waiting to update is shown to the others; an older host
// that refuses the field still gets the rest of the report.
func TestPresenceUpdatePending(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex"}}, Version: "0.0.0-preview.100", UpdatePending: true, UpdateRequestID: "upd-fixture"}, nil
	})
	host.SetPresence(func() (Presence, error) { return Presence{Agents: []PresenceAgent{}}, nil })
	host.ReportPresence(ctx(t))
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || !peers[0].UpdatePending || peers[0].UpdateRequestID != "upd-fixture" {
		t.Fatalf("host sees %+v", peers)
	}

	olderHost = func(p Presence) bool { return p.UpdateRequestID != "" }
	t.Cleanup(func() { olderHost = nil })
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || !peers[0].UpdatePending || peers[0].UpdateRequestID != "" {
		t.Fatalf("0.99 broker sees %+v", peers)
	}
	olderHost = func(p Presence) bool { return p.UpdatePending }
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || peers[0].UpdatePending || peers[0].Version != "0.0.0-preview.100" {
		t.Fatalf("older host sees %+v", peers)
	}
	if ms := member.Status().Member; !ms.Reachable || ms.Error != "" {
		t.Fatalf("member after fallback %+v", ms)
	}
}

// An older server must not lose the whole computer because it cannot parse
// effort selections. The next report restores them after the server upgrades.
func TestPresenceEffortWithOlderHost(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Laptop"); err != nil {
		t.Fatal(err)
	}
	original := []PresenceAgent{{Agent: "codex", Running: 1, Models: []string{"gpt-6-astra[effort=high]", "gpt-6-luna"}}}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: original, Version: "0.0.0-preview.72", Ready: &PresenceReady{Accept: true, Projects: []string{"Game"}}}, nil
	})
	olderHost = func(p Presence) bool {
		for _, a := range p.Agents {
			for _, m := range a.Models {
				if strings.Contains(m, "=") {
					return true
				}
			}
		}
		return false
	}
	t.Cleanup(func() { olderHost = nil })
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || len(peers[0].Agents) != 1 || !reflect.DeepEqual(peers[0].Agents[0].Models, []string{"gpt-6-luna"}) || peers[0].Agents[0].Running != 1 || peers[0].Ready == nil || peers[0].Version == "" {
		t.Fatalf("lost presence: %+v", peers)
	}
	if ms := member.Status().Member; !ms.Reachable {
		t.Fatalf("member unreachable: %+v", ms)
	}
	if original[0].Models[0] != "gpt-6-astra[effort=high]" {
		t.Fatal("mutated source settings")
	}
	olderHost = nil
	member.ReportPresence(ctx(t))
	peers = host.Status().Peers
	if !reflect.DeepEqual(peers[0].Agents[0].Models, original[0].Models) {
		t.Fatalf("new server lost efforts: %+v", peers)
	}
}

// T-173: a host that refuses a new field still receives the model list.
// Effort names are removed only when the host rejects those names themselves.
func TestPresenceKeepsModelsWhenAnotherFieldIsRefused(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Laptop"); err != nil {
		t.Fatal(err)
	}
	models := []string{"gpt-6-astra[effort=high]", "gpt-6-luna"}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex", Models: models}}, Version: "0.0.0-preview.72", Outbox: &PresenceOutbox{Waiting: 4, OldestAge: 30}}, nil
	})
	olderHost = func(p Presence) bool { return p.Outbox != nil }
	t.Cleanup(func() { olderHost = nil })
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || len(peers[0].Agents) != 1 || !reflect.DeepEqual(peers[0].Agents[0].Models, models) || peers[0].Outbox != nil {
		t.Fatalf("models dropped with the refused field: %+v", peers)
	}
}

func TestPresencePublishesTheModelListThatFits(t *testing.T) {
	var models []string
	for i := 0; i < maxPresenceModels+3; i++ {
		models = append(models, "model-"+string(rune('a'+i)))
	}
	p := Presence{Agents: []PresenceAgent{{Agent: "codex", Models: append([]string{"bad model"}, models...)}}}
	p.publishable()
	if len(p.Agents[0].Models) != maxPresenceModels || p.Agents[0].Models[0] != "model-a" {
		t.Fatalf("published %+v", p.Agents[0].Models)
	}
}

// T-191: a checked limit reaches the others with its windows; an older host
// that refuses them still gets the plain limit and the model names.
func TestPresenceCheckedLimit(t *testing.T) {
	host := newService(t, t.TempDir())
	if err := host.Enable(ScopeLocal, freePort(t)); err != nil {
		t.Fatal(err)
	}
	code, err := host.Invite(host.Status().Host.Addresses[0])
	if err != nil {
		t.Fatal(err)
	}
	member := newService(t, t.TempDir())
	if err := member.Connect(ctx(t), code.Code, "Ноутбук"); err != nil {
		t.Fatal(err)
	}
	used := 64.0
	limit := &PresenceLimit{State: "ok", UsedPercent: &used, Window: "7d", ObservedAt: "2026-11-15T10:00:00Z", Source: "check",
		Windows: []PresenceLimitWindow{{Window: "5h", UsedPercent: 20, ResetsAt: "2026-11-15T12:00:00Z"}, {Window: "7d", UsedPercent: 64}}}
	member.SetPresence(func() (Presence, error) {
		return Presence{Agents: []PresenceAgent{{Agent: "codex", Models: []string{"gpt-5"}, Limit: limit, Authenticated: true}}}, nil
	})
	host.SetPresence(func() (Presence, error) { return Presence{Agents: []PresenceAgent{}}, nil })
	host.ReportPresence(ctx(t))
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || !peers[0].Agents[0].Authenticated || !reflect.DeepEqual(peers[0].Agents[0].Limit, limit) {
		t.Fatalf("host sees %+v", peers)
	}

	olderHost = func(p Presence) bool { return hasAgentAuthentication(p.Agents) }
	t.Cleanup(func() { olderHost = nil })
	member.ReportPresence(ctx(t))
	if peers := host.Status().Peers; len(peers) != 1 || peers[0].Agents[0].Authenticated || !reflect.DeepEqual(peers[0].Agents[0].Limit, limit) {
		t.Fatalf("host without authentication support sees %+v", peers)
	}

	olderHost = func(p Presence) bool { return extendedLimits(p.Agents) }
	t.Cleanup(func() { olderHost = nil })
	member.ReportPresence(ctx(t))
	peers := host.Status().Peers
	if len(peers) != 1 || len(peers[0].Agents) != 1 {
		t.Fatalf("older host sees %+v", peers)
	}
	got := peers[0].Agents[0]
	if got.Limit == nil || got.Limit.Source != "" || got.Limit.Windows != nil || *got.Limit.UsedPercent != 64 || !reflect.DeepEqual(got.Models, []string{"gpt-5"}) {
		t.Fatalf("older host sees %+v", got)
	}
	if limit.Source != "check" || len(limit.Windows) != 2 {
		t.Fatal("the fallback changed the reported limit")
	}
	if ms := member.Status().Member; !ms.Reachable || ms.Error != "" {
		t.Fatalf("member after fallback %+v", ms)
	}

	for _, bad := range []PresenceLimit{{Source: "guess"}, {Windows: []PresenceLimitWindow{{UsedPercent: -1}}}, {Windows: make([]PresenceLimitWindow, 5)}} {
		bad.State, bad.ObservedAt = "ok", "2026-11-15T10:00:00Z"
		if bad.valid() {
			t.Errorf("limit %+v passed", bad)
		}
	}
}
