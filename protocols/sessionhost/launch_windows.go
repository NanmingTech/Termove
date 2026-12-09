// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"context"
	"fmt"
	"os"
)

func Launch(ctx context.Context, executable, name, cwd string) (*Info, error) {
	return nil, fmt.Errorf("create this session on a macOS or Linux SSH host")
}

func RunStandalone(id, name, cwd string, ready *os.File) error {
	return fmt.Errorf("hosting sessions requires macOS or Linux")
}
