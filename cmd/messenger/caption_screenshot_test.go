//go:build windows || linux

package main

import (
	"context"
	"os"
	"time"
)

// The Windows WebView dependency initializes COM on the initial OS thread.
func init() {
	home := os.Getenv("KOTEL_CAPTION_HOME")
	if home == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	showWindow(ctx, cancel, home, windowPage{address: "http://127.0.0.1:8172"}, os.Stderr)
	cancel()
	os.Exit(0)
}
