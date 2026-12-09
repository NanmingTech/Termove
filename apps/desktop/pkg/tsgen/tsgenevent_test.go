// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package tsgen

import (
	"reflect"
	"strings"
	"testing"

	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wps"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wshrpc"
)

func TestGenerateTermoveEventTypes(t *testing.T) {
	tsTypesMap := make(map[reflect.Type]string)
	termoveEventTypeDecl := GenerateTermoveEventTypes(tsTypesMap)

	if !strings.Contains(termoveEventTypeDecl, "type TermoveEventName =\n") ||
		!strings.Contains(termoveEventTypeDecl, `    | "blockclose"`) {
		t.Fatalf("expected TermoveEventName declaration, got:\n%s", termoveEventTypeDecl)
	}
	if !strings.Contains(termoveEventTypeDecl, `{ event: "block:jobstatus"; data?: BlockJobStatusData; }`) {
		t.Fatalf("expected typed block:jobstatus event, got:\n%s", termoveEventTypeDecl)
	}
	if !strings.Contains(termoveEventTypeDecl, `{ event: "route:up"; data?: null; }`) {
		t.Fatalf("expected null for known no-data event, got:\n%s", termoveEventTypeDecl)
	}
	if got := getTermoveEventDataTSType("unmapped:event", tsTypesMap); got != "any" {
		t.Fatalf("expected any for unmapped event fallback, got: %q", got)
	}
	if _, found := tsTypesMap[reflect.TypeOf(wps.TermoveEvent{})]; !found {
		t.Fatalf("expected TermoveEvent type to be seeded in tsTypesMap")
	}
	if _, found := tsTypesMap[reflect.TypeOf(wshrpc.BlockJobStatusData{})]; !found {
		t.Fatalf("expected mapped data types to be generated into tsTypesMap")
	}
}
