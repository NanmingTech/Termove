// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package relayconn

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/secretstore"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wconfig"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wps"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/gorilla/websocket"
)

const (
	StatusInit         = "init"
	StatusConnecting   = "connecting"
	StatusConnected    = "connected"
	StatusDisconnected = "disconnected"
	StatusError        = "error"

	HealthGood = "good"

	ErrRevokedCode = "device credential invalid or revoked (401)"
)

var relayLock sync.Mutex
var relayStates = make(map[string]*RelayState)
var relayConnCounter atomic.Int32

var relayHTTPClient = &http.Client{
	Timeout: 120 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
	Transport: &http.Transport{
		TLSClientConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
		},
	},
}

type RelayState struct {
	Connection      string
	Status          string
	Error           string
	LastConnectTime int64
	ActiveConnNum   int
	Platform        string
	HomeDir         string
	Drives          []string
}

type testRelayOverride struct {
	endpoint string
	token    string
}

var testOverrides = make(map[string]testRelayOverride)

func SetTestRelayOverride(connName, endpoint, token string) {
	relayLock.Lock()
	testOverrides[connName] = testRelayOverride{endpoint: endpoint, token: token}
	delete(relayStates, connName)
	relayLock.Unlock()
}

func ClearTestRelayOverrides() {
	relayLock.Lock()
	for name := range testOverrides {
		delete(relayStates, name)
	}
	testOverrides = make(map[string]testRelayOverride)
	relayLock.Unlock()
}

func RelaySecretName(connName string) string {
	return "RelayToken_" + hex.EncodeToString([]byte(connName))
}

func NormalizeOrigin(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("relay endpoint is required")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return "", fmt.Errorf("invalid relay endpoint URL")
	}
	scheme := strings.ToLower(parsed.Scheme)
	host := parsed.Hostname()
	isLoopback := strings.EqualFold(host, "localhost")
	if !isLoopback {
		if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
			isLoopback = true
		}
	}
	if scheme != "https" && !(scheme == "http" && isLoopback) {
		return "", fmt.Errorf("personal relay requires https:// (or http://localhost)")
	}
	return fmt.Sprintf("%s://%s", scheme, parsed.Host), nil
}

func IsRelayConn(connName string) (string, bool) {
	if connName == "" || connName == "local" || strings.HasPrefix(connName, "local:") || strings.HasPrefix(connName, "wsl://") {
		return "", false
	}
	relayLock.Lock()
	ov, hasOv := testOverrides[connName]
	relayLock.Unlock()
	if hasOv && strings.TrimSpace(ov.endpoint) != "" {
		return strings.TrimSpace(ov.endpoint), true
	}
	fullCfg := wconfig.GetWatcher().GetFullConfig()
	if cfg, ok := fullCfg.Connections[connName]; ok && cfg.RelayEndpoint != nil {
		ep := strings.TrimSpace(*cfg.RelayEndpoint)
		if ep != "" {
			return ep, true
		}
	}
	return "", false
}

func getOrMakeState(connName string) *RelayState {
	relayLock.Lock()
	defer relayLock.Unlock()
	st := relayStates[connName]
	if st == nil {
		st = &RelayState{
			Connection: connName,
			Status:     StatusInit,
		}
		relayStates[connName] = st
	}
	return st
}

func deriveStatusLocked(st *RelayState) wshrpc.ConnStatus {
	return wshrpc.ConnStatus{
		Status:           st.Status,
		Connected:        st.Status == StatusConnected,
		Connection:       st.Connection,
		HasConnected:     st.LastConnectTime > 0,
		ActiveConnNum:    st.ActiveConnNum,
		Error:            st.Error,
		WshEnabled:       false,
		ConnHealthStatus: HealthGood,
	}
}

func GetConnStatus(connName string) (wshrpc.ConnStatus, bool) {
	if _, ok := IsRelayConn(connName); !ok {
		return wshrpc.ConnStatus{}, false
	}
	relayLock.Lock()
	defer relayLock.Unlock()
	st := relayStates[connName]
	if st == nil {
		return wshrpc.ConnStatus{
			Status:           StatusInit,
			Connection:       connName,
			ConnHealthStatus: HealthGood,
		}, true
	}
	return deriveStatusLocked(st), true
}

func GetAllConnStatus() []wshrpc.ConnStatus {
	relayLock.Lock()
	snapshot := make([]wshrpc.ConnStatus, 0, len(relayStates))
	for _, st := range relayStates {
		if st != nil {
			snapshot = append(snapshot, deriveStatusLocked(st))
		}
	}
	relayLock.Unlock()

	list := make([]wshrpc.ConnStatus, 0, len(snapshot))
	for _, item := range snapshot {
		if _, ok := IsRelayConn(item.Connection); ok {
			list = append(list, item)
		}
	}
	return list
}

func GetHostMetadata(connName string) (platform, home string, drives []string) {
	relayLock.Lock()
	defer relayLock.Unlock()
	st := relayStates[connName]
	if st == nil {
		return "", "", nil
	}
	return st.Platform, st.HomeDir, append([]string(nil), st.Drives...)
}

