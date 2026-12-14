// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	sh "github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/spf13/cobra"
)

const maxFileRequestBytes = 8 << 20

func resolveSessionCwd(ctx context.Context, id string) (string, error) {
	probeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	c, err := sh.Dial(probeCtx, id, sh.Request{Op: "info"})
	if err != nil {
		return "", err
	}
	defer c.Conn.Close()
	c.Conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	event, err := c.Read()
	if err != nil || event.Type != "info" || event.Info == nil {
		return "", errors.New("session unavailable")
	}
	if event.Info.Cwd != "" {
		return event.Info.Cwd, nil
	}
	return "~", nil
}

func resolveActiveSessionCwd(ctx context.Context) string {
	items, err := sh.List(ctx)
	if err != nil {
		return "~"
	}
	var running []sh.Info
	for i := len(items) - 1; i >= 0; i-- {
		item := items[i]
		if !item.Running {
			continue
		}
		running = append(running, item)
		lowerDev := strings.ToLower(item.Device)
		if strings.Contains(lowerDev, "android") || strings.Contains(lowerDev, "mobile") {
			if item.Cwd != "" {
				return item.Cwd
			}
		}
	}
	if len(running) == 1 && running[0].Cwd != "" {
		return running[0].Cwd
	}
	return "~"
}

func applyDefaultDir(q *filework.Request, defaultCwd string) {
	if defaultCwd == "" {
		defaultCwd = "~"
	}
	switch q.Op {
	case "upload_begin", "upload_chunk", "upload_commit", "upload_cancel", "newfile":
		if q.Dir == "" {
			q.Dir = defaultCwd
		}
	case "mkdir":
		if q.Dir == "" && q.Path == "" {
			q.Dir = defaultCwd
		}
	default:
		if q.Path == "" {
			q.Path = defaultCwd
		}
	}
}

func relayFiles(w http.ResponseWriter, r *http.Request, sessionID string, deviceID string) {
	if r.Header.Get("Origin") != "" {
		http.Error(w, "native client required", http.StatusForbidden)
		return
	}
	var q filework.Request
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxFileRequestBytes)).Decode(&q); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	if !q.ReadOnly() && !q.Confirmed {
		http.Error(w, "confirmation required", http.StatusConflict)
		return
	}
	if deviceID != "" && !q.ReadOnly() && !sh.IsRelayDeviceEnrolled(deviceID) {
		sh.CleanupRelayDeviceUploads(deviceID)
		http.Error(w, "device credential invalid or revoked", http.StatusUnauthorized)
		return
	}
	defaultCwd := "~"
	if sessionID != "" {
		cwd, err := resolveSessionCwd(r.Context(), sessionID)
		if err != nil {
			http.Error(w, "session unavailable", http.StatusNotFound)
			return
		}
		defaultCwd = cwd
	}
	applyDefaultDir(&q, defaultCwd)
	resp := filework.Execute(r.Context(), q)
	if deviceID != "" && resp.Error == "" {
		switch q.Op {
		case "upload_begin":
			if res, ok := resp.Data.(*filework.UploadResult); ok && res != nil && res.UploadID != "" {
				if partPath, err := filework.StagedUploadPartPath(q.Dir, res.UploadID); err == nil {
					sh.RegisterRelayDeviceUpload(deviceID, partPath)
					if !sh.IsRelayDeviceEnrolled(deviceID) {
						sh.CleanupRelayDeviceUploads(deviceID)
						http.Error(w, "device credential invalid or revoked", http.StatusUnauthorized)
						return
					}
				}
			}
		case "upload_commit", "upload_cancel":
			if q.UploadID != "" {
				if partPath, err := filework.StagedUploadPartPath(q.Dir, q.UploadID); err == nil {
					sh.UnregisterRelayDeviceUpload(deviceID, partPath)
				}
			}
		}
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

func filesCommand() *cobra.Command {
	var followActive bool
	cmd := &cobra.Command{
		Use:   "files [session-id]",
		Short: "Run an owner file operation supplied as JSON on stdin",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			var q filework.Request
			if err := json.NewDecoder(io.LimitReader(cmd.InOrStdin(), maxFileRequestBytes)).Decode(&q); err != nil {
				return errors.New("invalid request")
			}
			defaultCwd := "~"
			if len(args) > 0 && args[0] != "" {
				if cwd, err := resolveSessionCwd(cmd.Context(), args[0]); err == nil {
					defaultCwd = cwd
				}
			} else if followActive {
				defaultCwd = resolveActiveSessionCwd(cmd.Context())
			}
			applyDefaultDir(&q, defaultCwd)
			return json.NewEncoder(cmd.OutOrStdout()).Encode(filework.Execute(cmd.Context(), q))
		},
	}
	cmd.Flags().BoolVar(&followActive, "follow-active", false, "default empty path to active mobile/single running session cwd")
	return cmd
}
