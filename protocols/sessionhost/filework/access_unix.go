// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package filework

import (
	"io/fs"
	"syscall"
)

func isWritablePath(fullPath string, target fs.FileInfo) bool {
	if !target.Mode().IsRegular() && !target.IsDir() {
		return false
	}
	if target.Mode().Perm()&0200 == 0 {
		return false
	}
	return syscall.Access(fullPath, 0x2) == nil
}
