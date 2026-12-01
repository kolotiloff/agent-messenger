package core

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func TestSharedChatPagesAndLiveSuffix(t *testing.T) {
	large := strings.Repeat("🦉\x00", 20000)
	items := []FeedItem{
		{Kind: "task", Author: "owner", Text: "First message"},
		{Kind: "command_end", Text: "Private tool log"},
		{Kind: "text_delta", Run: 1, Author: "worker", Text: large},
		{Kind: "text_delta", Run: 1, Author: "worker", Text: " last fragment"},
	}
	parts := sharedChatParts(items)
	page := sharedChatPage(parts, "", "first", "")
	if page.Before == "" || page.After == "" || page.Parts[len(page.Parts)-1].Item.Text == "" ||
		!strings.HasSuffix(page.Parts[len(page.Parts)-1].Item.Text, "last fragment") {
		t.Fatalf("tail missing pagination or last fragment: start=%d count=%d", page.Start, len(page.Parts))
	}
	var all []SharedChatPart
	for {
		raw, _ := json.Marshal(page)
		if len(raw) > SharedChatPageBytes-120 || !slices.IsSortedFunc(page.Parts, func(a, b SharedChatPart) int { return a.Message - b.Message }) {
			t.Fatalf("page %d encoded to %d bytes or was unordered", page.Start, len(raw))
		}
		all = append(slices.Clone(page.Parts), all...)
		if page.Before == "" {
			break
		}
		page = sharedChatPage(parts, page.Before, "first", "")
	}
	var joined strings.Builder
	for _, part := range all {
		if !utf8.ValidString(part.Item.Text) {
			t.Fatal("page split a Unicode character")
		}
		joined.WriteString(part.Item.Text)
	}
	if joined.String() != "First message"+large+" last fragment" {
		t.Fatalf("page walk returned %d bytes", joined.Len())
	}
	last := sharedChatPage(parts, "", "first", "")
	items[3].Text += " updated"
	updated := sharedChatPage(sharedChatParts(items), "", "next", last.After)
	if len(updated.Parts) != 1 || updated.Start != len(parts)-1 || !strings.HasSuffix(updated.Parts[0].Item.Text, "fragment updated") {
		t.Fatalf("expected only the updated final part, got %d parts at %d", len(updated.Parts), updated.Start)
	}
	items[0].Text = "Revised prefix"
	stale := sharedChatPage(sharedChatParts(items), last.Before, "next", "")
	if stale.State != "changed" {
		t.Fatalf("stale boundary returned %s", stale.State)
	}
}

func TestSharedChatCanonicalReportReplacesStream(t *testing.T) {
	parts := sharedChatParts([]FeedItem{
		{Kind: "text_delta", Run: 1, Text: "Provisional"},
		{Kind: "report", Run: 1, Text: "Final answer", Verified: true, Images: []TaskImage{{ID: "private-image"}}},
		{Kind: "text", Run: 1, Text: "Post-report content", Description: "after_report"},
		{Kind: "question", Run: 2, Text: "Unverified"},
	})
	if len(parts) != 1 || parts[0].Item.Text != "Final answer" || len(parts[0].Item.Images) != 0 {
		t.Fatalf("unexpected transcript: %+v", parts)
	}
}

