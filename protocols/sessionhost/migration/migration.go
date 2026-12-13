// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

// Package migration moves existing installations in place, including live Unix
// sockets. Copying those sockets, or recreating the registry, would lose the PTY.
package migration

import (
	"errors"
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

var previousNames = [...]string{"termbay", "waddle"}

func stat(path string) (os.FileInfo, error) {
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	return info, err
}

// Move merges disjoint directories. Never replace a user's file, even after a
// partial migration or when two independently populated profiles exist.
func Move(from, to string) error { return move(from, to, nil) }

func emptyLock(info os.FileInfo) bool {
	if !info.Mode().IsRegular() || info.Size() != 0 {
		return false
	}
	switch info.Name() {
	case "registry.lock", "waddle.lock", "termbay.lock", "termove.lock":
		return true
	}
	return false
}

func probeLock(path string, info os.FileInfo, held []os.FileInfo) (func(), error) {
	for _, h := range held {
		if os.SameFile(info, h) {
			return func() {}, nil
		}
	}
	return lockExisting(path)
}

func move(from, to string, held []os.FileInfo) error {
	src, err := stat(from)
	if err != nil || src == nil {
		return err
	}
	dst, err := stat(to)
	if err != nil {
		return err
	}
	if dst == nil {
		if err := os.MkdirAll(filepath.Dir(to), 0700); err != nil {
			return err
		}
		return os.Rename(from, to)
	}
	if os.SameFile(src, dst) {
		return nil
	}
	if emptyLock(src) && emptyLock(dst) {
		release, err := probeLock(from, src, held)
		if err != nil {
			return err
		}
		defer release()
		unlock, err := probeLock(to, dst, held)
		if err != nil {
			return err
		}
		defer unlock()
		return os.Remove(from)
	}
	if !src.IsDir() || !dst.IsDir() {
		return fmt.Errorf("migration conflict between %s and %s; preserve both before retrying", from, to)
	}
	entries, err := os.ReadDir(from)
	if err != nil {
		return err
	}
	for _, e := range entries {
		if err := move(filepath.Join(from, e.Name()), filepath.Join(to, e.Name()), held); err != nil {
			return err
		}
	}
	return os.Remove(from)
}

// Normalize only names created by the application. User documents, history
// and the contents of configuration values can contain arbitrary text.
func Normalize(root string) error { return normalize(root, nil) }
func normalize(root string, held []os.FileInfo) error {
	info, err := stat(root)
	if err != nil || info == nil || !info.IsDir() {
		return err
	}
	for _, dir := range []string{"", "db", "logs"} {
		p := filepath.Join(root, dir)
		info, err := stat(p)
		if err != nil {
			return err
		}
		if info == nil || !info.IsDir() {
			continue
		}
		entries, err := os.ReadDir(p)
		if err != nil {
			return err
		}
		for _, e := range entries {
			n := e.Name()
			for _, previous := range previousNames {
				suffix, ok := strings.CutPrefix(n, previous)
				if !ok {
					continue
				}
				switch suffix {
				case ".lock", ".db", ".db-wal", ".db-shm", ".db-journal", ".sock", "-remote.sock", "app.log":
					if err := move(filepath.Join(p, n), filepath.Join(p, "termove"+suffix), held); err != nil {
						return err
					}
				}
			}
		}
	}
	return nil
}

func Host() error { return migrateUserHost(nil) }

func migrateUserHost(held []os.FileInfo) error {
	if runtime.GOOS == "windows" {
		return nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	return migrateHost(home, "/tmp", os.Getuid(), held)
}

func migrateHost(home, tmp string, uid int, held []os.FileInfo) error {
	current := filepath.Join(home, ".termove")
	found := false
	for _, name := range previousNames {
		info, err := stat(filepath.Join(home, "."+name))
		if err != nil {
			return err
		}
		if info != nil {
			found = true
		}
	}
	if !found {
		return nil
	}
	if i, err := stat(current); err != nil {
		return err
	} else if i != nil && !i.IsDir() {
		return fmt.Errorf("expected installation directory: %s", current)
	}
	if err := os.MkdirAll(current, 0700); err != nil {
		return err
	}
	release, err := lockHostDirectory(current)
	if err != nil {
		return err
	}
	defer release()
	for _, previous := range previousNames {
		if err := migrateHostFrom(home, tmp, uid, held, current, previous); err != nil {
			return err
		}
	}
	return nil
}

func migrateHostFrom(home, tmp string, uid int, held []os.FileInfo, current, previous string) error {
	old := filepath.Join(home, "."+previous)
	info, err := stat(old)
	if err != nil || info == nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("expected installation directory: %s", old)
	}
	// A remote host can also be running the classic desktop with its database
	// under this home. Never rename its open WAL or lock out from under it.
	lock := filepath.Join(old, previous+".lock")
	info, err = stat(lock)
	if err != nil {
		return err
	}
	if info != nil {
		alreadyHeld := false
		for _, other := range held {
			if os.SameFile(info, other) {
				alreadyHeld = true
				break
			}
		}
		if !alreadyHeld {
			unlock, err := lockExisting(lock)
			if err != nil {
				return fmt.Errorf("close the running desktop on this host and reconnect: %w", err)
			}
			defer unlock()
			held = append(held, info)
		}
	}
	if err := rejectSplitDatabase(old, current); err != nil {
		return err
	}
	if err := moveSockets(home, tmp, uid, previous); err != nil {
		return err
	}
	// An old binary reports the same release version as the new helper.
	// Never let the desktop version probe mistake it for the new installation.
	bin := filepath.Join(old, "bin")
	if b, err := stat(bin); err != nil {
		return err
	} else if b != nil && b.IsDir() {
		for _, name := range []string{"wsh", previous + "-session"} {
			if err := os.Remove(filepath.Join(bin, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
				return err
			}
		}
	}
	if err := normalize(old, held); err != nil {
		return err
	}
	clients := filepath.Join(old, "client")
	if c, err := stat(clients); err != nil {
		return err
	} else if c != nil && c.IsDir() {
		entries, err := os.ReadDir(clients)
		if err != nil {
			return err
		}
		for _, e := range entries {
			if e.IsDir() {
				if err := Normalize(filepath.Join(clients, e.Name())); err != nil {
					return err
				}
			}
		}
	}
	return move(old, current, held)
}

func moveSockets(home, tmp string, uid int, previous string) error {
	// Move sockets before records, so stale-record collection never observes
	// a migrated record whose live socket is still at its former address.
	for _, suffix := range []string{fmt.Sprintf("-sessions-%d", uid), fmt.Sprintf("-%d", uid)} {
		old, current := filepath.Join(tmp, previous+suffix), filepath.Join(tmp, "termove"+suffix)
		info, err := stat(old)
		if err != nil {
			return err
		}
		if info == nil {
			continue
		}
		for _, dir := range []string{old, current} {
			if err := checkSocketDirectory(dir, uid); err != nil {
				return err
			}
		}
		// SSH test accounts and isolated profiles may share an OS UID but
		// have different home directories. Only their own socket IDs may move.
		account, err := user.Current()
		if err != nil {
			return err
		}
		if filepath.Clean(home) != filepath.Clean(account.HomeDir) {
			entries, err := os.ReadDir(old)
			if err != nil {
				return err
			}
			for _, e := range entries {
				if !strings.HasSuffix(e.Name(), ".sock") {
					continue
				}
				id := strings.TrimSuffix(e.Name(), ".sock")
				record := filepath.Join(home, "."+previous, "sessions-v1", id+".json")
				job := filepath.Join(home, "."+previous, "jobs", id+".log")
				rec, err := stat(record)
				if err != nil {
					return err
				}
				log, err := stat(job)
				if err != nil {
					return err
				}
				if rec == nil && log == nil {
					continue
				}
				if err := Move(filepath.Join(old, e.Name()), filepath.Join(current, e.Name())); err != nil {
					return err
				}
			}
			if err := os.Remove(old); err != nil && !errors.Is(err, syscall.ENOTEMPTY) && !errors.Is(err, os.ErrNotExist) {
				return err
			}
			continue
		}
		if err := Move(old, current); err != nil {
			return err
		}
	}
	return nil
}
