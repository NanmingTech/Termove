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
		for _, mode := range []string{"release-default", "release-allow", "release-deny", "dev-allow", "dev-deny"} {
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
	if mode != "release-default" {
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
	wconfig.GetWatcher().Reload()
	cachedTosAgreedTs.Store(1)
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
	QueueFirstOpen()
	ReportFirstOpen()
	event := &telemetrydata.TEvent{Event: "action:createblock", Props: telemetrydata.TEventProps{BlockView: "preview"}}
	if err := recordUsage(context.Background(), event); err != nil {
		t.Fatal(err)
	}
	if err := SendUsage(context.Background()); err != nil {
		t.Fatal(err)
	}
	want := 0
	if mode == "release-allow" {
		want = 2
	}
	if count != want {
		t.Fatalf("%s sent %d requests, want %d", mode, count, want)
	}
}
