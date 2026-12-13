// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"bufio"
	"context"
	"fmt"
	"github.com/google/uuid"
	"golang.org/x/sys/windows"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

func Launch(ctx context.Context, executable, name, cwd string) (*Info, error) {
	if cwd == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		cwd = home
	}
	stat, err := os.Stat(cwd)
	if err != nil || !stat.IsDir() {
		return nil, fmt.Errorf("session working directory does not exist")
	}
	id := uuid.NewString()
	if name == "" {
		name = "PowerShell"
	}
	read, write, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	defer read.Close()
	cmd := exec.Command(executable, "session", "serve", "--id", id, "--name", name, "--cwd", cwd)
	cmd.Stdout = write
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	err = cmd.Start()
	write.Close()
	if err != nil {
		return nil, err
	}
	go cmd.Wait()
	ready := make(chan bool, 1)
	go func() { scan := bufio.NewScanner(read); ready <- scan.Scan() && scan.Text() == id }()
	select {
	case ok := <-ready:
		if !ok {
			cmd.Process.Kill()
			return nil, fmt.Errorf("session host failed to start; check the shell and session directory permissions")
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

func newSessionShell() (*exec.Cmd, error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return nil, err
	}
	return exec.Command(filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoExit", "-Command", `$originalPrompt = $function:prompt; function global:prompt { if ($PWD.Provider.Name -eq 'FileSystem') { [Console]::Write("$([char]27)]7;$(([uri]$PWD.ProviderPath).AbsoluteUri)$([char]7)") }; & $originalPrompt }`), nil
}