func TestSharedChatCacheGrant(t *testing.T) {
	f := newTaskFixture(t)
	st := f.st
	publish := []NetPeerTasks{{Peer: "src", Tasks: []NetTask{{ID: "t", Chat: true}}}}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	check(st.SetNetwork("broker", "self", nil))
	check(st.SetNetTasks(publish))
	page := SharedChatPage{State: "ready", Known: "v1", Parts: []SharedChatPart{{Key: "k1"}, {Key: "k2"}}}
	check(st.RecordSharedChatPage("broker", "self", "src", "t", "", page))
	delta := SharedChatPage{State: "ready", Start: 1, Previous: "k1", Known: "v2", Parts: []SharedChatPart{{Key: "revised"}}}
	check(st.RecordSharedChatPage("broker", "self", "src", "t", "", delta))
	got, err := st.CachedSharedChat("src", "t", "")
	check(err)
	if len(got.Parts) != 2 || got.Parts[1].Key != "revised" || got.Known != "v2" {
		t.Fatal(got)
	}
	// Emulate a saved tail from a client that kept Previous but omitted Before.
	legacy := SharedChatPage{State: "ready", Start: 2, Previous: "k2", Parts: []SharedChatPart{{Key: "k3"}}}
	raw, err := json.Marshal(legacy)
	check(err)
	_, err = st.db.Exec(`UPDATE shared_chat_pages SET page=? WHERE boundary=''`, raw)
	check(err)
	got, err = st.CachedSharedChat("src", "t", "")
	check(err)
	if got.Before != "2.k2" {
		t.Fatalf("cached boundary was lost: %+v", got)
	}
	suffix := SharedChatPage{State: "ready", Start: 3, Previous: "k3", Parts: []SharedChatPart{{Key: "k4"}}}
	check(st.RecordSharedChatPage("broker", "self", "src", "t", "", suffix))
	got, err = st.CachedSharedChat("src", "t", "")
	check(err)
	if got.Start != 2 || got.Before != "2.k2" || len(got.Parts) != 2 {
		t.Fatalf("merging a live suffix lost the cached boundary: %+v", got)
	}
	check(st.SetNetTasks(nil))
	check(st.RecordSharedChatPage("broker", "self", "src", "t", "", page))
	got, err = st.CachedSharedChat("src", "t", "")
	check(err)
	if got.State != "missing" {
		t.Fatal("withdrawn grant exposed stale page")
	}
	check(st.SetNetTasks(publish))
	check(st.RecordSharedChatPage("broker", "self", "src", "t", "", page))
	check(st.SetNetwork("broker", "replacement", nil))
	got, err = st.CachedSharedChat("src", "t", "")
	check(err)
	if got.State != "missing" {
		t.Fatal("changed identity retained old grant")
	}
}

