// A team route is deliberately absent from net_peers. Device administration,
// shared chats and network identity rebinding are never available on it.
package core

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
)

type TeamGrant struct {
	Route      string `json:"route,omitempty"`
	Network    string `json:"network"`
	Policy     string `json:"policy"`
	Source     string `json:"source,omitempty"`
	Project    string `json:"project,omitempty"`
	Folder     string `json:"-"`
	Generation string `json:"generation,omitempty"`
}
type TeamRoster struct {
	Route string            `json:"route"`
	Peers []broker.TeamPeer `json:"peers"`
}
type teamReader interface{ QueryRow(string, ...any) *sql.Row }

func readTeamJSON(q teamReader, key string, out any) error {
	raw, err := metaValue(q, key)
	if err != nil || raw == "" {
		return err
	}
	return json.Unmarshal([]byte(raw), out)
}
func writeTeamJSON(tx *sql.Tx, key string, in any) error {
	raw, err := json.Marshal(in)
	if err != nil {
		return err
	}
	return setMeta(tx, key, string(raw))
}
func teamGrant(q teamReader) (g TeamGrant, err error) {
	g.Policy = "deny"
	if err = readTeamJSON(q, "team_grant", &g); err == nil {
		g.Folder, err = metaValue(q, "team_checkout")
	}
	return
}
func (s *Store) TeamGrant() (TeamGrant, error) { return teamGrant(s.db) }
func (s *Store) SetTeamGrant(g TeamGrant) error {
	if g.Policy != "ask" && g.Policy != "allow" && g.Policy != "deny" {
		return ErrRejected
	}
	if g.Network != "" && !broker.ValidTeamName(g.Network) {
		return ErrRejected
	}
	return s.tx(func(tx *sql.Tx) error {
		folder := ""
		if g.Policy != "deny" {
			var roster TeamRoster
			if err := readTeamJSON(tx, "team_roster", &roster); err != nil {
				return err
			}
			found := false
			for _, p := range roster.Peers {
				if p.ID == g.Source {
					found = true
				}
			}
			if !found || roster.Route != g.Route || g.Route == "" {
				return errors.New("выберите сеть координатора")
			}
			id, err := localComputer(tx)
			if err != nil {
				return err
			}
			if err = tx.QueryRow("SELECT folder FROM project_folders JOIN projects ON name=project WHERE project=? AND computer=? AND removed_at IS NULL", g.Project, id).Scan(&folder); err != nil || folder == "" {
				return errors.New("выберите проект с рабочей копией на этом компьютере")
			}
		}
		generation, err := randomID()
		if err != nil {
			return err
		}
		g.Generation = generation
		old, err := teamGrant(tx)
		if err != nil {
			return err
		}
		if old.Route == g.Route && old.Project == g.Project && old.Policy == g.Policy && old.Source == g.Source && old.Folder == folder {
			g.Generation = old.Generation
		}
		if err = setMeta(tx, "team_checkout", folder); err != nil {
			return err
		}
		return writeTeamJSON(tx, "team_grant", g)
	})
}
func (s *Store) TeamRoster() (r TeamRoster, err error) {
	err = readTeamJSON(s.db, "team_roster", &r)
	return
}
func (s *Store) SetTeamRoster(r TeamRoster) error {
	return s.tx(func(tx *sql.Tx) error { return writeTeamJSON(tx, "team_roster", r) })
}
func (p TeamRoster) eligible(project string) []broker.TeamPeer {
	var peers []broker.TeamPeer
	for _, v := range p.Peers {
		if v.Project == project && time.Now().Unix()-v.Seen <= 60 && len(v.Models) > 0 {
			peers = append(peers, v)
		}
	}
	return peers
}
func teamContact(q teamReader, link netLink) (*broker.TeamPeer, error) {
	var r TeamRoster
	if err := readTeamJSON(q, "team_roster", &r); err != nil {
		return nil, err
	}
	if r.Route == link.broker {
		for _, p := range r.Peers {
			if p.ID == link.peer {
				return &p, nil
			}
		}
	}
	return nil, nil
}

