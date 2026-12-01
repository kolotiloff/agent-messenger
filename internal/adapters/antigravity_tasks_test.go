package adapters

import (
	"slices"
	"testing"
)

func TestAntigravityTaskResume(t *testing.T) {
	const id = "10000000-0000-4000-8000-000000000001"
	s := TaskRunSpec{
		Provider: "antigravity", CLI: "agy", Messenger: "messenger", DB: "test.db",
		RunID: "test-run", Receipt: "test-receipt", Profile: ProfileWorker,
		Model: "gemini-4-neon-high",
	}
	args, err := TaskArgs(s)
	if err != nil || slices.Contains(args, "--conversation") || !slices.Contains(args, "--sandbox") {
		t.Fatalf("new run argv = %q, error = %v", args, err)
	}
	s.Resume = true
	if _, err := TaskArgs(s); err == nil {
		t.Fatal("a resumed task accepted a missing conversation")
	}
	s.Session = id
	args, err = TaskArgs(s)
	if err != nil {
		t.Fatal(err)
	}
	i := slices.Index(args, "--conversation")
	if i < 0 || i+1 >= len(args) || args[i+1] != id || slices.Contains(args, "--continue") {
		t.Fatalf("resume argv = %q", args)
	}
}

func TestAntigravityTaskStream(t *testing.T) {
	const id = "10000000-0000-4000-8000-000000000001"
	init := []byte(`{"event":"init","conversation_id":"` + id + `","init":{"model":"gemini-4-neon-high"}}`)
	delta := []byte(`{"event":"step_update","step_update":{"conversation_id":"` + id + `","step_type":"agent_response","text_delta":"Done"}}`)
	result := []byte(`{"event":"result","result":{"conversation_id":"` + id + `","status":"SUCCESS","response":"Done."}}`)
	var r TaskEventResult
	for _, line := range [][]byte{init, delta, result} {
		ParseTaskEvent("antigravity", line, &r)
	}
	if !r.Completed || r.Conflicting || r.Failure != "" || r.Session != id || r.FinalText != "Done." || r.Model != "gemini-4-neon-high" {
		t.Fatalf("result = %+v", r)
	}
	feed := TaskFeedEntries("antigravity", delta)
	if len(feed) != 1 || feed[0].Kind != "text_delta" || feed[0].Text != "Done" {
		t.Fatalf("feed = %+v", feed)
	}
	var missingInit TaskEventResult
	ParseTaskEvent("antigravity", result, &missingInit)
	if missingInit.Completed || missingInit.Session != "" || missingInit.Failure == "" {
		t.Fatalf("unbound result = %+v", missingInit)
	}
	var wrongID TaskEventResult
	ParseTaskEvent("antigravity", init, &wrongID)
	ParseTaskEvent("antigravity", []byte(`{"event":"result","result":{"conversation_id":"10000000-0000-4000-8000-000000000002","status":"SUCCESS"}}`), &wrongID)
	if wrongID.Completed || !wrongID.Conflicting {
		t.Fatalf("mismatched result = %+v", wrongID)
	}
}
