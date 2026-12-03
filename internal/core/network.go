package core

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	brokerapi "github.com/kolotiloff/agent-messenger/internal/broker"
	"github.com/kolotiloff/agent-messenger/internal/buildinfo"
	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
)

// Tasks between computers (T-037, D-041). The computer whose coordinator
// starts a task (the origin) keeps a remote task: it has no runs of its own,
// only the state the executing computer reports. The executing computer
// keeps an ordinary task of its own (a mirror) that runs exactly like a local
// one. Messages travel through the broker's mailbox:
//
//	origin → executor   start, answer, cancel
//	executor → origin   accepted, refused, event, answer_refused
//
// Every message is written to net_outbox in the same transaction as the
// change it reports, so a change and its message are never separated. The
// supervisor sends the outbox in order; sending the same message again after
// a lost answer is a delivery retry, deduplicated by the broker and by the
// receiver (net_applied). It never starts, answers or cancels anything a
// second time. A message the broker refuses because the other computer left
// the network fails a start (it certainly never ran there) and blocks a task
// whose answer or cancel was not delivered (what happens there is unknown).
//
// The executing computer runs another computer's task only if its owner
// turned this on (Q-014, off by default), the project exists there with a
// folder, and the agent is set up.
const networkSchema = `
CREATE TABLE IF NOT EXISTS net_outbox (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 broker TEXT NOT NULL,
 recipient TEXT NOT NULL,
 op_id TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL,
 task_id TEXT NOT NULL,
 body TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS net_applied (
 broker TEXT NOT NULL,
 sender TEXT NOT NULL,
 op_id TEXT NOT NULL,
 applied_at TEXT NOT NULL,
 PRIMARY KEY (broker, sender, op_id)
);
CREATE INDEX IF NOT EXISTS net_applied_op ON net_applied(op_id);
CREATE TABLE IF NOT EXISTS net_peers (
 peer TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 host INTEGER NOT NULL,
 age INTEGER NOT NULL,
 agents TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
`

// Columns that link a task to another computer.
var networkTaskColumns = [][3]string{
	{"tasks", "remote_broker", "TEXT"},
	{"tasks", "remote_peer", "TEXT"},
	{"tasks", "remote_task", "TEXT"},
	{"tasks", "origin_broker", "TEXT"},
	{"tasks", "origin_peer", "TEXT"},
	{"tasks", "origin_task", "TEXT"},
	// T-126: the other computer's name when the task was sent, kept for
	// when that computer is no longer in the network.
	{"tasks", "remote_name", "TEXT"},
}

// PeerFresh is how old, in seconds, a computer's last report may be for it
// to count as online.
const PeerFresh = 45

// NetAgent is one agent of another computer, as it reported it.
type NetAgent struct {
	Agent         string      `json:"agent"`
	Running       int         `json:"running"`
	Waiting       int         `json:"waiting_owner"`
	Models        []string    `json:"models,omitempty"`
	Limit         *AgentLimit `json:"limit,omitempty"`
	Authenticated bool        `json:"authenticated,omitempty"`
}

// NetPeer is another computer of this computer's network.
type NetPeer struct {
	ID   string
	Name string
	Host bool
	Age  int // seconds since its last report; -1 if it never reported
	// ContactAge is seconds since authenticated server contact, when known.
	ContactAge *int
	Agents     []NetAgent
	// Ready is what the computer reported about taking tasks (T-070); nil
	// when it did not (an older version).
	Ready *NetReady
	// Usage is what the tasks that ran on it spent, by day and agent
	// (T-076); nil when it did not report it (an older version).
	Usage []UsageDayAgent
	// Reconnecting: the computer was in the network a moment ago and has
	// not reported since this computer or the server restarted (T-092). A
	// task for it waits in the server's mailbox until it is back.
	Reconnecting bool
	// Version is the program version the computer reported (T-078); empty
	// for an older version.
	Version string
	// UpdatePending: the computer is waiting to install a Messenger update
	// and takes no new tasks (T-155). False when it did not say.
	UpdatePending   bool
	UpdateRequestID string
	// Computer is the computer's own lasting id (T-132): it stays the same
	// when the computer joins another network, where its peer id is new.
	// Empty for a computer before 0.61.
	Computer string
	// Outbox is what it had not sent at its last report (T-150); nil for a
	// computer before 0.67.
	Outbox *NetOutbox
	// Workers is what it ran for other computers (T-149); nil for a
	// computer before 0.67.
	Workers *NetWorkers
}

// reconnectGrace is how long a computer that left the server's list stays
// listed as reconnecting.
const reconnectGrace = 15 * time.Minute

// NetReady says whether a computer runs tasks from other computers and for
// which projects it has a folder.
type NetReady struct {
	Accept   bool     `json:"accept"`
	Projects []string `json:"projects"`
}

// NetOutgoing is one message waiting to be sent.
type NetOutgoing struct {
	Seq  int64
	To   string
	OpID string
	Body []byte
	kind string
	task string
	file string
}

// NetIncoming is one message from another computer.
type NetIncoming struct {
	Seq  int64
	From string
	OpID string
	Body []byte
}

// netLink is the other side of a task.
type netLink struct{ broker, peer, task string }

type taskLinks struct {
	remote  *netLink // this computer started it; it runs on remote.peer
	origin  *netLink // another computer started it; it runs here
	byOwner bool
}

func taskLink(tx *sql.Tx, task string) (taskLinks, error) {
	var l taskLinks
	var rb, rp, rt, ob, op, ot sql.NullString
	err := tx.QueryRow(`SELECT remote_broker,remote_peer,remote_task,origin_broker,origin_peer,origin_task,COALESCE(sender_agent,'')=? FROM tasks WHERE id=?`, AudienceOwner, task).Scan(&rb, &rp, &rt, &ob, &op, &ot, &l.byOwner)
	if errors.Is(err, sql.ErrNoRows) {
		return l, fmt.Errorf("%w: unknown task", ErrRejected)
	}
	if err != nil {
		return l, err
	}
	if rp.Valid {
		l.remote = &netLink{rb.String, rp.String, rt.String}
	}
	if op.Valid {
		l.origin = &netLink{ob.String, op.String, ot.String}
	}
	return l, nil
}

// netBody is the content of a message. Task is always the origin's task ID.
type netBody struct {
	FileChanges []ReportFileChange `json:"file_changes,omitempty"`

	Attachments      []TaskAttachment `json:"attachments,omitempty"`
	Access           string           `json:"access,omitempty"`
	Kind             string           `json:"kind"`
	Task             string           `json:"task"`
	Project          string           `json:"project,omitempty"`
	Agent            string           `json:"agent,omitempty"`
	NoteComputer     string           `json:"note_computer,omitempty"`
	SenderAgent      string           `json:"sender_agent,omitempty"`
	SenderModel      string           `json:"sender_model,omitempty"`
	Title            string           `json:"title,omitempty"`
	TitleVersion     int64            `json:"title_version,omitempty"`
	ArchiveVersion   int64            `json:"archive_version,omitempty"`
	FinishedAt       string           `json:"finished_at,omitempty"`
	Description      string           `json:"description,omitempty"`
	Text             string           `json:"text,omitempty"`
	Model            string           `json:"model,omitempty"`
	CoordinatorModel bool             `json:"coordinator_model,omitempty"`
	ByOwner          bool             `json:"by_owner,omitempty"`
	Folder           string           `json:"folder,omitempty"`
	Mirror           string           `json:"mirror,omitempty"`
	Reason           string           `json:"reason,omitempty"`
	State            string           `json:"state,omitempty"`
	Detail           string           `json:"detail,omitempty"`
	Audience         string           `json:"audience,omitempty"`
	Event            string           `json:"event,omitempty"`
	Question         string           `json:"question,omitempty"`
	OpID             string           `json:"op_id,omitempty"`
	By               string           `json:"by,omitempty"`
	Failure          string           `json:"failure_reason,omitempty"`
	Reset            string           `json:"failure_reset,omitempty"`
	// Rules are the starting computer's worker rules (T-050). A computer
	// before preview.38 ignores them.
	Rules string `json:"rules,omitempty"`
	// Usage is the running computer's total for the task (T-058). A
	// computer before it ignores the field.
	Usage *TaskUsage `json:"usage,omitempty"`
	// LiveTokens is a cumulative observation for one attempt, never final usage.
	LiveTokens      *int64          `json:"live_tokens,omitempty"`
	RunOrdinal      int             `json:"run_ordinal,omitempty"`
	ContextSnapshot json.RawMessage `json:"context_snapshot,omitempty"`
	// DurationMS comes from the executing computer's own clock.
	DurationMS *int64 `json:"duration_ms,omitempty"`
	// Computer is the sender's lasting id (T-132), set on every message, so
	// the receiver finds the tasks it shares with that computer after the
	// network changed. A computer before 0.61 ignores it.
	Computer string `json:"computer,omitempty"`
	// Lock is the task's resource lock (T-072). A computer before it
	// ignores it.
	Lock          string `json:"lock,omitempty"`
	LaunchPending bool   `json:"launch_pending,omitempty"`
	// Lines is how many log lines a log request asks for (T-057).
	Lines     int    `json:"lines,omitempty"`
	CheckedAt string `json:"checked_at,omitempty"`
}

// netOpID is the broker's rule for an operation id. An id built from
// another computer's task or question id may break it; such an id is
// replaced by a stable hash so one message can never stop the outbox.
var netOpID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9:._-]{0,159}$`)

// netRef is what a task or question id from another computer may look like.
var netRef = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$`)

