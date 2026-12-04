// Team membership is separate from device membership. A team credential can
// publish one offered host and exchange only assignment frames.
package broker

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var teamMemberID = regexp.MustCompile("^team-[0-9a-f]{32}$")
var teamTaskID = regexp.MustCompile("^task-[0-9a-f]{16}$")
var errTeamJoined = errors.New("сеть уже входит в команду")
var errTeamAddress = errors.New("У сервера сети пока нет адреса для приглашений. Проверьте настройки в разделе «Моя сеть» → «Свой сервер».")
var errTeamFormat = errors.New("шлюз не поддерживает формат запроса")
var errTeam = errors.New("шлюз отклонил командный запрос")

// ValidTeamName uses the same printable alias rules for the local grant and the gateway.
func ValidTeamName(name string) bool { return validDeviceName(name) }

type TeamPeer struct {
	ID       string   `json:"id"`
	Network  string   `json:"network"`
	Name     string   `json:"name"`
	Version  string   `json:"version,omitempty"`
	Seen     int64    `json:"seen"`
	Project  string   `json:"project,omitempty"`
	Projects []string `json:"projects,omitempty"`
	Models   []string `json:"models,omitempty"`
}
type TeamOffer struct {
	Network  string   `json:"network"`
	Name     string   `json:"name"`
	Version  string   `json:"version,omitempty"`
	Source   string   `json:"source,omitempty"`
	Project  string   `json:"project,omitempty"`
	Projects []string `json:"projects,omitempty"`
	Models   []string `json:"models,omitempty"`
}

// No session, path, worker configuration, tool name or execution role is a
// wire field. Decode strictly before any frame can enter the local queue.
type TeamFrame struct {
	Kind          string `json:"kind"`
	Task          string `json:"task"`
	Project       string `json:"project,omitempty"`
	Agent         string `json:"agent,omitempty"`
	Model         string `json:"model,omitempty"`
	Title         string `json:"title,omitempty"`
	Text          string `json:"text,omitempty"`
	Mirror        string `json:"mirror,omitempty"`
	Reason        string `json:"reason,omitempty"`
	Event         string `json:"event,omitempty"`
	State         string `json:"state,omitempty"`
	Audience      string `json:"audience,omitempty"`
	Question      string `json:"question,omitempty"`
	LaunchPending bool   `json:"launch_pending,omitempty"`
}

func (f TeamFrame) Valid() bool {
	if !teamTaskID.MatchString(f.Task) || len(f.Text) > 160000 || len(f.Title) > 2048 || len(f.Model) > 256 || len(f.Reason) > 4096 {
		return false
	}
	if f.Question != "" && !messageOp.MatchString(f.Question) {
		return false
	}
	allowed := TeamFrame{Kind: f.Kind, Task: f.Task}
	switch f.Kind {
	case "start":
		if !validDeviceName(f.Project) || f.Agent != "claude" || strings.TrimSpace(f.Text) == "" {
			return false
		}
		allowed.Project, allowed.Agent, allowed.Text, allowed.Title, allowed.Model = f.Project, f.Agent, f.Text, f.Title, f.Model
	case "event":
		if f.Event == "" || len(f.Event) > 64 || len(f.State) > 64 || (f.Audience != "owner" && f.Audience != "coordinator" && f.Audience != "log") {
			return false
		}
		allowed.Event, allowed.State, allowed.Audience, allowed.Text, allowed.Question = f.Event, f.State, f.Audience, f.Text, f.Question
	case "answer":
		if f.Question == "" || f.Text == "" || (f.Audience != "owner" && f.Audience != "coordinator") {
			return false
		}
		allowed.Question, allowed.Text, allowed.Audience = f.Question, f.Text, f.Audience
	case "accepted":
		if !teamTaskID.MatchString(f.Mirror) {
			return false
		}
		allowed.Mirror, allowed.LaunchPending = f.Mirror, f.LaunchPending
	case "refused":
		allowed.Reason = f.Reason
	case "answer_refused":
		allowed.Reason, allowed.Question, allowed.State = f.Reason, f.Question, f.State
	case "cancel":
	default:
		return false
	}
	return f == allowed
}

