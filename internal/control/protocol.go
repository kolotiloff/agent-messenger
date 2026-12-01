// Package control is the local command API. A future window uses this socket
// and does not launch CLI processes itself.
package control

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

const SocketName = "control.sock"

// MaxRequestBytes bounds one request line. The largest legitimate request
// carries one message text (at most 256 KiB in the broker); the rest is
// small fields, so 4 MiB leaves ample room for JSON escaping.
const MaxRequestBytes = 4 << 20

type Request struct {
	Attachments  []core.TaskAttachment `json:"attachments,omitempty"`
	Access       string                `json:"access,omitempty"`
	TaskEdit     *core.TaskEdit        `json:"task_edit,omitempty"`
	Cmd          string                `json:"cmd"`
	Alias        string                `json:"alias,omitempty"`
	MessageID    string                `json:"message_id,omitempty"`
	Sender       string                `json:"sender,omitempty"`
	Text         string                `json:"text,omitempty"`
	Action       string                `json:"action,omitempty"`
	Confirmation string                `json:"confirmation,omitempty"`
	Provider     string                `json:"provider,omitempty"`
	Project      string                `json:"project,omitempty"`
	Projects     []string              `json:"projects,omitempty"`
	Computer     string                `json:"computer,omitempty"`
	// Model selects the worker model or limits statistics to one model.
	Model          string `json:"model,omitempty"`
	Environment    string `json:"environment,omitempty"`
	ConversationID string `json:"conversation_id,omitempty"`
	CLI            string `json:"cli,omitempty"`
	Workspace      string `json:"workspace,omitempty"`
	Limit          int    `json:"limit,omitempty"`
	Before         string `json:"before,omitempty"`
	AfterEvent     int64  `json:"after_event,omitempty"`
	ArchiveVersion int64  `json:"archive_version,omitempty"`
	// Data is a base64 picture attached to a remark (T-135).
	Data string `json:"data,omitempty"`
}

type Status struct {
	SessionLaunch  bool     `json:"session_launch,omitempty"`
	LaunchSession  string   `json:"launch_session,omitempty"`
	LaunchSessions []string `json:"launch_sessions,omitempty"`
	SessionSetup   bool     `json:"session_setup,omitempty"`
	StreamState    string   `json:"stream_state,omitempty"`
	Paused         bool     `json:"paused"`
	CLILaunch      string   `json:"cli_launch"`
	Broker         string   `json:"broker"`
	Held           int      `json:"held_sessions"`
	Queued         int      `json:"queued"`
	Supervisor     int      `json:"supervisor_pid"`
	Detail         string   `json:"detail,omitempty"`
	TasksEnabled   bool     `json:"tasks_enabled,omitempty"`
	// Version is the client build; clients before preview.27 leave it empty.
	Version string `json:"version,omitempty"`
	// Sandbox names the marker of an agent's sandbox the client was started
	// in (T-129); its workers inherit that sandbox.
	Sandbox        string `json:"sandbox,omitempty"`
	ProjectStorage string `json:"project_storage,omitempty"`
}

type StopResult struct {
	State  string `json:"state"`
	Signal string `json:"signal"`
	Note   string `json:"note"`
}

type Response struct {
	Outbox   json.RawMessage `json:"outbox,omitempty"`
	OK       bool            `json:"ok"`
	Error    string          `json:"error,omitempty"`
	Status   *Status         `json:"status,omitempty"`
	Stop     *StopResult     `json:"stop,omitempty"`
	Created  *bool           `json:"created,omitempty"`
	Inspect  json.RawMessage `json:"inspect,omitempty"`
	Overview json.RawMessage `json:"overview,omitempty"`
	Timeline json.RawMessage `json:"timeline,omitempty"`
}

type Handler interface {
	Status() (Status, error)
	Pause() error
	Resume() error
	StopJob() (StopResult, error)
	Shutdown() error
	Enqueue(alias, id, sender, text string) (bool, error)
	Inspect() (any, error)
	Resolve(alias, action, confirmation string) (string, error)
	RegisterSession(provider, environment, conversationID, alias, cliPath, workspace string) (string, error)
}

