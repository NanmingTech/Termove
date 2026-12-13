// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"bytes"
	"unicode/utf8"
)

// The viewer has its own window title. x/ansi v0.11.7 treats a UTF-8
// continuation byte of 0x9c (e.g. in 果) as ST inside OSC. Discard window
// titles before emulation so the rest of the title cannot paint screen cells.
type titleFilter struct {
	inTitle bool
	inOSC   bool
	pending []byte // at most a partial OSC introducer or UTF-8 rune
}

func (f *titleFilter) filter(p []byte) []byte {
	if len(f.pending) != 0 {
		p = append(f.pending, p...)
		f.pending = nil
	}
	var output []byte
	for len(p) != 0 {
		if f.inTitle || f.inOSC {
			b := p[0]
			switch b {
			case '\a', 0x18, 0x1a, 0x9c:
				if f.inOSC {
					output = append(output, b)
				}
				f.inTitle, f.inOSC = false, false
			case 0x1b:
				// ESC can terminate OSC and start another sequence.
				f.inTitle, f.inOSC = false, false
				continue
			default:
				if b >= utf8.RuneSelf {
					if !utf8.FullRune(p) {
						f.pending = append([]byte(nil), p...)
						return output
					}
					_, n := utf8.DecodeRune(p)
					if f.inOSC {
						// Encode the complete rune in OSC URLs, never an isolated continuation byte.
						if bytes.IndexByte(p[:n], 0x9c) >= 0 {
							const hex = "0123456789ABCDEF"
							for _, v := range p[:n] {
								output = append(output, '%', hex[v>>4], hex[v&15])
							}
						} else {
							output = append(output, p[:n]...)
						}
					}
					p = p[n:]
					continue
				}
			}
			if f.inOSC {
				output = append(output, b)
			}
			p = p[1:]
			continue
		}

		i := bytes.Index(p, []byte("\x1b]"))
		if i < 0 {
			if p[len(p)-1] == 0x1b {
				f.pending = []byte{0x1b}
				p = p[:len(p)-1]
			}
			if output == nil {
				return p
			}
			return append(output, p...)
		}
		output = append(output, p[:i]...)
		p = p[i:]
		if len(p) == 2 || (len(p) == 3 && p[2] >= '0' && p[2] <= '2') {
			f.pending = append([]byte(nil), p...)
			return output
		}
		if p[2] == ';' {
			f.inTitle, p = true, p[3:]
		} else if len(p) >= 4 && p[2] >= '0' && p[2] <= '2' && p[3] == ';' {
			f.inTitle, p = true, p[4:]
		} else {
			// Preserve other OSCs, including colors, links and terminal queries.
			f.inOSC = true
			output = append(output, p[:2]...)
			p = p[2:]
		}
	}
	return output
}