type TeamCall struct {
	Host    *teamHost  `json:"host,omitempty"`
	MoveID  string     `json:"move_id,omitempty"`
	Version int        `json:"version"`
	Action  string     `json:"action"`
	KeyHash string     `json:"key_hash,omitempty"`
	Offer   TeamOffer  `json:"offer,omitempty"`
	To      string     `json:"to,omitempty"`
	OpID    string     `json:"op_id,omitempty"`
	After   int64      `json:"after,omitempty"`
	Frame   *TeamFrame `json:"frame,omitempty"`
}
type TeamReply struct {
	Move     *teamMove     `json:"move,omitempty"`
	Install  bool          `json:"install,omitempty"`
	Page     *transferPage `json:"page,omitempty"`
	Name     string        `json:"name,omitempty"`
	Peers    []TeamPeer    `json:"peers,omitempty"`
	Messages []Message     `json:"messages,omitempty"`
	Recorded bool          `json:"recorded,omitempty"`
}
type TeamConnection struct {
	Invitation
	Name        string
	Owner       bool
	Key         string
	StableRoute string     `json:",omitempty"`
	Leaving     bool       `json:",omitempty"`
	Ready       *teamReady `json:",omitempty"`
	Since       string
}

func (c TeamConnection) Route() string {
	if c.StableRoute != "" {
		return c.StableRoute
	}
	return "team:" + c.BrokerID + ":" + hash(c.Secret)[:16]
}
func teamID(keyHash string) string  { return "team-" + keyHash[:32] }
func (c TeamConnection) ID() string { return teamID(hash(c.Key)) }
func (c TeamConnection) Link() string {
	raw, _ := json.Marshal([]string{c.BrokerID, c.Fingerprint, c.Secret, c.Name})
	return "https://" + c.Address + "/invite#" + base64.RawURLEncoding.EncodeToString(raw)
}
func parseTeamLink(link string) (TeamConnection, error) {
	var c TeamConnection
	u, err := url.Parse(link)
	if err != nil || u.Scheme != "https" || u.Path != "/invite" || u.User != nil || u.RawQuery != "" || validAddress(u.Host) != nil || len(link) > 2048 {
		return c, errTeam
	}
	raw, err := base64.RawURLEncoding.DecodeString(u.Fragment)
	var parts []string
	if err != nil || json.Unmarshal(raw, &parts) != nil || len(parts) != 4 || !brokerID.MatchString(parts[0]) || !hexKey.MatchString(parts[1]) || !hexKey.MatchString(parts[2]) || !validDeviceName(parts[3]) {
		return c, errTeam
	}
	c.Invitation = Invitation{Address: u.Host, BrokerID: parts[0], Fingerprint: parts[1], Secret: parts[2]}
	c.Name = parts[3]
	return c, nil
}
func (b *Broker) initTeam() error {
	_, err := b.db.Exec(`CREATE TABLE IF NOT EXISTS team_members(id TEXT PRIMARY KEY,key_hash TEXT UNIQUE NOT NULL,offer TEXT NOT NULL DEFAULT '{}',seen INTEGER NOT NULL DEFAULT 0,revoked INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS team_mail(seq INTEGER PRIMARY KEY,src TEXT NOT NULL,dst TEXT NOT NULL,op TEXT NOT NULL,task TEXT NOT NULL,kind TEXT NOT NULL,digest TEXT NOT NULL,body TEXT,UNIQUE(src,op));
 CREATE TABLE IF NOT EXISTS team_hosts(member TEXT PRIMARY KEY, host TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS team_installed(move TEXT PRIMARY KEY, key_hash TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS team_inbox ON team_mail(dst,seq);
 CREATE UNIQUE INDEX IF NOT EXISTS team_assignment ON team_mail(src,task) WHERE kind='start';`)
	return err
}
func (b *Broker) teamHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(405)
		return
	}
	key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || !hexKey.MatchString(key) {
		w.WriteHeader(403)
		return
	}
	var q TeamCall
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, MaxMessageBody))
	d.DisallowUnknownFields()
	if d.Decode(&q) != nil || d.Decode(new(any)) != io.EOF || q.Version != 1 {
		w.WriteHeader(400)
		return
	}
	tx, err := b.db.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(503)
		return
	}
	defer tx.Rollback()
	reply, err := teamExchange(tx, key, q, b.now().Unix())
	if err != nil {
		if errors.Is(err, ErrRecipient) {
			w.WriteHeader(http.StatusGone)
		} else if errors.Is(err, ErrMailboxFull) {
			w.WriteHeader(http.StatusTooManyRequests)
		} else if errors.Is(err, errTeam) || errors.Is(err, sql.ErrNoRows) {
			w.WriteHeader(403)
		} else {
			w.WriteHeader(503)
		}
		return
	}
	if tx.Commit() != nil {
		w.WriteHeader(503)
		return
	}
	writeJSON(w, 200, reply)
}
func teamExchange(tx *sql.Tx, key string, q TeamCall, now int64) (out TeamReply, err error) {
	if handled, reply, e := transferExchange(tx, key, q); handled || e != nil {
		return reply, e
	}
	if q.Action == "join" {
		var invite string
		if err = tx.QueryRow("SELECT value FROM meta WHERE key='team_invite_hash'").Scan(&invite); err != nil {
			return
		}
		if !hmac.Equal([]byte(invite), []byte(hash(key))) || !hexKey.MatchString(q.KeyHash) {
			return out, errTeam
		}
		id := teamID(q.KeyHash)
		var full bool
		if err = tx.QueryRow("SELECT COUNT(*)>=64 AND COUNT(CASE WHEN id=? THEN 1 END)=0 FROM team_members WHERE revoked=0", id).Scan(&full); err != nil {
			return
		}
		if full {
			return out, errTeam
		}
		_, err = tx.Exec("INSERT INTO team_members(id,key_hash) VALUES(?,?) ON CONFLICT(id) DO NOTHING", id, q.KeyHash)
		if err != nil {
			return
		}
		err = tx.QueryRow("SELECT value FROM meta WHERE key='team_name' AND EXISTS(SELECT 1 FROM team_members WHERE id=? AND revoked=0)", id).Scan(&out.Name)
		return
	}
	if q.Action == "leave" {
		result, e := tx.Exec("UPDATE team_members SET revoked=1 WHERE key_hash=?", hash(key))
		if e != nil {
			return out, e
		}
		n, e := result.RowsAffected()
		if e == nil && n == 0 {
			return out, errTeam
		}
		return out, e
	}
	var from string
	if err = tx.QueryRow("SELECT id FROM team_members WHERE key_hash=? AND revoked=0", hash(key)).Scan(&from); err != nil {
		return
	}
	switch q.Action {
	case "sync":
		if q.Host != nil {
			if !brokerID.MatchString(q.Host.BrokerID) || !hexKey.MatchString(q.Host.Fingerprint) || (q.Host.Address != "" && validAddress(q.Host.Address) != nil) {
				return out, errTeam
			}
			raw, _ := json.Marshal(q.Host)
			if _, err = tx.Exec("INSERT INTO team_hosts(member,host) VALUES(?,?) ON CONFLICT(member) DO UPDATE SET host=excluded.host", from, string(raw)); err != nil {
				return
			}
		}
		p := q.Offer
		if !validDeviceName(p.Name) || !validDeviceName(p.Network) || len(p.Models) > 128 || (p.Source != "" && (!teamMemberID.MatchString(p.Source) || !validDeviceName(p.Project))) ||
			(p.Version != "" && !versionName.MatchString(p.Version)) {
			return out, errTeam
		}
		for _, project := range p.Projects {
			if !validDeviceName(project) || !validDeviceName(p.Project) {
				return out, errTeam
			}
		}
		for _, model := range p.Models {
			if !validModelSelection(model) {
				return out, errTeam
			}
		}
		raw, _ := json.Marshal(p)
		if _, err = tx.Exec("UPDATE team_members SET offer=?,seen=? WHERE id=?", string(raw), now, from); err != nil {
			return
		}
		rows, e := tx.Query("SELECT id,offer,seen FROM team_members WHERE revoked=0 AND id<>? AND seen>0 ORDER BY id", from)
		if e != nil {
			return out, e
		}
		for rows.Next() {
			var peer TeamPeer
			var offer TeamOffer
			var raw string
			if e = rows.Scan(&peer.ID, &raw, &peer.Seen); e != nil {
				rows.Close()
				return out, e
			}
			if e = json.Unmarshal([]byte(raw), &offer); e != nil {
				rows.Close()
				return out, e
			}
			peer.Name, peer.Network, peer.Version = offer.Name, offer.Network, offer.Version
			// A complete offer without a source is visible to every member.
			// Earlier gateways skip this offer and continue ordinary synchronization.
			if offer.Source == from || (offer.Source == "" && validDeviceName(offer.Project) && len(offer.Models) > 0) {
				peer.Project, peer.Projects, peer.Models = offer.Project, offer.Projects, offer.Models
			}
			out.Peers = append(out.Peers, peer)
		}
		if e = rows.Err(); e != nil {
			rows.Close()
			return out, e
		}
		rows.Close()
		if _, e = tx.Exec("UPDATE team_mail SET body=NULL WHERE dst=? AND seq<=? AND body IS NOT NULL", from, q.After); e != nil {
			return out, e
		}
		rows, e = tx.Query("SELECT seq,src,op,body FROM team_mail WHERE dst=? AND seq>? AND body IS NOT NULL ORDER BY seq LIMIT ?", from, q.After, InboxBatch)
		if e != nil {
			return out, e
		}
		defer rows.Close()
		for rows.Next() {
			var m Message
			var raw string
			if e = rows.Scan(&m.Seq, &m.From, &m.OpID, &raw); e != nil {
				return out, e
			}
			m.Body = []byte(raw)
			out.Messages = append(out.Messages, m)
		}
		err = rows.Err()
	case "send", "lookup":
		if !teamMemberID.MatchString(q.To) || !messageOp.MatchString(q.OpID) || q.Frame == nil || !q.Frame.Valid() {
			return out, errTeam
		}
		raw, _ := json.Marshal(q.Frame)
		var digest string
		var to string
		e := tx.QueryRow("SELECT dst,digest FROM team_mail WHERE src=? AND op=?", from, q.OpID).Scan(&to, &digest)
		if e == nil {
			if to != q.To || digest != hash(string(raw)) {
				return out, errTeam
			}
			out.Recorded = true
			return
		}
		if !errors.Is(e, sql.ErrNoRows) {
			return out, e
		}
		if q.Action == "lookup" {
			return
		}
		var active bool
		if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM team_members WHERE id=? AND revoked=0)", q.To).Scan(&active); err != nil {
			return
		}
		if !active {
			return out, ErrRecipient
		}
		var queued int
		if err = tx.QueryRow("SELECT COUNT(*) FROM team_mail WHERE src=? AND dst=? AND body IS NOT NULL", from, q.To).Scan(&queued); err != nil {
			return
		}
		if queued >= maxPendingPerSender {
			return out, ErrMailboxFull
		}
		// Follow-up operations must belong to the same assignment and direction.
		if q.Frame.Kind != "start" {
			source, destination := q.To, from
			if q.Frame.Kind == "answer" || q.Frame.Kind == "cancel" {
				source, destination = from, q.To
			}
			var linked bool
			if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM team_mail WHERE src=? AND dst=? AND task=? AND kind='start')", source, destination, q.Frame.Task).Scan(&linked); err != nil {
				return
			}
			if !linked {
				return out, errTeam
			}
		} else if q.OpID != "start."+q.Frame.Task {
			return out, errTeam
		}
		_, err = tx.Exec("INSERT INTO team_mail(src,dst,op,task,kind,digest,body) VALUES(?,?,?,?,?,?,?)", from, q.To, q.OpID, q.Frame.Task, q.Frame.Kind, hash(string(raw)), string(raw))
		out.Recorded = err == nil
	default:
		return out, errTeam
	}
	return
}
func (c TeamConnection) Call(ctx context.Context, q TeamCall) (TeamReply, error) {
	var result TeamReply
	q.Version = 1
	key := c.Key
	if q.Action == "join" {
		key = c.Secret
		q.KeyHash = hash(c.Key)
	}
	status, err := call(ctx, pinnedClient(c.Fingerprint), http.MethodPost, c.Address, "/v1/team", key, q, &result)
	if err == nil && status == http.StatusBadRequest {
		return result, errTeamFormat
	}
	if err == nil && status == http.StatusGone {
		return result, ErrRecipient
	}
	if err == nil && status == http.StatusTooManyRequests {
		return result, ErrMailboxFull
	}
	if err == nil && status != 200 {
		err = fmt.Errorf("%w (%d)", errTeam, status)
	}
	return result, err
}

