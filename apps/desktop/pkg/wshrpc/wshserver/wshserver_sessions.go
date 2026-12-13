// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"runtime"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/conncontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshclient"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
)

func (ws *WshServer) SessionTaskCommand(ctx context.Context, data wshrpc.SessionTaskRequest) (string, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return "", err
		}
		return wshclient.RemoteSessionTaskCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	return sessionhost.OwnerTask(ctx, data.ID, data.Action)
}

func localSessionHelper() string {
	name := "wsh"
	if runtime.GOOS == "windows" {
		name = "wsh.exe"
	}
	return filepath.Join(wavebase.GetTermoveDataDir(), "bin", name)
}

func (ws *WshServer) SessionDevicesCommand(ctx context.Context, data wshrpc.SessionDeviceRequest) (*wshrpc.SessionDeviceList, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		return wshclient.RemoteSessionDevicesCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	r, err := sessionhost.ManageRelayDevices(data.Action, data.ID, data.Name)
	return (*wshrpc.SessionDeviceList)(r), err
}

func (ws *WshServer) SessionTeamCommand(ctx context.Context, data wshrpc.SessionTeamRequest) (*wshrpc.SessionTeamRoster, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		return wshclient.RemoteSessionTeamCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	r, err := sessionhost.ManageTeam(ctx, data.SessionID, data.Command)
	return (*wshrpc.SessionTeamRoster)(r), err
}

func (ws *WshServer) SessionListCommand(ctx context.Context, data wshrpc.SessionRequest) (*wshrpc.SessionListData, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		return wshclient.RemoteSessionListCommand(wshclient.GetBareRpcClient(), &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	items, err := sessionhost.List(ctx)
	if err != nil {
		return nil, err
	}
	result := &wshrpc.SessionListData{Helper: localSessionHelper(), Sessions: make([]wshrpc.SessionInfo, 0, len(items))}
	for _, item := range items {
		result.Sessions = append(result.Sessions, wshrpc.SessionInfo(item))
	}
	return result, nil
}

func (ws *WshServer) SessionCreateCommand(ctx context.Context, data wshrpc.SessionRequest) (*wshrpc.SessionInfo, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		return wshclient.RemoteSessionCreateCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 15000})
	}
	info, err := sessionhost.Launch(ctx, localSessionHelper(), data.Name, data.Cwd)
	if err != nil {
		return nil, err
	}
	result := wshrpc.SessionInfo(*info)
	return &result, nil
}
