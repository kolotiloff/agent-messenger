package supervisor

import (
	"errors"
	"os"
	"path/filepath"

	"github.com/kolotiloff/agent-messenger/internal/core"
)

const cursorProfileMarker = ".kotel-cursor-history"
const managedAgentDefaults = "managed-agent-profiles-v1"

// initializeAgentProfiles only provisions defaults before a new queue is created.
func initializeAgentProfiles(root, queue string) error {
	if _, err := os.Lstat(queue); !errors.Is(err, os.ErrNotExist) {
		return err
	}
	for _, provider := range []string{"claude", "codex", "cursor"} {
		if _, err := PrepareAgentProfile(root, provider); err != nil {
			return err
		}
	}
	f, err := os.OpenFile(filepath.Join(root, managedAgentDefaults), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if errors.Is(err, os.ErrExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return f.Close()
}

// DefaultAgentEnvironment returns the managed default on a new installation.
// An empty value means the provider's own standard profile.
func DefaultAgentEnvironment(root, provider string) (string, error) {
	if provider == "antigravity" {
		return "", nil
	}
	if !core.TaskProviders[provider] {
		return "", core.ErrRejected
	}
	info, err := os.Lstat(filepath.Join(root, managedAgentDefaults))
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", core.ErrRejected
	}
	root, err = core.CanonicalEnvironment(root)
	if err != nil {
		return "", err
	}
	dir := filepath.Join(root, "agent-profiles", provider)
	canonical, err := core.CanonicalEnvironment(dir)
	if err != nil {
		return "", err
	}
	if canonical != dir || (provider == "cursor" && !hasSeparateCursorHistory(dir)) {
		return "", core.ErrRejected
	}
	return dir, nil
}

// PrepareAgentProfile creates a stable, private directory for future tasks.
func PrepareAgentProfile(root, provider string) (string, error) {
	if !filepath.IsAbs(root) || !core.TaskProviders[provider] || provider == "antigravity" {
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
