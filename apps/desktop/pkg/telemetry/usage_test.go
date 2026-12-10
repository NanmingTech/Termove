package telemetry

import (
	"github.com/NanmingTech/Termove/apps/desktop/pkg/telemetry/telemetrydata"
	"reflect"
	"testing"
)

func TestUsageCountsOnlyAllowlistedActions(t *testing.T) {
	for _, tc := range []struct{ event, view, conn, metric string }{
		{"action:createblock", "term", "", "terminal"}, {"action:createblock", "preview", "", "files"},
		{"action:openwaveai", "", "", "ai"}, {"conn:connect", "", "ssh", "ssh"},
		{"conn:connect", "", "someone@host", ""}, {"action:createblock", "custom-private", "", ""},
	} {
		event := &telemetrydata.TEvent{Event: tc.event, Props: telemetrydata.TEventProps{BlockView: tc.view, ConnType: tc.conn, TermoveAIChatId: "private"}}
		var want map[string]int
		if tc.metric != "" {
			want = map[string]int{tc.metric: 1}
		}
		if got := usageCounts(event); !reflect.DeepEqual(got, want) {
			t.Fatalf("%s: %v", tc.event, got)
		}
	}
}
