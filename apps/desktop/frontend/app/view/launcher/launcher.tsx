// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import logoUrl from "@/app/asset/logo.svg?url";
import type { BlockNodeModel } from "@/app/block/blocktypes";
import { atoms, globalStore, replaceBlock } from "@/app/store/global";
import type { TabModel } from "@/app/store/tab-model";
import { uiTextForGetter, useUiText } from "@/app/store/ui-language";
import { checkKeyPressed, keydownWrapper } from "@/util/keyutil";
import { isBlank, makeIconClass } from "@/util/util";
import clsx from "clsx";
import { atom, useAtom, useAtomValue } from "jotai";
import React, { useEffect, useLayoutEffect, useRef } from "react";

function sortByDisplayOrder(wmap: { [key: string]: WidgetConfigType } | null | undefined): WidgetConfigType[] {
    if (!wmap) return [];
    const wlist = Object.values(wmap);
    wlist.sort((a, b) => (a["display:order"] ?? 0) - (b["display:order"] ?? 0));
    return wlist;
}

type GridLayoutType = { columns: number; tileWidth: number; tileHeight: number; showLabel: boolean };

const WidgetLabelZhMap: Record<string, string> = {
    terminal: "终端",
    files: "文件",
    web: "网页",
    ai: "AI",
    sysinfo: "系统监控",
    processes: "进程",
    sessions: "会话",
    "remote ops": "远程运维",
    git: "Git",
    help: "帮助",
    tips: "提示",
    settings: "设置",
};

const WidgetDescZhMap: Record<string, string> = {
    terminal: "打开本地或远程终端",
    files: "浏览和编辑本地或远程文件",
    web: "内嵌网页浏览器",
    sysinfo: "实时查看 CPU、内存、网络趋势",
    processes: "查看与管理系统进程",
    sessions: "管理跨设备持久会话",
    "remote ops": "远程连接、SFTP 传输与 SSH 隧道",
    git: "管理代码仓库状态与提交",
};

function localizeWidgetLabel(label: string | undefined, t: (en: string, zh: string) => string): string {
    if (!label) return "";
    const zh = WidgetLabelZhMap[label.trim().toLowerCase()];
    return zh ? t(label, zh) : label;
}

function localizeWidgetDescription(widget: WidgetConfigType, t: (en: string, zh: string) => string): string {
    const key = widget.label?.trim().toLowerCase() ?? "";
    const zh = WidgetDescZhMap[key] ?? WidgetLabelZhMap[key];
    if (zh) {
        return t(widget.description || widget.label, zh);
    }
    return widget.description || widget.label;
}

export class LauncherViewModel implements ViewModel {
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    viewType = "launcher";
    viewIcon = atom("shapes");
    viewName = atom((get) => uiTextForGetter(get, "Widget Launcher", "组件启动器"));
    viewComponent = LauncherView;
    noHeader = atom(true);
    inputRef = { current: null } as React.RefObject<HTMLInputElement>;
    searchTerm = atom("");
    selectedIndex = atom(0);
    containerSize = atom({ width: 0, height: 0 });
    gridLayout: GridLayoutType = null;

    constructor({ blockId, nodeModel, tabModel }: ViewModelInitType) {
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
    }

    filteredWidgetsAtom = atom((get) => {
        const searchTerm = get(this.searchTerm);
        const widgets = sortByDisplayOrder(get(atoms.fullConfigAtom)?.widgets || {});
        const q = searchTerm.toLowerCase();
        return widgets.filter((widget) => {
            if (widget["display:hidden"]) return false;
            if (!q) return true;
            const rawLabel = widget.label?.toLowerCase() ?? "";
            const zhLabel = WidgetLabelZhMap[rawLabel] ?? "";
            return rawLabel.includes(q) || zhLabel.toLowerCase().includes(q);
        });
    });

    giveFocus(): boolean {
        if (this.inputRef.current) {
            this.inputRef.current.focus();
            return true;
        }
        return false;
    }

