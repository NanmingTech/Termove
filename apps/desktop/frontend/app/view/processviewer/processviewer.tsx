// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Tooltip } from "@/app/element/tooltip";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { uiText, useIsUiChinese } from "@/app/store/ui-language";
import { isMacOS } from "@/util/platformutil";
import * as jotai from "jotai";
import * as React from "react";
import {
    fmtCpu,
    fmtLoad,
    fmtMem,
    ProcessViewerViewModel,
    RowHeight,
    type SortCol,
} from "./processviewer-model";

export { ProcessViewerViewModel };

// ---- column definitions ----

type ColDef = {
    key: SortCol;
    label: string;
    labelZh: string;
    tooltip?: string;
    tooltipZh?: string;
    width: string;
    align?: "right";
    hideOnPlatform?: string[];
};

const Columns: ColDef[] = [
    { key: "pid", label: "PID", labelZh: "PID", width: "70px", align: "right" },
    { key: "command", label: "Command", labelZh: "命令", width: "minmax(120px, 4fr)" },
    { key: "status", label: "Status", labelZh: "状态", width: "75px", hideOnPlatform: ["windows", "darwin"] },
    { key: "user", label: "User", labelZh: "用户", width: "80px", hideOnPlatform: ["windows"] },
    {
        key: "threads",
        label: "NT",
        labelZh: "线程",
        tooltip: "Num Threads",
        tooltipZh: "线程数",
        width: "40px",
        align: "right",
        hideOnPlatform: ["windows"],
    },
    { key: "cpu", label: "CPU%", labelZh: "CPU%", width: "70px", align: "right" },
    { key: "mem", label: "Memory", labelZh: "内存", width: "90px", align: "right" },
];

function getColumns(platform: string): ColDef[] {
    return Columns.filter((c) => !c.hideOnPlatform?.includes(platform));
}

function getGridTemplate(platform: string): string {
    return getColumns(platform)
        .map((c) => c.width)
        .join(" ");
}

// ---- components ----

const SortIndicator = React.memo(function SortIndicator({ active, desc }: { active: boolean; desc: boolean }) {
    if (!active) return null;
    return <span className="ml-1 text-[10px]">{desc ? "↓" : "↑"}</span>;
});
SortIndicator.displayName = "SortIndicator";

