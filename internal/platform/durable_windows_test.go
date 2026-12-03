//go:build windows

package platform

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// Readers that keep opening the file (far more often than the client does)
// do not make a replace fail, and never see a missing or partial file.
func TestWindowsReplaceWhileReading(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "active-runs.json")
	if err := os.WriteFile(path, []byte("[]"), 0o600); err != nil {
		t.Fatal(err)
	}
	stop := make(chan struct{})
	var wg sync.WaitGroup
	readErrs := make(chan error, 1)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
				}
				raw, err := ReadFile(path)
				if err == nil && string(raw) != "[]" {
					err = os.ErrInvalid
				}
				time.Sleep(5 * time.Millisecond)
				if err != nil {
					select {
					case readErrs <- err:
					default:
					}
					return
				}
			}
		}()
	}
	for i := 0; i < 300; i++ {
		tmp := filepath.Join(dir, "next.tmp")
		if err := os.WriteFile(tmp, []byte("[]"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := ReplaceFile(tmp, path); err != nil {
			close(stop)
			wg.Wait()
			t.Fatalf("replace %d: %v", i, err)
		}
	}
	close(stop)
	wg.Wait()
	select {
	case err := <-readErrs:
		t.Fatalf("read: %v", err)
	default:
	}
}

// An unavailable registry must not appear empty while another process owns its
// replacement. A timed-out writer must leave its source available to the caller.
func TestWindowsFileAccessAcrossProcesses(t *testing.T) {
	const env = "KOTEL_TEST_LOCKED_FILE"
	if path := os.Getenv(env); path != "" {
		err := withFileAccess(path, func() error {
			fmt.Println("held")
			_, err := io.Copy(io.Discard, os.Stdin)
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
		return
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "registry.json")
	next := filepath.Join(dir, "next.tmp")
	if err := os.WriteFile(next, []byte("[]"), 0600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	child := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestWindowsFileAccessAcrossProcesses$")
	child.Env = append(os.Environ(), env+"="+path)
	in, err := child.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := child.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	child.Stderr = os.Stderr
	if err := child.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		in.Close()
		if err := child.Wait(); err != nil {
			t.Error(err)
		}
	}()
	if line, err := bufio.NewReader(out).ReadString('\n'); err != nil || line != "held\n" {
		t.Fatalf("lock handshake: %q, %v", line, err)
	}
	if _, err := ReadFile(path); !errors.Is(err, windows.ERROR_TIMEOUT) {
		t.Fatalf("read under replacement lock: %v", err)
	}
	if err := ReplaceFile(next, path); !errors.Is(err, windows.ERROR_TIMEOUT) {
		t.Fatalf("write under replacement lock: %v", err)
	}
	if err := in.Close(); err != nil {
		t.Fatal(err)
	}
	if err := ReplaceFile(next, path); err != nil {
		t.Fatal(err)
	}
	if data, err := ReadFile(path); err != nil || string(data) != "[]" {
		t.Fatalf("published file: %q, %v", data, err)
	}
}
