package migration

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOldProfileLocks(t *testing.T) {
	root := t.TempDir()
	old, dst := filepath.Join(root, "old"), filepath.Join(root, "current")
	for _, n := range []string{"waddle.lock", "termbay.lock", "registry.lock"} {
		if err := os.MkdirAll(old, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(old, n), nil, 0600); err != nil {
			t.Fatal(err)
		}
		if err := Desktop([]Location{{old, dst}}, false); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Mkdir(old, 0700); err != nil {
		t.Fatal(err)
	}
	lock := filepath.Join(old, "registry.lock")
	if err := os.WriteFile(lock, nil, 0600); err != nil {
		t.Fatal(err)
	}
	release, err := lockExisting(lock)
	if err != nil {
		t.Fatal(err)
	}
	if Move(old, dst) == nil {
		t.Error("moved held lock")
	}
	release()
	if err := Move(old, dst); err != nil {
		t.Fatal(err)
	}
}
