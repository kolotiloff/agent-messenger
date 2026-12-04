// Package localui exposes selected local reads and explicit queue actions.
// Explicit diagnostics execute only the selected CLI's qualified status
// commands. The UI never opens model sessions or proxies arbitrary commands.
package localui

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/control"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/diagnostics"
	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
	"github.com/kolotiloff/agent-messenger/internal/supervisor"
	"github.com/kolotiloff/agent-messenger/internal/updatefeed"
)

//go:embed assets/*
var assets embed.FS

// AppIcon is the program's icon (the Mac app's drawing) as SVG, for the
// Linux application menu.
func AppIcon() []byte {
	data, _ := assets.ReadFile("assets/icon.svg")
	return data
}

type caller func(context.Context, control.Request) (control.Response, error)

// Run binds only IPv4 loopback, with a fresh capability for each invocation.
// The URL is private. The caller must not publish or log it to a shared service.
func Run(ctx context.Context, root string, port int, out io.Writer) error {
	return RunDesktop(ctx, root, port, out, nil, nil)
}

// RunDesktop serves the native desktop window. Updates and the client
// restart are enabled only by the desktop launcher, never by a browser UI.
func RunDesktop(ctx context.Context, root string, port int, out io.Writer, channel *updatefeed.Channel, restart Restarter) error {
	return RunWindow(ctx, root, port, out, Desktop{Channel: channel, Restart: restart})
}

// RunWindow serves the window with what its launcher enables.
func RunWindow(ctx context.Context, root string, port int, out io.Writer, desktop Desktop) error {
	if port < 0 || port > 65535 {
		return errors.New("ui port must be 0..65535")
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return err
	}
	token := hex.EncodeToString(secret)
	ln, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return err
	}
	defer ln.Close()
	host := ln.Addr().String()
	call := func(ctx context.Context, r control.Request) (control.Response, error) {
		return control.CallContext(ctx, root, r)
	}
	desktop.setupRoot = root
	h := newDesktopHandler(host, token, call, func(ctx context.Context) any {
		r := diagnostics.CollectDesktop(ctx, root)
		// Only selected installation/profile paths reach this authenticated local
		// setup UI; never credentials, session IDs or the database inspection.
		type candidate struct {
			Provider    string `json:"provider"`
			Name        string `json:"name"`
			State       string `json:"state"`
			CLI         string `json:"cli,omitempty"`
			Environment string `json:"environment,omitempty"`
		}
		list := []candidate{}
		for _, a := range r.Agents {
			profile, err := supervisor.DefaultAgentEnvironment(root, a.Provider)
			if err != nil {
				list = append(list, candidate{Provider: a.Provider, Name: a.Name, State: "profile_unavailable"})
				continue
			}
			list = append(list, candidate{a.Provider, a.Name, a.CLI.State, a.CLI.Path, profile})
		}
		return struct {
			OS        string      `json:"os"`
			CheckedAt string      `json:"checked_at"`
			Agents    []candidate `json:"agents"`
		}{r.OS, r.CheckedAt, list}
	}, diagnostics.CheckCLI, desktop)
	srv := &http.Server{Handler: h, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 20 * time.Second, MaxHeaderBytes: 8192, ErrorLog: log.New(io.Discard, "", 0)}
	stop := context.AfterFunc(ctx, func() { _ = srv.Close() })
	defer stop()
	if _, err := fmt.Fprintf(out, "http://%s/#%s\n", host, token); err != nil {
		return err
	}
	err = srv.Serve(ln)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func newHandler(host, token string, call caller, discover func(context.Context) any) http.Handler {
	return newHandlerWithUpdates(host, token, call, discover, nil)
}

func newHandlerWithUpdates(host, token string, call caller, discover func(context.Context) any, channel *updatefeed.Channel) http.Handler {
	return newHandlerWithChecks(host, token, call, discover, channel, diagnostics.CheckCLI, nil)
}

func newHandlerWithChecks(host, token string, call caller, discover func(context.Context) any, channel *updatefeed.Channel, checker cliChecker, restart Restarter) http.Handler {
	return newDesktopHandler(host, token, call, discover, checker, Desktop{Channel: channel, Restart: restart})
}

