// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package clientservice

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
)

func TestGetAllConnStatusIncludesConnectedPersonalRelay(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(filework.Response{
			Data: filework.InfoResult{
				Platform: "darwin",
				Home:     "/Users/tester",
				Entry: filework.Entry{
					Name:  "tester",
					Path:  "/Users/tester",
					IsDir: true,
				},
			},
		})
	}))
	defer srv.Close()

	relayconn.SetTestRelayOverride("QA-Mac", srv.URL, "test-device-token")
	defer relayconn.ClearTestRelayOverrides()

	if err := relayconn.EnsureConnection(context.Background(), "QA-Mac"); err != nil {
		t.Fatalf("EnsureConnection initial connect failed: %v", err)
	}

	cs := &ClientService{}
	statuses, err := cs.GetAllConnStatus(context.Background())
	if err != nil {
		t.Fatalf("GetAllConnStatus failed: %v", err)
	}

	var found bool
	for _, st := range statuses {
		if st.Connection == "QA-Mac" {
			found = true
			if st.Status != relayconn.StatusConnected || !st.Connected {
				t.Fatalf("expected QA-Mac to report connected after renderer reload, got %+v", st)
			}
		}
	}
	if !found {
		t.Fatalf("expected GetAllConnStatus to include connected personal relay QA-Mac, got %+v", statuses)
	}

	if err := relayconn.EnsureConnection(context.Background(), "QA-Mac"); err != nil {
		t.Fatalf("EnsureConnection repeat call failed: %v", err)
	}
}
