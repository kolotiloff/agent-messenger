package adapters

// ProviderTitle is the name shown to people for an agent ID: "Claude Code",
// "Codex", "Grok Build". An unknown ID is returned as it is.
func ProviderTitle(provider string) string {
	switch provider {
	case "claude":
		return "Claude Code"
	case "codex":
		return "Codex"
	case "antigravity":
		return "Google Antigravity"
	case "cursor":
		return "Grok Build"
	}
	return provider
}

// ProviderID maps a public command argument to the stored and wire identity.
func ProviderID(agent string) string {
	if agent == "grok-build" {
		return "cursor"
	}
	return agent
}
