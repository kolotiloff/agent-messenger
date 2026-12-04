package supervisor

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/core"
)

type teamView struct {
	Revision   string             `json:"revision"`
	Leaving    bool               `json:"leaving,omitempty"`
	Name       string             `json:"name,omitempty"`
	Gateway    string             `json:"gateway,omitempty"`
	Invitation string             `json:"invitation,omitempty"`
	Since      string             `json:"since,omitempty"`
	Reachable  bool               `json:"reachable"`
	Problem    string             `json:"problem,omitempty"`
	Grant      core.TeamGrant     `json:"grant"`
	Peers      []broker.TeamPeer  `json:"peers"`
	Requests   []core.TeamRequest `json:"requests,omitempty"`
}

func (s *Supervisor) teamView() (v teamView, err error) {
	c, err := s.server.TeamConnection()
	if err != nil {
		return v, err
	}
	v.Grant, err = s.store.TeamGrant()
	if err != nil {
		return
	}
	v.Revision = c.ID() + "/" + v.Grant.Generation
	if c.Key == "" {
		return
	}
	v.Name, v.Gateway, v.Since = c.Name, c.Address, c.Since
	v.Leaving = c.Leaving
	if c.Owner && !c.Leaving {
		v.Invitation = c.Link()
	}
	s.teamState.RLock()
	v.Reachable = s.teamState.route == c.Route() && s.teamState.ok
	v.Problem = s.teamState.problem
	s.teamState.RUnlock()
	roster, err := s.store.TeamRoster()
	if err != nil {
		return v, err
	}
	if roster.Route == c.Route() {
		v.Peers = roster.Peers
	}
	rs, err := s.store.TeamRequests(c.Route())
	for _, r := range rs {
		if r.Decision == "ask" {
			v.Requests = append(v.Requests, r)
		}
	}
	return v, err
}

// teamNetworkName is the label offered to the team by the network host.
func (s *Supervisor) teamNetworkName() string {
	g, err := s.store.TeamGrant()
	if err != nil {
		return ""
	}
	if g.Network != "" {
		return g.Network
	}
	name, _ := s.store.ComputerName()
	return name
}

func (s *Supervisor) renameTeamNetwork(previous, name string) error {
	s.teamOp.Lock()
	defer s.teamOp.Unlock()
	return s.store.RenameTeamNetwork(previous, strings.TrimSpace(name))
}

// pairedTeamPolicy reads the host's policy and applies a device's choice on
// the same serialized path as local admission, including the checkout checks.
func (s *Supervisor) pairedTeamPolicy(teamID string, change *broker.TeamPolicySelection) (*broker.TeamPolicySelection, error) {
	s.teamOp.Lock()
	defer s.teamOp.Unlock()
	c, err := s.server.TeamConnection()
	if err != nil || c.Key == "" || c.ID() != teamID || c.Leaving {
		return nil, errors.New("Подключение команды изменилось. Откройте настройки ещё раз.")
	}
	g, err := s.store.TeamGrant()
	if err != nil {
		return nil, errors.New("Не удалось прочитать разрешение на сервере сети.")
	}
	if change != nil {
		if change.Revision != teamID+"/"+g.Generation {
			return nil, errors.New("Разрешение было изменено. Проверьте текущие настройки.")
		}
		g.Route, g.Policy, g.Source, g.Project = c.Route(), change.Policy, change.Source, change.Project
		if err := s.store.SetTeamGrant(g); err != nil {
			return nil, errors.New("Не удалось сохранить разрешение команды.")
		}
		g, err = s.store.TeamGrant()
		if err != nil {
			return nil, errors.New("Не удалось прочитать сохранённое разрешение.")
		}
	}
	v := &broker.TeamPolicySelection{
		Policy: g.Policy, Source: g.Source, Project: g.Project, Revision: teamID + "/" + g.Generation,
	}
	if g.Route != c.Route() {
		v.Policy, v.Source, v.Project = "deny", "", ""
	}
	return v, nil
}

func (s *Supervisor) leaveTeam(ctx context.Context, membership string) error {
	s.teamOp.Lock()
	defer s.teamOp.Unlock()
	// The team loop shares teamOp. Preserve the current grant if departure fails.
	if err := s.server.LeaveTeam(ctx, membership); err != nil {
		return err
	}
	g, err := s.store.TeamGrant()
	if err != nil {
		return err
	}
	if err = s.store.SetTeamGrant(core.TeamGrant{Network: g.Network, Policy: "deny"}); err != nil {
		return err
	}
	return s.store.SetTeamRoster(core.TeamRoster{})
}

