package supervisor

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

// serverNetworkTimeout bounds a connection attempt or check from the window.
// It stays below the window route deadline (22 s) and the HTTP server write
// timeout (25 s), so the window always gets an answer.
const serverNetworkTimeout = 18 * time.Second

// Server handles the window's server settings: the broker hosted by this
// client and this computer's connection to a broker.
func (s *Supervisor) Server(_ context.Context, action string, payload json.RawMessage) (any, error) {
	if s.server == nil {
		return nil, errors.New("сервер недоступен в этом клиенте")
	}
	var in struct {
		PreviousName string `json:"previous_name"`
		Source       string `json:"source"`
		Revision     string `json:"revision"`
		Project      string `json:"project"`
		Cursor       string `json:"cursor"`
		RequestID    string `json:"request_id"`
		Broker       string `json:"broker"`
		Scope        string `json:"scope"`
		Port         int    `json:"port"`
		Address      string `json:"address"`
		Public       string `json:"public_address"`
		Device       string `json:"device"`
		Code         string `json:"code"`
		Name         string `json:"name"`
		On           bool   `json:"on"`
	}
	if len(payload) > 0 {
		if err := json.Unmarshal(payload, &in); err != nil {
			return nil, errors.New("некорректный запрос")
		}
	}
	ctx, cancel := context.WithTimeout(s.ctx, serverNetworkTimeout)
	defer cancel()
	var paired *broker.NetworkTeam
	var network broker.Network
	switch action {
	case "update-watch":
		return s.server.WatchUpdates(ctx, in.Cursor)
	case "cancel-update":
		if _, err := s.store.CancelObservedUpdate(in.Device, in.Broker, in.RequestID); err != nil {
			return nil, err
		}
	case "team-create", "team-join", "team-status", "team-paired-policy", "team-paired-leave", "team-rename-network":
		network, _ = s.server.Network()
		if (in.Broker != "" || in.Device != "") && (in.Broker != network.BrokerID || in.Device != network.Self) {
			return nil, broker.ErrNetworkChanged
		}
		if network.Self != "" && network.Self != broker.HostPeer {
			req := broker.NetworkTeamRequest{Action: action, Name: in.Name, Invitation: in.Code}
			if action == "team-rename-network" {
				if in.Broker != network.BrokerID || in.Device != network.Self {
					return nil, broker.ErrNetworkChanged
				}
				req.PreviousName = in.PreviousName
			}
			if action == "team-paired-leave" || action == "team-paired-policy" {
				if in.Broker != network.BrokerID || in.Device != network.Self || in.Revision == "" {
					return nil, broker.ErrNetworkChanged
				}
				if action == "team-paired-leave" {
					req.Action, req.Membership = "team-leave", in.Revision
				} else {
					req.Action = "team-policy"
					req.Grant = &broker.TeamPolicySelection{Revision: in.Revision, Policy: in.Scope, Source: in.Source, Project: in.Project}
				}
			}
			result, err := s.server.PairedTeam(ctx, network, req)
			if err != nil {
				if action != "team-status" {
					return nil, err
				}
				result.Problem = err.Error()
			}
			paired = &result
			break
		}
		if action == "team-paired-policy" || action == "team-paired-leave" {
			return nil, broker.ErrNetworkChanged
		}
		if action == "team-rename-network" {
			if err := s.renameTeamNetwork(in.PreviousName, in.Name); err != nil {
				return nil, err
			}
			break
		}
		if action == "team-status" {
			break
		}
		fallthrough
	case "team-policy", "team-decide":
		if err := s.teamAction(ctx, action, in.Name, in.Address, in.Code, in.Scope, in.Device, in.Project, in.RequestID, in.Revision, in.On); err != nil {
			return nil, err
		}
	case "team-leave":
		if err := s.leaveTeam(ctx, in.Revision); err != nil {
			return nil, err
		}
	case "status":
	case "enable":
		if err := s.server.EnableWith(broker.Settings{Scope: in.Scope, Port: in.Port, PublicAddress: in.Public}); err != nil {
			return nil, err
		}
	case "disable":
		if err := s.server.Disable(); err != nil {
			return nil, err
		}
	case "invite":
		return s.server.Invite(in.Address)
	case "revoke":
		if err := s.server.Revoke(in.Device); err != nil {
			return nil, err
		}
	case "connect":
		if err := s.server.Connect(ctx, in.Code, in.Name); err != nil {
			return nil, err
		}
		// The name given when joining is this computer's name in the network.
		if strings.TrimSpace(in.Name) == "" {
			break
		}
		if err := s.store.SetComputerName(in.Name); err != nil {
			return nil, err
		}
	case "check":
		// The result is part of the status; a failed check is not an error
		// of the request.
		_ = s.server.CheckConnection(ctx)
	case "disconnect":
		if err := s.server.Disconnect(ctx); err != nil {
			return nil, err
		}
	case "rename":
		if err := s.store.SetComputerName(in.Name); err != nil {
			return nil, err
		}
	case "accept":
		if err := s.store.SetNetAccept(in.On); err != nil {
			return nil, err
		}
	case "net_full_access":
		if err := s.store.SetNetFullAccess(in.On); err != nil {
			return nil, err
		}
	case "log_share":
		if err := s.store.SetNetLogShare(in.On); err != nil {
			return nil, err
		}
	case "auto_update":
		// Only the owner's window or command line reaches this: no message
		// of the network turns it on (T-277).
		if in.On && !s.autoUpdateSupported() {
			return nil, errors.New(autoUpdateRefusal())
		}
		if err := s.store.SetAutoUpdate(in.On); err != nil {
			return nil, err
		}
	case "update":
		// Another computer of the network installs the newest signed
		// update (T-078); its answer arrives through the mailbox.
		if _, err := s.store.RequestNetUpdate(in.Device, ""); err != nil {
			return nil, err
		}
	default:
		return nil, errors.New("неизвестное действие сервера")
	}
	switch action {
	case "update", "cancel-update":
		select {
		case s.networkWake <- struct{}{}:
		default:
		}
		if action == "cancel-update" {
			// The action is durably queued. Status reads have a separate
			// lifetime and cannot turn this acknowledgement into an error.
			return struct{}{}, nil
		}
	case "enable", "disable", "connect", "disconnect":
		// The last exchange's problem belongs to the network before the
		// change; the next round reports the new one's.
		s.setNetworkProblem("")
	}
	st := s.server.Status()
	if paired != nil && (st.Member.BrokerID != network.BrokerID || st.Member.DeviceID != network.Self) {
		return nil, broker.ErrNetworkChanged
	}
	accept, err := s.store.NetAccept()
	if err != nil {
		return nil, err
	}
	share, err := s.store.NetLogShare()
	if err != nil {
		return nil, err
	}
	st.Accept, st.LogShare, st.Network = accept, share, s.networkProblem()
	full, err := s.store.NetFullAccess()
	if err != nil {
		return nil, err
	}
	updates, err := s.store.NetUpdates()
	if err != nil {
		return nil, err
	}
	cancellations, err := s.store.PendingUpdateCancellations()
	if err != nil {
		return nil, err
	}
	// Project the same replies used by notices onto the broker's presence
	// snapshot so both change in this response, before the next report.
	byPeer := make(map[string]core.NetUpdate, len(updates))
	for _, update := range updates {
		byPeer[update.Computer] = update
	}
	now := time.Now()
	for i := range st.Peers {
		peer := &st.Peers[i]
		peer.Version, peer.UpdatePending = byPeer[peer.ID].PeerUpdateState(peer.Version, peer.UpdatePending, peer.UpdateRequestID, peer.Age, now)
	}
	auto, err := s.store.AutoUpdate()
	if err != nil {
		return nil, err
	}
	team, err := s.teamView()
	if err != nil {
		return nil, err
	}
	return serverView{PairedTeam: paired, Team: team, Status: st, NetFullAccess: full, Updates: updates, UpdateCancellations: cancellations, AutoUpdate: auto, AutoUpdateSupported: s.autoUpdateSupported()}, nil
}

