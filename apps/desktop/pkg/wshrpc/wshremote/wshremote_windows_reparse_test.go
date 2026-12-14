// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package wshremote

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestStatToFileInfoMarksWindowsDirectoryJunctionAndSystemSymlink(t *testing.T) {
	tempDir := t.TempDir()
	targetDir := filepath.Join(tempDir, "target")
	junctionPath := filepath.Join(tempDir, "junction-dir")

	if err := os.Mkdir(targetDir, 0755); err != nil {
		t.Fatalf("creating target dir: %v", err)
	}
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", junctionPath, targetDir).CombinedOutput(); err != nil {
		t.Fatalf("creating directory junction: %v (%s)", err, string(out))
	}

	jInfo, err := os.Lstat(junctionPath)
	if err != nil {
		t.Fatalf("lstat junction: %v", err)
	}
	jFileInfo := statToFileInfo(junctionPath, jInfo, false)
	if !jFileInfo.Symlink {
		t.Fatalf("expected junction symlink metadata to be true")
	}
	if !jFileInfo.IsDir {
		t.Fatalf("expected directory junction to be expandable as a directory")
	}
	if jFileInfo.MimeType != "directory" {
		t.Fatalf("expected directory junction mimetype to be directory, got %q", jFileInfo.MimeType)
	}

	sysSymlink := `C:\Users\All Users`
	sInfo, sErr := os.Lstat(sysSymlink)
	if sErr != nil {
		t.Skipf("built-in Windows SYMLINKD %s not accessible: %v", sysSymlink, sErr)
	}
	if sInfo.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("expected %s to have os.ModeSymlink, got mode %v", sysSymlink, sInfo.Mode())
	}
	sFileInfo := statToFileInfo(sysSymlink, sInfo, false)
	if !sFileInfo.Symlink || !sFileInfo.IsDir || sFileInfo.MimeType != "directory" {
		t.Fatalf("expected system SYMLINKD %s to be marked symlink+dir+directory, got %+v", sysSymlink, sFileInfo)
	}
}
