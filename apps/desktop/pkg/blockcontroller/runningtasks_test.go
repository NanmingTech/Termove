// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
)

func TestIsSharedSessionBlock(t *testing.T) {
	sharedTrue := true
	ok, sid, sname := isSharedSessionBlock(waveobj.MetaMapType{
		"session:shared": sharedTrue,
		"session:id":     "11111111-2222-3333-4444-555555555555",
		"session:name":   "nightly-train",
	})
	if !ok || sid != "11111111-2222-3333-4444-555555555555" || sname != "nightly-train" {
		t.Fatalf("expected structured shared session metadata match, got ok=%v sid=%q sname=%q", ok, sid, sname)
	}

	ok, sid, _ = isSharedSessionBlock(waveobj.MetaMapType{
		waveobj.MetaKey_Cmd: `& 'C:\Users\demo\wsh.exe' session --protocol 1 attach 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' --takeover --device 'Termove desktop'`,
	})
	if !ok || sid != "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" {
		t.Fatalf("expected legacy cmd shared session match, got ok=%v sid=%q", ok, sid)
	}

	ok, sid, _ = isSharedSessionBlock(waveobj.MetaMapType{
		"session:relayattach": "99999999-8888-7777-6666-555555555555",
	})
	if !ok || sid != "99999999-8888-7777-6666-555555555555" {
		t.Fatalf("expected relay shared session match, got ok=%v sid=%q", ok, sid)
	}

	ok, _, _ = isSharedSessionBlock(waveobj.MetaMapType{
		waveobj.MetaKey_View:       "term",
		waveobj.MetaKey_Controller: "shell",
	})
	if ok {
		t.Fatalf("ordinary local shell must not be treated as shared session")
	}
}

func TestSanitizeProgramNameStripsSecretsAndArgs(t *testing.T) {
	cases := []struct {
		raw      string
		expected string
		secret   string
	}{
		{
			raw:      `API_TOKEN=supersecret123 curl -H "Authorization: Bearer tok_999" https://example.com`,
			expected: "curl",
			secret:   "supersecret123",
		},
		{
			raw:      `env PASSWORD=hunter2 /usr/bin/python3 train.py --key sk-live-secret`,
			expected: "python3",
			secret:   "hunter2",
		},
		{
			raw:      `& 'C:\Windows\System32\PING.EXE' -t 127.0.0.1`,
			expected: "PING.EXE",
			secret:   "127.0.0.1",
		},
		{
			raw:      `sudo --token=abc`,
			expected: "",
			secret:   "abc",
		},
		{
			raw:      `$p = Start-Process ping.exe -ArgumentList '-n','60','127.0.0.1'`,
			expected: "",
			secret:   "$p",
		},
		{
			raw:      `$env:SECRET_TOKEN = "sk-12345"`,
			expected: "",
			secret:   "SECRET_TOKEN",
		},
		{
			raw:      `export MY_SECRET=abc123`,
			expected: "",
			secret:   "MY_SECRET",
		},
	}
	for _, tc := range cases {
		got := sanitizeProgramName(tc.raw)
		if got != tc.expected {
			t.Fatalf("sanitizeProgramName(%q) = %q, want %q", tc.raw, got, tc.expected)
		}
		if tc.secret != "" && strings.Contains(got, tc.secret) {
			t.Fatalf("sanitizeProgramName leaked secret %q in %q", tc.secret, got)
		}
	}
}