// presence describes this computer's agents for its network: the agent
// programs with their running and waiting tasks, and the coordinator.
func (s *Supervisor) presence() (broker.Presence, error) {
	agents, coordinator, err := s.store.Presence()
	if err != nil {
		return broker.Presence{}, err
	}
	p := broker.Presence{Agents: []broker.PresenceAgent{}, Coordinator: clipName(coordinator), Version: buildinfo.Version}
	if pending, ok, err := s.store.PendingUpdate(); err == nil && ok {
		p.UpdatePending, p.UpdateRequestID = true, pending.ID
		p.UpdateInstalling = s.updateBusy()
	}
	for _, a := range agents {
		pa := broker.PresenceAgent{Agent: a.Agent, Running: a.Running, Waiting: a.Waiting, Authenticated: s.agentAuthentication.confirmed(a, time.Now())}
		if len(a.Models) > 0 {
			pa.Models = a.Models
		}
		if l := a.Limit; l != nil {
			pa.Limit = &broker.PresenceLimit{State: l.State, UsedPercent: l.UsedPercent, Window: l.Window, ResetsAt: l.ResetsAt, ObservedAt: l.ObservedAt, Source: l.Source}
			for _, w := range l.Windows {
				pa.Limit.Windows = append(pa.Limit.Windows, broker.PresenceLimitWindow{Window: w.Window, UsedPercent: w.UsedPercent, ResetsAt: w.ResetsAt})
			}
		}
		p.Agents = append(p.Agents, pa)
	}
	// A computer that joined before its window kept the joining name takes
	// it now, instead of reporting the system's name over it (D-061).
	if s.server != nil {
		if joined := s.server.MemberName(); joined != "" {
			_ = s.store.AdoptComputerName(joined)
		}
	}
	if name, err := s.store.ComputerName(); err == nil {
		p.Name = clipName(name)
	}
	// The lasting id lets tasks follow this computer into another network
	// (T-132).
	if id, err := s.store.ComputerID(); err == nil {
		p.Computer = id
	}
	// What has not left yet, so the others see late replies (T-150).
	if b, err := s.store.OutboxBacklog(); err == nil {
		p.Outbox = &broker.PresenceOutbox{Waiting: b.Waiting, OldestAge: b.OldestAge}
	}
	// The workers running other computers' tasks, so their coordinators can
	// tell a quiet worker from a gone one (T-149).
	live := s.tasks.workers()
	ids := make([]string, 0, len(live))
	for id := range live {
		ids = append(ids, id)
	}
	if origins, err := s.store.OriginTasks(ids); err == nil {
		w := &broker.PresenceWorkers{Runs: []broker.PresenceRun{}}
		for id, origin := range origins {
			if len(w.Runs) < 64 {
				w.Runs = append(w.Runs, broker.PresenceRun{Task: origin, OutputAge: min(live[id], 400*24*3600)})
			}
		}
		p.Workers = w
	}
	// Readiness for other computers' tasks (T-070): left out if it cannot
	// be read, so the others see it as unknown rather than wrong.
	if accept, err := s.store.NetAccept(); err == nil {
		if projects, err := s.store.Projects(); err == nil {
			ready := &broker.PresenceReady{Accept: accept, Projects: []string{}}
			for _, pr := range projects {
				if pr.Folder != "" && len(ready.Projects) < 64 && len([]rune(pr.Name)) <= broker.MaxDeviceName {
					ready.Projects = append(ready.Projects, pr.Name)
				}
			}
			p.Ready = ready
		}
	}
	// Token usage of the last days, for the others' statistics (T-076);
	// the broker client sends it only when it changed.
	y, m, d := time.Now().Date()
	if days, err := s.store.UsageDaily(time.Date(y, m, d-(core.MaxUsageDays-1), 0, 0, 0, 0, time.Local), time.Local); err == nil {
		u := &broker.PresenceUsageReport{Days: make([]broker.PresenceUsage, 0, len(days))}
		for _, day := range days {
			u.Days = append(u.Days, broker.PresenceUsage(day))
		}
		p.Usage = u
	}
	return p, nil
}

