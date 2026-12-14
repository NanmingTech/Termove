// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	sh "github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

func TestRelayFilesPreservesTerminalControllerRequiresWriteConfirmRevokes401AndBlocksTeamGuests(t *testing.T) {
	privateHome := t.TempDir()
	t.Setenv("HOME", privateHome)
	t.Setenv("USERPROFILE", privateHome)

	sessionWorkDir := filepath.Join(privateHome, "workspace", "Termove")
	if err := os.MkdirAll(sessionWorkDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sessionWorkDir, "report.md"), []byte("# Codex Report\nOK\n"), 0644); err != nil {
		t.Fatal(err)
	}

	id := uuid.NewString()
	inputCh := make(chan string, 4)
	host, err := sh.Start(id, "Codex Task", 80, 24, sh.Callbacks{
		Directory: func() string { return sessionWorkDir },
		Input:     func(p []byte) error { inputCh <- string(p); return nil },
		Resize:    func(int, int) error { return nil },
		Takeover:  func() {},
		Terminate: func() {},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()

	desktopDevice, desktopToken, err := sh.EnrollRelayDevice("desktop-controller")
	if err != nil {
		t.Fatal(err)
	}
	_ = desktopDevice
	phoneDevice, phoneToken, err := sh.EnrollRelayDevice("phone-files")
	if err != nil {
		t.Fatal(err)
	}

	relay := httptest.NewServer(relayHandler())
	defer relay.Close()

	// Attach desktop-controller as the active terminal controller
	wsURL := "ws" + strings.TrimPrefix(relay.URL, "http") + "/v1/sessions/" + id + "/attach?takeover=true&cols=80&rows=24"
	ws, _, err := websocket.DefaultDialer.Dial(wsURL, http.Header{"Authorization": {"Bearer " + desktopToken}})
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	var initialFrame map[string]any
	if err := ws.ReadJSON(&initialFrame); err != nil || initialFrame["type"] != "attached" {
		t.Fatalf("failed to attach controller: %v (%v)", err, initialFrame)
	}

	postFiles := func(endpoint, token string, payload any, origin string) (*http.Response, filework.Response) {
		raw, _ := json.Marshal(payload)
		req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, relay.URL+endpoint, bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		res, err := relay.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var parsed filework.Response
		if res.StatusCode == http.StatusOK {
			_ = json.NewDecoder(res.Body).Decode(&parsed)
		}
		res.Body.Close()
		return res, parsed
	}

	// 1. Session-scoped list defaults to sessionWorkDir and does NOT steal terminal control!
	res, body := postFiles("/v1/sessions/"+id+"/files", phoneToken, filework.Request{Op: "list"}, "")
	if res.StatusCode != http.StatusOK || body.Error != "" {
		t.Fatalf("session list failed: status=%d err=%s", res.StatusCode, body.Error)
	}
	dataMap := body.Data.(map[string]any)
	if dataMap["path"] != sessionWorkDir {
		t.Fatalf("expected session cwd %q, got %v", sessionWorkDir, dataMap["path"])
	}

	// Read file from phone while desktop still holds terminal control
	resRead, bodyRead := postFiles("/v1/sessions/"+id+"/files", phoneToken, filework.Request{
		Op:      "read",
		Path:    filepath.Join(sessionWorkDir, "report.md"),
		Preview: true,
	}, "")
	if resRead.StatusCode != http.StatusOK || bodyRead.Error != "" {
		t.Fatalf("session read failed: status=%d err=%s", resRead.StatusCode, bodyRead.Error)
	}

	// Verify desktop controller is STILL attached and can send live terminal input!
	infoAfterBrowse, err := sh.Inspect(context.Background(), id)
	if err != nil || infoAfterBrowse.Device != "desktop-controller" {
		t.Fatalf("browsing files altered terminal controller: %+v (%v)", infoAfterBrowse, err)
	}
	if err := ws.WriteJSON(map[string]string{"op": "input", "data": "still-in-control"}); err != nil {
		t.Fatalf("desktop ws broken after phone file browse: %v", err)
	}
	select {
	case got := <-inputCh:
		if got != "still-in-control" {
			t.Fatalf("unexpected terminal input: %q", got)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("desktop controller lost input after phone browsed files")
	}

	// 2. Host-level /v1/files works even without any session ID (defaults to privateHome)
	resHost, bodyHost := postFiles("/v1/files", phoneToken, filework.Request{Op: "list"}, "")
	if resHost.StatusCode != http.StatusOK || bodyHost.Error != "" {
		t.Fatalf("host-level /v1/files failed: status=%d err=%s", resHost.StatusCode, bodyHost.Error)
	}
	if bodyHost.Data.(map[string]any)["path"] != privateHome {
		t.Fatalf("expected host home %q, got %v", privateHome, bodyHost.Data.(map[string]any)["path"])
	}

	// 3. Browser Origin header is rejected (403) and unconfirmed write is rejected (409)
	resOrigin, _ := postFiles("/v1/files", phoneToken, filework.Request{Op: "list"}, "https://evil.example")
	if resOrigin.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for browser Origin, got %d", resOrigin.StatusCode)
	}
	resUnconfirmed, _ := postFiles("/v1/sessions/"+id+"/files", phoneToken, filework.Request{
		Op:     "upload_begin",
		Name:   "shot.png",
		Data64: base64.StdEncoding.EncodeToString([]byte("img")),
	}, "")
	if resUnconfirmed.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 for unconfirmed relay write, got %d", resUnconfirmed.StatusCode)
	}

	// Confirmed upload succeeds into sessionWorkDir
	resUploadBegin, bodyBegin := postFiles("/v1/sessions/"+id+"/files", phoneToken, filework.Request{
		Op:        "upload_begin",
		Name:      "shot.png",
		Data64:    base64.StdEncoding.EncodeToString([]byte("png-data")),
		Confirmed: true,
	}, "")
	if resUploadBegin.StatusCode != http.StatusOK || bodyBegin.Error != "" {
		t.Fatalf("confirmed upload_begin failed: %d %s", resUploadBegin.StatusCode, bodyBegin.Error)
	}
	uploadID := bodyBegin.Data.(map[string]any)["uploadId"].(string)
	resUploadCommit, bodyCommit := postFiles("/v1/sessions/"+id+"/files", phoneToken, filework.Request{
		Op:        "upload_commit",
		UploadID:  uploadID,
		Name:      "shot.png",
		Size:      8,
		Confirmed: true,
	}, "")
	if resUploadCommit.StatusCode != http.StatusOK || bodyCommit.Error != "" {
		t.Fatalf("confirmed upload_commit failed: %d %s", resUploadCommit.StatusCode, bodyCommit.Error)
	}
	uploadedBytes, err := os.ReadFile(filepath.Join(sessionWorkDir, "shot.png"))
	if err != nil || string(uploadedBytes) != "png-data" {
		t.Fatalf("uploaded file missing in sessionWorkDir: %q (%v)", string(uploadedBytes), err)
	}

	// 4. Team Access guest invitation listener NEVER exposes any file endpoints
	roster, err := sh.ManageTeam(context.Background(), id, sh.TeamCommand{Action: "invite", Minutes: 15})
	if err != nil || roster.CreatedURL == "" {
		t.Fatalf("failed to create team invite: %v", err)
	}
	inviteBase := strings.Split(roster.CreatedURL, "/invite/")[0]
	for _, guestTry := range []string{
		inviteBase + "/v1/files",
		inviteBase + "/v1/sessions/" + id + "/files",
		roster.CreatedURL + "files",
	} {
		gReq, _ := http.NewRequest(http.MethodPost, guestTry, strings.NewReader(`{"op":"list"}`))
		gRes, gErr := http.DefaultClient.Do(gReq)
		if gErr != nil {
			t.Fatal(gErr)
		}
		gRes.Body.Close()
		if gRes.StatusCode == http.StatusOK {
			t.Fatalf("team guest listener unexpectedly exposed file endpoint %s", guestTry)
		}
	}

	// 5. Revoking phoneDevice credential immediately rejects list, read, and upload with 401!
	if err := sh.RevokeRelayDevice(phoneDevice.ID); err != nil {
		t.Fatal(err)
	}
	for _, check := range []struct {
		endpoint string
		req      filework.Request
	}{
		{"/v1/files", filework.Request{Op: "list"}},
		{"/v1/sessions/" + id + "/files", filework.Request{Op: "read", Path: filepath.Join(sessionWorkDir, "report.md"), Preview: true}},
		{"/v1/sessions/" + id + "/files", filework.Request{Op: "upload_begin", Name: "denied.png", Confirmed: true}},
	} {
		revokedRes, _ := postFiles(check.endpoint, phoneToken, check.req, "")
		if revokedRes.StatusCode != http.StatusUnauthorized {
			t.Fatalf("expected 401 after device revocation on %s (%s), got %d", check.endpoint, check.req.Op, revokedRes.StatusCode)
		}
	}
}

