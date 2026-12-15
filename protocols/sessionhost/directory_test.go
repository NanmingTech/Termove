// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"bufio"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestShellDirectoryTracksChildCwd(t *testing.T) {
	base := t.TempDir()
	resolvedBase, err := filepath.EvalSymlinks(base)
	if err == nil && resolvedBase != "" {
		base = resolvedBase
	}
	sub := filepath.Join(base, "nested-cwd")
	if err := os.MkdirAll(sub, 0755); err != nil {
		t.Fatal(err)
	}

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.Command("cmd.exe", "/Q")
	} else {
		cmd = exec.Command("/bin/sh")
	}
	cmd.Dir = base
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = stdin.Close()
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	}()

	var chdirLine string
	if runtime.GOOS == "windows" {
		chdirLine = "cd /d \"" + sub + "\" && echo __CWD_READY__\r\n"
	} else {
		chdirLine = "cd '" + strings.ReplaceAll(sub, "'", "'\\''") + "' && echo __CWD_READY__\n"
	}
	if _, err := stdin.Write([]byte(chdirLine)); err != nil {
		t.Fatal(err)
	}
	scanner := bufio.NewScanner(stdout)
	ready := false
	for scanner.Scan() {
		if strings.Contains(scanner.Text(), "__CWD_READY__") {
			ready = true
			break
		}
	}
	if !ready {
		t.Fatalf("child shell did not confirm chdir")
	}

	got := ShellDirectory(cmd.Process.Pid, base)
	if resolvedGot, rErr := filepath.EvalSymlinks(got); rErr == nil && resolvedGot != "" {
		got = resolvedGot
	}
	if runtime.GOOS == "windows" {
		if !strings.EqualFold(filepath.Clean(got), filepath.Clean(sub)) {
			t.Fatalf("ShellDirectory = %q, want %q", got, sub)
		}
	} else if filepath.Clean(got) != filepath.Clean(sub) {
		t.Fatalf("ShellDirectory = %q, want %q", got, sub)
	}
}
