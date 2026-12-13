// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package sessionhost

import (
	"os"
	"os/exec"
	"time"

	"github.com/creack/pty"
	"golang.org/x/sys/unix"
)

// Keep the PTY pollable, including when Setsize asks for its descriptor. Input
// must not block the ownership lock forever when a program stops reading.
type boundedPty struct {
	*os.File
	fd uintptr
}

func (p *boundedPty) Fd() uintptr { return p.fd }
func (p *boundedPty) Write(data []byte) (int, error) {
	if err := p.SetWriteDeadline(time.Now().Add(2 * time.Second)); err != nil {
		return 0, err
	}
	return p.File.Write(data)
}
func (p *boundedPty) WriteString(data string) (int, error) { return p.Write([]byte(data)) }

func MakeBoundedPty(original pty.Pty) (pty.Pty, error) {
	fd, err := unix.Dup(int(original.Fd()))
	if err != nil {
		return nil, err
	}
	unix.CloseOnExec(fd)
	if err := unix.SetNonblock(fd, true); err != nil {
		unix.Close(fd)
		return nil, err
	}
	f := os.NewFile(uintptr(fd), original.Name())
	original.Close()
	return &boundedPty{File: f, fd: uintptr(fd)}, nil
}

func ProcessWaiter(cmd *exec.Cmd) func() (*os.ProcessState, error) {
	return func() (*os.ProcessState, error) { err := cmd.Wait(); return cmd.ProcessState, err }
}
