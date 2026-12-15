// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package sessionhost

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

const (
	winProcessQueryInfo = 0x0400
	winProcessVMRead    = 0x0010
)

var (
	modKernel32WinDir              = syscall.NewLazyDLL("kernel32.dll")
	modNtdllWinDir                 = syscall.NewLazyDLL("ntdll.dll")
	procReadProcessMemoryWinDir    = modKernel32WinDir.NewProc("ReadProcessMemory")
	procNtQueryInfoProcessWinDir   = modNtdllWinDir.NewProc("NtQueryInformationProcess")
)

type winProcessBasicInfo struct {
	Reserved1       uintptr
	PebBaseAddress  uintptr
	Reserved2       [2]uintptr
	UniqueProcessId uintptr
	Reserved3       uintptr
}

type winUnicodeString struct {
	Length        uint16
	MaximumLength uint16
	_             uint32
	Buffer        uintptr
}

func readRemoteMem(handle syscall.Handle, addr uintptr, dst unsafe.Pointer, size uintptr) bool {
	if addr == 0 || size == 0 {
		return false
	}
	var read uintptr
	r1, _, _ := procReadProcessMemoryWinDir.Call(
		uintptr(handle),
		addr,
		uintptr(dst),
		size,
		uintptr(unsafe.Pointer(&read)),
	)
	return r1 != 0 && read == size
}

func platformShellDirectory(pid int) string {
	if pid <= 0 || unsafe.Sizeof(uintptr(0)) != 8 {
		return ""
	}
	handle, err := syscall.OpenProcess(winProcessQueryInfo|winProcessVMRead, false, uint32(pid))
	if err != nil {
		return ""
	}
	defer syscall.CloseHandle(handle)

	var pbi winProcessBasicInfo
	var retLen uint32
	status, _, _ := procNtQueryInfoProcessWinDir.Call(
		uintptr(handle),
		0,
		uintptr(unsafe.Pointer(&pbi)),
		unsafe.Sizeof(pbi),
		uintptr(unsafe.Pointer(&retLen)),
	)
	if status != 0 || pbi.PebBaseAddress == 0 {
		return ""
	}

	var procParams uintptr
	if !readRemoteMem(handle, pbi.PebBaseAddress+0x20, unsafe.Pointer(&procParams), unsafe.Sizeof(procParams)) || procParams == 0 {
		return ""
	}

	var curDir winUnicodeString
	if !readRemoteMem(handle, procParams+0x38, unsafe.Pointer(&curDir), unsafe.Sizeof(curDir)) {
		return ""
	}
	if curDir.Length == 0 || curDir.Length > 32768 || curDir.Length%2 != 0 || curDir.Buffer == 0 {
		return ""
	}

	buf := make([]uint16, int(curDir.Length/2))
	if !readRemoteMem(handle, curDir.Buffer, unsafe.Pointer(&buf[0]), uintptr(curDir.Length)) {
		return ""
	}

	raw := strings.TrimSpace(syscall.UTF16ToString(buf))
	if raw == "" {
		return ""
	}
	cleaned := filepath.Clean(raw)
	info, statErr := os.Stat(cleaned)
	if statErr != nil || !info.IsDir() {
		return ""
	}
	return cleaned
}
