package adapters

import (
	"encoding/json"
	"io"
	"testing"
)

func TestCodexTaskSteerConfirmsOnlyMatchingUserItem(t *testing.T) {
	reader, writer := io.Pipe()
	defer reader.Close()
	defer writer.Close()
	rpc := &CodexRPC{w: writer, frames: make(chan codexFrame, 8)}
	stream := codexTaskStream{thread: "chat", turn: "turn", write: func([]byte) {}}
	done := make(chan error, 1)
	confirmed := make(chan string, 2)
	wake := make(chan struct{}, 1)
	wake <- struct{}{}
	go func() {
		claimed := false
		done <- stream.readTurn(rpc, CodexTaskEvents{SteerWake: wake, ClaimSteer: func() (string, string, error) {
			if claimed {
				return "", "", nil
			}
			claimed = true
			return "note-id", "Use blue", nil
		}, ConfirmSteer: func(id string) error {
			confirmed <- id
			return nil
		}})
	}()
	var request struct {
		ID     json.RawMessage
		Method string
		Params struct {
			ThreadID, ExpectedTurnID, ClientUserMessageID string
			Input                                         []struct{ Text string }
		}
	}
	if err := json.NewDecoder(reader).Decode(&request); err != nil {
		t.Fatal(err)
	}
	p := request.Params
	if request.Method != "turn/steer" || p.ThreadID != "chat" || p.ExpectedTurnID != "turn" ||
		p.ClientUserMessageID != "note-id" || len(p.Input) != 1 || p.Input[0].Text != "Use blue" {
		t.Fatalf("unexpected request: %+v", request)
	}
	rpc.frames <- codexFrame{ID: request.ID, Result: json.RawMessage(`{"turnId":"turn"}`)}
	for _, item := range []string{
		`{"threadId":"other","turnId":"turn","item":{"type":"userMessage","clientId":"note-id"}}`,
		`{"threadId":"chat","turnId":"turn","item":{"type":"userMessage","clientId":"other"}}`,
		`{"threadId":"chat","turnId":"turn","item":{"type":"userMessage","clientId":"note-id"}}`,
	} {
		rpc.frames <- codexFrame{Method: "item/completed", Params: json.RawMessage(item)}
	}
	rpc.frames <- codexFrame{Method: "turn/completed", Params: json.RawMessage(`{"threadId":"chat","turn":{"id":"turn","status":"completed"}}`)}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if len(confirmed) != 1 || <-confirmed != "note-id" {
		t.Fatal("steer confirmed without the matching user item")
	}
}