// An accepted team assignment reserves the checkout even when ordinary local
// work did not request an optional named lock.
func refuseBusyCheckout(q teamReader, folder string) error {
	var busy bool
	err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM tasks WHERE folder=? AND remote_peer IS NULL
 AND state NOT IN ('done','failed','cancelled'))`, folder).Scan(&busy)
	if err == nil && busy {
		return fmt.Errorf("%w: the receiving checkout is busy", ErrRejected)
	}
	return err
}
func teamTarget(tx *sql.Tx, r StartTaskRequest) (remoteTaskConfig, error) {
	var roster TeamRoster
	if err := readTeamJSON(tx, "team_roster", &roster); err != nil {
		return remoteTaskConfig{}, err
	}
	for _, p := range roster.eligible(r.Project) {
		if p.ID != r.Computer {
			continue
		}
		if r.Provider != "claude" || r.Access == "full" || len(r.Attachments) > 0 || r.Lock != "" {
			return remoteTaskConfig{}, fmt.Errorf("%w: team tasks require the restricted executor with its local checkout reservation", ErrRejected)
		}
		if _, err := offeredTeamModel(p.Models, r.Model); err != nil {
			return remoteTaskConfig{}, err
		}
		return remoteTaskConfig{broker: roster.Route, peer: NetPeer{ID: p.ID, Name: p.Network + " / " + p.Name}}, nil
	}
	return remoteTaskConfig{}, fmt.Errorf("%w: team executor is offline or this project is not offered", ErrRejected)
}
func (s *Store) TeamOffer(route, network, computer string) (broker.TeamOffer, error) {
	o := broker.TeamOffer{Network: network, Name: computer}
	g, err := s.TeamGrant()
	if err != nil || g.Route != route || g.Policy == "deny" {
		return o, err
	}
	paused, err := s.Paused()
	if err != nil || paused {
		return o, err
	}
	if s.split == nil {
		err = refuseBusyCheckout(s.db, g.Folder)
	} else {
		err = s.eachProjectStore(func(project *Store) error { return refuseBusyCheckout(project.db, g.Folder) })
	}
	if errors.Is(err, ErrRejected) {
		return o, nil
	}
	if err != nil {
		return o, err
	}
	models, err := teamModels(s.db, g)
	if err != nil || len(models) == 0 {
		return o, err
	}
	o.Source, o.Project, o.Models = g.Source, g.Project, models
	return o, nil
}

func teamModels(q teamReader, g TeamGrant) ([]string, error) {
	var models string
	err := q.QueryRow(`SELECT a.models FROM computer_agents a JOIN project_folders f ON f.computer=a.computer JOIN projects p ON p.name=f.project
 WHERE f.computer=(SELECT value FROM meta WHERE key='computer_id') AND f.project=? AND f.folder=? AND p.removed_at IS NULL AND a.provider='claude' AND a.paused=0`, g.Project, g.Folder).Scan(&models)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return splitModels(models), err
}

func offeredTeamModel(models []string, model string) (string, error) {
	if len(models) == 0 || (model != "" && !slices.Contains(models, model)) {
		return "", fmt.Errorf("%w: receiving network does not offer this executor or model", ErrRejected)
	}
	if model == "" {
		model = models[0]
	}
	return model, modelAllowed("claude", model, models)
}

func teamStartOp(route, from, task string) string {
	return safeNetOp(route + "." + from + ".start." + task)
}
func teamKey(route, peer, task string) string {
	return "team_request:" + route + ":" + peer + ":" + task
}

type TeamRequest struct {
	Route      string           `json:"route"`
	From       string           `json:"from"`
	Frame      broker.TeamFrame `json:"frame"`
	Decision   string           `json:"decision"`
	Generation string           `json:"generation"`
}

// The local queue owns pending approvals. Committing them with the inbox
// cursor lets later results and cancellations pass an unanswered request.
func (s *Store) ReceiveTeam(route string, m broker.Message) error {
	var f broker.TeamFrame
	if err := json.Unmarshal(m.Body, &f); err != nil || !f.Valid() {
		return ErrRejected
	}
	if f.Kind == "start" {
		return s.tx(func(tx *sql.Tx) error {
			g, err := teamGrant(tx)
			if err != nil {
				return err
			}
			decision := "deny"
			if g.Route == route && g.Source == m.From && g.Project == f.Project {
				decision = g.Policy
			}
			req := TeamRequest{route, m.From, f, decision, g.Generation}
			raw, err := json.Marshal(req)
			if err != nil {
				return err
			}
			key := teamKey(route, m.From, f.Task)
			_, err = tx.Exec("INSERT OR IGNORE INTO meta(key,value) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM meta WHERE key=?)", key, string(raw), "admitted:"+key)
			if err != nil {
				return err
			}
			return advanceNetCursor(tx, route, m.Seq)
		})
	}
	if f.Kind == "cancel" {
		var closed bool
		err := s.tx(func(tx *sql.Tx) error {
			key := teamKey(route, m.From, f.Task)
			var r TeamRequest
			if err := readTeamJSON(tx, key, &r); err != nil || r.Decision == "" {
				return err
			}
			// Admission may already have committed just before a restart.
			// In that case the cancellation must reach the ordinary task record.
			var admitted bool
			if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM net_applied WHERE op_id=?)", teamStartOp(route, m.From, f.Task)).Scan(&admitted); err != nil || admitted {
				return err
			}
			r.Decision = "cancelled"
			if err := writeTeamJSON(tx, "admitted:"+key, r); err != nil {
				return err
			}
			if _, err := tx.Exec("DELETE FROM meta WHERE key=?", key); err != nil {
				return err
			}
			from := netLink{broker: route, peer: m.From, task: f.Task}
			if err := enqueueStartReply(tx, from, "event", netBody{Event: "cancelled", State: "cancelled", Audience: AudienceCoordinator, Text: "cancelled before admission"}); err != nil {
				return err
			}
			closed = true
			return advanceNetCursor(tx, route, m.Seq)
		})
		if err != nil || closed {
			return err
		}
	}
	body := netBody{Kind: f.Kind, Task: f.Task, Mirror: f.Mirror, LaunchPending: f.LaunchPending, Reason: f.Reason, Text: f.Text, Question: f.Question, Event: f.Event, State: f.State, Audience: f.Audience}
	if f.Kind == "answer" {
		body.By = f.Audience
		body.OpID = safeNetOp("team.answer." + m.OpID)
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	return s.ApplyNet(route, NetIncoming{Seq: m.Seq, From: m.From, OpID: safeNetOp(route + "." + m.From + "." + m.OpID), Body: raw})
}
func (s *Store) TeamRequests(route string) ([]TeamRequest, error) {
	rows, err := s.db.Query("SELECT value FROM meta WHERE key GLOB ? ORDER BY rowid", "team_request:"+route+":*")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []TeamRequest
	for rows.Next() {
		var raw string
		var r TeamRequest
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}
func (s *Store) DecideTeam(route, from, task string, on bool) error {
	return s.tx(func(tx *sql.Tx) error {
		key := teamKey(route, from, task)
		var r TeamRequest
		if err := readTeamJSON(tx, key, &r); err != nil {
			return err
		}
		if r.Decision != "ask" {
			return ErrRejected
		}
		r.Decision = "deny"
		if on {
			r.Decision = "allow"
		}
		return writeTeamJSON(tx, key, r)
	})
}
func (s *Store) AdmitTeam(r TeamRequest) error {
	g, err := s.TeamGrant()
	if err != nil {
		return err
	}
	if r.Decision == "ask" && g.Generation == r.Generation {
		return nil
	}
	f := r.Frame
	body := netBody{Kind: "start", Task: f.Task, Project: f.Project, Agent: f.Agent, Model: f.Model, Title: f.Title, Text: f.Text, Access: "standard"}
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	if err = s.ApplyNet(r.Route, NetIncoming{From: r.From, OpID: teamStartOp(r.Route, r.From, f.Task), Body: raw}); err != nil {
		return err
	}
	// Keep the decision for dispatch. Completed admissions need no polling.
	return s.tx(func(tx *sql.Tx) error {
		key := teamKey(r.Route, r.From, f.Task)
		if _, err := tx.Exec("INSERT OR REPLACE INTO meta(key,value) SELECT ?,value FROM meta WHERE key=?", "admitted:"+key, key); err != nil {
			return err
		}
		_, err := tx.Exec("DELETE FROM meta WHERE key=?", key)
		return err
	})
}
func checkTeamGrant(q teamReader, from netLink, project string) (TeamGrant, error) {
	g, err := teamGrant(q)
	if err != nil {
		return g, err
	}
	key := teamKey(from.broker, from.peer, from.task)
	var r TeamRequest
	if err = readTeamJSON(q, key, &r); err != nil {
		return g, err
	}
	if r.Route == "" {
		if err = readTeamJSON(q, "admitted:"+key, &r); err != nil {
			return g, err
		}
	}
	if g.Route != from.broker || g.Project != project || g.Source != from.peer || g.Policy == "deny" || g.Generation != r.Generation || r.Decision != "allow" {
		return g, fmt.Errorf("%w: receiving network did not authorize this assignment", ErrRejected)
	}
	return g, nil
}

// Strip local-only fields before sending. Raw peer messages are never
// forwarded to the gateway, even for an allowed operation.
func TeamOutgoing(m NetOutgoing) (broker.TeamFrame, bool) {
	var b netBody
	if json.Unmarshal(m.Body, &b) != nil {
		return broker.TeamFrame{}, false
	}
	return teamFrame(b)
}

func teamFrame(b netBody) (broker.TeamFrame, bool) {
	kind := b.Kind
	if kind == "start_with_access" {
		kind = "start"
	}
	f := broker.TeamFrame{Kind: kind, Task: b.Task}
	switch kind {
	case "start":
		f.Project, f.Agent, f.Title, f.Text, f.Model = b.Project, b.Agent, b.Title, b.Text, b.Model
	case "accepted":
		f.Mirror, f.LaunchPending = b.Mirror, b.LaunchPending
	case "refused", "answer_refused":
		f.Reason, f.Question, f.State = b.Reason, b.Question, b.State
	case "event":
		f.Event, f.Audience, f.Text, f.State, f.Question = b.Event, b.Audience, b.Text, b.State, b.Question
	case "answer":
		f.Text, f.Question, f.Audience = b.Text, b.Question, b.By
	case "cancel":
	default:
		return f, false
	}
	return f, f.Valid()
}
