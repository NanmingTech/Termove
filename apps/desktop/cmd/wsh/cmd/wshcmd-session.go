// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"github.com/NanmingTech/Termove/protocols/sessionhost/sessioncmd"
)

func init() {
	rootCmd.AddCommand(sessioncmd.Command(sendActivity))
}
