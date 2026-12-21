// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package wshremote

import (
	"io/fs"
	"path/filepath"
	"syscall"
)

func checkIsReadOnlyPlatform(path string, fileInfo fs.FileInfo, exists bool) bool {
	if !exists {
		return syscall.Access(filepath.Dir(path), 0x2) != nil
	}
	if fileInfo != nil && !fileInfo.Mode().IsRegular() && !fileInfo.IsDir() {
		return true
	}
	return syscall.Access(path, 0x2) != nil
}
