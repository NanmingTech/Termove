// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0
package wshserver_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshremote"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshserver"
	"github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
)

func TestLocalAndRemoteGitRoutes(t *testing.T) {
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	for name, command := range map[string]func(context.Context, string) (string, error){
		"desktop": new(wshserver.WshServer).GitWorkCommand,
		"ssh":     new(wshremote.ServerImpl).GitWorkCommand,
	} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			run := func(q gitwork.Request) json.RawMessage {
				t.Helper()
				q.Cwd = dir
				input, err := json.Marshal(q)
				if err != nil {
					t.Fatal(err)
				}
				raw, err := command(context.Background(), string(input))
				var res struct {
					Data  json.RawMessage
					Error string
				}
				if err != nil || json.Unmarshal([]byte(raw), &res) != nil || res.Error != "" {
					t.Fatalf("%s failed (%v, %s)", q.Op, err, res.Error)
				}
				return res.Data
			}
			run(gitwork.Request{Op: "init"})
			if err := os.WriteFile(filepath.Join(dir, "sample"), []byte("one"), 0600); err != nil {
				t.Fatal(err)
			}
			run(gitwork.Request{Op: "stage", Paths: []string{"sample"}})
			run(gitwork.Request{Op: "identity", Name: "Fixture", Value: "test@example.invalid"})
			run(gitwork.Request{Op: "commit", Message: "First"})
			var history []string
			if json.Unmarshal(run(gitwork.Request{Op: "history"}), &history) != nil || len(history) != 6 || history[5] != "First" {
				t.Fatal("commit absent from history")
			}

			nestedFile := filepath.Join(dir, "docs", "notes.md")
			if err := os.MkdirAll(filepath.Dir(nestedFile), 0755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(nestedFile, []byte("hello patrol\n"), 0600); err != nil {
				t.Fatal(err)
			}
			fileStatusReq, err := json.Marshal(gitwork.Request{Op: "status", Cwd: nestedFile})
			if err != nil {
				t.Fatal(err)
			}
			rawFileStatus, err := command(context.Background(), string(fileStatusReq))
			if err != nil {
				t.Fatalf("status from file path returned rpc error: %v", err)
			}
			var fileStatusRes struct {
				Data struct {
					Root  string               `json:"root"`
					Cwd   string               `json:"cwd"`
					Files []gitwork.FileStatus `json:"files"`
				} `json:"data"`
				Error string `json:"error"`
			}
			if err := json.Unmarshal([]byte(rawFileStatus), &fileStatusRes); err != nil || fileStatusRes.Error != "" {
				t.Fatalf("status from file path failed: err=%v resErr=%s raw=%s", err, fileStatusRes.Error, rawFileStatus)
			}
			if fileStatusRes.Data.Root == "" {
				t.Fatalf("expected repository root when opening Git from %s, got empty root", nestedFile)
			}
			foundNotes := false
			for _, f := range fileStatusRes.Data.Files {
				if f.Path == "docs/notes.md" {
					foundNotes = true
					break
				}
			}
			if !foundNotes {
				t.Fatalf("expected docs/notes.md in status files, got %+v", fileStatusRes.Data.Files)
			}

			outsideDir := t.TempDir()
			outsideFile := filepath.Join(outsideDir, "outside.md")
			if err := os.WriteFile(outsideFile, []byte("not in git\n"), 0600); err != nil {
				t.Fatal(err)
			}
			outsideReq, err := json.Marshal(gitwork.Request{Op: "status", Cwd: outsideFile})
			if err != nil {
				t.Fatal(err)
			}
			rawOutside, err := command(context.Background(), string(outsideReq))
			if err != nil {
				t.Fatalf("status from outside file returned rpc error: %v", err)
			}
			var outsideRes struct {
				Data struct {
					Root string `json:"root"`
					Cwd  string `json:"cwd"`
				} `json:"data"`
				Error string `json:"error"`
			}
			if err := json.Unmarshal([]byte(rawOutside), &outsideRes); err != nil || outsideRes.Error != "" {
				t.Fatalf("expected non-repo status without directory error, got err=%v resErr=%s raw=%s", err, outsideRes.Error, rawOutside)
			}
			if outsideRes.Data.Root != "" || outsideRes.Data.Cwd == "" {
				t.Fatalf("expected empty root and resolved parent cwd for outside file, got %+v", outsideRes.Data)
			}
		})
	}
}