func newDesktopHandler(host, token string, call caller, discover func(context.Context) any, checker cliChecker, desktop Desktop) http.Handler {
	channel, restart, self := desktop.Channel, desktop.Restart, desktop.SelfUpdate
	setup := &agentSetup{root: desktop.setupRoot}
	busy := make(chan struct{}, 1)
	restarting := make(chan struct{}, 1)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		policy := "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' blob:; media-src blob:; base-uri 'none'; form-action 'none'"
		switch r.URL.Path {
		case "/":
			policy += "; frame-src 'self'; frame-ancestors 'none'"
		case "/task-pane":
			w.Header().Set("X-Frame-Options", "SAMEORIGIN")
			policy += "; frame-src http://" + host + "/html-preview; frame-ancestors 'self'"
		case "/html-preview":
			w.Header().Set("X-Frame-Options", "SAMEORIGIN")
			policy = "frame-ancestors 'self'"
		default:
			policy += "; frame-ancestors 'none'"
		}
		w.Header().Set("Content-Security-Policy", policy)
		if r.Host != host {
			http.Error(w, "invalid host", http.StatusForbidden)
			return
		}
		if origin := r.Header.Get("Origin"); origin != "" && origin != "http://"+host {
			http.Error(w, "invalid origin", http.StatusForbidden)
			return
		}
		if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" && !startPageNavigation(r) {
			http.Error(w, "cross-site request refused", http.StatusForbidden)
			return
		}
		mutation := r.URL.Path == "/api/enqueue" || r.URL.Path == "/api/pause" || r.URL.Path == "/api/resume" || r.URL.Path == "/api/outbox/ack" || r.URL.Path == "/api/check-cli" || r.URL.Path == "/api/setup-claude" || r.URL.Path == "/api/setup-codex" || r.URL.Path == "/api/authorize-setup" || r.URL.Path == "/api/restart-client" || r.URL.Path == "/api/pick" || r.URL.Path == "/api/agent-login" || r.URL.Path == "/api/agent-logout" || r.URL.Path == "/api/agent-install" || r.URL.Path == "/api/agent-find" || r.URL.Path == "/api/agent-setup-finish" || r.URL.Path == "/api/agent-page" || r.URL.Path == "/api/agent-uninstall" || r.URL.Path == "/api/agent-trust" || r.URL.Path == taskFileRoute || r.URL.Path == taskFileStatusRoute || r.URL.Path == managedAgentProfileRoute || taskMutation(r.URL.Path) ||
			r.URL.Path == "/api/update-check" || r.URL.Path == speechAudioRoute || (r.URL.Path == speechRoute && r.Method != http.MethodGet) ||
			((r.URL.Path == "/api/self-update" || r.URL.Path == machineOrderRoute || r.URL.Path == sleepModeRoute || r.URL.Path == onboardingRoute) && r.Method != http.MethodGet)
		method := http.MethodGet
		if mutation {
			method = http.MethodPost
		}
		if r.Method != method {
			w.Header().Set("Allow", method)
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			files := map[string]string{
				"/": "index.html", "/task-pane": "index.html", "/app.js": "app.js", "/i18n.js": "i18n.js", "/app.css": "app.css", "/design-v1.css": "design-v1.css", "/icon.svg": "icon.svg",
				"/conversation-speech.js": "conversation-speech.js", "/file-viewer.js": "file-viewer.js", "/file-viewer.css": "file-viewer.css",
				"/html-preview":      "html-preview.html",
				"/activity-mark.png": "activity-mark.png",
				"/fonts/Inter.woff2": "fonts/Inter.woff2", "/fonts/SourceSans3.woff2": "fonts/SourceSans3.woff2",
			}
			name, ok := files[r.URL.Path]
			if !ok {
				http.NotFound(w, r)
				return
			}
			data, err := assets.ReadFile("assets/" + name)
			if err != nil {
				http.Error(w, "asset unavailable", 500)
				return
			}
			switch {
			case strings.HasSuffix(name, ".css"):
				w.Header().Set("Content-Type", "text/css; charset=utf-8")
			case strings.HasSuffix(name, ".js"):
				w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			case strings.HasSuffix(name, ".svg"):
				w.Header().Set("Content-Type", "image/svg+xml")
			case strings.HasSuffix(name, ".png"):
				w.Header().Set("Content-Type", "image/png")
			case strings.HasSuffix(name, ".woff2"):
				w.Header().Set("Content-Type", "font/woff2")
			default:
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				// Enable the task layout for the ordinary window. The separate
				// fixture server adds its own token, which never belongs here.
				data = []byte(strings.Replace(string(data), `id="am-concept"`, `id="am-concept" class="am-task-sidebar-preview"`, 1))
				if desktop.Speech != nil && (name == "index.html") {
					data = []byte(strings.Replace(string(data), `<script src="/app.js"`, `<script src="/conversation-speech.js" defer></script><script src="/app.js"`, 1))
				}
			}
			_, _ = w.Write(data)
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "access denied", http.StatusUnauthorized)
			return
		}
		if r.URL.Path == speechRoute || r.URL.Path == speechAudioRoute {
			serveSpeech(w, r, desktop.Speech, "http://"+host)
			return
		}
		if r.URL.Path == taskFileStatusRoute {
			serveTaskFileStatus(w, r, desktop.setupRoot)
			return
		}
		if r.URL.Path == managedAgentProfileRoute {
			serveManagedAgentProfile(w, r, desktop.setupRoot)
			return
		}
		if r.URL.Path == taskFileRoute {
			serveTaskFile(w, r, call, desktop.setupRoot)
			return
		}
		if r.Method == http.MethodGet && r.URL.Path == "/api/model-catalog" {
			provider := r.URL.Query().Get("provider")
			if !core.TaskProviders[provider] {
				http.Error(w, "unknown agent", http.StatusBadRequest)
				return
			}
			writeJSON(w, map[string]any{"models": modelcatalog.Selections(provider), "limit": core.MaxAgentModels})
			return
		}
		if r.URL.Path == "/api/update-progress" {
			// How much of an update has downloaded, for the update icon.
			out := map[string]any{"ok": true, "downloading": false}
			if channel != nil {
				if p, ok := channel.Progress(); ok {
					out = map[string]any{"ok": true, "downloading": true, "version": p.Version, "done": p.Done, "total": p.Total}
				}
			}
			writeJSON(w, out)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/updates/") {
			if channel == nil {
				http.NotFound(w, r)
				return
			}
			channel.ServeHTTP(w, r)
			return
		}
		deadline := 3 * time.Second
		if r.URL.Path == "/api/agent-login" || r.URL.Path == "/api/agent-logout" || r.URL.Path == "/api/agent-trust" || r.URL.Path == "/api/agent-install" || r.URL.Path == "/api/agent-find" {
			deadline = 5 * time.Second
		}
		if r.URL.Path == "/api/codex-composer-commands" {
			deadline = 12 * time.Second
		}
		if r.URL.Path == "/api/check-cli" {
			deadline = 20 * time.Second
		}
		if r.URL.Path == "/api/update-check" {
			deadline = 20 * time.Second
		}
		if r.URL.Path == "/api/server-action" {
			// Joining or checking a server goes over the network.
			deadline = 22 * time.Second
		}
		if r.URL.Path == "/api/setup-codex" {
			// Starting app-server and creating a thread takes a few RPC rounds.
			deadline = 100 * time.Second
		}
		if r.URL.Path == "/api/self-update" {
			if r.Method == http.MethodGet {
				if self == nil || self.Updater == nil {
					http.NotFound(w, r)
					return
				}
				writeJSON(w, selfUpdateStatus(self))
				return
			}
			deadline = selfUpdateDeadline
		}
		if r.URL.Path == "/api/coordinator-connect" || r.URL.Path == "/api/coordinator-remove" {
			// One `claude mcp add` run, bounded at 30 s by the client.
			// Codex only writes a file and returns inside the same wait.
			deadline = 45 * time.Second
		}
		if r.URL.Path == "/api/restart-client" {
			// Waits for the old client to exit and the new one to confirm.
			deadline = 45 * time.Second
		}
		if r.URL.Path == "/api/pick" {
			// The owner chooses in the system's own dialog.
			deadline = pickerDeadline
		}
		if r.URL.Path == "/api/shared-task-chat" || (r.URL.Path == "/api/server" && r.URL.Query().Get("team") == "1") {
			deadline = 18 * time.Second
		}
		if r.URL.Path == "/api/shared-task-note" {
			deadline = 11 * time.Second
		}
		if r.URL.Path == "/api/window-changes" {
			deadline = 15 * time.Second
		}
		if r.URL.Path == "/api/usage-export" {
			deadline = 20 * time.Second
		}
		// A long route must still be able to write its answer.
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(deadline + 3*time.Second))
		ctx, cancel := context.WithTimeout(r.Context(), deadline)
		defer cancel()
		if mutation {
			// A key alone is not enough for a browser mutation: require the exact
			// origin and a JSON envelope, with bounded size and no extra fields.
			if r.Header.Get("Origin") != "http://"+host {
				http.Error(w, "origin required", 403)
				return
			}
			media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if err != nil || media != "application/json" {
				http.Error(w, "JSON required", 415)
				return
			}
			limit := int64(64 << 10)
			if r.URL.Path == "/api/task-start" || r.URL.Path == "/api/task-answer" || r.URL.Path == "/api/task-note" || r.URL.Path == "/api/shared-task-note" {
				// Include task text, escaping and base64 attachment overhead.
				limit = 512 << 10
			}
			if r.URL.Path == "/api/feedback" {
				// A remark may carry a picture (T-135).
				limit = 3 << 20
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
			decoder := json.NewDecoder(r.Body)
			decoder.DisallowUnknownFields()
			if r.URL.Path == "/api/update-check" {
				serveUpdateCheck(w, r.WithContext(ctx), decoder, desktop.updateCheckChannel())
				return
			}
			if r.URL.Path == sleepModeRoute || r.URL.Path == onboardingRoute {
				serveWindowPreference(w, r.WithContext(ctx), desktop.setupRoot, call, decoder)
				return
			}
			if r.URL.Path == machineOrderRoute {
				serveMachineOrder(w, r, desktop.setupRoot, decoder)
				return
			}
			if r.URL.Path == "/api/check-cli" {
				serveCLICheck(w, r.WithContext(ctx), decoder, checker, busy)
				return
			}
			if r.URL.Path == "/api/self-update" {
				serveSelfUpdate(w, r.WithContext(ctx), decoder, self)
				return
			}
			if r.URL.Path == "/api/pick" {
				servePick(w, r.WithContext(ctx), decoder, pickFunc)
				return
			}
			if r.URL.Path == "/api/agent-login" || r.URL.Path == "/api/agent-logout" {
				serveAgentLogin(w, decoder, r.URL.Path == "/api/agent-logout")
				return
			}
			if r.URL.Path == "/api/agent-page" {
				serveAgentPage(w, decoder)
				return
			}
			if r.URL.Path == "/api/agent-uninstall" {
				setup.uninstall(w, decoder)
				return
			}
			if r.URL.Path == "/api/agent-install" || r.URL.Path == "/api/agent-find" || r.URL.Path == "/api/agent-setup-finish" {
				setup.serve(w, r.WithContext(ctx), decoder, call, r.URL.Path == "/api/agent-setup-finish")
				return
			}
			if r.URL.Path == "/api/agent-trust" {
				serveAgentTrust(w, r.WithContext(ctx), decoder, call)
				return
			}
			if r.URL.Path == "/api/restart-client" {
				serveRestart(w, r.WithContext(ctx), decoder, call, restart, restarting)
				return
			}
			var req control.Request
			if taskMutation(r.URL.Path) {
				var ok bool
				if req, ok = decodeTaskMutation(r.URL.Path, decoder); !ok {
					http.Error(w, "invalid request", 400)
					return
				}
				if decoder.Decode(new(any)) != io.EOF {
					http.Error(w, "one JSON object required", 400)
					return
				}
				response, err := call(ctx, req)
				if err != nil {
					w.Header().Set("Content-Type", "application/json; charset=utf-8")
					w.WriteHeader(http.StatusServiceUnavailable)
					writeJSON(w, map[string]any{"ok": false, "state": "unconfirmed"})
					return
				}
				if !response.OK && req.Provider == "antigravity" && (req.Cmd == "agent-register" || req.Cmd == "agent-set") &&
					response.Error == "rejected: unsupported agent" {
					w.WriteHeader(http.StatusConflict)
					writeJSON(w, map[string]any{"ok": false, "state": "agent_client_outdated"})
					return
				}
				if !response.OK && response.Error == "неизвестная команда" {
					// The running client is older than this window.
					w.Header().Set("Content-Type", "application/json; charset=utf-8")
					w.WriteHeader(http.StatusBadGateway)
					writeJSON(w, map[string]any{"ok": false, "state": "client_outdated"})
					return
				}
				if !response.OK {
					// Task errors are plain rule messages; they carry no secrets.
					w.Header().Set("Content-Type", "application/json; charset=utf-8")
					w.WriteHeader(http.StatusConflict)
					writeJSON(w, map[string]any{"ok": false, "state": "rejected", "detail": response.Error})
					return
				}
				if len(response.Overview) > 0 {
					writeJSON(w, map[string]any{"ok": true, "action": req.Cmd, "result": response.Overview})
					return
				}
				writeJSON(w, map[string]any{"ok": true, "action": req.Cmd})
				return
			}
			if r.URL.Path == "/api/authorize-setup" {
				var input struct {
					Alias        string `json:"alias"`
					Confirmation string `json:"confirmation"`
				}
				if err := decoder.Decode(&input); err != nil || strings.TrimSpace(input.Alias) == "" || len(input.Alias) > 128 || input.Confirmation != "allow-model-calls" {
					http.Error(w, "explicit test-session authorization required", 400)
					return
				}
				req = control.Request{Cmd: "authorize-setup", Alias: input.Alias, Confirmation: input.Confirmation}
			} else if r.URL.Path == "/api/setup-claude" {
				var input struct {
					ID          string `json:"id"`
					Alias       string `json:"alias"`
					CLI         string `json:"cli"`
					Environment string `json:"environment"`
				}
				if err := decoder.Decode(&input); err != nil || !core.ValidSetupID(input.ID) || strings.TrimSpace(input.Alias) == "" || len(input.Alias) > 128 || !filepath.IsAbs(input.CLI) || !filepath.IsAbs(input.Environment) || len(input.CLI) > 4096 || len(input.Environment) > 4096 {
					http.Error(w, "invalid new session", 400)
					return
				}
				req = control.Request{Cmd: "setup-new-claude", ConversationID: input.ID, Alias: input.Alias, CLI: input.CLI, Environment: input.Environment}
			} else if r.URL.Path == "/api/setup-codex" {
				var input struct {
					Alias        string `json:"alias"`
					CLI          string `json:"cli"`
					Environment  string `json:"environment"`
					Confirmation string `json:"confirmation"`
				}
				if err := decoder.Decode(&input); err != nil || strings.TrimSpace(input.Alias) == "" || len(input.Alias) > 128 || !filepath.IsAbs(input.CLI) || !filepath.IsAbs(input.Environment) || len(input.CLI) > 4096 || len(input.Environment) > 4096 || input.Confirmation != "allow-model-calls" {
					http.Error(w, "invalid Codex session", 400)
					return
				}
				req = control.Request{Cmd: "setup-codex", Alias: input.Alias, CLI: input.CLI, Environment: input.Environment, Confirmation: input.Confirmation}
			} else if r.URL.Path == "/api/enqueue" {
				var envelope struct {
					ID    string `json:"message_id"`
					Alias string `json:"alias"`
					Text  string `json:"text"`
				}
				if err := decoder.Decode(&envelope); err != nil {
					http.Error(w, "invalid message", 400)
					return
				}
				if !core.ValidUIMessageID(envelope.ID) || strings.TrimSpace(envelope.Alias) == "" || len(envelope.Alias) > 4096 || strings.TrimSpace(envelope.Text) == "" || len(envelope.Text) > 16000 {
					http.Error(w, "invalid message", 400)
					return
				}
				req = control.Request{Cmd: "ui-prepare", MessageID: envelope.ID, Alias: envelope.Alias, Text: envelope.Text, Sender: "local-user"}
			} else if r.URL.Path == "/api/outbox/ack" {
				var envelope struct {
					ID string `json:"message_id"`
				}
				if err := decoder.Decode(&envelope); err != nil || !core.ValidUIMessageID(envelope.ID) {
					http.Error(w, "invalid acknowledgment", 400)
					return
				}
				req = control.Request{Cmd: "ui-ack", MessageID: envelope.ID}
			} else {
				var envelope *struct{}
				if err := decoder.Decode(&envelope); err != nil || envelope == nil {
					http.Error(w, "invalid command", 400)
					return
				}
				req.Cmd = strings.TrimPrefix(r.URL.Path, "/api/")
			}
			if decoder.Decode(new(any)) != io.EOF {
				http.Error(w, "one JSON object required", 400)
				return
			}
			response, err := call(ctx, req)
			if req.Cmd == "setup-codex" && err == nil && !response.OK {
				// Setup errors carry no secrets: no config values, server names or tokens.
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusConflict)
				writeJSON(w, map[string]any{"ok": false, "state": "rejected", "detail": response.Error})
				return
			}
			if (req.Cmd == "setup-new-claude" || req.Cmd == "authorize-setup") && err == nil && !response.OK {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusConflict)
				writeJSON(w, map[string]any{"ok": false, "state": "rejected"})
				return
			}
			if req.Cmd == "ui-prepare" && err == nil && response.OK {
				req = control.Request{Cmd: "ui-submit", MessageID: req.MessageID}
				response, err = call(ctx, req)
			}
			if err != nil || !response.OK || (req.Cmd == "ui-submit" && response.Created == nil) {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusServiceUnavailable)
				writeJSON(w, map[string]any{"ok": false, "state": "unconfirmed", "message_id": req.MessageID})
				return
			}
			// This ACK proves queue persistence only, never provider success.
			if req.Cmd == "ui-submit" {
				writeJSON(w, map[string]any{"ok": true, "message_id": req.MessageID, "created": *response.Created})
				return
			}
			if req.Cmd == "setup-codex" {
				writeJSON(w, map[string]any{"ok": true, "action": req.Cmd, "alias": req.Alias})
				return
			}
			if req.Cmd == "setup-new-claude" {
				writeJSON(w, map[string]any{"ok": true, "action": req.Cmd, "id": req.ConversationID, "alias": req.Alias})
				return
			}
			writeJSON(w, map[string]any{"ok": true, "action": req.Cmd})
			return
		}
		if r.URL.Path == machineOrderRoute {
			serveMachineOrder(w, r, desktop.setupRoot, nil)
			return
		}
		if r.URL.Path == "/api/agent-setup-status" {
			writeJSON(w, setup.list())
			return
		}
		if r.URL.Path == "/api/discovery" {
			writeJSON(w, discover(ctx))
			return
		}
		if r.URL.Path == "/api/client-info" {
			writeJSON(w, clientInfo(ctx, call, restart))
			return
		}
		if r.URL.Path == sleepModeRoute || r.URL.Path == onboardingRoute {
			serveWindowPreference(w, r.WithContext(ctx), desktop.setupRoot, call, nil)
			return
		}
		req := control.Request{}
		switch r.URL.Path {
		case "/api/outbox":
			req.Cmd = "ui-outbox"
		case "/api/status":
			req.Cmd = "status"
		case "/api/overview":
			req.Cmd = "overview"
		case "/api/server":
			req.Cmd, req.Action = "server", "status"
			if r.URL.Query().Get("team") == "1" {
				req.Action = "team-status"
			}
		case "/api/project-activity":
			req.Cmd, req.Project = "project-activity", r.URL.Query().Get("project")
			req.Action, req.Provider = r.URL.Query().Get("history"), r.URL.Query().Get("agent")
			if !core.ValidProjectName(req.Project) || (req.Action != "" && req.Action != "1") || !validTaskHistoryFilter(req.Provider, "") {
				http.Error(w, "invalid project", http.StatusBadRequest)
				return
			}
		case "/api/window-changes":
			q := r.URL.Query()
			req.Cmd, req.Alias, req.MessageID = "window-changes", q.Get("project"), q.Get("task")
			req.Before, req.Confirmation = q.Get("window"), q.Get("feed")
			if (req.Alias != "" && !core.ValidProjectName(req.Alias)) || len(req.MessageID) > 128 || len(req.Before) > 64 || len(req.Confirmation) > 32 {
				http.Error(w, "invalid window position", 400)
				return
			}
		case "/api/window", "/api/task-history":
			req.Cmd = "window-view"
			q := r.URL.Query()
			req.Alias, req.Provider, req.Text = q.Get("project"), q.Get("agent"), q.Get("computer")
			req.Confirmation = q.Get("history_version")
			if r.URL.Path == "/api/task-history" {
				req.Cmd, req.Before = "task-history", q.Get("before")
				if !core.ValidProjectName(req.Alias) || req.Before == "" || len(req.Before) > 128 {
					http.Error(w, "invalid history position", 400)
					return
				}
			}
			if len(req.Alias) > 256 || len(req.Confirmation) > 64 || !validTaskHistoryFilter(req.Provider, req.Text) {
				http.Error(w, "invalid task list filter", 400)
				return
			}
		case "/api/usage-stats":
			req.Cmd = "usage-stats"
			req.Project = r.URL.Query().Get("project")
			req.Projects = r.URL.Query()["projects"]
			if !core.ValidUsageProjects(req.Project, req.Projects, true) {
				http.Error(w, "invalid project", http.StatusBadRequest)
				return
			}
			req.Alias = r.URL.Query().Get("period")
			if req.Alias != "day" && req.Alias != "week" && req.Alias != "month" {
				http.Error(w, "invalid period", 400)
				return
			}
			// The computer the statistics are for: '' for the whole
			// network, "local" or a peer's ID (T-076).
			req.Text = r.URL.Query().Get("computer")
			if len(req.Text) > 64 || strings.ContainsAny(req.Text, "\x00\r\n") {
				http.Error(w, "invalid computer", 400)
				return
			}
			// One agent and one model (T-201).
			req.Provider = r.URL.Query().Get("agent")
			if req.Provider != "" && !core.TaskProviders[req.Provider] {
				http.Error(w, "invalid agent", 400)
				return
			}
			req.Model = r.URL.Query().Get("model")
			if len(req.Model) > 128 || strings.ContainsAny(req.Model, "\x00\r\n") {
				http.Error(w, "invalid model", 400)
				return
			}
		case "/api/task-image":
			req.Cmd = "task-image"
			req.MessageID = r.URL.Query().Get("id")
			if req.MessageID == "" || len(req.MessageID) > 256 || len(req.MessageID) > 64 && !strings.HasPrefix(req.MessageID, core.WindowAttachmentImagePrefix) {
				http.Error(w, "invalid picture", 400)
				return
			}
		case "/api/shared-task-chat", "/api/shared-task-chat-cache":
			q := r.URL.Query()
			req.Cmd, req.Computer, req.MessageID = "shared-task-chat", q.Get("peer"), q.Get("task")
			if q.Get("watch") == "1" {
				req.Action = "watch"
			}
			if r.URL.Path == "/api/shared-task-chat-cache" {
				req.Cmd = "shared-task-chat-cache"
			}
			req.Before, req.Confirmation, req.Text = q.Get("before"), q.Get("known"), q.Get("after")
			if req.Computer == "" || len(req.Computer) > 80 || req.MessageID == "" || len(req.MessageID) > 80 ||
				len(req.Before) > 64 || len(req.Confirmation) > 32 || len(req.Text) > 64 ||
				(req.Before != "" && (req.Confirmation != "" || req.Text != "")) {
				http.Error(w, "invalid chat page", 400)
				return
			}
		case "/api/task":
			req.Cmd = "task-feed"
			req.MessageID = r.URL.Query().Get("id")
			if r.URL.Query().Has("cursor") {
				req.Action, req.Before = "delta", r.URL.Query().Get("cursor")
			}
			if r.URL.Query().Get("history") == "1" {
				req.Action = "history"
				req.Before = r.URL.Query().Get("before")
				req.Confirmation = r.URL.Query().Get("version")
			}
			if req.MessageID == "" || len(req.MessageID) > 128 || len(req.Before) > 512 || len(req.Confirmation) > 32 {
				http.Error(w, "invalid task", 400)
				return
			}
		case "/api/timeline":
			req.Cmd = "timeline"
			req.Alias = r.URL.Query().Get("alias")
			req.Before = r.URL.Query().Get("before")
			req.Limit = 50
			if v := r.URL.Query().Get("limit"); v != "" {
				n, err := strconv.Atoi(v)
				if err != nil {
					http.Error(w, "invalid limit", 400)
					return
				}
				req.Limit = n
			}
			if strings.TrimSpace(req.Alias) == "" || len(req.Alias) > 4096 || len(req.Before) > 4096 || req.Limit < 1 || req.Limit > 100 {
				http.Error(w, "invalid page", 400)
				return
			}
		default:
			http.NotFound(w, r)
			return
		}
		preview := buildinfo.LocalDesktopPreview == "1" && desktop.setupRoot != ""
		if preview && req.Cmd == "task-image" && strings.HasPrefix(req.MessageID, core.WindowAttachmentImagePrefix) {
			kind, data, err := core.PreviewWindowAttachmentImage(ctx, desktop.setupRoot, req.MessageID)
			if err == nil {
				w.Header().Set("Content-Type", kind)
				_, _ = w.Write(data)
				return
			}
		}
		response, err := call(ctx, req)
		if err != nil {
			http.Error(w, "client_unavailable: local client unavailable or request rejected", http.StatusServiceUnavailable)
			return
		}
		if !response.OK {
			// Only the kind of failure is shown; the client's own detail
			// may name private paths.
			kind := "client_rejected"
			if response.Error == "неизвестная команда" {
				kind = "client_outdated"
			}
			http.Error(w, kind+": the local client did not answer this request", http.StatusBadGateway)
			return
		}
		switch req.Cmd {
		case "ui-outbox":
			writeRaw(w, response.Outbox)
		case "status":
			if response.Status == nil {
				http.Error(w, "missing status", 502)
				return
			}
			status := *response.Status
			status.Detail = ""
			writeJSON(w, status)
		case "task-feed":
			raw := response.Overview
			if preview {
				raw = previewAttachmentFeed(ctx, desktop.setupRoot, req.MessageID, raw)
			}
			writeRaw(w, raw)
		case "overview", "window-view", "project-activity", "shared-task-chat-cache", "shared-task-chat", "task-history", "window-changes", "server", "usage-stats":
			writeRaw(w, response.Overview)
		case "timeline":
			writeRaw(w, response.Timeline)
		case "task-image":
			writeImage(w, response.Overview)
		}
	})
}