func (s *Supervisor) teamAction(ctx context.Context, action, name, address, code, policy, source, project, task, revision string, on bool) error {
	s.teamOp.Lock()
	defer s.teamOp.Unlock()
	c, err := s.server.TeamConnection()
	if err != nil {
		return err
	}
	if c.Leaving && (action == "team-policy" || action == "team-decide") {
		return errors.New("идёт передача шлюза другой сети")
	}
	switch action {
	case "team-create", "team-join":
		if action == "team-join" && strings.TrimSpace(code) == "" {
			return errors.New("вставьте приглашение команды")
		}
		if action == "team-create" {
			code = ""
		}
		return s.server.EnrollTeam(ctx, strings.TrimSpace(address), strings.TrimSpace(name), strings.TrimSpace(code))
	case "team-policy":
		current, err := s.store.TeamGrant()
		if err != nil {
			return err
		}
		if revision != "" && revision != c.ID()+"/"+current.Generation {
			return errors.New("Разрешение было изменено. Проверьте текущие настройки.")
		}
		if policy == "rename" {
			current.Network = strings.TrimSpace(name)
			return s.store.SetTeamGrant(current)
		}
		if revision != "" && name == "" {
			name = current.Network
		}
		route := ""
		if c.Key != "" {
			route = c.Route()
		}
		return s.store.SetTeamGrant(core.TeamGrant{Route: route, Network: strings.TrimSpace(name), Source: source, Project: project, Policy: policy})
	case "team-decide":
		if c.Key == "" {
			return errors.New("команда отключена")
		}
		return s.store.DecideTeam(c.Route(), source, task, on)
	}
	return errors.New("неизвестное действие команды")
}
func (s *Supervisor) runTeam(ctx context.Context) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	for {
		s.teamOp.Lock()
		c, err := s.server.TeamConnection()
		if err == nil && c.Key != "" {
			err = s.teamRound(ctx, c)
		}
		s.teamState.Lock()
		s.teamState.route = c.Route()
		s.teamState.ok = err == nil && c.Key != ""
		s.teamState.problem = ""
		if err != nil {
			s.teamState.problem = err.Error()
		}
		s.teamState.Unlock()
		s.teamOp.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (s *Supervisor) teamRound(ctx context.Context, c broker.TeamConnection) error {
	route := c.Route()
	g, err := s.store.TeamGrant()
	if err != nil {
		return err
	}
	name, err := s.store.ComputerName()
	if err != nil {
		return err
	}
	network := g.Network
	if network == "" {
		network = name
	}
	offer, err := s.store.TeamOffer(route, network, name)
	if err != nil {
		return err
	}
	if buildinfo.Version != "dev" {
		offer.Version = buildinfo.Version
	}
	cursor, err := s.store.NetCursor(route)
	if err != nil {
		return err
	}
	reply, transition, err := s.server.TeamSync(ctx, c, broker.TeamCall{Action: "sync", Offer: offer, After: cursor})
	if err != nil {
		return err
	}
	if transition {
		return nil
	}
	if err = s.store.SetTeamRoster(core.TeamRoster{Route: route, Peers: reply.Peers}); err != nil {
		return err
	}
	for _, m := range reply.Messages {
		if err = s.store.ReceiveTeam(route, m); err != nil {
			return err
		}
	}
	requests, err := s.store.TeamRequests(route)
	if err != nil {
		return err
	}
	for _, r := range requests {
		if err = s.store.AdmitTeam(r); err != nil {
			return err
		}
	}
	if len(reply.Messages) > 0 || len(requests) > 0 {
		s.wakeTaskDispatch()
		s.notifyWindowChanges()
	}
	// Keep the original operation queued for an absent or full recipient. A
	// lookup can still confirm a delivery made before that recipient left.
	present := make(map[string]bool, len(reply.Peers))
	for _, peer := range reply.Peers {
		present[peer.ID] = true
	}
	var waiting []string
	for remaining := 32; remaining > 0; {
		pending, err := s.store.NetPendingExcept(route, remaining, waiting)
		if err != nil || len(pending) == 0 {
			return err
		}
		for _, m := range pending {
			if slices.Contains(waiting, m.To) {
				continue
			}
			frame, ok := core.TeamOutgoing(m)
			if !ok {
				return errors.New("неверная запись в очереди команды")
			}
			q := broker.TeamCall{Action: "lookup", To: m.To, OpID: m.OpID, Frame: &frame}
			known, err := c.Call(ctx, q)
			if err != nil {
				return err
			}
			if !known.Recorded {
				if !present[m.To] {
					waiting = append(waiting, m.To)
					continue
				}
				q.Action = "send"
				_, err = c.Call(ctx, q)
				if errors.Is(err, broker.ErrRecipient) || errors.Is(err, broker.ErrMailboxFull) {
					waiting = append(waiting, m.To)
					continue
				}
				if err != nil {
					return err
				}
			}
			if err = s.store.NetDeliverySent(m); err != nil {
				return err
			}
			remaining--
		}
	}
	return nil
}
