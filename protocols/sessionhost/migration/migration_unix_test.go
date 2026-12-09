//go:build unix

package migration

import (
	"net"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestMigrationKeepsListeningSocketAndSessionRecord(t *testing.T) {
	for _, previous := range previousNames {
		t.Run(previous, func(t *testing.T) {
			tmp, err := os.MkdirTemp("/tmp", "tb-")
			if err != nil {
				t.Fatal(err)
			}
			defer os.RemoveAll(tmp)
			home := t.TempDir()
			suffix := "-sessions-" + strconv.Itoa(os.Getuid())
			records := filepath.Join(home, "."+previous, "sessions-v1")
			old := filepath.Join(tmp, previous+suffix)
			for _, p := range []string{records, old, filepath.Join(home, ".termove", "bin")} {
				if err := os.MkdirAll(p, 0700); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(filepath.Join(records, "test.json"), []byte("private"), 0600); err != nil {
				t.Fatal(err)
			}
			listener, err := net.Listen("unix", filepath.Join(old, "test.sock"))
			if err != nil {
				t.Fatal(err)
			}
			defer listener.Close()
			for i := 0; i < 2; i++ {
				if err := migrateHost(home, tmp, os.Getuid(), nil); err != nil {
					t.Fatal(err)
				}
			}
			c, err := net.Dial("unix", filepath.Join(tmp, "termove"+suffix, "test.sock"))
			if err != nil {
				t.Fatal(err)
			}
			c.Close()
			b, err := os.ReadFile(filepath.Join(home, ".termove", "sessions-v1", "test.json"))
			if err != nil || string(b) != "private" {
				t.Fatalf("record lost: %v", err)
			}
			if _, err := os.Stat(old); !os.IsNotExist(err) {
				t.Fatal("old socket directory remains")
			}
		})
	}
}

func TestHostPreservesOpenClassicDesktop(t *testing.T) {
	for _, previous := range previousNames {
		t.Run(previous, func(t *testing.T) {
			home := t.TempDir()
			old := filepath.Join(home, "."+previous)
			if err := os.Mkdir(old, 0700); err != nil {
				t.Fatal(err)
			}
			lock := filepath.Join(old, previous+".lock")
			if err := os.WriteFile(lock, nil, 0600); err != nil {
				t.Fatal(err)
			}
			unlock, err := lockExisting(lock)
			if err != nil {
				t.Fatal(err)
			}
			defer unlock()
			if err := migrateHost(home, t.TempDir(), os.Getuid(), nil); err == nil {
				t.Fatal("expected the open desktop to block migration")
			}
			if _, err := os.Stat(lock); err != nil {
				t.Fatal("open desktop lock was moved", err)
			}
		})
	}
}
