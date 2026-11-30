package core

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

func TestSplitProjectResponseResumesAfterCursorWriteFails(t *testing.T) {
	pair := newNetPair(t)
	if err := pair.a.st.CreateProject("Site", t.TempDir()); err != nil {
		t.Fatal(err)
	}
	origin := pair.startRemote(t, "game-report", "claude", "Game work")
	pair.carry(t, true)
	pair.carry(t, false)
	mirror := pair.mirror(t, origin)
	run := pair.b.launch(t, mirror.ID, mirror.SessionID)
	pair.b.dispose(t, run, DispositionReport, "confirmed fixture result")
	if state, err := pair.b.st.FinishTaskRun(run.ID, cleanExit); err != nil || state != "finished" {
		t.Fatalf("finish: %q %v", state, err)
	}

	outgoing, err := pair.b.st.NetPending(testBroker, 100)
	if err != nil {
		t.Fatal(err)
	}
	cursor := pair.seq
	var report NetIncoming
	for _, item := range outgoing {
		m := NetIncoming{Seq: cursor + 1, From: "dev-b", OpID: item.OpID, Body: item.Body}
		if body, valid := decodeNetIncoming(m); valid && body.Kind == "event" && body.Event == "report" {
			report = m
		}
	}
	if report.OpID == "" {
		t.Fatal("executor did not queue the report")
	}

	ctx := context.Background()
	out := filepath.Join(t.TempDir(), "layout")
	if err := StageProjectMigration(ctx, pair.a.path, out); err != nil {
		t.Fatal(err)
	}
	open := func(name string) *sql.DB {
		t.Helper()
		db, err := sql.Open("sqlite", dsn(filepath.Join(out, name)))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })
		return db
	}
	computer := open(migrationComputerFile)
	game := open(projectMigrationFile("Game"))
	site := open(projectMigrationFile("Site"))
	readCursor := func(db *sql.DB) int64 {
		t.Helper()
		var value int64
		if err := db.QueryRow("SELECT CAST(value AS INTEGER) FROM meta WHERE key=?", "net_cursor:"+testBroker).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	countReports := func(db *sql.DB) int {
		t.Helper()
		var count int
		if err := db.QueryRow("SELECT COUNT(*) FROM task_events WHERE kind='report'").Scan(&count); err != nil {
			t.Fatal(err)
		}
		return count
	}
	resolve := func(file string) (*sql.DB, error) {
		if file != projectMigrationFile("Game") {
			t.Fatalf("report routed to %q", file)
		}
		return game, nil
	}
	if _, err := computer.Exec(`CREATE TRIGGER fail_checkpoint BEFORE UPDATE OF value ON meta
 WHEN OLD.key LIKE 'net_cursor:%' BEGIN SELECT RAISE(ABORT, 'fixture cursor write failed'); END`); err != nil {
		t.Fatal(err)
	}
	if err := applySplitProjectResponse(ctx, computer, resolve, testBroker, report); err == nil || !strings.Contains(err.Error(), "fixture cursor write failed") {
		t.Fatalf("expected cursor write error: %v", err)
	}
	if got := readCursor(computer); got != cursor {
		t.Fatalf("failed checkpoint moved cursor to %d", got)
	}
	if got := countReports(game); got != 1 {
		t.Fatalf("project did not commit the report exactly once: %d", got)
	}
	if got := countReports(site); got != 0 {
		t.Fatalf("other project received %d reports", got)
	}

	// Release both connections and reopen the files before redelivery.
	if err := computer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := game.Close(); err != nil {
		t.Fatal(err)
	}
	computer = open(migrationComputerFile)
	game = open(projectMigrationFile("Game"))
	if _, err := computer.Exec("DROP TRIGGER fail_checkpoint"); err != nil {
		t.Fatal(err)
	}
	if err := applySplitProjectResponse(ctx, computer, resolve, testBroker, report); err != nil {
		t.Fatal(err)
	}
	if got := readCursor(computer); got != report.Seq {
		t.Fatalf("redelivered report did not move cursor to %d: %d", report.Seq, got)
	}
	if got := countReports(game); got != 1 {
		t.Fatalf("redelivery repeated the report: %d", got)
	}
	var text string
	if err := game.QueryRow("SELECT text FROM task_events WHERE task_id=? AND kind='report'", origin).Scan(&text); err != nil || text != "confirmed fixture result" {
		t.Fatalf("retained report: %q %v", text, err)
	}
	var peers int
	if err := computer.QueryRow("SELECT COUNT(*) FROM net_applied WHERE op_id=?", report.OpID).Scan(&peers); err != nil || peers != 1 {
		t.Fatalf("computer receipt: %d %v", peers, err)
	}

	unknown := report
	unknown.Seq++
	unknown.From = "other-peer"
	unknown.OpID += "-unrouted"
	// D-188: a report no route matches is skipped and the inbox moves on.
	if err := applySplitProjectResponse(ctx, computer, resolve, testBroker, unknown); err != nil {
		t.Fatalf("unrouted report stopped the inbox: %v", err)
	}
	if got := readCursor(computer); got != unknown.Seq {
		t.Fatalf("unrouted report did not advance the cursor: %d", got)
	}
	if got := countReports(game); got != 1 {
		t.Fatalf("unrouted report changed a task: %d reports", got)
	}
	if got := countReports(pair.a.st.db); got != 0 {
		t.Fatalf("test wrote back to the legacy working store: %d reports", got)
	}
}

