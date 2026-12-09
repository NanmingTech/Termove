// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"os"

	"github.com/spf13/cobra"
	"github.com/wu-zhonghua/Termove/protocols/sessionhost/sessioncmd"
)

func main() {
	root := &cobra.Command{Use: "termove-session", SilenceUsage: true}
	root.AddCommand(sessioncmd.Command(func(string, bool) {}))
	if err := root.Execute(); err != nil {
		os.Exit(1)
	}
}
