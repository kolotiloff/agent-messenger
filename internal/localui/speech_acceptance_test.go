//go:build linux || windows

package localui

import (
	"context"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/kolotiloff/agent-messenger/internal/speech"
)

// This opt-in check downloads publisher archives and exercises the actual
// target binary. The rest of the window uses fictional chat data.
func TestDesktopSpeechAcceptance(t *testing.T) {
	program := os.Getenv("KOTEL_SPEECH_BINARY")
	if program == "" {
		t.Skip("set KOTEL_SPEECH_BINARY to a native Kotel build")
	}
	program, err := filepath.Abs(program)
	if err != nil {
		t.Fatal(err)
	}
	parent := os.Getenv("KOTEL_SPEECH_TEST_ROOT")
	if parent == "" {
		t.Fatal("set KOTEL_SPEECH_TEST_ROOT to the acceptance data directory")
	}
	root, err := os.MkdirTemp(parent, "speech-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(root) })
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	manager := speech.New(ctx, root, program)
	if manager == nil {
		t.Fatalf("speech unavailable on %s/%s", runtime.GOOS, runtime.GOARCH)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	host := listener.Addr().String()
	server := &http.Server{Handler: newDesktopHandler(host, "speech-fixture", nil, nil, nil, Desktop{Speech: manager})}
	defer server.Close()
	go func() { _ = server.Serve(listener) }()
	cmd := exec.Command("node", filepath.Join("..", "..", "scripts", "check-window-speech.cjs"), "http://"+host+"/#speech-fixture")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
