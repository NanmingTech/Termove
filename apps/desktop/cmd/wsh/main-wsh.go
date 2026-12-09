// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"github.com/wu-zhonghua/Termove/apps/desktop/cmd/wsh/cmd"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wavebase"
)

// set by main-server.go
var TermoveVersion = "0.0.0"
var BuildTime = "0"

func main() {
	wavebase.TermoveVersion = TermoveVersion
	wavebase.BuildTime = BuildTime
	cmd.Execute()
}
