package adapters

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
)

// CursorProjectConfig is shared by the editor and CLI for this folder (T-162).
func CursorProjectConfig(folder string) string { return filepath.Join(folder, ".cursor", "mcp.json") }

// CursorCoordinatorLink only inspects the project entry. Cursor's separate
// approval/disabled-server lists remain under the owner's control.
func CursorCoordinatorLink(path, messenger, root, project string) (state, serverName string, err error) {
	return jsonCoordinatorLink(path, messenger, root, project, CoordinatorServerName, legacyCoordinatorName)
}

// EnsureCursorCoordinator changes only our server entry. Other JSON values
// survive; foreign, disabled, ambiguous and unreadable files stay byte-for-byte.
func EnsureCursorCoordinator(path, messenger, root, project string) error {
	// Forward the worker guard through the legacy CLI's environment interpolation.
	env, _ := json.Marshal(map[string]string{WorkerRunVariable: "${env:" + WorkerRunVariable + "}"})
	return ensureJSONCoordinator(path, messenger, root, project, map[string]json.RawMessage{
		"type": json.RawMessage(`"stdio"`),
		"env":  env,
	}, CoordinatorServerName, legacyCoordinatorName)
}

func RemoveCursorCoordinator(path, messenger, root, project string) error {
	return removeJSONCoordinator(path, messenger, root, project, CoordinatorServerName, legacyCoordinatorName)
}

// AntigravityProjectConfig is the MCP configuration shared by the app and CLI.
func AntigravityProjectConfig(folder string) string {
	return filepath.Join(folder, ".agents", "mcp_config.json")
}

func AntigravityCoordinatorLink(path, messenger, root, project string) (state, serverName string, err error) {
	return jsonCoordinatorLink(path, messenger, root, project, antigravityCoordinatorNames(project)...)
}

func EnsureAntigravityCoordinator(path, messenger, root, project string) error {
	return ensureJSONCoordinator(path, messenger, root, project, map[string]json.RawMessage{
		"tools": json.RawMessage(`{"tasks":{"eager":true},"wait":{"eager":true}}`),
	}, antigravityCoordinatorNames(project)...)
}

// RemoveAntigravityCoordinator removes the verified entry for this project.
func RemoveAntigravityCoordinator(path, messenger, root, project string) error {
	return removeJSONCoordinator(path, messenger, root, project, antigravityCoordinatorNames(project)...)
}

func antigravityCoordinatorNames(project string) []string {
	// Project keys may differ only by case or contain characters unsuitable
	// for a server name. Hash the immutable key to keep the namespaces distinct.
	digest := sha256.Sum256([]byte(project))
	return []string{
		fmt.Sprintf("%s-p-%x", CoordinatorServerName, digest[:12]),
		CoordinatorServerName + "-" + strings.ToLower(project),
		CoordinatorServerName,
		legacyCoordinatorName,
	}
}