func TestFindActiveChildProgramsFromSnapshot(t *testing.T) {
	tree := map[int32][]procSnapshotNode{
		100: {
			{pid: 101, rawName: "conhost.exe", safeName: "conhost.exe"},
			{pid: 102, rawName: "ping.exe", safeName: "ping.exe"},
		},
		102: {
			{pid: 103, rawName: "python.exe", safeName: "python.exe"},
		},
	}
	hasActive, got := findActiveChildProgramsFromSnapshot(tree, 100)
	if !hasActive || got != "ping.exe, python.exe" {
		t.Fatalf("expected hasActive=true 'ping.exe, python.exe', got hasActive=%v %q", hasActive, got)
	}

	// Chinese process name fails ASCII sanitizeProgramName but MUST still be detected as active with generic display!
	zhTree := map[int32][]procSnapshotNode{
		200: {
			{pid: 201, rawName: "conhost.exe", safeName: "conhost.exe"},
			{pid: 202, rawName: "数据迁移.exe", safeName: sanitizeProgramName("数据迁移.exe")},
		},
	}
	hasActive, got = findActiveChildProgramsFromSnapshot(zhTree, 200)
	if !hasActive || got != "" {
		t.Fatalf("expected Chinese child process to set hasActive=true and empty generic display, got hasActive=%v %q", hasActive, got)
	}

	// Failed/empty process name lookup MUST still be detected as active with generic display!
	emptyNameTree := map[int32][]procSnapshotNode{
		300: {
			{pid: 301, rawName: "", safeName: ""},
		},
	}
	hasActive, got = findActiveChildProgramsFromSnapshot(emptyNameTree, 300)
	if !hasActive || got != "" {
		t.Fatalf("expected unnamed child process to set hasActive=true and empty generic display, got hasActive=%v %q", hasActive, got)
	}

	// Only ignored helper children (conhost/wsh) -> idle (hasActive=false).
	ignoredOnlyTree := map[int32][]procSnapshotNode{
		400: {
			{pid: 401, rawName: "conhost.exe", safeName: "conhost.exe"},
			{pid: 402, rawName: "wsh.exe", safeName: "wsh.exe"},
		},
	}
	hasActive, got = findActiveChildProgramsFromSnapshot(ignoredOnlyTree, 400)
	if hasActive || got != "" {
		t.Fatalf("expected ignored-only children to be idle, got hasActive=%v %q", hasActive, got)
	}
}

type fakeRunningController struct {
	Controller
	status *BlockControllerRuntimeStatus
}

func (f *fakeRunningController) GetRuntimeStatus() *BlockControllerRuntimeStatus {
	return f.status
}

