package supervisor

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/adapters"
	"github.com/kolotiloff/agent-messenger/internal/cliprobe"
	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

const agentAuthInterval = time.Minute

type agentAuthentication struct {
	cli, environment string
	expires          time.Time
}

type agentAuthenticationCache struct {
	sync.RWMutex
	agents map[string]agentAuthentication
}

func (c *agentAuthenticationCache) confirmed(agent core.AgentPresence, now time.Time) bool {
	c.RLock()
	check := c.agents[agent.Agent]
	c.RUnlock()
	return now.Before(check.expires) && check.cli == agent.CLI && check.environment == agent.Environment
}

func (s *Supervisor) checkAgentAuthentication(ctx context.Context) {
	ticker := time.NewTicker(agentAuthInterval)
	defer ticker.Stop()
	for ctx.Err() == nil {
		s.refreshAgentAuthentication(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Supervisor) refreshAgentAuthentication(ctx context.Context) {
	if _, paired := s.server.Network(); !paired {
		return
	}
	agents, err := s.store.ComputerAgents()
	if err != nil {
		return
	}
	confirmed := make(map[string]agentAuthentication)
	for _, agent := range agents {
		if !agent.Paused && probeRegisteredAuthentication(ctx, agent) {
			confirmed[agent.Provider] = agentAuthentication{
				cli: agent.CLI, environment: agent.Environment, expires: time.Now().Add(2 * agentAuthInterval),
			}
		}
	}
	s.agentAuthentication.Lock()
	s.agentAuthentication.agents = confirmed
	s.agentAuthentication.Unlock()
}

func probeRegisteredAuthentication(ctx context.Context, agent core.ComputerAgent) bool {
	args := cliprobe.AuthenticationArgs(agent.Provider)
	if len(args) == 0 || ctx.Err() != nil {
		return false
	}
	path, err := filepath.EvalSymlinks(agent.CLI)
	if err != nil || !filepath.IsAbs(path) {
		return false
	}
	info, err := os.Stat(path)
	if err != nil || !platform.IsExecutable(path, info) {
		return false
	}
	dir, err := os.MkdirTemp("", "messenger-auth-status-")
	if err != nil {
		return false
	}
	defer os.RemoveAll(dir)
	program := []string{path}
	env := ProfileEnvironment(os.Environ(), agent.Provider, agent.Environment)
	if agent.Provider == "cursor" {
		program = adapters.CursorProgram(path)
		env = append(env, adapters.CursorProgramEnv(path)...)
	}
	version, _ := cliprobe.Version(agent.Provider, cliprobe.Run(ctx, program[0], dir, env, append(program[1:], "--version")))
	current, err := os.Stat(path)
	if version == "" || err != nil || !os.SameFile(info, current) || info.Size() != current.Size() || !info.ModTime().Equal(current.ModTime()) {
		return false
	}
	output := cliprobe.Run(ctx, program[0], dir, env, append(program[1:], args...))
	return cliprobe.ParseAuthentication(agent.Provider, output).State == "authenticated"
}
