// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"path/filepath"
	"runtime"
	"strings"
	"unicode/utf16"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/conncontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/shellutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshclient"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"golang.org/x/crypto/ssh"
)

func encodePowerShellUTF16LE(script string) string {
	codes := utf16.Encode([]rune(script))
	buf := make([]byte, len(codes)*2)
	for i, c := range codes {
		binary.LittleEndian.PutUint16(buf[i*2:], c)
	}
	return base64.StdEncoding.EncodeToString(buf)
}

func getDirectSshClientWithoutWsh(connName string) (*ssh.Client, bool, error) {
	if conncontroller.IsLocalConnName(connName) || conncontroller.IsWslConnName(connName) {
		return nil, false, nil
	}
	opts, err := remote.ParseOpts(connName)
	if err != nil {
		return nil, true, err
	}
	sshConn := conncontroller.MaybeGetConn(opts)
	if sshConn == nil {
		return nil, true, fmt.Errorf("SSH connection %q is not active", connName)
	}
	if sshConn.WshEnabled.Load() {
		return nil, false, nil
	}
	client := sshConn.GetClient()
	if client == nil {
		return nil, true, fmt.Errorf("SSH client %q is disconnected", connName)
	}
	return client, true, nil
}

func runDirectSshSessionHelper(ctx context.Context, client *ssh.Client, args ...string) ([]byte, string, error) {
	runOnce := func(cmdLine string) ([]byte, []byte, error) {
		sess, err := client.NewSession()
		if err != nil {
			return nil, nil, err
		}
		defer sess.Close()
		var stdout, stderr bytes.Buffer
		sess.Stdout = &stdout
		sess.Stderr = &stderr
		stop := context.AfterFunc(ctx, func() { _ = sess.Close() })
		defer stop()
		runErr := sess.Run(cmdLine)
		return stdout.Bytes(), stderr.Bytes(), runErr
	}

	psQuote := func(s string) string {
		return "'" + strings.ReplaceAll(s, "'", "''") + "'"
	}
	psArgs := make([]string, 0, len(args))
	for _, a := range args {
		psArgs = append(psArgs, psQuote(a))
	}
	psScript := "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " +
		"$candidates=@(" +
		"(Join-Path $env:LOCALAPPDATA 'termove\\bin\\wsh.exe')," +
		"(Join-Path $HOME '.local\\share\\termove\\bin\\wsh.exe')," +
		"(Join-Path $HOME 'AppData\\Local\\termove\\bin\\wsh.exe')," +
		"'wsh.exe','termove-session.exe'" +
		"); " +
		"$helper=$null; foreach ($c in $candidates) { if ($c -and (Get-Command $c -ErrorAction SilentlyContinue)) { $helper=(Get-Command $c).Source; break } }; " +
		"if (-not $helper) { Write-Error '__TERMOVE_NO_HELPER__'; exit 127 }; " +
		"Write-Output ('__HELPER__=' + $helper); " +
		"& $helper session --protocol 1 " + strings.Join(psArgs, " ")
	out, stderr, err := runOnce("powershell.exe -NoProfile -NonInteractive -EncodedCommand " + encodePowerShellUTF16LE(psScript))
	if err == nil {
		helper := "wsh.exe"
		payload := out
		if idx := bytes.IndexByte(out, '\n'); idx >= 0 && bytes.HasPrefix(bytes.TrimSpace(out[:idx+1]), []byte("__HELPER__=")) {
			helper = strings.TrimSpace(strings.TrimPrefix(string(out[:idx]), "__HELPER__="))
			payload = out[idx+1:]
		}
		return payload, helper, nil
	}
	if bytes.Contains(stderr, []byte("__TERMOVE_NO_HELPER__")) {
		return nil, "", err
	}

	shArgs := make([]string, 0, len(args))
	for _, a := range args {
		shArgs = append(shArgs, shellutil.HardQuote(a))
	}
	shCmd := `for h in "$HOME/.local/share/termove/bin/wsh" "$HOME/.local/share/termove/bin/termove-session" wsh termove-session; do ` +
		`if command -v "$h" >/dev/null 2>&1; then printf '__HELPER__=%s\n' "$h"; exec "$h" session --protocol 1 ` + strings.Join(shArgs, " ") + `; fi; done; exit 127`
	out, _, shErr := runOnce("sh -c " + shellutil.HardQuote(shCmd))
	if shErr != nil {
		return nil, "", err
	}
	helper := "wsh"
	payload := out
	if idx := bytes.IndexByte(out, '\n'); idx >= 0 && bytes.HasPrefix(bytes.TrimSpace(out[:idx+1]), []byte("__HELPER__=")) {
		helper = strings.TrimSpace(strings.TrimPrefix(string(out[:idx]), "__HELPER__="))
		payload = out[idx+1:]
	}
	return payload, helper, nil
}

