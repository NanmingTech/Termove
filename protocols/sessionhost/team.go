// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode"
)

type TeamCommand struct {
	Action  string `json:"action"`
	ID      string `json:"id,omitempty"`
	Minutes int    `json:"minutes,omitempty"`
	Title   string `json:"title,omitempty"`
	Text    string `json:"text,omitempty"`
}

type TeamInvitation struct {
	ID      string `json:"id"`
	URL     string `json:"url"`
	Expires int64  `json:"expires"`
	Closed  bool   `json:"closed,omitempty"`
}

const maxTeamInputReceipts = 256

type TeamMember struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Role            string `json:"role"`
	Requested       bool   `json:"requested"`
	Invitation      string `json:"invitation"`
	Notice          string `json:"notice,omitempty"`
	inputReceipts   []string
	inputReceiptSet map[string]struct{}
}

func (m *TeamMember) hasInputReceipt(receipt string) bool {
	if receipt == "" || m.inputReceiptSet == nil {
		return false
	}
	_, ok := m.inputReceiptSet[receipt]
	return ok
}

func (m *TeamMember) recordInputReceipt(receipt string) {
	if receipt == "" {
		return
	}
	if m.inputReceiptSet == nil {
		m.inputReceiptSet = make(map[string]struct{}, 16)
	}
	if _, exists := m.inputReceiptSet[receipt]; exists {
		return
	}
	if len(m.inputReceipts) >= maxTeamInputReceipts {
		oldest := m.inputReceipts[0]
		delete(m.inputReceiptSet, oldest)
		copy(m.inputReceipts, m.inputReceipts[1:])
		m.inputReceipts[len(m.inputReceipts)-1] = receipt
	} else {
		m.inputReceipts = append(m.inputReceipts, receipt)
	}
	m.inputReceiptSet[receipt] = struct{}{}
}

type TeamResource struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Title string `json:"title"`
	Text  string `json:"text"`
}
type TeamAudit struct {
	At     int64  `json:"at"`
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Target string `json:"target"`
}
type TeamRoster struct {
	CreatedURL  string           `json:"createdUrl,omitempty"`
	Invitations []TeamInvitation `json:"invitations"`
	Members     []TeamMember     `json:"members"`
	Resources   []TeamResource   `json:"resources"`
	Audit       []TeamAudit      `json:"audit"`
}
type teamRoom struct {
	listener   net.Listener
	invites    map[string]TeamInvitation
	members    map[string]*TeamMember
	sessions   map[[32]byte]string
	resources  []TeamResource
	audit      []TeamAudit
	controller string
}

//go:embed team.html
var teamPage []byte

//go:embed team.js
var teamScript []byte

// ManageTeam sends an owner-authorized request to the selected host session.
func ManageTeam(ctx context.Context, id string, command TeamCommand) (*TeamRoster, error) {
	c, err := Dial(ctx, id, Request{Op: "team", Team: &command})
	if err != nil {
		return nil, err
	}
	defer c.Conn.Close()
	e, err := c.Read()
	if err != nil {
		return nil, err
	}
	if e.Team == nil {
		return nil, errors.New("update this session's host helper to manage team access")
	}
	return e.Team, nil
}

