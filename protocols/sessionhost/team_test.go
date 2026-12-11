// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"testing"
	"time"
)

// Exercise the public transport as a real guest with its own cookie jar.
func TestTeamReadControlExpiryAndRevocation(t *testing.T) {
	var inputs []string
	s := &Server{screen: makeScreen(80, 24), done: make(chan struct{}), info: Info{ID: "owner-task", Name: "Private shell", Running: true}, callbacks: Callbacks{Input: func(p []byte) error { inputs = append(inputs, string(p)); return nil }}}
	t.Cleanup(func() { close(s.done); s.team.listener.Close(); s.screen.emulator.Close() })
	manage := func(c TeamCommand) *TeamRoster {
		t.Helper()
		r, err := s.manageTeam(&c)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	inv := manage(TeamCommand{Action: "invite", Minutes: 5}).Invitations[0]
	jar, _ := cookiejar.New(nil)
	client := http.Client{Jar: jar, Timeout: 2 * time.Second}
	hit := func(action, body string, expected int) string {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		req, err := http.NewRequest(method, inv.URL+action, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		origin, _ := url.Parse(inv.URL)
		req.Header.Set("Origin", "http://"+origin.Host)
		req.Header.Set("Content-Type", "application/json")
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != expected {
			t.Fatalf("%s: wanted %d got %d: %s", action, expected, res.StatusCode, data)
		}
		return string(data)
	}
	hit("state", "", 401)
	pending := hit("join", `{"name":"Guest"}`, 200)
	var joined struct {
		Member  TeamMember
		Session *Info
	}
	if err := json.Unmarshal([]byte(pending), &joined); err != nil || joined.Session != nil || joined.Member.Role != "pending" {
		t.Fatalf("invalid pending response: %s", pending)
	}
	member := joined.Member.ID
	if info := s.Info(); info.PendingApprovals != 1 || info.ApprovalAt <= 0 {
		t.Fatal("missing host approval event")
	}
	hit("request", "{}", 403)
	hit("input", `{"text":"whoami"}`, 403)
	hit("grant", "{}", 404)
	manage(TeamCommand{Action: "admit", ID: member})
	hit("input", `{"text":"whoami"}`, 403)
	hit("request", "{}", 200)
	manage(TeamCommand{Action: "deny-control", ID: member})
	if !strings.Contains(hit("state", "", 200), "declined") {
		t.Fatal("decline should keep read-only access and explain the result")
	}
	hit("input", `{"text":"not-approved"}`, 403)
	hit("request", "{}", 200)
	manage(TeamCommand{Action: "grant", ID: member})
	hit("input", `{"text":"test-input","receipt":"test-receipt"}`, 200)
	hit("input", `{"text":"second-tab-input","receipt":"second-receipt"}`, 200)
	hit("input", `{"text":"test-input","receipt":"test-receipt"}`, 200)
	hit("release", "{}", 200)
	hit("input", `{"text":"after-release"}`, 403)
	hit("request", "{}", 200)
	manage(TeamCommand{Action: "grant", ID: member})
	manage(TeamCommand{Action: "reclaim"})
	hit("input", `{"text":"after-reclaim"}`, 403)
	manage(TeamCommand{Action: "host", Title: "Test host", Text: "test.example"})
	manage(TeamCommand{Action: "command", Title: "Status", Text: "uptime"})
	if !strings.Contains(hit("state", "", 200), "test.example") {
		t.Fatal("missing visible resource")
	}
	roster := manage(TeamCommand{Action: "revoke", ID: member})
	if len(roster.Members) != 0 || len(roster.Audit) == 0 {
		t.Fatal("missing revocation audit")
	}
	hit("state", "", 401)
	hit("input", `{"text":"after-revoke"}`, 401)
	pending = hit("join", `{"name":"Guest"}`, 200)
	if strings.Contains(pending, "test.example") || strings.Contains(pending, "Private shell") {
		t.Fatal("new membership inherited old permissions")
	}
	s.lock.Lock()
	inv.Expires = time.Now().Add(-time.Second).UnixMilli()
	s.team.invites[inv.ID] = inv
	s.lock.Unlock()
	hit("state", "", 410)
	hit("join", `{"name":"Guest"}`, 410)
	s.lock.Lock()
	defer s.lock.Unlock()
	if len(inputs) != 2 || inputs[0] != "test-input\r" || inputs[1] != "second-tab-input\r" {
		t.Fatalf("unexpected terminal input %q", inputs)
	}
}
