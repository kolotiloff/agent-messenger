// A paired computer can enroll its network through its own pinned broker.
// The network's team identity and worker credentials stay on the host.
package broker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const networkTeamPath = "/v1/network/team"

// Enrollment can take two more TLS round trips from the host to the gateway.
const networkTeamTimeout = 16 * time.Second

type NetworkTeamRequest struct {
	PreviousName string               `json:"previous_name,omitempty"`
	Membership   string               `json:"membership,omitempty"`
	Grant        *TeamPolicySelection `json:"grant,omitempty"`
	Action       string               `json:"action"`
	Name         string               `json:"name,omitempty"`
	Invitation   string               `json:"invitation,omitempty"`
}

// TeamPolicySelection refers to a grant on the receiving network host.
type TeamPolicySelection struct {
	Policy   string `json:"policy"`
	Source   string `json:"source,omitempty"`
	Project  string `json:"project,omitempty"`
	Revision string `json:"revision"`
}

// NetworkTeam contains only the membership details shown to a paired device.
type NetworkTeam struct {
	CanRename  bool                 `json:"can_rename,omitempty"`
	Membership string               `json:"membership,omitempty"`
	Grant      *TeamPolicySelection `json:"grant,omitempty"`
	Name       string               `json:"name,omitempty"`
	Network    string               `json:"network,omitempty"`
	Gateway    string               `json:"gateway,omitempty"`
	Since      string               `json:"since,omitempty"`
	Invitation string               `json:"invitation,omitempty"`
	CanCreate  bool                 `json:"can_create"`
	Leaving    bool                 `json:"leaving,omitempty"`
	Problem    string               `json:"problem,omitempty"`
}

type networkTeamReply struct {
	BrokerID string      `json:"broker_id"`
	DeviceID string      `json:"device_id"`
	Team     NetworkTeam `json:"team"`
}

func (b *Broker) networkTeamHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	device, ok := b.authorized(w, r)
	if !ok {
		return
	}
	var in NetworkTeamRequest
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	if d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	address := ""
	if b.teamAddress != nil {
		address = b.teamAddress()
	}
	switch in.Action {
	case "team-policy":
		ok = in.Grant != nil && in.Grant.Revision != "" && in.Name == "" && in.Invitation == ""
	case "team-rename-network":
		ok = b.teamRename != nil && in.PreviousName != "" && (in.Name == "" || validDeviceName(in.Name)) && in.Invitation == "" && in.Grant == nil
	case "team-leave":
		ok = in.Membership != "" && b.teamLeave != nil && in.Name == "" && in.Invitation == "" && in.Grant == nil
	case "team-status":
		ok = in.Grant == nil && in.Name == "" && in.Invitation == ""
	case "team-create":
		ok = in.Grant == nil && validDeviceName(in.Name) && in.Invitation == ""
	case "team-join":
		_, err := parseTeamLink(in.Invitation)
		ok = in.Grant == nil && err == nil && in.Name == ""
	default:
		ok = false
	}
	if !ok || (in.Action != "team-rename-network" && in.PreviousName != "") || (in.Action != "team-leave" && in.Membership != "") {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	reply := networkTeamReply{BrokerID: b.id, DeviceID: device.ID}
	if in.Action == "team-rename-network" {
		if err := b.teamRename(in.PreviousName, in.Name); err != nil {
			reply.Team.Problem = err.Error()
			writeJSON(w, http.StatusOK, reply)
			return
		}
	}
	if in.Action == "team-create" || in.Action == "team-join" || in.Action == "team-leave" {
		ctx, cancel := context.WithTimeout(r.Context(), networkTeamTimeout)
		defer cancel()
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(networkTeamTimeout + time.Second))
		var err error
		if in.Action == "team-leave" {
			err = b.teamLeave(ctx, in.Membership)
		} else {
			err = b.enrollTeam(ctx, address, in.Name, in.Invitation)
		}
		if err != nil {
			switch {
			case in.Action == "team-leave", errors.Is(err, errTeamJoined), errors.Is(err, errTeamAddress):
				reply.Team.Problem = err.Error()
			default:
				reply.Team.Problem = "Сервер сети не подтвердил подключение команды. Проверьте состояние команды и доступность шлюза."
			}
			writeJSON(w, http.StatusOK, reply)
			return
		}
	}
	c, err := b.teamConnection()
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	reply.Team = NetworkTeam{CanRename: b.teamRename != nil, Name: c.Name, Gateway: c.Address, Since: c.Since, Leaving: c.Leaving, CanCreate: address != ""}
	if c.Key != "" && b.teamLeave != nil {
		reply.Team.Membership = c.ID()
	}
	if b.teamNetworkName != nil {
		reply.Team.Network = b.teamNetworkName()
	}
	if c.Owner && !c.Leaving {
		reply.Team.Invitation = c.Link()
	}
	if in.Action == "team-policy" && (b.teamPolicy == nil || c.Key == "" || c.Leaving) {
		http.Error(w, "team unavailable", http.StatusConflict)
		return
	}
	if b.teamPolicy != nil && c.Key != "" && !c.Leaving {
		reply.Team.Grant, err = b.teamPolicy(c.ID(), in.Grant)
		if err != nil {
			reply.Team.Problem = err.Error()
		}
	}
	if active, err := b.member(device.ID); err != nil || !active {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, reply)
}

// PairedTeam performs a single request against the selected network. A later
// status read reconciles a lost reply without repeating a mutation.
func (s *Service) PairedTeam(ctx context.Context, n Network, in NetworkTeamRequest) (NetworkTeam, error) {
	s.mu.Lock()
	current, ok := s.networkLocked()
	if !ok || current != n || s.member == nil {
		s.mu.Unlock()
		return NetworkTeam{}, ErrNetworkChanged
	}
	c := *s.member
	s.mu.Unlock()
	in.Name = strings.TrimSpace(in.Name)
	in.Invitation = strings.TrimSpace(in.Invitation)
	var reply networkTeamReply
	client := pinnedClient(c.Fingerprint)
	if in.Action != "team-status" {
		client.Timeout = networkTeamTimeout + 2*time.Second
		client.Transport.(*http.Transport).ResponseHeaderTimeout = client.Timeout
	}
	status, err := call(ctx, client, http.MethodPost, c.Address, networkTeamPath, c.DeviceKey, in, &reply)
	if err != nil {
		return NetworkTeam{}, err
	}
	switch status {
	case http.StatusOK:
		if reply.BrokerID != n.BrokerID || reply.DeviceID != n.Self {
			return NetworkTeam{}, ErrIdentity
		}
		if reply.Team.Problem != "" {
			return NetworkTeam{}, errors.New(reply.Team.Problem)
		}
		return reply.Team, nil
	case http.StatusNotFound:
		return NetworkTeam{}, errors.New("Обновите Kotel на сервере вашей сети, чтобы настраивать команду с этого компьютера.")
	case http.StatusUnauthorized:
		return NetworkTeam{}, ErrRevoked
	case http.StatusBadRequest:
		if in.Action == "team-rename-network" {
			return NetworkTeam{}, errors.New("Проверьте название сети и версию Kotel на сервере.")
		}
		if in.Action == "team-policy" {
			return NetworkTeam{}, errors.New("Сервер вашей сети не поддерживает изменение разрешения. Обновите Kotel на сервере.")
		}
		if in.Action == "team-create" {
			return NetworkTeam{}, errors.New("Укажите название команды.")
		}
		return NetworkTeam{}, errors.New("Проверьте приглашение команды.")
	default:
		return NetworkTeam{}, fmt.Errorf("сервер сети не подтвердил запрос (код %d)", status)
	}
}
