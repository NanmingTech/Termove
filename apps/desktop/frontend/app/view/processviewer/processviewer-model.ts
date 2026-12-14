// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import type { TabModel } from "@/app/store/tab-model";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { MetaKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import * as keyutil from "@/util/keyutil";
import { isBlank, makeConnRoute } from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";

const ProcessViewerView = React.lazy(() =>
    import("./processviewer").then((m) => ({ default: m.ProcessViewerView }))
) as unknown as ViewComponent;

export type ActionStatus = {
    pid: number;
    message: string;
    isError: boolean;
};

export type ProcessViewerEnv = TermoveEnvSubset<{
    rpc: {
        RemoteProcessListCommand: TermoveEnv["rpc"]["RemoteProcessListCommand"];
        RemoteProcessSignalCommand: TermoveEnv["rpc"]["RemoteProcessSignalCommand"];
    };
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
    getBlockMetaKeyAtom: MetaKeyAtomFnType<"connection">;
}>;

export type SortCol = "pid" | "command" | "user" | "cpu" | "mem" | "status" | "threads";

export const RowHeight = 24;
export const OverscanRows = 100;

function formatNumber4(n: number): string {
    if (n < 10) return n.toFixed(2);
    if (n < 100) return n.toFixed(1);
    return Math.floor(n).toString().padStart(4);
}

export function fmtMem(bytes: number): string {
    if (bytes == null) return "";
    if (bytes === -1) return "-";
    if (bytes < 1024) return formatNumber4(bytes) + "B";
    if (bytes < 1024 * 1024) return formatNumber4(bytes / 1024) + "K";
    if (bytes < 1024 * 1024 * 1024) return formatNumber4(bytes / 1024 / 1024) + "M";
    return formatNumber4(bytes / 1024 / 1024 / 1024) + "G";
}

export function fmtCpu(cpu: number): string {
    if (cpu == null) return "";
    if (cpu === -1) return "   -";
    if (cpu === 0) return " 0.0%";
    if (cpu < 0.005) return "~0.0%";
    if (cpu < 10) return cpu.toFixed(2) + "%";
    if (cpu < 100) return cpu.toFixed(1) + "%";
    if (cpu < 1000) return " " + Math.floor(cpu).toString() + "%";
    return Math.floor(cpu).toString() + "%";
}

export function fmtLoad(load: number): string {
    if (load == null) return "    ";
    return formatNumber4(load);
}

export class ProcessViewerViewModel implements ViewModel {
    viewType: string;
    blockId: string;
    env: ProcessViewerEnv;
    tabModel?: TabModel;

    viewIcon = jotai.atom<string>("microchip");
    viewName = jotai.atom<string>((get) => uiTextForGetter(get, "Processes", "进程"));
    manageConnection = jotai.atom<boolean>(true);
    filterOutNowsh = jotai.atom<boolean>(true);
    noPadding = jotai.atom<boolean>(true);

    dataAtom: jotai.PrimitiveAtom<ProcessListResponse>;
    dataStartAtom: jotai.PrimitiveAtom<number>;
    sortByAtom: jotai.PrimitiveAtom<SortCol>;
    sortDescAtom: jotai.PrimitiveAtom<boolean>;
    scrollTopAtom: jotai.PrimitiveAtom<number>;
    containerHeightAtom: jotai.PrimitiveAtom<number>;
    loadingAtom: jotai.PrimitiveAtom<boolean>;
    errorAtom: jotai.PrimitiveAtom<string>;
    lastSuccessAtom: jotai.PrimitiveAtom<number>;
    pausedAtom: jotai.PrimitiveAtom<boolean>;
    selectedPidAtom: jotai.PrimitiveAtom<number>;
    actionStatusAtom: jotai.PrimitiveAtom<ActionStatus>;
    textSearchAtom: jotai.PrimitiveAtom<string>;
    searchOpenAtom: jotai.PrimitiveAtom<boolean>;
    fetchIntervalAtom: jotai.PrimitiveAtom<number>;

    connection: jotai.Atom<string>;
    connStatus: jotai.Atom<ConnStatus>;

    disposed = false;
    private backgroundSuspended = false;
    private visibilityUnsub: (() => void) | null = null;
    private tabActiveUnsub: (() => void) | null = null;
    cancelPoll: (() => void) | null = null;
    fetchEpoch = 0;

