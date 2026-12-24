// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Tooltip } from "@/app/element/tooltip";
import { useDimensionsWithExistingRef } from "@/app/hook/useDimensions";
import { useIsTabAndDocumentVisible } from "@/app/hook/useTabVisible";
import { globalStore } from "@/app/store/jotaiStore";
import { useIsUiChinese } from "@/app/store/ui-language";
import { makeORef } from "@/app/store/wos";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { PLATFORM } from "@/util/platformutil";
import * as Plot from "@observablehq/plot";
import clsx from "clsx";
import dayjs from "dayjs";
import * as htl from "htl";
import * as jotai from "jotai";
import { OverlayScrollbarsComponent, OverlayScrollbarsComponentRef } from "overlayscrollbars-react";
import * as React from "react";
import {
    convertTermoveEventToDataItem,
    type DataItem,
    getDefaultPlotMeta,
    getPlotMetrics,
    getSysinfoDisplayMode,
    localizeMetricName,
    makeMetricReading,
    type MetricReading,
    PlotTypes,
    type SysinfoDisplayMode,
    type SysinfoEnv,
    SysinfoViewModel,
} from "./sysinfo-model";

export {
    convertTermoveEventToDataItem,
    getDefaultPlotMeta,
    getPlotMetrics,
    getSysinfoDisplayMode,
    makeMetricReading,
    PlotTypes,
    SysinfoViewModel,
};
export type { DataItem, MetricReading, SysinfoDisplayMode, SysinfoEnv };

const _plotColors = ["#58C142", "#FFC107", "#FF5722", "#2196F3", "#9C27B0", "#00BCD4", "#FFEB3B", "#795548"];

type SysinfoViewProps = {
    blockId: string;
    model: SysinfoViewModel;
};

function resolveDomainBound(value: number | string, dataItem: DataItem): number | undefined {
    if (typeof value == "number") {
        return value;
    } else if (typeof value == "string") {
        return dataItem?.[value];
    } else {
        return undefined;
    }
}

function SysinfoView({ model, blockId }: SysinfoViewProps) {
    const isTabVisible = useIsTabAndDocumentVisible();
    const wasVisibleRef = React.useRef(isTabVisible);
    const connName = jotai.useAtomValue(model.connection);
    const lastConnName = React.useRef(connName);
    const connStatus = jotai.useAtomValue(model.connStatus);
    const addContinuousData = jotai.useSetAtom(model.addContinuousDataAtom);
    const loading = jotai.useAtomValue(model.loadingAtom);

    React.useEffect(() => {
        if (connStatus?.status != "connected") {
            return;
        }
        if (lastConnName.current !== connName) {
            lastConnName.current = connName;
            if (isTabVisible) {
                model.loadInitialData();
            }
        }
    }, [connStatus.status, connName, isTabVisible]);
    React.useEffect(() => {
        if (!isTabVisible) {
            wasVisibleRef.current = false;
            return;
        }
        if (!wasVisibleRef.current && connStatus?.status === "connected") {
            wasVisibleRef.current = true;
            void model.loadInitialData();
        }
        const unsubFn = waveEventSubscribeSingle({
            eventType: "sysinfo",
            scope: connName,
            handler: (event) => {
                const loading = globalStore.get(model.loadingAtom);
                if (loading) {
                    return;
                }
                const dataItem = convertTermoveEventToDataItem(event);
                const prevData = globalStore.get(model.dataAtom);
                const prevLastTs = prevData[prevData.length - 1]?.ts ?? 0;
                if (dataItem.ts - prevLastTs > 2000) {
                    model.loadInitialData();
                } else {
                    addContinuousData(dataItem);
                }
            },
        });
        console.log("subscribe to sysinfo", connName);
        return () => {
            unsubFn();
        };
    }, [connName, addContinuousData, isTabVisible, connStatus?.status]);
    if (connStatus?.status != "connected") {
        return null;
    }
    if (loading) {
        return null;
    }
    return <SysinfoViewInner key={connStatus?.connection ?? "local"} blockId={blockId} model={model} />;
}

type SingleLinePlotProps = {
    plotData: Array<DataItem>;
    yval: string;
    yvalMeta: TimeSeriesMeta;
    blockId: string;
    defaultColor: string;
    title?: boolean;
    sparkline?: boolean;
    targetLen: number;
    className?: string;
};

