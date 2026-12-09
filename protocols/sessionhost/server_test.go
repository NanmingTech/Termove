// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package sessionhost

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

func testHost(t *testing.T) (*Server, *[]string, *sync.Mutex) {
	t.Helper()
	t.Setenv("HOME", t.TempDir())
	var inputs []string
	lock := &sync.Mutex{}
	s, err := Start(uuid.NewString(), "test", 80, 24, Callbacks{
		Input: func(data []byte) error {
			lock.Lock()
			defer lock.Unlock()
			inputs = append(inputs, string(data))
			return nil
		},
		Resize: func(int, int) error { return nil }, Terminate: func() {},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.Close)
	return s, &inputs, lock
}

func attachTest(t *testing.T, s *Server, device string) (*Client, Event) {
	t.Helper()
	c, err := Dial(context.Background(), s.info.ID, Request{Op: "attach", Takeover: true, Device: device, Cols: 80, Rows: 24})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Conn.Close() })
	event, err := c.Read()
	if err != nil {
		t.Fatal(err)
	}
	c.Activate(event.Lease)
	return c, event
}

func TestIndependentDiscoveryAndScreen(t *testing.T) {
	s, _, _ := testHost(t)
	s.Write([]byte("hello 世界\r\n\x1b[31mred\x1b[0m"))
	items, err := List(context.Background())
	if err != nil || len(items) != 1 {
		t.Fatalf("list: %v %v", items, err)
	}
	b, _ := json.Marshal(items)
	if strings.Contains(string(b), s.secret) {
		t.Fatal("list exposed authorization secret")
	}
	_, event := attachTest(t, s, "phone")
	if !strings.Contains(event.Data, "hello 世界") || !strings.Contains(event.Data, "red") {
		t.Fatalf("screen not restored: %q", event.Data)
	}
	if event.Info.ID != items[0].ID {
		t.Fatal("session changed identity")
	}
}

func TestTakeoverFencesOldInputAndCleanup(t *testing.T) {
	s, inputs, lock := testHost(t)
	_, _ = attachTest(t, s, "Mac")
	old := s.owner
	if err := s.input(old, Request{Version: Version, Lease: old.lease, Seq: 1, Op: "input", Data: []byte("first")}); err != nil {
		t.Fatal(err)
	}
	_, _ = attachTest(t, s, "phone")
	for _, op := range []string{"input", "resize", "terminate"} {
		if err := s.input(old, Request{Version: Version, Lease: old.lease, Seq: 2, Op: op, Data: []byte("stale"), Cols: 10, Rows: 10}); err != ErrTakenOver {
			t.Fatalf("old %s: %v", op, err)
		}
	}
	if err := s.Legacy(func() error { t.Fatal("legacy mutation ran"); return nil }); err != ErrTakenOver {
		t.Fatal(err)
	}
	if _, err := s.query("legacyterminate"); err != ErrTakenOver {
		t.Fatal("legacy cleanup killed transferred session")
	}
	lock.Lock()
	defer lock.Unlock()
	if len(*inputs) != 1 || (*inputs)[0] != "first" {
		t.Fatalf("inputs: %v", *inputs)
	}
}

func TestDetachPreservesAndExplicitTakeoverRequired(t *testing.T) {
	s, _, _ := testHost(t)
	a, _ := attachTest(t, s, "Mac")
	c, err := Dial(context.Background(), s.info.ID, Request{Op: "attach", Device: "phone", Cols: 80, Rows: 24})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Conn.Close()
	if _, err := c.Read(); err == nil {
		t.Fatal("silently stole active session")
	}
	a.Conn.Close()
	deadline := time.Now().Add(time.Second)
	for s.Info().Device != "" && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	info, err := Inspect(context.Background(), s.info.ID)
	if err != nil || !info.Running {
		t.Fatalf("disconnect killed session: %v %v", info, err)
	}
	attachTest(t, s, "phone")
}

func TestAuthorizationAndPrivateRecords(t *testing.T) {
	s, _, _ := testHost(t)
	c, err := net.Dial("unix", s.socket)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	json.NewEncoder(c).Encode(Request{Version: Version, Op: "attach", Auth: "wrong"})
	var event Event
	if err := json.NewDecoder(c).Decode(&event); err != nil || event.Error == "" {
		t.Fatalf("unauthenticated access: %v %+v", err, event)
	}
	os.Chmod(s.path, 0644)
	if _, _, err := readRecord(s.info.ID); err == nil {
		t.Fatal("accepted public secret file")
	}
	os.Chmod(s.path, 0600)
	if _, _, err := paths("../../escape"); err == nil {
		t.Fatal("accepted path traversal")
	}
	root, _ := rootDir()
	alias := uuid.NewString()
	os.Symlink(s.path, filepath.Join(root, alias+".json"))
	if _, _, err := readRecord(alias); err == nil {
		t.Fatal("accepted record symlink")
	}
}

func TestFramesBoundedAndFullScreenRestored(t *testing.T) {
	s, _, _ := testHost(t)
	attachTest(t, s, "slow")
	s.Write([]byte("\x1b[?1049h\x1b[2J\x1b[4;5Heditor\x1b[?25l"))
	for i := 0; i < 1000; i++ {
		s.Write([]byte("\x1b[1;1Hupdated"))
		s.paintFrame()
	}
	if len(s.owner.frames) > 1 {
		t.Fatal("unbounded output queue")
	}
	_, event := attachTest(t, s, "phone")
	if !strings.Contains(event.Data, "editor") || !strings.Contains(event.Data, "updated") {
		t.Fatalf("lost alternate screen: %q", event.Data)
	}
	s.Write([]byte("\x1b[?1049lback at shell"))
	_, event = attachTest(t, s, "Mac")
	if !strings.Contains(event.Data, "back at shell") {
		t.Fatal("failed to leave alternate screen")
	}
}

func TestUnknownModesCannotGrowScreenState(t *testing.T) {
	s, _, _ := testHost(t)
	for i := 10001; i < 12000; i++ {
		s.Write([]byte(fmt.Sprintf("\x1b[?%dh", i)))
	}
	if len(s.screen.modes) != 0 {
		t.Fatal("invented terminal modes retained")
	}
	s.Write([]byte("\x1b[?2004h"))
	if !strings.Contains(s.screen.frame(), "\x1b[?2004h") {
		t.Fatal("bracketed paste mode was lost")
	}
}
