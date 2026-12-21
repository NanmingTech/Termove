// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
	"io"
	"net"
	"os"
	"strings"
	"sync"
	"time"
	"unicode"
)

type viewer struct {
	conn   net.Conn
	lease  string
	seq    uint64
	frames chan Event
	done   chan struct{}
	once   sync.Once
}

func (v *viewer) close() { v.once.Do(func() { close(v.done); v.conn.Close() }) }

type Server struct {
	generation  uint64
	team        *teamRoom
	ioLock      sync.Mutex
	exitReady   chan struct{}
	lock        sync.Mutex
	info        Info
	secret      string
	path        string
	socket      string
	listener    net.Listener
	screen      *screen
	callbacks   Callbacks
	cachedCwd   string
	cachedCwdAt time.Time
	owner       *viewer
	dirty       bool
	replies     chan []byte
	finished    chan struct{}
	finishOnce  sync.Once
	done        chan struct{}
	once        sync.Once
}

func Start(id, name string, cols, rows int, callbacks Callbacks) (*Server, error) {
	if !validSize(cols, rows) {
		return nil, fmt.Errorf("terminal size must be within %dx%d", MaxCols, MaxRows)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	unlock, err := lockRegistry(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()
	items, err := List(ctx)
	if err != nil {
		return nil, err
	}
	if len(items) >= MaxSessions {
		return nil, fmt.Errorf("this account already has %d sessions", MaxSessions)
	}
	path, socket, err := paths(id)
	if err != nil {
		return nil, err
	}
	secret, err := token()
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	info := Info{Claimed: callbacks.Standalone, Version: Version, ID: id, Name: cleanLabel(name), Created: time.Now().UnixMilli(), Running: true, Cols: cols, Rows: rows}
	err = json.NewEncoder(f).Encode(record{Info: info, Secret: secret})
	f.Close()
	if err != nil {
		os.Remove(path)
		return nil, err
	}
	listener, err := listenSession(socket)
	if err != nil {
		os.Remove(path)
		return nil, err
	}
	s := &Server{exitReady: make(chan struct{}), info: info, secret: secret, path: path, socket: socket, listener: listener, screen: makeScreen(cols, rows), callbacks: callbacks, done: make(chan struct{}), replies: make(chan []byte, 32), finished: make(chan struct{})}
	go s.accept()
	go s.paint()
	go s.responses()
	go s.sendReplies()
	return s, nil
}

func cleanLabel(value string) string {
	value = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.In(r, unicode.Bidi_Control) {
			return -1
		}
		return r
	}, value)
	if len(value) > 128 {
		value = string([]rune(value)[:min(64, len([]rune(value)))])
	}
	return value
}

func (s *Server) infoLocked() Info {
	info := s.info
	if s.team != nil {
		s.expireTeam(time.Now())
		info = s.info
		for _, m := range s.team.members {
			if m.Role == "pending" || m.Requested {
				info.PendingApprovals++
			}
		}
	}
	return info
}

func (s *Server) Info() Info { s.lock.Lock(); defer s.lock.Unlock(); return s.infoLocked() }

func (s *Server) RecordExitCode(code int) {
	s.lock.Lock()
	defer s.lock.Unlock()
	if s.info.ExitCode == nil && s.exitReady != nil {
		close(s.exitReady)
	}
	s.info.ExitCode = &code
	s.dirty = true
}

func (s *Server) Legacy(fn func() error) error {
	return s.LegacyResize(0, 0, fn)
}

func (s *Server) LegacyResize(cols, rows int, fn func() error) error {
	s.ioLock.Lock()
	defer s.ioLock.Unlock()
	s.lock.Lock()
	defer s.lock.Unlock()
	if s.info.Claimed {
		return ErrTakenOver
	}
	if validSize(cols, rows) {
		s.screen.emulator.Resize(cols, rows)
		s.info.Cols, s.info.Rows = cols, rows
		s.dirty = true
	}
	return s.withoutScreenLock(fn)
}

// Caller serializes ownership and I/O with ioLock. A ConPTY resize or an
// echoing PTY write may require Write to drain output before it returns.
func (s *Server) withoutScreenLock(fn func() error) error {
	s.lock.Unlock()
	defer s.lock.Lock()
	return fn()
}