func fireConnChange(connName string) {
	status, ok := GetConnStatus(connName)
	if !ok {
		return
	}
	wps.Broker.Publish(wps.TermoveEvent{
		Event:  wps.Event_ConnChange,
		Scopes: []string{fmt.Sprintf("connection:%s", connName)},
		Data:   status,
	})
}

func markError(connName string, errMsg string) {
	relayLock.Lock()
	st := relayStates[connName]
	if st == nil {
		st = &RelayState{Connection: connName}
		relayStates[connName] = st
	}
	st.Status = StatusError
	st.Error = errMsg
	relayLock.Unlock()
	fireConnChange(connName)
}

func markConnected(connName, platform, home string, drives []string) {
	relayLock.Lock()
	st := relayStates[connName]
	if st == nil {
		st = &RelayState{Connection: connName}
		relayStates[connName] = st
	}
	st.Status = StatusConnected
	st.Error = ""
	st.LastConnectTime = time.Now().UnixMilli()
	if st.ActiveConnNum == 0 {
		st.ActiveConnNum = int(relayConnCounter.Add(1))
	}
	if platform != "" {
		st.Platform = platform
	}
	if home != "" {
		st.HomeDir = home
	}
	if drives != nil {
		st.Drives = append([]string(nil), drives...)
	}
	relayLock.Unlock()
	fireConnChange(connName)
}

func Disconnect(connName string) error {
	relayLock.Lock()
	st := relayStates[connName]
	if st != nil {
		st.Status = StatusDisconnected
		st.Error = ""
	}
	relayLock.Unlock()
	fireConnChange(connName)
	return nil
}

func readToken(connName string) (string, error) {
	relayLock.Lock()
	ov, hasOv := testOverrides[connName]
	relayLock.Unlock()
	if hasOv {
		tok := strings.TrimSpace(ov.token)
		if tok == "" {
			return "", fmt.Errorf("missing device credential for personal relay %q", connName)
		}
		return tok, nil
	}
	token, exists, err := secretstore.GetSecret(RelaySecretName(connName))
	if err != nil {
		return "", fmt.Errorf("reading relay credential: %w", err)
	}
	token = strings.TrimSpace(token)
	if !exists || token == "" {
		return "", fmt.Errorf("missing device credential for personal relay %q", connName)
	}
	return token, nil
}

func Connect(ctx context.Context, connName string) error {
	rawEndpoint, ok := IsRelayConn(connName)
	if !ok {
		return fmt.Errorf("connection %q is not a personal relay host", connName)
	}
	_ = getOrMakeState(connName)
	relayLock.Lock()
	relayStates[connName].Status = StatusConnecting
	relayStates[connName].Error = ""
	relayLock.Unlock()
	fireConnChange(connName)

	origin, err := NormalizeOrigin(rawEndpoint)
	if err != nil {
		markError(connName, err.Error())
		return err
	}
	token, err := readToken(connName)
	if err != nil {
		markError(connName, err.Error())
		return err
	}

	resp, err := doFilesHTTP(ctx, origin, token, "", filework.Request{Op: "info", Path: "~"})
	if err != nil {
		markError(connName, err.Error())
		return err
	}
	var platform, home string
	var drives []string
	if rawData, marshalErr := json.Marshal(resp.Data); marshalErr == nil {
		var infoRes filework.InfoResult
		if json.Unmarshal(rawData, &infoRes) == nil {
			platform = infoRes.Platform
			home = infoRes.Home
			drives = infoRes.Drives
		}
	}
	markConnected(connName, platform, home, drives)
	return nil
}

func EnsureConnection(ctx context.Context, connName string) error {
	status, ok := GetConnStatus(connName)
	if !ok {
		return fmt.Errorf("connection %q is not a personal relay host", connName)
	}
	if status.Status == StatusConnected {
		fireConnChange(connName)
		return nil
	}
	return Connect(ctx, connName)
}

