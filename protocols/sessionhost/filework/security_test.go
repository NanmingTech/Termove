// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package filework

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestResolvePathBlocksRelativeTraversalAndInternalState(t *testing.T) {
	if _, err := ResolvePathForOS("../../etc/passwd", "/home/alice", "linux"); err == nil {
		t.Fatal("expected relative .. traversal on POSIX to fail")
	}
	if _, err := ResolvePathForOS(`..\..\Windows`, `C:\Users\Alice`, "windows"); err == nil {
		t.Fatal("expected relative .. traversal on Windows to fail")
	}

	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	protectedDir := filepath.Join(home, ".termove", "sessions-v1", "relay-devices")
	if err := os.MkdirAll(protectedDir, 0o700); err != nil {
		t.Fatalf("mkdir protected: %v", err)
	}
	if _, _, err := ResolvePath(protectedDir); err == nil {
		t.Fatal("expected ResolvePath to block ~/.termove/sessions-v1/relay-devices")
	}
	if _, _, err := ResolvePath(filepath.Join(home, ".termove", "sessions-v1")); err == nil {
		t.Fatal("expected ResolvePath to block ~/.termove/sessions-v1")
	}
	allowedDir := filepath.Join(home, "workspace")
	if err := os.MkdirAll(allowedDir, 0o755); err != nil {
		t.Fatalf("mkdir allowed: %v", err)
	}
	if got, _, err := ResolvePath(allowedDir); err != nil || got != filepath.Clean(allowedDir) {
		t.Fatalf("expected normal workspace dir to resolve, got (%q, %v)", got, err)
	}
}

func TestValidateSingleNameWindowsEdgeCases(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows filename rules apply on Windows")
	}
	for _, bad := range []string{"foo.", "foo ", "CON", "nul.txt", "COM1", "a<b>c"} {
		if err := ValidateSingleName(bad); err == nil {
			t.Errorf("expected ValidateSingleName(%q) to fail on Windows", bad)
		}
	}
}

func TestSaveTextRejectsReadOnlyFileAndAllowsRecoveryCopy(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("USERPROFILE", dir)

	roPath := filepath.Join(dir, "locked.txt")
	original := "keep-me\n"
	if err := os.WriteFile(roPath, []byte(original), 0o644); err != nil {
		t.Fatalf("write locked fixture: %v", err)
	}
	if err := os.Chmod(roPath, 0o444); err != nil {
		t.Fatalf("chmod 0444: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(roPath, 0o644) })

	sum := sha256.Sum256([]byte(original))
	hash := hex.EncodeToString(sum[:])

	resp := Execute(context.Background(), Request{
		Op:             "save",
		Path:           roPath,
		Text:           "overwrite-attempt\n",
		ExpectedSHA256: hash,
		Confirmed:      true,
	})
	if resp.Error != "denied" {
		t.Fatalf("expected denied error on 0444 save, got %+v", resp)
	}
	got, err := os.ReadFile(roPath)
	if err != nil {
		t.Fatalf("read back locked file: %v", err)
	}
	if string(got) != original {
		t.Fatalf("locked file modified: got %q, want %q", got, original)
	}

	copyResp := Execute(context.Background(), Request{
		Op:             "save",
		Path:           roPath,
		Text:           "saved-as-copy\n",
		ExpectedSHA256: hash,
		ConflictPolicy: "copy",
		NewName:        "unlocked-copy.txt",
		Confirmed:      true,
	})
	if copyResp.Error != "" {
		t.Fatalf("expected recovery copy in writable dir to succeed, got %+v", copyResp)
	}
	copyGot, err := os.ReadFile(filepath.Join(dir, "unlocked-copy.txt"))
	if err != nil {
		t.Fatalf("read back copy: %v", err)
	}
	if string(copyGot) != "saved-as-copy\n" {
		t.Fatalf("unexpected copy content: %q", copyGot)
	}
}
