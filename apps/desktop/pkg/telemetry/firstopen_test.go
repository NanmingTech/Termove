package telemetry

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFirstOpenSkipsUpgradesAndDisabledProfiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), firstOpenFile)
	unexpected := func(string) bool {
		t.Fatal("unexpected report")
		return true
	}
	deliverFirstOpen(path, "0.1.1", true, unexpected)
	if err := os.WriteFile(path, []byte("0.1.1"), 0600); err != nil {
		t.Fatal(err)
	}
	deliverFirstOpen(path, "0.1.1", false, unexpected)
	deliverFirstOpen(path, "0.1.1", true, unexpected)
}

func TestFirstOpenRetriesOfflineThenCountsOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), firstOpenFile)
	if err := os.WriteFile(path, []byte("0.1.1"), 0600); err != nil {
		t.Fatal(err)
	}
	deliverFirstOpen(path, "0.1.1", true, func(string) bool { return false })
	version, err := os.ReadFile(path)
	if err != nil || string(version) != "0.1.1" {
		t.Fatalf("pending version %q, error %v", version, err)
	}
	reports := 0
	record := func(string) bool {
		reports++
		return true
	}
	deliverFirstOpen(path, string(version), true, record)
	deliverFirstOpen(path, string(version), true, record)
	if reports != 1 {
		t.Fatalf("got %d reports", reports)
	}
}