func (s *Server) inputLocked(data []byte) error {
	return s.withoutScreenLock(func() error {
		const chunkSize = 1024
		for len(data) > 0 {
			chunk := data
			if len(chunk) > chunkSize {
				chunk = chunk[:chunkSize]
			}
			if err := s.callbacks.Input(chunk); err != nil {
				return err
			}
			data = data[len(chunk):]
		}
		return nil
	})
}

func (s *Server) resizeLocked(cols, rows int) error {
	return s.withoutScreenLock(func() error { return s.callbacks.Resize(cols, rows) })
}

func (s *Server) EndAfterEOF() {
	if s.exitReady != nil {
		select {
		case <-s.exitReady:
		case <-time.After(time.Second):
		}
	}
	s.End()
}

func (s *Server) Write(p []byte) (int, error) {
	s.lock.Lock()
	defer s.lock.Unlock()
	n, err := s.screen.write(p)
	s.dirty = true
	return n, err
}

func (s *Server) Resize(cols, rows int) {
	if !validSize(cols, rows) {
		return
	}
	s.lock.Lock()
	defer s.lock.Unlock()
	s.screen.emulator.Resize(cols, rows)
	s.info.Cols, s.info.Rows = cols, rows
	s.dirty = true
}

func (s *Server) End() {
	s.lock.Lock()
	defer s.lock.Unlock()
	s.info.Running = false
	if s.team != nil {
		s.releaseTeamControl("session ended")
		for _, m := range s.team.members {
			m.Requested = false
		}
	}
	s.dirty = true
	s.finishOnce.Do(func() { close(s.finished) })
}

func (s *Server) Finished() <-chan struct{} { return s.finished }

func (s *Server) Close() {
	s.once.Do(func() {
		close(s.done)
		s.listener.Close()
		s.lock.Lock()
		defer s.lock.Unlock()
		s.screen.emulator.Close()
		if s.team != nil {
			s.team.listener.Close()
		}
		if s.owner != nil {
			s.owner.close()
		}
		os.Remove(s.path)
		removeEndpoint(s.socket)
	})
}

func (s *Server) accept() {
	slots := make(chan struct{}, 8)
	for {
		conn, err := s.listener.Accept()
		if err != nil {
			return
		}
		select {
		case slots <- struct{}{}:
			go func() { defer func() { <-slots }(); s.serve(conn) }()
		default:
			conn.Close()
		}
	}
}

func (s *Server) serve(conn net.Conn) {
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(5 * time.Second))
	scan := bufio.NewScanner(conn)
	scan.Buffer(make([]byte, 4096), (1<<20)+4096)
	enc := json.NewEncoder(conn)
	fail := func(err error) { enc.Encode(Event{Type: "error", Error: err.Error()}) }
	if !scan.Scan() {
		return
	}
	var req Request
	if err := json.Unmarshal(scan.Bytes(), &req); err != nil {
		fail(err)
		return
	}
	if req.Version != Version {
		fail(fmt.Errorf("unsupported session protocol; update Termove on both devices"))
		return
	}
	if subtle.ConstantTimeCompare([]byte(req.Auth), []byte(s.secret)) != 1 {
		fail(fmt.Errorf("session authentication failed"))
		return
	}
	if req.Op == "git" {
		if req.Git == nil || !s.Info().Running || s.callbacks.Directory == nil {
			fail(fmt.Errorf("session workspace unavailable"))
			return
		}
		q := *req.Git
		if !q.ReadOnly() && !q.Confirmed {
			fail(fmt.Errorf("confirmation required"))
			return
		}
		if q.Cwd == "" {
			q.Cwd = s.workspaceDirectory()
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		// Stop any child Git process if its requesting client disconnects.
		go func() { io.Copy(io.Discard, conn); cancel() }()
		conn.SetDeadline(time.Now().Add(125 * time.Second))
		data, _ := json.Marshal(gitwork.Execute(ctx, q))
		if len(data) > MaxMessage-128 {
			data = []byte(`{"error":"size"}`)
		}
		enc.Encode(Event{Type: "git", Git: data})
		return
	}
	if req.Op == "team" {
		roster, err := s.manageTeam(req.Team)
		if err != nil {
			fail(err)
		} else {
			enc.Encode(Event{Type: "team", Team: roster})
		}
		return
	}
	if req.Op != "attach" {
		event, err := s.query(req.Op)
		if err != nil {
			fail(err)
		} else {
			enc.Encode(event)
		}
		return
	}
	v, first, err := s.attach(conn, req)
	if err != nil {
		fail(err)
		return
	}
	defer s.detach(v)
	if err := enc.Encode(first); err != nil {
		return
	}
	conn.SetDeadline(time.Time{})
	go func() {
		defer v.close()
		for {
			select {
			case event := <-v.frames:
				conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if err := enc.Encode(event); err != nil {
					return
				}
			case <-v.done:
				return
			}
		}
	}()
	for scan.Scan() {
		var input Request
		if err := json.Unmarshal(scan.Bytes(), &input); err != nil {
			return
		}
		if err := s.input(v, input); err != nil {
			return
		}
		if input.Op == "detach" {
			return
		}
	}
}

