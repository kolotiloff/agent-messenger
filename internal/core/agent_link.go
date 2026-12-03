package core

import (
	"os"
	"path/filepath"
	"runtime"
)

// agentLinkNames are the names an agent's installer gives its command.
var agentLinkNames = map[string][]string{
	"claude":      {"claude"},
	"codex":       {"codex"},
	"cursor":      {"cursor-agent", "agent"},
	"antigravity": {"agy"},
}

// agentLinkDirs are the folders where installers put those commands.
var agentLinkDirs = func() []string {
	home, _ := os.UserHomeDir()
	dirs := []string{"/opt/homebrew/bin", "/usr/local/bin"}
	if home != "" {
		dirs = append([]string{filepath.Join(home, ".local", "bin"), filepath.Join(home, "bin")}, dirs...)
	}
	return dirs
}

// agentLinkFor finds a stable installer command for a saved executable.
func agentLinkFor(provider, cli string) string {
	if runtime.GOOS == "windows" || cli == "" {
		return ""
	}
	if link := grokBuildCLI(provider, cli); link != cli {
		return link
	}
	if info, err := os.Lstat(cli); err != nil || info.Mode()&os.ModeSymlink != 0 {
		return ""
	}
	for _, dir := range agentLinkDirs() {
		for _, name := range agentLinkNames[provider] {
			link := filepath.Join(dir, name)
			info, err := os.Lstat(link)
			if err != nil || info.Mode()&os.ModeSymlink == 0 {
				continue
			}
			if resolved, err := filepath.EvalSymlinks(link); err == nil && resolved == cli {
				return link
			}
		}
	}
	return ""
}

// grokBuildCLI follows the installer-owned launcher for saved release paths,
// including a release already removed by an update. Custom installs keep their path.
func grokBuildCLI(provider, cli string) string {
	if provider != "cursor" || runtime.GOOS == "windows" || filepath.Base(cli) != "cursor-agent" {
		return cli
	}
	home, err := os.UserHomeDir()
	if err != nil || !filepath.IsAbs(home) {
		return cli
	}
	versions := filepath.Join(home, ".local", "share", "cursor-agent", "versions")
	isRelease := func(path string) bool {
		return filepath.Dir(filepath.Dir(path)) == versions && filepath.Base(path) == "cursor-agent"
	}
	if !isRelease(cli) {
		return cli
	}
	link := filepath.Join(home, ".local", "bin", "cursor-agent")
	if target, err := canonicalCLI(link); err == nil && isRelease(target) {
		return link
	}
	return cli
}
