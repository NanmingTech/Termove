// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package shellutil

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestRemoteCommandPreservesSessionArguments(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("requires a POSIX shell")
	}
	helper := filepath.Join(t.TempDir(), "Application Support", "wsh's $literal")
	if err := os.MkdirAll(filepath.Dir(helper), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(helper, []byte("#!/bin/sh\nprintf '%s\\000' \"$@\"\n"), 0700); err != nil {
		t.Fatal(err)
	}
	args := []string{"session", "--protocol", "1", "attach", "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7", "--takeover", "--device", "Termove desktop ' $literal; echo wrong"}
	command := QuoteCommand(filepath.ToSlash(helper), args)
	outer := QuoteCommand("/bin/sh", []string{"-c", command})
	// Feed the SSH command as shell input, avoiding Windows/MSYS argv conversion.
	cmd := exec.Command(sh)
	cmd.Stdin = strings.NewReader(outer + "\n")
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("remote command %q failed: %v: %s", outer, err, output)
	}
	want := strings.Join(args, "\x00") + "\x00"
	if string(output) != want {
		t.Fatalf("session arguments changed: got %q, want %q", output, want)
	}
}

func TestRemotePathPreservesLiteralCharactersAndHome(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("requires a POSIX shell")
	}
	for _, path := range []string{"~/.termove/bin/wsh", "~/Application Support/wsh's $literal", "/Application Support/wsh's $(echo wrong)"} {
		t.Run(path, func(t *testing.T) {
			cmd := exec.Command(sh, "-c", "printf '%s' "+QuoteRemotePath(path))
			cmd.Env = append(os.Environ(), "HOME=/test home")
			output, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("path expansion failed: %v: %s", err, output)
			}
			want := path
			if strings.HasPrefix(path, "~/") {
				want = "/test home/" + path[2:]
			}
			if string(output) != want {
				t.Fatalf("got %q, want %q", output, want)
			}
		})
	}
}