func TestInspectRunningTasksFailClosedOnDBErrorsAndRemoteUnknownState(t *testing.T) {
	origFindTab := runningTasksFindTabForBlock
	origGetTab := runningTasksGetTab
	origGetWs := runningTasksGetWorkspace
	origGetBlock := runningTasksGetBlock
	origGetRTInfo := runningTasksGetRTInfo
	origGetCtrl := runningTasksGetController
	origGetAllCtrls := runningTasksGetAllCtrls
	origSnap := runningTasksProcSnapshot
	defer func() {
		runningTasksFindTabForBlock = origFindTab
		runningTasksGetTab = origGetTab
		runningTasksGetWorkspace = origGetWs
		runningTasksGetBlock = origGetBlock
		runningTasksGetRTInfo = origGetRTInfo
		runningTasksGetController = origGetCtrl
		runningTasksGetAllCtrls = origGetAllCtrls
		runningTasksProcSnapshot = origSnap
	}()

	// 1. DB error in collectTargetBlockIds (workspace tab lookup fails) MUST return error (not silently treat as idle).
	runningTasksGetWorkspace = func(_ context.Context, _ string) (*waveobj.Workspace, error) {
		return &waveobj.Workspace{OID: "ws-1", TabIds: []string{"tab-1"}}, nil
	}
	runningTasksGetTab = func(_ context.Context, _ string) (*waveobj.Tab, error) {
		return nil, errors.New("sqlite busy")
	}
	if _, err := InspectRunningTasks(context.Background(), wshrpc.CommandListRunningTasksData{WorkspaceId: "ws-1"}); err == nil {
		t.Fatalf("expected InspectRunningTasks to propagate DB error when tab lookup fails")
	}

	// 2. DB error looking up a running block MUST return error (not continue/ignore).
	runningTasksFindTabForBlock = func(_ context.Context, _ string) (string, error) { return "tab-1", nil }
	runningTasksGetController = func(_ string) Controller {
		return &fakeRunningController{status: &BlockControllerRuntimeStatus{ShellProcStatus: Status_Running}}
	}
	runningTasksGetBlock = func(_ context.Context, _ string) (*waveobj.Block, error) {
		return nil, errors.New("block read failed")
	}
	if _, err := InspectRunningTasks(context.Background(), wshrpc.CommandListRunningTasksData{BlockId: "blk-err"}); err == nil {
		t.Fatalf("expected InspectRunningTasks to propagate DB error when block lookup fails")
	}

	// 3. Non-persistent remote SSH shell without shell integration (shellState == "", localPid == 0) -> conservatively protected!
	runningTasksGetBlock = func(_ context.Context, id string) (*waveobj.Block, error) {
		return &waveobj.Block{
			OID: id,
			Meta: waveobj.MetaMapType{
				waveobj.MetaKey_View:       "term",
				waveobj.MetaKey_Connection: "dev@remote.example",
				waveobj.MetaKey_Controller: BlockController_Shell,
			},
		}, nil
	}
	runningTasksGetRTInfo = func(_ waveobj.ORef) *waveobj.ObjRTInfo {
		return nil
	}
	summary, err := InspectRunningTasks(context.Background(), wshrpc.CommandListRunningTasksData{BlockId: "blk-remote-unknown"})
	if err != nil {
		t.Fatalf("unexpected error for remote shell check: %v", err)
	}
	if len(summary.Tasks) != 1 || summary.Tasks[0].Kind != TaskKind_RemoteShell || !summary.Tasks[0].WillTerminate {
		t.Fatalf("expected conservative protection for non-persistent remote shell without shell integration, got %+v", summary.Tasks)
	}

	// 4. Same non-persistent remote shell WITH shell integration reporting ready -> idle (not flagged).
	runningTasksGetRTInfo = func(_ waveobj.ORef) *waveobj.ObjRTInfo {
		return &waveobj.ObjRTInfo{ShellState: "ready"}
	}
	summary, err = InspectRunningTasks(context.Background(), wshrpc.CommandListRunningTasksData{BlockId: "blk-remote-ready"})
	if err != nil {
		t.Fatalf("unexpected error for ready remote shell check: %v", err)
	}
	if len(summary.Tasks) != 0 {
		t.Fatalf("expected ready remote shell to be idle, got %+v", summary.Tasks)
	}
}

func TestShouldPersistOutput(t *testing.T) {
	if !ShouldPersistOutput(waveobj.MetaMapType{}) {
		t.Fatalf("expected default persist output to be true")
	}
	if ShouldPersistOutput(waveobj.MetaMapType{"term:persistoutput": false}) {
		t.Fatalf("expected explicit block override false to disable disk persistence")
	}
	if !ShouldPersistOutput(waveobj.MetaMapType{"term:persistoutput": true}) {
		t.Fatalf("expected explicit block override true to enable disk persistence")
	}
}

func TestHandleAppendBlockFileNonPersistentSkipsFilestore(t *testing.T) {
	blockId := "volatile-test-block-1"
	resetVolatileOffset(blockId, wavebase.BlockFile_Term)
	if err := HandleAppendBlockFileWithPersistence(blockId, wavebase.BlockFile_Term, []byte("SECRET_TOKEN=12345"), false); err != nil {
		t.Fatalf("non-persistent append should succeed: %v", err)
	}
	next := nextVolatileOffset(blockId, wavebase.BlockFile_Term, 0)
	if next != int64(len("SECRET_TOKEN=12345")) {
		t.Fatalf("expected volatile offset %d, got %d", len("SECRET_TOKEN=12345"), next)
	}
}