// remoteEventKinds are the task events another computer may forward; any
// other kind is ignored (audit 2026-11-09).
var remoteEventKinds = map[string]bool{"report": true, "question": true, "failed": true, "blocked": true, "interrupted": true, "cancelled": true, "answered": true, "continued": true, "started": true, "accepted": true, "cancel_refused": true, TaskEventWorkerStillRunning: true, TaskEventWorkerQuiet: true}

func safeNetOp(opID string) string {
	if netOpID.MatchString(opID) {
		return opID
	}
	sum := sha256.Sum256([]byte(opID))
	return "h." + hex.EncodeToString(sum[:20])
}

func enqueueNet(tx *sql.Tx, broker, to, opID, task string, b netBody) error {
	self, err := localComputer(tx)
	if err != nil {
		return err
	}
	return enqueueNetFrom(tx, self, broker, to, opID, task, b)
}

func enqueueNetFrom(tx *sql.Tx, self, broker, to, opID, task string, b netBody) error {
	if strings.HasPrefix(broker, "team:") {
		switch b.Kind {
		case "progress", "image", "ran_model", "output":
			return nil
		}
		if _, ok := teamFrame(b); !ok {
			return fmt.Errorf("%w: эта операция недоступна для командной задачи", ErrRejected)
		}
	}
	opID = safeNetOp(opID)
	b.Computer = self
	raw, err := json.Marshal(b)
	if err != nil {
		return err
	}
	if len(b.Attachments) > 0 && len(raw) > brokerapi.MaxMessageBody {
		return fmt.Errorf("%w: the network message exceeds %d KiB", ErrRejected, brokerapi.MaxMessageBody>>10)
	}
	_, err = tx.Exec(`INSERT INTO net_outbox(broker,recipient,op_id,kind,task_id,body,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(op_id) DO NOTHING`,
		broker, to, opID, b.Kind, task, string(raw), now())
	return err
}

func metaValue(tx interface{ QueryRow(string, ...any) *sql.Row }, key string) (string, error) {
	var v string
	err := tx.QueryRow(`SELECT value FROM meta WHERE key=?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

func setMeta(tx *sql.Tx, key, value string) error {
	_, err := tx.Exec(`INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value)
	return err
}

// ---- the network and its computers ----

