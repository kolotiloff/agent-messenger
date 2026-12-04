// A planned departure freezes the old mailbox until the remaining members
// have saved the successor's pinned address. Only the elected member can copy
// the frozen mailbox. No local device credentials or execution state move.
package broker

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type teamHost struct{ Address, BrokerID, Fingerprint string }

func (h teamHost) valid() bool {
	return validAddress(h.Address) == nil && brokerID.MatchString(h.BrokerID) && hexKey.MatchString(h.Fingerprint)
}

type teamMove struct {
	ID, Owner, Successor, ReceiptHash string
	Host                              teamHost
}
type teamReady struct {
	Old teamHost
	ID  string
}
type transferMember struct {
	ID, Hash, Offer string
	Seen            int64
}
type transferMail struct {
	Seq                              int64
	From, To, Op, Task, Kind, Digest string
	Body                             *string
}
type transferPage struct {
	Members []transferMember
	Mail    []transferMail
}

func saveTeamValue(tx *sql.Tx, key string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = tx.Exec("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", key, string(raw))
	return err
}

// Older releases retained revoked members and mail after a team closed.
func initializeGateway(tx *sql.Tx, name, secret string) error {
	if _, err := tx.Exec("INSERT INTO meta(key,value) VALUES('team_name',?),('team_invite_hash',?)", name, hash(secret)); err != nil {
		return err
	}
	_, err := tx.Exec("DELETE FROM team_hosts; DELETE FROM team_mail; DELETE FROM team_members")
	return err
}

func forgetTeam(tx *sql.Tx) error {
	_, err := tx.Exec("DELETE FROM meta WHERE key IN ('team_connection','team_identity')")
	return err
}

func closeGateway(tx *sql.Tx) error {
	_, err := tx.Exec(`DELETE FROM team_hosts; DELETE FROM team_members; DELETE FROM team_mail;
 DELETE FROM meta WHERE key IN ('team_name','team_invite_hash','team_move')`)
	if err != nil {
		return err
	}
	return forgetTeam(tx)
}

func transferExchange(tx *sql.Tx, key string, q TeamCall) (bool, TeamReply, error) {
	var out TeamReply
	digest := hash(key)
	if q.Action == "installed" {
		err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM team_installed WHERE move=? AND key_hash=?)", q.MoveID, digest).Scan(&out.Recorded)
		return true, out, err
	}
	var raw string
	err := tx.QueryRow("SELECT value FROM meta WHERE key='team_move'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return false, out, nil
	}
	if err != nil {
		return true, out, err
	}
	var m teamMove
	if err = json.Unmarshal([]byte(raw), &m); err != nil {
		return true, out, err
	}
	var id string
	if err = tx.QueryRow("SELECT id FROM team_members WHERE key_hash=? AND revoked=0", digest).Scan(&id); err != nil {
		return true, out, err
	}
	if q.Action == "sync" {
		out.Move = &m
	} else if q.MoveID != m.ID {
		return true, out, errTeam
	}
	var ready bool
	err = tx.QueryRow(`SELECT NOT EXISTS(SELECT 1 FROM team_members m LEFT JOIN team_hosts h ON m.id=h.member
 WHERE m.revoked=0 AND m.id NOT IN (?,?) AND COALESCE(h.ready,0)=0)`, m.Owner, m.Successor).Scan(&ready)
	if err != nil {
		return true, out, err
	}
	switch q.Action {
	case "sync":
		out.Install = ready && id == m.Successor
	case "ready":
		if id == m.Owner || id == m.Successor {
			return true, out, errTeam
		}
		_, err = tx.Exec("INSERT INTO team_hosts(member,host,ready) VALUES(?,'{}',1) ON CONFLICT(member) DO UPDATE SET ready=1", id)
	case "transfer-page":
		if id != m.Successor || !ready || q.After < 0 {
			return true, out, errTeam
		}
		out.Page, err = readTransferPage(tx, m.Owner, q.After)
	default:
		err = errTeam
	}
	return true, out, err
}

const transferBatch = 4

func readTransferPage(tx *sql.Tx, owner string, after int64) (*transferPage, error) {
	p := new(transferPage)
	if after == 0 {
		rows, err := tx.Query("SELECT id,key_hash,offer,seen FROM team_members WHERE revoked=0 AND id<>?", owner)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var m transferMember
			if err = rows.Scan(&m.ID, &m.Hash, &m.Offer, &m.Seen); err != nil {
				rows.Close()
				return nil, err
			}
			p.Members = append(p.Members, m)
		}
		if err = rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
	}
	rows, err := tx.Query("SELECT seq,src,dst,op,task,kind,digest,body FROM team_mail WHERE seq>? ORDER BY seq LIMIT ?", after, transferBatch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m transferMail
		if err = rows.Scan(&m.Seq, &m.From, &m.To, &m.Op, &m.Task, &m.Kind, &m.Digest, &m.Body); err != nil {
			return nil, err
		}
		p.Mail = append(p.Mail, m)
	}
	return p, rows.Err()
}

