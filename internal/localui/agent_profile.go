package localui

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/supervisor"
)

const managedAgentProfileRoute = "/api/agent-profile"

func serveManagedAgentProfile(w http.ResponseWriter, r *http.Request, root string) {
	var input struct {
		Provider string `json:"provider"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF || !core.TaskProviders[input.Provider] {
		http.Error(w, "invalid agent profile request", http.StatusBadRequest)
		return
	}
	dir, err := supervisor.PrepareAgentProfile(root, input.Provider)
	if err != nil {
		http.Error(w, "agent profile unavailable", http.StatusServiceUnavailable)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "environment": dir})
}