func (ws *WshServer) SessionTaskCommand(ctx context.Context, data wshrpc.SessionTaskRequest) (string, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if _, isRelay := relayconn.IsRelayConn(data.Connection); isRelay {
			if data.Action == "history" {
				return relayconn.PreviewSession(ctx, data.Connection, data.ID)
			}
			return "", fmt.Errorf("action %q requires owner host access", data.Action)
		}
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return "", err
		}
		if sshClient, direct, sErr := getDirectSshClientWithoutWsh(data.Connection); direct {
			if sErr != nil {
				return "", sErr
			}
			if data.Action == "history" {
				out, _, hErr := runDirectSshSessionHelper(ctx, sshClient, "history", data.ID)
				return string(out), hErr
			}
			return "", fmt.Errorf("action %q is unavailable without remote helper daemon", data.Action)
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
		if _, isRelay := relayconn.IsRelayConn(data.Connection); isRelay {
			return &wshrpc.SessionDeviceList{}, nil
		}
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		if _, direct, sErr := getDirectSshClientWithoutWsh(data.Connection); direct {
			if sErr != nil {
				return nil, sErr
			}
			return &wshrpc.SessionDeviceList{}, nil
		}
		return wshclient.RemoteSessionDevicesCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	r, err := sessionhost.ManageRelayDevices(data.Action, data.ID, data.Name)
	return (*wshrpc.SessionDeviceList)(r), err
}

func (ws *WshServer) SessionTeamCommand(ctx context.Context, data wshrpc.SessionTeamRequest) (*wshrpc.SessionTeamRoster, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if _, isRelay := relayconn.IsRelayConn(data.Connection); isRelay {
			return &wshrpc.SessionTeamRoster{}, nil
		}
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		if _, direct, sErr := getDirectSshClientWithoutWsh(data.Connection); direct {
			if sErr != nil {
				return nil, sErr
			}
			return &wshrpc.SessionTeamRoster{}, nil
		}
		return wshclient.RemoteSessionTeamCommand(wshclient.GetBareRpcClient(), data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(data.Connection), Timeout: 10000})
	}
	r, err := sessionhost.ManageTeam(ctx, data.SessionID, data.Command)
	return (*wshrpc.SessionTeamRoster)(r), err
}

func (ws *WshServer) SessionListCommand(ctx context.Context, data wshrpc.SessionRequest) (*wshrpc.SessionListData, error) {
	if !conncontroller.IsLocalConnName(data.Connection) {
		if ep, isRelay := relayconn.IsRelayConn(data.Connection); isRelay {
			items, err := relayconn.ListSessions(ctx, data.Connection)
			if err != nil {
				return nil, err
			}
			return &wshrpc.SessionListData{
				Helper:   ep,
				Sessions: items,
			}, nil
		}
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		if sshClient, direct, sErr := getDirectSshClientWithoutWsh(data.Connection); direct {
			if sErr != nil {
				return nil, sErr
			}
			out, helper, hErr := runDirectSshSessionHelper(ctx, sshClient, "list")
			if hErr != nil {
				return &wshrpc.SessionListData{
					Helper:   "sftp",
					Sessions: []wshrpc.SessionInfo{},
				}, nil
			}
			var items []wshrpc.SessionInfo
			if err := json.Unmarshal(bytes.TrimSpace(out), &items); err != nil {
				return &wshrpc.SessionListData{
					Helper:   helper,
					Sessions: []wshrpc.SessionInfo{},
				}, nil
			}
			return &wshrpc.SessionListData{
				Helper:   helper,
				Sessions: items,
			}, nil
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
		if _, isRelay := relayconn.IsRelayConn(data.Connection); isRelay {
			return nil, fmt.Errorf("creating new persistent sessions requires owner SSH or local host access")
		}
		if err := ws.ConnEnsureCommand(ctx, wshrpc.ConnExtData{ConnName: data.Connection}); err != nil {
			return nil, err
		}
		if sshClient, direct, sErr := getDirectSshClientWithoutWsh(data.Connection); direct {
			if sErr != nil {
				return nil, sErr
			}
			args := []string{"new"}
			if strings.TrimSpace(data.Name) != "" {
				args = append(args, "--name", data.Name)
			}
			if strings.TrimSpace(data.Cwd) != "" {
				args = append(args, "--cwd", data.Cwd)
			}
			out, _, hErr := runDirectSshSessionHelper(ctx, sshClient, args...)
			if hErr != nil {
				return nil, fmt.Errorf("starting remote session on %q requires Termove wsh helper on that host", data.Connection)
			}
			var info wshrpc.SessionInfo
			if err := json.Unmarshal(bytes.TrimSpace(out), &info); err != nil {
				return nil, err
			}
			return &info, nil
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
