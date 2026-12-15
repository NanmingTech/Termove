// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Block } from "@/app/block/block";
import { useUiText } from "@/app/store/ui-language";
import { CenteredDiv } from "@/element/quickelems";
import {
    ContentRenderer,
    getLayoutModelForTabById,
    LayoutModel,
    NodeModel,
    PreviewRenderer,
    TileLayout,
} from "@/layout/index";
import { TileLayoutContents } from "@/layout/lib/types";
import { atoms, getApi, getBlockComponentModel } from "@/store/global";
import * as services from "@/store/services";
import * as WOS from "@/store/wos";
import { cn, makeIconClass, useAtomValueSafe } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import * as React from "react";
import { useEffect, useMemo } from "react";

const tileGapSizeAtom = atom((get) => {
    const settings = get(atoms.settingsAtom);
    return settings["window:tilegapsize"];
});

function getPanelFallbackInfo(
    meta: MetaType | undefined,
    t: (en: string, zh: string) => string
): { label: string; icon: string } {
    const view = meta?.view ?? "";
    switch (view) {
        case "preview": {
            const rawFile = typeof meta?.file === "string" ? meta.file.trim() : "";
            const base = rawFile.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
            if (meta?.edit && base) {
                return { label: `${t("Edit", "编辑")} · ${base}`, icon: "file-pen" };
            }
            if (base && base !== "~" && base.includes(".") && !base.startsWith(".")) {
                return { label: base, icon: "file-lines" };
            }
            return { label: t("Files", "文件"), icon: "folder" };
        }
        case "term":
            return { label: t("Terminal", "终端"), icon: "terminal" };
        case "git":
            return { label: "Git", icon: "code-branch" };
        case "gitdiff":
            return { label: t("Git Diff", "Git 差异"), icon: "code-compare" };
        case "waveconfig":
            return { label: t("Settings", "设置"), icon: "gear" };
        case "web":
            return { label: t("Web", "网页"), icon: "globe" };
        case "sysinfo":
            return { label: t("Sysinfo", "系统监控"), icon: "chart-line" };
        case "processviewer":
            return { label: t("Processes", "进程"), icon: "microchip" };
        case "remotetools":
            return { label: t("Remote Ops", "远程运维"), icon: "server" };
        case "sessions":
            return { label: t("Sessions", "会话"), icon: "tower-broadcast" };
        case "tips":
            return { label: t("Tips", "操作提示"), icon: "lightbulb" };
        case "help":
            return { label: t("Help", "帮助"), icon: "circle-question" };
        default:
            return { label: view || t("Panel", "面板"), icon: "square" };
    }
}

const PanelSwitcherChip = React.memo(
    ({
        entry,
        index,
        isFocused,
        layoutModel,
    }: {
        entry: LeafOrderEntry;
        index: number;
        isFocused: boolean;
        layoutModel: LayoutModel;
    }) => {
        const t = useUiText();
        const [blockData] = WOS.useTermoveObjectValue<Block>(WOS.makeORef("block", entry.blockid));
        const viewModel = getBlockComponentModel(entry.blockid)?.viewModel;
        const vmName = useAtomValueSafe(viewModel?.viewName);
        const vmIcon = useAtomValueSafe(viewModel?.viewIcon);
        const fallback = getPanelFallbackInfo(blockData?.meta, t);
        const label =
            blockData?.meta?.view === "preview"
                ? fallback.label
                : (typeof vmName === "string" && vmName.trim() ? vmName : fallback.label);
        const iconName = typeof vmIcon === "string" && vmIcon.trim() ? vmIcon : fallback.icon;

        return (
            <button
                type="button"
                onClick={() => layoutModel.focusNode(entry.nodeid)}
                title={t(`Switch to panel ${index + 1}: ${label}`, `切换到面板 ${index + 1}：${label}`)}
                className={cn(
                    "flex h-[20px] shrink-0 cursor-pointer items-center gap-1.5 rounded px-2 text-[11px] font-medium transition-colors select-none",
                    isFocused
                        ? "border border-accent/50 bg-accent/20 text-primary"
                        : "border border-white/10 bg-white/[0.04] text-secondary hover:bg-white/[0.1] hover:text-primary"
                )}
            >
                <span className="font-mono text-[10px] opacity-65">{index + 1}</span>
                <i className={cn(makeIconClass(iconName, false), "text-[10px]")} aria-hidden="true" />
                <span className="max-w-[130px] truncate">{label}</span>
            </button>
        );
    }
);
PanelSwitcherChip.displayName = "PanelSwitcherChip";

