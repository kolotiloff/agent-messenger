package platform

import "testing"

func TestWindowsTaskBootChanged(t *testing.T) {
	for _, tt := range []struct {
		stored, current string
		changed         bool
	}{
		{"bootid:98", "bootid:100", true},
		{"bootid:100", "bootid:100", false},
		{"bootid:101", "bootid:100", false},
		{"bootid:98", "shutdown:99", false},
		{"shutdown:98", "bootid:100", false},
		{"shutdown:98", "shutdown:100", false},
		{"bootid:unknown", "bootid:100", false},
		{"", "bootid:100", false},
	} {
		if got := windowsTaskBootChanged(tt.stored, tt.current); got != tt.changed {
			t.Errorf("windowsTaskBootChanged(%q, %q) = %v, want %v", tt.stored, tt.current, got, tt.changed)
		}
	}
}
