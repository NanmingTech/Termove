// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"testing"
)

func TestSessionEndRejectsInvalidID(t *testing.T) {
	cmd := Command(func(string, bool) {})
	cmd.SetArgs([]string{"--protocol", "1", "end", "not-a-uuid"})
	if err := cmd.Execute(); err == nil {
		t.Fatalf("expected invalid session ID error, got nil")
	}
}
