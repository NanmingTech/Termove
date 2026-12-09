//go:build unix

package migration

import (
	"fmt"
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

func checkSocketDirectory(path string, uid int) error {
	info, err := stat(path)
	if err != nil || info == nil {
		return err
	}
	if !info.IsDir() || int(info.Sys().(*syscall.Stat_t).Uid) != uid || info.Mode().Perm()&0077 != 0 {
		return fmt.Errorf("socket directory must be private and owned by this user: %s", path)
	}
	return nil
}

func lockExisting(path string) (func(), error) {
	f, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		return nil, err
	}
	if err := unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB); err != nil {
		f.Close()
		return nil, err
	}
	return func() { f.Close() }, nil
}

func lockHostDirectory(path string) (func(), error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	if err := unix.Flock(int(f.Fd()), unix.LOCK_EX); err != nil {
		f.Close()
		return nil, err
	}
	return func() { f.Close() }, nil
}
