// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { makeORef } from "@/app/store/wos";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { MetaKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import * as util from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";

const SysinfoView = React.lazy(() =>
    import("./sysinfo").then((m) => ({ default: m.SysinfoView }))
) as unknown as ViewComponent;

export type SysinfoEnv = TermoveEnvSubset<{
    rpc: {
        EventReadHistoryCommand: TermoveEnv["rpc"]["EventReadHistoryCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
    };
    atoms: {
        fullConfigAtom: TermoveEnv["atoms"]["fullConfigAtom"];
    };
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
    getBlockMetaKeyAtom: MetaKeyAtomFnType<"graph:numpoints" | "sysinfo:type" | "connection" | "count">;
}>;

export const DefaultNumPoints = 120;

export type DataItem = {
    ts: number;
    [k: string]: number;
};

function defaultCpuMeta(name: string): TimeSeriesMeta {
    return {
        name: name,
        label: "%",
        miny: 0,
        maxy: 100,
        color: "var(--sysinfo-cpu-color)",
        decimalPlaces: 0,
    };
}

function defaultMemMeta(name: string, maxY: string): TimeSeriesMeta {
    return {
        name: name,
        label: "GB",
        miny: 0,
        maxy: maxY,
        color: "var(--sysinfo-mem-color)",
        decimalPlaces: 1,
    };
}

function defaultPercentMeta(name: string, color: string): TimeSeriesMeta {
    return {
        name,
        label: "%",
        miny: 0,
        maxy: 100,
        color,
        decimalPlaces: 0,
    };
}

function defaultValueMeta(name: string, label: string, color: string, decimalPlaces = 1): TimeSeriesMeta {
    return {
        name,
        label,
        miny: 0,
        color,
        decimalPlaces,
    };
}

function filterAvailableMetrics(metrics: string[], dataItem: DataItem): string[] {
    return metrics.filter((metric) => dataItem?.[metric] != null);
}

const DashboardMetrics = [
    "cpu",
    "mem:used",
    "disk:usedpct",
    "net:download",
    "net:upload",
    "load:1",
    "proc:count",
    "temp:max",
    "gpu:util",
    "gpu:memused",
];

export const PlotTypes: Record<string, (dataItem: DataItem) => Array<string>> = {
    Dashboard: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(DashboardMetrics, dataItem);
    },
    CPU: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["cpu"], dataItem);
    },
    GPU: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["gpu:util", "gpu:memused"], dataItem);
    },
    Disk: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["disk:usedpct"], dataItem);
    },
    Network: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["net:download", "net:upload"], dataItem);
    },
    Memory: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["mem:used", "mem:available"], dataItem);
    },
    Load: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["load:1", "load:5", "load:15"], dataItem);
    },
    Processes: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["proc:count"], dataItem);
    },
    Temperature: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["temp:max"], dataItem);
    },
    Uptime: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["uptime:hours"], dataItem);
    },
    Mem: function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["mem:used"], dataItem);
    },
    "CPU + Mem": function (dataItem: DataItem): Array<string> {
        return filterAvailableMetrics(["cpu", "mem:used"], dataItem);
    },
    "All CPU": function (dataItem: DataItem): Array<string> {
        return Object.keys(dataItem)
            .filter((item) => item.startsWith("cpu") && item != "cpu")
            .sort((a, b) => {
                const valA = parseInt(a.replace("cpu:", ""));
                const valB = parseInt(b.replace("cpu:", ""));
                return valA - valB;
            });
    },
};

export type SysinfoDisplayMode = "summary" | "plots";

export type MetricReading = {
    metric: string;
    name: string;
    value: string;
    unit: string;
    deltaLabel: string;
    deltaDirection: "up" | "down" | "flat" | "unknown";
    color: string;
};

export function getSysinfoDisplayMode(plotType: string): SysinfoDisplayMode {
    if (plotType == "Dashboard") {
        return "summary";
    }
    return "plots";
}

export function getPlotMetrics(plotType: string, dataItem: DataItem): string[] {
    const plotFn = PlotTypes[plotType] ?? PlotTypes.Dashboard;
    return plotFn(dataItem);
}

