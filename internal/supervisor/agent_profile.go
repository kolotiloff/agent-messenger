package supervisor

import (
	"errors"
	"os"
	"path/filepath"

	"github.com/kolotiloff/agent-messenger/internal/core"
)

const cursorProfileMarker = ".kotel-cursor-history"

// PrepareAgentProfile creates a stable, private directory for future tasks.
func PrepareAgentProfile(root, provider string) (string, error) {
	if !filepath.IsAbs(root) || !core.TaskProviders[provider] {
		return "", core.ErrRejected
	}
	dir, err := core.CanonicalEnvironment(root)
	if err != nil {
		return "", err
	}
	for _, part := range []string{"agent-profiles", provider} {
		dir = filepath.Join(dir, part)
		if err := os.Mkdir(dir, 0700); err != nil && !errors.Is(err, os.ErrExist) {
			return "", err
		}
		info, err := os.Lstat(dir)
		if err != nil || !info.IsDir() {
			return "", core.ErrRejected
		}
	}
	if provider == "cursor" {
		marker, err := os.OpenFile(filepath.Join(dir, cursorProfileMarker), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err == nil {
			err = marker.Close()
		}
		if err != nil && !errors.Is(err, os.ErrExist) {
			return "", err
		}
	}
	return dir, nil
}

func hasSeparateCursorHistory(environment string) bool {
	if environment == "" {
		return false
	}
	info, err := os.Lstat(filepath.Join(environment, cursorProfileMarker))
	return err == nil && info.Mode().IsRegular()
}
