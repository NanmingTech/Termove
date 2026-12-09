// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/conncontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshclient"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
)

func (ws *WshServer) SessionListCommand(ctx context.Context, data wshrpc.SessionRequest) (*wshrpc.SessionListData, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := conncontroller.EnsureConnection(ctx, data.Connection); err != nil {
			return nil, err
		}
		return wshclient.RemoteSessionListCommand(wshclient.GetBareRpcClient(), &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	items, err := sessionhost.List(ctx)
	if err != nil {
		return nil, err
	}
	result := &wshrpc.SessionListData{Helper: filepath.Join(wavebase.GetTermoveDataDir(), "bin", "wsh"), Sessions: make([]wshrpc.SessionInfo, 0, len(items))}
	for _, item := range items {
		result.Sessions = append(result.Sessions, wshrpc.SessionInfo(item))
	}
	return result, nil
}

func (ws *WshServer) SessionCreateCommand(ctx context.Context, data wshrpc.SessionRequest) (*wshrpc.SessionInfo, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := conncontroller.EnsureConnection(ctx, data.Connection); err != nil {
			return nil, err
		}
		return wshclient.RemoteSessionCreateCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 15000})
	}
	info, err := sessionhost.Launch(ctx, filepath.Join(wavebase.GetTermoveDataDir(), "bin", "wsh"), data.Name, data.Cwd)
	if err != nil {
		return nil, err
	}
	result := wshrpc.SessionInfo(*info)
	return &result, nil
}