const StatusIndicator = React.memo(function StatusIndicator({ model }: { model: ProcessViewerViewModel }) {
    const isChinese = useIsUiChinese();
    const paused = jotai.useAtomValue(model.pausedAtom);
    const error = jotai.useAtomValue(model.errorAtom);
    const lastSuccess = jotai.useAtomValue(model.lastSuccessAtom);
    const [now, setNow] = React.useState(() => Date.now());

    React.useEffect(() => {
        if (paused) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [paused]);

    if (paused) {
        const tooltipContent = (
            <div className="flex flex-col gap-0.5">
                <span>{isChinese ? "已暂停" : "Paused"}</span>
                <span className="text-muted">{isChinese ? "点击恢复刷新" : "Click to resume"}</span>
            </div>
        );
        return (
            <Tooltip content={tooltipContent} placement="bottom">
                <div
                    className="flex items-center justify-center w-4 h-4 cursor-pointer text-warning hover:opacity-80 transition-opacity"
                    onClick={() => model.setPaused(false)}
                >
                    <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5">
                        <rect x="2" y="2" width="4" height="12" rx="1" />
                        <rect x="10" y="2" width="4" height="12" rx="1" />
                    </svg>
                </div>
            </Tooltip>
        );
    }

    const stalled = lastSuccess > 0 && now - lastSuccess > 5000;
    const circleColor = error != null ? "text-error" : stalled ? "text-warning" : "text-success";
    const statusLabel =
        error != null
            ? isChinese
                ? "错误"
                : "Error"
            : stalled
              ? isChinese
                  ? "响应停滞"
                  : "Stalled"
              : isChinese
                ? "实时刷新中"
                : "Updating";
    const tooltipContent = (
        <div className="flex flex-col gap-0.5">
            <span>{statusLabel}</span>
            <span className="text-muted">{isChinese ? "点击暂停刷新" : "Click to pause"}</span>
        </div>
    );

    return (
        <Tooltip content={tooltipContent} placement="bottom">
            <div
                className={`flex items-center justify-center w-4 h-4 cursor-pointer ${circleColor} hover:opacity-80 transition-opacity`}
                onClick={() => model.setPaused(true)}
            >
                <svg viewBox="0 0 16 16" fill="currentColor" className="w-3 h-3">
                    <circle cx="8" cy="8" r="6" />
                </svg>
            </div>
        </Tooltip>
    );
});
StatusIndicator.displayName = "StatusIndicator";

const TableHeader = React.memo(function TableHeader({
    model,
    sortBy,
    sortDesc,
    platform,
}: {
    model: ProcessViewerViewModel;
    sortBy: SortCol;
    sortDesc: boolean;
    platform: string;
}) {
    const isChinese = useIsUiChinese();
    const cols = getColumns(platform);
    const gridTemplate = getGridTemplate(platform);
    return (
        <div
            className="grid w-full shrink-0 border-b border-white/10 bg-panel text-xs text-secondary font-medium select-none"
            style={{ gridTemplateColumns: gridTemplate }}
        >
            {cols.map((col) => {
                const tooltip = isChinese ? col.tooltipZh ?? col.tooltip : col.tooltip;
                return (
                    <Tooltip
                        key={col.key}
                        content={tooltip}
                        disable={!tooltip}
                        divClassName={`px-2 py-1 cursor-pointer hover:text-primary hover:bg-white/5 transition-colors truncate flex items-center${col.align === "right" ? " justify-end" : ""}`}
                        divOnClick={() => model.setSort(col.key)}
                    >
                        <span className="truncate">{isChinese ? col.labelZh : col.label}</span>
                        <SortIndicator active={sortBy === col.key} desc={sortDesc} />
                    </Tooltip>
                );
            })}
        </div>
    );
});
TableHeader.displayName = "TableHeader";

const ProcessRow = React.memo(function ProcessRow({
    proc,
    hasCpu,
    platform,
    selected,
    onSelect,
    onContextMenu,
}: {
    proc: ProcessInfo;
    hasCpu: boolean;
    platform: string;
    selected: boolean;
    onSelect: (pid: number) => void;
    onContextMenu: (pid: number, e: React.MouseEvent) => void;
}) {
    const isChinese = useIsUiChinese();
    const cols = getColumns(platform);
    const visibleKeys = new Set(cols.map((c) => c.key));
    const gridTemplate = getGridTemplate(platform);
    if (proc.gone) {
        return (
            <div
                className={`grid w-full text-xs transition-colors cursor-pointer ${selected ? "bg-accentbg" : "hover:bg-white/5"}`}
                style={{ gridTemplateColumns: gridTemplate, height: RowHeight }}
                onClick={() => onSelect(proc.pid)}
                onContextMenu={(e) => onContextMenu(proc.pid, e)}
            >
                <div className="px-2 flex items-center truncate justify-end text-secondary font-mono text-[11px]">
                    {proc.pid}
                </div>
                <div className="px-2 flex items-center truncate text-muted italic">
                    {isChinese ? "（已退出）" : "(gone)"}
                </div>
                {visibleKeys.has("status") && <div className="px-2 flex items-center truncate" />}
                {visibleKeys.has("user") && <div className="px-2 flex items-center truncate" />}
                {visibleKeys.has("threads") && <div className="px-2 flex items-center truncate" />}
                <div className="px-2 flex items-center truncate" />
                <div className="px-2 flex items-center truncate" />
            </div>
        );
    }
    return (
        <div
            className={`grid w-full text-xs transition-colors cursor-pointer ${selected ? "bg-accentbg" : "hover:bg-white/5"}`}
            style={{ gridTemplateColumns: gridTemplate, height: RowHeight }}
            onClick={() => onSelect(proc.pid)}
            onContextMenu={(e) => onContextMenu(proc.pid, e)}
        >
            <div className="px-2 flex items-center truncate justify-end text-secondary font-mono text-[11px]">
                {proc.pid}
            </div>
            <div className="px-2 flex items-center truncate">{proc.command}</div>
            {visibleKeys.has("status") && (
                <div className="px-2 flex items-center truncate text-secondary text-[11px]">{proc.status}</div>
            )}
            {visibleKeys.has("user") && (
                <div className="px-2 flex items-center truncate text-secondary">{proc.user}</div>
            )}
            {visibleKeys.has("threads") && (
                <div className="px-2 flex items-center truncate justify-end text-secondary font-mono text-[11px]">
                    {proc.numthreads === -1 ? "-" : proc.numthreads >= 1 ? proc.numthreads : ""}
                </div>
            )}
            <div className="px-2 flex items-center truncate justify-end font-mono text-[11px] whitespace-pre">
                {hasCpu ? fmtCpu(proc.cpu) : ""}
            </div>
            <div className="px-2 flex items-center truncate justify-end font-mono text-[11px]">{fmtMem(proc.mem)}</div>
        </div>
    );
});
ProcessRow.displayName = "ProcessRow";

const ActionStatusBar = React.memo(function ActionStatusBar({ model }: { model: ProcessViewerViewModel }) {
    const isChinese = useIsUiChinese();
    const actionStatus = jotai.useAtomValue(model.actionStatusAtom);
    if (actionStatus == null) return null;

    return (
        <div
            className={`shrink-0 flex items-center px-3 py-1 text-xs border-t border-white/10 ${actionStatus.isError ? "text-error" : "text-secondary"}`}
        >
            <span className="flex-1 truncate">
                {actionStatus.isError
                    ? `${isChinese ? "错误：" : "Error: "}${actionStatus.message}`
                    : actionStatus.message}
            </span>
            {actionStatus.isError && (
                <button
                    className="ml-2 shrink-0 flex items-center justify-center w-4 h-4 rounded hover:bg-white/10 transition-colors cursor-pointer text-secondary hover:text-primary"
                    onClick={() => model.clearActionStatus()}
                >
                    <i className="fa-sharp fa-solid fa-xmark text-[10px]" />
                </button>
            )}
        </div>
    );
});
ActionStatusBar.displayName = "ActionStatusBar";

type StatusBarProps = {
    model: ProcessViewerViewModel;
    data: ProcessListResponse;
    loading: boolean;
    error: string;
    wide: boolean;
};

const StatusBar = React.memo(function StatusBar({ model, data, loading, error, wide }: StatusBarProps) {
    const isChinese = useIsUiChinese();
    const searchOpen = jotai.useAtomValue(model.searchOpenAtom);
    const totalCount = data?.totalcount ?? 0;
    const filteredCount = data?.filteredcount ?? 0;
    const summary = data?.summary;
    const memUsedFmt = summary?.memused != null ? fmtMem(summary.memused) : null;
    const memTotalFmt = summary?.memtotal != null ? fmtMem(summary.memtotal) : null;
    const cpuPct =
        summary?.cpusum != null && summary?.numcpu != null && summary.numcpu > 0
            ? (summary.cpusum / summary.numcpu).toFixed(1).padStart(6, " ")
            : null;

    const procCountValue =
        totalCount > 0
            ? filteredCount < totalCount
                ? `${filteredCount}/${totalCount}`
                : String(totalCount).padStart(5, " ")
            : loading
              ? "…"
              : error
                ? isChinese
                    ? "错误"
                    : "Err"
                : "";

    const hasSummaryLoad = summary != null && summary.load1 != null;
    const hasSummaryMem = summary != null && memUsedFmt != null;
    const hasSummaryCpu = summary != null && cpuPct != null;

    const searchTooltip = isMacOS()
        ? isChinese
            ? "搜索进程 (Cmd-F)"
            : "Search (Cmd-F)"
        : isChinese
          ? "搜索进程 (Alt-F)"
          : "Search (Alt-F)";

    if (wide) {
        return (
            <div className="shrink-0 text-xs text-secondary border-b border-white/10 bg-panel flex items-center gap-2 px-2 py-1">
                <div className="shrink-0 flex items-center">
                    <StatusIndicator model={model} />
                </div>
                {hasSummaryLoad && (
                    <span className="shrink-0 whitespace-pre">
                        {isChinese ? "负载 " : "Load "}
                        <span className="font-mono text-[11px]">
                            {fmtLoad(summary.load1)} {fmtLoad(summary.load5)} {fmtLoad(summary.load15)}
                        </span>
                    </span>
                )}
                {hasSummaryMem && (
                    <>
                        <div className="w-px self-stretch bg-white/10 shrink-0" />
                        <span className="shrink-0 whitespace-pre">
                            {isChinese ? "内存 " : "Mem "}
                            <span className="font-mono text-[11px]">
                                {memUsedFmt} / {memTotalFmt}
                            </span>
                        </span>
                    </>
                )}
                {hasSummaryCpu && (
                    <>
                        <div className="w-px self-stretch bg-white/10 shrink-0" />
                        <Tooltip
                            content={
                                isChinese
                                    ? `单核 100% · 共 ${summary.numcpu} 核 = 上限 ${summary.numcpu * 100}%`
                                    : `100% per core · ${summary.numcpu} ${summary.numcpu === 1 ? "core" : "cores"} = ${summary.numcpu * 100}% max`
                            }
                            placement="bottom"
                        >
                            <span className="shrink-0 cursor-default whitespace-pre">
                                CPU<span className="font-mono text-[11px]">x{summary.numcpu}</span>{" "}
                                <span className="font-mono text-[11px]">{cpuPct}%</span>
                            </span>
                        </Tooltip>
                    </>
                )}
                <span className="ml-auto whitespace-pre">
                    {isChinese ? "进程数 " : "Procs "}
                    <span className="font-mono text-[11px]">{procCountValue}</span>
                </span>
                <Tooltip content={searchTooltip} placement="bottom">
                    <button
                        className={`shrink-0 flex items-center justify-center w-4 h-4 rounded hover:bg-white/10 transition-colors cursor-pointer hover:text-primary ${searchOpen ? "text-primary" : "text-secondary"}`}
                        onClick={() => (searchOpen ? model.closeSearch() : model.openSearch())}
                    >
                        <i className="fa-sharp fa-solid fa-magnifying-glass text-[10px]" />
                    </button>
                </Tooltip>
            </div>
        );
    }

    return (
        <div className="shrink-0 text-xs text-secondary border-b border-white/10 bg-panel flex items-center px-2 py-1">
            <div className="shrink-0 flex items-center mr-1">
                <StatusIndicator model={model} />
            </div>
            <div className="flex-1 max-w-3" />
            <div className="flex flex-row flex-1 min-w-0 items-center">
                {hasSummaryLoad && (
                    <div className="flex flex-col shrink-0 w-[100px] mr-1">
                        <div>{isChinese ? "负载" : "Load"}</div>
                        <div className="font-mono text-[11px] whitespace-pre">
                            {fmtLoad(summary.load1)} {fmtLoad(summary.load5)} {fmtLoad(summary.load15)}
                        </div>
                    </div>
                )}
                {hasSummaryLoad && <div className="flex-1 max-w-3" />}
                {hasSummaryMem && (
                    <div className="flex flex-col shrink-0 w-[95px] mr-1">
                        <div>{isChinese ? "内存" : "Mem"}</div>
                        <div className="font-mono text-[11px] whitespace-pre">
                            {memUsedFmt} / {memTotalFmt}
                        </div>
                    </div>
                )}
                {hasSummaryMem && <div className="flex-1 max-w-3" />}
                {hasSummaryCpu && (
                    <div className="flex flex-col shrink-0 w-[55px] mr-1">
                        <Tooltip
                            content={
                                isChinese
                                    ? `单核 100% · 共 ${summary.numcpu} 核 = 上限 ${summary.numcpu * 100}%`
                                    : `100% per core · ${summary.numcpu} ${summary.numcpu === 1 ? "core" : "cores"} = ${summary.numcpu * 100}% max`
                            }
                            placement="bottom"
                        >
                            <div className="cursor-default">
                                CPU<span className="font-mono text-[11px]">x{summary.numcpu}</span>
                            </div>
                        </Tooltip>
                        <div className="font-mono text-[11px] whitespace-pre">{cpuPct}%</div>
                    </div>
                )}
                {hasSummaryCpu && <div className="flex-1 max-w-3" />}
                <div className="flex-1" />
                <div className="flex flex-col w-[42px] shrink-0">
                    <div>{isChinese ? "进程" : "Procs"}</div>
                    <div className="font-mono text-[11px] whitespace-pre">{procCountValue}</div>
                </div>
                <Tooltip content={searchTooltip} placement="bottom">
                    <button
                        className={`shrink-0 ml-1 flex items-center justify-center w-4 h-4 rounded hover:bg-white/10 transition-colors cursor-pointer hover:text-primary ${searchOpen ? "text-primary" : "text-secondary"}`}
                        onClick={() => (searchOpen ? model.closeSearch() : model.openSearch())}
                    >
                        <i className="fa-sharp fa-solid fa-magnifying-glass text-[10px]" />
                    </button>
                </Tooltip>
            </div>
        </div>
    );
});
StatusBar.displayName = "StatusBar";

const SearchBar = React.memo(function SearchBar({ model }: { model: ProcessViewerViewModel }) {
    const isChinese = useIsUiChinese();
    const searchOpen = jotai.useAtomValue(model.searchOpenAtom);
    const textSearch = jotai.useAtomValue(model.textSearchAtom);
    const inputRef = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        if (searchOpen && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [searchOpen]);

    if (!searchOpen) return null;

    return (
        <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-b border-white/10 bg-panel">
            <input
                ref={inputRef}
                type="text"
                value={textSearch}
                placeholder={isChinese ? "筛选进程…" : "Filter processes…"}
                className="flex-1 bg-transparent text-xs text-primary placeholder-secondary outline-none min-w-0"
                onChange={(e) => model.setTextSearch(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        model.closeSearch();
                    }
                }}
            />
            <button
                className="shrink-0 flex items-center justify-center w-4 h-4 rounded hover:bg-white/10 transition-colors cursor-pointer text-secondary hover:text-primary"
                onClick={() => model.closeSearch()}
            >
                <i className="fa-sharp fa-solid fa-xmark text-[10px]" />
            </button>
        </div>
    );
});
SearchBar.displayName = "SearchBar";

