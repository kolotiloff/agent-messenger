package adapters

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func TestCodexComposerCommands(t *testing.T) {
	const catalog = `"result":{"data":[
		{"model":"supported","supportedReasoningEfforts":[{"reasoningEffort":"medium"},{"reasoningEffort":"high"},{"reasoningEffort":"unknown"}]},
		{"model":"fixed","supportedReasoningEfforts":[]},
		{"model":"hidden","hidden":true,"supportedReasoningEfforts":[{"reasoningEffort":"medium"}]}
	]}`
	const limits = `"result":{"rateLimits":{"primary":{"usedPercent":12}}}`
	const missing = `"error":{"code":-32601,"message":"method not found"}`
	levels := []string{"supported[effort=medium]", "supported[effort=high]"}
	for _, tt := range []struct {
		name, selection, models, account string
		reasoning                        []string
		usage                            bool
		paged                            bool
	}{
		{"confirmed", levels[0], catalog, limits, levels, true, false},
		{"no matching model", "unknown", catalog, limits, nil, true, false},
		{"unsupported effort", "supported[effort=low]", catalog, limits, nil, true, false},
		{"fixed effort", "fixed", catalog, limits, nil, true, false},
		{"hidden model", "hidden", catalog, limits, nil, true, false},
		{"older catalog protocol", levels[0], missing, limits, nil, true, false},
		{"older account protocol", levels[0], catalog, missing, levels, false, false},
		{"account only", "", "", limits, nil, true, false},
		{"paginated", levels[0], catalog, limits, levels, true, true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			server := []string{`"result":{"userAgent":"fixture"}`}
			methods := []string{"initialize", "initialized"}
			if tt.paged {
				server = append(server, `"result":{"data":[],"nextCursor":"page-2"}`)
				methods = append(methods, "model/list")
			}
			if tt.models != "" {
				server = append(server, tt.models)
				methods = append(methods, "model/list")
			}
			server = append(server, tt.account)
			methods = append(methods, "account/rateLimits/read")
			var in strings.Builder
			for i, response := range server {
				var frame bytes.Buffer
				if err := json.Compact(&frame, []byte(fmt.Sprintf("{\"id\":%d,%s}", i+1, response))); err != nil {
					t.Fatal(err)
				}
				in.WriteString(frame.String() + "\n")
			}
			var out bytes.Buffer
			got, err := ReadCodexComposerCommands(context.Background(), &out, strings.NewReader(in.String()), "test", tt.selection)
			if err != nil || got.Usage != tt.usage || !slices.Equal(got.Reasoning, tt.reasoning) {
				t.Fatalf("capabilities %+v, error %v", got, err)
			}
			decoder := json.NewDecoder(&out)
			var sent []string
			for decoder.More() {
				var msg struct {
					Method string
					Params struct{ Cursor string }
				}
				if err := decoder.Decode(&msg); err != nil {
					t.Fatal(err)
				}
				if tt.paged && len(sent) == 3 && msg.Params.Cursor != "page-2" {
					t.Fatalf("catalog cursor %q", msg.Params.Cursor)
				}
				sent = append(sent, msg.Method)
			}
			if !slices.Equal(sent, methods) {
				t.Fatalf("sent %v, want %v", sent, methods)
			}
		})
	}
}