const DefaultPlotMeta: Record<string, TimeSeriesMeta> = {
    cpu: defaultCpuMeta("CPU %"),
    "mem:total": defaultMemMeta("Memory Total", "mem:total"),
    "mem:used": defaultMemMeta("Memory Used", "mem:total"),
    "mem:free": defaultMemMeta("Memory Free", "mem:total"),
    "mem:available": defaultMemMeta("Memory Available", "mem:total"),
    "disk:usedpct": defaultPercentMeta("Disk Used", "var(--term-yellow)"),
    "disk:used": defaultMemMeta("Disk Used", "disk:total"),
    "disk:free": defaultMemMeta("Disk Free", "disk:total"),
    "disk:total": defaultMemMeta("Disk Total", "disk:total"),
    "net:download": defaultValueMeta("Download", "MB/s", "var(--term-bright-green)", 2),
    "net:upload": defaultValueMeta("Upload", "MB/s", "var(--term-bright-blue)", 2),
    "load:1": defaultValueMeta("Load 1m", "load", "var(--term-bright-magenta)", 2),
    "load:5": defaultValueMeta("Load 5m", "load", "var(--term-magenta)", 2),
    "load:15": defaultValueMeta("Load 15m", "load", "var(--term-bright-cyan)", 2),
    "proc:count": defaultValueMeta("Processes", "proc", "var(--term-bright-cyan)", 0),
    "temp:max": defaultValueMeta("Temperature", "C", "var(--term-bright-red)", 1),
    "uptime:hours": defaultValueMeta("Uptime", "h", "var(--term-green)", 1),
    "gpu:util": defaultPercentMeta("GPU", "var(--term-bright-yellow)"),
    "gpu:memused": defaultMemMeta("GPU Memory", "gpu:memtotal"),
    "gpu:memtotal": defaultMemMeta("GPU Memory Total", "gpu:memtotal"),
};
for (let i = 0; i < 32; i++) {
    DefaultPlotMeta[`cpu:${i}`] = defaultCpuMeta(`Core ${i}`);
}

export function getDefaultPlotMeta(): Map<string, TimeSeriesMeta> {
    return new Map(Object.entries(DefaultPlotMeta));
}

const PlotTypeLabelsZh: Record<string, string> = {
    Dashboard: "系统概览",
    CPU: "CPU",
    GPU: "GPU",
    Disk: "磁盘",
    Network: "网络",
    Memory: "内存",
    Load: "系统负载",
    Processes: "进程数",
    Temperature: "温度",
    Uptime: "运行时长",
    Mem: "已用内存",
    "CPU + Mem": "CPU 与内存",
    "All CPU": "全部 CPU 核心",
};

const MetricLabelsZh: Record<string, string> = {
    cpu: "CPU %",
    "mem:total": "总内存",
    "mem:used": "已用内存",
    "mem:free": "空闲内存",
    "mem:available": "可用内存",
    "disk:usedpct": "磁盘使用率",
    "disk:used": "已用磁盘",
    "disk:free": "可用磁盘",
    "disk:total": "磁盘总容量",
    "net:download": "下载速率",
    "net:upload": "上传速率",
    "load:1": "1 分钟负载",
    "load:5": "5 分钟负载",
    "load:15": "15 分钟负载",
    "proc:count": "进程数",
    "temp:max": "最高温度",
    "uptime:hours": "运行时长",
    "gpu:util": "GPU 使用率",
    "gpu:memused": "GPU 显存",
    "gpu:memtotal": "GPU 显存总量",
};

export function localizePlotType(plotType: string, isChinese: boolean): string {
    if (!isChinese) {
        return plotType;
    }
    return PlotTypeLabelsZh[plotType] ?? plotType;
}

export function localizeMetricName(metric: string, fallbackName: string, isChinese: boolean): string {
    if (!isChinese) {
        return fallbackName;
    }
    if (MetricLabelsZh[metric]) {
        return MetricLabelsZh[metric];
    }
    if (metric.startsWith("cpu:")) {
        return `核心 ${metric.slice(4)}`;
    }
    return fallbackName;
}

