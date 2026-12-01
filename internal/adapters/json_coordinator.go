package adapters

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"

	"github.com/kolotiloff/agent-messenger/internal/platform"
)

func jsonCoordinatorLink(path, messenger, root, project string) (state, serverName string, err error) {
	raw, _, err := readJSONCoordinatorConfig(path)
	if err != nil {
		return LinkUnknown, "", err
	}
	state, _, servers, _, err := classifyJSONCoordinator(raw, messenger, root, project)
	if state == LinkConnected {
		serverName = CoordinatorServerName
		if _, legacy := servers[legacyCoordinatorName]; legacy {
			serverName = legacyCoordinatorName
		}
	}
	return state, serverName, err
}

func ensureJSONCoordinator(path, messenger, root, project string, newEntry map[string]json.RawMessage) error {
	if !filepath.IsAbs(path) || !filepath.IsAbs(messenger) {
		return errors.New("MCP config and messenger need absolute paths")
	}
	raw, mode, err := readJSONCoordinatorConfig(path)
	if err != nil {
		return err
	}
	state, top, servers, entry, err := classifyJSONCoordinator(raw, messenger, root, project)
	if err != nil {
		return err
	}
	if state != LinkMissing && state != LinkStale {
		return nil
	}
	if entry == nil {
		entry = newEntry
		entry["args"], _ = json.Marshal(CoordinatorArgs(root, project))
	}
	entry["command"], _ = json.Marshal(messenger)
	name := CoordinatorServerName
	if _, legacy := servers[legacyCoordinatorName]; legacy {
		name = legacyCoordinatorName
	}
	servers[name], _ = json.Marshal(entry)
	return writeJSONCoordinatorConfig(path, raw, mode, top, servers)
}

// RemoveJSONCoordinator removes only a project entry proven to start this coordinator.
func RemoveJSONCoordinator(path, messenger, root, project string) error {
	raw, mode, err := readJSONCoordinatorConfig(path)
	if err != nil {
		return err
	}
	state, top, servers, _, err := classifyJSONCoordinator(raw, messenger, root, project)
	if err != nil || (state != LinkConnected && state != LinkStale) {
		return err
	}
	delete(servers, CoordinatorServerName)
	delete(servers, legacyCoordinatorName) // The classifier rejects a collision.
	return writeJSONCoordinatorConfig(path, raw, mode, top, servers)
}

func writeJSONCoordinatorConfig(path string, raw []byte, mode os.FileMode, top, servers map[string]json.RawMessage) error {
	top["mcpServers"], _ = json.Marshal(servers)
	out, err := json.MarshalIndent(top, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".messenger-mcp-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err = tmp.Chmod(mode); err == nil {
		_, err = tmp.Write(append(out, '\n'))
	}
	if err == nil {
		err = tmp.Sync()
	}
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	// Do not overwrite an edit made while the new file was prepared.
	current, _, err := readJSONCoordinatorConfig(path)
	if err != nil {
		return err
	}
	if !bytes.Equal(current, raw) {
		return errors.New("MCP config changed during the operation; nothing was replaced")
	}
	return platform.ReplaceFile(tmp.Name(), path)
}

func readJSONCoordinatorConfig(path string) ([]byte, os.FileMode, error) {
	mode := os.FileMode(0o600)
	for _, name := range []string{filepath.Dir(path), path} {
		info, err := os.Lstat(name)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, mode, err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, mode, errors.New("MCP config path is a symlink")
		}
		if name == path {
			if !info.Mode().IsRegular() || info.Size() > 1<<20 {
				return nil, mode, errors.New("MCP config is not a regular file of at most 1 MB")
			}
			mode = info.Mode().Perm()
		} else if !info.IsDir() {
			return nil, mode, errors.New("MCP config parent is not a directory")
		}
	}
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, mode, nil
	}
	if err != nil {
		return nil, mode, err
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, (1<<20)+1))
	if err == nil && len(raw) > 1<<20 {
		err = errors.New("MCP config exceeds 1 MB")
	}
	return raw, mode, err
}

// Decode only the objects we edit, refusing duplicate keys instead of silently
// choosing one. Unknown values remain RawMessage, including large JSON numbers.
func mcpConfigObject(raw []byte) (map[string]json.RawMessage, error) {
	d := json.NewDecoder(bytes.NewReader(raw))
	token, err := d.Token()
	if err != nil || token != json.Delim('{') {
		return nil, errors.New("MCP settings need a JSON object")
	}
	result := map[string]json.RawMessage{}
	for d.More() {
		token, err := d.Token()
		if err != nil {
			return nil, err
		}
		key, ok := token.(string)
		if !ok {
			return nil, errors.New("MCP settings contain a non-string key")
		}
		if _, exists := result[key]; exists {
			return nil, fmt.Errorf("MCP settings contain duplicate key %q", key)
		}
		var value json.RawMessage
		if err := d.Decode(&value); err != nil {
			return nil, err
		}
		result[key] = value
	}
	if _, err := d.Token(); err != nil {
		return nil, err
	}
	if _, err := d.Token(); err != io.EOF {
		return nil, errors.New("MCP settings contain trailing data")
	}
	return result, nil
}

func classifyJSONCoordinator(raw []byte, messenger, root, project string) (state string, top, servers, entry map[string]json.RawMessage, err error) {
	state = LinkUnknown
	top, servers = map[string]json.RawMessage{}, map[string]json.RawMessage{}
	if raw != nil {
		top, err = mcpConfigObject(raw)
		if err != nil {
			return
		}
	}
	if value, ok := top["mcpServers"]; ok {
		servers, err = mcpConfigObject(value)
		if err != nil {
			return
		}
	}
	_, current := servers[CoordinatorServerName]
	_, legacy := servers[legacyCoordinatorName]
	name, err := configuredCoordinatorName(current, legacy)
	if err != nil {
		state = LinkOther
		return
	}
	value, ok := servers[name]
	if !ok {
		state = LinkMissing
		return
	}
	entry, err = mcpConfigObject(value)
	if err != nil {
		return
	}
	var server struct {
		Type      string   `json:"type"`
		Command   string   `json:"command"`
		Args      []string `json:"args"`
		URL       string   `json:"url"`
		ServerURL string   `json:"serverUrl"`
		HTTPURL   string   `json:"httpUrl"`
		Disabled  bool     `json:"disabled"`
		Enabled   *bool    `json:"enabled"`
	}
	if err = json.Unmarshal(value, &server); err != nil {
		return
	}
	if server.URL != "" || server.ServerURL != "" || server.HTTPURL != "" || (server.Type != "" && server.Type != "stdio") || server.Command == "" || !slices.Equal(server.Args, CoordinatorArgs(root, project)) {
		state = LinkOther
		return
	}
	if server.Disabled || (server.Enabled != nil && !*server.Enabled) {
		state = LinkOff
		return
	}
	if sameCoordinatorProgram(server.Command, messenger) {
		state = LinkConnected
	} else if managedCoordinatorProgram(server.Command, root) {
		state = LinkStale
	} else {
		state = LinkOther
	}
	return
}