func (s *Service) LeaveTeam(ctx context.Context, membership string) error {
	s.op.Lock()
	defer s.op.Unlock()
	c, err := s.TeamConnection()
	if err != nil {
		return err
	}
	if membership != "" && (c.Key == "" || c.ID() != membership) {
		return errors.New("Подключение команды изменилось. Откройте настройки ещё раз.")
	}
	if c.Key == "" {
		return nil
	}
	s.mu.Lock()
	b := s.broker
	s.mu.Unlock()
	if c.Leaving {
		return errors.New("передача шлюза уже началась")
	}
	if !c.Owner {
		if _, err = c.Call(ctx, TeamCall{Action: "leave"}); err != nil {
			return err
		}
	}
	tx, err := b.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if c.Owner {
		err = beginHandoff(ctx, tx, c)
	} else {
		err = forgetTeam(tx)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

func beginHandoff(ctx context.Context, tx *sql.Tx, c TeamConnection) error {
	var count int
	if err := tx.QueryRow("SELECT COUNT(*) FROM team_members WHERE revoked=0 AND id<>?", c.ID()).Scan(&count); err != nil {
		return err
	}
	if count == 0 {
		return closeGateway(tx)
	}
	var missing bool
	if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM team_members m LEFT JOIN team_hosts h ON h.member=m.id WHERE m.revoked=0 AND m.id<>? AND h.member IS NULL)", c.ID()).Scan(&missing); err != nil {
		return err
	}
	if missing {
		return errors.New("дождитесь, пока все сети подключатся с поддержкой передачи шлюза")
	}
	rows, err := tx.Query(`SELECT m.id,h.host FROM team_members m JOIN team_hosts h ON m.id=h.member
 WHERE revoked=0 AND m.id<>? AND seen>=? ORDER BY seen DESC,m.id`, c.ID(), time.Now().Unix()-60)
	if err != nil {
		return err
	}
	var choices []teamMove
	for rows.Next() {
		var m teamMove
		var raw string
		if err = rows.Scan(&m.Successor, &raw); err != nil {
			rows.Close()
			return err
		}
		if json.Unmarshal([]byte(raw), &m.Host) == nil && m.Host.valid() && m.Host.BrokerID != c.BrokerID {
			choices = append(choices, m)
		}
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, m := range choices {
		if identify(ctx, pinnedClient(m.Host.Fingerprint), m.Host.Address, m.Host.BrokerID) != nil {
			continue
		}
		m.ID, err = randomHex(16)
		if err != nil {
			return err
		}
		m.Owner = c.ID()
		m.ReceiptHash = hash(installationKey(c, m.ID))
		if err = saveTeamValue(tx, "team_move", m); err != nil {
			return err
		}
		c.Leaving = true
		return saveTeamValue(tx, "team_connection", c)
	}
	return errors.New("для выхода нужен доступный сервер другой сети команды")
}

// The old gateway confirms installation against a durable receipt. The new
// gateway remains independent even if the creator goes offline before reading it.
func installationKey(c TeamConnection, move string) string {
	return hash("team-install:" + c.Key + ":" + move)
}

func confirmInstallation(ctx context.Context, b *Broker, c TeamConnection) error {
	var raw string
	if err := b.db.QueryRow("SELECT value FROM meta WHERE key='team_move'").Scan(&raw); err != nil {
		return err
	}
	var m teamMove
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return err
	}
	target := TeamConnection{Invitation: Invitation{Address: m.Host.Address, BrokerID: m.Host.BrokerID, Fingerprint: m.Host.Fingerprint}, Key: installationKey(c, m.ID)}
	receipt, err := target.Call(ctx, TeamCall{Action: "installed", MoveID: m.ID})
	if err != nil || !receipt.Recorded {
		return err
	}
	tx, err := b.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = closeGateway(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// TeamSync returns transition=true if ordinary mailbox processing must wait
// for the next round, which reloads the durable connection.
func (s *Service) TeamSync(ctx context.Context, c TeamConnection, q TeamCall) (reply TeamReply, transition bool, err error) {
	s.op.Lock()
	defer s.op.Unlock()
	s.mu.Lock()
	b := s.broker
	if b != nil {
		q.Host = &teamHost{BrokerID: b.id, Fingerprint: b.fingerprint}
		if addresses := s.addressesLocked(); len(addresses) > 0 {
			q.Host.Address = addresses[0]
		}
	}
	s.mu.Unlock()
	if b == nil {
		return reply, false, errTeam
	}
	current, err := s.TeamConnection()
	if err != nil || current.Key != c.Key || current.BrokerID != c.BrokerID {
		return reply, true, err
	}
	if current.Leaving {
		return reply, true, confirmInstallation(ctx, b, current)
	}
	c = current
	// A follower's first authenticated sync at the successor also proves its
	// ready receipt was committed, even if the old server stopped before the ACK.
	acknowledged := false
	if c.Ready != nil {
		old := c
		old.Address, old.BrokerID, old.Fingerprint = c.Ready.Old.Address, c.Ready.Old.BrokerID, c.Ready.Old.Fingerprint
		noticeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		_, ackErr := old.Call(noticeCtx, TeamCall{Action: "ready", MoveID: c.Ready.ID})
		cancel()
		acknowledged = ackErr == nil
	}
	reply, err = c.Call(ctx, q)
	if errors.Is(err, errTeamFormat) && q.Offer.Version != "" {
		// Gateways with the earlier offer format reject unknown fields before applying the sync.
		q.Offer.Version = ""
		reply, err = c.Call(ctx, q)
	}
	if errors.Is(err, errTeamFormat) && len(q.Offer.Projects) > 0 {
		// Older gateways accept one project per offer. Only retry an explicit format rejection.
		q.Offer.Projects = nil
		reply, err = c.Call(ctx, q)
	}
	if errors.Is(err, errTeamFormat) && q.Host != nil {
		// A pre-handoff gateway explicitly rejected the new optional request field.
		q.Host = nil
		reply, err = c.Call(ctx, q)
	}
	if c.Ready != nil && (acknowledged || err == nil) {
		c.Ready = nil
		raw, _ := json.Marshal(c)
		if _, saveErr := b.db.Exec("UPDATE meta SET value=? WHERE key='team_connection'", string(raw)); saveErr != nil {
			return reply, true, saveErr
		}
	}
	if err != nil {
		return reply, false, err
	}
	if reply.Move == nil {
		return reply, false, nil
	}
	tx, err := b.db.BeginTx(ctx, nil)
	if err != nil {
		return reply, true, err
	}
	defer tx.Rollback()
	err = applyHandoff(ctx, tx, b, c, *reply.Move, reply.Install)
	if err != nil {
		return reply, true, err
	}
	return reply, true, tx.Commit()
}

func applyHandoff(ctx context.Context, tx *sql.Tx, b *Broker, c TeamConnection, m teamMove, install bool) error {
	if c.Owner || !m.Host.valid() || m.Host.BrokerID == c.BrokerID || !teamMemberID.MatchString(m.Successor) || !hexKey.MatchString(m.ReceiptHash) {
		return errTeam
	}
	if m.Successor == c.ID() && !install {
		return nil
	}
	if err := identify(ctx, pinnedClient(m.Host.Fingerprint), m.Host.Address, m.Host.BrokerID); err != nil {
		return err
	}
	next := c
	next.Ready = &teamReady{Old: teamHost{c.Address, c.BrokerID, c.Fingerprint}, ID: m.ID}
	next.StableRoute = c.Route()
	next.Address, next.BrokerID, next.Fingerprint = m.Host.Address, m.Host.BrokerID, m.Host.Fingerprint
	if m.Successor == c.ID() {
		if b.id != m.Host.BrokerID || b.fingerprint != m.Host.Fingerprint {
			return errTeam
		}
		var err error
		next.Secret, err = randomHex(32)
		if err != nil {
			return err
		}
		if err = initializeGateway(tx, c.Name, next.Secret); err != nil {
			return err
		}
		var after int64
		for {
			r, err := c.Call(ctx, TeamCall{Action: "transfer-page", After: after, MoveID: m.ID})
			if err != nil {
				return err
			}
			if r.Page == nil {
				return errTeam
			}
			for _, v := range r.Page.Members {
				if _, err = tx.Exec("INSERT INTO team_members(id,key_hash,offer,seen) VALUES(?,?,?,?)", v.ID, v.Hash, v.Offer, v.Seen); err != nil {
					return err
				}
			}
			for _, v := range r.Page.Mail {
				if v.Seq <= after {
					return errTeam
				}
				if _, err = tx.Exec("INSERT INTO team_mail(seq,src,dst,op,task,kind,digest,body) VALUES(?,?,?,?,?,?,?,?)", v.Seq, v.From, v.To, v.Op, v.Task, v.Kind, v.Digest, v.Body); err != nil {
					return err
				}
				after = v.Seq
			}
			if len(r.Page.Mail) < transferBatch {
				break
			}
		}
		var enrolled bool
		if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM team_members WHERE id=? AND key_hash=?)", c.ID(), hash(c.Key)).Scan(&enrolled); err != nil {
			return err
		}
		if !enrolled {
			return errTeam
		}
		next.Owner = true
		next.Ready = nil
		if _, err = tx.Exec("INSERT INTO team_installed(move,key_hash) VALUES(?,?)", m.ID, m.ReceiptHash); err != nil {
			return err
		}
	}
	return saveTeamValue(tx, "team_connection", next)
}
