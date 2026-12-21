// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package filework

import "io/fs"

func isWritablePath(_ string, target fs.FileInfo) bool {
	if !target.Mode().IsRegular() && !target.IsDir() {
		return false
	}
	return target.Mode().Perm()&0200 != 0
}
