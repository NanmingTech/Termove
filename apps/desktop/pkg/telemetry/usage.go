// SPDX-License-Identifier: Apache-2.0
package telemetry

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/telemetry/telemetrydata"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wstore"
	"github.com/google/uuid"
)

type usagePoint struct {
	Install  string `json:"install"`
	Day      string `json:"day"`
	Version  string `json:"version"`
	Platform string `json:"platform"`
	Edition  string `json:"edition"`
	Metric   string `json:"metric"`
	Value    int    `json:"value"`
}

func usageCounts(event *telemetrydata.TEvent) map[string]int {
	p := event.Props
	switch event.Event {
	case "app:activity":
		return map[string]int{"active_seconds": 60 * p.ActiveMinutes, "foreground_seconds": 60 * p.FgMinutes,
			"ai_seconds": 60 * p.TermoveAIActiveMinutes, "commands": p.TermCommandsRun}
	case "action:createblock":
		switch p.BlockView {
		case "term":
			return map[string]int{"terminal": 1}
		case "preview":
			return map[string]int{"files": 1}
		}
	case "conn:connect":
		if p.ConnType == "ssh" || p.ConnType == "ssh-manual" {
			return map[string]int{"ssh": 1}
		}
	case "action:openwaveai":
		return map[string]int{"ai": 1}
	}
	return nil
}

func recordUsage(ctx context.Context, event *telemetrydata.TEvent) error {
	counts := usageCounts(event)
	if len(counts) == 0 || wavebase.IsDevMode() || !IsTelemetryEnabled() || GetTosAgreedTs() == 0 {
		return nil
	}
	day := time.Now().UTC().Format(time.DateOnly)
	return wstore.WithTx(ctx, func(tx *wstore.TxWrap) error {
		tx.Exec("INSERT OR IGNORE INTO db_usage_install VALUES (1, ?)", uuid.NewString())
		for metric, value := range counts {
			if value > 0 {
				tx.Exec(`INSERT INTO db_usage_daily(day,version,metric,total) VALUES(?,?,?,?)
					ON CONFLICT(day,version,metric) DO UPDATE SET total = total + excluded.total`, day, wavebase.TermoveVersion, metric, value)
			}
		}
		return nil
	})
}

func ClearUsage(ctx context.Context) error {
	// A failed first-open request must not be retried after opting out.
	_ = os.Remove(filepath.Join(wavebase.GetTermoveDataDir(), firstOpenFile))
	return wstore.WithTx(ctx, func(tx *wstore.TxWrap) error {
		tx.Exec("DELETE FROM db_usage_daily")
		tx.Exec("DELETE FROM db_usage_install")
		return nil
	})
}

func SendUsage(ctx context.Context) error {
	if wavebase.IsDevMode() || !IsTelemetryEnabled() || GetTosAgreedTs() == 0 {
		return nil
	}
	points, err := wstore.WithTxRtn(ctx, func(tx *wstore.TxWrap) ([]usagePoint, error) {
		tx.Exec("DELETE FROM db_usage_daily WHERE day < ?", time.Now().UTC().AddDate(0, 0, -7).Format(time.DateOnly))
		var points []usagePoint
		tx.Select(&points, `SELECT id AS install,day,version,metric,total AS value FROM db_usage_daily,db_usage_install WHERE total > sent ORDER BY day`)
		return points, nil
	})
	if err != nil {
		return err
	}
	client := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for _, point := range points {
		if !IsTelemetryEnabled() {
			return nil
		}
		point.Platform = runtime.GOOS
		if point.Platform == "darwin" {
			point.Platform = "macos"
		}
		point.Edition = "desktop"
		body, err := json.Marshal(point)
		if err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://termove.nanmingtech.com/api/usage", bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusNoContent {
			return fmt.Errorf("usage endpoint HTTP %d", resp.StatusCode)
		}
		err = wstore.WithTx(ctx, func(tx *wstore.TxWrap) error {
			tx.Exec(`UPDATE db_usage_daily SET sent = MAX(sent,?) WHERE day=? AND version=? AND metric=?
				AND EXISTS(SELECT 1 FROM db_usage_install WHERE id=?)`, point.Value, point.Day, point.Version, point.Metric, point.Install)
			return nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}
