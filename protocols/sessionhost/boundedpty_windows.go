// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"github.com/creack/pty"
	"os"
	"os/exec"
	"time"
)

// photostorm/pty waits on cmd.Process internally. Obtain an independent
// process handle before starting the session registry and output reader.
func ProcessWaiter(cmd *exec.Cmd) func() (*os.ProcessState, error) {
	proc, err := os.FindProcess(cmd.Process.Pid)
	return func() (*os.ProcessState, error) {
		if err != nil {
			return nil, err
		}
		state, err := proc.Wait()
		if err == nil && !state.Success() {
			err = &exec.ExitError{ProcessState: state}
		}
		return state, err
	}
}

type boundedPty struct {
	pty.Pty
	writing chan struct{}
}

func MakeBoundedPty(original pty.Pty) (pty.Pty, error) {
	return &boundedPty{original, make(chan struct{}, 1)}, nil
}

func (p *boundedPty) Write(data []byte) (int, error) {
	select {
	case p.writing <- struct{}{}:
	default:
		return 0, os.ErrDeadlineExceeded
	}
	type result struct {
		n   int
		err error
	}
	done := make(chan result, 1)
	buf := append([]byte(nil), data...)
	go func() {
		n, err := p.Pty.Write(buf)
		<-p.writing
		done <- result{n, err}
	}()
	select {
	case r := <-done:
		return r.n, r.err
	case <-time.After(2 * time.Second):
		return 0, os.ErrDeadlineExceeded
	}
}
func (p *boundedPty) WriteString(data string) (int, error) { return p.Write([]byte(data)) }