func TestLegacyUsageFrameDoesNotBlockReportOrContinuation(t *testing.T) {
	for _, split := range []bool{false, true} {
		layout := "legacy"
		if split {
			layout = "split"
		}
		t.Run(layout, func(t *testing.T) {
			pair := newNetPair(t)
			peer := NetPeer{ID: "dev-b", Name: "Executor", Version: "1.0.17-preview.204", Agents: []NetAgent{{Agent: "claude"}}}
			if err := pair.a.st.SetNetwork(testBroker, HostPeerID, []NetPeer{peer}); err != nil {
				t.Fatal(err)
			}
			origin := pair.startRemote(t, "old-wire-start", "claude", "Start before update")
			if _, err := pair.a.st.db.Exec(`UPDATE net_outbox SET body=json_set(body,'$.analytics',json('{"task_type":"bug_fix","difficulty":"simple"}'))
 WHERE task_id=? AND kind='start'`, origin); err != nil {
				t.Fatal(err)
			}
			pair.carry(t, true)
			pair.carry(t, false)
			mirror := pair.mirror(t, origin)
			run := pair.b.launch(t, mirror.ID, mirror.SessionID)
			pair.b.dispose(t, run, DispositionReport, "Original report")
			evidence := cleanExit
			evidence.Usage = &TaskUsage{InputTokens: 100, OutputTokens: 20}
			if _, err := pair.b.st.FinishTaskRun(run.ID, evidence); err != nil {
				t.Fatal(err)
			}
			if _, err := pair.b.st.db.Exec(`UPDATE net_outbox SET body=json_set(body,'$.analytics',?)
 WHERE task_id=? AND kind='event' AND json_extract(body,'$.event')='report'`, run.ID, mirror.ID); err != nil {
				t.Fatal(err)
			}
			if split {
				ctx := context.Background()
				dir := filepath.Join(t.TempDir(), "layout")
				if err := StageProjectMigration(ctx, pair.a.path, dir); err != nil {
					t.Fatal(err)
				}
				store, err := openSplitStore(ctx, dir)
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { store.Close() })
				pair.a.st = store
			}
			pair.seq++
			old := NetIncoming{
				Seq: pair.seq, From: "dev-b", OpID: "old-run-usage",
				Body: []byte(fmt.Sprintf(`{"kind":"run_usage","task":%q,"analytics":{"run_id":%q,"ordinal":1,"kind":"start","state":"finished","finished_at":"2026-11-30T10:00:00Z","usage":{"input_tokens":100,"output_tokens":20}}}`, origin, run.ID)),
			}
			for i := 0; i < 2; i++ {
				if err := pair.a.st.ApplyNet(testBroker, old); err != nil {
					t.Fatal(err)
				}
			}
			if cursor, err := pair.a.st.NetCursor(testBroker); err != nil || cursor != old.Seq {
				t.Fatalf("legacy frame was not acknowledged: cursor %d, %v", cursor, err)
			}
			for _, sent := range pair.carry(t, false) {
				body, valid := decodeNetIncoming(sent)
				if valid && body.Event == "report" {
					if err := pair.a.st.ApplyNet(testBroker, sent); err != nil {
						t.Fatal(err)
					}
				}
			}
			feed, err := pair.a.st.TaskFeed(origin)
			if err != nil {
				t.Fatal(err)
			}
			var reports int
			for _, item := range feed.Items {
				if item.Kind == "report" && strings.Contains(item.Text, "Original report") {
					reports++
				}
			}
			usage := feed.Task.Usage
			if reports != 1 || feed.Task.State != "done" || usage == nil || usage.InputTokens != 100 || usage.OutputTokens != 20 {
				t.Fatalf("ordinary result was lost or duplicated: %s, usage %+v, %d reports", feed.Task.State, usage, reports)
			}
			if err := pair.a.st.ContinueTask(origin, "post-update", "Continue the same conversation", AudienceCoordinator); err != nil {
				t.Fatal(err)
			}
			pair.carry(t, true)
			resumed := pair.b.launch(t, mirror.ID, mirror.SessionID)
			if resumed.Kind != "continue" || resumed.Ordinal != 2 || pair.b.sessionOf(t, mirror.ID) != mirror.SessionID {
				t.Fatalf("did not resume the saved conversation: %+v", resumed)
			}
		})
	}
}
