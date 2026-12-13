package wshremote

import (
	"context"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"os"
	"path/filepath"
	"testing"
)

func TestCopyPreservesSource(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "source")
	if err := os.WriteFile(src, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	paths := []string{dir, src}
	for j, link := range []func(string, string) error{os.Link, os.Symlink} {
		dst := src + string(rune('a'+j))
		if link(src, dst) == nil {
			paths = append(paths, dst)
		}
	}
	for _, dst := range paths {
		if err := remoteCopyFileInternal(src, dst, src, dst, false, true); err == nil {
			t.Fatal(dst)
		}
		if b, err := os.ReadFile(src); err != nil || string(b) != "keep" {
			t.Fatal(string(b), err)
		}
	}
	out := t.TempDir()
	dest := filepath.Join(out, "source")
	if err := os.WriteFile(dest, []byte("old"), 0600); err != nil {
		t.Fatal(err)
	}
	req := wshrpc.CommandFileCopyData{SrcUri: "wsh://local/" + src, DestUri: "wsh://local/" + out}
	var server ServerImpl
	if server.RemoteFileMoveCommand(context.Background(), req) == nil {
		t.Fatal("overwrite")
	}
	req.Opts = &wshrpc.FileCopyOpts{Overwrite: true}
	if err := server.RemoteFileMoveCommand(context.Background(), req); err != nil {
		t.Fatal(err)
	}
	if b, e := os.ReadFile(dest); e != nil || string(b) != "keep" {
		t.Fatal(e)
	}
}
