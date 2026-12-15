// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"context"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/sessioncmd"
	"github.com/google/uuid"
)

func TestStartRelaySessionProcInteractiveTakeoverAndDetach(t *testing.T) {
	privateHome := t.TempDir()
	t.Setenv("HOME", privateHome)
	t.Setenv("USERPROFILE", privateHome)

	sessionID := uuid.NewString()
	inputCh := make(chan string, 8)
	resizeCh := make(chan [2]int, 4)
	terminated := false
	var termMu sync.Mutex

	var writeOut func([]byte)
	host, err := sessionhost.Start(sessionID, "relay-desktop-test", 80, 24, sessionhost.Callbacks{
		Directory: func() string { return privateHome },
		Input: func(p []byte) error {
			s := string(p)
			inputCh <- s
			if strings.Contains(s, "echo RELAY_ALIVE") && writeOut != nil {
				writeOut([]byte("\r\nRELAY_ALIVE_OK\r\n"))
			}
			return nil
		},
		Resize: func(cols, rows int) error {
			select {
			case resizeCh <- [2]int{cols, rows}:
			default:
			}
			return nil
		},
		Takeover: func() {},
		Terminate: func() {
			termMu.Lock()
			terminated = true
			termMu.Unlock()
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	writeOut = func(b []byte) { host.Write(b) }
	host.Write([]byte("INITIAL_HOST_BANNER\r\n"))

	_, token, err := sessionhost.EnrollRelayDevice("desktop-client")
	if err != nil {
		t.Fatal(err)
	}

	relaySrv := httptest.NewServer(sessioncmd.RelayHandler())
	defer relaySrv.Close()

	connName := "termove-session-" + uuid.NewString()
	relayconn.SetTestRelayOverride(connName, relaySrv.URL, token)
	defer relayconn.ClearTestRelayOverrides()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	proc, err := StartRelaySessionProc(ctx, waveobj.TermSize{Cols: 100, Rows: 32}, connName, sessionID)
	if err != nil {
		t.Fatalf("StartRelaySessionProc failed: %v", err)
	}

	var outMu sync.Mutex
	var outBuf strings.Builder
	readDone := make(chan struct{})
	go func() {
		defer close(readDone)
		buf := make([]byte, 4096)
		for {
			n, readErr := proc.Cmd.Read(buf)
			if n > 0 {
				outMu.Lock()
				outBuf.Write(buf[:n])
				outMu.Unlock()
			}
			if readErr != nil {
				return
			}
		}
	}()

	waitForOutput := func(substr string) {
		t.Helper()
		deadline := time.Now().Add(4 * time.Second)
		for time.Now().Before(deadline) {
			outMu.Lock()
			cur := outBuf.String()
			outMu.Unlock()
			if strings.Contains(cur, substr) {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		outMu.Lock()
		cur := outBuf.String()
		outMu.Unlock()
		t.Fatalf("timed out waiting for %q in relay terminal output; got: %q", substr, cur)
	}

	waitForOutput("INITIAL_HOST_BANNER")

	if _, err := proc.Cmd.Write([]byte("echo RELAY_ALIVE\r")); err != nil {
		t.Fatalf("Write command failed: %v", err)
	}
	select {
	case got := <-inputCh:
		if !strings.Contains(got, "echo RELAY_ALIVE") {
			t.Fatalf("unexpected host input: %q", got)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for command input on host")
	}
	waitForOutput("RELAY_ALIVE_OK")

	if err := proc.Cmd.SetSize(40, 120); err != nil {
		t.Fatalf("SetSize failed: %v", err)
	}
	deadline := time.Now().Add(3 * time.Second)
	sawResize := false
	for time.Now().Before(deadline) {
		select {
		case sz := <-resizeCh:
			if sz[0] == 120 && sz[1] == 40 {
				sawResize = true
			}
		case <-time.After(25 * time.Millisecond):
		}
		if sawResize {
			break
		}
	}
	if !sawResize {
		t.Fatal("expected resize (cols=120, rows=40) on host")
	}

	// Ctrl+] d detaches cleanly without terminating the persistent host session
	if _, err := proc.Cmd.Write([]byte{29, 'd'}); err != nil {
		t.Fatalf("detach write failed: %v", err)
	}
	if waitErr := proc.Cmd.Wait(); waitErr != nil {
		t.Fatalf("unexpected Wait error after detach: %v", waitErr)
	}
	<-readDone
	if proc.Cmd.ExitCode() != 0 {
		t.Fatalf("expected ExitCode 0 after detach, got %d", proc.Cmd.ExitCode())
	}
	waitForOutput("Disconnected; task remains on host.")

	termMu.Lock()
	wasTerminated := terminated
	termMu.Unlock()
	if wasTerminated {
		t.Fatal("detaching relay terminal must not terminate persistent host session")
	}
}
