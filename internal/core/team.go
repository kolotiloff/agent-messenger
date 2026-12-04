// A team route is deliberately absent from net_peers. Device administration,
// shared chats and network identity rebinding are never available on it.
package core

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/broker"
)

const allTeamSources = "*"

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

// An empty project with an explicit team-wide source covers local checkouts.
func (g TeamGrant) allProjects() bool { return g.Source == allTeamSources && g.Project == "" }

func (g TeamGrant) projectFolder(q teamReader, project string) (string, error) {
	if !g.allProjects() {
		if g.Project == project {
			return g.Folder, nil
		}
		return "", nil
	}
	var folder string
	err := q.QueryRow(`SELECT f.folder FROM project_folders f JOIN projects p ON p.name=f.project
 WHERE f.computer=(SELECT value FROM meta WHERE key='computer_id') AND f.project=? AND p.removed_at IS NULL`, project).Scan(&folder)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return folder, err
}
func (s *Store) TeamGrant() (TeamGrant, error) { return teamGrant(s.db) }

// RenameTeamNetwork compares the displayed label, including the computer-name
// fallback, in the same transaction that updates the saved label.
func (s *Store) RenameTeamNetwork(previous, name string) error {
	if name != "" && !broker.ValidTeamName(name) {
		return ErrRejected
	}
	return s.tx(func(tx *sql.Tx) error {
		g, err := teamGrant(tx)
		if err != nil {
			return err
		}
		current := g.Network
		if current == "" {
			current, err = computerName(tx)
			if err != nil {
				return err
			}
		}
		if current != previous {
			return errors.New("Название сети изменилось. Проверьте текущее название.")
		}
		g.Network = name
		return writeTeamJSON(tx, "team_grant", g)
	})
}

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
			if g.Route == "" {
				return errors.New("выберите сеть отправителя")
			}
			// A team-wide choice can be saved before the first roster arrives.
			// Admission still requires the sender to appear on the current route.
			if g.Source != allTeamSources {
				var roster TeamRoster
				if err := readTeamJSON(tx, "team_roster", &roster); err != nil {
					return err
				}
				if roster.Route != g.Route || !slices.ContainsFunc(roster.Peers, func(p broker.TeamPeer) bool { return p.ID == g.Source }) {
					return errors.New("выберите сеть отправителя")
				}
			}
			if !g.allProjects() {
				id, err := localComputer(tx)
				if err != nil {
					return err
				}
				if err = tx.QueryRow("SELECT folder FROM project_folders JOIN projects ON name=project WHERE project=? AND computer=? AND removed_at IS NULL", g.Project, id).Scan(&folder); err != nil || folder == "" {
					return errors.New("выберите проект с рабочей копией на этом компьютере")
				}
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
		if (v.Project == project || slices.Contains(v.Projects, project)) && time.Now().Unix()-v.Seen <= 60 && len(v.Models) > 0 {
			peers = append(peers, v)
		}
	}
	return peers
}

// A team-wide grant still requires a current member on the same team route.
func (g TeamGrant) permitsSource(q teamReader, route, source string) (bool, error) {
	if g.Route != route || source == "" {
		return false, nil
	}
	if g.Source != allTeamSources {
		return g.Source == source, nil
	}
	peer, err := teamContact(q, netLink{broker: route, peer: source})
	return peer != nil, err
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
	projects := []Project{{Name: g.Project, Folder: g.Folder}}
	if g.allProjects() {
		projects, err = s.Projects()
		if err != nil {
			return o, err
		}
	}
	// A busy checkout suppresses only projects sharing that folder.
	busy := map[string]bool{}
	readBusy := func(store *Store) error {
		rows, e := store.db.Query("SELECT DISTINCT folder FROM tasks WHERE remote_peer IS NULL AND state NOT IN ('done','failed','cancelled') AND folder IS NOT NULL")
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var folder string
			if e = rows.Scan(&folder); e != nil {
				return e
			}
			busy[folder] = true
		}
		return rows.Err()
	}
	if s.split == nil {
		err = readBusy(s)
	} else {
		err = s.eachProjectStore(readBusy)
	}
	if err != nil {
		return o, err
	}
	for _, p := range projects {
		if p.Folder == "" || busy[p.Folder] || !broker.ValidTeamName(p.Name) {
			continue
		}
		g.Project, g.Folder = p.Name, p.Folder
		models, err := teamModels(s.db, g)
		if err != nil {
			return o, err
		}
		if len(models) == 0 {
			continue
		}
		if o.Project == "" {
			o.Project, o.Models = p.Name, models
		} else {
			o.Projects = append(o.Projects, p.Name)
		}
	}
	if o.Project == "" {
		return o, nil
	}
	if g.Source != allTeamSources {
		o.Source = g.Source
	}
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
	Checkout   string           `json:"checkout_digest,omitempty"`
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
			permitted, err := g.permitsSource(tx, route, m.From)
			if err != nil {
				return err
			}
			folder, err := g.projectFolder(tx, f.Project)
			if err != nil {
				return err
			}
			if permitted && folder != "" {
				decision = g.Policy
			}
			req := TeamRequest{Route: route, From: m.From, Frame: f, Decision: decision, Generation: g.Generation}
			if g.allProjects() && folder != "" {
				req.Checkout = fmt.Sprintf("%x", sha256.Sum256([]byte(folder)))
			}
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
	permitted, err := g.permitsSource(q, from.broker, from.peer)
	if err != nil {
		return g, err
	}
	folder, err := g.projectFolder(q, project)
	if err != nil {
		return g, err
	}
	if g.allProjects() && r.Checkout != fmt.Sprintf("%x", sha256.Sum256([]byte(folder))) {
		return g, ErrRejected
	}
	if !permitted || folder == "" || r.Frame.Project != project || g.Policy == "deny" || g.Generation != r.Generation || r.Decision != "allow" {
		return g, fmt.Errorf("%w: receiving network did not authorize this assignment", ErrRejected)
	}
	g.Project, g.Folder = project, folder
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
