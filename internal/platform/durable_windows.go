//go:build windows

package platform

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"golang.org/x/sys/windows"
)

// While another process or goroutine has the file open (for example to read
// it), Windows refuses to replace or open it for a moment. Such a refusal is
// definite: the file was not changed. ReplaceFile and ReadFile try again for
// up to this long before they report the error.
const busyWait = 2 * time.Second

func busy(err error) bool {
	return errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_ACCESS_DENIED) ||
		errors.Is(err, windows.ERROR_LOCK_VIOLATION)
}

// A mutex survives a rename of the destination and is shared by all Kotel
// processes using it. Resolve the containing directory, since the destination
// itself need not exist yet. The OS releases ownership if a process dies.
func withFileAccess(path string, access func() error) error {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	dir, err := filepath.EvalSymlinks(filepath.Dir(absolute))
	if err != nil {
		return err
	}
	key := strings.ToUpper(filepath.Join(dir, filepath.Base(absolute)))
	name, err := windows.UTF16PtrFromString(fmt.Sprintf(`Global\Kotel.DurableFile.%x`, sha256.Sum256([]byte(key))))
	if err != nil {
		return err
	}
	mutex, err := windows.CreateMutex(nil, false, name)
	if err != nil && !errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return fmt.Errorf("open file-access mutex: %w", err)
	}
	defer windows.CloseHandle(mutex)
	// Win32 mutex ownership belongs to an OS thread.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	result, err := windows.WaitForSingleObject(mutex, uint32(busyWait.Milliseconds()))
	if err != nil {
		return err
	}
	switch result {
	case windows.WAIT_OBJECT_0, windows.WAIT_ABANDONED:
		defer windows.ReleaseMutex(mutex)
		return access()
	case uint32(windows.WAIT_TIMEOUT):
		return fmt.Errorf("waiting for access to %s: %w", path, windows.ERROR_TIMEOUT)
	default:
		return fmt.Errorf("unexpected file-access wait result %d", result)
	}
}

// ReplaceFile renames a fully written temporary file over path. The rename
// is written through to disk before it returns, which is what SyncDir does on
// Unix.
func ReplaceFile(tmp, path string) error {
	from, err := windows.UTF16PtrFromString(tmp)
	if err != nil {
		return err
	}
	to, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	deadline := time.Now().Add(busyWait)
	for {
		err := withFileAccess(path, func() error {
			return windows.MoveFileEx(from, to, windows.MOVEFILE_REPLACE_EXISTING|windows.MOVEFILE_WRITE_THROUGH)
		})
		if err == nil || !busy(err) || time.Now().After(deadline) {
			return err
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// ReadFile reads a file that ReplaceFile may be replacing at the same time.
func ReadFile(path string) ([]byte, error) {
	start := time.Now()
	deadline := start.Add(busyWait)
	// A lookup racing MoveFileEx can briefly miss an existing directory
	// entry. Confirm absence before a caller treats the file as uncreated.
	missingDeadline := start.Add(100 * time.Millisecond)
	for {
		var raw []byte
		err := withFileAccess(path, func() error {
			var readErr error
			raw, readErr = os.ReadFile(path)
			return readErr
		})
		if errors.Is(err, windows.ERROR_FILE_NOT_FOUND) && time.Now().Before(missingDeadline) {
			time.Sleep(10 * time.Millisecond)
			continue
		}
		if err == nil || !busy(err) || time.Now().After(deadline) {
			return raw, err
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// SyncDir has nothing to do on Windows: a folder cannot be flushed, and
// ReplaceFile already wrote the rename through.
func SyncDir(string) error { return nil }
