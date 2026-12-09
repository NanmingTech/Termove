// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package sessionhost

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/creack/pty"
	"github.com/google/uuid"
)

func Launch(ctx context.Context, executable, name, cwd string) (*Info, error) {
	if cwd == "" {
		var err error
		cwd, err = os.UserHomeDir()
		if err != nil {
			return nil, err
		}
	}
	stat, err := os.Stat(cwd)
	if err != nil || !stat.IsDir() {
		return nil, fmt.Errorf("session working directory does not exist")
	}
	id := uuid.NewString()
	if name == "" {
		name = "Shell"
	}
	read, write, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	defer read.Close()
	defer write.Close()
	devnull, err := os.OpenFile(os.DevNull, os.O_RDWR, 0)
	if err != nil {
		return nil, err
	}
	defer devnull.Close()
	cmd := exec.Command(executable, "session", "serve", "--id", id, "--name", name, "--cwd", cwd)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = devnull, devnull, devnull
	cmd.ExtraFiles = []*os.File{write}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	write.Close()
	go cmd.Wait()
	ready := make(chan bool, 1)
	go func() { scan := bufio.NewScanner(read); ready <- scan.Scan() && scan.Text() == id }()
	select {
	case ok := <-ready:
		if !ok {
			cmd.Process.Kill()
			return nil, fmt.Errorf("session host failed to start; check helper version, shell and directory permissions")
		}
	case <-ctx.Done():
		cmd.Process.Kill()
		return nil, ctx.Err()
	case <-time.After(10 * time.Second):
		cmd.Process.Kill()
		return nil, fmt.Errorf("session host startup timed out")
	}
	return Inspect(ctx, id)
}

func RunStandalone(id, name, cwd string, ready *os.File) error {
	shell := os.Getenv("SHELL")
	if shell == "" {
		shell = "/bin/sh"
	}
	if !filepath.IsAbs(shell) {
		return fmt.Errorf("SHELL must be an absolute path")
	}
	cmd := exec.Command(shell, "-l")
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
	terminal, err := MakeBoundedPty(original)
	if err != nil {
		original.Close()
		cmd.Process.Kill()
		cmd.Wait()
		return err
	}
	defer terminal.Close()
	go cmd.Wait()
	host, err := Start(id, name, 80, 24, Callbacks{
		Input: func(data []byte) error { _, err := terminal.Write(data); return err },
		Resize: func(cols, rows int) error {
			return pty.Setsize(terminal, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
		},
		Terminate: func() { terminal.Close() }, Takeover: func() {},
	})
	if err != nil {
		return err
	}
	defer host.Close()
	if ready != nil {
		fmt.Fprintln(ready, id)
		ready.Close()
	}
	io.Copy(host, terminal)
	host.End()
	time.Sleep(10 * time.Minute)
	return nil
}
