// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package sessioncmd

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"golang.org/x/sys/unix"
	"golang.org/x/term"
)

func sessionAttach(parent context.Context, id, device string, takeover, terminate bool) error {
	fd := int(os.Stdin.Fd())
	cols, rows, err := term.GetSize(fd)
	if err != nil {
		return fmt.Errorf("a terminal is required; connect using ssh -t")
	}
	cols, rows = min(cols, sessionhost.MaxCols), min(rows, sessionhost.MaxRows)
	c, err := sessionhost.Dial(parent, id, sessionhost.Request{Op: "attach", Device: device, Takeover: takeover, Cols: cols, Rows: rows})
	if err != nil {
		return err
	}
	defer c.Conn.Close()
	first, err := c.Read()
	if err != nil {
		return err
	}
	c.Activate(first.Lease)
	if terminate {
		return c.Send(sessionhost.Request{Op: "terminate"})
	}
	old, err := term.MakeRaw(fd)
	if err != nil {
		return err
	}
	defer term.Restore(fd, old)
	ended := false
	fmt.Print("\x1b[?1049h\x1b[2J", first.Data)
	defer func() {
		fmt.Print("\x1b[?2026l\x1b[0m\x1b[?1l\x1b[?9l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1004l\x1b[?1005l\x1b[?1006l\x1b[?1015l\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l\r\n")
		if ended {
			fmt.Print("任务已结束 / Task ended.\r\n")
		} else {
			fmt.Print("已断开，任务保留 / Disconnected; task remains on host.\r\n")
		}
	}()
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	finished := make(chan error, 1)
	readerDone := make(chan struct{})
	defer func() { c.Conn.Close(); <-readerDone }()
	go func() {
		defer close(readerDone)
		for {
			event, err := c.Read()
			if err != nil {
				finished <- fmt.Errorf("connection ended or another device took control: %w", err)
				cancel()
				return
			}
			if event.Data != "" {
				fmt.Print(event.Data)
			}
			if event.Type == "ended" {
				ended = true
				finished <- nil
				cancel()
				return
			}
		}
	}()
	var prefix bool
	lastResize := time.Now()
	buf := make([]byte, 4096)
	for {
		select {
		case <-ctx.Done():
			select {
			case err := <-finished:
				return err
			default:
				return nil
			}
		default:
		}
		fds := []unix.PollFd{{Fd: int32(fd), Events: unix.POLLIN}}
		n, err := unix.Poll(fds, 100)
		if err != nil && err != unix.EINTR {
			return err
		}
		if n > 0 {
			count, err := unix.Read(fd, buf)
			if err != nil {
				return err
			}
			if count == 0 {
				return nil
			}
			out := make([]byte, 0, count)
			for _, b := range buf[:count] {
				if prefix {
					prefix = false
					if b == 'd' {
						c.Send(sessionhost.Request{Op: "detach"})
						return nil
					}
					out = append(out, 29)
					if b == 29 {
						continue
					}
				}
				if b == 29 {
					prefix = true
				} else {
					out = append(out, b)
				}
			}
			if len(out) > 0 {
				if err := c.Send(sessionhost.Request{Op: "input", Data: out}); err != nil {
					return err
				}
			}
		}
		if time.Since(lastResize) > 200*time.Millisecond {
			w, h, err := term.GetSize(fd)
			w, h = min(w, sessionhost.MaxCols), min(h, sessionhost.MaxRows)
			if err == nil && w > 0 && h > 0 && (w != cols || h != rows) {
				cols, rows = w, h
				if err := c.Send(sessionhost.Request{Op: "resize", Cols: w, Rows: h}); err != nil {
					return err
				}
			}
			lastResize = time.Now()
		}
	}
}