    constructor({ blockId, tabModel, waveEnv }: ViewModelInitType) {
        this.viewType = "processviewer";
        this.blockId = blockId;
        this.tabModel = tabModel;
        this.env = waveEnv;

        this.dataAtom = jotai.atom<ProcessListResponse>(null) as jotai.PrimitiveAtom<ProcessListResponse>;
        this.dataStartAtom = jotai.atom<number>(0);
        this.sortByAtom = jotai.atom<SortCol>("cpu");
        this.sortDescAtom = jotai.atom<boolean>(true);
        this.scrollTopAtom = jotai.atom<number>(0);
        this.containerHeightAtom = jotai.atom<number>(0);
        this.loadingAtom = jotai.atom<boolean>(true);
        this.errorAtom = jotai.atom<string>(null) as jotai.PrimitiveAtom<string>;
        this.lastSuccessAtom = jotai.atom<number>(0) as jotai.PrimitiveAtom<number>;
        this.pausedAtom = jotai.atom<boolean>(false) as jotai.PrimitiveAtom<boolean>;
        this.selectedPidAtom = jotai.atom<number>(null) as jotai.PrimitiveAtom<number>;
        this.actionStatusAtom = jotai.atom<ActionStatus>(null) as jotai.PrimitiveAtom<ActionStatus>;
        this.textSearchAtom = jotai.atom<string>("") as jotai.PrimitiveAtom<string>;
        this.searchOpenAtom = jotai.atom<boolean>(false) as jotai.PrimitiveAtom<boolean>;
        this.fetchIntervalAtom = jotai.atom<number>(2000) as jotai.PrimitiveAtom<number>;

        this.connection = jotai.atom((get) => {
            const connValue = get(this.env.getBlockMetaKeyAtom(blockId, "connection"));
            if (isBlank(connValue)) {
                return "local";
            }
            return connValue;
        });
        this.connStatus = jotai.atom((get) => {
            const connName = get(this.env.getBlockMetaKeyAtom(blockId, "connection"));
            const connAtom = this.env.getConnStatusAtom(connName);
            return get(connAtom);
        });

        const evaluateVisibility = () => {
            if (this.disposed) {
                return;
            }
            const tabActive = this.tabModel?.isActiveAtom ? globalStore.get(this.tabModel.isActiveAtom) : true;
            const docVisible = typeof document === "undefined" ? true : document.visibilityState !== "hidden";
            const shouldSuspend = !tabActive || !docVisible;
            if (shouldSuspend === this.backgroundSuspended) {
                return;
            }
            this.backgroundSuspended = shouldSuspend;
            if (shouldSuspend) {
                this.cancelPoll?.();
                this.cancelPoll = null;
            } else if (globalStore.get(this.pausedAtom)) {
                this.startKeepAlive();
            } else {
                this.startPolling();
            }
        };

        if (this.tabModel?.isActiveAtom) {
            this.tabActiveUnsub = globalStore.sub(this.tabModel.isActiveAtom, evaluateVisibility);
        }
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", evaluateVisibility);
            this.visibilityUnsub = () => document.removeEventListener("visibilitychange", evaluateVisibility);
        }

