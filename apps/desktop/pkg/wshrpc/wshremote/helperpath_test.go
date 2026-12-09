// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRemoteHelperPathIsRunningExecutable(t *testing.T) {
	// The desktop-installed helper need not be under ~/.termove/bin.
	t.Setenv("HOME", t.TempDir())
	path, err := (&ServerImpl{IsLocal: false}).getWshPath()
	if err != nil {
		t.Fatal(err)
	}
	if !filepath.IsAbs(path) {
		t.Fatalf("helper path must be absolute: %q", path)
	}
	actual, err := os.Stat(path)
	if err != nil {
		t.Fatalf("advertised helper does not exist: %v", err)
	}
	executable, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	want, err := os.Stat(executable)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(actual, want) {
		t.Fatalf("advertised helper %q is not the running executable %q", path, executable)
	}
}
