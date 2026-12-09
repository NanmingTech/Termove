// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package jobmanager

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/waveobj"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wshrpc"
	"github.com/wu-zhonghua/Termove/protocols/sessionhost"
)

func TestExistingDurableTransportHandsOffItsActualPty(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	jm := &JobManager{JobId: uuid.NewString(), StreamManager: MakeStreamManager()}
	defer jm.StreamManager.Close()
	_, err := jm.StartJob(nil, wshrpc.CommandStartJobData{Cmd: "/bin/sh", Args: []string{"-i"}, TermSize: waveobj.TermSize{Cols: 80, Rows: 24}})
	if err != nil {
		t.Fatal(err)
	}
	defer jm.Session.Close()
	defer jm.Cmd.TerminateByClosingPtyMaster()
	writeOld := func(input string) error {
		return jm.WithLegacy(nil, func() error {
			return jm.Cmd.HandleInput(wshrpc.CommandJobInputData{InputData64: base64.StdEncoding.EncodeToString([]byte(input))})
		})
	}
	history := func() string {
		c, err := sessionhost.Dial(context.Background(), jm.JobId, sessionhost.Request{Op: "history"})
		if err != nil {
			t.Fatal(err)
		}
		defer c.Conn.Close()
		event, err := c.Read()
		if err != nil {
			t.Fatal(err)
		}
		return event.Data
	}
	waitText := func(value string) {
		deadline := time.Now().Add(3 * time.Second)
		for time.Now().Before(deadline) {
			if strings.Contains(history(), value) {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("missing PTY output %q: %q", value, history())
	}
	if err := writeOld("crossdev=original; printf '%s_%s\\n' legacy state\n"); err != nil {
		t.Fatal(err)
	}
	waitText("legacy_state")
	c, err := sessionhost.Dial(context.Background(), jm.JobId, sessionhost.Request{Op: "attach", Takeover: true, Device: "phone", Cols: 80, Rows: 24})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Conn.Close()
	first, err := c.Read()
	if err != nil {
		t.Fatal(err)
	}
	c.Activate(first.Lease)
	if !strings.Contains(first.Data, "legacy_state") {
		t.Fatal("original desktop's screen was lost")
	}
	if err := writeOld("exit\n"); err != sessionhost.ErrTakenOver {
		t.Fatalf("old input was accepted: %v", err)
	}
	if handled, err := sessionhost.LegacyTerminate(jm.JobId); !handled || err == nil {
		t.Fatal("old desktop cleanup bypassed ownership")
	}
	if err := c.Send(sessionhost.Request{Op: "input", Data: []byte("printf '%s_%s\\n' \"$crossdev\" resumed\n")}); err != nil {
		t.Fatal(err)
	}
	waitText("original_resumed")
	if err := c.Send(sessionhost.Request{Op: "terminate"}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-jm.Session.Finished():
	case <-time.After(3 * time.Second):
		t.Fatal("explicit termination did not end PTY")
	}
}
