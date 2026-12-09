// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/vt"
)

func TestViewerMatchesCurrentFrame(t *testing.T) {
	host := makeScreen(16, 5)
	viewer := vt.NewEmulator(16, 5)
	t.Cleanup(func() { host.emulator.Close(); viewer.Close() })
	paint := func() {
		t.Helper()
		viewer.WriteString(host.frame())
		for y := 0; y < viewer.Height(); y++ {
			for x := 0; x < viewer.Width(); x++ {
				got, want := viewer.CellAt(x, y), host.emulator.CellAt(x, y)
				if !got.Equal(want) {
					t.Fatalf("cell (%d,%d): got %#v, want %#v\nviewer:\n%s\nhost:\n%s", x, y, got, want, viewer.String(), host.emulator.String())
				}
			}
		}
		if viewer.CursorPosition() != host.emulator.CursorPosition() || viewer.CursorHidden() != host.emulator.CursorHidden() {
			t.Fatal("viewer cursor differs from host")
		}
	}
	host.emulator.WriteString("1234567890123456\r\n正在读取实验数据\r\nolder status\r\n\r\nlast column here")
	paint()
	// The viewer may miss any number of updates between two complete frames.
	host.emulator.WriteString("\x1b[2;1H\x1b[2K\x1b[32m完成\x1b[0m\x1b[3;1H\x1b[2K\x1b[?25l")
	paint()
	paint()
	for _, cols := range []int{8, 16} {
		host.emulator.Resize(cols, 5)
		viewer.Resize(cols, 5)
		host.emulator.WriteString("\x1b[?1049h\x1b[2J\x1b[H┌──────┐\x1b[5;1H\x1b[44m终点    \x1b[0m")
		paint()
		host.emulator.WriteString("\x1b[?1049l")
		paint()
	}
}

func TestUTF8TitleDoesNotPaintScreen(t *testing.T) {
	for _, terminator := range []string{"\a", "\x1b\\", "\x9c", "\x18"} {
		for chunk := 1; chunk < 16; chunk++ {
			screen := makeScreen(40, 4)
			data := []byte("前\x1b]0;实验结果。 | reports" + terminator + "\x1b[32m后\x1b[0m\x1b]8;;https://example.org\x1b\\link\x1b]8;;\x1b\\")
			for len(data) > 0 {
				n := min(chunk, len(data))
				screen.write(data[:n])
				data = data[n:]
			}
			if got := strings.TrimRight(screen.emulator.String(), "\n"); got != "前后link" || screen.emulator.CellAt(4, 0).Link.URL != "https://example.org" {
				t.Fatalf("terminator %q, chunk %d: %q", terminator, chunk, got)
			}
			screen.emulator.Close()
		}
	}
}
