// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package wavebase

import (
	"strconv"
	"strings"

	"golang.org/x/sys/windows/registry"
)

func readWindowsOSCaption() string {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer k.Close()

	productName, _, err := k.GetStringValue("ProductName")
	if err != nil || strings.TrimSpace(productName) == "" {
		return ""
	}
	productName = strings.TrimSpace(productName)
	if buildStr, _, bErr := k.GetStringValue("CurrentBuildNumber"); bErr == nil {
		if buildNum, pErr := strconv.Atoi(strings.TrimSpace(buildStr)); pErr == nil && buildNum >= 22000 {
			productName = strings.Replace(productName, "Windows 10", "Windows 11", 1)
		}
	}
	if !strings.HasPrefix(productName, "Microsoft ") {
		productName = "Microsoft " + productName
	}
	return productName
}
