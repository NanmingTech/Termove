// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	sh "github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/gorilla/websocket"
	"github.com/spf13/cobra"
)

func relayCommand() *cobra.Command {
	group := &cobra.Command{Use: "relay", Short: "Connect your own mobile devices to this host"}
	var address, cert, key string
	run := &cobra.Command{Use: "serve", Args: cobra.NoArgs, Short: "Serve the device API over TLS or local loopback", RunE: func(cmd *cobra.Command, args []string) error {
		host, _, err := net.SplitHostPort(address)
		if err != nil {
			return err
		}
		if (cert == "") != (key == "") {
			return fmt.Errorf("supply both TLS certificate and private key")
		}
		if cert == "" && host != "localhost" && !net.ParseIP(host).IsLoopback() {
			return fmt.Errorf("a TLS certificate and key are required outside loopback")
		}
		server := &http.Server{Addr: address, Handler: relayHandler(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 8192, TLSConfig: &tls.Config{MinVersion: tls.VersionTLS12}}
		done := make(chan struct{})
		defer close(done)
		go func() {
			select {
			case <-cmd.Context().Done():
				server.Close()
			case <-done:
			}
		}()
		fmt.Fprintln(cmd.ErrOrStderr(), "Serving enrolled devices on", address)
		if cert != "" {
			err = server.ListenAndServeTLS(cert, key)
		} else {
			err = server.ListenAndServe()
		}
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}}
	run.Flags().StringVar(&address, "listen", "127.0.0.1:9443", "listen address")
	run.Flags().StringVar(&cert, "cert", "", "TLS certificate PEM")
	run.Flags().StringVar(&key, "key", "", "TLS private key PEM")
	enroll := &cobra.Command{Use: "enroll <device-name>", Short: "Create an owner-device credential and display it once", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, args []string) error {
		device, token, err := sh.EnrollRelayDevice(args[0])
		if err != nil {
			return err
		}
		fmt.Fprintln(cmd.ErrOrStderr(), "This credential grants control of your sessions on this host. Device:", device.Name)
		fmt.Fprintln(cmd.OutOrStdout(), token)
		return nil
	}}
	list := &cobra.Command{Use: "devices", Short: "List enrolled owner devices", Args: cobra.NoArgs, RunE: func(cmd *cobra.Command, args []string) error {
		devices, err := sh.RelayDevices()
		if err != nil {
			return err
		}
		return json.NewEncoder(cmd.OutOrStdout()).Encode(devices)
	}}
	revoke := &cobra.Command{Use: "revoke <device-id>", Short: "Revoke an owner device and disconnect active streams", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, args []string) error { return sh.RevokeRelayDevice(args[0]) }}
	group.AddCommand(run, enroll, list, revoke)
	return group
}

func RelayHandler() http.Handler {
	return relayHandler()
}

func relayHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		gitRequest := r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/git")
		filesRequest := r.Method == http.MethodPost && (r.URL.Path == "/v1/files" || strings.HasSuffix(r.URL.Path, "/files"))
		if !gitRequest && !filesRequest && r.Method != http.MethodGet {
			http.Error(w, "GET required", 405)
			return
		}
		auth, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok {
			http.Error(w, "device credential required", 401)
			return
		}
		device, ok := sh.AuthenticateRelayDevice(auth)
		if !ok {
			if revokedID, _, hasDot := strings.Cut(auth, "."); hasDot && !sh.IsRelayDeviceEnrolled(revokedID) {
				sh.CleanupRelayDeviceUploads(revokedID)
			}
			http.Error(w, "device credential invalid or revoked", 401)
			return
		}
		if r.URL.Path == "/v1/files" && filesRequest {
			relayFiles(w, r, "", device.ID)
			return
		}
		if r.URL.Path == "/v1/sessions" {
			sessions, err := sh.List(r.Context())
			if err != nil {
				http.Error(w, "could not reach session registry", 503)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(sessions)
			return
		}
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		if len(parts) != 4 || parts[0] != "v1" || parts[1] != "sessions" {
			http.NotFound(w, r)
			return
		}
		id := parts[2]
		if gitRequest && parts[3] == "git" {
			relayGit(w, r, id)
			return
		}
		if filesRequest && parts[3] == "files" {
			relayFiles(w, r, id, device.ID)
			return
		}
		if parts[3] == "preview" {
			c, err := sh.Dial(r.Context(), id, sh.Request{Op: "history"})
			if err != nil {
				http.Error(w, "session unavailable", 404)
				return
			}
			defer c.Conn.Close()
			event, err := c.Read()
			if err != nil {
				http.Error(w, "session unavailable", 409)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{"data": event.Data})
			return
		}
		if parts[3] != "attach" {
			http.NotFound(w, r)
			return
		}
		if !websocket.IsWebSocketUpgrade(r) || r.URL.Query().Get("takeover") != "true" || r.Header.Get("Origin") != "" {
			http.Error(w, "confirmed native-client takeover required", 400)
			return
		}
		cols, _ := strconv.Atoi(r.URL.Query().Get("cols"))
		rows, _ := strconv.Atoi(r.URL.Query().Get("rows"))
		if cols < 1 || cols > sh.MaxCols || rows < 1 || rows > sh.MaxRows {
			http.Error(w, "invalid screen size", 400)
			return
		}
		upgrader := websocket.Upgrader{HandshakeTimeout: 5 * time.Second}
		ws, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		closeReason := func(code int, reason string) {
			ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(time.Second))
		}
		c, err := sh.Dial(r.Context(), id, sh.Request{Op: "attach", Takeover: true, Device: device.Name, Cols: cols, Rows: rows})
		if err != nil {
			ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(1008, "session unavailable"), time.Now().Add(time.Second))
			return
		}
		defer c.Conn.Close()
		first, err := c.Read()
		if err != nil {
			closeReason(1008, "session unavailable")
			return
		}
		c.Activate(first.Lease)
		const relayWSReadTimeout = 75 * time.Second
		const relayWSPingInterval = 25 * time.Second
		ws.SetReadLimit(sh.MaxInput * 2)
		_ = ws.SetReadDeadline(time.Now().Add(relayWSReadTimeout))
		ws.SetPongHandler(func(string) error {
			return ws.SetReadDeadline(time.Now().Add(relayWSReadTimeout))
		})
		ws.SetWriteDeadline(time.Now().Add(8 * time.Second))
		if ws.WriteJSON(relayFrame(first)) != nil {
			return
		}
		done, cancel := context.WithCancel(r.Context())
		defer cancel()
		go func() {
			defer c.Conn.Close()
			for {
				var input struct {
					Op   string `json:"op"`
					Data string `json:"data"`
					Cols int    `json:"cols"`
					Rows int    `json:"rows"`
				}
				if ws.ReadJSON(&input) != nil {
					return
				}
				_ = ws.SetReadDeadline(time.Now().Add(relayWSReadTimeout))
				if _, ok := sh.AuthenticateRelayDevice(auth); !ok {
					closeReason(4001, "Device credential revoked by host")
					return
				}
				var req sh.Request
				switch input.Op {
				case "input":
					if len(input.Data) > sh.MaxInput {
						return
					}
					req = sh.Request{Op: "input", Data: []byte(input.Data)}
				case "resize":
					if input.Cols < 1 || input.Cols > sh.MaxCols || input.Rows < 1 || input.Rows > sh.MaxRows {
						return
					}
					req = sh.Request{Op: "resize", Cols: input.Cols, Rows: input.Rows}
				case "detach":
					return
				default:
					return
				}
				if c.Send(req) != nil {
					return
				}
			}
		}()
		go func() {
			tick := time.NewTicker(time.Second)
			pingTick := time.NewTicker(relayWSPingInterval)
			defer tick.Stop()
			defer pingTick.Stop()
			for {
				select {
				case <-done.Done():
					return
				case <-pingTick.C:
					if err := ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)); err != nil {
						c.Conn.Close()
						ws.Close()
						return
					}
				case <-tick.C:
					if _, ok := sh.AuthenticateRelayDevice(auth); !ok {
						closeReason(4001, "Device credential revoked by host")
						c.Conn.Close()
						ws.Close()
						return
					}
				}
			}
		}()
		for {
			event, err := c.Read()
			if err != nil {
				if _, ok := sh.AuthenticateRelayDevice(auth); !ok {
					closeReason(4001, "Device credential revoked by host")
				} else if takenOver(r.Context(), id, first) {
					closeReason(4002, "Another controller took over this session")
				}
				return
			}
			ws.SetWriteDeadline(time.Now().Add(8 * time.Second))
			if ws.WriteJSON(relayFrame(event)) != nil || event.Type == "ended" {
				return
			}
		}
	})
}

// Only screen presentation fields cross the relay boundary.
func relayFrame(event sh.Event) any {
	return struct {
		Type  string `json:"type"`
		Data  string `json:"data,omitempty"`
		Error string `json:"error,omitempty"`
	}{event.Type, event.Data, event.Error}
}

func takenOver(ctx context.Context, id string, first sh.Event) bool {
	c, err := sh.Dial(ctx, id, sh.Request{Op: "info"})
	if err != nil {
		return false
	}
	defer c.Conn.Close()
	now, err := c.Read()
	return err == nil && (now.Generation != first.Generation || now.Info != nil && first.Info != nil && now.Info.Device != "" && now.Info.Device != first.Info.Device)
}
