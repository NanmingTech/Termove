//go:build cgo

package telemetry

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/telemetry/telemetrydata"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wconfig"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wstore"
	_ "github.com/mattn/go-sqlite3"
)

type captureTransport func(*http.Request) (*http.Response, error)

func (f captureTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestConsentControlsOutgoingRequests(t *testing.T) {
	// Each mode gets its own process because the product caches its database and settings watcher.
	root := os.Getenv("TERMOVE_CONSENT_TEST_PROFILE")
	if root == "" {
		for _, mode := range []string{"release-default", "release-allow", "release-deny", "store-default", "store-allow", "store-deny", "upgrade-default", "dev-allow", "dev-deny"} {
			t.Run(mode, func(t *testing.T) {
				child := exec.Command(os.Args[0], "-test.run=^TestConsentControlsOutgoingRequests$")
				child.Env = append(os.Environ(), "TERMOVE_CONSENT_TEST_PROFILE="+t.TempDir(), "TERMOVE_CONSENT_TEST_MODE="+mode)
				if out, err := child.CombinedOutput(); err != nil {
					t.Fatalf("%v\n%s", err, out)
				}
			})
		}
		return
	}
	mode := os.Getenv("TERMOVE_CONSENT_TEST_MODE")
	wavebase.ConfigHome_VarCache, wavebase.DataHome_VarCache = root, root
	if strings.HasPrefix(mode, "dev") {
		wavebase.Dev_VarCache = "1"
	}
	if !strings.HasSuffix(mode, "-default") {
		config, _ := json.Marshal(map[string]bool{"telemetry:enabled": strings.HasSuffix(mode, "allow")})
		if err := os.WriteFile(filepath.Join(root, "settings.json"), config, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := wavebase.EnsureTermoveDBDir(); err != nil {
		t.Fatal(err)
	}
	if err := wstore.InitWStore(); err != nil {
		t.Fatal(err)
	}
	if mode != "upgrade-default" {
		if err := InitNewProfile(strings.HasPrefix(mode, "store-")); err != nil {
			t.Fatal(err)
		}
	}
	wconfig.GetWatcher().Reload()
	count := 0
	http.DefaultTransport = captureTransport(func(request *http.Request) (*http.Response, error) {
		count++
		if request.Method != "POST" || request.URL.Scheme != "https" || request.URL.Host != "termove.nanmingtech.com" {
			t.Fatalf("unexpected telemetry destination: %v", request.URL)
		}
		switch {
		case strings.HasPrefix(request.URL.Path, "/api/first-open/"):
			if request.Body != nil || !strings.HasSuffix(request.URL.Path, "/desktop") {
				t.Fatal("unexpected first-open request")
			}
		case request.URL.Path == "/api/usage":
			var payload map[string]any
			if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
				t.Fatal(err)
			}
			for _, key := range []string{"install", "day", "version", "platform", "edition", "metric", "value"} {
				if _, ok := payload[key]; !ok {
					t.Fatalf("missing %s", key)
				}
			}
			if len(payload) != 7 || payload["metric"] != "files" || payload["value"] != float64(1) {
				t.Fatal("unexpected usage payload")
			}
		default:
			t.Fatalf("unexpected path: %v", request.URL.Path)
		}
		return &http.Response{StatusCode: http.StatusNoContent, Body: io.NopCloser(strings.NewReader(""))}, nil
	})
	ReportFirstOpen()
	if count != 0 {
		t.Fatal("sent before initial setup completed")
	}
	cachedTosAgreedTs.Store(1)
	ReportFirstOpen()
	ReportFirstOpen()
	event := &telemetrydata.TEvent{Event: "action:createblock", Props: telemetrydata.TEventProps{BlockView: "preview"}}
	if err := recordUsage(context.Background(), event); err != nil {
		t.Fatal(err)
	}
	if err := SendUsage(context.Background()); err != nil {
		t.Fatal(err)
	}
	want := 0
	if mode == "release-allow" || mode == "release-default" {
		want = 2
	}
	if mode == "store-allow" {
		want = 1 // Existing opt-in permits daily totals, never a retroactive first-open.
	}
	if count != want {
		t.Fatalf("%s sent %d requests, want %d", mode, count, want)
	}
	if mode != "release-default" {
		return
	}
	// Simulate pending reports, followed by disabling in General Settings.
	if err := recordUsage(context.Background(), event); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(root, firstOpenFile)
	if err := os.WriteFile(marker, []byte("0.5.0"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := wconfig.SetBaseConfigValue(map[string]any{"telemetry:enabled": false}); err != nil {
		t.Fatal(err)
	}
	wconfig.GetWatcher().Reload()
	if IsTelemetryEnabled() {
		t.Fatal("saved opt-out was ignored")
	}
	if err := ClearUsage(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatal("first-open retry still pending")
	}
	if err := wconfig.SetBaseConfigValue(map[string]any{"telemetry:enabled": true}); err != nil {
		t.Fatal(err)
	}
	wconfig.GetWatcher().Reload()
	if err := SendUsage(context.Background()); err != nil || count != want {
		t.Fatalf("unexpected replay after re-enabling: count=%d err=%v", count, err)
	}
}
