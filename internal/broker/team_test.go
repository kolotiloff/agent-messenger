package broker

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTeamProtocolScope(t *testing.T) {
	b, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	invite, key := strings.Repeat("a", 64), strings.Repeat("b", 64)
	if _, err = b.db.Exec("INSERT INTO meta(key,value) VALUES('team_name','Fixture'),('team_invite_hash',?)", hash(invite)); err != nil {
		t.Fatal(err)
	}
	send := func(path, key string, payload any) int {
		t.Helper()
		raw, e := json.Marshal(payload)
		if e != nil {
			t.Fatal(e)
		}
		r := httptest.NewRequest("POST", path, bytes.NewReader(raw))
		r.Header.Set("Authorization", "Bearer "+key)
		w := httptest.NewRecorder()
		b.Handler().ServeHTTP(w, r)
		return w.Code
	}
	if got := send("/v1/team", invite, TeamCall{Version: 1, Action: "join", KeyHash: hash(key)}); got != http.StatusOK {
		t.Fatalf("join: %d", got)
	}
	for _, size := range []int{64, 65, 80, 81} {
		q := TeamCall{Version: 1, Action: "sync", Offer: TeamOffer{Name: "Host", Network: "Local", Models: []string{strings.Repeat("m", size)}}}
		if code := send("/v1/team", key, q); (code == 200) != (size <= 80) {
			t.Fatalf("model length %d: %d", size, code)
		}
	}
	for _, path := range []string{"/v1/presence", "/v1/inbox", "/v1/tasks"} {
		if code := send(path, key, map[string]any{}); code == 200 {
			t.Fatalf("team key accepted by %s", path)
		}
	}
	for _, q := range []any{
		TeamCall{Version: 2, Action: "sync"},
		TeamCall{Version: 1, Action: "admin"},
		map[string]any{"version": 1, "action": "send", "frame": map[string]string{"kind": "start", "role": "coordinator"}},
	} {
		if code := send("/v1/team", key, q); code == 200 {
			t.Fatal("accepted incompatible team request")
		}
	}
	if code := send("/v1/team", key, TeamCall{Version: 1, Action: "leave"}); code != 200 {
		t.Fatal("leave refused")
	}
	if code := send("/v1/team", key, TeamCall{Version: 1, Action: "sync", Offer: TeamOffer{Name: "Host", Network: "Local"}}); code == 200 {
		t.Fatal("revoked membership accepted")
	}
}
