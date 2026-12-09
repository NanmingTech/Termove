// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package jobmanager

import (
	"encoding/base64"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
)

func TestBlockedInputDoesNotPreventTakeoverOrTermination(t *testing.T) {
	cmd, err := MakeJobCmd("bounded-input", CmdDef{Cmd: "/bin/sh", Args: []string{"-c", "stty -echo -icanon; printf READY; exec sleep 30"}, TermSize: waveobj.TermSize{Rows: 24, Cols: 80}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cmd.TerminateByClosingPtyMaster)
	_, terminal := cmd.GetCmd()
	terminal.(interface{ SetReadDeadline(time.Time) error }).SetReadDeadline(time.Now().Add(5 * time.Second))
	ready := make([]byte, 5)
	if _, err := io.ReadFull(terminal, ready); err != nil || string(ready) != "READY" {
		t.Fatalf("PTY not ready: %q %v", ready, err)
	}
	start := time.Now()
	err = cmd.HandleInput(wshrpc.CommandJobInputData{InputData64: base64.StdEncoding.EncodeToString([]byte(strings.Repeat("a", 1024*1024)))})
	if err == nil {
		t.Fatal("expected bounded write timeout")
	}
	if time.Since(start) > 4*time.Second {
		t.Fatal("input blocked the session lock")
	}
	if err := cmd.SetTermSize(waveobj.TermSize{Rows: 30, Cols: 100}); err != nil {
		t.Fatal(err)
	}
	cmd.TerminateByClosingPtyMaster()
}
