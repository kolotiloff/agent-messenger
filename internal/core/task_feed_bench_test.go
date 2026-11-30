package core

import (
	"fmt"
	"testing"
	"time"
)

// BenchmarkTranscriptNotes isolates history assembly from SQLite and rendering.
func BenchmarkTranscriptNotes(b *testing.B) {
	for _, size := range []int{100, 10000, 100000} {
		b.Run(fmt.Sprint(size), func(b *testing.B) {
			items := make([]FeedItem, size)
			var notes []FeedItem
			base := time.Unix(1, 0).UTC()
			for i := range items {
				items[i].At = base.Add(time.Duration(i) * time.Second).Format(time.RFC3339Nano)
				if i%100 == 0 {
					notes = append(notes, FeedItem{At: items[i].At})
				}
			}
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if n := len(mergeByTime(items, notes)); n != len(items)+len(notes) {
					b.Fatal(n)
				}
			}
		})
	}
}
