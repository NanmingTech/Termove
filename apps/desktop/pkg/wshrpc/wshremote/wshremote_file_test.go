// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
)

func TestStatToFileInfoMarksDirectorySymlinks(t *testing.T) {
	tempDir := t.TempDir()
	targetDir := filepath.Join(tempDir, "target")
	linkPath := filepath.Join(tempDir, "linked")

	if err := os.Mkdir(targetDir, 0755); err != nil {
		t.Fatalf("creating target dir: %v", err)
	}
	if err := os.Symlink(targetDir, linkPath); err != nil {
		if runtime.GOOS == "windows" && errors.Is(err, syscall.Errno(1314)) {
			t.Skipf("skipping symlink test on Windows without symlink privilege: %v", err)
		}
		t.Fatalf("creating symlink: %v", err)
	}

	linkInfo, err := os.Lstat(linkPath)
	if err != nil {
		t.Fatalf("lstat symlink: %v", err)
	}

	fileInfo := statToFileInfo(linkPath, linkInfo, false)

	if !fileInfo.Symlink {
		t.Fatalf("expected symlink metadata to be true")
	}
	if !fileInfo.IsDir {
		t.Fatalf("expected directory symlink to be expandable as a directory")
	}
	if fileInfo.MimeType != "directory" {
		t.Fatalf("expected directory symlink mimetype to be directory, got %q", fileInfo.MimeType)
	}
}

func TestRemoteWriteFileConditionalSaveAtomic(t *testing.T) {
	srv := &ServerImpl{}
	ctx := context.Background()
	dir := t.TempDir()
	filePath := filepath.Join(dir, "config.txt")

	initial := []byte("version=1\n")
	if err := srv.RemoteWriteFileCommand(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: filePath,
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: "absent",
			},
		},
		Data64: base64.StdEncoding.EncodeToString(initial),
	}); err != nil {
		t.Fatalf("conditional create failed: %v", err)
	}

	if err := srv.RemoteWriteFileCommand(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: filePath,
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: "absent",
			},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte("overwrite")),
	}); err == nil {
		t.Fatalf("expected error when saving with ExpectedSHA256=absent on existing file")
	}

	sum := sha256.Sum256(initial)
	initialHash := hex.EncodeToString(sum[:])

	if err := srv.RemoteWriteFileCommand(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: filePath,
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: strings.Repeat("0", 64),
			},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte("stale")),
	}); err == nil {
		t.Fatalf("expected error on mismatched ExpectedSHA256")
	}
	got, err := os.ReadFile(filePath)
	if err != nil {
		t.Fatalf("read after mismatch failed: %v", err)
	}
	if string(got) != string(initial) {
		t.Fatalf("file modified after hash mismatch: got %q, want %q", got, initial)
	}

	updated := []byte("version=2\n")
	if err := srv.RemoteWriteFileCommand(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: filePath,
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: initialHash,
			},
		},
		Data64: base64.StdEncoding.EncodeToString(updated),
	}); err != nil {
		t.Fatalf("conditional atomic replace failed: %v", err)
	}
	got, err = os.ReadFile(filePath)
	if err != nil {
		t.Fatalf("read after replace failed: %v", err)
	}
	if string(got) != string(updated) {
		t.Fatalf("unexpected updated content: got %q, want %q", got, updated)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("readdir failed: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "config.txt" {
		t.Fatalf("expected no leftover temp files, got %d entries", len(entries))
	}
}

func TestRemoteWriteFileConditionalSaveRejectsReadOnlyFile(t *testing.T) {
	srv := &ServerImpl{}
	ctx := context.Background()
	dir := t.TempDir()
	roPath := filepath.Join(dir, "readonly.txt")
	original := []byte("immutable-original\n")
	if err := os.WriteFile(roPath, original, 0644); err != nil {
		t.Fatalf("write readonly fixture: %v", err)
	}
	if err := os.Chmod(roPath, 0444); err != nil {
		t.Fatalf("chmod 0444: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(roPath, 0644) })

	sum := sha256.Sum256(original)
	hash := hex.EncodeToString(sum[:])

	err := srv.RemoteWriteFileCommand(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: roPath,
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: hash,
			},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte("should-not-replace\n")),
	})
	if err == nil {
		t.Fatalf("expected conditional save on 0444 read-only file to fail")
	}
	if !errors.Is(err, fs.ErrPermission) {
		t.Fatalf("expected permission error, got %v", err)
	}

	got, readErr := os.ReadFile(roPath)
	if readErr != nil {
		t.Fatalf("read back readonly file: %v", readErr)
	}
	if string(got) != string(original) {
		t.Fatalf("readonly file was modified: got %q, want %q", got, original)
	}
	info, statErr := os.Stat(roPath)
	if statErr != nil {
		t.Fatalf("stat readonly file: %v", statErr)
	}
	if info.Mode().Perm()&0222 != 0 {
		t.Fatalf("readonly file permissions changed: %o", info.Mode().Perm())
	}
	entries, dirErr := os.ReadDir(dir)
	if dirErr != nil {
		t.Fatalf("readdir: %v", dirErr)
	}
	if len(entries) != 1 || entries[0].Name() != "readonly.txt" {
		t.Fatalf("unexpected temp files left behind: %d entries", len(entries))
	}
}