function formatMetricNumber(value: number, decimalPlaces: number): string {
    if (!Number.isFinite(value)) {
        return "--";
    }
    return value.toFixed(decimalPlaces);
}

function formatMetricValue(metric: string, dataItem: DataItem, decimalPlaces: number): string {
    const value = dataItem?.[metric];
    if (metric != "gpu:memused") {
        return formatMetricNumber(value, decimalPlaces);
    }
    const totalValue = dataItem?.["gpu:memtotal"];
    if (!Number.isFinite(totalValue)) {
        return formatMetricNumber(value, decimalPlaces);
    }
    return `${formatMetricNumber(value, decimalPlaces)}/${formatMetricNumber(totalValue, decimalPlaces)}`;
}

function makeDeltaLabel(delta: number, decimalPlaces: number): string {
    if (!Number.isFinite(delta)) {
        return "";
    }
    const roundedDelta = Number(delta.toFixed(decimalPlaces));
    const formattedDelta = Math.abs(roundedDelta).toFixed(decimalPlaces);
    if (roundedDelta > 0) {
        return `+${formattedDelta}`;
    }
    if (roundedDelta < 0) {
        return `-${formattedDelta}`;
    }
    return decimalPlaces == 0 ? "0" : Number(0).toFixed(decimalPlaces);
}

export function makeMetricReading(
    metric: string,
    dataItem: DataItem,
    previousDataItem: DataItem,
    yvalMeta: TimeSeriesMeta
): MetricReading {
    const decimalPlaces = yvalMeta?.decimalPlaces ?? 0;
    const currentValue = dataItem?.[metric];
    const previousValue = previousDataItem?.[metric];
    const delta = currentValue - previousValue;
    let deltaDirection: MetricReading["deltaDirection"] = "unknown";
    if (Number.isFinite(delta)) {
        if (delta > 0) {
            deltaDirection = "up";
        } else if (delta < 0) {
            deltaDirection = "down";
        } else {
            deltaDirection = "flat";
        }
    }

    return {
        metric,
        name: yvalMeta?.name ?? metric,
        value: formatMetricValue(metric, dataItem, decimalPlaces),
        unit: yvalMeta?.label ?? "",
        deltaLabel: makeDeltaLabel(delta, decimalPlaces),
        deltaDirection,
        color: yvalMeta?.color ?? "var(--accent-color)",
    };
}

export function convertTermoveEventToDataItem(event: Extract<TermoveEvent, { event: "sysinfo" }>): DataItem {
    const eventData = event.data;
    if (eventData == null || eventData.ts == null || eventData.values == null) {
        return null;
    }
    const dataItem: DataItem = { ts: eventData.ts };
    for (const key in eventData.values) {
        dataItem[key] = eventData.values[key];
    }
    return dataItem;
}

export class SysinfoViewModel implements ViewModel {
    viewType: string;
    termMode: jotai.Atom<string>;
    htmlElemFocusRef: React.RefObject<HTMLInputElement>;
    blockId: string;
    viewIcon: jotai.Atom<string>;
    viewText: jotai.Atom<string>;
    viewName: jotai.Atom<string>;
    dataAtom: jotai.PrimitiveAtom<Array<DataItem>>;
    addInitialDataAtom: jotai.WritableAtom<unknown, [DataItem[]], void>;
    addContinuousDataAtom: jotai.WritableAtom<unknown, [DataItem], void>;
    incrementCount: jotai.WritableAtom<unknown, [], Promise<void>>;
    loadingAtom: jotai.PrimitiveAtom<boolean>;
    numPoints: jotai.Atom<number>;
    metrics: jotai.Atom<string[]>;
    connection: jotai.Atom<string>;
    manageConnection: jotai.Atom<boolean>;
    filterOutNowsh: jotai.Atom<boolean>;
    connStatus: jotai.Atom<ConnStatus>;
    plotMetaAtom: jotai.PrimitiveAtom<Map<string, TimeSeriesMeta>>;
    endIconButtons: jotai.Atom<IconButtonDecl[]>;
    plotTypeSelectedAtom: jotai.Atom<string>;
    env: SysinfoEnv;

