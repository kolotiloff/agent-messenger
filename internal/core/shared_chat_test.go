package core

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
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