function SingleLinePlot({
    plotData,
    yval,
    yvalMeta,
    blockId,
    defaultColor,
    title = false,
    sparkline = false,
    targetLen,
    className,
}: SingleLinePlotProps) {
    const isChinese = useIsUiChinese();
    const containerRef = React.useRef<HTMLInputElement>(null);
    const domRect = useDimensionsWithExistingRef(containerRef, 300);
    const plotHeight = domRect?.height ?? 0;
    const plotWidth = domRect?.width ?? 0;
    const marks: Plot.Markish[] = [];
    const decimalPlaces = yvalMeta?.decimalPlaces ?? 0;
    let color = yvalMeta?.color;
    if (!color) {
        color = defaultColor;
    }
    marks.push(
        () => htl.svg`<defs>
      <linearGradient id="gradient-${blockId}-${yval}" gradientTransform="rotate(90)">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.7" />
        <stop offset="100%" stop-color="${color}" stop-opacity="0" />
      </linearGradient>
	      </defs>`
    );

    marks.push(
        Plot.lineY(plotData, {
            stroke: color,
            strokeWidth: 2,
            x: "ts",
            y: yval,
        })
    );

    // only add the gradient for single items
    marks.push(
        Plot.areaY(plotData, {
            fill: `url(#gradient-${blockId}-${yval})`,
            x: "ts",
            y: yval,
        })
    );
    if (title) {
        marks.push(
            Plot.text([localizeMetricName(yval, yvalMeta?.name, isChinese)], {
                frameAnchor: "top-left",
                dx: 4,
                fill: "var(--grey-text-color)",
            })
        );
    }
    const labelY = yvalMeta?.label ?? "?";
    marks.push(
        Plot.ruleX(
            plotData,
            Plot.pointerX({ x: "ts", py: yval, stroke: "var(--grey-text-color)", strokeWidth: 1, strokeDasharray: 2 })
        )
    );
    marks.push(
        Plot.ruleY(
            plotData,
            Plot.pointerX({ px: "ts", y: yval, stroke: "var(--grey-text-color)", strokeWidth: 1, strokeDasharray: 2 })
        )
    );
    marks.push(
        Plot.tip(
            plotData,
            Plot.pointerX({
                x: "ts",
                y: yval,
                fill: "var(--main-bg-color)",
                anchor: "middle",
                dy: -30,
                title: (d) =>
                    `${dayjs.unix(d.ts / 1000).format("HH:mm:ss")} ${Number(d[yval]).toFixed(decimalPlaces)}${labelY}`,
                textPadding: 3,
            })
        )
    );
    marks.push(
        Plot.dot(
            plotData,
            Plot.pointerX({ x: "ts", y: yval, fill: color, r: 3, stroke: "var(--main-text-color)", strokeWidth: 1 })
        )
    );
    const maxY = resolveDomainBound(yvalMeta?.maxy, plotData[plotData.length - 1]) ?? 100;
    const minY = resolveDomainBound(yvalMeta?.miny, plotData[plotData.length - 1]) ?? 0;
    const maxX = plotData[plotData.length - 1].ts;
    const minX = maxX - targetLen * 1000;
    const plot = Plot.plot({
        axis: !sparkline,
        x: {
            grid: true,
            label: isChinese ? "时间" : "time",
            tickFormat: (d) => `${dayjs.unix(d / 1000).format("HH:mm:ss")}`,
            domain: [minX, maxX],
        },
        y: { label: labelY, domain: [minY, maxY] },
        width: plotWidth,
        height: plotHeight,
        marks: marks,
    });

    React.useEffect(() => {
        containerRef.current.append(plot);

        return () => {
            plot.remove();
        };
    }, [plot, plotWidth, plotHeight]);

    return <div ref={containerRef} className={clsx("min-h-[100px]", className)} />;
}

function findPreviousMetricDataItem(plotData: DataItem[], yval: string): DataItem {
    for (let i = plotData.length - 2; i >= 0; i--) {
        if (Number.isFinite(plotData[i]?.[yval])) {
            return plotData[i];
        }
    }
    return null;
}

type MetricValueProps = {
    reading: MetricReading;
};

