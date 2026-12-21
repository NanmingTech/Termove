// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/vt"
)

// The host owns terminal interpretation. Handoff clients receive complete,
// coalescible frames so an ACK or a slow viewer cannot discard the next device's
// screen, and no client's terminal modes are needed to reconstruct it.
type screen struct {
	emulator *vt.Emulator
	modes    map[ansi.Mode]bool
	titles   titleFilter
	cwd      string
}

func makeScreen(cols, rows int) *screen {
	s := &screen{emulator: vt.NewEmulator(cols, rows), modes: make(map[ansi.Mode]bool)}
	s.emulator.SetScrollbackSize(HistoryLines)
	// The emulator retains mode settings. Ignore unbounded invented mode IDs
	// and oversized hyperlink attributes emitted by noisy terminal programs.
	guardModes := func(params ansi.Params) bool {
		for _, param := range params {
			if param.Param(-1) > 10000 {
				return true
			}
		}
		return false
	}
	for _, cmd := range []int{'h', 'l', ansi.Command('?', 0, 'h'), ansi.Command('?', 0, 'l')} {
		s.emulator.RegisterCsiHandler(cmd, guardModes)
	}
	s.emulator.RegisterOscHandler(7, func(data []byte) bool {
		if len(data) > 4096 {
			return true
		}
		raw := strings.TrimPrefix(string(data), "7;")
		u, err := url.Parse(raw)
		if err == nil && u.Scheme == "file" && u.User == nil && u.RawQuery == "" && u.Fragment == "" {
			host := strings.TrimSpace(u.Host)
			path := u.Path
			if runtime.GOOS == "windows" {
				if host != "" && !strings.EqualFold(host, "localhost") {
					localHost, _ := os.Hostname()
					if localHost != "" && strings.EqualFold(host, localHost) {
						if len(path) > 3 && path[0] == '/' && path[2] == ':' {
							path = path[1:]
						}
						path = filepath.FromSlash(path)
					} else if strings.HasPrefix(path, "/") && len(path) > 1 {
						path = `\\` + host + filepath.FromSlash(path)
					} else {
						return true
					}
				} else {
					if len(path) > 3 && path[0] == '/' && path[2] == ':' {
						path = path[1:]
					}
					path = filepath.FromSlash(path)
				}
			} else {
				if host != "" && !strings.EqualFold(host, "localhost") {
					localHost, _ := os.Hostname()
					if localHost == "" || !strings.EqualFold(host, localHost) {
						return true
					}
				}
				path = filepath.FromSlash(path)
			}
			if filepath.IsAbs(path) {
				s.cwd = path
			}
		}
		return true
	})
	s.emulator.RegisterOscHandler(8, func(data []byte) bool { return len(data) > 2048 })
	s.emulator.SetCallbacks(vt.Callbacks{
		EnableMode:  func(mode ansi.Mode) { s.modes[mode] = true },
		DisableMode: func(mode ansi.Mode) { delete(s.modes, mode) },
	})
	return s
}

func (s *screen) write(p []byte) (int, error) {
	if _, err := s.emulator.Write(s.titles.filter(p)); err != nil {
		return 0, err
	}
	return len(p), nil
}

func (s *screen) frame() string {
	var b strings.Builder
	// Render omits trailing blank cells. Erase before painting so a shorter
	// line replaces the whole previous line, including at the right margin.
	b.WriteString("\x1b[?2026h\x1b[?25l\x1b[?6l\x1b[?7l\x1b[r\x1b[0m\x1b[2J")
	row := 1
	for line := range strings.SplitSeq(s.emulator.Render(), "\n") {
		if line != "" {
			fmt.Fprintf(&b, "\x1b[%d;1H", row)
			b.WriteString(line)
		}
		row++
	}
	for _, n := range []int{1, 9, 1000, 1002, 1003, 1004, 1005, 1006, 1015, 2004} {
		mode := ansi.DECMode(n)
		if s.modes[mode] {
			b.WriteString(ansi.SetMode(mode))
		} else {
			b.WriteString(ansi.ResetMode(mode))
		}
	}
	pos := s.emulator.CursorPosition()
	fmt.Fprintf(&b, "\x1b[%d;%dH", pos.Y+1, pos.X+1)
	style, blink := s.emulator.CursorStyle()
	code := int(style)*2 + 1
	if !blink {
		code++
	}
	fmt.Fprintf(&b, "\x1b[%d q", code)
	if !s.emulator.CursorHidden() {
		b.WriteString("\x1b[?25h")
	}
	b.WriteString("\x1b[?2026l")
	return b.String()
}

func (s *screen) scrollback() string {
	var b strings.Builder
	for y := 0; y < s.emulator.ScrollbackLen(); y++ {
		var line strings.Builder
		for x := 0; x < len(s.emulator.Scrollback().Line(y)); x++ {
			c := s.emulator.ScrollbackCellAt(x, y)
			if c == nil {
				line.WriteByte(' ')
				continue
			}
			line.WriteString(c.Content)
		}
		b.WriteString(strings.TrimRight(line.String(), " "))
		b.WriteByte('\n')
	}
	return b.String()
}
