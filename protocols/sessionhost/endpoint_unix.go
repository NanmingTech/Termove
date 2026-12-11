// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

//go:build unix

package sessionhost

import (
	"context"
	"net"
	"os"
	"path/filepath"
)

func sessionEndpoint(directory, id string) string { return filepath.Join(directory, id+".sock") }
func listenSession(endpoint string) (net.Listener, error) {
	listener, err := net.Listen("unix", endpoint)
	if err != nil {
		return nil, err
	}
	if err = os.Chmod(endpoint, 0600); err != nil {
		listener.Close()
		return nil, err
	}
	return listener, nil
}
func dialSession(ctx context.Context, endpoint string) (net.Conn, error) {
	return (&net.Dialer{}).DialContext(ctx, "unix", endpoint)
}
func removeEndpoint(endpoint string) { os.Remove(endpoint) }
