package main

import (
	"encoding/hex"
	"path/filepath"
	"strings"

	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/supervisor"
)

// T-209: an old window kept running in the tray after an update and the
// menu brought it back instead of the new version. A window started from an
// older installed version is stale: the new one closes it and opens itself.

// olderWindowProgram says whether the program file of a running window,
// other, is an installed version older than this one. A file that is not an
// installation's version, or a version this code cannot read, is not older.
func olderWindowProgram(other, own, ownVersion string) bool {
	other = strings.TrimSuffix(other, " (deleted)")
	if other == "" || filepath.Clean(other) == filepath.Clean(own) || supervisor.InstallPrefix(other) == "" {
		return false
	}
	installed := filepath.Base(filepath.Dir(other))
	if !buildinfo.IsRelease(installed) {
		// Linux names installed directories <version>-<program SHA-256>.
		if i := strings.LastIndexByte(installed, '-'); i >= 0 && len(installed[i+1:]) == 64 {
			if _, err := hex.DecodeString(installed[i+1:]); err == nil {
				installed = installed[:i]
			}
		}
	}
	return buildinfo.Older(installed, ownVersion)
}
