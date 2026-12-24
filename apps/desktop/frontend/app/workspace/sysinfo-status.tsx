// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Tooltip } from "@/app/element/tooltip";
import { useIsTabAndDocumentVisible } from "@/app/hook/useTabVisible";
import { WOS } from "@/app/store/global";
import { useIsUiChinese } from "@/app/store/ui-language";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import {
    convertTermoveEventToDataItem,
    getDefaultPlotMeta,
    makeMetricReading,
    type DataItem,
    type MetricReading,
} from "@/app/view/sysinfo/sysinfo-model";
import { useTermoveEnv, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import { getLayoutModelForStaticTab, type LayoutNode } from "@/layout/index";
import { isBlank } from "@/util/util";
import clsx from "clsx";
import * as jotai from "jotai";
import * as React from "react";

export type WorkspaceSysinfoStatusEnv = TermoveEnvSubset<{
    rpc: {
        EventReadHistoryCommand: TermoveEnv["rpc"]["EventReadHistoryCommand"];
    };
    getBlockMetaKeyAtom: TermoveEnv["getBlockMetaKeyAtom"];
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
}>;

const LocalConnectionAtom = jotai.atom("local");
const NullFocusedNodeAtom = jotai.atom<LayoutNode>(null);
const EmptyDataItem: DataItem = { ts: 0 };
const CoreStatusMetrics = ["cpu", "mem:used", "gpu:util", "gpu:memused"];
const OptionalStatusMetrics = ["net:download", "net:upload"];
const StatusMetricNames: Record<string, string> = {
    cpu: "CPU",
    "mem:used": "RAM",
    "gpu:util": "GPU",
    "gpu:memused": "VRAM",
    "net:download": "DN",
    "net:upload": "UP",
};
const StatusMetricNamesZh: Record<string, string> = {
    cpu: "CPU",
    "mem:used": "内存",
    "gpu:util": "GPU",
    "gpu:memused": "显存",
    "net:download": "下载",
    "net:upload": "上传",
};
const StatusMetricTooltipNamesZh: Record<string, string> = {
    cpu: "CPU 使用率",
    "mem:used": "已用内存",
    "gpu:util": "GPU 使用率",
    "gpu:memused": "GPU 显存",
    "net:download": "网络下载速率",
    "net:upload": "网络上传速率",
};

export function getSysinfoStatusMetricIds(dataItem: DataItem): string[] {
    const metrics = [...CoreStatusMetrics];
    for (const metric of OptionalStatusMetrics) {
        if (dataItem?.[metric] != null) {
            metrics.push(metric);
        }
    }
    return metrics;
}

export function makeSysinfoStatusReadings(
    dataItem: DataItem,
    previousDataItem: DataItem,
    plotMeta: Map<string, TimeSeriesMeta>
): MetricReading[] {
    const current = dataItem ?? EmptyDataItem;
    return getSysinfoStatusMetricIds(current).map((metric) =>
        makeMetricReading(metric, current, previousDataItem, plotMeta.get(metric))
    );
}

function getShortConnName(connName: string, isChinese: boolean): string {
    if (isBlank(connName) || connName == "local") {
        return isChinese ? "本机" : "local";
    }
    return connName;
}

function useFocusedConnection(tabId: string, env: WorkspaceSysinfoStatusEnv): string {
    const tabAtom = React.useMemo(() => WOS.getTermoveObjectAtom<Tab>(WOS.makeORef("tab", tabId)), [tabId]);
    jotai.useAtomValue(tabAtom);
    const layoutModel = getLayoutModelForStaticTab();
    const focusedNodeAtom = layoutModel?.focusedNode ?? NullFocusedNodeAtom;
    const focusedNode = jotai.useAtomValue(focusedNodeAtom);
    const focusedBlockId = focusedNode?.data?.blockId;
    const connectionAtom = React.useMemo(() => {
        if (focusedBlockId == null) {
            return LocalConnectionAtom;
        }
        return env.getBlockMetaKeyAtom(focusedBlockId, "connection");
    }, [env, focusedBlockId]);
    const connName = jotai.useAtomValue(connectionAtom);
    if (isBlank(connName)) {
        return "local";
    }
    return connName;
}

function SysinfoStatusMetric({ reading, isChinese }: { reading: MetricReading; isChinese: boolean }) {
    const metricName = (isChinese ? StatusMetricNamesZh[reading.metric] : StatusMetricNames[reading.metric]) ?? reading.name;
    const tooltipMetricName = (isChinese ? StatusMetricTooltipNamesZh[reading.metric] : null) ?? reading.name;
    const isMissing = reading.value == "--";
    const missingDesc = isChinese ? "（采样中或当前主机不可用）" : " (sampling or unavailable on host)";
    const cpuDetail =
        reading.metric === "cpu"
            ? isChinese
                ? " · 所有逻辑 CPU 核心综合利用率"
                : " · utilization across all logical CPUs"
            : "";
    const content = isMissing
        ? `${tooltipMetricName}: --${missingDesc}`
        : `${tooltipMetricName}: ${reading.value}${reading.unit ? ` ${reading.unit}` : ""}${cpuDetail}`;

    return (
        <Tooltip content={content} placement="top" openDelay={250}>
            <div className="flex h-full shrink-0 items-center gap-1.5 rounded-[6px] px-1.5 text-[11px] text-secondary">
                <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: isMissing ? "var(--grey-text-color)" : reading.color }}
                />
                <span className="shrink-0 text-[11px] font-medium uppercase tracking-normal text-muted">
                    {metricName}
                </span>
                <span
                    className={clsx(
                        "min-w-[30px] shrink-0 text-right font-mono tabular-nums text-primary",
                        isMissing && "text-muted"
                    )}
                >
                    {reading.value}
                </span>
                {reading.unit && <span className="shrink-0 text-[11px] text-muted">{reading.unit}</span>}
            </div>
        </Tooltip>
    );
}

