// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package remote

import (
	"bytes"
	"compress/gzip"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestOpenLocalWshBinarySupportsGzipFallback(t *testing.T) {
	dir := t.TempDir()
	rawPath := filepath.Join(dir, "wsh-0.4.1-windows.arm64.exe")
	want := []byte("MZ-test-arm64-wsh-payload")

	var compressed bytes.Buffer
	gw := gzip.NewWriter(&compressed)
	if _, err := gw.Write(want); err != nil {
		t.Fatal(err)
	}
	if err := gw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(rawPath+".gz", compressed.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}

	rc, size, err := openLocalWshBinary(rawPath)
	if err != nil {
		t.Fatalf("openLocalWshBinary failed: %v", err)
	}
	defer rc.Close()
	if size != int64(len(want)) {
		t.Fatalf("size = %d, want %d", size, len(want))
	}
	got, err := io.ReadAll(rc)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("payload mismatch: got %q want %q", got, want)
	}
}