    constructor({ blockId, waveEnv }: ViewModelInitType) {
        this.viewType = "sysinfo";
        this.blockId = blockId;
        this.env = waveEnv;
        this.addInitialDataAtom = jotai.atom(null, (get, set, points) => {
            const targetLen = get(this.numPoints) + 1;
            try {
                const newDataRaw = [...points];
                if (newDataRaw.length == 0) {
                    return;
                }
                const latestItemTs = newDataRaw[newDataRaw.length - 1]?.ts ?? 0;
                const cutoffTs = latestItemTs - 1000 * targetLen;
                const blankItemTemplate = { ...newDataRaw[newDataRaw.length - 1] };
                for (const key in blankItemTemplate) {
                    blankItemTemplate[key] = NaN;
                }

                const newDataFiltered = newDataRaw.filter((dataItem) => dataItem.ts >= cutoffTs);
                if (newDataFiltered.length == 0) {
                    return;
                }
                const newDataWithGaps: Array<DataItem> = [];
                if (newDataFiltered[0].ts > cutoffTs) {
                    const blankItemStart = { ...blankItemTemplate, ts: cutoffTs };
                    const blankItemEnd = { ...blankItemTemplate, ts: newDataFiltered[0].ts - 1 };
                    newDataWithGaps.push(blankItemStart);
                    newDataWithGaps.push(blankItemEnd);
                }
                newDataWithGaps.push(newDataFiltered[0]);
                for (let i = 1; i < newDataFiltered.length; i++) {
                    const prevIdxItem = newDataFiltered[i - 1];
                    const curIdxItem = newDataFiltered[i];
                    const timeDiff = curIdxItem.ts - prevIdxItem.ts;
                    if (timeDiff > 2000) {
                        const blankItemStart = { ...blankItemTemplate, ts: prevIdxItem.ts + 1, blank: 1 };
                        const blankItemEnd = { ...blankItemTemplate, ts: curIdxItem.ts - 1, blank: 1 };
                        newDataWithGaps.push(blankItemStart);
                        newDataWithGaps.push(blankItemEnd);
                    }
                    newDataWithGaps.push(curIdxItem);
                }
                set(this.dataAtom, newDataWithGaps);
            } catch (e) {
                console.log("Error adding data to sysinfo", e);
            }
        });
        this.addContinuousDataAtom = jotai.atom(null, (get, set, newPoint) => {
            const targetLen = get(this.numPoints) + 1;
            const data = get(this.dataAtom);
            try {
                const latestItemTs = newPoint?.ts ?? 0;
                const cutoffTs = latestItemTs - 1000 * targetLen;
                data.push(newPoint);
                const newData = data.filter((dataItem) => dataItem.ts >= cutoffTs);
                set(this.dataAtom, newData);
            } catch (e) {
                console.log("Error adding data to sysinfo", e);
            }
        });
        this.plotMetaAtom = jotai.atom(getDefaultPlotMeta());
        this.manageConnection = jotai.atom(true);
        this.filterOutNowsh = jotai.atom(true);
        this.loadingAtom = jotai.atom(true);
        this.numPoints = jotai.atom((get) => {
            const metaNumPoints = get(this.env.getBlockMetaKeyAtom(blockId, "graph:numpoints"));
            if (metaNumPoints == null || metaNumPoints <= 0) {
                return DefaultNumPoints;
            }
            return metaNumPoints;
        });
        this.metrics = jotai.atom((get) => {
            const plotType = get(this.plotTypeSelectedAtom);
            const plotData = get(this.dataAtom);
            try {
                const metrics = getPlotMetrics(plotType, plotData[plotData.length - 1]);
                if (metrics == null || !Array.isArray(metrics)) {
                    return ["cpu"];
                }
                return metrics;
            } catch (e) {
                return ["cpu"];
            }
        });
        this.plotTypeSelectedAtom = jotai.atom((get) => {
            const plotType = get(this.env.getBlockMetaKeyAtom(blockId, "sysinfo:type"));
            if (plotType == null || typeof plotType != "string") {
                return "Dashboard";
            }
            return plotType;
        });
        this.viewIcon = jotai.atom(() => {
            return "chart-line";
        });
        this.viewName = jotai.atom((get) => {
            const plotType = get(this.plotTypeSelectedAtom);
            return uiTextForGetter(get, plotType, PlotTypeLabelsZh[plotType] ?? plotType);
        });
        this.incrementCount = jotai.atom(null, async (get, _set) => {
            const count = get(this.env.getBlockMetaKeyAtom(blockId, "count")) ?? 0;
            await this.env.rpc.SetMetaCommand(TabRpcClient, {
                oref: makeORef("block", this.blockId),
                meta: { count: count + 1 },
            });
        });
        this.connection = jotai.atom((get) => {
            const connValue = get(this.env.getBlockMetaKeyAtom(blockId, "connection"));
            if (util.isBlank(connValue)) {
                return "local";
            }
            return connValue;
        });
        this.dataAtom = jotai.atom([]);
        this.loadInitialData();
        this.connStatus = jotai.atom((get) => {
            const connName = get(this.env.getBlockMetaKeyAtom(blockId, "connection"));
            const connAtom = this.env.getConnStatusAtom(connName);
            return get(connAtom);
        });
    }

