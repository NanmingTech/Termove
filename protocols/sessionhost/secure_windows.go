// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"context"
	"fmt"
)

func lockRegistry(context.Context) (func(), error) {
	return nil, fmt.Errorf("hosting sessions requires macOS or Linux")
}

func checkPrivate(path string, directory bool) error {
	return fmt.Errorf("hosting sessions requires macOS or Linux; connect to an SSH host instead")
}