const PanelSwitcherBar = React.memo(({ tabAtom }: { tabAtom: ReturnType<typeof WOS.getTermoveObjectAtom<Tab>> }) => {
    const t = useUiText();
    const tabData = useAtomValue(tabAtom);
    const layoutModel = tabData?.oid ? getLayoutModelForTabById(tabData.oid) : undefined;
    const leafOrder = useAtomValueSafe(layoutModel?.leafOrder) ?? [];
    const focusedNode = useAtomValueSafe(layoutModel?.focusedNode);
    const overflow = useAtomValueSafe(layoutModel?.layoutOverflowAtom);

    if (!layoutModel || (leafOrder.length < 3 && !overflow?.isOverflowing)) {
        return null;
    }

    return (
        <div
            role="toolbar"
            aria-label={t("Open panels", "已打开的面板")}
            className="flex h-[26px] w-full shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/20 px-2"
        >
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-hide-until-hover">
                {leafOrder.map((entry, idx) => (
                    <PanelSwitcherChip
                        key={entry.nodeid}
                        entry={entry}
                        index={idx}
                        isFocused={focusedNode?.id === entry.nodeid}
                        layoutModel={layoutModel}
                    />
                ))}
            </div>
            <div className="flex shrink-0 items-center gap-2">
                {overflow?.isOverflowing && (
                    <span className="hidden text-[10px] text-secondary @w600:inline">
                        {t("Click or scroll horizontally to view all panels", "点击或横向滚动查看全部面板")}
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => layoutModel.resetColumnWidths()}
                    title={t("Rebalance all panel widths", "将各面板恢复为均衡可读宽度")}
                    className="flex h-[20px] shrink-0 cursor-pointer items-center gap-1 rounded border border-white/15 bg-white/[0.04] px-2 text-[11px] text-secondary transition-colors hover:bg-white/[0.1] hover:text-primary"
                >
                    <i className="fa-solid fa-arrows-left-right text-[10px]" aria-hidden="true" />
                    <span>{t("Reset widths", "均衡宽度")}</span>
                </button>
            </div>
        </div>
    );
});
PanelSwitcherBar.displayName = "PanelSwitcherBar";

const TabContent = React.memo(
    ({ tabId, isActive = true, noTopPadding }: { tabId: string; isActive?: boolean; noTopPadding?: boolean }) => {
        const t = useUiText();
        const oref = useMemo(() => WOS.makeORef("tab", tabId), [tabId]);
        const loadingAtom = useMemo(() => WOS.getTermoveObjectLoadingAtom(oref), [oref]);
        const tabLoading = useAtomValue(loadingAtom);
        const tabAtom = useMemo(() => WOS.getTermoveObjectAtom<Tab>(oref), [oref]);
        const tabData = useAtomValue(tabAtom);
        const tileGapSize = useAtomValue(tileGapSizeAtom);

        useEffect(() => {
            if (!isActive) {
                return;
            }
            getLayoutModelForTabById(tabId)?.onContainerResize();
            const rafId = requestAnimationFrame(() => {
                getLayoutModelForTabById(tabId)?.onContainerResize();
            });
            return () => cancelAnimationFrame(rafId);
        }, [isActive, tabId]);

        const tileLayoutContents = useMemo(() => {
            const renderContent: ContentRenderer = (nodeModel: NodeModel) => {
                return <Block key={nodeModel.blockId} nodeModel={nodeModel} preview={false} />;
            };

            const renderPreview: PreviewRenderer = (nodeModel: NodeModel) => {
                return <Block key={nodeModel.blockId} nodeModel={nodeModel} preview={true} />;
            };

            function onNodeDelete(data: TabLayoutData) {
                return services.ObjectService.DeleteBlock(data.blockId);
            }

            return {
                renderContent,
                renderPreview,
                tabId,
                canCloseNode: (data: TabLayoutData) =>
                    getBlockComponentModel(data.blockId)?.viewModel?.confirmDiscardChanges?.() ?? true,
                onNodeDelete,
                gapSizePx: tileGapSize,
            } as TileLayoutContents;
        }, [tabId, tileGapSize]);

        let innerContent;

        if (tabLoading) {
            innerContent = <CenteredDiv>{t("Loading tab…", "正在加载标签页…")}</CenteredDiv>;
        } else if (!tabData) {
            innerContent = <CenteredDiv>{t("Tab not found", "未找到标签页")}</CenteredDiv>;
        } else {
            innerContent = (
                <>
                    <PanelSwitcherBar tabAtom={tabAtom} />
                    <div className="relative flex min-h-0 flex-1 w-full">
                        <TileLayout
                            key={tabId}
                            contents={tileLayoutContents}
                            tabAtom={tabAtom}
                            getCursorPoint={getApi().getCursorPoint}
                        />
                    </div>
                </>
            );
        }

        return (
            <div
                className={`flex flex-col flex-grow min-h-0 w-full items-center justify-center overflow-hidden relative ${noTopPadding ? "" : "pt-[3px]"} pr-[3px]`}
            >
                {innerContent}
            </div>
        );
    }
);

export { TabContent };
