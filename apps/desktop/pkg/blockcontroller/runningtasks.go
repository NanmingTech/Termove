// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/jobcontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/conncontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wstore"
	"github.com/shirou/gopsutil/v4/process"
)

const (
	TaskKind_LocalCommand      = "local-command"
	TaskKind_LocalShell        = "local-shell"
	TaskKind_RemoteShell       = "remote-shell"
	TaskKind_PersistentSession = "persistent-session"
	TaskKind_DurableSSH        = "durable-ssh"
)

const processSnapshotTimeout = 250 * time.Millisecond

var sharedSessionCmdRe = regexp.MustCompile(`session\s+--protocol\s+1\s+(attach|preview)\s+'([0-9a-fA-F-]{36})'`)

var ignoredShellChildNames = map[string]bool{
	"conhost.exe":     true,
	"openconsole.exe": true,
	"csrss.exe":       true,
	"wsh":             true,
	"wsh.exe":         true,
}

func isSharedSessionBlock(meta waveobj.MetaMapType) (bool, string, string) {
	if meta == nil {
		return false, "", ""
	}
	sessionId := strings.TrimSpace(meta.GetString("session:id", ""))
	if sessionId == "" {
		sessionId = strings.TrimSpace(meta.GetString("session:relayattach", ""))
	}
	sessionName := strings.TrimSpace(meta.GetString("session:name", ""))
	if meta.GetBool("session:shared", false) || sessionId != "" {
		return true, sessionId, sessionName
	}
	cmd := meta.GetString(waveobj.MetaKey_Cmd, "")
	if m := sharedSessionCmdRe.FindStringSubmatch(cmd); len(m) == 3 {
		return true, m[2], sessionName
	}
	return false, "", ""
}

var safeProgramBaseRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]{0,47}$`)

// sanitizeProgramName extracts only the safe executable base name and strips all
// arguments, environment assignments, variables, flags, and secrets.
func sanitizeProgramName(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	fields := strings.Fields(trimmed)
	for _, token := range fields {
		clean := strings.Trim(token, `"'&`)
		if clean == "" {
			continue
		}
		// Reject variables ($p, $env:...), flags (--token=...), assignments (KEY=VAL), or subshell punctuation.
		if strings.HasPrefix(clean, "$") || strings.HasPrefix(clean, "-") || strings.HasPrefix(clean, "(") || strings.HasPrefix(clean, "{") || strings.HasPrefix(clean, "@") || strings.HasPrefix(clean, "%") {
			return ""
		}
		if strings.Contains(clean, "=") && !strings.HasPrefix(clean, "/") && !strings.Contains(clean, `\`) {
			continue
		}
		lower := strings.ToLower(clean)
		if lower == "env" || lower == "sudo" || lower == "nohup" || lower == "time" {
			continue
		}
		if lower == "export" || lower == "set" || lower == "set-variable" {
			return ""
		}
		base := clean
		if idx := strings.LastIndexAny(base, `/\`); idx >= 0 {
			base = base[idx+1:]
		}
		base = strings.TrimSpace(filepath.Base(base))
		if !safeProgramBaseRe.MatchString(base) {
			return ""
		}
		return base
	}
	return ""
}

type procSnapshotNode struct {
	pid      int32
	rawName  string
	safeName string
}

var (
	runningTasksFindTabForBlock = wstore.DBFindTabForBlockId
	runningTasksGetTab          = wstore.DBGet[*waveobj.Tab]
	runningTasksGetWorkspace    = wstore.DBGet[*waveobj.Workspace]
	runningTasksGetBlock        = wstore.DBGet[*waveobj.Block]
	runningTasksGetRTInfo       = wstore.GetRTInfo
	runningTasksGetController   = getController
	runningTasksGetAllCtrls     = getAllControllers
	runningTasksProcSnapshot    = buildProcessChildrenSnapshot
)

func buildProcessChildrenSnapshot(ctx context.Context) (map[int32][]procSnapshotNode, bool) {
	probeCtx, cancel := context.WithTimeout(ctx, processSnapshotTimeout)
	defer cancel()
	type snapRes struct {
		tree map[int32][]procSnapshotNode
		ok   bool
	}
	ch := make(chan snapRes, 1)
	go func() {
		procs, err := process.ProcessesWithContext(probeCtx)
		if err != nil {
			ch <- snapRes{nil, false}
			return
		}
		tree := make(map[int32][]procSnapshotNode, len(procs))
		for _, p := range procs {
			if probeCtx.Err() != nil {
				ch <- snapRes{nil, false}
				return
			}
			ppid, err := p.PpidWithContext(probeCtx)
			if err != nil || ppid <= 0 {
				continue
			}
			name, _ := p.NameWithContext(probeCtx)
			trimmedName := strings.TrimSpace(name)
			tree[ppid] = append(tree[ppid], procSnapshotNode{
				pid:      p.Pid,
				rawName:  trimmedName,
				safeName: sanitizeProgramName(trimmedName),
			})
		}
		ch <- snapRes{tree, true}
	}()
	select {
	case res := <-ch:
		return res.tree, res.ok
	case <-probeCtx.Done():
		return nil, false
	}
}

// findActiveChildProgramsFromSnapshot decouples detecting any non-ignored child process
// from extracting safe ASCII executable display names, so non-ASCII (e.g. Chinese) or
// unreadable process names still trigger task protection with a generic label.
func findActiveChildProgramsFromSnapshot(tree map[int32][]procSnapshotNode, rootPid int) (bool, string) {
	if rootPid <= 0 || tree == nil {
		return false, ""
	}
	queue := []int32{int32(rootPid)}
	visited := map[int32]bool{int32(rootPid): true}
	seenNames := make(map[string]bool)
	var found []string
	hasActive := false
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		for _, child := range tree[cur] {
			if visited[child.pid] {
				continue
			}
			visited[child.pid] = true
			lowerRaw := strings.ToLower(strings.TrimSpace(child.rawName))
			if !ignoredShellChildNames[lowerRaw] {
				hasActive = true
				if len(found) < 3 {
					lowerSafe := strings.ToLower(strings.TrimSpace(child.safeName))
					if lowerSafe != "" && !ignoredShellChildNames[lowerSafe] && !seenNames[lowerSafe] {
						seenNames[lowerSafe] = true
						found = append(found, child.safeName)
					}
				}
			}
			queue = append(queue, child.pid)
		}
	}
	if !hasActive {
		return false, ""
	}
	return true, strings.Join(found, ", ")
}

func collectTargetBlockIds(ctx context.Context, data wshrpc.CommandListRunningTasksData) (map[string]string, error) {
	result := make(map[string]string)
	if data.BlockId != "" {
		tabId, err := runningTasksFindTabForBlock(ctx, data.BlockId)
		if err != nil {
			return nil, fmt.Errorf("lookup tab for block %s: %w", data.BlockId, err)
		}
		result[data.BlockId] = tabId
		return result, nil
	}
	if data.TabId != "" {
		tab, err := runningTasksGetTab(ctx, data.TabId)
		if err != nil {
			return nil, fmt.Errorf("lookup tab %s: %w", data.TabId, err)
		}
		if tab == nil {
			return nil, fmt.Errorf("tab %s not found", data.TabId)
		}
		for _, bid := range tab.BlockIds {
			result[bid] = tab.OID
		}
		return result, nil
	}
	if data.WorkspaceId != "" {
		ws, err := runningTasksGetWorkspace(ctx, data.WorkspaceId)
		if err != nil {
			return nil, fmt.Errorf("lookup workspace %s: %w", data.WorkspaceId, err)
		}
		if ws == nil {
			return nil, fmt.Errorf("workspace %s not found", data.WorkspaceId)
		}
		for _, tid := range ws.TabIds {
			tab, tErr := runningTasksGetTab(ctx, tid)
			if tErr != nil {
				return nil, fmt.Errorf("lookup workspace tab %s: %w", tid, tErr)
			}
			if tab == nil {
				return nil, fmt.Errorf("workspace tab %s not found", tid)
			}
			for _, bid := range tab.BlockIds {
				result[bid] = tab.OID
			}
		}
		return result, nil
	}
	controllers := runningTasksGetAllCtrls()
	for bid := range controllers {
		tabId, err := runningTasksFindTabForBlock(ctx, bid)
		if err != nil {
			return nil, fmt.Errorf("lookup tab for controller block %s: %w", bid, err)
		}
		result[bid] = tabId
	}
	return result, nil
}

func InspectRunningTasks(ctx context.Context, data wshrpc.CommandListRunningTasksData) (*wshrpc.RunningTasksSummary, error) {
	blockTabs, err := collectTargetBlockIds(ctx, data)
	if err != nil {
		return nil, err
	}
	type candidate struct {
		blockId    string
		tabId      string
		controller Controller
		block      *waveobj.Block
		localPid   int
	}
	candidates := make([]candidate, 0, len(blockTabs))
	needProcSnapshot := false
	for blockId, tabId := range blockTabs {
		controller := runningTasksGetController(blockId)
		if controller == nil {
			continue
		}
		rtStatus := controller.GetRuntimeStatus()
		if rtStatus == nil || rtStatus.ShellProcStatus != Status_Running {
			continue
		}
		block, bErr := runningTasksGetBlock(ctx, blockId)
		if bErr != nil {
			return nil, fmt.Errorf("lookup block %s: %w", blockId, bErr)
		}
		if block == nil {
			return nil, fmt.Errorf("block %s not found", blockId)
		}
		if block.Meta.GetString(waveobj.MetaKey_View, "") != "term" {
			continue
		}
		localPid := 0
		if sc, ok := controller.(*ShellController); ok {
			localPid = sc.GetLocalPid()
			if localPid > 0 {
				needProcSnapshot = true
			}
		}
		candidates = append(candidates, candidate{
			blockId:    blockId,
			tabId:      tabId,
			controller: controller,
			block:      block,
			localPid:   localPid,
		})
	}

	var procTree map[int32][]procSnapshotNode
	procSnapshotOk := true
	if needProcSnapshot {
		procTree, procSnapshotOk = runningTasksProcSnapshot(ctx)
	}

	tasks := make([]wshrpc.RunningTaskItem, 0)
	for _, c := range candidates {
		blockId := c.blockId
		tabId := c.tabId
		block := c.block
		connName := block.Meta.GetString(waveobj.MetaKey_Connection, "")
		title := strings.TrimSpace(block.Meta.GetString(waveobj.MetaKey_FrameTitle, ""))
		isShared, sessionId, sessionName := isSharedSessionBlock(block.Meta)
		if isShared {
			tasks = append(tasks, wshrpc.RunningTaskItem{
				BlockId:       blockId,
				TabId:         tabId,
				Title:         title,
				Connection:    connName,
				Kind:          TaskKind_PersistentSession,
				WillTerminate: false,
				SessionId:     sessionId,
				SessionName:   sessionName,
			})
			continue
		}
		if jobcontroller.IsBlockIdTermDurable(blockId) {
			jobStatus, _ := jobcontroller.GetBlockJobStatus(ctx, blockId)
			if jobStatus != nil && jobStatus.Status == "connected" {
				tasks = append(tasks, wshrpc.RunningTaskItem{
					BlockId:       blockId,
					TabId:         tabId,
					Title:         title,
					Connection:    connName,
					Kind:          TaskKind_DurableSSH,
					WillTerminate: false,
				})
				continue
			}
		}
		rtInfo := runningTasksGetRTInfo(waveobj.MakeORef(waveobj.OType_Block, blockId))
		shellState := ""
		lastProgram := ""
		if rtInfo != nil {
			shellState = rtInfo.ShellState
			lastProgram = sanitizeProgramName(rtInfo.ShellLastCmd)
		}
		hasActiveChild := false
		activeProgram := ""
		if c.localPid > 0 && procSnapshotOk {
			hasActiveChild, activeProgram = findActiveChildProgramsFromSnapshot(procTree, c.localPid)
		}
		if activeProgram == "" && shellState == "running-command" {
			activeProgram = lastProgram
		}
		controllerType := block.Meta.GetString(waveobj.MetaKey_Controller, "")
		if controllerType == BlockController_Cmd && activeProgram == "" {
			activeProgram = sanitizeProgramName(block.Meta.GetString(waveobj.MetaKey_Cmd, ""))
		}
		// Fail safe if local child-process inspection timed out/failed without shell integration,
		// OR if a non-persistent remote shell has no local PID and no shell integration confirming an idle prompt.
		probeFallback := c.localPid > 0 && !procSnapshotOk && shellState == ""
		remoteConservativeFallback := !conncontroller.IsLocalConnName(connName) && c.localPid == 0 && shellState == ""
		if hasActiveChild || activeProgram != "" || shellState == "running-command" || controllerType == BlockController_Cmd || probeFallback || remoteConservativeFallback {
			kind := TaskKind_LocalCommand
			if !conncontroller.IsLocalConnName(connName) {
				kind = TaskKind_RemoteShell
			}
			tasks = append(tasks, wshrpc.RunningTaskItem{
				BlockId:       blockId,
				TabId:         tabId,
				Title:         title,
				Connection:    connName,
				Kind:          kind,
				Command:       activeProgram,
				WillTerminate: true,
			})
		}
	}
	return &wshrpc.RunningTasksSummary{Tasks: tasks}, nil
}