// clipName keeps a name within the broker's limit for device names.
func clipName(name string) string {
	runes := []rune(name)
	if len(runes) > broker.MaxDeviceName {
		runes = runes[:broker.MaxDeviceName]
	}
	return string(runes)
}

// serverView is the «Сервер» tab: the network status and this computer's
// settings for other computers' tasks.
type serverView struct {
	Team       teamView            `json:"team"`
	PairedTeam *broker.NetworkTeam `json:"paired_team,omitempty"`
	broker.Status
	// NetFullAccess: tasks of other computers may use «Любые команды» (T-094).
	NetFullAccess bool `json:"net_full_access"`
	// Updates are the last update requests to the other computers (T-078).
	Updates []core.NetUpdate `json:"updates"`
	// UpdateCancellations are exact requests awaiting processing.
	UpdateCancellations []core.PendingUpdateCancellation `json:"update_cancellations"`
	// AutoUpdate: this computer installs new releases by itself (T-277).
	AutoUpdate          bool `json:"auto_update"`
	AutoUpdateSupported bool `json:"auto_update_supported"`
}

func autoUpdateRefusal() string {
	if updateOS == "darwin" {
		return "На Mac автообновление пока недоступно: программа обновляется кнопкой в окне."
	}
	return "Этот фоновый клиент не умеет обновляться сам: перезапустите его из окна программы."
}
