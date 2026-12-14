// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"encoding/json"
	"errors"
	"github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
)

const (
	Version      = 1
	MaxMessage   = 4 * 1024 * 1024
	MaxInput     = 32 * 1024
	MaxSessions  = 64
	MaxCols      = 320
	MaxRows      = 160
	HistoryLines = 1000
)

var ErrTakenOver = errors.New("session was taken over on another device; reconnect from Sessions")

type Info struct {
	Version          int    `json:"version"`
	ID               string `json:"id"`
	Name             string `json:"name"`
	Cwd              string `json:"cwd,omitempty"`
	Created          int64  `json:"created"`
	Device           string `json:"device,omitempty"`
	Claimed          bool   `json:"claimed"`
	Running          bool   `json:"running"`
	ExitCode         *int   `json:"exitcode,omitempty"`
	ApprovalAt       int64  `json:"approvalat,omitempty"`
	PendingApprovals int    `json:"pendingapprovals,omitempty"`
	Rows             int    `json:"rows"`
	Cols             int    `json:"cols"`
}

type Request struct {
	Git      *gitwork.Request `json:"git,omitempty"`
	Team     *TeamCommand     `json:"team,omitempty"`
	Version  int              `json:"version"`
	Auth     string           `json:"auth,omitempty"`
	Op       string           `json:"op"`
	Device   string           `json:"device,omitempty"`
	Takeover bool             `json:"takeover,omitempty"`
	Lease    string           `json:"lease,omitempty"`
	Seq      uint64           `json:"seq,omitempty"`
	Data     []byte           `json:"data,omitempty"`
	Rows     int              `json:"rows,omitempty"`
	Cols     int              `json:"cols,omitempty"`
}

type Event struct {
	Generation uint64          `json:"generation,omitempty"`
	Git        json.RawMessage `json:"git,omitempty"`
	Team       *TeamRoster     `json:"team,omitempty"`
	Type       string          `json:"type"`
	Info       *Info           `json:"info,omitempty"`
	Lease      string          `json:"lease,omitempty"`
	Data       string          `json:"data,omitempty"`
	Error      string          `json:"error,omitempty"`
}

type Callbacks struct {
	Standalone bool
	Directory  func() string
	Input      func([]byte) error
	Resize     func(int, int) error
	Terminate  func()
	Takeover   func()
}

func validSize(cols, rows int) bool {
	return cols > 0 && cols <= MaxCols && rows > 0 && rows <= MaxRows
}