function WorkspaceSysinfoStatus({ tabId }: { tabId: string }) {
    const env = useTermoveEnv<WorkspaceSysinfoStatusEnv>();
    const isChinese = useIsUiChinese();
    const isDocVisible = useIsTabAndDocumentVisible(null);
    const connName = useFocusedConnection(tabId, env);
    const connStatusAtom = React.useMemo(() => env.getConnStatusAtom(connName), [env, connName]);
    const connStatus = jotai.useAtomValue(connStatusAtom);
    const [historyPair, setHistoryPair] = React.useState<{ latest: DataItem; previous: DataItem }>({
        latest: null,
        previous: null,
    });
    const latestDataItemRef = React.useRef<DataItem>(null);
    const pendingFlushTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const plotMeta = React.useMemo(() => getDefaultPlotMeta(), []);

    const applyDataItem = React.useCallback((dataItem: DataItem) => {
        if (dataItem == null) {
            return;
        }
        const prev = latestDataItemRef.current;
        latestDataItemRef.current = dataItem;
        const activeTerm = (window as any).term as { lastScrollTs?: number } | undefined;
        const sinceScroll = Date.now() - (activeTerm?.lastScrollTs ?? 0);
        if (sinceScroll >= 0 && sinceScroll < 600) {
            if (pendingFlushTimerRef.current == null) {
                pendingFlushTimerRef.current = setTimeout(() => {
                    pendingFlushTimerRef.current = null;
                    setHistoryPair((cur) => ({
                        previous: cur.latest,
                        latest: latestDataItemRef.current,
                    }));
                }, 600 - sinceScroll);
            }
            return;
        }
        setHistoryPair({ previous: prev, latest: dataItem });
    }, []);

    React.useEffect(() => {
        return () => {
            if (pendingFlushTimerRef.current != null) {
                clearTimeout(pendingFlushTimerRef.current);
                pendingFlushTimerRef.current = null;
            }
        };
    }, []);

    React.useEffect(() => {
        let cancelled = false;
        latestDataItemRef.current = null;
        setHistoryPair({ latest: null, previous: null });
        env.rpc
            .EventReadHistoryCommand(TabRpcClient, {
                event: "sysinfo",
                scope: connName,
                maxitems: 2,
            })
            .then((events) => {
                if (cancelled) {
                    return;
                }
                const dataItems = (events ?? []).map(convertTermoveEventToDataItem).filter((item) => item != null);
                const previous = dataItems.length > 1 ? dataItems[dataItems.length - 2] : null;
                const latest = dataItems[dataItems.length - 1] ?? null;
                latestDataItemRef.current = latest;
                setHistoryPair({ latest, previous });
            })
            .catch((e) => {
                console.log("Error loading sysinfo status history", e);
            });
        return () => {
            cancelled = true;
        };
    }, [connName, env.rpc]);

    React.useEffect(() => {
        if (!isDocVisible) {
            return;
        }
        return waveEventSubscribeSingle({
            eventType: "sysinfo",
            scope: connName,
            handler: (event) => {
                applyDataItem(convertTermoveEventToDataItem(event));
            },
        });
    }, [connName, applyDataItem, isDocVisible]);

    const readings = React.useMemo(
        () => makeSysinfoStatusReadings(historyPair.latest, historyPair.previous, plotMeta),
        [historyPair.latest, historyPair.previous, plotMeta]
    );
    const isConnected = connStatus?.status == null || connStatus.status == "connected";
    const shortConnName = getShortConnName(connName, isChinese);

    return (
        <div
            className={clsx(
                "flex h-[30px] shrink-0 items-center gap-2 overflow-hidden border-t border-border bg-black/25 px-2 text-secondary",
                !isConnected && "opacity-70"
            )}
        >
            <div className="flex min-w-0 shrink-0 items-center gap-1.5 text-[11px] text-muted">
                <i className="fa-solid fa-chart-line text-[10px] text-accent" />
                <span className="max-w-[180px] truncate">{shortConnName}</span>
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                {readings.map((reading) => (
                    <SysinfoStatusMetric key={reading.metric} reading={reading} isChinese={isChinese} />
                ))}
            </div>
        </div>
    );
}

export { WorkspaceSysinfoStatus };
