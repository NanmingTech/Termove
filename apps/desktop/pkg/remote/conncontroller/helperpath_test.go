// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package conncontroller

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestConnServerStartsHelperAtLiteralPath(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("requires a POSIX shell")
	}
	root := t.TempDir()
	relative := "Application Support/wsh's $literal"
	helper := filepath.Join(root, relative)
	if err := os.MkdirAll(filepath.Dir(helper), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(helper, []byte("#!/bin/sh\nif [ \"$1\" = version ]; then printf 'wsh v0.14.17\\n'; else printf '%s\\000' \"$@\"; fi\n"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{filepath.ToSlash(helper), "~/" + relative} {
		cmd := exec.Command(sh, "-c", makeConnServerCommand(path, "alice@mac", "--dev", "--router-domainsocket"))
		cmd.Env = append(os.Environ(), "HOME="+filepath.ToSlash(root))
		output, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("helper at %q failed: %v: %s", path, err, output)
		}
		want := "wsh v0.14.17\nconnserver\x00--conn\x00alice@mac\x00--dev\x00--router-domainsocket\x00"
		if string(output) != want {
			t.Fatalf("helper at %q: got %q, want %q", path, output, want)
		}
	}
}