func TestRetainedChatAfterPublicationExpires(t *testing.T) {
	f := newTaskFixture(t)
	st := f.st
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	peers := []NetPeer{{ID: "reader", Age: 0}, {ID: "other", Age: 0}}
	check(st.SetNetwork("broker", "source", peers))
	id := f.start(t, "retained", "codex", "Previously opened")
	tasks, err := st.SharedTasks(time.Now().Add(-time.Hour))
	check(err)
	check(st.RecordSharedTaskEdits("broker", tasks))
	read := func(peer string) string {
		p, err := st.ReadSharedChat("broker", peer, id, "", "", "")
		check(err)
		return p.State
	}
	if read("reader") != "ready" {
		t.Fatal("first authorized read")
	}
	check(st.RecordSharedTaskEdits("broker", nil))
	if read("reader") != "ready" || read("other") != "unavailable" {
		t.Fatal("aged publication leaked or lost access")
	}
	if _, err := st.db.Exec(`UPDATE tasks SET hidden_at=? WHERE id=?`, now(), id); err != nil {
		t.Fatal(err)
	}
	if read("reader") != "unavailable" {
		t.Fatal("hidden transcript remained readable")
	}

	check(st.SetNetTasks([]NetPeerTasks{{Peer: "reader", Name: "Source", Tasks: []NetTask{{ID: "saved", Project: "Game", Chat: true, ChatWrite: true}}}}))
	check(st.RecordSharedChatPage("broker", "source", "reader", "saved", "", SharedChatPage{State: "ready", Retained: true, Known: "v1"}))
	check(st.SetNetTasks(nil))
	// Reading many older pages may evict old history. The retained tail
	// must still open when the source goes away.
	_, err = st.db.Exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<515)
 INSERT INTO shared_chat_pages SELECT 'broker','reader','saved',CAST(i AS TEXT),'{}' FROM n`)
	check(err)
	check(st.RecordSharedChatPage("broker", "source", "reader", "saved", "older", SharedChatPage{State: "ready", Retained: true}))
	reopened, err := Open(f.path)
	check(err)
	defer reopened.Close()
	got, err := reopened.CachedSharedChat("reader", "saved", "")
	check(err)
	window, err := reopened.WindowView("Game", "")
	check(err)
	if got.Known != "v1" || len(window.Shared) != 1 || window.Shared[0].Tasks[0].ChatWrite {
		t.Fatal("retained read-only listing did not survive restart")
	}
	check(reopened.RecordSharedChatPage("broker", "source", "reader", "saved", "", SharedChatPage{State: "unavailable"}))
	got, err = reopened.CachedSharedChat("reader", "saved", "")
	check(err)
	window, err = reopened.WindowView("Game", "")
	check(err)
	if got.State != "missing" || len(window.Shared) != 0 {
		t.Fatal("revoked copy survived")
	}
}

func TestPreparedTranscriptKeepsAccessAndCanonicalPages(t *testing.T) {
	f := newTaskFixture(t)
	st := f.st
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	check(st.SetNetwork("broker", "source", []NetPeer{{ID: "reader", Age: 0}, {ID: "other", Age: 0}}))
	id := f.start(t, "warm-archive", "codex", "Opening")
	r := f.launch(t, id, "019a0000-0000-7000-8000-000000000001")
	for i := 0; i < 140; i++ {
		check(st.AppendTaskRunItem(r.ID, "text", "commentary", strconv.Itoa(i), ""))
	}
	f.dispose(t, r, DispositionReport, "Verified")
	_, err := st.FinishTaskRun(r.ID, cleanExit)
	check(err)
	_, err = st.db.Exec(`INSERT INTO task_owner_notes(id,task_id,op_id,text,state,created_at) VALUES('prepared-note',?,'prepared-note','owner note','delivered',?)`, id, now())
	check(err)
	ctx := context.Background()
	prepared, err := st.PreparePublishedTranscript(ctx, id)
	check(err)
	if !prepared {
		t.Fatal("no prepared pages")
	}
	prepared, err = st.PreparePublishedTranscript(ctx, id)
	check(err)
	if prepared {
		t.Fatal("rebuilt unchanged transcript")
	}
	var grants int
	check(st.db.QueryRow(`SELECT COUNT(*) FROM shared_chat_readers`).Scan(&grants))
	if grants != 0 {
		t.Fatal("preparation created a reader grant")
	}
	denied, err := st.ReadSharedChat("broker", "other", id, "", "", "")
	check(err)
	if denied.State != "unavailable" {
		t.Fatal("preparation granted access to an unpublished task")
	}
	tasks, err := st.SharedTasks(time.Now().Add(-time.Hour))
	check(err)
	check(st.RecordSharedTaskEdits("broker", tasks))
	feed, err := st.taskFeed(id, true)
	check(err)
	pos, err := st.feedPosition(id)
	check(err)
	parts := sharedChatParts(feed.Items)
	key := ""
	for {
		page, err := st.ReadSharedChat("broker", "reader", id, key, "", "")
		check(err)
		want := sharedChatPage(parts, key, pos.version(), "")
		want.Retained = true
		if !reflect.DeepEqual(page, want) {
			t.Fatalf("page differs for boundary %q", key)
		}
		if page.Before == "" {
			break
		}
		key = page.Before
	}
	var localCount int
	check(st.db.QueryRow(`SELECT count(*) FROM transcript_pages WHERE task=? AND kind='local'`, id).Scan(&localCount))
	if localCount == 0 || localCount > transcriptReadAhead {
		t.Fatalf("local page count %d", localCount)
	}
	check(st.RecordSharedTaskEdits("broker", nil))
	denied, err = st.ReadSharedChat("broker", "other", id, "", "", "")
	check(err)
	if denied.State != "unavailable" {
		t.Fatal("cache granted access after publication expired")
	}
}
