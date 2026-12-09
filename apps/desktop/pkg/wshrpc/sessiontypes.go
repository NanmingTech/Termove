// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

type SessionRequest struct {
	Connection string `json:"connection"`
	Name       string `json:"name,omitempty"`
	Cwd        string `json:"cwd,omitempty"`
}

type SessionInfo struct {
	Version int    `json:"version"`
	ID      string `json:"id"`
	Name    string `json:"name"`
	Created int64  `json:"created"`
	Device  string `json:"device,omitempty"`
	Claimed bool   `json:"claimed"`
	Running bool   `json:"running"`
	Rows    int    `json:"rows"`
	Cols    int    `json:"cols"`
}

type SessionListData struct {
	Sessions []SessionInfo `json:"sessions"`
	Helper   string        `json:"helper"`
}
