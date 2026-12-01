package adapters

import (
	"encoding/json"
	"path/filepath"
)

// CursorProjectConfig is shared by the editor and CLI for this folder (T-162).
func CursorProjectConfig(folder string) string { return filepath.Join(folder, ".cursor", "mcp.json") }

// CursorCoordinatorLink only inspects the project entry. Cursor's separate
// approval/disabled-server lists remain under the owner's control.
func CursorCoordinatorLink(path, messenger, root, project string) (state, serverName string, err error) {
	return jsonCoordinatorLink(path, messenger, root, project)
}

// EnsureCursorCoordinator changes only our server entry. Other JSON values
// survive; foreign, disabled, ambiguous and unreadable files stay byte-for-byte.
func EnsureCursorCoordinator(path, messenger, root, project string) error {
	// Forward the worker guard through the legacy CLI's environment interpolation.
	env, _ := json.Marshal(map[string]string{WorkerRunVariable: "${env:" + WorkerRunVariable + "}"})
	return ensureJSONCoordinator(path, messenger, root, project, map[string]json.RawMessage{
		"type": json.RawMessage(`"stdio"`),
		"env":  env,
	})
}

// AntigravityProjectConfig is the MCP configuration shared by the app and CLI.
func AntigravityProjectConfig(folder string) string {
	return filepath.Join(folder, ".agents", "mcp_config.json")
}

func AntigravityCoordinatorLink(path, messenger, root, project string) (state, serverName string, err error) {
	return jsonCoordinatorLink(path, messenger, root, project)
}

func EnsureAntigravityCoordinator(path, messenger, root, project string) error {
	return ensureJSONCoordinator(path, messenger, root, project, map[string]json.RawMessage{})
}
