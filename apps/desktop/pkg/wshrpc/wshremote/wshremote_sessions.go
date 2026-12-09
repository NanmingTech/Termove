// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"context"

	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wshrpc"
	"github.com/wu-zhonghua/Termove/protocols/sessionhost"
)

func (impl *ServerImpl) RemoteSessionListCommand(ctx context.Context) (*wshrpc.SessionListData, error) {
	path, err := impl.getWshPath()
	if err != nil {
		return nil, err
	}
	items, err := sessionhost.List(ctx)
	if err != nil {
		return nil, err
	}
	result := &wshrpc.SessionListData{Helper: path, Sessions: make([]wshrpc.SessionInfo, 0, len(items))}
	for _, item := range items {
		result.Sessions = append(result.Sessions, wshrpc.SessionInfo(item))
	}
	return result, nil
}

func (impl *ServerImpl) RemoteSessionCreateCommand(ctx context.Context, data wshrpc.SessionRequest) (*wshrpc.SessionInfo, error) {
	path, err := impl.getWshPath()
	if err != nil {
		return nil, err
	}
	info, err := sessionhost.Launch(ctx, path, data.Name, data.Cwd)
	if err != nil {
		return nil, err
	}
	result := wshrpc.SessionInfo(*info)
	return &result, nil
}