func doFilesHTTP(ctx context.Context, origin, token, sessionID string, q filework.Request) (*filework.Response, error) {
	endpoint := origin + "/v1/files"
	if sessionID != "" {
		endpoint = origin + "/v1/sessions/" + url.PathEscape(sessionID) + "/files"
	}
	payload, err := json.Marshal(q)
	if err != nil {
		return nil, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Authorization", "Bearer "+token)
	httpReq.Header.Set("Content-Type", "application/json")

	httpRes, err := relayHTTPClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer httpRes.Body.Close()

	switch httpRes.StatusCode {
	case http.StatusUnauthorized:
		return nil, errors.New(ErrRevokedCode)
	case http.StatusConflict:
		return nil, fmt.Errorf("personal relay write confirmation required")
	case http.StatusNotFound:
		return nil, fmt.Errorf("personal relay files endpoint unavailable on host (update host Termove)")
	}
	if httpRes.StatusCode != http.StatusOK {
		msgBytes, _ := io.ReadAll(io.LimitReader(httpRes.Body, 4096))
		return nil, fmt.Errorf("relay HTTP %d: %s", httpRes.StatusCode, strings.TrimSpace(string(msgBytes)))
	}
	var parsed filework.Response
	if err := json.NewDecoder(io.LimitReader(httpRes.Body, 32<<20)).Decode(&parsed); err != nil {
		return nil, err
	}
	return &parsed, nil
}

func RequestFiles(ctx context.Context, connName, sessionID string, q filework.Request) (*filework.Response, error) {
	rawEndpoint, ok := IsRelayConn(connName)
	if !ok {
		return nil, fmt.Errorf("connection %q is not a personal relay host", connName)
	}
	origin, err := NormalizeOrigin(rawEndpoint)
	if err != nil {
		markError(connName, err.Error())
		return nil, err
	}
	token, err := readToken(connName)
	if err != nil {
		markError(connName, err.Error())
		return nil, err
	}
	resp, err := doFilesHTTP(ctx, origin, token, sessionID, q)
	if err != nil {
		if strings.Contains(err.Error(), "401") {
			markError(connName, err.Error())
		}
		return nil, err
	}
	return resp, nil
}

func ListSessions(ctx context.Context, connName string) ([]wshrpc.SessionInfo, error) {
	if err := EnsureConnection(ctx, connName); err != nil {
		return nil, err
	}
	rawEndpoint, _ := IsRelayConn(connName)
	origin, err := NormalizeOrigin(rawEndpoint)
	if err != nil {
		return nil, err
	}
	token, err := readToken(connName)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+"/v1/sessions", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := relayHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized {
		markError(connName, ErrRevokedCode)
		return nil, errors.New(ErrRevokedCode)
	}
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("relay sessions returned HTTP %d", res.StatusCode)
	}
	var items []wshrpc.SessionInfo
	if err := json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(&items); err != nil {
		return nil, err
	}
	return items, nil
}

func PreviewSession(ctx context.Context, connName, sessionID string) (string, error) {
	if err := EnsureConnection(ctx, connName); err != nil {
		return "", err
	}
	rawEndpoint, _ := IsRelayConn(connName)
	origin, err := NormalizeOrigin(rawEndpoint)
	if err != nil {
		return "", err
	}
	token, err := readToken(connName)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+"/v1/sessions/"+url.PathEscape(sessionID)+"/preview", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := relayHTTPClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized {
		markError(connName, ErrRevokedCode)
		return "", errors.New(ErrRevokedCode)
	}
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("relay preview returned HTTP %d", res.StatusCode)
	}
	var payload struct {
		Data string `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&payload); err != nil {
		return "", err
	}
	return payload.Data, nil
}

func DialAttachWebSocket(ctx context.Context, connName, sessionID string, cols, rows int) (*websocket.Conn, error) {
	if strings.TrimSpace(sessionID) == "" {
		return nil, fmt.Errorf("session ID is required")
	}
	if err := EnsureConnection(ctx, connName); err != nil {
		return nil, err
	}
	rawEndpoint, ok := IsRelayConn(connName)
	if !ok {
		return nil, fmt.Errorf("connection %q is not a personal relay host", connName)
	}
	origin, err := NormalizeOrigin(rawEndpoint)
	if err != nil {
		return nil, err
	}
	token, err := readToken(connName)
	if err != nil {
		return nil, err
	}
	if cols < 1 {
		cols = 80
	} else if cols > sessionhost.MaxCols {
		cols = sessionhost.MaxCols
	}
	if rows < 1 {
		rows = 25
	} else if rows > sessionhost.MaxRows {
		rows = sessionhost.MaxRows
	}

	var wsOrigin string
	switch {
	case strings.HasPrefix(origin, "https://"):
		wsOrigin = "wss://" + strings.TrimPrefix(origin, "https://")
	case strings.HasPrefix(origin, "http://"):
		wsOrigin = "ws://" + strings.TrimPrefix(origin, "http://")
	default:
		return nil, fmt.Errorf("unsupported personal relay scheme in %q", origin)
	}
	q := url.Values{}
	q.Set("takeover", "true")
	q.Set("cols", strconv.Itoa(cols))
	q.Set("rows", strconv.Itoa(rows))
	wsURL := wsOrigin + "/v1/sessions/" + url.PathEscape(sessionID) + "/attach?" + q.Encode()

	dialer := websocket.Dialer{
		HandshakeTimeout: 10 * time.Second,
		TLSClientConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
		},
	}
	headers := make(http.Header)
	headers.Set("Authorization", "Bearer "+token)

	ws, resp, err := dialer.DialContext(ctx, wsURL, headers)
	if resp != nil && resp.Body != nil {
		defer resp.Body.Close()
	}
	if err != nil {
		if resp != nil {
			if resp.StatusCode == http.StatusUnauthorized {
				markError(connName, ErrRevokedCode)
				return nil, errors.New(ErrRevokedCode)
			}
			bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
			msg := strings.TrimSpace(string(bodyBytes))
			if msg != "" {
				return nil, fmt.Errorf("relay attach HTTP %d: %s", resp.StatusCode, msg)
			}
			return nil, fmt.Errorf("relay attach HTTP %d: %w", resp.StatusCode, err)
		}
		return nil, err
	}
	return ws, nil
}