// SetNetwork records the current network and its other computers, so the
// coordinator (a separate process) can list them and start tasks there. An
// empty broker means this computer is in no network.
func (s *Store) SetNetwork(broker, self string, peers []NetPeer) error {
	return s.tx(func(tx *sql.Tx) error {
		// Shared task lists belong to one network (T-047).
		var was string
		if err := tx.QueryRow(`SELECT COALESCE((SELECT value FROM meta WHERE key='net_broker'),'')`).Scan(&was); err != nil {
			return err
		}
		oldSelf, err := metaValue(tx, "net_self")
		if err != nil {
			return err
		}
		if was != broker || broker == "" || oldSelf != self {
			if _, err := tx.Exec(`DELETE FROM shared_chat_pages; DELETE FROM shared_chat_catalog; DELETE FROM shared_chat_readers`); err != nil {
				return err
			}
			if err := setMeta(tx, taskEditSharedKey, ""); err != nil {
				return err
			}
			if _, err := tx.Exec(`DELETE FROM net_tasks`); err != nil {
				return err
			}
		}
		if err := setMeta(tx, "net_broker", broker); err != nil {
			return err
		}
		if err := setMeta(tx, "net_self", self); err != nil {
			return err
		}
		// T-146: parked replies go again to computers listed now.
		if broker != "" {
			ids := make([]string, 0, len(peers))
			for _, p := range peers {
				if !p.Reconnecting {
					ids = append(ids, p.ID)
				}
			}
			if err := unparkFor(tx, broker, ids); err != nil {
				return err
			}
		}
		// T-092: a computer of the same network that is missing or has not
		// reported since a restart stays listed as reconnecting for a while,
		// with what it reported before.
		type oldPeer struct {
			p     NetPeer
			since string
		}
		old := map[string]oldPeer{}
		if was == broker && broker != "" {
			list, err := netPeers(tx)
			if err != nil {
				return err
			}
			for _, p := range list {
				var since string
				if err := tx.QueryRow(`SELECT missing_since FROM net_peers WHERE peer=?`, p.ID).Scan(&since); err != nil {
					return err
				}
				old[p.ID] = oldPeer{p, since}
			}
		}
		if _, err := tx.Exec(`DELETE FROM net_peers`); err != nil {
			return err
		}
		at := now()
		cutoff := time.Now().UTC().Add(-reconnectGrace).Format(time.RFC3339Nano)
		listed := map[string]bool{}
		for i := range peers {
			listed[peers[i].ID] = true
		}
		missing := map[string]string{}
		for id, o := range old {
			if listed[id] {
				continue
			}
			if o.since != "" && o.since < cutoff {
				continue
			}
			p := o.p
			p.Reconnecting, p.Age = true, -1
			p.ContactAge = nil
			peers = append(peers, p)
			if o.since == "" {
				missing[id] = at
			} else {
				missing[id] = o.since
			}
		}
		for i := range peers {
			p := &peers[i]
			o, known := old[p.ID]
			if listed[p.ID] && p.Age < 0 && len(p.Agents) == 0 && known && len(o.p.Agents) > 0 {
				if o.since != "" && o.since < cutoff {
					continue
				}
				p.Agents, p.Reconnecting = o.p.Agents, true
				if p.Ready == nil {
					p.Ready = o.p.Ready
				}
				if p.Usage == nil {
					p.Usage = o.p.Usage
				}
				missing[p.ID] = o.since
				if o.since == "" {
					missing[p.ID] = at
				}
			}
		}
		for _, p := range peers {
			if p.Agents == nil {
				p.Agents = []NetAgent{}
			}
			raw, _ := json.Marshal(p.Agents)
			ready := ""
			if p.Ready != nil {
				r, _ := json.Marshal(p.Ready)
				ready = string(r)
			}
			usage := ""
			if p.Usage != nil {
				u, _ := json.Marshal(p.Usage)
				usage = string(u)
			}
			outbox, workers := "", ""
			if p.Outbox != nil && !p.Reconnecting {
				o, _ := json.Marshal(p.Outbox)
				outbox = string(o)
			}
			if p.Workers != nil && !p.Reconnecting {
				w, _ := json.Marshal(p.Workers)
				workers = string(w)
			}
			request := ""
			if p.UpdatePending && netRef.MatchString(p.UpdateRequestID) {
				request = p.UpdateRequestID
				if previous, ok := old[p.ID]; ok && previous.p.UpdateRequestID == request && !previous.p.UpdatePending {
					// Presence may still contain the queued request that
					// this computer has already confirmed as cancelled.
					p.UpdatePending = false
				}
			}
			if _, err := tx.Exec(`INSERT INTO net_peers(peer,name,host,age,contact_age,agents,ready,usage,updated_at,missing_since,version,computer,outbox,workers,update_pending,update_request_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, p.ID, p.Name, boolInt(p.Host), p.Age, p.ContactAge, string(raw), ready, usage, at, missing[p.ID], clip(p.Version, 64), validComputer(p.Computer), outbox, workers, boolInt(p.UpdatePending), request); err != nil {
				return err
			}
		}
		// T-132: tasks shared with a computer follow it into this network.
		if s.split != nil {
			return s.refreshSplitPeers(tx, broker, peers)
		}
		if err := fillComputers(tx, broker, peers); err != nil {
			return err
		}
		for _, p := range peers {
			// Only a computer that reports now: an old entry of the same
			// computer (it joined again) must not take its tasks back.
			if p.Reconnecting || p.Age < 0 || p.Age > PeerFresh || validComputer(p.Computer) == "" {
				continue
			}
			if err := rebindComputer(tx, p.Computer, broker, p.ID); err != nil {
				return err
			}
		}
		return nil
	})
}

// NetPeers lists the other computers of the network, with ages counted to
// now.
func (s *Store) NetPeers() ([]NetPeer, error) {
	var out []NetPeer
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		out, err = netPeers(tx)
		return err
	})
	return out, err
}

func netPeers(tx *sql.Tx) ([]NetPeer, error) {
	return readNetPeers(tx, "ORDER BY host DESC, name, peer")
}

func readNetPeers(tx *sql.Tx, selection string, args ...any) ([]NetPeer, error) {
	rows, err := tx.Query(`SELECT peer,name,host,age,contact_age,agents,ready,usage,updated_at,missing_since!='',version,computer,outbox,workers,update_pending,update_request_id FROM net_peers `+selection, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []NetPeer{}
	for rows.Next() {
		var p NetPeer
		var host, pending int
		var agents, ready, usage, at, outbox, workers string
		if err := rows.Scan(&p.ID, &p.Name, &host, &p.Age, &p.ContactAge, &agents, &ready, &usage, &at, &p.Reconnecting, &p.Version, &p.Computer, &outbox, &workers, &pending, &p.UpdateRequestID); err != nil {
			return nil, err
		}
		p.Host, p.UpdatePending = host != 0, pending != 0
		_ = json.Unmarshal([]byte(agents), &p.Agents)
		if ready != "" {
			var r NetReady
			if json.Unmarshal([]byte(ready), &r) == nil {
				p.Ready = &r
			}
		}
		if usage != "" {
			if json.Unmarshal([]byte(usage), &p.Usage) != nil || p.Usage == nil {
				p.Usage = []UsageDayAgent{}
			}
		}
		if outbox != "" {
			var o NetOutbox
			if json.Unmarshal([]byte(outbox), &o) == nil {
				p.Outbox = &o
			}
		}
		if workers != "" {
			var w NetWorkers
			if json.Unmarshal([]byte(workers), &w) == nil {
				p.Workers = &w
			}
		}
		if when, err := time.Parse(time.RFC3339Nano, at); err == nil {
			elapsed := max(0, int(time.Since(when)/time.Second))
			if p.Age >= 0 {
				p.Age += elapsed
			}
			if p.ContactAge != nil {
				*p.ContactAge += elapsed
			}
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if err := reconcilePeerUpdates(tx, out); err != nil {
		return nil, err
	}
	return out, nil
}

func reconcilePeerUpdates(tx *sql.Tx, peers []NetPeer) error {
	if len(peers) == 0 {
		return nil
	}
	updates, err := netUpdates(tx)
	if err != nil {
		return err
	}
	byPeer := make(map[string]NetUpdate, len(updates))
	for _, update := range updates {
		byPeer[update.Computer] = update
	}
	now := time.Now()
	for i := range peers {
		peer := &peers[i]
		pending := peer.UpdatePending
		peer.Version, peer.UpdatePending = byPeer[peer.ID].PeerUpdateState(peer.Version, peer.UpdatePending, peer.UpdateRequestID, peer.Age, now)
		if pending && !peer.UpdatePending {
			peer.UpdateRequestID = ""
		}
	}
	return nil
}

func netPeer(tx *sql.Tx, id string) (NetPeer, bool, error) {
	peers, err := readNetPeers(tx, "WHERE peer=?", id)
	if err != nil {
		return NetPeer{}, false, err
	}
	if len(peers) == 0 {
		return NetPeer{}, false, nil
	}
	return peers[0], true, nil
}

// peerName names another computer for the window; its ID if it is not in
// the current list.
func peerName(tx *sql.Tx, id string) string {
	var name string
	if err := tx.QueryRow(`SELECT name FROM net_peers WHERE peer=?`, id).Scan(&name); err != nil || name == "" {
		return id
	}
	return name
}

// formerComputer names the other computer of a task from an earlier
// network when its name was not kept.
const formerComputer = "компьютер прежней сети"

// currentBroker is the network this computer is in now, or "".
func currentBroker(q interface {
	QueryRow(string, ...any) *sql.Row
}) (string, error) {
	var broker string
	err := q.QueryRow(`SELECT COALESCE((SELECT value FROM meta WHERE key='net_broker'),'')`).Scan(&broker)
	return broker, err
}

// linkComputer gives the window's id and name of a task's other computer.
// A peer id means a computer only within its own network, and «host» names
// whichever computer runs the server, so a task bound to an earlier network
// gets no id and no name here: after the server moved, its old «host» is
// another computer now (owner, 2026-11-24).
func linkComputer(machine *sql.Tx, link netLink) (id, name string, err error) {
	if strings.HasPrefix(link.broker, "team:") {
		peer, err := teamContact(machine, link)
		if peer == nil {
			return link.peer, link.peer, err
		}
		return link.peer, peer.Network + " / " + peer.Name, nil
	}
	broker, err := currentBroker(machine)
	if err != nil || broker == "" || broker != link.broker {
		return "", "", err
	}
	return link.peer, peerName(machine, link.peer), nil
}

// NetAccept reports whether this computer runs tasks that other computers
// of its network start. It is off until the owner turns it on (Q-014).
func (s *Store) NetAccept() (bool, error) {
	var on bool
	err := s.tx(func(tx *sql.Tx) error {
		v, err := metaValue(tx, "net_accept")
		// On unless the owner turned it off (D-056): every computer of the
		// network joined with the owner's invitation.
		on = v != "0"
		return err
	})
	return on, err
}

// SetNetAccept turns running other computers' tasks on or off. Turning it
// off refuses new tasks only; tasks already accepted continue.
func (s *Store) SetNetAccept(on bool) error {
	v := "0"
	if on {
		v = "1"
	}
	return s.tx(func(tx *sql.Tx) error { return setMeta(tx, "net_accept", v) })
}

// NetFullAccess reports whether tasks of other computers may run with the
// agent's «Любые команды» (T-094). On unless the owner turned it off
// (D-109): a computer that has just joined the network works as it is.
func (s *Store) NetFullAccess() (bool, error) {
	var on bool
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		on, err = netFullAccess(tx)
		return err
	})
	return on, err
}

func netFullAccess(tx *sql.Tx) (bool, error) {
	v, err := metaValue(tx, "net_full_access")
	return v != "0", err
}

// SetNetFullAccess turns «Любые команды для задач других компьютеров» on or
// off. It applies to new runs; a run already started keeps what it had.
func (s *Store) SetNetFullAccess(on bool) error {
	v := "0"
	if on {
		v = "1"
	}
	return s.tx(func(tx *sql.Tx) error { return setMeta(tx, "net_full_access", v) })
}

// ---- origin side ----

// netModelSettingsSince is the first build that reads a model selection with
// settings, such as claude-opus-5-5[effort=medium] (T-170, T-211).
const netModelSettingsSince = 72

func peerVersionText(version string) string {
	if version == "" {
		return "of an unknown older version"
	}
	return version
}

// usesCoordinatorModels marks the first release that accepts the model
// selected by the coordinator without consulting an executor-side list.
func usesCoordinatorModels(version string) bool {
	return version == "dev" || (buildinfo.IsRelease(version) && peerBuildAtLeast(version, 82))
}

// startRemoteTask records a task for another computer of the network and
// queues its start. Nothing runs here.
func startRemoteTask(tx *sql.Tx, r StartTaskRequest) (string, error) {
	cfg, err := prepareRemoteTask(tx, r)
	if err != nil {
		return "", err
	}
	self, err := localComputer(tx)
	if err != nil {
		return "", err
	}
	return recordRemoteTask(tx, r, self, cfg)
}

type remoteTaskConfig struct {
	broker        string
	peer          NetPeer
	centralModels bool
}

func prepareRemoteTask(tx *sql.Tx, r StartTaskRequest) (remoteTaskConfig, error) {
	var cfg remoteTaskConfig
	if strings.HasPrefix(r.Computer, "team-") {
		return teamTarget(tx, r)
	}
	broker, err := metaValue(tx, "net_broker")
	if err != nil {
		return cfg, err
	}
	if broker == "" {
		return cfg, fmt.Errorf("%w: this computer is in no network; computer must be this computer's id from list_agents", ErrRejected)
	}
	peer, ok, err := netPeer(tx, r.Computer)
	if err != nil {
		return cfg, err
	}
	if !ok {
		return cfg, fmt.Errorf("%w: unknown computer %q; list_agents shows the computers of the network", ErrRejected, r.Computer)
	}
	has := false
	for _, a := range peer.Agents {
		has = has || a.Agent == r.Provider
	}
	if !has {
		return cfg, fmt.Errorf("%w: agent %s is not set up on %s", ErrRejected, adapters.ProviderTitle(r.Provider), peer.Name)
	}
	if r.ByOwner && isChatCoordinatorRequest(r.Text) && !peerReadsChatCoordinator(peer.Version) {
		return cfg, fmt.Errorf("%w: update the selected computer to start a coordinator chat there", ErrRejected)
	}
	if r.Access != "" && (!buildinfo.IsRelease(peer.Version) || !peerBuildAtLeast(peer.Version, 118)) {
		return cfg, fmt.Errorf("%w: update the executor to build 118 or later before requesting per-task access", ErrRejected)
	}
	if len(r.Attachments) > 0 && (!buildinfo.IsRelease(peer.Version) || !peerBuildAtLeast(peer.Version, 120)) {
		return cfg, fmt.Errorf("%w: update the executor to build 120 or later before sending attachments", ErrRejected)
	}
	centralModels := usesCoordinatorModels(peer.Version)
	if centralModels {
		self, err := localComputer(tx)
		if err != nil {
			return cfg, err
		}
		models, err := coordinatorModelList(tx, self, r.Provider)
		if err != nil {
			return cfg, err
		}
		if err := modelAllowed(r.Provider, r.Model, splitModels(models)); err != nil {
			return cfg, err
		}
	}
	if peer.UpdatePending {
		return cfg, fmt.Errorf("%w: computer «%s» is waiting to install a Messenger update and takes no new tasks", ErrRejected, peer.Name)
	}
	if strings.Contains(r.Model, "[") && !peerBuildAtLeast(peer.Version, netModelSettingsSince) {
		// T-211: an older computer refuses such a name as invalid.
		return cfg, fmt.Errorf("%w: computer «%s» runs Messenger %s, which reads model settings such as [effort=…] only from build %d; update it with update_messenger first, or name the model without settings", ErrRejected, peer.Name, peerVersionText(peer.Version), netModelSettingsSince)
	}
	return remoteTaskConfig{broker, peer, centralModels}, nil
}

func recordRemoteTask(tx *sql.Tx, r StartTaskRequest, self string, cfg remoteTaskConfig) (string, error) {
	id, err := randomID()
	if err != nil {
		return "", err
	}
	id = "task-" + id[:16]
	at := now()
	title := taskTitle(r.Title, r.Text)
	sender, senderModel := startTaskSender(r)
	if _, err := tx.Exec(`INSERT INTO tasks(id,project,op_id,computer,provider,cli_path,environment,profile,folder,title,text,state,detail,created_at,updated_at,model,remote_broker,remote_peer,resource,remote_name,sender_agent,sender_model) VALUES (?,?,?,?,?,'','','','',?,?,'running',?,?,?,?,?,?,?,?,?,?)`,
		id, r.Project, r.OpID, r.Computer, r.Provider, title, r.Text, "sent to "+cfg.peer.Name+"; waiting for it to accept", at, at, r.Model, cfg.broker, r.Computer, r.Lock, cfg.peer.Name, sender, senderModel); err != nil {
		return "", err
	}
	if _, err := tx.Exec(`UPDATE tasks SET remote_computer=?,requested_access=? WHERE id=?`, validComputer(cfg.peer.Computer), r.Access, id); err != nil {
		return "", err
	}
	if err := insertTaskEvent(tx, r.Project, id, AudienceLog, "started", title, ""); err != nil {
		return "", err
	}
	// An older executor must never run a restricted request with its own defaults.
	kind := "start"
	if r.Access != "" {
		kind = "start_with_access"
	}
	if len(r.Attachments) > 0 {
		kind = "start_with_attachments"
	}
	if !strings.HasPrefix(cfg.broker, "team:") && r.ByOwner && isChatCoordinatorRequest(r.Text) {
		kind = chatCoordinatorStartKind
		if err := enableChatCoordinator(tx, r.Project, id, r.Text); err != nil {
			return "", err
		}
	}
	if err := putTaskAttachments(tx, id, r.Attachments); err != nil {
		return "", err
	}
	return id, enqueueNetFrom(tx, self, cfg.broker, r.Computer, "start."+id, id, netBody{Kind: kind, Attachments: r.Attachments, Access: r.Access, Task: id, Project: r.Project, Agent: r.Provider, Title: title, Text: r.Text, Model: r.Model, CoordinatorModel: cfg.centralModels, ByOwner: r.ByOwner, Rules: r.Rules, Lock: r.Lock, SenderAgent: sender, SenderModel: senderModel})
}

// answerRemoteTask sends an answer to the computer that runs the task.
func answerRemoteTask(machine, tx *sql.Tx, t Task, remote netLink, question, opID, text, by string, sender MessageSender) error {
	if _, err := tx.Exec(`UPDATE task_questions SET state='answered',answer=?,answer_op=?,answered_by=? WHERE id=?`, text, opID, by, question); err != nil {
		return err
	}
	contact, err := remoteComputer(machine, tx, t.ID, remote)
	if err != nil {
		return err
	}
	if err := setTaskState(tx, t.ID, "running", "answer sent to "+contact.Name); err != nil {
		return err
	}
	answeredFor := AudienceLog
	if by == AudienceOwner {
		answeredFor = AudienceOwner
	}
	if err := insertTaskEvent(tx, t.Project, t.ID, answeredFor, "answered", text, question, sender); err != nil {
		return err
	}
	// Older workers address their ordinary ask to the coordinator. Use the
	// audience they expect on the wire, while recording the owner here.
	if t.SenderAgent == AudienceOwner && t.State == "waiting_coordinator" {
		by = AudienceCoordinator
	}
	// The op id names this answer, not only the question: a question that
	// opens again after a refusal (row 26) gets a second answer.
	return enqueueTaskMessage(machine, tx, remote, "answer."+question+"."+opID, t.ID, opID, netBody{Kind: "answer", Task: t.ID, Question: question, OpID: opID, Text: text, By: by, SenderAgent: sender.Agent, SenderModel: sender.Model})
}

// cancelRemoteTask asks the computer that runs the task to cancel it. A
// start that has not left this computer yet is withdrawn: the task never
// ran anywhere, so it is cancelled at once.
// cancelAnswerWait is how long a cancel sent to another computer may go
// unanswered before the owner can close the task here (T-131).
var cancelAnswerWait = 2 * time.Minute

func cancelRemoteTask(machine, tx *sql.Tx, t Task, remote netLink) (string, error) {
	switch t.State {
	case "running", "waiting_coordinator", "waiting_owner", "blocked", "interrupted":
	default:
		return t.State, fmt.Errorf("%w: task is %s", ErrRejected, t.State)
	}
	if strings.HasPrefix(remote.broker, "team:") {
		if t.CancelRequested {
			return "cancelling", nil
		}
		if _, err := tx.Exec("UPDATE tasks SET cancel_requested=1,updated_at=?,version=version+1 WHERE id=?", now(), t.ID); err != nil {
			return "", err
		}
		return "cancelling", enqueueNet(tx, remote.broker, remote.peer, "cancel."+t.ID, t.ID, netBody{Kind: "cancel", Task: t.ID})
	}
	res, err := tx.Exec(`DELETE FROM net_outbox WHERE op_id=?`, "start."+t.ID)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n == 1 {
		if err := setTaskState(tx, t.ID, "cancelled", "cancelled before it was sent to the other computer"); err != nil {
			return "", err
		}
		return "cancelled", insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "cancelled", "the task was cancelled before it reached the other computer", "")
	}
	// T-131: no process of this computer runs the task, so it can always be
	// closed here: when that computer is out of reach, when the outcome
	// there is already unknown, or when a cancel was asked for and no
	// answer came. What happened there stays unknown; a cancel still goes
	// out if that computer is in this network, for when it is back.
	contact, err := remoteComputer(machine, tx, t.ID, remote)
	if err != nil {
		return "", err
	}
	if t.CancelRequested && !contact.Silent && !contact.Lost {
		return "cancelling", nil
	}
	op := "cancel." + t.ID
	previous, err := metaValue(tx, "net_continue_prev:"+t.ID)
	if err != nil {
		return "", err
	}
	if previous != "" {
		op += "." + strconv.Itoa(t.Version)
	}
	// A task the other computer never accepted, or whose cancel it never
	// answered, closes at once too: nothing here runs it.
	if contact.Lost || contact.Silent || t.State == "blocked" || t.State == "interrupted" {
		why := remoteCloseUnconfirmedPrefix + " what happened on " + contact.Name + " is unknown"
		if err := setTaskState(tx, t.ID, "cancelled", why); err != nil {
			return "", err
		}
		if _, err := tx.Exec(`UPDATE tasks SET remote_duration_ms=NULL WHERE id=?`, t.ID); err != nil {
			return "", err
		}
		if err := insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "cancelled", "the owner closed this task here; what happened on "+contact.Name+" is unknown", ""); err != nil {
			return "", err
		}
		broker, err := metaValue(machine, "net_broker")
		if err != nil {
			return "", err
		}
		if broker == remote.broker && !t.CancelRequested {
			return "cancelled", enqueueNet(tx, remote.broker, remote.peer, op, t.ID, netBody{Kind: "cancel", Task: t.ID})
		}
		return "cancelled", nil
	}
	if _, err := tx.Exec(`UPDATE tasks SET cancel_requested=1,updated_at=?,version=version+1 WHERE id=?`, now(), t.ID); err != nil {
		return "", err
	}
	return "cancelling", enqueueNet(tx, remote.broker, remote.peer, op, t.ID, netBody{Kind: "cancel", Task: t.ID})
}

// ---- executing side ----

// forwardTaskEvent queues an event of a task that another computer started.
func forwardTaskEvent(tx *sql.Tx, o netLink, task, audience, kind, text, question string, changes []ReportFileChange) error {
	var state, detail string
	var reason, reset, finished sql.NullString
	if err := tx.QueryRow(`SELECT state,detail,failure_reason,failure_reset,finished_at FROM tasks WHERE id=?`, task).Scan(&state, &detail, &reason, &reset, &finished); err != nil {
		return err
	}
	id, err := randomID()
	if err != nil {
		return err
	}
	usage, err := taskUsage(tx, task)
	if err != nil {
		return err
	}
	var duration *int64
	if finished.Valid && (state == "done" || state == "failed" || state == "cancelled") {
		started, err := taskStartedAt(tx, task)
		if err != nil {
			return err
		}
		duration = taskDurationMS(started, finished.String)
	}
	return enqueueNet(tx, o.broker, o.peer, "event."+id, task, netBody{Kind: "event", Task: o.task, State: state, Detail: clip(detail, 2000), Audience: audience, Event: kind, Text: text, Question: question, Failure: reason.String, Reset: reset.String, Usage: usage, DurationMS: duration, FileChanges: changes})
}

// ---- sending ----

// HasRunningNetworkTasks reports whether the mailbox may be carrying live output.
func (s *Store) HasRunningNetworkTasks(ctx context.Context) bool {
	active := func(db *sql.DB) bool {
		var running bool
		err := db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM tasks
 WHERE state='running' AND (remote_peer IS NOT NULL OR origin_peer IS NOT NULL))`).Scan(&running)
		return err == nil && running
	}
	if s.split == nil {
		return active(s.db)
	}
	files, err := splitProjectFiles(ctx, s.db)
	if err != nil {
		return false
	}
	for _, file := range files {
		db, err := s.split.open(file)
		if err == nil && active(db) {
			return true
		}
	}
	return false
}

// NetPending lists the messages waiting to be sent in the network, oldest
// first.
func (s *Store) NetPending(broker string, limit int) ([]NetOutgoing, error) {
	return s.NetPendingExcept(broker, limit, nil)
}

// NetPendingExcept is NetPending without the messages to the recipients
// in skip, so a computer whose mailbox is full cannot hold back the
// messages to the others behind its own (T-137).
func (s *Store) NetPendingExcept(broker string, limit int, skip []string) ([]NetOutgoing, error) {
	if s.split != nil {
		messages, err := splitNetPending(context.Background(), s.db, s.split.open, broker, limit, skip)
		if err != nil {
			return nil, err
		}
		out := make([]NetOutgoing, 0, len(messages))
		for _, message := range messages {
			record := message.NetOutgoing
			record.file = message.file
			out = append(out, record)
		}
		return out, nil
	}
	return pendingNetMessages(context.Background(), s.db, broker, limit, skip)
}

func pendingNetMessages(ctx context.Context, db *sql.DB, broker string, limit int, skip []string) ([]NetOutgoing, error) {
	return pendingNetMessagesAfter(ctx, db, broker, limit, skip, sql.NullInt64{})
}

func pendingNetMessagesAfter(ctx context.Context, db *sql.DB, broker string, limit int, skip []string, after sql.NullInt64) ([]NetOutgoing, error) {
	query := `SELECT seq,recipient,op_id,body,kind,task_id FROM net_outbox WHERE broker=?`
	args := []any{broker}
	if after.Valid {
		query += ` AND seq>?`
		args = append(args, after.Int64)
	}
	if len(skip) > 0 {
		query += ` AND recipient NOT IN (?` + strings.Repeat(`,?`, len(skip)-1) + `)`
		for _, r := range skip {
			args = append(args, r)
		}
	}
	args = append(args, limit)
	rows, err := db.QueryContext(ctx, query+` ORDER BY seq LIMIT ?`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []NetOutgoing
	for rows.Next() {
		var m NetOutgoing
		var body string
		if err := rows.Scan(&m.Seq, &m.To, &m.OpID, &body, &m.kind, &m.task); err != nil {
			return nil, err
		}
		m.Body = []byte(body)
		out = append(out, m)
	}
	return out, rows.Err()
}

// NetSent removes a message the broker stored.
func (s *Store) NetSent(seq int64) error {
	if s.split != nil {
		return fmt.Errorf("%w: a project delivery requires its outbox identity", ErrRejected)
	}
	_, err := s.db.Exec(`DELETE FROM net_outbox WHERE seq=?`, seq)
	return err
}

// NetDeliverySent acknowledges exactly the message selected by NetPending.
func (s *Store) NetDeliverySent(message NetOutgoing) error {
	if s.split == nil {
		return acknowledgeNetDelivery(context.Background(), s.db, message)
	}
	return splitNetSent(context.Background(), s.db, s.split.open, splitNetMessage{NetOutgoing: message, file: message.file})
}

func acknowledgeNetDelivery(ctx context.Context, db *sql.DB, message NetOutgoing) error {
	const remove = `DELETE FROM net_outbox WHERE seq=? AND op_id=?`
	if message.kind != "cancel" {
		_, err := db.ExecContext(ctx, remove, message.Seq, message.OpID)
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, remove, message.Seq, message.OpID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil || n == 0 {
		return err
	}
	// Wake the task list when the broker accepts a stop request, before the
	// executing computer sends any task event of its own.
	if _, err := tx.ExecContext(ctx, `INSERT INTO window_revisions(scope,item,revision)
 SELECT 'project',project,1 FROM tasks WHERE id=?
 ON CONFLICT(scope,item) DO UPDATE SET revision=revision+1`, message.task); err != nil {
		return err
	}
	return tx.Commit()
}

// ReleaseAbsentOutbox retires messages aimed at a computer that is not in
// the network, once they have waited out the reconnect grace (T-174). A
// computer that is listed and reporting keeps its messages, even when its
// mailbox is full (T-137), and so does one the server still lists that has
// not reported for a while (asleep, or its program stopped): it is still in
// the network. Replies that must not be lost are parked; the rest are
// dropped. Nothing is retried.
func (s *Store) ReleaseAbsentOutbox(now time.Time) (int, []string, error) {
	cutoff := now.UTC().Add(-reconnectGrace).Format(time.RFC3339Nano)
	broker, err := metaValue(s.db, "net_broker")
	if err != nil || broker == "" {
		return 0, nil, err
	}
	rows, err := s.db.Query(`SELECT peer FROM net_peers WHERE missing_since='' OR missing_since>?`, cutoff)
	if err != nil {
		return 0, nil, err
	}
	present := map[string]bool{}
	for rows.Next() {
		var peer string
		if err := rows.Scan(&peer); err != nil {
			rows.Close()
			return 0, nil, err
		}
		present[peer] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, nil, err
	}
	var n int
	var recipients []string
	seen := map[string]bool{}
	expire := func(queue *Store) error {
		messages, err := queue.absentOutbox(broker, cutoff, present)
		if err != nil {
			return err
		}
		for _, message := range messages {
			if err := queue.netUndeliverable(message.Seq, message.OpID, broker, message.To); err != nil {
				return err
			}
			n++
			if message.To != "" && !seen[message.To] {
				seen[message.To] = true
				recipients = append(recipients, message.To)
			}
		}
		return nil
	}
	err = expire(s)
	if err == nil && s.split != nil {
		err = s.eachProjectStore(expire)
	}
	return n, recipients, err
}

func (s *Store) absentOutbox(broker, cutoff string, present map[string]bool) ([]NetOutgoing, error) {
	rows, err := s.db.Query(`SELECT seq,op_id,recipient FROM net_outbox WHERE broker=? AND created_at<=? ORDER BY seq`, broker, cutoff)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var messages []NetOutgoing
	for rows.Next() {
		var m NetOutgoing
		if err := rows.Scan(&m.Seq, &m.OpID, &m.To); err != nil {
			return nil, err
		}
		if !present[m.To] {
			messages = append(messages, m)
		}
	}
	return messages, rows.Err()
}

// NetUndeliverable handles a message the broker refused because its
// recipient is not in the network any more. A start that never left fails
// its task; an answer or cancel that never arrived blocks it.
func (s *Store) NetUndeliverable(seq int64) error {
	if s.split != nil {
		return fmt.Errorf("%w: a project delivery requires its outbox identity", ErrRejected)
	}
	return s.netUndeliverable(seq, "", "", "")
}

// NetDeliveryRefused applies a broker refusal in the originating outbox.
func (s *Store) NetDeliveryRefused(message NetOutgoing) error {
	if s.split == nil {
		return s.NetUndeliverable(message.Seq)
	}
	db, err := splitOutboxDB(context.Background(), s.db, s.split.open, message.file)
	if err != nil {
		return err
	}
	return (&Store{db: db}).netUndeliverable(message.Seq, message.OpID, "", message.To)
}

func (s *Store) netUndeliverable(seq int64, opID, broker, recipient string) error {
	return s.tx(func(tx *sql.Tx) error {
		var kind, task, to, msgBroker, body, storedOp string
		err := tx.QueryRow(`SELECT kind,task_id,recipient,broker,body,op_id FROM net_outbox WHERE seq=?
 AND (?='' OR op_id=?) AND (?='' OR broker=?) AND (?='' OR recipient=?)`,
			seq, opID, opID, broker, broker, recipient, recipient).Scan(&kind, &task, &to, &msgBroker, &body, &storedOp)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		// T-146: a reply about a task another computer gave (its report,
		// events, acceptance) is never thrown away. The computer may be
		// back under a new id (D-115) or again under the same one; the
		// reply waits, parked, and goes when it shows up.
		if parkedKinds[kind] {
			_, err := tx.Exec(`UPDATE net_outbox SET broker=? WHERE seq=?`, parkedPrefix+msgBroker, seq)
			return err
		}
		if _, err := tx.Exec(`DELETE FROM net_outbox WHERE seq=?`, seq); err != nil {
			return err
		}
		if kind == steerNoteRequest {
			var b netBody
			if err := json.Unmarshal([]byte(body), &b); err != nil {
				return err
			}
			_, err := tx.Exec(`UPDATE task_owner_notes SET state='steer_unknown' WHERE task_id=? AND op_id=? AND state='steer_requested'`, task, b.OpID)
			return err
		}
		if kind == noteDeleteRequest {
			var b netBody
			if err := json.Unmarshal([]byte(body), &b); err != nil {
				return err
			}
			_, err := tx.Exec(`UPDATE task_owner_notes SET state='delete_unknown' WHERE task_id=? AND op_id=? AND state='deleting'`, task, b.OpID)
			return err
		}
		if kind == taskEditResultKind || taskMetadataUpdate(kind) {
			return nil
		}
		if kind == taskEditRequestKind {
			_, err := tx.Exec(`UPDATE net_task_edits SET state='unknown',reason=? WHERE id=? AND state='pending'`, taskEditUnknownReason, task)
			return err
		}
		if kind == "log_request" || kind == "log" {
			return logUndeliverable(tx, kind, task)
		}
		if kind == "agent_version_request" || kind == "agent_version" {
			return agentVersionUndeliverable(tx, kind, task)
		}
		if kind == "update_request" || kind == "update" {
			return updateUndeliverable(tx, kind, task)
		}
		if kind == "update_cancel_result" {
			return nil
		}
		if kind == "update_cancel_request" {
			return applyUpdateCancellationResult(tx, netLink{broker: msgBroker, peer: to, task: task}, netBody{State: UpdateFailed, Text: "the computer is no longer in the network"})
		}
		if kind == "note" && strings.HasPrefix(storedOp, "note.shn-") {
			return applySharedNoteStatus(tx, task, strings.TrimPrefix(storedOp, "note."), "undelivered")
		}
		var project, state string
		if err := tx.QueryRow(`SELECT project,state FROM tasks WHERE id=?`, task).Scan(&project, &state); err != nil {
			return err
		}
		if state == "done" || state == "failed" || state == "cancelled" {
			return nil
		}
		switch kind {
		case "start", "start_with_access", "start_with_attachments", chatCoordinatorStartKind:
			const why = "the other computer is no longer in the network; the task never reached it"
			if err := setTaskState(tx, task, "failed", why); err != nil {
				return err
			}
			return insertTaskEvent(tx, project, task, AudienceCoordinator, "failed", why, "")
		case "continue", continueWithSettingsKind:
			t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=?`, task).Scan)
			if err != nil {
				return err
			}
			return continueNotRun(tx, t, "the follow-up was not delivered: the other computer is no longer in the network; it never ran there")
		case "answer", "cancel":
			what := map[string]string{"answer": "the answer", "cancel": "the cancel request"}[kind]
			why := what + " was not delivered: the other computer is no longer in the network; what happens there is unknown and nothing is retried"
			if err := setTaskState(tx, task, "blocked", why); err != nil {
				return err
			}
			return insertTaskEvent(tx, project, task, AudienceCoordinator, "blocked", why, "")
		}
		return nil
	})
}

// ---- receiving ----

// NetCursor is the last message applied from the network's broker.
func (s *Store) NetCursor(broker string) (int64, error) {
	var c int64
	err := s.db.QueryRow(`SELECT CAST(value AS INTEGER) FROM meta WHERE key=?`, "net_cursor:"+broker).Scan(&c)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return c, err
}

// ApplyNet applies one message in one transaction, together with the cursor
// and the record that it was applied, so a message read twice changes
// nothing the second time. A message that cannot be read or does not fit a
// task of this computer is recorded and ignored.
func (s *Store) ApplyNet(broker string, m NetIncoming) error {
	if s.split != nil {
		return s.applySplitNet(broker, m)
	}
	return s.tx(func(tx *sql.Tx) error {
		if err := advanceNetCursor(tx, broker, m.Seq); err != nil {
			return err
		}
		b, valid := decodeNetIncoming(m)
		from := netLink{broker: broker, peer: m.From, task: b.Task}
		if valid && (b.Kind == taskEditRequestKind || b.Kind == taskEditResultKind) {
			return applyTaskEditDelivery(tx, s, broker, m, b)
		}
		if valid && taskMetadataUpdate(b.Kind) {
			// Match the already bound origin. Its revision guards retries
			// without letting another peer claim its operation ID or route.
			return applyTaskMetadata(tx, from, b)
		}
		apply, err := claimNetDelivery(tx, broker, m)
		if err != nil || !apply {
			return err
		}
		if !valid {
			return nil
		}
		if c := validComputer(b.Computer); c != "" {
			if err := rebindComputer(tx, c, broker, m.From); err != nil {
				return err
			}
		}
		if isProjectResponse(b.Kind) {
			return applyProjectResponseTx(tx, from, b, peerName(tx, m.From))
		}
		if isProjectRequest(b.Kind) {
			return applyProjectRequestTx(tx, tx, from, m, b, s.gone)
		}
		switch b.Kind {
		case "start", chatCoordinatorStartKind:
			if err := applyStart(tx, from, b); err != nil {
				return err
			}
			_, err := tx.Exec(`UPDATE tasks SET origin_computer=? WHERE origin_broker=? AND origin_peer=? AND origin_task=? AND origin_computer=''`, validComputer(b.Computer), from.broker, from.peer, from.task)
			return err
		case "log_request":
			return applyLogRequest(tx, from, b)
		case "log":
			return applyLogReply(tx, from, b)
		case "agent_version_request":
			return applyAgentVersionRequest(tx, from, b)
		case "agent_version":
			return applyAgentVersionReply(tx, from, b)
		case "update_request":
			return applyUpdateRequest(tx, from, b)
		case "update":
			return applyUpdateReply(tx, from, b)
		case "update_cancel_request":
			return applyUpdateCancellation(tx, from, b)
		case "update_cancel_result":
			return applyUpdateCancellationResult(tx, from, b)
		}
		return nil
	})
}

func (s *Store) applySplitNet(broker string, m NetIncoming) error {
	ctx := context.Background()
	body, valid := decodeNetIncoming(m)
	switch {
	case valid && (body.Kind == "start" || body.Kind == chatCoordinatorStartKind):
		return applySplitRemoteStart(ctx, s.db, s.split.open, broker, m)
	case valid && (isProjectRequest(body.Kind) || isProjectResponse(body.Kind)):
		return applySplitProjectMessage(ctx, s.db, s.split.open, broker, m, body, s.gone)
	}
	return s.tx(func(tx *sql.Tx) error {
		if valid && (body.Kind == taskEditRequestKind || body.Kind == taskEditResultKind) {
			if err := applyTaskEditDelivery(tx, s, broker, m, body); err != nil {
				return err
			}
			return advanceNetCursor(tx, broker, m.Seq)
		}
		apply, err := claimNetDelivery(tx, broker, m)
		if err != nil {
			return err
		}
		if apply && valid {
			from := netLink{broker: broker, peer: m.From, task: body.Task}
			switch body.Kind {
			case "log_request":
				err = applyLogRequest(tx, from, body)
			case "log":
				err = applyLogReply(tx, from, body)
			case "agent_version_request":
				err = applyAgentVersionRequest(tx, from, body)
			case "agent_version":
				err = applyAgentVersionReply(tx, from, body)
			case "update_request":
				err = applyUpdateRequest(tx, from, body)
			case "update":
				err = applyUpdateReply(tx, from, body)
			case "update_cancel_request":
				err = applyUpdateCancellation(tx, from, body)
			case "update_cancel_result":
				err = applyUpdateCancellationResult(tx, from, body)
			}
			if err != nil {
				return err
			}
		}
		return advanceNetCursor(tx, broker, m.Seq)
	})
}

// advanceNetCursor acknowledges a broker sequence after the caller has
// accepted responsibility for applying it. It never moves backwards.
func advanceNetCursor(tx *sql.Tx, broker string, seq int64) error {
	key := "net_cursor:" + broker
	old, err := metaValue(tx, key)
	if err != nil {
		return err
	}
	return setMeta(tx, key, fmt.Sprint(max(seq, atoi64(old))))
}

// claimNetDelivery is committed together with the change this message
// causes. The global operation ID also covers a resend after a peer or
// broker changes (T-132).
func claimNetDelivery(tx *sql.Tx, broker string, m NetIncoming) (bool, error) {
	var seen bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM net_applied WHERE op_id=?)`, m.OpID).Scan(&seen); err != nil {
		return false, err
	}
	res, err := tx.Exec(`INSERT INTO net_applied(broker,sender,op_id,applied_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING`, broker, m.From, m.OpID, now())
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n != 0 && !seen, err
}

func decodeNetIncoming(m NetIncoming) (netBody, bool) {
	var b netBody
	// Claim and acknowledge retired usage frames without applying a task change.
	// Ignore IDs that cannot travel back in a reply.
	valid := json.Unmarshal(m.Body, &b) == nil && b.Kind != "run_usage" && netRef.MatchString(b.Task) &&
		(b.Question == "" || netRef.MatchString(b.Question))
	if b.Kind == "start_with_attachments" {
		valid = valid && len(b.Attachments) > 0 && ValidTaskAccess(b.Access)
		b.Kind = "start"
	} else if len(b.Attachments) > 0 && b.Kind != "note" && b.Kind != "answer" && b.Kind != "continue" && b.Kind != continueWithSettingsKind && b.Kind != chatCoordinatorStartKind {
		valid = false
	}
	if b.Kind == "start_with_access" {
		valid = valid && b.Access != "" && ValidTaskAccess(b.Access)
		b.Kind = "start"
	}
	return b, valid
}

func atoi64(s string) int64 {
	var n int64
	fmt.Sscan(s, &n)
	return n
}

// savepoint runs fn so that a refusal undoes only fn's own writes.
func savepoint(tx *sql.Tx, fn func() error) error {
	if _, err := tx.Exec(`SAVEPOINT net`); err != nil {
		return err
	}
	if err := fn(); err != nil {
		if _, rerr := tx.Exec(`ROLLBACK TO net`); rerr != nil {
			return rerr
		}
		_, _ = tx.Exec(`RELEASE net`)
		return err
	}
	_, err := tx.Exec(`RELEASE net`)
	return err
}

func mirrorOp(from netLink) string {
	return "net:" + from.broker + ":" + from.peer + ":" + from.task
}

func mirrorTask(tx *sql.Tx, from netLink) (Task, bool, error) {
	t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE origin_broker=? AND origin_peer=? AND origin_task=?`, from.broker, from.peer, from.task).Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return t, false, nil
	}
	return t, err == nil, err
}

func refusalText(err error) string {
	return strings.TrimPrefix(err.Error(), ErrRejected.Error()+": ")
}

func enqueueStartReply(tx *sql.Tx, from netLink, kind string, body netBody) error {
	body.Kind, body.Task = kind, from.task
	return enqueueNet(tx, from.broker, from.peer, "reply."+from.peer+"."+from.task, from.task, body)
}

func applyStart(tx *sql.Tx, from netLink, b netBody) error {
	if _, ok, err := mirrorTask(tx, from); err != nil || ok {
		return err
	}
	var id string
	err := savepoint(tx, func() error {
		r, err := remoteStartRequest(tx, from, b)
		if err != nil {
			return err
		}
		id, err = startLocalTask(tx, r, r.Computer, &from, b.CoordinatorModel)
		return err
	})
	if errors.Is(err, ErrRejected) {
		return enqueueStartReply(tx, from, "refused", netBody{Reason: refusalText(err)})
	}
	if err != nil {
		return err
	}
	var folder, wait string
	if err := tx.QueryRow(`SELECT t.folder,CASE WHEN t.resource<>'' AND EXISTS(`+lockHolderQuery+`) THEN t.resource ELSE '' END FROM tasks t WHERE t.id=?`, id).Scan(&folder, &wait); err != nil {
		return err
	}
	return enqueueStartReply(tx, from, "accepted", netBody{Mirror: id, Folder: folder, LaunchPending: true, Lock: wait})
}

func remoteStartRequest(tx *sql.Tx, from netLink, b netBody) (StartTaskRequest, error) {
	var r StartTaskRequest
	accept, err := metaValue(tx, "net_accept")
	if err != nil {
		return r, err
	}
	if accept == "0" && !strings.HasPrefix(from.broker, "team:") {
		return r, fmt.Errorf("%w: this computer does not run tasks of other computers; its owner can turn this on in the Server tab", ErrRejected)
	}
	if pending, err := hasPendingUpdate(tx); err != nil {
		return r, err
	} else if pending {
		return r, fmt.Errorf("%w: this computer is waiting to install a Messenger update and takes no new tasks", ErrRejected)
	}
	if !ValidTaskAccess(b.Access) {
		return r, fmt.Errorf("%w: invalid task access", ErrRejected)
	}
	r = StartTaskRequest{Access: b.Access, Project: b.Project, OpID: mirrorOp(from), Provider: b.Agent, Title: b.Title, Text: strings.TrimSpace(b.Text), Model: strings.TrimSpace(b.Model), Rules: strings.TrimSpace(b.Rules), SenderAgent: b.SenderAgent, SenderModel: b.SenderModel, ByOwner: b.ByOwner}
	if strings.HasPrefix(from.broker, "team:") {
		g, err := checkTeamGrant(tx, from, b.Project)
		if err != nil {
			return r, err
		}
		if b.Agent != "claude" || b.Access != "standard" || b.ByOwner || b.Kind != "start" {
			return r, ErrRejected
		}
		models, err := teamModels(tx, g)
		if err != nil {
			return r, err
		}
		if r.Model, err = offeredTeamModel(models, r.Model); err != nil {
			return r, err
		}
		r.teamCheckout = g.Folder
	}
	if b.Kind == chatCoordinatorStartKind {
		if !b.ByOwner || b.SenderAgent != AudienceOwner || !isChatCoordinatorRequest(r.Text) {
			return r, fmt.Errorf("%w: a coordinator chat requires an explicit owner request", ErrRejected)
		}
		r.remoteCoordinator = true
	}
	if r.Attachments, err = normalizeTaskAttachments(b.Attachments); err != nil {
		return r, err
	}
	lock, lockOK := normalizeLock(b.Lock)
	r.Lock = lock
	switch {
	case !lockOK:
		return r, fmt.Errorf("%w: invalid lock name", ErrRejected)
	case !TaskProviders[r.Provider]:
		return r, fmt.Errorf("%w: unsupported agent %q", ErrRejected, r.Provider)
	case r.Text == "" || utf8.RuneCountInString(r.Text) > MaxTaskText:
		return r, fmt.Errorf("%w: the task text is empty or too long", ErrRejected)
	case !ValidTaskModel(r.Model):
		return r, fmt.Errorf("%w: invalid model name", ErrRejected)
	case utf8.RuneCountInString(r.Rules) > MaxWorkerRules || strings.ContainsRune(r.Rules, 0):
		return r, fmt.Errorf("%w: the worker rules are too long", ErrRejected)
	}
	var exists bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM projects WHERE name=? AND removed_at IS NULL)`, r.Project).Scan(&exists); err != nil {
		return r, err
	}
	if !exists {
		return r, fmt.Errorf("%w: this computer has no project named exactly %q; projects are matched by their exact name, so the owner creates or renames the project here to exactly this name", ErrRejected, r.Project)
	}
	r.Computer, err = localComputer(tx)
	return r, err
}

func applyAnswer(machine, tx *sql.Tx, from netLink, opID string, b netBody) error {
	t, ok, err := mirrorTask(tx, from)
	if err != nil || !ok {
		return err
	}
	err = savepoint(tx, func() error {
		op := "net:" + from.broker + ":" + from.peer + ":" + opID
		return withMessageAttachments(tx, t.ID, op, "answer", b.Text, b.Attachments, func() error {
			return answerTask(machine, tx, t.ID, b.Question, op, b.Text, b.By, true, false, MessageSender{Agent: b.SenderAgent, Model: b.SenderModel})
		})
	})
	if errors.Is(err, ErrRejected) {
		// State tells the asking computer whether the question is still open
		// here, so it can be answered again there (row 26).
		var state string
		if err := tx.QueryRow(`SELECT state FROM task_questions WHERE id=? AND task_id=?`, b.Question, t.ID).Scan(&state); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		return enqueueNet(tx, from.broker, from.peer, "answer-refused."+b.Question+"."+opID, t.ID, netBody{Kind: "answer_refused", Task: from.task, Question: b.Question, Reason: refusalText(err), State: state})
	}
	return err
}

func applyCancel(machine, tx *sql.Tx, from netLink, gone WorkerGone) error {
	t, ok, err := mirrorTask(tx, from)
	if err != nil || !ok {
		return err
	}
	err = savepoint(tx, func() error {
		_, err := cancelTask(machine, tx, t.ID, gone)
		return err
	})
	if errors.Is(err, ErrRejected) {
		// D-120: a stuck task whose worker may still run stays as it is;
		// the computer that gave it learns why. Otherwise it had already
		// finished and its last event has been sent.
		if t.State == "blocked" || t.State == "interrupted" {
			return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "cancel_refused", "the task was not closed here: "+refusalText(err), "")
		}
		return nil
	}
	return err
}

var taskStates = map[string]bool{"running": true, "waiting_coordinator": true, "waiting_owner": true, "done": true, "failed": true, "interrupted": true, "blocked": true, "cancelled": true}

// applyReport applies a message from the computer that runs one of this
// computer's tasks.
func applyReport(tx *sql.Tx, from netLink, b netBody, name string) error {
	t, err := scanTask(tx.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id=? AND remote_broker=? AND remote_peer=?`, from.task, from.broker, from.peer).Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if b.Kind == "ran_model" {
		if _, _, err := modelcatalog.SplitReported(b.Model); err != nil {
			return nil
		}
		_, err := tx.Exec(`UPDATE tasks SET ran_model=?,version=version+1 WHERE id=? AND COALESCE(ran_model,'')<>?`, b.Model, t.ID, b.Model)
		return err
	}
	switch b.Kind {
	case "progress":
		if b.Event == "context_snapshot" {
			var next contextSnapshot
			if json.Unmarshal(b.ContextSnapshot, &next) != nil || !next.valid() {
				return nil
			}
			return applyTaskContext(tx, t.ID, next)
		}
		if b.Event == "live_usage" {
			if t.State != "running" || b.LiveTokens == nil || *b.LiveTokens < 0 || b.RunOrdinal < 1 {
				return nil
			}
			_, err := tx.Exec(`UPDATE tasks SET remote_live_tokens=?,remote_live_ordinal=?
WHERE id=? AND (remote_live_ordinal<? OR (remote_live_ordinal=? AND (remote_live_tokens IS NULL OR remote_live_tokens<?)))`,
				*b.LiveTokens, b.RunOrdinal, t.ID, b.RunOrdinal, b.RunOrdinal, *b.LiveTokens)
			return err
		}
		// A line of the worker's progress, for the window only (D-055).
		activity := isRunActivity(b.Event)
		if b.Event != "text" && b.Event != "tool" && b.Event != "text_delta" && !activity {
			return nil
		}
		var seq, n, deltas int
		if err := tx.QueryRow(`SELECT COALESCE(MAX(seq),0), COUNT(CASE WHEN kind IN ('text','tool') THEN 1 END), COUNT(CASE WHEN kind='text_delta' THEN 1 END) FROM remote_task_items WHERE task_id=?`, t.ID).Scan(&seq, &n, &deltas); err != nil {
			return err
		}
		if runItemLimit(b.Event, seq, n, deltas, maxRunItems) {
			return nil
		}
		_, err := tx.Exec(`INSERT INTO remote_task_items(task_id,seq,kind,title,text,description,created_at) VALUES (?,?,?,?,?,?,?)`, t.ID, seq+1, b.Event, clip(b.Title, 200), clip(b.Text, maxForwardedItemText), clip(strings.Join(strings.Fields(b.Description), " "), 200), now())
		if err != nil {
			return err
		}
		return refreshCoordinatorRow(tx, t.ID, b.Event, b.Title, activity)
	case "accepted":
		if _, err := tx.Exec(`UPDATE tasks SET folder=?,remote_task=?,detail=?,updated_at=?,version=version+1 WHERE id=?`, clip(b.Folder, 4096), clip(b.Mirror, 64), "accepted by "+name, now(), t.ID); err != nil {
			return err
		}
		if b.LaunchPending && t.State == "running" {
			if err := recordRemoteLaunch(tx, t, taskLaunchQueued, b.Lock); err != nil {
				return err
			}
		}
		return insertTaskEvent(tx, t.Project, t.ID, AudienceLog, "accepted", "accepted by "+name, "")
	case "refused":
		if t.State != "running" {
			return nil
		}
		why := name + " refused the task: " + clip(b.Reason, 2000)
		if err := setTaskState(tx, t.ID, "failed", why); err != nil {
			return err
		}
		return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "failed", why, "")
	case "continue_refused":
		return continueNotRun(tx, t, name+" did not continue the task: "+clip(b.Reason, 2000))
	case noteStateResponse:
		return applyNoteState(tx, t.ID, b)
	case sharedNoteStatusKind:
		return applySharedNoteStatus(tx, t.ID, b.OpID, b.State)
	case "note_refused":
		return noteRefused(tx, t, name, b)
	case "answer_refused":
		if t.State != "running" {
			return nil
		}
		reason := clip(b.Reason, 2000)
		// Row 26: when the question is still open there, it opens here again
		// and waits for another answer; nothing is re-sent on its own. A
		// computer before 0.61 sends no state; its «is for the owner» refusal
		// also leaves the question open.
		if open, waiting := reopenable(tx, t.ID, b.Question, b.State, reason); open {
			why := name + " did not accept the answer: " + reason + "; the question is open again"
			if _, err := tx.Exec(`UPDATE task_questions SET state='open',answer=NULL,answer_op=NULL,answered_by=NULL WHERE id=? AND task_id=?`, b.Question, t.ID); err != nil {
				return err
			}
			if err := setTaskState(tx, t.ID, waiting, why); err != nil {
				return err
			}
			return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "answer_refused", why, b.Question)
		}
		why := name + " did not accept the answer: " + reason + "; nothing is retried"
		if err := setTaskState(tx, t.ID, "blocked", why); err != nil {
			return err
		}
		return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, "blocked", why, "")
	}
	if b.Kind == "event" && b.Event == taskLaunchObserved && b.Audience == AudienceLog {
		return recordRemoteLaunch(tx, t, taskLaunchObserved, b.Text)
	}
	// An event of the run on the other computer.
	if !taskStates[b.State] || (b.Audience != AudienceCoordinator && b.Audience != AudienceOwner) || !remoteEventKinds[b.Event] {
		return nil
	}
	if b.Event == TaskEventWorkerStillRunning || b.Event == TaskEventWorkerQuiet {
		if b.State != "running" || t.State != "running" || t.CancelRequested || t.Provider != "codex" || (b.Audience != AudienceCoordinator && t.SenderAgent != AudienceOwner) {
			return nil
		}
		limit := 2000
		if b.Event == TaskEventWorkerStillRunning {
			limit = MaxDispositionText + 1000
		}
		return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, b.Event, clip(b.Text, limit), "")
	}
	// The owner closed it here (T-131): what that computer reports later is
	// kept in the log and does not reopen the task.
	if t.State == "cancelled" {
		if remoteCloseUnconfirmed(t) && (b.State == "cancelled" || b.State == "done" || b.State == "failed") && b.Event != "cancel_refused" {
			if _, err := tx.Exec(`UPDATE tasks SET detail=?,cancel_requested=0,version=version+1 WHERE id=?`,
				"executor confirmed the previous run ended", t.ID); err != nil {
				return err
			}
		}
		// D-120: that computer could not close it; the coordinator and the
		// owner learn so, since a task there still holds that computer.
		audience := AudienceLog
		if b.Event == "cancel_refused" {
			audience = AudienceCoordinator
		}
		// T-150: the worker finished after all; its work may be in the
		// project. The coordinator learns it once, as its own kind of
		// event, and the task stays closed.
		if b.Event == "report" || b.Event == "failed" {
			what := map[string]string{"report": "its report", "failed": "its failure"}[b.Event]
			return insertTaskEventWithChanges(tx, t.Project, t.ID, AudienceCoordinator, "late_report",
				"This task was closed here before; "+name+" sent "+what+" afterwards. Its work may already be in the project; the task stays closed:\n"+clip(b.Text, MaxDispositionText+1000), "", b.reportChanges())
		}
		return insertTaskEvent(tx, t.Project, t.ID, audience, b.Event, clip(b.Text, MaxDispositionText+1000), "")
	}
	if b.Event == "cancel_refused" {
		return insertTaskEvent(tx, t.Project, t.ID, AudienceCoordinator, b.Event, clip(b.Text, MaxDispositionText+1000), "")
	}
	question := ""
	if b.Event == "question" && strings.HasPrefix(b.Question, "q-") && len(b.Question) <= 64 {
		var exists int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM task_questions WHERE id=?`, b.Question).Scan(&exists); err != nil {
			return err
		}
		if exists == 0 {
			if _, err := tx.Exec(`UPDATE task_questions SET state='superseded' WHERE task_id=? AND state='open'`, t.ID); err != nil {
				return err
			}
			// A question needs a run; this one only stands for the run on the
			// other computer and is never launched.
			var ordinal int
			if err := tx.QueryRow(`SELECT COALESCE(MAX(ordinal),0) FROM task_runs WHERE task_id=?`, t.ID).Scan(&ordinal); err != nil {
				return err
			}
			run, err := randomID()
			if err != nil {
				return err
			}
			receipt, err := randomID()
			if err != nil {
				return err
			}
			run = "run-" + run[:16]
			if _, err := tx.Exec(`INSERT INTO task_runs(id,task_id,ordinal,kind,input,receipt,state,detail,created_at) VALUES (?,?,?,'remote','',?,'remote',?,?)`, run, t.ID, ordinal+1, receipt, "runs on "+name, now()); err != nil {
				return err
			}
			if _, err := tx.Exec(`INSERT INTO task_questions(id,task_id,run_id,audience,text,state,created_at) VALUES (?,?,?,?,?,'open',?)`, b.Question, t.ID, run, b.Audience, clip(b.Text, MaxDispositionText+1000), now()); err != nil {
				return err
			}
			question = b.Question
		}
	}
	if !strings.HasPrefix(b.State, "waiting_") {
		if _, err := tx.Exec(`UPDATE task_questions SET state='superseded' WHERE task_id=? AND state='open'`, t.ID); err != nil {
			return err
		}
	}
	if err := setTaskState(tx, t.ID, b.State, clip(b.Detail, 2000)); err != nil {
		return err
	}
	if t.CancelRequested && canResumeTask(b.State) {
		if _, err := tx.Exec(`UPDATE tasks SET cancel_requested=0 WHERE id=?`, t.ID); err != nil {
			return err
		}
	}
	if b.State == "done" || b.State == "failed" || b.State == "cancelled" {
		duration := b.DurationMS
		if duration != nil && (*duration < 0 || *duration > (1<<63-1)/int64(time.Millisecond)) {
			duration = nil
		}
		if _, err := tx.Exec(`UPDATE tasks SET remote_duration_ms=? WHERE id=?`, duration, t.ID); err != nil {
			return err
		}
	}
	if b.Failure != "" && failureReasons[b.Failure] {
		reset := sql.NullString{}
		if _, err := time.Parse(time.RFC3339, b.Reset); err == nil && b.Failure == "usage_limit" {
			reset = sql.NullString{String: b.Reset, Valid: true}
		}
		if _, err := tx.Exec(`UPDATE tasks SET failure_reason=?,failure_reset=? WHERE id=?`, b.Failure, nullString(reset), t.ID); err != nil {
			return err
		}
	}
	if err := setTaskUsage(tx, t.ID, b.Usage); err != nil {
		return err
	}
	text := clip(b.Text, MaxDispositionText+1000)
	if b.Event == "report" || b.Event == "failed" {
		var err error
		if text, err = withOutputNote(tx, t.ID, text); err != nil {
			return err
		}
	}
	return insertTaskEventWithChanges(tx, t.Project, t.ID, b.Audience, b.Event, text, question, b.reportChanges())
}

// reopenable tells whether a question whose answer another computer refused
// can be answered again, and the state the task then waits in.
func reopenable(tx *sql.Tx, task, question, state, reason string) (bool, string) {
	if state != "open" && !(state == "" && strings.Contains(reason, "this question is for the")) {
		return false, ""
	}
	var audience, here string
	if err := tx.QueryRow(`SELECT audience,state FROM task_questions WHERE id=? AND task_id=?`, question, task).Scan(&audience, &here); err != nil || here != "answered" {
		return false, ""
	}
	if audience == AudienceOwner {
		return true, "waiting_owner"
	}
	return true, "waiting_coordinator"
}

// NetDescribe names a network message for the journal (T-142): its kind,
// event, task and state, never its text, title, rules or folder. A body
// that does not parse is named by its size.
func NetDescribe(body []byte) (desc string, progress bool) {
	var b netBody
	if json.Unmarshal(body, &b) != nil || b.Kind == "" {
		return fmt.Sprintf("message of %d bytes", len(body)), false
	}
	parts := []string{b.Kind}
	if b.Event != "" {
		parts = append(parts, b.Event)
	}
	if netRef.MatchString(b.Task) {
		parts = append(parts, b.Task)
	}
	if b.State != "" {
		parts = append(parts, "state "+clip(b.State, 40))
	}
	if b.Agent != "" {
		parts = append(parts, "agent "+clip(b.Agent, 40))
	}
	if b.Failure != "" {
		parts = append(parts, "reason "+clip(b.Failure, 40))
	}
	// A refusal says why, so the journal of either computer explains it.
	if b.Reason != "" && strings.HasSuffix(b.Kind, "refused") {
		parts = append(parts, "because: "+clip(b.Reason, 300))
	}
	return strings.Join(parts, " "), b.Kind == "progress"
}

// parkedKinds are the replies of the computer that runs another computer's
// task. When their recipient is not in the network, they are parked, not
// dropped (T-146).
var parkedKinds = map[string]bool{"event": true, "accepted": true, "refused": true, "answer_refused": true, "continue_refused": true, "note_refused": true, noteStateResponse: true, sharedNoteStatusKind: true, "output": true, "ran_model": true, "run_usage": true, "rename_task": true, "archive_task": true}

// parkedPrefix marks the broker of a parked message, so it is not sent
// until its recipient is back.
const parkedPrefix = "parked:"

// unparkFor sends the parked messages for peers of broker again.
func unparkFor(tx *sql.Tx, broker string, peers []string) error {
	for _, p := range peers {
		if _, err := tx.Exec(`UPDATE net_outbox SET broker=? WHERE broker=? AND recipient=?`, broker, parkedPrefix+broker, p); err != nil {
			return err
		}
	}
	return nil
}
