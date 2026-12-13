// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"os"
	"strconv"
	"strings"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

func readinessFile() *os.File { return os.Stdout }

func enableTerminalOutput() (func(), error) {
	h := windows.Handle(os.Stdout.Fd())
	var mode uint32
	if err := windows.GetConsoleMode(h, &mode); err != nil {
		return nil, err
	}
	if err := windows.SetConsoleMode(h, mode|windows.ENABLE_VIRTUAL_TERMINAL_PROCESSING); err != nil {
		return nil, err
	}
	return func() { windows.SetConsoleMode(h, mode) }, nil
}

var readConsoleInputW = windows.NewLazySystemDLL("kernel32.dll").NewProc("ReadConsoleInputW")

// KEY_EVENT_RECORD is the largest variant in an INPUT_RECORD (20 bytes total).
type consoleInputRecord struct {
	event, padding          uint16
	down                    int32
	repeat, key, scan, char uint16
	modifiers               uint32
}

// Some console hosts deliver navigation keys as virtual keys even in VT mode.
func navigationSequence(key uint16, flags uint32) string {
	if flags&0x0c != 0 && (key == 0x20 || key == 0x32 || key == 0x40) {
		return "\x00"
	}
	modifier := 1
	if flags&0x10 != 0 {
		modifier++
	} // SHIFT_PRESSED
	if flags&0x03 != 0 {
		modifier += 2
	} // right or left Alt
	if flags&0x0c != 0 {
		modifier += 4
	} // right or left Ctrl
	final := map[uint16]string{0x25: "D", 0x26: "A", 0x27: "C", 0x28: "B", 0x24: "H", 0x23: "F", 0x70: "P", 0x71: "Q", 0x72: "R", 0x73: "S"}[key]
	if final != "" {
		if modifier != 1 {
			return "\x1b[1;" + strconv.Itoa(modifier) + final
		}
		if key >= 0x70 && key <= 0x73 {
			return "\x1bO" + final
		}
		return "\x1b[" + final
	}
	code := map[uint16]string{0x21: "5", 0x22: "6", 0x2d: "2", 0x2e: "3", 0x74: "15", 0x75: "17", 0x76: "18", 0x77: "19", 0x78: "20", 0x79: "21", 0x7a: "23", 0x7b: "24"}[key]
	if code == "" {
		return ""
	}
	if modifier != 1 {
		code += ";" + strconv.Itoa(modifier)
	}
	return "\x1b[" + code + "~"
}

func terminalReader(fd int) func() ([]byte, error) {
	h := windows.Handle(fd)
	var high rune
	var records [64]consoleInputRecord
	return func() ([]byte, error) {
		status, err := windows.WaitForSingleObject(h, 100)
		if err != nil || status == uint32(windows.WAIT_TIMEOUT) {
			return nil, err
		}
		var count uint32
		ok, _, callErr := readConsoleInputW.Call(uintptr(h), uintptr(unsafe.Pointer(&records[0])), uintptr(len(records)), uintptr(unsafe.Pointer(&count)))
		if ok == 0 {
			return nil, callErr
		}
		var text strings.Builder
		for _, e := range records[:count] {
			if e.event != 1 || e.down == 0 {
				continue
			}
			if e.char == 0 {
				text.WriteString(strings.Repeat(navigationSequence(e.key, e.modifiers), int(e.repeat)))
				continue
			}
			r := rune(e.char)
			if r >= 0xd800 && r <= 0xdbff {
				high = r
				continue
			}
			if high != 0 {
				r = utf16.DecodeRune(high, r)
				high = 0
			}
			for i := uint16(0); i < e.repeat; i++ {
				text.WriteRune(r)
			}
		}
		return []byte(text.String()), nil
	}
}
