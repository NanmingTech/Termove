// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package shellutil

import "strings"

// QuoteRemotePath expands a leading ~/ on the host while keeping the rest literal.
func QuoteRemotePath(path string) string {
	if strings.HasPrefix(path, "~/") {
		return `"$HOME"/` + HardQuote(path[2:])
	}
	return HardQuote(path)
}

// QuoteCommand preserves argv when a command crosses an additional POSIX shell.
func QuoteCommand(executable string, args []string) string {
	words := make([]string, 0, len(args)+1)
	words = append(words, QuoteRemotePath(executable))
	for _, arg := range args {
		words = append(words, HardQuote(arg))
	}
	return strings.Join(words, " ")
}