function MetricValue({ reading }: MetricValueProps) {
    const [changing, setChanging] = React.useState(false);
    const previousValue = React.useRef(reading.value);

    React.useEffect(() => {
        if (previousValue.current == reading.value) {
            return;
        }
        previousValue.current = reading.value;
        setChanging(true);
        const timeoutId = window.setTimeout(() => {
            setChanging(false);
        }, 220);
        return () => {
            window.clearTimeout(timeoutId);
        };
    }, [reading.value]);

    return (
        <div
            className={clsx(
                "flex max-w-full flex-wrap items-baseline gap-x-1 gap-y-0.5 font-mono tabular-nums",
                changing && "text-accent"
            )}
        >
            <span className="text-[clamp(14px,17cqi,28px)] leading-none font-semibold text-primary">{reading.value}</span>
            {reading.unit && <span className="shrink-0 text-[11px] leading-none text-secondary">{reading.unit}</span>}
        </div>
    );
}

export function isWindowsLocalLoadMetric(connName: string | undefined, yval: string, platform = PLATFORM): boolean {
    if (platform !== "win32") return false;
    if (connName && connName !== "local") return false;
    return yval === "load:1" || yval === "load:5" || yval === "load:15";
}

type SysinfoMetricCardProps = {
    plotData: DataItem[];
    yval: string;
    yvalMeta: TimeSeriesMeta;
    blockId: string;
    connName: string;
    targetLen: number;
    expanded: boolean;
    onToggle: (metric: string) => void;
};

function SysinfoMetricCard({
    plotData,
    yval,
    yvalMeta,
    blockId,
    connName,
    targetLen,
    expanded,
    onToggle,
}: SysinfoMetricCardProps) {
    const isChinese = useIsUiChinese();
    const latestDataItem = plotData[plotData.length - 1];
    const previousDataItem = findPreviousMetricDataItem(plotData, yval);
    const reading = makeMetricReading(yval, latestDataItem, previousDataItem, yvalMeta);
    const chartTitle = expanded
        ? isChinese
            ? "隐藏趋势图"
            : "Hide trend"
        : isChinese
          ? "显示趋势图"
          : "Show trend";
    const localizedName = localizeMetricName(yval, reading.name, isChinese);
    const isWindowsLocalLoad = isWindowsLocalLoadMetric(connName, yval);
    const metricNote = isWindowsLocalLoad
        ? isChinese
            ? "Windows 本机处理器队列估算（仅反映已采集样本；缺样时显示 --）"
            : "Local Windows processor queue estimate (shown only when sampled; missing samples show --)"
        : "";

    return (
        <section
            className={clsx(
                "min-w-0 [container-type:inline-size] rounded-[8px] border border-border bg-black/10 px-3 py-2 transition-colors",
                expanded && "border-accent/70 bg-accent/5"
            )}
            title={metricNote || undefined}
        >
            <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
                <div className="min-w-0 truncate text-[11px] font-medium text-secondary">
                    {localizedName}
                    {isWindowsLocalLoad && (
                        <span className="ml-1 text-muted">
                            ({isChinese ? "队列估算" : "queue est."})
                        </span>
                    )}
                </div>
                <Tooltip content={chartTitle} placement="left" openDelay={200}>
                    <button
                        type="button"
                        aria-label={chartTitle}
                        aria-pressed={expanded}
                        title={chartTitle}
                        onClick={() => onToggle(yval)}
                        className={clsx(
                            "flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[11px] text-secondary transition-colors hover:bg-white/10 hover:text-primary",
                            expanded && "bg-accent/20 text-accent"
                        )}
                    >
                        <i className="fa-solid fa-chart-line" />
                    </button>
                </Tooltip>
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <MetricValue reading={reading} />
                {reading.deltaLabel && (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-secondary">
                        {reading.deltaLabel}
                    </span>
                )}
            </div>
            {expanded && (
                <div className="mt-3 h-[78px] overflow-hidden rounded-[6px] border border-border/70 bg-black/20">
                    <SingleLinePlot
                        plotData={plotData}
                        yval={yval}
                        yvalMeta={yvalMeta}
                        blockId={blockId}
                        defaultColor={"var(--accent-color)"}
                        targetLen={targetLen}
                        sparkline
                        className="h-full min-h-0"
                    />
                </div>
            )}
        </section>
    );
}

