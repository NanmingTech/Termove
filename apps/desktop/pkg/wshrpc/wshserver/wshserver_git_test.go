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
		})
	}
}