// SocketPath keeps the shorter lexical spelling for Unix socket length limits.
// It does not resolve symlinks or define ownership; the supervisor does that.
func SocketPath(root string) string {
	path := filepath.Join(root, SocketName)
	if absolute, err := filepath.Abs(path); err == nil && len(absolute) < len(path) {
		return absolute
	}
	return path
}

// Call sends one command to the running client. It never launches a CLI.
func Call(root string, request Request) (Response, error) {
	response, err := CallContext(context.Background(), root, request)
	return response, err
}

// NotifyTaskQueues is a best-effort wake after an independent writer commits.
// Older or absent supervisors can still pick up the durable queue later.
func NotifyTaskQueues(root string) {
	if root == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	_, _ = CallContext(ctx, root, Request{Cmd: "task-queue-wake"})
}

// CallContext lets diagnostic/front-end callers bound an unresponsive socket.
// It never turns a timeout into proof that the supervisor or a CLI stopped.
func CallContext(ctx context.Context, root string, request Request) (Response, error) {
	conn, err := (&net.Dialer{}).DialContext(ctx, "unix", SocketPath(root))
	if err != nil {
		return Response{}, fmt.Errorf("клиент недоступен: %w", err)
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	if deadline, ok := ctx.Deadline(); ok {
		if err := conn.SetDeadline(deadline); err != nil {
			return Response{}, err
		}
	}
	return exchange(conn, request)
}

func Serve(ln net.Listener, handler Handler) error {
	return ServeDuringStartup(ln, handler, nil)
}

// ServeDuringStartup lets the caller answer control requests during startup
// without exposing its regular handler before the store has been selected.
func ServeDuringStartup(ln net.Listener, handler Handler, startup func(Request) (Response, bool)) error {
	for {
		conn, err := ln.Accept()
		if err != nil {
			return err
		}
		go func(conn net.Conn) {
			defer conn.Close()
			// One byte past the limit is enough to tell a long line apart.
			reader := bufio.NewReader(io.LimitReader(conn, MaxRequestBytes+1))
			line, err := reader.ReadBytes('\n')
			if err != nil && !errors.Is(err, io.EOF) {
				return
			}
			if len(bytes.TrimSuffix(line, []byte("\n"))) > MaxRequestBytes {
				writeResponse(conn, Response{OK: false, Error: "команда слишком длинная"})
				return
			}
			var request Request
			if err := json.Unmarshal(line, &request); err != nil {
				writeResponse(conn, Response{OK: false, Error: "некорректная команда"})
				return
			}
			if startup != nil {
				if response, handled := startup(request); handled {
					writeResponse(conn, response)
					return
				}
			}
			if request.Cmd == "wait-coordinator-event" || request.Cmd == "window-changes" || request.Cmd == "shared-task-chat" || request.Cmd == "shared-task-note" || request.Cmd == "usage-export" || request.Cmd == "codex-composer-commands" {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				go func() {
					_, _ = reader.ReadByte()
					cancel()
				}()
				writeResponse(conn, dispatchContext(ctx, handler, request))
				return
			}
			writeResponse(conn, dispatch(handler, request))
		}(conn)
	}
}

func dispatch(handler Handler, request Request) Response {
	return dispatchContext(context.Background(), handler, request)
}

func dispatchContext(ctx context.Context, handler Handler, request Request) Response {
	switch request.Cmd {
	case "wait-coordinator-event":
		h, ok := handler.(interface {
			WaitCoordinatorEvent(context.Context, string, int64) error
		})
		if !ok || !core.ValidProjectName(request.Project) || request.AfterEvent < 0 {
			return Response{Error: "invalid coordinator watch"}
		}
		if err := h.WaitCoordinatorEvent(ctx, request.Project, request.AfterEvent); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-queue-wake":
		h, ok := handler.(interface{ WakeTaskQueues() })
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		h.WakeTaskQueues()
		return Response{OK: true}
	case "codex-composer-commands":
		h, ok := handler.(interface {
			CodexComposerCommands(context.Context, string, string) (adapters.CodexComposerCommands, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		result, err := h.CodexComposerCommands(ctx, request.Project, request.Model)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(result)
		if err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true, Overview: raw}
	case "codex-account-limits":
		h, ok := handler.(interface{ RefreshCodexLimits(context.Context) error })
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		if err := h.RefreshCodexLimits(ctx); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "authorize-setup":
		h, ok := handler.(interface{ AuthorizeSetup(string) error })
		if !ok || request.Confirmation != "allow-model-calls" {
			return Response{Error: "explicit test-session authorization required"}
		}
		if err := h.AuthorizeSetup(request.Alias); err != nil {
			return Response{Error: "test-session authorization rejected"}
		}
		return Response{OK: true}
	case "setup-new-claude":
		h, ok := handler.(interface {
			SetupNewClaude(string, string, string, string, string) error
		})
		if !ok {
			return Response{Error: "setup unsupported; update the background client"}
		}
		if err := h.SetupNewClaude(request.Environment, request.ConversationID, request.Alias, request.CLI, request.Workspace); err != nil {
			return Response{Error: "session setup rejected; existing sessions unchanged"}
		}
		return Response{OK: true}
	case "ui-prepare", "ui-submit", "ui-ack", "ui-outbox":
		h, ok := handler.(interface {
			PrepareUIMessage(string, string, string) error
			SubmitUIMessage(string) (bool, error)
			AcknowledgeUIMessage(string) error
			UIOutbox() (any, error)
		})
		if !ok {
			return Response{Error: "UI outbox unsupported"}
		}
		var err error
		switch request.Cmd {
		case "ui-prepare":
			err = h.PrepareUIMessage(request.MessageID, request.Alias, request.Text)
		case "ui-submit":
			var created bool
			created, err = h.SubmitUIMessage(request.MessageID)
			if err == nil {
				return Response{OK: true, Created: &created}
			}
		case "ui-ack":
			err = h.AcknowledgeUIMessage(request.MessageID)
		case "ui-outbox":
			var value any
			value, err = h.UIOutbox()
			if err == nil {
				var raw []byte
				raw, err = json.Marshal(value)
				if err == nil {
					return Response{OK: true, Outbox: raw}
				}
			}
		}
		if err != nil {
			return Response{Error: "UI outbox operation rejected"}
		}
		return Response{OK: true}
	case "timeline":
		reader, ok := handler.(interface {
			Timeline(string, int, string) (any, error)
		})
		if !ok {
			return Response{Error: "timeline unsupported"}
		}
		limit := request.Limit
		if limit == 0 {
			limit = 50
		}
		if request.Alias == "" || limit < 1 || limit > 100 {
			return Response{Error: "timeline requires alias and limit 1..100"}
		}
		value, err := reader.Timeline(request.Alias, limit, request.Before)
		if err != nil {
			return Response{Error: "timeline unavailable; check alias and cursor"}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "timeline unavailable"}
		}
		return Response{OK: true, Timeline: raw}
	case "task-file":
		reader, ok := handler.(interface {
			TaskFile(context.Context, string, string, string) (any, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		value, err := reader.TaskFile(ctx, request.MessageID, request.Workspace, request.Action)
		if err != nil {
			return Response{Error: "file unavailable"}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "file unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "task-image":
		// T-175: a worker's picture for the window.
		reader, ok := handler.(interface {
			TaskImage(string) (any, error)
		})
		if !ok {
			return Response{Error: "pictures unsupported; update the background client"}
		}
		value, err := reader.TaskImage(request.MessageID)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "picture unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "project-activity":
		h, ok := handler.(interface{ ProjectActivity(string) (any, error) })
		if !ok {
			return Response{Error: "project activity unsupported; update the background client"}
		}
		var value any
		var err error
		if withHistory, ok := handler.(interface {
			ProjectTaskActivity(string, string) (any, error)
		}); request.Action == "1" && ok {
			value, err = withHistory.ProjectTaskActivity(request.Project, request.Provider)
		} else {
			value, err = h.ProjectActivity(request.Project)
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "project activity unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "window-view", "task-feed", "task-history", "window-changes":
		reader, ok := handler.(interface {
			WindowView(string) (any, error)
			TaskFeed(string) (any, error)
		})
		if !ok {
			return Response{Error: "tasks unsupported; update the background client"}
		}
		var value any
		var err error
		switch request.Cmd {
		case "window-view":
			if h, ok := handler.(interface {
				WindowViewFiltered(string, string, string, string) (any, error)
			}); ok {
				value, err = h.WindowViewFiltered(request.Alias, request.Provider, request.Text, request.Confirmation)
			} else {
				value, err = reader.WindowView(request.Alias)
			}
		case "task-history":
			h, ok := handler.(interface {
				WindowTaskHistory(string, string, string, string) (any, error)
			})
			if !ok {
				return Response{Error: "task history unsupported; update the background client"}
			}
			value, err = h.WindowTaskHistory(request.Alias, request.Before, request.Provider, request.Text)
		case "window-changes":
			h, ok := handler.(interface {
				WaitWindowChanges(context.Context, string, string, string, string) (any, error)
			})
			if !ok {
				return Response{Error: "неизвестная команда"}
			}
			value, err = h.WaitWindowChanges(ctx, request.Alias, request.MessageID, request.Before, request.Confirmation)
		default:
			if h, ok := handler.(interface {
				ArchivedTaskPage(string, string, string) (any, error)
			}); ok && request.Action == "history" {
				value, err = h.ArchivedTaskPage(request.MessageID, request.Before, request.Confirmation)
			} else if h, ok := handler.(interface {
				TaskFeedDelta(string, string) (any, error)
			}); ok && request.Action == "delta" {
				value, err = h.TaskFeedDelta(request.MessageID, request.Before)
			} else {
				value, err = reader.TaskFeed(request.MessageID)
			}
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "view unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "usage-stats":
		var value any
		var err error
		if request.Project != "" || len(request.Projects) != 0 {
			h, ok := handler.(interface {
				UsageStatsForProjects(string, []string, string, string, string, string) (any, error)
			})
			if !ok {
				return Response{Error: "project statistics unsupported; update the background client"}
			}
			value, err = h.UsageStatsForProjects(request.Project, request.Projects, request.Alias, request.Text, request.Provider, request.Model)
		} else if h, ok := handler.(interface {
			UsageStatsFiltered(period, computer, agent, model string) (any, error)
		}); ok {
			value, err = h.UsageStatsFiltered(request.Alias, request.Text, request.Provider, request.Model)
		} else if h, ok := handler.(interface {
			UsageStats(period, computer string) (any, error)
		}); ok {
			value, err = h.UsageStats(request.Alias, request.Text)
		} else {
			return Response{Error: "statistics unsupported; update the background client"}
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "statistics unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "coordinator-connect", "coordinator-remove":
		var action func(string, string) (any, error)
		switch request.Cmd {
		case "coordinator-connect":
			if h, ok := handler.(interface {
				ConnectCoordinator(string, string) (any, error)
			}); ok {
				action = h.ConnectCoordinator
			}
		case "coordinator-remove":
			if h, ok := handler.(interface {
				RemoveCoordinator(string, string) (any, error)
			}); ok {
				action = h.RemoveCoordinator
			}
		}
		if action == nil {
			return Response{Error: "Для этого действия обновите фоновый клиент Kotel."}
		}
		value, err := action(request.Alias, request.Provider)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "result unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "agent-register":
		h, ok := handler.(interface{ RegisterAgent(string, string) error })
		if !ok {
			return Response{Error: "agent registration requires an updated background client"}
		}
		if err := h.RegisterAgent(request.Provider, request.CLI); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "project-create", "project-folder", "task-owner-answer", "agent-set", "task-cancel":
		h, ok := handler.(interface {
			CreateProject(string, string) error
			SetProjectFolder(string, string) error
			OwnerAnswer(string, string, string, string) error
			SetAgent(string, string, string) error
			CancelTask(string) error
		})
		if !ok {
			return Response{Error: "tasks unsupported; update the background client"}
		}
		var err error
		switch request.Cmd {
		case "project-create":
			err = h.CreateProject(request.Alias, request.Workspace)
		case "project-folder":
			err = h.SetProjectFolder(request.Alias, request.Workspace)
		case "task-owner-answer":
			err = h.OwnerAnswer(request.MessageID, request.ConversationID, request.Confirmation, request.Text)
		case "agent-set":
			err = h.SetAgent(request.Provider, request.CLI, request.Environment)
		case "task-cancel":
			err = h.CancelTask(request.MessageID)
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-owner-start-with-attachments":
		h, ok := handler.(interface {
			OwnerStartTaskWithAttachments(project, computer, provider, model, op, text, access string, files []core.TaskAttachment) (string, error)
		})
		if !ok {
			return Response{Error: "sending attachments requires an updated background client"}
		}
		id, err := h.OwnerStartTaskWithAttachments(request.Project, request.Computer, request.Provider, request.Model, request.Confirmation, request.Text, request.Access, request.Attachments)
		if err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true, Overview: json.RawMessage(strconv.Quote(id))}
	case "task-owner-start", "task-owner-start-with-access":
		h, ok := handler.(interface {
			OwnerStartTask(project, computer, provider, model, op, text, access string) (string, error)
		})
		if !ok {
			return Response{Error: "creating tasks from the window requires an updated background client"}
		}
		id, err := h.OwnerStartTask(request.Project, request.Computer, request.Provider, request.Model, request.Confirmation, request.Text, request.Access)
		if err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true, Overview: json.RawMessage(strconv.Quote(id))}
	case "task-owner-continue-with-settings":
		h, ok := handler.(interface {
			OwnerContinueWithSettings(task, op, text string, options core.TaskContinuation, files []core.TaskAttachment) error
		})
		if !ok {
			return Response{Error: "changing chat settings requires an updated background client"}
		}
		options := core.TaskContinuation{Model: request.Model, Access: request.Access}
		if err := h.OwnerContinueWithSettings(request.MessageID, request.Confirmation, request.Text, options, request.Attachments); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-owner-message-with-attachments":
		h, ok := handler.(interface {
			OwnerMessageWithAttachments(task, question, op, text string, files []core.TaskAttachment) error
		})
		if !ok {
			return Response{Error: "sending attachments requires an updated background client"}
		}
		if err := h.OwnerMessageWithAttachments(request.MessageID, request.ConversationID, request.Confirmation, request.Text, request.Attachments); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-owner-steer-note":
		h, ok := handler.(interface {
			SteerOwnerNote(string, string) error
		})
		if !ok {
			return Response{Error: "steering queued messages requires an updated background client"}
		}
		if err := h.SteerOwnerNote(request.MessageID, request.Confirmation); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-owner-delete-note":
		h, ok := handler.(interface {
			DeleteOwnerNote(string, string) error
		})
		if !ok {
			return Response{Error: "deleting queued messages requires an updated background client"}
		}
		if err := h.DeleteOwnerNote(request.MessageID, request.Confirmation); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-owner-note":
		h, ok := handler.(interface {
			OwnerNote(string, string, string) error
		})
		if !ok {
			return Response{Error: "messages to working tasks unsupported; update the background client"}
		}
		if err := h.OwnerNote(request.MessageID, request.Confirmation, request.Text); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "feedback-add":
		h, ok := handler.(interface {
			AddFeedback(string, string, string, []byte) error
		})
		if !ok {
			return Response{Error: "feedback unsupported; update the background client"}
		}
		var image []byte
		if request.Data != "" {
			var err error
			if image, err = base64.StdEncoding.DecodeString(request.Data); err != nil {
				return Response{Error: "the picture is damaged"}
			}
		}
		if err := h.AddFeedback(request.Alias, request.Text, request.Action, image); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "usage-export":
		h, ok := handler.(interface {
			ExportUsage(context.Context, string, []string, string, string, string, string) (string, int, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		path, n, err := h.ExportUsage(ctx, request.Project, request.Projects, request.Alias, request.Text, request.Provider, request.Model)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, _ := json.Marshal(map[string]any{"path": path, "tasks": n})
		return Response{OK: true, Overview: raw}
	case "feedback-export":
		h, ok := handler.(interface{ ExportFeedback() (string, int, error) })
		if !ok {
			return Response{Error: "feedback unsupported; update the background client"}
		}
		path, n, err := h.ExportFeedback()
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, _ := json.Marshal(map[string]any{"path": path, "remarks": n})
		return Response{OK: true, Overview: raw}
	case "feedback-clear":
		h, ok := handler.(interface{ ClearFeedback() (int, int, error) })
		if !ok {
			return Response{Error: "clearing feedback unsupported; update the background client"}
		}
		deleted, left, err := h.ClearFeedback()
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, _ := json.Marshal(map[string]any{"deleted": deleted, "left": left})
		return Response{OK: true, Overview: raw}
	case "task-hide-history":
		h, ok := handler.(interface {
			HideWindowHistory(string, string, string) error
		})
		if !ok {
			return Response{Error: "task history unsupported; update the background client"}
		}
		if err := h.HideWindowHistory(request.Alias, request.Provider, request.Text); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "shared-task-note":
		h, ok := handler.(interface {
			SendSharedTaskNote(context.Context, core.SharedNote) (core.SharedNoteResult, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		result, err := h.SendSharedTaskNote(ctx, core.SharedNote{
			Peer: request.Computer, Task: request.MessageID, ID: request.Confirmation, Text: request.Text,
		})
		if err != nil {
			result = core.SharedNoteResult{State: "unconfirmed"}
		}
		raw, _ := json.Marshal(result)
		return Response{OK: true, Overview: raw}
	case "shared-task-chat-cache":
		h, ok := handler.(interface {
			CachedSharedTaskChat(string, string, string) (core.SharedChatPage, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		page, err := h.CachedSharedTaskChat(request.Computer, request.MessageID, request.Before)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(page)
		if err != nil {
			return Response{Error: "view unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "shared-task-chat":
		h, ok := handler.(interface {
			SharedTaskChat(context.Context, string, string, string, string, string) (core.SharedChatPage, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		var page core.SharedChatPage
		var err error
		if w, ok := handler.(interface {
			WatchSharedTaskChat(context.Context, string, string, string, string) (core.SharedChatPage, error)
		}); ok && request.Action == "watch" && request.Before == "" && request.Confirmation != "" {
			page, err = w.WatchSharedTaskChat(ctx, request.Computer, request.MessageID, request.Confirmation, request.Text)
		} else {
			page, err = h.SharedTaskChat(ctx, request.Computer, request.MessageID, request.Before, request.Confirmation, request.Text)
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(page)
		if err != nil {
			return Response{Error: "view unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "task-metadata", "task-metadata-status":
		h, ok := handler.(interface {
			RequestTaskEdit(core.TaskEdit) (core.TaskEditStatus, error)
			TaskEditStatus(string) (core.TaskEditStatus, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		var status core.TaskEditStatus
		var err error
		if request.Cmd == "task-metadata-status" {
			status, err = h.TaskEditStatus(request.MessageID)
		} else if request.TaskEdit != nil {
			status, err = h.RequestTaskEdit(*request.TaskEdit)
		} else {
			return Response{Error: "нужны параметры изменения задачи"}
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, _ := json.Marshal(status)
		return Response{OK: true, Overview: raw}
	case "task-metadata-submit", "task-metadata-notices", "task-metadata-ack":
		h, ok := handler.(interface {
			RequestTaskEdit(core.TaskEdit) (core.TaskEditStatus, error)
			TaskEditNotices() ([]core.TaskEditNotice, error)
			AcknowledgeTaskEdit(string, string) error
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		var value any
		var err error
		switch request.Cmd {
		case "task-metadata-submit":
			if request.TaskEdit == nil {
				return Response{Error: "нужны параметры изменения задачи"}
			}
			value, err = h.RequestTaskEdit(*request.TaskEdit)
		case "task-metadata-notices":
			value, err = h.TaskEditNotices()
		case "task-metadata-ack":
			if err := h.AcknowledgeTaskEdit(request.MessageID, request.Action); err != nil {
				return Response{Error: err.Error()}
			}
			return Response{OK: true}
		}
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, _ := json.Marshal(value)
		return Response{OK: true, Overview: raw}
	case "task-rename":
		h, ok := handler.(interface {
			RenameTask(string, string, string) error
		})
		if !ok {
			return Response{Error: "renaming tasks requires an updated background client"}
		}
		if err := h.RenameTask(request.MessageID, request.Alias, request.Text); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-archive":
		h, ok := handler.(interface {
			SetTaskArchive(string, string, int64) error
		})
		if !ok {
			return Response{Error: "task archive actions require an updated background client"}
		}
		if err := h.SetTaskArchive(request.MessageID, request.Action, request.ArchiveVersion); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "task-hide":
		// The legacy hide operation is separate from the managed archive state.
		h, ok := handler.(interface{ HideNetTask(string, string) error })
		if !ok {
			return Response{Error: "hiding tasks unsupported; update the background client"}
		}
		if err := h.HideNetTask(request.Alias, request.MessageID); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "agent-remove":
		h, ok := handler.(interface{ RemoveAgent(string) error })
		if !ok {
			return Response{Error: "disconnecting agents unsupported; update the background client"}
		}
		if err := h.RemoveAgent(request.Provider); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "project-rules":
		h, ok := handler.(interface {
			SetProjectWorkerRules(string, string) error
		})
		if !ok {
			return Response{Error: "worker rules unsupported; update the background client"}
		}
		if err := h.SetProjectWorkerRules(request.Alias, request.Text); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "project-title":
		h, ok := handler.(interface {
			SetProjectTitle(string, string) error
		})
		if !ok {
			return Response{Error: "project rename unsupported; update the background client"}
		}
		if err := h.SetProjectTitle(request.Alias, request.Text); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "project-remove":
		h, ok := handler.(interface {
			RemoveProject(string) error
		})
		if !ok {
			return Response{Error: "project removal unsupported; update the background client"}
		}
		if err := h.RemoveProject(request.Alias); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "agent-pause":
		h, ok := handler.(interface {
			SetAgentPaused(string, bool) error
		})
		if !ok {
			return Response{Error: "agent switch unsupported; update the background client"}
		}
		if request.Text != "0" && request.Text != "1" {
			return Response{Error: "agent-pause needs 0 or 1"}
		}
		if err := h.SetAgentPaused(request.Provider, request.Text == "1"); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "agent-access":
		h, ok := handler.(interface {
			SetAgentFullAccess(string, bool) error
		})
		if !ok {
			return Response{Error: "full access unsupported; update the background client"}
		}
		if request.Text != "0" && request.Text != "1" {
			return Response{Error: "agent-access needs 0 or 1"}
		}
		if err := h.SetAgentFullAccess(request.Provider, request.Text == "1"); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "agent-models":
		h, ok := handler.(interface {
			SetAgentModels(string, []string) error
		})
		if !ok {
			return Response{Error: "model lists unsupported; update the background client"}
		}
		var models []string
		if request.Text != "" {
			models = strings.Split(request.Text, "\n")
		}
		if err := h.SetAgentModels(request.Provider, models); err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true}
	case "sleep-mode":
		h, ok := handler.(interface{ SleepMode(string) (any, error) })
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		value, err := h.SleepMode(request.Action)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "не удалось прочитать режим сна"}
		}
		return Response{OK: true, Overview: raw}
	case "server":
		h, ok := handler.(interface {
			Server(context.Context, string, json.RawMessage) (any, error)
		})
		if !ok {
			return Response{Error: "неизвестная команда"}
		}
		var payload json.RawMessage
		if request.Text != "" {
			payload = json.RawMessage(request.Text)
		}
		value, err := h.Server(context.Background(), request.Action, payload)
		if err != nil {
			return Response{Error: err.Error()}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "server status unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "overview":
		reader, ok := handler.(interface{ Overview() (any, error) })
		if !ok {
			return Response{Error: "overview unsupported"}
		}
		value, err := reader.Overview()
		if err != nil {
			return Response{Error: "overview unavailable"}
		}
		raw, err := json.Marshal(value)
		if err != nil {
			return Response{Error: "overview unavailable"}
		}
		return Response{OK: true, Overview: raw}
	case "status":
		status, err := handler.Status()
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Status: &status}
	case "pause":
		if err := handler.Pause(); err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true}
	case "resume":
		if err := handler.Resume(); err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true}
	case "stop-job":
		result, err := handler.StopJob()
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Stop: &result}
	case "shutdown":
		if err := handler.Shutdown(); err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true}
	case "enqueue":
		created, err := handler.Enqueue(request.Alias, request.MessageID, request.Sender, request.Text)
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Created: &created}
	case "inspect":
		value, err := handler.Inspect()
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		raw, _ := json.Marshal(value)
		return Response{OK: true, Inspect: raw}
	case "resolve":
		detail, err := handler.Resolve(request.Alias, request.Action, request.Confirmation)
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Status: &Status{Detail: detail}}
	case "create-claude-session":
		creator, ok := handler.(interface {
			CreateClaudeSession(string, string, string, string) (string, error)
		})
		if !ok {
			return Response{OK: false, Error: "unsupported"}
		}
		detail, err := creator.CreateClaudeSession(request.Environment, request.Alias, request.CLI, request.Workspace)
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Status: &Status{Detail: detail}}
	case "setup-codex":
		h, ok := handler.(interface {
			SetupCodexFromWindow(string, string, string, string) (string, error)
		})
		if !ok {
			return Response{Error: "Codex setup unsupported; update the background client"}
		}
		detail, err := h.SetupCodexFromWindow(request.Environment, request.Alias, request.CLI, request.Confirmation)
		if err != nil {
			return Response{Error: err.Error()}
		}
		return Response{OK: true, Status: &Status{Detail: detail}}
	case "create-codex-session":
		creator, ok := handler.(interface {
			CreateCodexSession(string, string, string) (string, error)
		})
		if !ok {
			return Response{OK: false, Error: "unsupported; update the background client"}
		}
		detail, err := creator.CreateCodexSession(request.Environment, request.Alias, request.CLI)
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Status: &Status{Detail: detail}}
	case "register-session":
		key, err := handler.RegisterSession(request.Provider, request.Environment, request.ConversationID, request.Alias, request.CLI, request.Workspace)
		if err != nil {
			return Response{OK: false, Error: err.Error()}
		}
		return Response{OK: true, Status: &Status{Detail: key}}
	default:
		return Response{OK: false, Error: "неизвестная команда"}
	}
}

func exchange(conn net.Conn, request Request) (Response, error) {
	encoded, err := json.Marshal(request)
	if err != nil {
		return Response{}, err
	}
	if _, err := fmt.Fprintf(conn, "%s\n", encoded); err != nil {
		return Response{}, err
	}
	line, err := bufio.NewReader(conn).ReadBytes('\n')
	if err != nil {
		return Response{}, err
	}
	var response Response
	if err := json.Unmarshal(line, &response); err != nil {
		return Response{}, err
	}
	return response, nil
}

func writeResponse(conn net.Conn, response Response) {
	encoded, _ := json.Marshal(response)
	fmt.Fprintf(conn, "%s\n", encoded)
}

// Listen creates the command socket. The caller must already hold the supervisor lock.
func Listen(root string) (net.Listener, error) {
	path := SocketPath(root)
	_ = os.Remove(path)
	ln, err := net.Listen("unix", path)
	if err != nil {
		return nil, err
	}
	// On Windows the socket file takes the data directory's access list (the
	// user's own folder); file modes do not apply there.
	if runtime.GOOS != "windows" {
		if err := os.Chmod(path, 0o600); err != nil {
			ln.Close()
			return nil, err
		}
	}
	return ln, nil
}