func (s *Server) startTeam() error {
	if s.team != nil {
		return nil
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	s.team = &teamRoom{listener: listener, invites: map[string]TeamInvitation{}, members: map[string]*TeamMember{}, sessions: map[[32]byte]string{}}
	server := &http.Server{Handler: http.HandlerFunc(s.teamHTTP), ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192}
	go server.Serve(listener)
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-s.done:
				server.Close()
				return
			case now := <-ticker.C:
				s.lock.Lock()
				s.expireTeam(now)
				s.lock.Unlock()
			}
		}
	}()
	return nil
}
func (s *Server) auditTeam(actor, action, target string) {
	if member := s.team.members[actor]; member != nil {
		actor = member.Name + " · " + actor
	}
	if member := s.team.members[target]; member != nil {
		target = member.Name + " · " + target
	}
	a := append(s.team.audit, TeamAudit{time.Now().UnixMilli(), actor, action, target})
	if len(a) > 256 {
		a = a[len(a)-256:]
	}
	s.team.audit = a
}
func (s *Server) releaseTeamControl(reason string) {
	r := s.team
	if r.controller == "" {
		return
	}
	s.auditTeam(r.controller, reason, s.info.ID)
	if member := r.members[r.controller]; member != nil {
		member.Role = "viewer"
		member.Requested = false
	}
	r.controller = ""
	s.info.Device = ""
}
func (s *Server) removeMember(id, reason string) {
	r := s.team
	if r.controller == id {
		s.releaseTeamControl(reason)
	}
	delete(r.members, id)
	for cookie, member := range r.sessions {
		if member == id {
			delete(r.sessions, cookie)
		}
	}
}
func (s *Server) removeInvite(id, reason string) {
	delete(s.team.invites, id)
	for k, m := range s.team.members {
		if m.Invitation == id {
			s.removeMember(k, reason)
		}
	}
}
func (s *Server) expireTeam(now time.Time) {
	for id, inv := range s.team.invites {
		if now.UnixMilli() >= inv.Expires {
			s.removeInvite(id, "expired")
			s.auditTeam("host", "invite expired", id)
		}
	}
}
func (s *Server) manageTeam(c *TeamCommand) (*TeamRoster, error) {
	s.ioLock.Lock()
	defer s.ioLock.Unlock()
	s.lock.Lock()
	defer s.lock.Unlock()
	if c == nil {
		return nil, errors.New("choose a team action")
	}
	if c.Action == "invite" && (c.Minutes < 1 || c.Minutes > 480) {
		return nil, errors.New("choose 1–480 minutes")
	}
	if s.team == nil && c.Action != "invite" {
		if c.Action == "list" {
			return &TeamRoster{}, nil
		}
		return nil, errors.New("create a session invitation first")
	}
	if err := s.startTeam(); err != nil {
		return nil, err
	}
	s.expireTeam(time.Now())
	r := s.team
	member := r.members[c.ID]
	created := ""
	switch c.Action {
	case "list":
	case "invite":
		if len(r.invites) >= 16 {
			return nil, errors.New("each session supports 16 live invitations")
		}
		id, err := token()
		if err != nil {
			return nil, err
		}
		id = id[:24]
		created = "http://" + r.listener.Addr().String() + "/invite/" + id + "/"
		r.invites[id] = TeamInvitation{ID: id, URL: created, Expires: time.Now().Add(time.Duration(c.Minutes) * time.Minute).UnixMilli()}
		s.auditTeam("owner", "created invitation", id)
	case "close-applications":
		invite, ok := r.invites[c.ID]
		if !ok {
			return nil, errors.New("invitation expired or revoked")
		}
		invite.Closed = true
		r.invites[c.ID] = invite
		s.auditTeam("owner", "closed new applications", c.ID)
	case "deny-control":
		if member == nil || member.Role != "viewer" || !member.Requested {
			return nil, errors.New("no pending control request")
		}
		member.Requested = false
		member.Notice = "The host declined this control request. You still have read-only access."
		s.auditTeam("owner", "declined control", member.ID)
	case "admit":
		if member == nil || member.Role != "pending" {
			return nil, errors.New("no pending member with this verification code")
		}
		member.Role = "viewer"
		s.auditTeam("owner", "admitted viewer", member.ID)
	case "grant":
		if member == nil || member.Role != "viewer" || !member.Requested || !s.info.Running {
			return nil, errors.New("member has no pending control request for a running task")
		}
		s.releaseTeamControl("control transferred")
		if s.owner != nil {
			s.owner.close()
			s.owner = nil
		}
		if !s.info.Claimed && s.callbacks.Takeover != nil {
			_ = s.withoutScreenLock(func() error { s.callbacks.Takeover(); return nil })
			if !s.info.Running {
				return nil, errors.New("session ended during takeover")
			}
		}
		member.Requested = false
		member.Notice = ""
		member.Role = "controller"
		r.controller = member.ID
		s.generation++
		s.info.Claimed = true
		s.info.Device = member.Name + " · " + member.ID
		s.auditTeam("owner", "granted control", member.ID)
	case "reclaim":
		s.releaseTeamControl("owner reclaimed control")
	case "revoke":
		if member != nil {
			s.auditTeam("owner", "revoked", c.ID)
			s.removeMember(c.ID, "member revoked")
		} else if _, ok := r.invites[c.ID]; ok {
			s.auditTeam("owner", "revoked", c.ID)
			s.removeInvite(c.ID, "invitation revoked")
		} else {
			return nil, errors.New("member or invitation already expired")
		}
	case "host", "command":
		if len(r.resources) >= 32 || strings.TrimSpace(c.Title) == "" || strings.TrimSpace(c.Text) == "" || len(c.Text) > 4096 {
			return nil, errors.New("supply a title and up to 4096 bytes; each session supports 32 resources")
		}
		if c.Action == "host" {
			if net.ParseIP(c.Text) == nil && !validHostLabel(c.Text) {
				return nil, errors.New("share a hostname or IP address only")
			}
		}
		id, err := token()
		if err != nil {
			return nil, err
		}
		id = id[:12]
		r.resources = append(r.resources, TeamResource{id, c.Action, cleanLabel(c.Title), c.Text})
		s.auditTeam("owner", "shared "+c.Action, id)
	case "unshare":
		found := false
		for i, res := range r.resources {
			if res.ID == c.ID {
				r.resources = append(r.resources[:i], r.resources[i+1:]...)
				found = true
				break
			}
		}
		if !found {
			return nil, errors.New("resource not found")
		}
		s.auditTeam("owner", "removed resource", c.ID)
	default:
		return nil, errors.New("unknown team action")
	}
	result := TeamRoster{CreatedURL: created, Resources: append([]TeamResource{}, r.resources...), Audit: append([]TeamAudit{}, r.audit...)}
	for _, m := range r.members {
		result.Members = append(result.Members, *m)
	}
	for _, v := range r.invites {
		result.Invitations = append(result.Invitations, v)
	}
	sort.Slice(result.Members, func(i, j int) bool { return result.Members[i].ID < result.Members[j].ID })
	sort.Slice(result.Invitations, func(i, j int) bool { return result.Invitations[i].Expires < result.Invitations[j].Expires })
	return &result, nil
}
func validHostLabel(v string) bool {
	if len(v) > 253 {
		return false
	}
	for _, part := range strings.Split(v, ".") {
		if len(part) == 0 || len(part) > 63 || part[0] == '-' || part[len(part)-1] == '-' {
			return false
		}
		for _, c := range part {
			if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-') {
				return false
			}
		}
	}
	return true
}
func (s *Server) teamHTTP(w http.ResponseWriter, req *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
	host, _, err := net.SplitHostPort(req.Host)
	if err != nil {
		host = strings.TrimSuffix(strings.TrimPrefix(req.Host, "["), "]")
	}
	if !(host == "localhost" || net.ParseIP(host).IsLoopback()) {
		http.Error(w, "Use a loopback address through your SSH tunnel.", 403)
		return
	}
	parts := strings.Split(strings.TrimPrefix(req.URL.Path, "/"), "/")
	if len(parts) != 3 || parts[0] != "invite" {
		http.NotFound(w, req)
		return
	}
	id, action := parts[1], parts[2]
	if req.Method != http.MethodGet && req.Method != http.MethodPost {
		http.Error(w, "method not allowed", 405)
		return
	}
	var body struct {
		Name    string `json:"name"`
		Text    string `json:"text"`
		Receipt string `json:"receipt"`
	}
	if req.Method == http.MethodPost {
		origin, e := url.Parse(req.Header.Get("Origin"))
		if e != nil || origin.Scheme != "http" || origin.Host != req.Host || req.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "origin rejected", 403)
			return
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, req.Body, MaxInput)).Decode(&body); err != nil {
			http.Error(w, "invalid request", 400)
			return
		}
	}
	if action == "input" {
		s.ioLock.Lock()
		defer s.ioLock.Unlock()
	}
	s.lock.Lock()
	locked := true
	defer func() {
		if locked {
			s.lock.Unlock()
		}
	}()
	s.expireTeam(time.Now())
	r := s.team
	inv, ok := r.invites[id]
	if !ok {
		http.Error(w, "Invitation expired or revoked.", 410)
		return
	}
	if req.Method == http.MethodGet && (action == "" || action == "team.js") {
		locked = false
		s.lock.Unlock()
		if action == "" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(teamPage)
		} else {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			w.Write(teamScript)
		}
		return
	}
	cookieName := "termove_member_" + id
	var member *TeamMember
	if cookie, err := req.Cookie(cookieName); err == nil {
		member = r.members[r.sessions[sha256.Sum256([]byte(cookie.Value))]]
		if member != nil && member.Invitation != id {
			member = nil
		}
	}
	if action == "join" && req.Method == http.MethodPost && member == nil {
		if inv.Closed {
			http.Error(w, "This invitation is closed to new applications.", 403)
			return
		}
		if len(r.members) >= 32 {
			http.Error(w, "The session is full.", 429)
			return
		}
		name := cleanLabel(strings.TrimSpace(body.Name))
		if name == "" {
			http.Error(w, "Enter your name.", 400)
			return
		}
		key, err := token()
		if err != nil {
			http.Error(w, "Could not start session.", 500)
			return
		}
		code, err := token()
		if err != nil {
			http.Error(w, "Could not start session.", 500)
			return
		}
		member = &TeamMember{ID: code[:12], Name: name, Role: "pending", Invitation: id}
		r.members[member.ID] = member
		r.sessions[sha256.Sum256([]byte(key))] = member.ID
		http.SetCookie(w, &http.Cookie{Name: cookieName, Value: key, Path: "/invite/" + id + "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Expires: time.UnixMilli(inv.Expires)})
		s.info.ApprovalAt = time.Now().UnixMilli()
		s.auditTeam(member.ID, "requested access as "+name, id)
	}
	if member == nil {
		if inv.Closed {
			if _, err := req.Cookie(cookieName); err == nil {
				http.Error(w, "Your access was revoked. This invitation is closed to new applications.", http.StatusGone)
			} else {
				http.Error(w, "This invitation is closed to new applications.", http.StatusGone)
			}
			return
		}
		if _, err := req.Cookie(cookieName); err == nil {
			http.Error(w, "Your access was revoked. An open invitation requires a new approval.", 401)
			return
		}
		http.Error(w, "Request access to this session.", 401)
		return
	}
	if req.Method == http.MethodPost {
		switch action {
		case "join":
		case "request":
			if member.Role != "viewer" || !s.info.Running {
				http.Error(w, "Read access to a running session is required.", 403)
				return
			}
			if !member.Requested {
				member.Notice = ""
				member.Requested = true
				s.info.ApprovalAt = time.Now().UnixMilli()
				s.auditTeam(member.ID, "requested control", s.info.ID)
			}
		case "release":
			if member.Role != "controller" || r.controller != member.ID {
				http.Error(w, "Control is required.", 403)
				return
			}
			s.releaseTeamControl("returned control")
		case "input":
			if member.Role != "controller" || r.controller != member.ID || !s.info.Running {
				http.Error(w, "Control is required.", 403)
				return
			}
			if len(body.Text) == 0 || len(body.Text) > 4096 || strings.IndexFunc(body.Text, unicode.IsControl) >= 0 {
				http.Error(w, "Enter a single line under 4096 bytes.", 400)
				return
			}
			if len(body.Receipt) > 64 {
				http.Error(w, "Invalid receipt.", 400)
				return
			}
			if member.hasInputReceipt(body.Receipt) {
				break
			}
			if err := s.inputLocked([]byte(body.Text + "\r")); err != nil {
				http.Error(w, "Terminal input failed.", 409)
				return
			}
			member.recordInputReceipt(body.Receipt)
			s.auditTeam(member.ID, "sent one command line", s.info.ID)
		default:
			http.NotFound(w, req)
			return
		}
	} else if action != "state" {
		http.NotFound(w, req)
		return
	}
	type state struct {
		Member    TeamMember     `json:"member"`
		Expires   int64          `json:"expires"`
		Session   *Info          `json:"session,omitempty"`
		Screen    string         `json:"screen,omitempty"`
		Resources []TeamResource `json:"resources,omitempty"`
	}
	result := state{Member: *member, Expires: inv.Expires}
	if member.Role != "pending" {
		info := s.info
		result.Session = &info
		result.Screen = s.screen.emulator.String()
		result.Resources = append([]TeamResource(nil), r.resources...)
	}
	locked = false
	s.lock.Unlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}