func previewAttachmentFeed(ctx context.Context, root, task string, raw json.RawMessage) json.RawMessage {
	var feed core.TaskFeed
	if json.Unmarshal(raw, &feed) != nil || feed.Task.ID != task || len(feed.Items) == 0 {
		return raw
	}
	if err := core.PreviewWindowAttachments(ctx, root, &feed); err != nil {
		return raw
	}
	var items []json.RawMessage
	var envelope map[string]json.RawMessage
	if json.Unmarshal(raw, &envelope) != nil || json.Unmarshal(envelope["items"], &items) != nil {
		return raw
	}
	changed := false
	for i, item := range feed.Items {
		if len(item.Attachments) == 0 {
			continue
		}
		var fields map[string]json.RawMessage
		if json.Unmarshal(items[i], &fields) != nil || fields == nil || fields["attachments"] != nil {
			continue
		}
		fields["attachments"], _ = json.Marshal(item.Attachments)
		items[i], _ = json.Marshal(fields)
		changed = true
	}
	if !changed {
		return raw
	}
	envelope["items"], _ = json.Marshal(items)
	result, err := json.Marshal(envelope)
	if err != nil {
		return raw
	}
	return result
}

// writeImage serves a worker's picture (T-175) as itself, only when it is
// one of the accepted picture types.
func writeImage(w http.ResponseWriter, raw json.RawMessage) {
	var img struct {
		Type string `json:"type"`
		Data []byte `json:"data"`
	}
	if json.Unmarshal(raw, &img) != nil || !core.WindowImageType(img.Type) || len(img.Data) == 0 {
		http.Error(w, "invalid picture", 502)
		return
	}
	w.Header().Set("Content-Type", img.Type)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	_, _ = w.Write(img.Data)
}