    keyDownHandler(e: TermoveKeyboardEvent): boolean {
        if (this.gridLayout == null) {
            return;
        }
        const gridLayout = this.gridLayout;
        const filteredWidgets = globalStore.get(this.filteredWidgetsAtom);
        const selectedIndex = globalStore.get(this.selectedIndex);
        const rows = Math.ceil(filteredWidgets.length / gridLayout.columns);
        const currentRow = Math.floor(selectedIndex / gridLayout.columns);
        const currentCol = selectedIndex % gridLayout.columns;
        if (checkKeyPressed(e, "ArrowUp")) {
            if (filteredWidgets.length == 0) {
                return true;
            }
            if (currentRow > 0) {
                const newIndex = selectedIndex - gridLayout.columns;
                if (newIndex >= 0) {
                    globalStore.set(this.selectedIndex, newIndex);
                }
            }
            return true;
        }
        if (checkKeyPressed(e, "ArrowDown")) {
            if (filteredWidgets.length == 0) {
                return true;
            }
            if (currentRow < rows - 1) {
                const newIndex = selectedIndex + gridLayout.columns;
                if (newIndex < filteredWidgets.length) {
                    globalStore.set(this.selectedIndex, newIndex);
                }
            }
            return true;
        }
        if (checkKeyPressed(e, "ArrowLeft")) {
            if (filteredWidgets.length == 0) {
                return true;
            }
            if (currentCol > 0) {
                globalStore.set(this.selectedIndex, selectedIndex - 1);
            }
            return true;
        }
        if (checkKeyPressed(e, "ArrowRight")) {
            if (filteredWidgets.length == 0) {
                return true;
            }
            if (currentCol < gridLayout.columns - 1 && selectedIndex + 1 < filteredWidgets.length) {
                globalStore.set(this.selectedIndex, selectedIndex + 1);
            }
            return true;
        }
        if (checkKeyPressed(e, "Enter")) {
            if (filteredWidgets.length == 0) {
                return true;
            }
            if (filteredWidgets[selectedIndex]) {
                this.handleWidgetSelect(filteredWidgets[selectedIndex]);
            }
            return true;
        }
        if (checkKeyPressed(e, "Escape")) {
            globalStore.set(this.searchTerm, "");
            globalStore.set(this.selectedIndex, 0);
            return true;
        }
        return false;
    }

    async handleWidgetSelect(widget: WidgetConfigType) {
        try {
            await replaceBlock(this.blockId, widget.blockdef, true);
        } catch (error) {
            console.error("Error replacing block:", error);
        }
    }
}

