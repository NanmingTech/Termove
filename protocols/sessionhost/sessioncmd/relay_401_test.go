// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	sh "github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
)

func TestRelay401WrongSecretDoesNotDeleteEnrolledDeviceUploads(t *testing.T) {
	privateHome := t.TempDir()
	t.Setenv("HOME", privateHome)
	t.Setenv("USERPROFILE", privateHome)

	workDir := filepath.Join(privateHome, "uploads")
	if err := os.MkdirAll(workDir, 0o755); err != nil {
		t.Fatal(err)
	}

	device, validToken, err := sh.EnrollRelayDevice("trusted-phone")
	if err != nil {
		t.Fatal(err)
	}

	relay := httptest.NewServer(relayHandler())
	defer relay.Close()

	// Start an active staged upload with the enrolled device's valid token.
	beginBody, _ := json.Marshal(filework.Request{
		Op:        "upload_begin",
		Dir:       workDir,
		Name:      "note.txt",
		Size:      10,
		Confirmed: true,
		Data64:    base64.StdEncoding.EncodeToString([]byte("hello")),
	})
	req, err := http.NewRequest(http.MethodPost, relay.URL+"/v1/files", bytes.NewReader(beginBody))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+validToken)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("upload_begin failed: status=%d", resp.StatusCode)
	}
	var beginRes filework.Response
	if err := json.NewDecoder(resp.Body).Decode(&beginRes); err != nil || beginRes.Error != "" {
		t.Fatalf("unexpected upload_begin response: err=%v res=%+v", err, beginRes)
	}
	uploadID, _ := beginRes.Data.(map[string]any)["uploadId"].(string)
	if uploadID == "" {
		t.Fatalf("missing uploadId in response: %+v", beginRes)
	}

	// Send an unauthenticated request bearing the enrolled device's ID with a wrong secret.
	badReq, err := http.NewRequest(http.MethodGet, relay.URL+"/v1/sessions", nil)
	if err != nil {
		t.Fatal(err)
	}
	badReq.Header.Set("Authorization", "Bearer "+device.ID+".wrongsecret")
	badResp, err := http.DefaultClient.Do(badReq)
	if err != nil {
		t.Fatal(err)
	}
	badResp.Body.Close()
	if badResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong secret, got %d", badResp.StatusCode)
	}

	// Verify the active upload .part file is still intact and can be committed.
	partPath := filepath.Join(workDir, filework.UploadPartPrefix+uploadID+filework.UploadPartSuffix)
	if _, err := os.Stat(partPath); err != nil {
		t.Fatalf("expected active upload part %s to survive 401 with wrong secret: %v", partPath, err)
	}
}
