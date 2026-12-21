// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package web

import "testing"

func TestIsAllowedLocalOrigin(t *testing.T) {
	for _, allowed := range []string{"", "file://", "null"} {
		if !isAllowedLocalOrigin(allowed) {
			t.Fatalf("expected origin %q to be allowed", allowed)
		}
	}
	for _, blocked := range []string{
		"https://example.com",
		"http://example.com",
		"https://127.0.0.1:5173",
		"http://evil.localhost.example:5173",
	} {
		if isAllowedLocalOrigin(blocked) {
			t.Fatalf("expected origin %q to be rejected", blocked)
		}
	}
}
