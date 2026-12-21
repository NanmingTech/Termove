// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package wshremote

import (
	"io/fs"
	"os"
	"path/filepath"
)

func checkIsReadOnlyPlatform(path string, fileInfo fs.FileInfo, exists bool) bool {
	if !exists {
		dirInfo, err := os.Stat(filepath.Dir(path))
		if err != nil {
			return true
		}
		return dirInfo.Mode().Perm()&0200 == 0
	}
	if fileInfo == nil {
		return true
	}
	if !fileInfo.Mode().IsRegular() && !fileInfo.IsDir() {
		return true
	}
	return fileInfo.Mode().Perm()&0200 == 0
}