type SysinfoMetricDashboardProps = {
    plotData: DataItem[];
    yvals: string[];
    plotMeta: Map<string, TimeSeriesMeta>;
    blockId: string;
    connName: string;
    targetLen: number;
};

function SysinfoMetricDashboard({ plotData, yvals, plotMeta, blockId, connName, targetLen }: SysinfoMetricDashboardProps) {
    const isChinese = useIsUiChinese();
    const [expandedMetrics, setExpandedMetrics] = React.useState<Set<string>>(new Set());
    const availableMetricKey = yvals.join("|");
    const hasMetricData = plotData != null && plotData.length > 0 && yvals.length > 0;

    React.useEffect(() => {
        setExpandedMetrics((prev) => {
            const next = new Set([...prev].filter((metric) => yvals.includes(metric)));
            if (next.size == prev.size) {
                return prev;
            }
            return next;
        });
    }, [availableMetricKey]);

    const toggleMetric = React.useCallback((metric: string) => {
        setExpandedMetrics((prev) => {
            const next = new Set(prev);
            if (next.has(metric)) {
                next.delete(metric);
            } else {
                next.add(metric);
            }
            return next;
        });
    }, []);

    if (!hasMetricData) {
        return (
            <div className="flex h-full min-h-[100px] items-center justify-center text-xs text-secondary">
                {isChinese ? "暂无数据" : "No data"}
            </div>
        );
    }

    return (
        <div className="grid w-full content-start gap-2 p-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))]">
            {yvals.map((yval) => {
                return (
                    <SysinfoMetricCard
                        key={`metric-${blockId}-${yval}`}
                        plotData={plotData}
                        yval={yval}
                        yvalMeta={plotMeta.get(yval)}
                        blockId={blockId}
                        connName={connName}
                        targetLen={targetLen}
                        expanded={expandedMetrics.has(yval)}
                        onToggle={toggleMetric}
                    />
                );
            })}
        </div>
    );
}

const SysinfoViewInner = React.memo(({ model }: SysinfoViewProps) => {
    const isChinese = useIsUiChinese();
    const connName = jotai.useAtomValue(model.connection);
    const plotData = jotai.useAtomValue(model.dataAtom);
    const yvals = jotai.useAtomValue(model.metrics);
    const plotMeta = jotai.useAtomValue(model.plotMetaAtom);
    const plotType = jotai.useAtomValue(model.plotTypeSelectedAtom);
    const osRef = React.useRef<OverlayScrollbarsComponentRef>(null);
    const targetLen = jotai.useAtomValue(model.numPoints) + 1;
    const displayMode = getSysinfoDisplayMode(plotType);
    let title = false;
    let cols2 = false;
    if (yvals.length > 1) {
        title = true;
    }
    if (yvals.length > 2) {
        cols2 = true;
    }
    const hasPlotData = plotData != null && plotData.length > 0 && yvals.length > 0;

    return (
        <OverlayScrollbarsComponent
            ref={osRef}
            className="flex flex-col flex-grow mb-0 overflow-y-auto"
            options={{ scrollbars: { autoHide: "leave" } }}
        >
            {displayMode == "summary" && (
                <SysinfoMetricDashboard
                    plotData={plotData}
                    yvals={yvals}
                    plotMeta={plotMeta}
                    blockId={model.blockId}
                    connName={connName}
                    targetLen={targetLen}
                />
            )}
            {displayMode == "plots" && (
                <div
                    className={clsx("w-full h-full grid grid-rows-[repeat(auto-fit,minmax(100px,1fr))] gap-[10px]", {
                        "grid-cols-2": cols2,
                    })}
                >
                    {!hasPlotData && (
                        <div className="flex h-full min-h-[100px] items-center justify-center text-xs text-secondary">
                            {isChinese ? "暂无数据" : "No data"}
                        </div>
                    )}
                    {hasPlotData &&
                        yvals.map((yval, _idx) => {
                            return (
                                <SingleLinePlot
                                    key={`plot-${model.blockId}-${yval}`}
                                    plotData={plotData}
                                    yval={yval}
                                    yvalMeta={plotMeta.get(yval)}
                                    blockId={model.blockId}
                                    defaultColor={"var(--accent-color)"}
                                    title={title}
                                    targetLen={targetLen}
                                />
                            );
                        })}
                </div>
            )}
        </OverlayScrollbarsComponent>
    );
});

export { SysinfoView };
