package adapters

import (
	"context"
	"encoding/json"
	"io"
	"slices"

	"github.com/kolotiloff/agent-messenger/internal/modelcatalog"
)

// CodexComposerCommands contains only capabilities confirmed by the configured
// app-server. Reasoning lists Kotel selections for the exact selected model.
type CodexComposerCommands struct {
	Usage     bool     `json:"usage"`
	Reasoning []string `json:"reasoning,omitempty"`
}

func ReadCodexComposerCommands(ctx context.Context, w io.Writer, r io.Reader, version, selection string) (CodexComposerCommands, error) {
	var result CodexComposerCommands
	rpc := NewCodexRPC(w, r)
	defer rpc.drainAfterRead()
	if err := rpc.initializeRead(ctx, version); err != nil {
		return result, err
	}
	if selection != "" {
		result.Reasoning = codexReasoningSelections(ctx, rpc, selection)
	}
	// Usage is an account action, independent of the model catalog.
	_, err := readCodexRateLimits(ctx, rpc)
	result.Usage = err == nil
	return result, nil
}

func codexReasoningSelections(ctx context.Context, rpc *CodexRPC, selection string) []string {
	model, effort, err := modelcatalog.Resolve("codex", selection)
	if err != nil || model == "" {
		return nil
	}
	params := map[string]any{"limit": 100}
	for range 16 {
		var page struct {
			Data []struct {
				Model                     string
				Hidden                    bool
				SupportedReasoningEfforts []struct{ ReasoningEffort string }
			}
			NextCursor string
		}
		raw, err := rpc.Call(ctx, "model/list", params)
		if err != nil || json.Unmarshal(raw, &page) != nil {
			return nil
		}
		for _, entry := range page.Data {
			if entry.Model != model || entry.Hidden {
				continue
			}
			var options []string
			for _, supported := range entry.SupportedReasoningEfforts {
				option := model + "[effort=" + supported.ReasoningEffort + "]"
				_, resolvedEffort, err := modelcatalog.Resolve("codex", option)
				if err == nil && resolvedEffort != "" && !slices.Contains(options, option) {
					options = append(options, option)
				}
			}
			if effort == "" || slices.Contains(options, selection) {
				return options
			}
			return nil
		}
		if page.NextCursor == "" || page.NextCursor == params["cursor"] {
			return nil
		}
		params["cursor"] = page.NextCursor
	}
	return nil
}
