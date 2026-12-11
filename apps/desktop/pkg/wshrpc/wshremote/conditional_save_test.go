package wshremote

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
)

func TestConditionalEditorSavePreservesConcurrentChanges(t *testing.T) {
	file := filepath.Join(t.TempDir(), "edited.txt")
	write := func(text string) {
		t.Helper()
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	baseline := fmt.Sprintf("%x", sha256.Sum256([]byte("initial")))
	req := wshrpc.FileData{Info: &wshrpc.FileInfo{Path: file, Opts: &wshrpc.FileOpts{Truncate: true, ExpectedSHA256: baseline}}, Data64: base64.StdEncoding.EncodeToString([]byte("new"))}
	remote := ServerImpl{}
	write("other writer")
	if err := remote.RemoteWriteFileCommand(context.Background(), req); err == nil {
		t.Fatal("overwrote a changed file")
	}
	if bytes, _ := os.ReadFile(file); string(bytes) != "other writer" {
		t.Fatal("concurrent edit was lost")
	}
	write("initial")
	if err := remote.RemoteWriteFileCommand(context.Background(), req); err != nil {
		t.Fatal(err)
	}
	if bytes, _ := os.ReadFile(file); string(bytes) != "new" {
		t.Fatal("replacement was not truncated")
	}
}

func TestFirstEditorSaveOnlyCreatesMissingFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "新文件.csv")
	req := wshrpc.FileData{Info: &wshrpc.FileInfo{Path: path, Opts: &wshrpc.FileOpts{Truncate: true, ExpectedSHA256: "absent"}}, Data64: "YQ=="}
	server := ServerImpl{}
	if err := server.RemoteWriteFileCommand(context.Background(), req); err != nil {
		t.Fatal(err)
	}
	req.Data64 = "Yg=="
	if err := server.RemoteWriteFileCommand(context.Background(), req); err == nil {
		t.Fatal("first save replaced an existing file")
	}
	if content, err := os.ReadFile(path); err != nil || string(content) != "a" {
		t.Fatalf("original content changed: %q, %v", content, err)
	}
}
