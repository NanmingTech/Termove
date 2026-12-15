// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package wshremote

import "os/exec"

func configureSysInfoCmd(_ *exec.Cmd) {}

func prewarmPlatformGpu() {}

func getPlatformNvidiaGpuData(_ map[string]float64) bool {
	return false
}