func TestRelayRevokeDeviceImmediatelyCleansInFlightUploadPart(t *testing.T) {
	privateHome := t.TempDir()
	t.Setenv("HOME", privateHome)
	t.Setenv("USERPROFILE", privateHome)

	uploadDir := filepath.Join(privateHome, "uploads")
	if err := os.MkdirAll(uploadDir, 0755); err != nil {
		t.Fatal(err)
	}
	originalTarget := filepath.Join(uploadDir, "important.txt")
	if err := os.WriteFile(originalTarget, []byte("keep-original"), 0644); err != nil {
		t.Fatal(err)
	}

	device, token, err := sh.EnrollRelayDevice("tablet-uploader")
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(relayHandler())
	defer srv.Close()

	post := func(req filework.Request) (*http.Response, filework.Response) {
		body, _ := json.Marshal(req)
		httpReq, _ := http.NewRequest(http.MethodPost, srv.URL+"/v1/files", bytes.NewReader(body))
		httpReq.Header.Set("Authorization", "Bearer "+token)
		httpReq.Header.Set("Content-Type", "application/json")
		res, doErr := http.DefaultClient.Do(httpReq)
		if doErr != nil {
			t.Fatal(doErr)
		}
		defer res.Body.Close()
		var parsed filework.Response
		_ = json.NewDecoder(res.Body).Decode(&parsed)
		return res, parsed
	}

	beginRes, beginBody := post(filework.Request{
		Op:             "upload_begin",
		Dir:            uploadDir,
		Name:           "important.txt",
		Data64:         base64.StdEncoding.EncodeToString([]byte("chunk-0-")),
		ConflictPolicy: "overwrite",
		Confirmed:      true,
	})
	if beginRes.StatusCode != http.StatusOK || beginBody.Error != "" {
		t.Fatalf("upload_begin failed: %d %s", beginRes.StatusCode, beginBody.Error)
	}
	rawBegin, _ := json.Marshal(beginBody.Data)
	var upRes filework.UploadResult
	if err := json.Unmarshal(rawBegin, &upRes); err != nil || upRes.UploadID == "" {
		t.Fatalf("missing uploadId: %v", err)
	}
	partPath, err := filework.StagedUploadPartPath(uploadDir, upRes.UploadID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(partPath); err != nil {
		t.Fatalf("expected staged .part file to exist before revocation: %v", err)
	}

	if err := sh.RevokeRelayDevice(device.ID); err != nil {
		t.Fatal(err)
	}

	if _, err := os.Stat(partPath); !os.IsNotExist(err) {
		t.Fatalf("expected staged .part file %s to be deleted immediately on RevokeRelayDevice, stat err=%v", partPath, err)
	}

	chunkRes, _ := post(filework.Request{
		Op:        "upload_chunk",
		Dir:       uploadDir,
		UploadID:  upRes.UploadID,
		Offset:    8,
		Data64:    base64.StdEncoding.EncodeToString([]byte("chunk-1")),
		Confirmed: true,
	})
	if chunkRes.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 on upload_chunk after revocation, got %d", chunkRes.StatusCode)
	}

	entries, err := os.ReadDir(uploadDir)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".termove-upload-") || strings.HasSuffix(entry.Name(), ".part") {
			t.Fatalf("found leftover upload .part file after revocation: %s", entry.Name())
		}
	}
	keptBytes, err := os.ReadFile(originalTarget)
	if err != nil || string(keptBytes) != "keep-original" {
		t.Fatalf("original target file was corrupted: %q (%v)", string(keptBytes), err)
	}
}
