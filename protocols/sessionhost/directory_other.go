// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package sessionhost

func platformShellDirectory(_ int) string {
	return ""
}
