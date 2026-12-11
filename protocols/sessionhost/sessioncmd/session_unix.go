// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package sessioncmd

import (
	"golang.org/x/sys/unix"
	"io"
	"os"
)

func readinessFile() *os.File               { return os.NewFile(3, "session-ready") }
func enableTerminalOutput() (func(), error) { return func() {}, nil }

func terminalReader(fd int) func() ([]byte, error) {
	buf := make([]byte, 4096)
	return func() ([]byte, error) {
		fds := []unix.PollFd{{Fd: int32(fd), Events: unix.POLLIN}}
		n, err := unix.Poll(fds, 100)
		if err == unix.EINTR {
			return nil, nil
		}
		if err != nil || n == 0 {
			return nil, err
		}
		n, err = unix.Read(fd, buf)
		if err != nil {
			return nil, err
		}
		if n == 0 {
			return nil, io.EOF
		}
		return buf[:n], nil
	}
}
