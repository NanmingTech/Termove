// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"io"
	"os"
	"testing"
)

func TestSessionWrapWaitPersistsExitCodeAndClosesPipeEOF(t *testing.T) {
	rIn, wIn, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	rOut, wOut, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	pp := &PipePty{
		remoteStdinRead:   rIn,
		remoteStdinWrite:  wIn,
		remoteStdoutRead:  rOut,
		remoteStdoutWrite: wOut,
	}
	defer pp.Close()

	sw := MakeSessionWrap(nil, "", pp)
	if got := sw.ExitCode(); got != -1 {
		t.Fatalf("expected ExitCode -1 before Wait, got %d", got)
	}
	if err := sw.Wait(); err != nil {
		t.Fatalf("Wait() failed: %v", err)
	}
	if got := sw.ExitCode(); got != 0 {
		t.Fatalf("expected ExitCode 0 after clean Wait, got %d", got)
	}
	buf := make([]byte, 8)
	n, readErr := pp.Read(buf)
	if n != 0 || readErr != io.EOF {
		t.Fatalf("expected io.EOF from PipePty after Wait, got n=%d err=%v", n, readErr)
	}
}
