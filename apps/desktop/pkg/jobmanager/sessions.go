// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package jobmanager

import (
	"encoding/base64"
	"os"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
)

func (jm *JobManager) sessionHost() *sessionhost.Server {
	jm.lock.Lock()
	defer jm.lock.Unlock()
	return jm.Session
}

func (jm *JobManager) WithLegacy(size *waveobj.TermSize, fn func() error) error {
	host := jm.sessionHost()
	if host == nil {
		return fn()
	}
	if size != nil {
		return host.LegacyResize(size.Cols, size.Rows, fn)
	}
	return host.Legacy(fn)
}

func (jm *JobManager) disconnectLegacy() {
	jm.lock.Lock()
	defer jm.lock.Unlock()
	if jm.attachedClient != nil {
		jm.attachedClient.Close()
		jm.attachedClient = nil
	}
	jm.connectedStreamClient = nil
	if jm.StreamManager != nil {
		jm.StreamManager.ClientDisconnected()
	}
}

func (jm *JobManager) makeSessionHost(cmd *JobCmd, size waveobj.TermSize, name string) (*sessionhost.Server, error) {
	host, err := sessionhost.Start(jm.JobId, name, size.Cols, size.Rows, sessionhost.Callbacks{
		Directory: func() string {
			process, _ := cmd.GetCmd()
			if process == nil || process.Process == nil {
				return ""
			}
			return sessionhost.ShellDirectory(process.Process.Pid, process.Dir)
		},
		Input: func(data []byte) error {
			return cmd.HandleInput(wshrpc.CommandJobInputData{InputData64: base64.StdEncoding.EncodeToString(data)})
		},
		Resize:    func(cols, rows int) error { return cmd.SetTermSize(waveobj.TermSize{Cols: cols, Rows: rows}) },
		Terminate: cmd.TerminateByClosingPtyMaster,
		Takeover:  jm.disconnectLegacy,
	})
	if err != nil {
		return nil, err
	}
	go func() { <-host.Finished(); time.Sleep(10 * time.Minute); host.Close(); os.Exit(0) }()
	return host, nil
}
