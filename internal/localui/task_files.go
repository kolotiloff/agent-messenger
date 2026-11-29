package localui

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/supervisor"
)

const taskFileRoute = "/api/task-file"

func serveTaskFile(w http.ResponseWriter, r *http.Request, call caller, root string) {
	var input struct {
		Task   string `json:"task"`
		Path   string `json:"path"`
		Action string `json:"action"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF || input.Task == "" || len(input.Task) > 128 ||
		input.Path == "" || len(input.Path) > 4096 || strings.ContainsAny(input.Path, "\x00\r\n") ||
		(input.Action != "preview" && input.Action != "download" && input.Action != "reveal" && input.Action != "edit") {
		http.Error(w, "invalid file action", http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	// Preview windows can use the registered local copy while an older client
	// owns the running tasks. This path never starts or changes that client.
	if buildinfo.LocalDesktopPreview == "1" && root != "" {
		executor, local, remote, err := core.TaskFileLocation(ctx, root, input.Task)
		if err == nil && (remote || input.Action == "preview") {
			view, err := supervisor.ReadTaskFileForProject(ctx, executor, local, remote, input.Path, input.Action)
			if err != nil {
				http.Error(w, "file unavailable", http.StatusNotFound)
				return
			}
			writeJSON(w, view)
			return
		}
	}
	response, err := call(ctx, control.Request{Cmd: "task-file", MessageID: input.Task, Workspace: input.Path, Action: input.Action})
	if err != nil {
		http.Error(w, "local client unavailable", http.StatusServiceUnavailable)
		return
	}
	if !response.OK {
		if response.Error == "неизвестная команда" {
			http.Error(w, "client_outdated", http.StatusBadGateway)
			return
		}
		http.Error(w, "file unavailable", http.StatusNotFound)
		return
	}
	writeRaw(w, response.Overview)
}

const taskFileStatusRoute = "/api/task-file-status"

func serveTaskFileStatus(w http.ResponseWriter, r *http.Request, root string) {
	var input struct {
		Task  string   `json:"task"`
		Paths []string `json:"paths"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF || input.Task == "" ||
		len(input.Task) > 128 || len(input.Paths) == 0 || len(input.Paths) > 32 {
		http.Error(w, "invalid file status request", http.StatusBadRequest)
		return
	}
	if root == "" {
		http.Error(w, "project registry unavailable", http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	executor, local, remote, err := core.TaskFileLocation(ctx, root, input.Task)
	if err != nil {
		http.Error(w, "project folder unavailable", http.StatusNotFound)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "missing": supervisor.MissingTaskFiles(executor, local, remote, input.Paths)})
}