    get viewComponent(): ViewComponent {
        return SysinfoView;
    }

    async loadInitialData() {
        globalStore.set(this.loadingAtom, true);
        try {
            const numPoints = globalStore.get(this.numPoints);
            const connName = globalStore.get(this.connection);
            const initialData = await this.env.rpc.EventReadHistoryCommand(TabRpcClient, {
                event: "sysinfo",
                scope: connName,
                maxitems: numPoints,
            });
            if (initialData == null) {
                return;
            }
            this.getDefaultData();
            const initialDataItems: DataItem[] = initialData.map(convertTermoveEventToDataItem);
            globalStore.set(this.addInitialDataAtom, initialDataItems);
        } catch (e) {
            console.log("Error loading initial data for sysinfo", e);
        } finally {
            globalStore.set(this.loadingAtom, false);
        }
    }

    getSettingsMenuItems(): ContextMenuItem[] {
        const fullConfig = globalStore.get(this.env.atoms.fullConfigAtom);
        const termThemes = fullConfig?.termthemes ?? {};
        const termThemeKeys = Object.keys(termThemes);
        const plotData = globalStore.get(this.dataAtom);

        termThemeKeys.sort((a, b) => {
            return (termThemes[a]["display:order"] ?? 0) - (termThemes[b]["display:order"] ?? 0);
        });
        const fullMenu: ContextMenuItem[] = [];
        let submenu: ContextMenuItem[];
        if (plotData.length == 0) {
            submenu = [];
        } else {
            submenu = Object.keys(PlotTypes).map((plotType) => {
                const dataTypes = getPlotMetrics(plotType, plotData[plotData.length - 1]);
                const currentlySelected = globalStore.get(this.plotTypeSelectedAtom);
                const menuItem: ContextMenuItem = {
                    label: uiText(plotType, PlotTypeLabelsZh[plotType] ?? plotType),
                    type: "radio",
                    checked: currentlySelected == plotType,
                    click: async () => {
                        await this.env.rpc.SetMetaCommand(TabRpcClient, {
                            oref: makeORef("block", this.blockId),
                            meta: { "graph:metrics": dataTypes, "sysinfo:type": plotType },
                        });
                    },
                };
                return menuItem;
            });
        }

        fullMenu.push({
            label: uiText("Plot Type", "监控视图类型"),
            submenu: submenu,
        });
        fullMenu.push({ type: "separator" });
        return fullMenu;
    }

    getDefaultData(): DataItem[] {
        const numPoints = globalStore.get(this.numPoints);
        const currentTime = Date.now() - 1000;
        const points: DataItem[] = [];
        for (let i = numPoints; i > -1; i--) {
            points.push({ ts: currentTime - i * 1000 });
        }
        return points;
    }
}