func writeRaw(w http.ResponseWriter, raw json.RawMessage) {
	if len(raw) == 0 || !json.Valid(raw) {
		http.Error(w, "invalid client response", 502)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(raw)
}

func writeJSON(w http.ResponseWriter, value any) {
	raw, err := json.Marshal(value)
	if err != nil {
		http.Error(w, "invalid response", 500)
		return
	}
	writeRaw(w, raw)
}

// serverActions are the window's server settings actions.
var serverActions = map[string]bool{"team-create": true, "team-join": true, "team-policy": true, "team-paired-policy": true, "team-decide": true, "team-rename-network": true, "team-paired-leave": true, "team-leave": true, "enable": true, "disable": true, "invite": true, "revoke": true, "connect": true, "check": true, "disconnect": true, "accept": true, "log_share": true, "auto_update": true, "net_full_access": true, "rename": true, "update": true, "update-watch": true, "cancel-update": true}

func taskMutation(path string) bool {
	switch path {
	case "/api/task-note-delete", "/api/task-note-steer", "/api/usage-export", "/api/task-metadata", "/api/task-metadata-status", "/api/task-metadata-submit", "/api/task-metadata-notices", "/api/task-metadata-ack":
		return true
	case "/api/codex-composer-commands", "/api/codex-account-limits", "/api/project-create", "/api/project-folder", "/api/task-start", "/api/task-answer", "/api/task-note", "/api/shared-task-note", "/api/agent-set", "/api/agent-models", "/api/agent-access", "/api/agent-pause", "/api/agent-remove", "/api/task-cancel", "/api/task-hide", "/api/task-rename", "/api/task-archive", "/api/task-hide-history", "/api/server-action", "/api/coordinator-connect", "/api/coordinator-remove", "/api/project-rules", "/api/project-title", "/api/project-remove", "/api/feedback", "/api/feedback-export", "/api/feedback-clear":
		return true
	}
	return false
}

// decodeTaskMutation reads one window action of the task model. The client
// re-checks every rule; this only bounds the input.
func validTaskHistoryFilter(agent, computer string) bool {
	return (agent == "" || core.TaskProviders[agent]) && len(computer) <= 64 && !strings.ContainsAny(computer, "\x00\r\n")
}

func decodeTaskMutation(path string, decoder *json.Decoder) (control.Request, bool) {
	switch path {
	case "/api/shared-task-note":
		var note core.SharedNote
		if decoder.Decode(&note) != nil || !note.Valid() || note.Peer == "" || len(note.Peer) > 64 {
			return control.Request{}, false
		}
		return control.Request{Cmd: "shared-task-note", Computer: note.Peer, MessageID: note.Task, Confirmation: note.ID, Text: note.Text}, true
	case "/api/codex-composer-commands":
		var input *struct {
			Project string `json:"project"`
			Model   string `json:"model"`
		}
		if decoder.Decode(&input) != nil || input == nil ||
			(input.Project == "") != (input.Model == "") || (input.Project != "" && !core.ValidProjectName(input.Project)) {
			return control.Request{}, false
		}
		if _, _, err := modelcatalog.Resolve("codex", input.Model); err != nil {
			return control.Request{}, false
		}
		return control.Request{Cmd: "codex-composer-commands", Project: input.Project, Model: input.Model}, true
	case "/api/codex-account-limits":
		var input struct{}
		if err := decoder.Decode(&input); err != nil {
			return control.Request{}, false
		}
		return control.Request{Cmd: "codex-account-limits"}, true
	case "/api/usage-export":
		var in struct {
			Project  string   `json:"project"`
			Projects []string `json:"projects"`
			Period   string   `json:"period"`
			Computer string   `json:"computer"`
			Agent    string   `json:"agent"`
			Model    string   `json:"model"`
		}
		if decoder.Decode(&in) != nil || !core.ValidUsageProjects(in.Project, in.Projects, false) || !validTaskHistoryFilter(in.Agent, in.Computer) ||
			(in.Period != "day" && in.Period != "week" && in.Period != "month") || len(in.Model) > 128 || strings.ContainsAny(in.Model, "\x00\r\n") {
			return control.Request{}, false
		}
		return control.Request{Cmd: "usage-export", Project: in.Project, Projects: in.Projects, Alias: in.Period, Text: in.Computer, Provider: in.Agent, Model: in.Model}, true
	case "/api/project-create", "/api/project-folder":
		var in struct {
			Name   string `json:"name"`
			Folder string `json:"folder"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Name) || !filepath.IsAbs(in.Folder) || len(in.Folder) > 4096 {
			return control.Request{}, false
		}
		cmd := strings.TrimPrefix(path, "/api/")
		return control.Request{Cmd: cmd, Alias: in.Name, Workspace: in.Folder}, true
	case "/api/project-rules":
		var in struct {
			Name  string `json:"name"`
			Rules string `json:"rules"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Name) || len(in.Rules) > 4*core.MaxWorkerRules {
			return control.Request{}, false
		}
		return control.Request{Cmd: "project-rules", Alias: in.Name, Text: in.Rules}, true
	case "/api/project-title":
		var in struct {
			Name  string `json:"name"`
			Title string `json:"title"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Name) || len(in.Title) > 1024 {
			return control.Request{}, false
		}
		return control.Request{Cmd: "project-title", Alias: in.Name, Text: in.Title}, true
	case "/api/project-remove":
		var in struct {
			Name string `json:"name"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Name) {
			return control.Request{}, false
		}
		return control.Request{Cmd: "project-remove", Alias: in.Name}, true
	case "/api/coordinator-connect", "/api/coordinator-remove":
		var in struct {
			Project string `json:"project"`
			Agent   string `json:"agent,omitempty"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Project) {
			return control.Request{}, false
		}
		if in.Agent == "" && path == "/api/coordinator-connect" {
			in.Agent = "claude"
		}
		if in.Agent != "claude" && in.Agent != "codex" && in.Agent != "cursor" && in.Agent != "antigravity" {
			return control.Request{}, false
		}
		return control.Request{Cmd: strings.TrimPrefix(path, "/api/"), Alias: in.Project, Provider: in.Agent}, true
	case "/api/task-start":
		var in struct {
			Attachments []core.TaskAttachment `json:"attachments"`
			Access      string                `json:"access"`
			Project     string                `json:"project"`
			Computer    string                `json:"computer"`
			Agent       string                `json:"agent"`
			Model       string                `json:"model"`
			OpID        string                `json:"op_id"`
			Text        string                `json:"text"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Project) || !core.TaskProviders[in.Agent] ||
			!validTaskHistoryFilter(in.Agent, in.Computer) || !core.ValidTaskModel(in.Model) || !core.ValidTaskAccess(in.Access) ||
			in.OpID == "" || len(in.OpID) > 128 || strings.TrimSpace(in.Text) == "" || len(in.Text) > 4*core.MaxTaskText {
			return control.Request{}, false
		}
		cmd := "task-owner-start"
		if in.Access != "" {
			cmd = "task-owner-start-with-access"
		}
		if len(in.Attachments) != 0 {
			cmd = "task-owner-start-with-attachments"
		}
		return control.Request{Cmd: cmd, Access: in.Access, Project: in.Project, Computer: in.Computer, Provider: in.Agent, Model: in.Model, Confirmation: in.OpID, Text: in.Text, Attachments: in.Attachments}, true
	case "/api/task-note-delete", "/api/task-note-steer":
		var in struct {
			Task string `json:"task"`
			Note string `json:"note"`
		}
		if decoder.Decode(&in) != nil || in.Task == "" || len(in.Task) > 128 || in.Note == "" || len(in.Note) > 128 {
			return control.Request{}, false
		}
		cmd := "task-owner-delete-note"
		if path == "/api/task-note-steer" {
			cmd = "task-owner-steer-note"
		}
		return control.Request{Cmd: cmd, MessageID: in.Task, Confirmation: in.Note}, true
	case "/api/task-answer", "/api/task-note":
		var in struct {
			Model       string                `json:"model,omitempty"`
			Access      string                `json:"access,omitempty"`
			Task        string                `json:"task"`
			Question    string                `json:"question,omitempty"`
			OpID        string                `json:"op_id"`
			Text        string                `json:"text"`
			Attachments []core.TaskAttachment `json:"attachments,omitempty"`
		}
		answer := path == "/api/task-answer"
		if decoder.Decode(&in) != nil || in.Task == "" || len(in.Task) > 128 ||
			answer != (in.Question != "") || len(in.Question) > 128 ||
			in.OpID == "" || len(in.OpID) > 128 || strings.TrimSpace(in.Text) == "" || len(in.Text) > 4*core.MaxTaskText {
			return control.Request{}, false
		}
		options := core.TaskContinuation{Model: in.Model, Access: in.Access}
		if !options.Valid() || (answer && options != (core.TaskContinuation{})) {
			return control.Request{}, false
		}
		cmd := "task-owner-note"
		if answer {
			cmd = "task-owner-answer"
		}
		if len(in.Attachments) != 0 {
			cmd = "task-owner-message-with-attachments"
		}
		if options != (core.TaskContinuation{}) {
			cmd = "task-owner-continue-with-settings"
		}
		return control.Request{Cmd: cmd, Model: in.Model, Access: in.Access, MessageID: in.Task, ConversationID: in.Question, Confirmation: in.OpID, Text: in.Text, Attachments: in.Attachments}, true
	case "/api/server-action":
		var in struct {
			PreviousName string `json:"previous_name,omitempty"`
			Source       string `json:"source,omitempty"`
			Revision     string `json:"revision,omitempty"`
			Project      string `json:"project,omitempty"`
			Action       string `json:"action,omitempty"`
			Cursor       string `json:"cursor,omitempty"`
			RequestID    string `json:"request_id,omitempty"`
			Broker       string `json:"broker,omitempty"`
			Scope        string `json:"scope,omitempty"`
			Port         int    `json:"port,omitempty"`
			Address      string `json:"address,omitempty"`
			Public       string `json:"public_address,omitempty"`
			Device       string `json:"device,omitempty"`
			Code         string `json:"code,omitempty"`
			Name         string `json:"name,omitempty"`
			On           bool   `json:"on,omitempty"`
		}
		if decoder.Decode(&in) != nil || !serverActions[in.Action] || len(in.PreviousName) > 256 || len(in.Source) > 64 || len(in.Revision) > 128 || len(in.Project) > 256 || len(in.Cursor) > 64 || len(in.RequestID) > 80 || len(in.Broker) > 80 || len(in.Scope) > 16 || in.Port < 0 || in.Port > 65535 || len(in.Address) > 255 || len(in.Public) > 255 || len(in.Device) > 64 || len(in.Code) > 2048 || len(in.Name) > 256 {
			return control.Request{}, false
		}
		action := in.Action
		in.Action = ""
		payload, _ := json.Marshal(in)
		return control.Request{Cmd: "server", Action: action, Text: string(payload)}, true
	case "/api/task-cancel":
		var in struct {
			Task string `json:"task"`
		}
		if decoder.Decode(&in) != nil || in.Task == "" || len(in.Task) > 128 {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-cancel", MessageID: in.Task}, true
	case "/api/feedback":
		var in struct {
			Project   string `json:"project"`
			Text      string `json:"text"`
			Image     string `json:"image"`
			ImageType string `json:"image_type"`
		}
		if decoder.Decode(&in) != nil || len(in.Project) > 256 || len(in.Text) > 4*core.MaxFeedbackText || len(in.Image) > 3<<20 || len(in.ImageType) > 32 {
			return control.Request{}, false
		}
		return control.Request{Cmd: "feedback-add", Alias: in.Project, Text: in.Text, Action: in.ImageType, Data: in.Image}, true
	case "/api/feedback-export":
		if decoder.Decode(&struct{}{}) != nil {
			return control.Request{}, false
		}
		return control.Request{Cmd: "feedback-export"}, true
	case "/api/feedback-clear":
		if decoder.Decode(&struct{}{}) != nil {
			return control.Request{}, false
		}
		return control.Request{Cmd: "feedback-clear"}, true
	case "/api/task-hide-history":
		var in struct {
			Project  string `json:"project"`
			Agent    string `json:"agent"`
			Computer string `json:"computer"`
		}
		if decoder.Decode(&in) != nil || !core.ValidProjectName(in.Project) || !validTaskHistoryFilter(in.Agent, in.Computer) {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-hide-history", Alias: in.Project, Provider: in.Agent, Text: in.Computer}, true
	case "/api/task-metadata", "/api/task-metadata-submit":
		var in core.TaskEdit
		if decoder.Decode(&in) != nil || (in.Action != "rename" && in.Action != "archive" && in.Action != "restore") ||
			len(in.ID) > 80 || len(in.Peer) > 80 || len(in.Task) > 80 || in.Version < 0 || len(in.FinishedAt) > 40 ||
			len(in.Previous) > 4*core.MaxTaskTitle || len(in.Title) > 4*core.MaxTaskTitle {
			return control.Request{}, false
		}
		return control.Request{Cmd: strings.TrimPrefix(path, "/api/"), TaskEdit: &in}, true
	case "/api/task-metadata-status":
		var in struct{ ID string }
		if decoder.Decode(&in) != nil || len(in.ID) == 0 || len(in.ID) > 80 {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-metadata-status", MessageID: in.ID}, true
	case "/api/task-metadata-notices":
		var in *struct{}
		if decoder.Decode(&in) != nil || in == nil {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-metadata-notices"}, true
	case "/api/task-metadata-ack":
		var in struct{ ID, State string }
		if decoder.Decode(&in) != nil || len(in.ID) == 0 || len(in.ID) > 80 ||
			(in.State != "committed" && in.State != "refused" && in.State != "unknown") {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-metadata-ack", MessageID: in.ID, Action: in.State}, true
	case "/api/task-rename":
		var in struct{ Task, Previous, Title string }
		if decoder.Decode(&in) != nil || in.Task == "" || len(in.Task) > 128 || len(in.Previous) > 4*core.MaxTaskTitle || len(in.Title) > 4*core.MaxTaskTitle {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-rename", MessageID: in.Task, Alias: in.Previous, Text: in.Title}, true
	case "/api/task-archive":
		var in struct {
			Task, Action string
			Version      int64
		}
		if decoder.Decode(&in) != nil || in.Task == "" || len(in.Task) > 128 || in.Version < 0 {
			return control.Request{}, false
		}
		if in.Action != "archive" && in.Action != "restore" && in.Action != "remove" {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-archive", MessageID: in.Task, Action: in.Action, ArchiveVersion: in.Version}, true
	case "/api/task-hide":
		var in struct {
			Peer string `json:"peer"`
			Task string `json:"task"`
		}
		if decoder.Decode(&in) != nil || in.Task == "" || len(in.Peer) > 128 || len(in.Task) > 128 {
			return control.Request{}, false
		}
		return control.Request{Cmd: "task-hide", Alias: in.Peer, MessageID: in.Task}, true
	case "/api/agent-set":
		var in struct {
			Provider    string  `json:"provider"`
			CLI         string  `json:"cli"`
			Environment *string `json:"environment"`
		}
		if decoder.Decode(&in) != nil || !core.TaskProviders[in.Provider] || !filepath.IsAbs(in.CLI) || len(in.CLI) > 4096 {
			return control.Request{}, false
		}
		if in.Environment == nil {
			return control.Request{Cmd: "agent-register", Provider: in.Provider, CLI: in.CLI}, true
		}
		env := *in.Environment
		if len(env) > 4096 || (env != "" && !filepath.IsAbs(env)) {
			return control.Request{}, false
		}
		return control.Request{Cmd: "agent-set", Provider: in.Provider, CLI: in.CLI, Environment: env}, true
	case "/api/agent-remove":
		var in struct {
			Provider string `json:"provider"`
		}
		if decoder.Decode(&in) != nil || !core.TaskProviders[in.Provider] {
			return control.Request{}, false
		}
		return control.Request{Cmd: "agent-remove", Provider: in.Provider}, true
	case "/api/agent-access":
		var in struct {
			Provider string `json:"provider"`
			On       *bool  `json:"on"`
		}
		// "all" is the one switch for every agent of this computer (T-056).
		if decoder.Decode(&in) != nil || (!core.TaskProviders[in.Provider] && in.Provider != "all") || in.On == nil {
			return control.Request{}, false
		}
		text := "0"
		if *in.On {
			text = "1"
		}
		return control.Request{Cmd: "agent-access", Provider: in.Provider, Text: text}, true
	case "/api/agent-pause":
		var in struct {
			Provider string `json:"provider"`
			Paused   *bool  `json:"paused"`
		}
		if decoder.Decode(&in) != nil || !core.TaskProviders[in.Provider] || in.Paused == nil {
			return control.Request{}, false
		}
		text := "0"
		if *in.Paused {
			text = "1"
		}
		return control.Request{Cmd: "agent-pause", Provider: in.Provider, Text: text}, true
	case "/api/agent-models":
		var in struct {
			Provider string   `json:"provider"`
			Models   []string `json:"models"`
		}
		if decoder.Decode(&in) != nil || !core.TaskProviders[in.Provider] || len(in.Models) > core.MaxAgentModels {
			return control.Request{}, false
		}
		for _, m := range in.Models {
			if strings.ContainsAny(m, "\n\r") || !core.ValidTaskModel(strings.TrimSpace(m)) {
				return control.Request{}, false
			}
		}
		return control.Request{Cmd: "agent-models", Provider: in.Provider, Text: strings.Join(in.Models, "\n")}, true
	}
	return control.Request{}, false
}

// startPageNavigation is the browser opening the start page from the
// forwarding file of "messenger open" (a file:// page, so the browser calls
// it cross-site). The start page holds no data and the key stays in the
// address fragment, which is never sent; every API call still needs the same
// origin and the key.
func startPageNavigation(r *http.Request) bool {
	return r.Method == http.MethodGet && r.URL.Path == "/" && r.URL.RawQuery == "" &&
		r.Header.Get("Sec-Fetch-Mode") == "navigate" && r.Header.Get("Sec-Fetch-Dest") == "document"
}