// Membership lives in the network host's private database. Its random
// enrollment key is stable across a lost registration acknowledgement.
func (s *Service) TeamConnection() (c TeamConnection, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.broker == nil {
		return
	}
	return s.broker.teamConnection()
}

func (b *Broker) teamConnection() (c TeamConnection, err error) {
	var raw string
	err = b.db.QueryRow("SELECT value FROM meta WHERE key='team_connection'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return c, nil
	}
	if err == nil {
		err = json.Unmarshal([]byte(raw), &c)
	}
	return
}
func (s *Service) EnrollTeam(ctx context.Context, address, name, link string) error {
	s.op.Lock()
	defer s.op.Unlock()
	s.mu.Lock()
	b := s.broker
	s.mu.Unlock()
	if b == nil {
		return errors.New("Откройте настройки команды на компьютере, где запущен сервер вашей сети.")
	}
	if link == "" && address == "" && b.teamAddress != nil {
		address = b.teamAddress()
	}
	return b.enrollTeam(ctx, address, name, link)
}

func (b *Broker) enrollTeam(ctx context.Context, address, name, link string) error {
	b.teamEnroll.Lock()
	defer b.teamEnroll.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	old, err := b.teamConnection()
	if err != nil {
		return err
	}
	if old.Key != "" {
		return errTeamJoined
	}
	var c TeamConnection
	if link != "" {
		c, err = parseTeamLink(link)
		if err != nil {
			return err
		}
	} else {
		if !validDeviceName(name) {
			return errors.New("Укажите название команды.")
		}
		if address == "" {
			return errTeamAddress
		}
		u, e := url.Parse(address)
		if e != nil || u.Scheme != "https" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || validAddress(u.Host) != nil {
			return errors.New("укажите адрес HTTPS с портом своего сервера")
		}
		c.Address = u.Host
		c.Name = name
		c.Owner = true
		c.BrokerID = b.id
		c.Fingerprint = b.fingerprint
	}
	master, err := randomHex(32)
	if err != nil {
		return err
	}
	if _, err = b.db.Exec("INSERT OR IGNORE INTO meta(key,value) VALUES('team_identity',?)", master); err != nil {
		return err
	}
	if err = b.db.QueryRow("SELECT value FROM meta WHERE key='team_identity'").Scan(&master); err != nil {
		return err
	}
	if err := identify(ctx, pinnedClient(c.Fingerprint), c.Address, c.BrokerID); err != nil {
		return err
	}
	tx, err := b.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if c.Owner {
		c.Secret, err = randomHex(32)
		if err != nil {
			return err
		}
		if err = initializeGateway(tx, c.Name, c.Secret); err != nil {
			return err
		}
	}
	mac := hmac.New(sha256.New, []byte(master))
	mac.Write([]byte(c.Route()))
	c.Key = hex.EncodeToString(mac.Sum(nil))
	if c.Owner {
		if _, err = tx.Exec("INSERT INTO team_members(id,key_hash) VALUES(?,?)", c.ID(), hash(c.Key)); err != nil {
			return err
		}
	} else {
		if c.BrokerID == b.id {
			return errTeam
		}
		reply, e := c.Call(ctx, TeamCall{Action: "join"})
		if e != nil {
			return e
		}
		if reply.Name != c.Name {
			return errTeam
		}
	}
	c.Since = time.Now().UTC().Format(time.RFC3339)
	raw, _ := json.Marshal(c)
	if _, err = tx.Exec("INSERT INTO meta(key,value) VALUES('team_connection',?)", string(raw)); err != nil {
		return err
	}
	return tx.Commit()
}
