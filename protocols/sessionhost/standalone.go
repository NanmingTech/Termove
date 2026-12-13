// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"fmt"
	"github.com/creack/pty"
	"io"
	"os"
	"strings"
	"time"
)

func RunStandalone(id, name, cwd string, ready *os.File) error {
	cmd, err := newSessionShell()
	if err != nil {
		return err
	}
	cmd.Dir = cwd
	for _, item := range os.Environ() {
		if !strings.HasPrefix(item, "TERMOVE_") {
			cmd.Env = append(cmd.Env, item)
		}
	}
	cmd.Env = append(cmd.Env, "TERM=xterm-256color", "COLORTERM=truecolor")
	original, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: 80, Rows: 24})
	if err != nil {
		return err
	}
	wait := ProcessWaiter(cmd)
	terminal, err := MakeBoundedPty(original)
	if err != nil {
		original.Close()
		cmd.Process.Kill()
		wait()
		return err
	}
	defer terminal.Close()
	host, err := Start(id, name, 80, 24, Callbacks{
		Standalone: true,
		Directory:  func() string { return ShellDirectory(cmd.Process.Pid, cmd.Dir) },
		Input:      func(data []byte) error { _, err := terminal.Write(data); return err },
		Resize: func(cols, rows int) error {
			return pty.Setsize(terminal, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
		},
		Terminate: func() { terminal.Close() }, Takeover: func() {},
	})
	if err != nil {
		cmd.Process.Kill()
		wait()
		return err
	}
	defer host.Close()
	go func() {
		state, _ := wait()
		if state != nil && state.ExitCode() >= 0 {
			host.RecordExitCode(state.ExitCode())
		}
	}()
	if ready != nil {
		fmt.Fprintln(ready, id)
		ready.Close()
	}
	io.Copy(host, terminal)
	host.EndAfterEOF()
	time.Sleep(10 * time.Minute)
	return nil
}
