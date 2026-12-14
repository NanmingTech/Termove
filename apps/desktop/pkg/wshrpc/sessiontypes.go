// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "github.com/NanmingTech/Termove/protocols/sessionhost"

type SessionTeamRequest struct {
	Connection string                  `json:"connection"`
	SessionID  string                  `json:"sessionid"`
	Command    sessionhost.TeamCommand `json:"command"`
}

type SessionTeamRoster sessionhost.TeamRoster

type SessionDeviceRequest struct {
	Connection string `json:"connection"`
	Action     string `json:"action"`
	ID         string `json:"id,omitempty"`
	Name       string `json:"name,omitempty"`
}
type SessionDeviceList sessionhost.DeviceList

type SessionTaskRequest struct {
	Connection string `json:"connection"`
	ID         string `json:"id"`
	Action     string `json:"action"`
}

type SessionRequest struct {
	Connection string `json:"connection"`
	Name       string `json:"name,omitempty"`
	Cwd        string `json:"cwd,omitempty"`
}

type SessionInfo struct {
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

type SessionListData struct {
	Sessions []SessionInfo `json:"sessions"`
	Helper   string        `json:"helper"`
}
