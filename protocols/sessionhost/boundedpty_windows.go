// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import "github.com/creack/pty"

func MakeBoundedPty(original pty.Pty) (pty.Pty, error) { return original, nil }
