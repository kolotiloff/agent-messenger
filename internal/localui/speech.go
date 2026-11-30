package localui

import (
	"context"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/speech"
)

const speechRoute = "/api/speech"
const speechAudioRoute = "/api/speech/audio"

func serveSpeech(w http.ResponseWriter, r *http.Request, manager *speech.Manager, origin string) {
	if manager == nil {
		http.NotFound(w, r)
		return
	}
	if r.Method == http.MethodGet {
		writeJSON(w, manager.State())
		return
	}
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if r.Header.Get("Origin") != origin || err != nil || media != "application/json" {
		http.Error(w, "expected same-origin JSON", http.StatusForbidden)
		return
	}
	var body struct {
		Action string `json:"action"`
		ID     string `json:"id"`
		Text   string `json:"text"`
		Voice  string `json:"voice"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2*speech.MaxTextBytes))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&body) != nil || decoder.Decode(new(any)) != io.EOF || len(body.ID) > 128 || len(body.Voice) > 128 {
		http.Error(w, "invalid speech request", http.StatusBadRequest)
		return
	}
	if r.URL.Path == speechRoute {
		switch body.Action {
		case "download", "cancel", "remove", "select":
			writeJSON(w, manager.Action(body.Action, body.ID))
		default:
			http.Error(w, "invalid speech action", http.StatusBadRequest)
		}
		return
	}
	const synthesisDeadline = 3 * time.Minute
	ctx, cancel := context.WithTimeout(r.Context(), synthesisDeadline)
	defer cancel()
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(synthesisDeadline + 10*time.Second))
	audio, err := manager.Synthesize(ctx, body.Text, body.Voice)
	if err != nil {
		http.Error(w, "speech synthesis failed", http.StatusUnprocessableEntity)
		return
	}
	defer speech.RemoveAudio(audio)
	w.Header().Set("Content-Type", "audio/wav")
	_, _ = io.Copy(w, audio)
}