export const ProcessViewerView: React.FC<ViewComponentProps<ProcessViewerViewModel>> = React.memo(
    function ProcessViewerView({ blockId: _blockId, blockRef: _blockRef, contentRef: _contentRef, model }) {
        const isChinese = useIsUiChinese();
        const data = jotai.useAtomValue(model.dataAtom);
        const sortBy = jotai.useAtomValue(model.sortByAtom);
        const sortDesc = jotai.useAtomValue(model.sortDescAtom);
        const loading = jotai.useAtomValue(model.loadingAtom);
        const error = jotai.useAtomValue(model.errorAtom);
        const [selectedPid, setSelectedPid] = jotai.useAtom(model.selectedPidAtom);
        const dataStart = jotai.useAtomValue(model.dataStartAtom);
        const connection = jotai.useAtomValue(model.connection);
        const connStatus = jotai.useAtomValue(model.connStatus);
        const bodyScrollRef = React.useRef<HTMLDivElement>(null);
        const containerRef = React.useRef<HTMLDivElement>(null);
        const [wide, setWide] = React.useState(false);

        const isFirstRender = React.useRef(true);
        React.useEffect(() => {
            if (isFirstRender.current) {
                isFirstRender.current = false;
                return;
            }
            model.forceRefreshOnConnectionChange();
        }, [connection]);

        const handleSelectPid = React.useCallback(
            (pid: number) => {
                setSelectedPid((cur) => (cur === pid ? null : pid));
            },
            [setSelectedPid]
        );

        const handleContextMenu = React.useCallback(
            (pid: number, e: React.MouseEvent) => {
                e.preventDefault();
                model.setPaused(true);
                setSelectedPid(pid);

                const platform = globalStore.get(model.dataAtom)?.platform ?? "";
                const isWindows = platform === "windows";

                const menu: ContextMenuItem[] = [
                    {
                        label: uiText("Copy PID", "复制 PID"),
                        click: () => navigator.clipboard.writeText(String(pid)),
                    },
                    { type: "separator" },
                ];

                if (!isWindows) {
                    menu.push({
                        label: uiText("Signal", "发送信号"),
                        type: "submenu",
                        submenu: [
                            { label: "SIGTERM", click: () => model.sendSignal(pid, "SIGTERM") },
                            { label: "SIGINT", click: () => model.sendSignal(pid, "SIGINT") },
                            { label: "SIGHUP", click: () => model.sendSignal(pid, "SIGHUP") },
                            { label: "SIGKILL", click: () => model.sendSignal(pid, "SIGKILL") },
                            { label: "SIGUSR1", click: () => model.sendSignal(pid, "SIGUSR1") },
                            { label: "SIGUSR2", click: () => model.sendSignal(pid, "SIGUSR2") },
                        ],
                    });
                }
                menu.push({ type: "separator" });
                menu.push({
                    label: uiText("End process…", "结束进程…"),
                    click: () => model.sendSignal(pid, "SIGTERM", true),
                });

                menu.push({ type: "separator" });
                menu.push(...model.getSettingsMenuItems());

                ContextMenuModel.getInstance().showContextMenu(menu, e);
            },
            [model, setSelectedPid]
        );

        const platform = data?.platform ?? "";
        const totalCount = data?.totalcount ?? 0;
        const filteredCount = data?.filteredcount ?? totalCount;
        const processes = data?.processes ?? [];
        const hasCpu = data?.hascpu ?? false;

        React.useEffect(() => {
            const el = containerRef.current;
            if (!el) return;
            const ro = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    model.setContainerHeight(entry.contentRect.height);
                    setWide(entry.contentRect.width >= 600);
                }
            });
            ro.observe(el);
            model.setContainerHeight(el.clientHeight);
            setWide(el.clientWidth >= 600);
            return () => ro.disconnect();
        }, [model]);

        const handleScroll = React.useCallback(() => {
            const el = bodyScrollRef.current;
            if (!el) return;
            model.setScrollTop(el.scrollTop);
        }, [model]);

        const totalHeight = filteredCount * RowHeight;
        const paddingTop = dataStart * RowHeight;

        return (
            <div className="flex flex-col w-full h-full overflow-hidden" ref={containerRef}>
                <StatusBar model={model} data={data} loading={loading} error={error} wide={wide} />
                <SearchBar model={model} />

                {/* error */}
                {error != null && <div className="px-3 py-2 text-xs text-error shrink-0">{error}</div>}

                {/* outer h-scroll wrapper */}
                <div className="flex-1 overflow-x-auto overflow-y-hidden">
                    {!connStatus?.connected ? (
                        <div className="flex items-center justify-center h-full text-secondary text-sm">
                            {isChinese ? "正在等待连接…" : "Waiting for connection…"}
                        </div>
                    ) : (
                        <div className="flex flex-col h-full min-w-full w-max">
                            <TableHeader model={model} sortBy={sortBy} sortDesc={sortDesc} platform={platform} />
                            <div
                                ref={bodyScrollRef}
                                className="flex-1 overflow-y-auto overflow-x-hidden w-full wide-scrollbar"
                                onScroll={handleScroll}
                            >
                                <div style={{ height: totalHeight, position: "relative" }}>
                                    <div style={{ position: "absolute", top: paddingTop, left: 0, right: 0 }}>
                                        {processes.map((proc) => (
                                            <ProcessRow
                                                key={proc.pid}
                                                proc={proc}
                                                hasCpu={hasCpu}
                                                platform={platform}
                                                selected={selectedPid === proc.pid}
                                                onSelect={handleSelectPid}
                                                onContextMenu={handleContextMenu}
                                            />
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
                <ActionStatusBar model={model} />
            </div>
        );
    }
);
ProcessViewerView.displayName = "ProcessViewerView";
