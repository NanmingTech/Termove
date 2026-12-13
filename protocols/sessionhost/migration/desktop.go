// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package migration

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

type Location struct {
	From string
	To   string
}

// Desktop runs before Electron or the backend opens a profile. Hold existing
// database locks through the rename so an older running server cannot write
// a new WAL under the previous pathname.
func Desktop(locations []Location, host bool) error {
	seen := map[string]bool{}
	var locked []os.FileInfo
	for _, p := range locations {
		for _, root := range []string{p.From, p.To} {
			if root == "" || seen[root] {
				continue
			}
			seen[root] = true
			info, err := stat(root)
			if err != nil {
				return err
			}
			if info == nil || !info.IsDir() {
				continue
			}
			for _, name := range []string{"waddle.lock", "termbay.lock", "termove.lock"} {
				path := filepath.Join(root, name)
				info, err := stat(path)
				if err != nil {
					return err
				}
				if info == nil {
					continue
				}
				already := false
				for _, held := range locked {
					if os.SameFile(info, held) {
						already = true
						break
					}
				}
				if already {
					continue
				}
				release, err := lockExisting(path)
				if err != nil {
					return fmt.Errorf("close the running desktop and retry migration: %w", err)
				}
				if runtime.GOOS == "windows" {
					release()
					continue
				}
				defer release()
				locked = append(locked, info)
			}
		}
	}
	if host {
		if err := migrateUserHost(locked); err != nil {
			return err
		}
		if runtime.GOOS != "windows" {
			home, err := os.UserHomeDir()
			if err != nil {
				return err
			}
			for _, previous := range previousNames {
				if err := moveSockets(home, "/tmp", os.Getuid(), previous); err != nil {
					return err
				}
			}
		}
	}
	for _, p := range locations {
		if p.From != "" && p.From != p.To {
			if err := rejectSplitDatabase(p.From, p.To); err != nil {
				return err
			}
			if err := moveDesktopLocation(p.From, p.To, locked...); err != nil {
				return err
			}
		}
		if i, err := stat(p.To); err != nil {
			return err
		} else if i != nil && i.IsDir() {
			if err := migrateConnections(p.To); err != nil {
				return err
			}
		}
		if err := normalize(p.To, locked); err != nil {
			return err
		}
	}
	return nil
}

// The main database, its WAL and the filestore are one profile. Even disjoint
// filenames must not merge two independently populated database directories.
func rejectSplitDatabase(from, to string) error {
	for _, root := range []string{from, to} {
		info, err := stat(root)
		if err != nil {
			return err
		}
		if info == nil || !info.IsDir() {
			return nil
		}
		dir := filepath.Join(root, "db")
		entries, err := os.ReadDir(dir)
		if os.IsNotExist(err) {
			return nil
		}
		if err != nil {
			return err
		}
		hasDB := false
		for _, entry := range entries {
			name, _, _ := strings.Cut(entry.Name(), ".db")
			if name != entry.Name() && (name == "waddle" || name == "termbay" || name == "termove" || name == "filestore") {
				hasDB = true
				break
			}
		}
		if !hasDB {
			return nil
		}
	}
	return fmt.Errorf("two desktop databases in %s and %s; preserve both profiles and choose one before retrying", from, to)
}

// LaunchServices can create the destination bundle preferences before main runs.
// Only the StoreKit poll timestamp may differ. A user preference conflict still
// goes through the normal non-overwriting migration path.
func moveDesktopLocation(from, to string, held ...os.FileInfo) error {
	if runtime.GOOS == "darwin" && filepath.Base(to) == "dev.commandline.termove.plist" &&
		filepath.Base(filepath.Dir(to)) == "Preferences" && filepath.Dir(from) == filepath.Dir(to) {
		for _, previous := range previousNames {
			if filepath.Base(from) == "dev.commandline."+previous+".plist" && equivalentBundlePreferences(from, to) {
				return os.Remove(from)
			}
		}
	}
	return move(from, to, held)
}

func equivalentBundlePreferences(from, to string) bool {
	var normalized [][]byte
	for _, p := range []string{from, to} {
		info, err := os.Lstat(p)
		if err != nil || !info.Mode().IsRegular() {
			return false
		}
		xml, err := exec.Command("/usr/bin/plutil", "-convert", "xml1", "-o", "-", "--", p).Output()
		if err != nil {
			return false
		}
		cmd := exec.Command("/usr/bin/plutil", "-remove", "SKPurchaseIntentUpdatesLastChecked", "-o", "-", "-")
		cmd.Stdin = bytes.NewReader(xml)
		if withoutStamp, err := cmd.Output(); err == nil {
			xml = withoutStamp
		}
		normalized = append(normalized, xml)
	}
	return bytes.Equal(normalized[0], normalized[1])
}
