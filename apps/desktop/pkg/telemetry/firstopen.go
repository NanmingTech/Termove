// SPDX-License-Identifier: Apache-2.0

package telemetry

import (
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wconfig"
)

const firstOpenFile = "first-open.pending"

// Called only when creating the client database. Keep the fallback off for
// upgrades, including profiles that relied on the previous implicit default.
func InitNewProfile(windowsStore bool) error {
	// The Store edition keeps the opt-in default and queues no first-open event.
	if windowsStore || wavebase.IsDevMode() {
		return nil
	}
	settings := filepath.Join(wavebase.GetTermoveConfigDir(), wconfig.SettingsFile)
	f, err := os.OpenFile(settings, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err == nil {
		_, writeErr := f.WriteString("{\n  \"telemetry:enabled\": true\n}\n")
		if err := errors.Join(writeErr, f.Close()); err != nil {
			return err
		}
	} else if !os.IsExist(err) {
		return err
	}
	path := filepath.Join(wavebase.GetTermoveDataDir(), firstOpenFile)
	return os.WriteFile(path, []byte(wavebase.TermoveVersion), 0600)
}

// Only a new profile creates the marker. Upgrading an existing profile does not.
func ReportFirstOpen() {
	if wavebase.IsDevMode() {
		return
	}
	path := filepath.Join(wavebase.GetTermoveDataDir(), firstOpenFile)
	version, err := os.ReadFile(path)
	if err != nil || GetTosAgreedTs() == 0 {
		return
	}
	deliverFirstOpen(path, string(version), wconfig.ReadFullConfig().Settings.TelemetryEnabled, sendFirstOpen)
}

func deliverFirstOpen(path, version string, enabled bool, send func(string) bool) {
	// Remove before sending. Concurrent calls and a lost reply cannot duplicate the count.
	if os.Remove(path) != nil || !enabled {
		return
	}
	if !send(version) {
		_ = os.WriteFile(path, []byte(version), 0600)
	}
}

// False means no event was recorded and the next launch can retry.
func sendFirstOpen(version string) bool {
	osName := runtime.GOOS
	if osName == "darwin" {
		osName = "macos"
	}
	if strings.ContainsAny(version, "/?#") {
		return true
	}
	req, err := http.NewRequest(http.MethodPost, "https://termove.nanmingtech.com/api/first-open/"+version+"/"+osName+"/desktop", nil)
	if err != nil {
		return true
	}
	req.Header.Set("User-Agent", "Termove")
	client := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	resp, err := client.Do(req)
	if err != nil {
		var op *net.OpError
		return !(errors.As(err, &op) && op.Op == "dial")
	}
	defer resp.Body.Close()
	return resp.StatusCode != http.StatusServiceUnavailable && resp.StatusCode != http.StatusNotFound
}