        const initialTabActive = this.tabModel?.isActiveAtom ? globalStore.get(this.tabModel.isActiveAtom) : true;
        const initialDocVisible = typeof document === "undefined" ? true : document.visibilityState !== "hidden";
        this.backgroundSuspended = !initialTabActive || !initialDocVisible;
        if (!this.backgroundSuspended) {
            this.startPolling();
        }
    }

    get viewComponent(): ViewComponent {
        return ProcessViewerView;
    }

    async doOneFetch(lastPidOrder: boolean, cancelledFn?: () => boolean) {
        if (this.disposed || this.backgroundSuspended) return;
        const epoch = ++this.fetchEpoch;
        const sortBy = globalStore.get(this.sortByAtom);
        const sortDesc = globalStore.get(this.sortDescAtom);
        const scrollTop = globalStore.get(this.scrollTopAtom);
        const containerHeight = globalStore.get(this.containerHeightAtom);
        const conn = globalStore.get(this.connection);
        const textSearch = globalStore.get(this.textSearchAtom);
        const connStatus = globalStore.get(this.connStatus);

        if (!connStatus?.connected) {
            return;
        }
        const start = Math.max(0, Math.floor(scrollTop / RowHeight) - OverscanRows);
        const visibleRows = containerHeight > 0 ? Math.ceil(containerHeight / RowHeight) : 50;
        const limit = visibleRows + OverscanRows * 2;

        const route = makeConnRoute(conn);
        try {
            const resp = await this.env.rpc.RemoteProcessListCommand(
                TabRpcClient,
                {
                    widgetid: this.blockId,
                    sortby: sortBy,
                    sortdesc: sortDesc,
                    start,
                    limit,
                    textsearch: textSearch || undefined,
                    lastpidorder: lastPidOrder,
                },
                { route }
            );
            if (!this.disposed && !cancelledFn?.() && this.fetchEpoch === epoch) {
                globalStore.set(this.dataAtom, resp);
                globalStore.set(this.dataStartAtom, start);
                globalStore.set(this.loadingAtom, false);
                globalStore.set(this.errorAtom, null);
                globalStore.set(this.lastSuccessAtom, Date.now());
            }
        } catch (e) {
            if (!this.disposed && !cancelledFn?.() && this.fetchEpoch === epoch) {
                globalStore.set(this.loadingAtom, false);
                globalStore.set(this.errorAtom, String(e));
            }
        }
    }

    async doKeepAlive() {
        if (this.disposed || this.backgroundSuspended) return;
        const connStatus = globalStore.get(this.connStatus);
        if (!connStatus?.connected) {
            return;
        }
        const conn = globalStore.get(this.connection);
        const route = makeConnRoute(conn);
        try {
            await this.env.rpc.RemoteProcessListCommand(
                TabRpcClient,
                { widgetid: this.blockId, keepalive: true },
                { route }
            );
        } catch (_) {
            // keepalive failures are silent
        }
    }

    startPolling() {
        if (this.disposed || this.backgroundSuspended) {
            return;
        }
        let cancelled = false;
        this.cancelPoll = () => {
            cancelled = true;
        };

        const poll = async () => {
            while (!cancelled && !this.disposed && !this.backgroundSuspended) {
                await this.doOneFetch(false, () => cancelled);

                if (cancelled || this.disposed || this.backgroundSuspended) break;

                const interval = globalStore.get(this.fetchIntervalAtom);
                await new Promise<void>((resolve) => {
                    const timer = setTimeout(resolve, interval);
                    this.cancelPoll = () => {
                        clearTimeout(timer);
                        cancelled = true;
                        resolve();
                    };
                });

                if (!cancelled) {
                    this.cancelPoll = () => {
                        cancelled = true;
                    };
                }
            }
        };

        void poll();
    }

    startKeepAlive() {
        if (this.disposed || this.backgroundSuspended) {
            return;
        }
        let cancelled = false;
        this.cancelPoll = () => {
            cancelled = true;
        };

        const keepAliveLoop = async () => {
            while (!cancelled && !this.disposed && !this.backgroundSuspended) {
                await this.doKeepAlive();

                if (cancelled || this.disposed || this.backgroundSuspended) break;

                await new Promise<void>((resolve) => {
                    const timer = setTimeout(resolve, 10000);
                    this.cancelPoll = () => {
                        clearTimeout(timer);
                        cancelled = true;
                        resolve();
                    };
                });

                if (!cancelled) {
                    this.cancelPoll = () => {
                        cancelled = true;
                    };
                }
            }
        };

        void keepAliveLoop();
    }

    triggerRefresh() {
        if (this.cancelPoll) {
            this.cancelPoll();
        }
        this.cancelPoll = null;
        if (!this.backgroundSuspended && !globalStore.get(this.pausedAtom)) {
            this.startPolling();
        }
    }

    forceRefreshOnConnectionChange() {
        if (this.cancelPoll) {
            this.cancelPoll();
        }
        this.cancelPoll = null;
        globalStore.set(this.dataAtom, null);
        globalStore.set(this.loadingAtom, true);
        globalStore.set(this.errorAtom, null);
        if (this.backgroundSuspended) {
            return;
        }
        if (globalStore.get(this.pausedAtom)) {
            void this.doOneFetch(false);
            this.startKeepAlive();
        } else {
            this.startPolling();
        }
    }

    setPaused(paused: boolean) {
        globalStore.set(this.pausedAtom, paused);
        if (this.cancelPoll) {
            this.cancelPoll();
        }
        this.cancelPoll = null;
        if (this.backgroundSuspended) {
            return;
        }
        if (paused) {
            this.startKeepAlive();
        } else {
            this.startPolling();
        }
    }

    setTextSearch(text: string) {
        globalStore.set(this.textSearchAtom, text);
        if (globalStore.get(this.pausedAtom)) {
            void this.doOneFetch(false);
        } else {
            this.triggerRefresh();
        }
    }

    openSearch() {
        globalStore.set(this.searchOpenAtom, true);
    }

    closeSearch() {
        globalStore.set(this.searchOpenAtom, false);
        globalStore.set(this.textSearchAtom, "");
        this.triggerRefresh();
    }

    keyDownHandler(waveEvent: TermoveKeyboardEvent): boolean {
        if (keyutil.checkKeyPressed(waveEvent, "Cmd:f")) {
            this.openSearch();
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Space") && !globalStore.get(this.searchOpenAtom)) {
            this.setPaused(!globalStore.get(this.pausedAtom));
            return true;
        }
        return false;
    }

    setSort(col: SortCol) {
        const curSort = globalStore.get(this.sortByAtom);
        const curDesc = globalStore.get(this.sortDescAtom);
        const numericCols: SortCol[] = ["cpu", "mem", "threads"];
        if (curSort === col) {
            globalStore.set(this.sortDescAtom, !curDesc);
        } else {
            globalStore.set(this.sortByAtom, col);
            globalStore.set(this.sortDescAtom, numericCols.includes(col));
        }
        if (globalStore.get(this.pausedAtom)) {
            void this.doOneFetch(false);
        } else {
            this.triggerRefresh();
        }
    }

    setScrollTop(scrollTop: number) {
        const cur = globalStore.get(this.scrollTopAtom);
        if (Math.abs(cur - scrollTop) < RowHeight) return;
        globalStore.set(this.scrollTopAtom, scrollTop);
        if (globalStore.get(this.pausedAtom)) {
            void this.doOneFetch(true);
        }
    }

    setContainerHeight(height: number) {
        if (height <= 0) {
            return;
        }
        const cur = globalStore.get(this.containerHeightAtom);
        if (cur === height) return;
        globalStore.set(this.containerHeightAtom, height);
        if (globalStore.get(this.pausedAtom)) {
            void this.doOneFetch(true);
        } else {
            this.triggerRefresh();
        }
    }

    async sendSignal(pid: number, signal: string, killLabel?: boolean) {
        const conn = globalStore.get(this.connection);
        const route = makeConnRoute(conn);
        if (
            (killLabel || signal === "SIGKILL") &&
            !window.confirm(
                uiText(
                    `Send ${signal} to process ${pid} on ${conn || "this computer"}?`,
                    `向 ${conn || "本机"} 上的进程 ${pid} 发送 ${signal}？`
                )
            )
        )
            return;
        try {
            await this.env.rpc.RemoteProcessSignalCommand(TabRpcClient, { pid, signal }, { route });
            this.setActionStatus({
                pid,
                message: uiText(`${signal} sent to process #${pid}`, `已向进程 #${pid} 发送 ${signal}`),
                isError: false,
            });
        } catch (e) {
            this.setActionStatus({ pid, message: String(e), isError: true });
        }
    }

    setActionStatus(status: ActionStatus) {
        globalStore.set(this.actionStatusAtom, status);
        if (!status.isError) {
            setTimeout(() => {
                const cur = globalStore.get(this.actionStatusAtom);
                if (cur === status) {
                    globalStore.set(this.actionStatusAtom, null);
                }
            }, 3000);
        }
    }

    clearActionStatus() {
        globalStore.set(this.actionStatusAtom, null);
    }

    setFetchInterval(ms: number) {
        globalStore.set(this.fetchIntervalAtom, ms);
        this.triggerRefresh();
    }

    getSettingsMenuItems(): ContextMenuItem[] {
        const currentInterval = globalStore.get(this.fetchIntervalAtom);
        return [
            {
                label: uiText("Refresh Interval", "刷新间隔"),
                type: "submenu",
                submenu: [
                    {
                        label: uiText("1 second", "1 秒"),
                        type: "checkbox",
                        checked: currentInterval === 1000,
                        click: () => this.setFetchInterval(1000),
                    },
                    {
                        label: uiText("2 seconds", "2 秒"),
                        type: "checkbox",
                        checked: currentInterval === 2000,
                        click: () => this.setFetchInterval(2000),
                    },
                    {
                        label: uiText("5 seconds", "5 秒"),
                        type: "checkbox",
                        checked: currentInterval === 5000,
                        click: () => this.setFetchInterval(5000),
                    },
                ],
            },
        ];
    }

    dispose() {
        this.disposed = true;
        this.tabActiveUnsub?.();
        this.tabActiveUnsub = null;
        this.visibilityUnsub?.();
        this.visibilityUnsub = null;
        if (this.cancelPoll) {
            this.cancelPoll();
            this.cancelPoll = null;
        }
    }
}