func (s *Server) query(op string) (Event, error) {
	if op == "info" || op == "cwd" {
		cwd := ""
		if s.callbacks.Directory != nil {
			cwd = s.workspaceDirectory()
		}
		if op == "cwd" {
			return Event{Type: "cwd", Data: cwd}, nil
		}
		s.lock.Lock()
		defer s.lock.Unlock()
		info := s.infoLocked()
		if cwd != "" {
			info.Cwd = cwd
		}
		return Event{Generation: s.generation, Type: "info", Info: &info}, nil
	}
	if op == "end" || op == "legacyterminate" {
		s.ioLock.Lock()
		defer s.ioLock.Unlock()
	}
	s.lock.Lock()
	defer s.lock.Unlock()
	switch op {
	case "history":
		return Event{Type: "history", Data: s.screen.scrollback() + s.screen.emulator.String() + "\n"}, nil
	case "end":
		if !s.info.Running {
			return Event{Type: "ended"}, nil
		}
		s.withoutScreenLock(func() error { s.callbacks.Terminate(); return nil })
		return Event{Type: "ending"}, nil
	case "legacyterminate":
		if s.info.Claimed {
			return Event{}, ErrTakenOver
		}
		s.withoutScreenLock(func() error { s.callbacks.Terminate(); return nil })
		return Event{Type: "ended"}, nil
	default:
		return Event{}, fmt.Errorf("unknown session operation")
	}
}

func (s *Server) attach(conn net.Conn, req Request) (*viewer, Event, error) {
	s.ioLock.Lock()
	defer s.ioLock.Unlock()
	s.lock.Lock()
	defer s.lock.Unlock()
	if !s.info.Running {
		return nil, Event{}, fmt.Errorf("session has ended; its history is still available")
	}
	if !validSize(req.Cols, req.Rows) {
		return nil, Event{}, fmt.Errorf("invalid terminal size")
	}
	if s.team != nil {
		s.expireTeam(time.Now())
	}
	if (s.owner != nil || (s.team != nil && s.team.controller != "") || !s.info.Claimed) && !req.Takeover {
		return nil, Event{}, fmt.Errorf("session is controlled by another device; choose Take over")
	}
	lease, err := token()
	if err != nil {
		return nil, Event{}, err
	}
	if err := s.resizeLocked(req.Cols, req.Rows); err != nil {
		return nil, Event{}, err
	}
	if !s.info.Running {
		return nil, Event{}, fmt.Errorf("session ended during resize")
	}
	if !s.info.Claimed && s.callbacks.Takeover != nil {
		_ = s.withoutScreenLock(func() error { s.callbacks.Takeover(); return nil })
		if !s.info.Running {
			return nil, Event{}, fmt.Errorf("session ended during takeover")
		}
	}
	if s.owner != nil {
		s.owner.close()
	}
	v := &viewer{conn: conn, lease: lease, frames: make(chan Event, 1), done: make(chan struct{})}
	if s.team != nil && s.team.controller != "" {
		s.releaseTeamControl("owner took over")
	}
	s.generation++
	s.owner = v
	s.info.Claimed, s.info.Device = true, cleanLabel(req.Device)
	s.info.Cols, s.info.Rows = req.Cols, req.Rows
	s.screen.emulator.Resize(req.Cols, req.Rows)
	info := s.info
	return v, Event{Generation: s.generation, Type: "attached", Info: &info, Lease: lease, Data: s.screen.frame()}, nil
}

