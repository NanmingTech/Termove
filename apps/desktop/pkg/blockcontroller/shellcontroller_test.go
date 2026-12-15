// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"bytes"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
)

func TestShellControllerBuffersImmediateStartupInput(t *testing.T) {
	ctrl := MakeShellController("tab-1", "block-1", BlockController_Shell, "local")
	sc, ok := ctrl.(*ShellController)
	if !ok {
		t.Fatalf("expected *ShellController, got %T", ctrl)
	}

	wantSize := waveobj.TermSize{Rows: 48, Cols: 160}
	wantCmd := []byte("314150 + 271820\r")
	if err := sc.SendInput(&BlockInputUnion{TermSize: &wantSize}); err != nil {
		t.Fatalf("SendInput resize before process start returned error: %v", err)
	}
	if err := sc.SendInput(&BlockInputUnion{InputData: wantCmd}); err != nil {
		t.Fatalf("SendInput data before process start returned error: %v", err)
	}

	ch := sc.ensureShellInputCh()
	first := <-ch
	if first.TermSize == nil || *first.TermSize != wantSize {
		t.Fatalf("expected buffered resize %+v, got %+v", wantSize, first.TermSize)
	}
	second := <-ch
	if !bytes.Equal(second.InputData, wantCmd) {
		t.Fatalf("expected buffered input %q, got %q", wantCmd, second.InputData)
	}
}

func TestShellControllerResetInputChOnStartFail(t *testing.T) {
	ctrl := MakeShellController("tab-2", "block-2", BlockController_Shell, "local")
	sc := ctrl.(*ShellController)

	if err := sc.SendInput(&BlockInputUnion{InputData: []byte("early\r")}); err != nil {
		t.Fatalf("SendInput failed: %v", err)
	}
	sc.resetShellInputChOnStartFail()

	reopened := sc.ensureShellInputCh()
	if len(reopened) != 0 {
		t.Fatalf("expected stale input to be discarded on start failure, got %d queued items", len(reopened))
	}
	if err := sc.SendInput(&BlockInputUnion{InputData: []byte("retry\r")}); err != nil {
		t.Fatalf("SendInput after reset returned error: %v", err)
	}
	msg := <-reopened
	if !bytes.Equal(msg.InputData, []byte("retry\r")) {
		t.Fatalf("expected %q, got %q", "retry\r", msg.InputData)
	}
}
