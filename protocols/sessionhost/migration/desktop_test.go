// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package migration

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestDesktopPreservesDatabaseFamilyAndHostReferences(t *testing.T) {
	for _, previous := range previousNames {
		t.Run(previous, func(t *testing.T) {
			base := t.TempDir()
			old, current := filepath.Join(base, previous), filepath.Join(base, "termove")
			if err := os.MkdirAll(filepath.Join(old, "db"), 0700); err != nil {
				t.Fatal(err)
			}
			for _, suffix := range []string{".db", ".db-wal", ".db-shm"} {
				if err := os.WriteFile(filepath.Join(old, "db", previous+suffix), []byte(suffix), 0600); err != nil {
					t.Fatal(err)
				}
			}
			alias := previous + "-session-8c4bd135-a360-45a1-be50-3410ee06409f"
			config := map[string]any{alias: map[string]any{"ssh:hostname": "example.test", "ssh:proxyjump": []string{alias + "-jump"}}, alias + "-jump": map[string]any{"ssh:user": "alice"}}
			data, _ := json.Marshal(config)
			if err := os.WriteFile(filepath.Join(old, "connections.json"), data, 0600); err != nil {
				t.Fatal(err)
			}
			for i := 0; i < 2; i++ {
				if err := Desktop([]Location{{old, current}}, false); err != nil {
					t.Fatal(err)
				}
			}
			for _, suffix := range []string{".db", ".db-wal", ".db-shm"} {
				b, err := os.ReadFile(filepath.Join(current, "db", "termove"+suffix))
				if err != nil || string(b) != suffix {
					t.Fatalf("lost %s: %v", suffix, err)
				}
			}
			data, err := os.ReadFile(filepath.Join(current, "connections.json"))
			if err != nil || strings.Contains(string(data), previous) || !strings.Contains(string(data), renameAlias(alias)+"-jump") {
				t.Fatal("saved host or jump reference was not migrated")
			}
			if _, err := os.Stat(old); !os.IsNotExist(err) {
				t.Fatal("previous path still exists")
			}
		})
	}
}

func TestConflictingFilesArePreserved(t *testing.T) {
	base := t.TempDir()
	a, b := filepath.Join(base, "a"), filepath.Join(base, "b")
	for _, p := range []string{a, b} {
		if err := os.WriteFile(p, []byte(p), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := Move(a, b); err == nil {
		t.Fatal("expected a conflict")
	}
	for _, p := range []string{a, b} {
		data, err := os.ReadFile(p)
		if err != nil || string(data) != p {
			t.Fatal("conflict overwrote existing data")
		}
	}
}

func TestDesktopDoesNotMixDatabaseFamilies(t *testing.T) {
	base := t.TempDir()
	old, current := filepath.Join(base, "termbay"), filepath.Join(base, "termove")
	for dir, file := range map[string]string{old: "termbay.db-wal", current: "termove.db"} {
		if err := os.MkdirAll(filepath.Join(dir, "db"), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "db", file), []byte(file), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := Desktop([]Location{{old, current}}, false); err == nil {
		t.Fatal("two raw profiles merged")
	}
	if _, err := os.Stat(filepath.Join(old, "db", "termbay.db-wal")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(current, "db", "termove.db")); err != nil {
		t.Fatal(err)
	}
}

func TestDesktopMacBundlePreferences(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("macOS bundle preferences")
	}
	prefs := filepath.Join(t.TempDir(), "Preferences")
	if err := os.Mkdir(prefs, 0700); err != nil {
		t.Fatal(err)
	}
	old, current := filepath.Join(prefs, "dev.commandline.waddle.plist"), filepath.Join(prefs, "dev.commandline.termove.plist")
	write := func(p, value string, timestamp int) {
		data := fmt.Sprintf(`<?xml version="1.0"?><plist version="1.0"><dict><key>custom</key><string>%s</string><key>SKPurchaseIntentUpdatesLastChecked</key><real>%d</real></dict></plist>`, value, timestamp)
		if err := os.WriteFile(p, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(old, "original", 10)
	write(current, "independent", 20)
	if err := Desktop([]Location{{old, current}}, false); err == nil {
		t.Fatal("independent preferences merged")
	}
	write(current, "original", 20)
	if err := Desktop([]Location{{old, current}}, false); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(old); !os.IsNotExist(err) {
		t.Fatal("legacy preferences remain")
	}
}
