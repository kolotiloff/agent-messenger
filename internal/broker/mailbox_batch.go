package broker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

// SendBatchLimit matches the sender's inbox fairness interval. Each item
// retains its own operation ID, mailbox sequence and committed receipt.
const SendBatchLimit = 8

type OutgoingMessage struct {
	OpID string          `json:"op_id"`
	Body json.RawMessage `json:"body"`
}
type batchRequest struct {
	To       string            `json:"to"`
	Messages []OutgoingMessage `json:"messages"`
}
type batchReceipt struct {
	BrokerID string `json:"broker_id"`
	DeviceID string `json:"device_id"`
	Stored   int    `json:"stored"`
	Failure  string `json:"failure,omitempty"`
}

func (b *Broker) handleSendBatch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	device, ok := b.authorized(w, r)
	if !ok {
		return
	}
	var req batchRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxSendRequest))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(&struct{}{}) != io.EOF || len(req.Messages) == 0 || len(req.Messages) > SendBatchLimit {
		http.Error(w, "invalid batch", http.StatusBadRequest)
		return
	}
	ack := batchReceipt{BrokerID: b.ID(), DeviceID: device.ID}
	for _, msg := range req.Messages {
		if err := b.Send(device.ID, req.To, msg.OpID, msg.Body); err != nil {
			switch {
			case errors.Is(err, ErrRevoked):
				ack.Failure = "revoked"
			case errors.Is(err, ErrMailboxFull):
				ack.Failure = "full"
			case errors.Is(err, ErrBadMessage):
				ack.Failure = "bad"
			case errors.Is(err, ErrRecipient):
				ack.Failure = "recipient"
			default:
				ack.Failure = "unavailable"
			}
			break
		}
		ack.Stored++
	}
	writeJSON(w, http.StatusOK, ack)
}

// SendQueued returns the length of the confirmed prefix. On a partial
// response the error belongs to the next item. A lost HTTP response leaves
// the entire prefix pending locally for normal operation-ID deduplication.
func (s *Service) SendQueued(ctx context.Context, n Network, to string, msgs []OutgoingMessage) (int, error) {
	if len(msgs) == 0 || len(msgs) > SendBatchLimit {
		return 0, ErrBadMessage
	}
	single := func() (int, error) {
		if err := s.Send(ctx, n, to, msgs[0].OpID, msgs[0].Body); err != nil {
			return 0, err
		}
		return 1, nil
	}
	if len(msgs) == 1 {
		return single()
	}
	s.mu.Lock()
	current, ok := s.networkLocked()
	if !ok || current != n {
		s.mu.Unlock()
		return 0, ErrNetworkChanged
	}
	// The local host already writes directly to SQLite.
	if s.broker != nil || (s.batchSkipNetwork == n && time.Now().Before(s.batchSkipUntil)) {
		s.mu.Unlock()
		return single()
	}
	c := *s.member
	s.mu.Unlock()
	var ack batchReceipt
	code, err := call(ctx, pinnedClient(c.Fingerprint), http.MethodPost, c.Address, "/v1/send-batch", c.DeviceKey, batchRequest{to, msgs}, &ack)
	if err != nil {
		return 0, err
	}
	if code == http.StatusNotFound {
		s.mu.Lock()
		s.batchSkipNetwork = n
		s.batchSkipUntil = time.Now().Add(time.Minute)
		s.mu.Unlock()
		return single()
	}
	if code == http.StatusUnauthorized {
		return 0, ErrRevoked
	}
	if code != http.StatusOK || ack.BrokerID != n.BrokerID || ack.DeviceID != n.Self || ack.Stored < 0 || ack.Stored > len(msgs) || (ack.Stored == len(msgs)) != (ack.Failure == "") {
		return 0, fmt.Errorf("сервер не подтвердил отправку сообщений (код %d)", code)
	}
	switch ack.Failure {
	case "":
		return ack.Stored, nil
	case "revoked":
		return ack.Stored, ErrRevoked
	case "full":
		return ack.Stored, ErrMailboxFull
	case "bad":
		return ack.Stored, ErrBadMessage
	case "recipient":
		return ack.Stored, ErrRecipient
	default:
		return ack.Stored, errors.New("сервер не сохранил следующее сообщение")
	}
}
