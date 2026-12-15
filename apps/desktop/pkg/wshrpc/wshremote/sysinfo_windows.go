// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package wshremote

import (
	"os/exec"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func configureSysInfoCmd(cmd *exec.Cmd) {
	if cmd == nil {
		return
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}

type nvmlUtilization struct {
	gpu    uint32
	memory uint32
}

type nvmlMemory struct {
	total uint64
	free  uint64
	used  uint64
}

var (
	nvmlInitOnce                  sync.Once
	nvmlAvailable                 bool
	procNvmlDeviceGetCount        *windows.LazyProc
	procNvmlDeviceGetHandleByIdx  *windows.LazyProc
	procNvmlDeviceGetUtilization  *windows.LazyProc
	procNvmlDeviceGetMemoryInfo   *windows.LazyProc
)

func initWindowsNvml() {
	nvmlInitOnce.Do(func() {
		dll := windows.NewLazySystemDLL("nvml.dll")
		if err := dll.Load(); err != nil {
			return
		}
		initProc := dll.NewProc("nvmlInit_v2")
		if err := initProc.Find(); err != nil {
			initProc = dll.NewProc("nvmlInit")
			if err := initProc.Find(); err != nil {
				return
			}
		}
		countProc := dll.NewProc("nvmlDeviceGetCount_v2")
		if err := countProc.Find(); err != nil {
			countProc = dll.NewProc("nvmlDeviceGetCount")
			if err := countProc.Find(); err != nil {
				return
			}
		}
		handleProc := dll.NewProc("nvmlDeviceGetHandleByIndex_v2")
		if err := handleProc.Find(); err != nil {
			handleProc = dll.NewProc("nvmlDeviceGetHandleByIndex")
			if err := handleProc.Find(); err != nil {
				return
			}
		}
		utilProc := dll.NewProc("nvmlDeviceGetUtilizationRates")
		memProc := dll.NewProc("nvmlDeviceGetMemoryInfo")
		if utilProc.Find() != nil || memProc.Find() != nil {
			return
		}
		r1, _, _ := initProc.Call()
		if r1 != 0 {
			return
		}
		procNvmlDeviceGetCount = countProc
		procNvmlDeviceGetHandleByIdx = handleProc
		procNvmlDeviceGetUtilization = utilProc
		procNvmlDeviceGetMemoryInfo = memProc
		nvmlAvailable = true
	})
}

func prewarmPlatformGpu() {
	initWindowsNvml()
}

// getPlatformNvidiaGpuData queries NVML directly in-process on Windows so periodic
// sysinfo ticks never spawn nvidia-smi.exe (~1s WDDM cold-init stall per invocation).
func getPlatformNvidiaGpuData(values map[string]float64) bool {
	initWindowsNvml()
	if !nvmlAvailable {
		return false
	}
	var count uint32
	r1, _, _ := procNvmlDeviceGetCount.Call(uintptr(unsafe.Pointer(&count)))
	if r1 != 0 || count == 0 {
		return false
	}
	var (
		gpuCount     float64
		utilTotal    float64
		memUsedBytes uint64
		memTotBytes  uint64
	)
	for i := uint32(0); i < count; i++ {
		var handle uintptr
		r1, _, _ = procNvmlDeviceGetHandleByIdx.Call(uintptr(i), uintptr(unsafe.Pointer(&handle)))
		if r1 != 0 || handle == 0 {
			continue
		}
		var util nvmlUtilization
		var memInfo nvmlMemory
		uRet, _, _ := procNvmlDeviceGetUtilization.Call(handle, uintptr(unsafe.Pointer(&util)))
		mRet, _, _ := procNvmlDeviceGetMemoryInfo.Call(handle, uintptr(unsafe.Pointer(&memInfo)))
		if uRet != 0 || mRet != 0 {
			continue
		}
		gpuCount++
		utilTotal += float64(util.gpu)
		memUsedBytes += memInfo.used
		memTotBytes += memInfo.total
	}
	if gpuCount == 0 {
		return false
	}
	values["gpu:util"] = utilTotal / gpuCount
	values["gpu:memused"] = float64(memUsedBytes) / BYTES_PER_GB
	values["gpu:memtotal"] = float64(memTotBytes) / BYTES_PER_GB
	return true
}
