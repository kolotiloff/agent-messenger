package core

import (
	"database/sql"
	"errors"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestTaskArchiveRetainsHistoryAndProtectsUnfinishedTasks(t *testing.T) {
	f := newTaskFixture(t)
	id := f.start(t, "archive", "codex", "Archived task")
	if err := f.st.SetTaskArchive(id, "archive", 0); !errors.Is(err, ErrRejected) {
		t.Fatalf("archived active task: %v", err)
	}
	run := f.launch(t, id, "019a0000-0000-7000-8000-000000000001")
	f.dispose(t, run, DispositionReport, "Original report")
	if _, err := f.st.FinishTaskRun(run.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	if err := f.st.SetTaskArchive(id, "remove", 0); !errors.Is(err, ErrRejected) {
		t.Fatalf("direct removal bypassed archiving: %v", err)
	}
	state := func(archived bool, count int) {
		t.Helper()
		page, err := f.st.WindowTaskHistory("Game", "", "", "")
		if err != nil || len(page.Tasks) != count || (count > 0 && (page.Tasks[0].ID != id || page.Tasks[0].Archived != archived)) {
			t.Fatalf("archive: %+v, %v", page, err)
		}
	}
	for _, change := range []struct {
		action  string
		version int64
	}{
		{"archive", 0}, {"restore", 1}, {"archive", 2}, {"remove", 3},
	} {
		if err := f.st.SetTaskArchive(id, change.action, change.version); err != nil {
			t.Fatal(err)
		}
		if err := f.st.SetTaskArchive(id, change.action, change.version); err != nil {
			t.Fatalf("repeated %s: %v", change.action, err)
		}
		switch change.action {
		case "archive":
			if err := f.st.HideWindowHistory("Game", "", ""); err != nil {
				t.Fatal(err)
			}
			state(true, 1)
		case "restore":
			state(false, 1)
			if err := f.st.SetTaskArchive(id, "archive", 0); !errors.Is(err, ErrRejected) {
				t.Fatalf("old archive request bypassed newer restore: %v", err)
			}
		case "remove":
			state(false, 0)
		}
	}
	if err := f.st.SetTaskArchive(id, "restore", 4); !errors.Is(err, ErrRejected) {
		t.Fatalf("restored a removed card: %v", err)
	}
	feed, err := f.st.TaskFeed(id)
	if err != nil || feed.Task.ID != id || len(feed.Items) == 0 || f.sessionOf(t, id) == "" {
		t.Fatalf("retained task: %+v, %v", feed, err)
	}
	if err := f.st.ContinueTask(id, "removed-follow-up", "Follow up", AudienceCoordinator); !errors.Is(err, ErrRejected) {
		t.Fatalf("removed task was restarted: %v", err)
	}
	if err := f.st.AddOwnerNote(id, "removed-note", "Follow up"); !errors.Is(err, ErrRejected) {
		t.Fatalf("removed task was restarted from the window: %v", err)
	}
	legacy := f.start(t, "legacy-hidden", "codex", "Old hidden card")
	if _, err := f.st.CancelTask(legacy); err != nil {
		t.Fatal(err)
	}
	if err := f.st.HideTask(legacy); err != nil {
		t.Fatal(err)
	}
	if err := f.st.SetTaskArchive(legacy, "archive", 0); !errors.Is(err, ErrRejected) {
		t.Fatalf("converted an old hidden card: %v", err)
	}
}

func TestTaskArchiveReplicatesWithoutHidingUnfinishedMirror(t *testing.T) {
	p := newNetPair(t)
	id := p.startRemote(t, "remote-archive", "claude", "Origin archived task")
	p.carry(t, true)
	p.carry(t, false)
	mirror := p.mirror(t, id)
	finish := func(st *Store, task string) {
		t.Helper()
		if err := st.taskTx(task, func(_, tx *sql.Tx) error { return setTaskState(tx, task, "cancelled", "fixture cancelled") }); err != nil {
			t.Fatal(err)
		}
	}
	finish(p.a.st, id)
	if err := p.a.st.SetTaskArchive(id, "archive", 0); err != nil {
		t.Fatal(err)
	}
	shared, err := p.a.st.SharedTasks(time.Now().Add(-time.Hour))
	if err != nil || len(shared) != 1 || !shared[0].Archived {
		t.Fatalf("shared archive: %+v, %v", shared, err)
	}
	if err := p.a.st.SetTaskArchive(id, "remove", 1); err != nil {
		t.Fatal(err)
	}
	messages := p.carry(t, true)
	if len(messages) != 2 {
		t.Fatalf("archive deliveries: %+v", messages)
	}
	p.seq++
	messages[0].Seq = p.seq
	if err := p.b.st.ApplyNet(testBroker, messages[0]); err != nil {
		t.Fatal(err)
	}
	if err := p.b.st.SetTaskArchive(mirror.ID, "restore", 2); !errors.Is(err, ErrRejected) {
		t.Fatalf("executor edited archive: %v", err)
	}
	view, err := p.b.st.WindowView("Game", "")
	if err != nil || len(view.Tasks) != 1 || view.Tasks[0].ID != mirror.ID || view.Tasks[0].Archived {
		t.Fatalf("active mirror: %+v, %v", view.Tasks, err)
	}
	finish(p.b.st, mirror.ID)
	view, err = p.b.st.WindowView("Game", "")
	if err != nil || len(view.Tasks) != 0 {
		t.Fatalf("finished mirror: %+v, %v", view.Tasks, err)
	}
	record := p.mirror(t, id)
	if record.archiveState != archiveRemoved || record.archiveVersion != 2 {
		t.Fatalf("mirror removal tombstone: %+v", record)
	}
}

func TestArchivedTranscriptPageWalk(t *testing.T) {
	f := newTaskFixture(t)
	id := f.start(t, "page-archive", "codex", "First")
	r := f.launch(t, id, "019a0000-0000-7000-8000-000000000001")
	for i := 0; i < 130; i++ {
		if err := f.st.AppendTaskRunItem(r.ID, "text", "commentary", strconv.Itoa(i), ""); err != nil {
			t.Fatal(err)
		}
	}
	f.dispose(t, r, DispositionReport, "Last")
	if _, err := f.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	all, err := f.st.TaskFeed(id)
	if err != nil {
		t.Fatal(err)
	}
	var actual []FeedItem
	var before, known string
	for {
		page, err := f.st.ArchivedTaskPage(id, before, known)
		if err != nil {
			t.Fatal(err)
		}
		if len(page.Items) == 0 || len(page.Items) > 64 || page.HistoryVersion == "" {
			t.Fatal("unbounded or empty archive page")
		}
		actual = append(page.Items, actual...)
		before, known = page.HistoryBefore, page.HistoryVersion
		if before == "" {
			break
		}
	}
	if !slices.EqualFunc(actual, all.Items, func(a, b FeedItem) bool { return a.Kind == b.Kind && a.Text == b.Text && a.At == b.At }) {
		t.Fatal("archive walk lost or reordered a row")
	}
	if page, err := f.st.ArchivedTaskPage(id, "64", "stale"); err != nil || page.HistoryState != "changed" {
		t.Fatalf("stale cursor: %v %v", page.HistoryState, err)
	}
}

// The indexed walk and the canonical feed must agree even when terminal
// records or the resumed prompt occupy an entire byte-limited page.
func TestArchivedRunBoundaries(t *testing.T) {
	f := newTaskFixture(t)
	id := f.start(t, "run-pages", "codex", "First")
	r := f.launch(t, id, "019a0000-0000-7000-8000-000000000001")
	f.dispose(t, r, DispositionReport, "Held")
	if _, err := f.st.FinishTaskRun(r.ID, cleanExit); err != nil {
		t.Fatal(err)
	}
	for i, kind := range []string{"note", "answer", "continue"} {
		key := "run-" + strconv.Itoa(i)
		_, err := f.st.db.Exec(`INSERT INTO task_runs(id,task_id,ordinal,kind,input,receipt,state,created_at)
 VALUES(?,?,?,?,?,?,'finished',?)`, key, id, i+2, kind, strings.Repeat("a", localPageBytes), key, now())
		if err != nil {
			t.Fatal(err)
		}
		if kind == "note" {
			continue
		}
		_, err = f.st.db.Exec(`WITH RECURSIVE n(i) AS(VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<75)
 INSERT INTO task_run_items(run_id,seq,kind,title,text,description,created_at)
 SELECT ?,i,'text','commentary','message '||i,'','2026-01-01T00:00:01Z' FROM n`, key)
		if err != nil {
			t.Fatal(err)
		}
		_, err = f.st.db.Exec(`UPDATE task_runs SET state='failed',disposition='report',disposition_text=?,detail='failure' WHERE id=?`, strings.Repeat("r", localPageBytes), key)
		if err != nil {
			t.Fatal(err)
		}
	}
	all, err := f.st.TaskFeed(id)
	if err != nil {
		t.Fatal(err)
	}
	var before, version string
	var got []FeedItem
	for i := 0; ; i++ {
		page, err := f.st.ArchivedTaskPage(id, before, version)
		if err != nil || len(page.Items) == 0 || len(page.Items) > 64 || i > len(all.Items) {
			t.Fatalf("page %d: %d items, %v", i, len(page.Items), err)
		}
		got = append(page.Items, got...)
		before, version = page.HistoryBefore, page.HistoryVersion
		if before == "" {
			break
		}
		if !strings.HasPrefix(before, "m.") {
			t.Fatalf("expected indexed run cursor, got %s", before)
		}
	}
	if !reflect.DeepEqual(got, all.Items) {
		t.Fatalf("archive walk differs from canonical feed (%d vs %d items)", len(got), len(all.Items))
	}
}

// Run on demand to measure the read path independently of provider time.
func TestArchivedTranscriptScale(t *testing.T) {
	if os.Getenv("KOTEL_HISTORY_SCALE") != "1" {
		t.Skip("opt-in SQLite archive timing")
	}
	for _, size := range []int{100, 10000, 100000} {
		t.Run(strconv.Itoa(size), func(t *testing.T) {
			f := newTaskFixture(t)
			id := f.start(t, "scale", "codex", "First")
			r := f.launch(t, id, "019a0000-0000-7000-8000-000000000001")
			_, err := f.st.db.Exec(`WITH RECURSIVE n(i) AS(VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<?)
 INSERT INTO task_run_items(run_id,seq,kind,title,text,description,created_at)
 SELECT ?,i,'text','commentary','synthetic history item '||i,'','2026-01-01T00:00:01Z' FROM n`, size, r.ID)
			if err != nil {
				t.Fatal(err)
			}
			f.dispose(t, r, DispositionReport, "Last")
			if _, err := f.st.FinishTaskRun(r.ID, cleanExit); err != nil {
				t.Fatal(err)
			}
			start := time.Now()
			p, err := f.st.ArchivedTaskPage(id, "", "")
			cold := time.Since(start)
			if err != nil || p.HistoryBefore == "" {
				t.Fatal(p.HistoryBefore, err)
			}
			for _, phase := range []string{"full", "indexed_tail", "indexed_previous"} {
				samples := make([]time.Duration, 20)
				for i := range samples {
					start := time.Now()
					var page TaskFeed
					switch phase {
					case "full":
						page, err = f.st.TaskFeed(id)
					case "indexed_tail":
						page, err = f.st.ArchivedTaskPage(id, "", "")
					case "indexed_previous":
						page, err = f.st.ArchivedTaskPage(id, p.HistoryBefore, p.HistoryVersion)
					}
					samples[i] = time.Since(start)
					if err != nil || len(page.Items) == 0 {
						t.Fatal(phase, err)
					}
				}
				slices.Sort(samples)
				t.Logf("%d rows %s p50=%s p95=%s cold=%s", size, phase, samples[9], samples[18], cold)
			}
		})
	}
}
