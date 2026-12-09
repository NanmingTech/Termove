// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package tsgen

import (
	"bytes"
	"fmt"
	"reflect"
	"strconv"

	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/aiusechat/uctypes"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/baseds"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/blockcontroller"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/userinput"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/waveobj"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wconfig"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wps"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wshrpc"
)

var waveEventRType = reflect.TypeOf(wps.TermoveEvent{})

var TermoveEventDataTypes = map[string]reflect.Type{
	wps.Event_BlockClose:            reflect.TypeOf(""),
	wps.Event_ConnChange:            reflect.TypeOf(wshrpc.ConnStatus{}),
	wps.Event_SysInfo:               reflect.TypeOf(wshrpc.TimeSeriesData{}),
	wps.Event_ControllerStatus:      reflect.TypeOf((*blockcontroller.BlockControllerRuntimeStatus)(nil)),
	wps.Event_BuilderStatus:         reflect.TypeOf(wshrpc.BuilderStatusData{}),
	wps.Event_BuilderOutput:         reflect.TypeOf(map[string]any{}),
	wps.Event_TermoveObjUpdate:       reflect.TypeOf(waveobj.TermoveObjUpdate{}),
	wps.Event_BlockFile:             reflect.TypeOf((*wps.WSFileEventData)(nil)),
	wps.Event_Config:                reflect.TypeOf(wconfig.WatcherUpdate{}),
	wps.Event_UserInput:             reflect.TypeOf((*userinput.UserInputRequest)(nil)),
	wps.Event_RouteDown:             nil,
	wps.Event_RouteUp:               nil,
	wps.Event_WorkspaceUpdate:       nil,
	wps.Event_TermoveAIRateLimit:     reflect.TypeOf((*uctypes.RateLimitInfo)(nil)),
	wps.Event_TermoveAppAppGoUpdated: nil,
	wps.Event_TsunamiUpdateMeta:     reflect.TypeOf(wshrpc.AppMeta{}),
	wps.Event_AIModeConfig:          reflect.TypeOf(wconfig.AIModeConfigUpdate{}),
	wps.Event_BlockJobStatus:        reflect.TypeOf(wshrpc.BlockJobStatusData{}),
	wps.Event_Badge:                 reflect.TypeOf(baseds.BadgeEvent{}),
	wps.Event_WshInstallProgress:    reflect.TypeOf(wps.WshInstallProgressData{}),
}

func getTermoveEventDataTSType(eventName string, tsTypesMap map[reflect.Type]string) string {
	rtype, found := TermoveEventDataTypes[eventName]
	if !found {
		return "any"
	}
	if rtype == nil {
		return "null"
	}
	tsType, _ := TypeToTSType(rtype, tsTypesMap)
	if tsType == "" {
		return "any"
	}
	return tsType
}

func GenerateTermoveEventTypes(tsTypesMap map[reflect.Type]string) string {
	for _, rtype := range TermoveEventDataTypes {
		GenerateTSType(rtype, tsTypesMap)
	}
	// suppress default struct generation, this type is custom generated
	tsTypesMap[waveEventRType] = ""

	var buf bytes.Buffer
	buf.WriteString("// wps.TermoveEvent\n")
	buf.WriteString("type TermoveEventName =\n")
	for _, eventName := range wps.AllEvents {
		buf.WriteString(fmt.Sprintf("    | %s\n", strconv.Quote(eventName)))
	}
	buf.WriteString(";\n\n")
	buf.WriteString("type TermoveEvent = {\n")
	buf.WriteString("    event: TermoveEventName;\n")
	buf.WriteString("    scopes?: string[];\n")
	buf.WriteString("    sender?: string;\n")
	buf.WriteString("    persist?: number;\n")
	buf.WriteString("    data?: unknown;\n")
	buf.WriteString("} & (\n")
	for idx, eventName := range wps.AllEvents {
		if idx > 0 {
			buf.WriteString(" |\n")
		}
		buf.WriteString(fmt.Sprintf("    { event: %s; data?: %s; }", strconv.Quote(eventName), getTermoveEventDataTSType(eventName, tsTypesMap)))
	}
	buf.WriteString("\n);\n")
	return buf.String()
}
