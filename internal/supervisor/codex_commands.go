package supervisor

import (
	"context"
	"io"
	"os"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
)

// CodexComposerCommands checks only the configured local Codex installation.
// The worker route supports reasoning through turn/start. The account action
// uses its own app-server and is also available from a local Codex reply.
func (s *Supervisor) CodexComposerCommands(ctx context.Context, project, model string) (adapters.CodexComposerCommands, error) {
	var unavailable adapters.CodexComposerCommands
	agents, err := s.store.ComputerAgents()
	if err != nil {
		return unavailable, err
	}
	for _, agent := range agents {
		if agent.Provider != "codex" || agent.CLI == "" || agent.Paused {
			continue
		}
		dir := ""
		if project != "" && agent.Profile == adapters.ProfileWorker {
			projects, err := s.store.Projects()
			if err != nil {
				return unavailable, err
			}
			for _, p := range projects {
				if p.Name != project {
					continue
				}
				if info, err := os.Stat(p.Folder); err == nil && info.IsDir() {
					dir = p.Folder
				}
				break
			}
		}
		if dir == "" {
			dir = s.root
			model = ""
		}
		call, cancel := context.WithTimeout(ctx, 6*time.Second)
		defer cancel()
		if err := call.Err(); err != nil {
			return unavailable, err
		}
		result, err := withCodexReadServer(agent.CLI, agent.Environment, dir, func(w io.Writer, r io.Reader, version string) (adapters.CodexComposerCommands, error) {
			return adapters.ReadCodexComposerCommands(call, w, r, version, model)
		})
		if err != nil {
			// An old or unavailable CLI supplies no positive capability.
			return unavailable, nil
		}
		return result, nil
	}
	return unavailable, nil
}
