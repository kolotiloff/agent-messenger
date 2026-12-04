package cliprobe

import (
	"encoding/json"
	"strings"
)

type CheckState struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
	Value  string `json:"value,omitempty"`
}

// AuthenticationArgs returns the read-only status command for a known provider.
func AuthenticationArgs(provider string) []string {
	switch provider {
	case "claude":
		return []string{"auth", "status", "--json"}
	case "codex":
		return []string{"login", "status"}
	case "cursor":
		return []string{"status", "--format", "json"}
	case "antigravity":
		// Lists models available to the current account without a model turn.
		return []string{"models"}
	}
	return nil
}

// ParseAuthentication exposes only validated status and sign-in method.
func ParseAuthentication(provider string, out Output) CheckState {
	unknown := CheckState{State: "unknown", Reason: "unrecognized_auth_output"}
	if out.Failure != "" {
		return CheckState{State: "unknown", Reason: out.Failure}
	}
	if provider == "antigravity" {
		if out.Exit == 1 {
			for _, line := range strings.Split(string(out.Stderr), "\n") {
				if strings.TrimSpace(line) == "Error: Please sign in to view available models. Launch the CLI without arguments to sign in." {
					return CheckState{State: "not_authenticated", Reason: "cli_reports_no_login"}
				}
			}
		}
		if out.Exit == 0 {
			for _, line := range strings.Split(string(out.Stdout), "\n") {
				id, name, ok := strings.Cut(line, "\t")
				if ok && strings.HasPrefix(id, "gemini-") && !strings.ContainsAny(id, " \r") && strings.TrimSpace(name) != "" {
					return CheckState{State: "authenticated", Reason: "cli_lists_account_models"}
				}
			}
		}
		return unknown
	}
	if provider == "codex" {
		// Codex writes status to stderr. Never publish the rest of that stream:
		// API-key mode may include a masked credential in its status line.
		text := strings.TrimSpace(string(out.Stdout) + string(out.Stderr))
		if out.Exit == 0 && text == "Logged in using ChatGPT" {
			return CheckState{State: "authenticated", Reason: "cli_reports_credentials_present", Value: "chatgpt"}
		}
		if out.Exit == 0 && strings.HasPrefix(text, "Logged in using an API key - ") && !strings.ContainsAny(text, "\r\n") {
			return CheckState{State: "authenticated", Reason: "cli_reports_credentials_present", Value: "api_key"}
		}
		if out.Exit == 1 && text == "Not logged in" {
			return CheckState{State: "not_authenticated", Reason: "cli_reports_no_login"}
		}
		return unknown
	}
	var value map[string]json.RawMessage
	if json.Unmarshal(out.Stdout, &value) != nil {
		return unknown
	}
	key := "loggedIn"
	if provider == "cursor" {
		key = "isAuthenticated"
	}
	raw, ok := value[key]
	if !ok || (string(raw) != "true" && string(raw) != "false") {
		return unknown
	}
	if string(raw) == "true" && out.Exit == 0 {
		return CheckState{State: "authenticated", Reason: "cli_reports_authenticated"}
	}
	// Claude documents exit 1 for missing login. Cursor's negative JSON/exit
	// contract has not been observed; do not label arbitrary failures logout.
	if string(raw) == "false" && provider == "claude" && out.Exit == 1 {
		return CheckState{State: "not_authenticated", Reason: "cli_reports_no_login"}
	}
	return unknown
}