function LauncherView({ blockId, model }: ViewComponentProps<LauncherViewModel>) {
    const t = useUiText();
    // Search and selection state
    const [searchTerm, setSearchTerm] = useAtom(model.searchTerm);
    const [selectedIndex, setSelectedIndex] = useAtom(model.selectedIndex);
    const filteredWidgets = useAtomValue(model.filteredWidgetsAtom);

    // Container measurement
    const containerRef = useRef<HTMLDivElement>(null);
    const [containerSize, setContainerSize] = useAtom(model.containerSize);

    useLayoutEffect(() => {
        if (!containerRef.current) return;
        const resizeObserver = new ResizeObserver((entries) => {
            for (let entry of entries) {
                setContainerSize({
                    width: entry.contentRect.width,
                    height: entry.contentRect.height,
                });
            }
        });
        resizeObserver.observe(containerRef.current);
        return () => {
            resizeObserver.disconnect();
        };
    }, []);

    // Layout constants
    const GAP = 16;
    const LABEL_THRESHOLD = 60;
    const MARGIN_BOTTOM = 24;
    const MAX_TILE_SIZE = 120;

    const calculatedLogoWidth = containerSize.width * 0.3;
    const logoWidth = containerSize.width >= 100 ? Math.min(Math.max(calculatedLogoWidth, 100), 300) : 0;
    const showLogo = logoWidth >= 100;
    const availableHeight = containerSize.height - (showLogo ? logoWidth + MARGIN_BOTTOM : 0);

    // Determine optimal grid layout
    const gridLayout: GridLayoutType = React.useMemo(() => {
        if (containerSize.width === 0 || availableHeight <= 0 || filteredWidgets.length === 0) {
            return { columns: 1, tileWidth: 90, tileHeight: 90, showLabel: true };
        }
        let bestColumns = 1;
        let bestTileSize = 0;
        let bestTileWidth = 90;
        let bestTileHeight = 90;
        let showLabel = true;
        for (let cols = 1; cols <= filteredWidgets.length; cols++) {
            const rows = Math.ceil(filteredWidgets.length / cols);
            const tileWidth = (containerSize.width - (cols - 1) * GAP) / cols;
            const tileHeight = (availableHeight - (rows - 1) * GAP) / rows;
            const currentTileSize = Math.min(tileWidth, tileHeight);
            if (currentTileSize > bestTileSize) {
                bestTileSize = currentTileSize;
                bestColumns = cols;
                bestTileWidth = tileWidth;
                bestTileHeight = tileHeight;
                showLabel = tileHeight >= LABEL_THRESHOLD;
            }
        }
        return { columns: bestColumns, tileWidth: bestTileWidth, tileHeight: bestTileHeight, showLabel };
    }, [containerSize, availableHeight, filteredWidgets.length]);
    model.gridLayout = gridLayout;

    const finalTileWidth = Math.min(gridLayout.tileWidth, MAX_TILE_SIZE);
    const finalTileHeight = gridLayout.showLabel ? Math.min(gridLayout.tileHeight, MAX_TILE_SIZE) : finalTileWidth;

    // Reset selection when search term changes
    useEffect(() => {
        setSelectedIndex(0);
    }, [searchTerm]);

    return (
        <div ref={containerRef} className="w-full h-full overflow-auto p-4 box-border flex flex-col items-center">
            {/* The search field also handles arrow navigation through the results. */}
            <input
                ref={model.inputRef}
                type="text"
                value={searchTerm}
                onKeyDown={keydownWrapper(model.keyDownHandler.bind(model))}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full max-w-80 rounded border border-border px-2 py-1 mb-2"
                placeholder={t("Search widgets", "搜索组件")}
                aria-label={t("Search widgets", "搜索组件")}
            />

            {/* Logo */}
            {showLogo && (
                <div className="mb-6" style={{ width: logoWidth, maxWidth: 300 }}>
                    <img src={logoUrl} className="w-full h-auto filter grayscale brightness-70 opacity-70" alt="Logo" />
                </div>
            )}

            {/* Grid of widgets */}
            <div
                className="grid gap-4 justify-center"
                style={{
                    gridTemplateColumns: `repeat(${gridLayout.columns}, ${finalTileWidth}px)`,
                }}
            >
                {filteredWidgets.map((widget, index) => {
                    const displayLabel = localizeWidgetLabel(widget.label, t);
                    return (
                        <button
                            key={index}
                            aria-label={displayLabel}
                            onClick={() => model.handleWidgetSelect(widget)}
                            title={localizeWidgetDescription(widget, t)}
                            className={clsx(
                                "flex flex-col items-center justify-center cursor-pointer rounded-md p-2 text-center",
                                "transition-colors duration-150",
                                index === selectedIndex
                                    ? "bg-white/20 text-white"
                                    : "bg-white/5 hover:bg-white/10 text-secondary hover:text-white"
                            )}
                            style={{
                                width: finalTileWidth,
                                height: finalTileHeight,
                            }}
                        >
                            <div style={{ color: widget.color }}>
                                <i
                                    className={makeIconClass(widget.icon, true, {
                                        defaultIcon: "browser",
                                    })}
                                />
                            </div>
                            {gridLayout.showLabel && !isBlank(displayLabel) && (
                                <div className="mt-1 w-full text-[11px] leading-4 overflow-hidden text-ellipsis whitespace-nowrap">
                                    {displayLabel}
                                </div>
                            )}
                        </button>
                    );
                })}
                {!filteredWidgets.length && <p role="status">{t("No matching widgets.", "未找到匹配的组件。")}</p>}
            </div>

            {/* Search instructions */}
            <div className="mt-4 text-secondary text-xs">
                {filteredWidgets.length === 0 ? (
                    <span>{t("No widgets found. Press Escape to clear search.", "未找到组件，按 Esc 清空搜索。")}</span>
                ) : (
                    <span>
                        {searchTerm == ""
                            ? t(
                                  "Type to filter · Enter to launch · Arrow keys to navigate",
                                  "直接输入以筛选 · 按 Enter 打开 · 按方向键选择"
                              )
                            : t(
                                  `Searching "${searchTerm}" · Enter to launch`,
                                  `正在查找“${searchTerm}” · 按 Enter 打开`
                              )}
                    </span>
                )}
            </div>
        </div>
    );
}

export default LauncherView;
