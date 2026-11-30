//go:build windows || linux

package main

import (
    "context"
    "io"
    "os"
    "testing"
    "time"
)

func TestCaptionWindowScreenshot(t *testing.T) {
    home := os.Getenv("KOTEL_CAPTION_HOME")
    if home == "" { t.Skip("desktop screenshot fixture") }
    ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
    defer cancel()
    showWindow(ctx, cancel, home, windowPage{address: "http://127.0.0.1:8172"}, io.Discard)
}