func (s *Server) detach(v *viewer) {
	s.lock.Lock()
	defer s.lock.Unlock()
	v.close()
	if s.owner == v {
		s.owner = nil
		s.info.Device = ""
	}
}

func (s *Server) input(v *viewer, req Request) error {
	s.ioLock.Lock()
	defer s.ioLock.Unlock()
	s.lock.Lock()
	defer s.lock.Unlock()
	if !s.info.Running || s.owner != v || req.Lease != v.lease || req.Version != Version {
		return ErrTakenOver
	}
	if req.Seq != v.seq+1 {
		return fmt.Errorf("input sequence mismatch")
	}
	v.seq = req.Seq
	switch req.Op {
	case "input":
		if len(req.Data) > MaxInput {
			return fmt.Errorf("input too large")
		}
		return s.inputLocked(req.Data)
	case "resize":
		if !validSize(req.Cols, req.Rows) {
			return fmt.Errorf("invalid terminal size")
		}
		if err := s.resizeLocked(req.Cols, req.Rows); err != nil {
			return err
		}
		s.screen.emulator.Resize(req.Cols, req.Rows)
		s.info.Cols, s.info.Rows = req.Cols, req.Rows
		s.dirty = true
	case "terminate":
		s.withoutScreenLock(func() error { s.callbacks.Terminate(); return nil })
	case "detach":
	default:
		return fmt.Errorf("unknown session operation")
	}
	return nil
}

func (s *Server) paint() {
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.paintFrame()
		case <-s.done:
			return
		}
	}
}

func (s *Server) paintFrame() {
	s.lock.Lock()
	defer s.lock.Unlock()
	if !s.dirty {
		return
	}
	s.dirty = false
	if s.owner == nil {
		return
	}
	event := Event{Type: "frame", Data: s.screen.frame()}
	if !s.info.Running {
		info := s.info
		event.Type, event.Info = "ended", &info
	}
	select {
	case <-s.owner.frames:
	default:
	}
	s.owner.frames <- event
}

func (s *Server) responses() {
	// Always drain emulator replies: the legacy client answers terminal queries
	// until takeover; afterward the host emulator answers for the screen viewers.
	buf := make([]byte, 4096)
	for {
		n, err := s.screen.emulator.Read(buf)
		if n > 0 {
			data := append([]byte(nil), buf[:n]...)
			select {
			case s.replies <- data:
			default:
			}
		}
		if err != nil {
			return
		}
	}
}

func (s *Server) sendReplies() {
	for {
		select {
		case data := <-s.replies:
			s.reply(data)
		case <-s.done:
			return
		}
	}
}

func (s *Server) reply(data []byte) {
	s.ioLock.Lock()
	defer s.ioLock.Unlock()
	s.lock.Lock()
	defer s.lock.Unlock()
	if s.info.Claimed && s.info.Running {
		s.inputLocked(data)
	}
}

func LegacyTerminate(id string) (bool, error) {
	path, _, err := paths(id)
	if err != nil {
		return true, err
	}
	if _, err := os.Lstat(path); os.IsNotExist(err) {
		return false, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	c, err := Dial(ctx, id, Request{Op: "legacyterminate"})
	if err != nil {
		return true, err
	}
	defer c.Conn.Close()
	_, err = c.Read()
	return true, err
}

type Reader struct {
	io.Reader
	Host *Server
}

func (r Reader) Read(p []byte) (int, error) {
	n, err := r.Reader.Read(p)
	if n > 0 {
		r.Host.Write(p[:n])
	}
	if err != nil {
		r.Host.EndAfterEOF()
	}
	return n, err
}
