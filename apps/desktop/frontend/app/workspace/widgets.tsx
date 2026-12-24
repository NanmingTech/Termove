// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { Tooltip } from "@/app/element/tooltip";
import { getPlacementForBlockDef } from "@/app/store/block-placement";
import { atoms, globalStore, refocusNode, WOS } from "@/app/store/global";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { SettingsKeyAtomFnType, useTermoveEnv, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import { shouldIncludeWidgetForWorkspace } from "@/app/workspace/widgetfilter";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { ExternalTileDragItemType } from "@/layout/lib/drag";
import { modalsModel } from "@/store/modalmodel";
import { fireAndForget, isBlank, makeIconClass } from "@/util/util";
import {
    autoUpdate,
    FloatingPortal,
    offset,
    shift,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import clsx from "clsx";
import { useAtomValue } from "jotai";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useDrag } from "react-dnd";
import { makeWidgetDragItem } from "./widget-drag";

export type WidgetsEnv = TermoveEnvSubset<{
    isDev: TermoveEnv["isDev"];
    isMacOS: TermoveEnv["isMacOS"];
    electron: {
        openBuilder: TermoveEnv["electron"]["openBuilder"];
    };
    rpc: {
        ListAllAppsCommand: TermoveEnv["rpc"]["ListAllAppsCommand"];
    };
    atoms: {
        fullConfigAtom: TermoveEnv["atoms"]["fullConfigAtom"];
        hasConfigErrors: TermoveEnv["atoms"]["hasConfigErrors"];
        workspaceId: TermoveEnv["atoms"]["workspaceId"];
        hasCustomAIPresetsAtom: TermoveEnv["atoms"]["hasCustomAIPresetsAtom"];
    };
    getSettingsKeyAtom: SettingsKeyAtomFnType<"app:tabbar" | "app:hideaibutton">;
    createBlock: TermoveEnv["createBlock"];
    createBlockAtLayoutPosition: TermoveEnv["createBlockAtLayoutPosition"];
    showContextMenu: TermoveEnv["showContextMenu"];
}>;

function sortByDisplayOrder(wmap: { [key: string]: WidgetConfigType }): WidgetConfigType[] {
    if (wmap == null) {
        return [];
    }
    const wlist = Object.values(wmap);
    wlist.sort((a, b) => {
        return (a["display:order"] ?? 0) - (b["display:order"] ?? 0);
    });
    return wlist;
}

type WidgetPropsType = {
    widget: WidgetConfigType;
    mode: "normal" | "compact" | "supercompact";
    env: WidgetsEnv;
};

const SingletonReuseWidgetViews = new Set([
    "preview",
    "git",
    "web",
    "sysinfo",
    "processviewer",
    "remotetools",
    "sessions",
    "waveconfig",
    "help",
]);

function findExistingBlockIdForWidget(widget: WidgetConfigType): string | null {
    const targetView = widget?.blockdef?.meta?.view;
    if (!targetView || !SingletonReuseWidgetViews.has(targetView)) {
        return null;
    }
    const tabId = globalStore.get(atoms.staticTabId);
    if (!tabId) {
        return null;
    }
    const tab = globalStore.get(WOS.getTermoveObjectAtom<Tab>(`tab:${tabId}`));
    const blockIds = tab?.blockids ?? [];
    for (const blockId of blockIds) {
        const block = globalStore.get(WOS.getTermoveObjectAtom<Block>(`block:${blockId}`));
        if (block?.meta?.view === targetView) {
            return blockId;
        }
    }
    return null;
}

async function handleWidgetSelect(
    widget: WidgetConfigType,
    env: WidgetsEnv,
    opts?: { forceNew?: boolean }
) {
    if (!opts?.forceNew) {
        const existingId = findExistingBlockIdForWidget(widget);
        if (existingId != null) {
            refocusNode(existingId);
            return;
        }
    }
    const blockDef = widget.blockdef;
    env.createBlock(blockDef, widget.magnified, false, getPlacementForBlockDef(blockDef));
}

const Widget = memo(({ widget, mode, env }: WidgetPropsType) => {
    const t = useUiText();
    const labels: Record<string, string> = {
        terminal: "终端",
        sessions: "跨设备会话",
        files: "文件",
        git: "Git",
        web: "网页",
        sysinfo: "系统信息",
        processes: "进程",
        remote: "远程运维",
        "Remote tools": "远程运维",
    };
    const englishLabels: Record<string, string> = {
        sessions: "Sessions",
        remote: "Remote",
    };
    const descriptions: Record<string, string> = {
        sessions: t(
            "Cross-device sessions: create persistent sessions and continue on phone or desktop (Shift+click or right-click to open another)",
            "跨设备会话：创建持久会话并在手机或另一台电脑继续（Shift+点击或右键可新开面板）"
        ),
        remote: t(
            "Remote Operations: SFTP file transfer, SSH tunnels, batch commands, RDP/VNC & serial",
            "远程运维：SFTP 双栏传文件、SSH 端口转发、多机执行、远程桌面与串口"
        ),
        "Remote tools": t(
            "Remote Operations: SFTP file transfer, SSH tunnels, batch commands, RDP/VNC & serial",
            "远程运维：SFTP 双栏传文件、SSH 端口转发、多机执行、远程桌面与串口"
        ),
    };
    const baseEnLabel = englishLabels[widget.label] ?? widget.label ?? "";
    const label = t(baseEnLabel, labels[widget.label] ?? widget.label ?? "");
    const tooltipText = descriptions[widget.label] ?? widget.description ?? label;
    const dragRef = useRef<HTMLDivElement>(null);
    const [{ isDragging }, drag] = useDrag(
        () => ({
            type: ExternalTileDragItemType,
            item: () => makeWidgetDragItem(widget, env.createBlockAtLayoutPosition),
            collect: (monitor) => ({ isDragging: monitor.isDragging() }),
        }),
        [widget, env]
    );

    useEffect(() => {
        drag(dragRef);
    }, [drag]);

    const handleContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const existingId = findExistingBlockIdForWidget(widget);
        const menu: ContextMenuItem[] = [];
        if (existingId != null) {
            menu.push({
                label: t(`Focus existing ${label}`, `切换到已打开的「${label}」`),
                click: () => refocusNode(existingId),
            });
        }
        menu.push({
            label: t(`Open new ${label} panel`, `新开一个「${label}」面板`),
            click: () => fireAndForget(() => handleWidgetSelect(widget, env, { forceNew: true })),
        });
        env.showContextMenu(menu, e);
    };

    return (
        <Tooltip content={tooltipText} placement="left" divRef={dragRef}
            divClassName={clsx("w-full", isDragging && "opacity-50", widget["display:hidden"] && "hidden")}>
            <button type="button" aria-label={label || widget.description} title={label}
                className={clsx("flex flex-col justify-center items-center w-full py-1.5 text-secondary rounded-sm hover:bg-hoverbg hover:text-white focus-visible:outline-accent cursor-pointer",
                    mode === "supercompact" ? "text-sm" : "text-lg")}
                onClick={(e) => handleWidgetSelect(widget, env, { forceNew: e.shiftKey })}
                onContextMenu={handleContextMenu}>
                <i style={{color: widget.color}} className={makeIconClass(widget.icon, true, { defaultIcon: "browser" })} />
                {mode === "normal" && label && <span className="text-[11px] leading-tight mt-0.5 w-full px-0.5 break-words text-center">{label}</span>}
            </button>
        </Tooltip>
    );
});
Widget.displayName = "Widget";

function calculateGridSize(appCount: number): number {
    if (appCount <= 4) return 2;
    if (appCount <= 9) return 3;
    if (appCount <= 16) return 4;
    if (appCount <= 25) return 5;
    return 6;
}

function SettingsTooltipContent({ hasConfigErrors }: { hasConfigErrors: boolean }) {
    const t = useUiText();
    if (!hasConfigErrors) {
        return t("Settings & Help", "设置与帮助");
    }
    return (
        <div className="flex flex-col p-1">
            <div className="mb-1">{t("Settings & Help", "设置与帮助")}</div>
            <div className="flex items-center gap-1 mt-0.5 text-error">
                <i className="fa fa-solid fa-circle-exclamation"></i>
                <span>{t("Config Errors", "配置错误")}</span>
            </div>
        </div>
    );
}

type FloatingWindowPropsType = {
    isOpen: boolean;
    onClose: () => void;
    referenceElement: HTMLElement;
    hasConfigErrors?: boolean;
};

const AppsFloatingWindow = memo(({ isOpen, onClose, referenceElement }: FloatingWindowPropsType) => {
    const t = useUiText();
    const [apps, setApps] = useState<AppInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const env = useTermoveEnv<WidgetsEnv>();

    const { refs, floatingStyles, context } = useFloating({
        open: isOpen,
        onOpenChange: onClose,
        placement: "left-start",
        middleware: [offset(-2), shift({ padding: 12 })],
        whileElementsMounted: autoUpdate,
        elements: {
            reference: referenceElement,
        },
    });

    const dismiss = useDismiss(context);
    const { getFloatingProps } = useInteractions([dismiss]);
    const handleOpenBuilder = useCallback(() => {
        env.electron.openBuilder(null);
        onClose();
    }, [onClose, env]);

    useEffect(() => {
        if (!isOpen) return;

        const fetchApps = async () => {
            setLoading(true);
            try {
                const allApps = await env.rpc.ListAllAppsCommand(TabRpcClient);
                const localApps = allApps
                    .filter((app) => !app.appid.startsWith("draft/"))
                    .sort((a, b) => {
                        const aName = a.appid.replace(/^local\//, "");
                        const bName = b.appid.replace(/^local\//, "");
                        return aName.localeCompare(bName);
                    });
                setApps(localApps);
            } catch (error) {
                console.error("Failed to fetch apps:", error);
                setApps([]);
            } finally {
                setLoading(false);
            }
        };

        fetchApps();
    }, [isOpen]);

    if (!isOpen) return null;

    const gridSize = calculateGridSize(apps.length);

    return (
        <FloatingPortal>
            <div
                ref={refs.setFloating}
                style={floatingStyles}
                {...getFloatingProps()}
                className="bg-modalbg border border-border rounded-lg shadow-xl z-50 overflow-hidden"
            >
                <div className="p-4">
                    {loading ? (
                        <div className="flex items-center justify-center p-8">
                            <i className="fa fa-solid fa-spinner fa-spin text-2xl text-muted"></i>
                        </div>
                    ) : apps.length === 0 ? (
                        <div className="text-muted text-sm p-4 text-center">{t("No local apps found", "未找到本地应用")}</div>
                    ) : (
                        <div
                            className="grid gap-3"
                            style={{
                                gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
                                maxWidth: `${gridSize * 80}px`,
                            }}
                        >
                            {apps.map((app) => {
                                const appMeta = app.manifest?.appmeta;
                                const displayName = app.appid.replace(/^local\//, "");
                                const icon = appMeta?.icon || "cube";
                                const iconColor = appMeta?.iconcolor || "white";

                                return (
                                    <div
                                        key={app.appid}
                                        className="flex flex-col items-center justify-center p-2 rounded hover:bg-hoverbg cursor-pointer transition-colors"
                                        onClick={() => {
                                            const blockDef: BlockDef = {
                                                meta: {
                                                    view: "tsunami",
                                                    controller: "tsunami",
                                                    "tsunami:appid": app.appid,
                                                },
                                            };
                                            env.createBlock(blockDef);
                                            onClose();
                                        }}
                                    >
                                        <div style={{ color: iconColor }} className="text-3xl mb-1">
                                            <i className={makeIconClass(icon, false)}></i>
                                        </div>
                                        <div className="text-xxs text-center text-secondary break-words w-full px-1">
                                            {displayName}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    className="w-full px-4 py-2 border-t border-border text-xs text-secondary text-center hover:bg-hoverbg hover:text-white transition-colors cursor-pointer flex items-center justify-center gap-2"
                    onClick={handleOpenBuilder}
                >
                    <i className="fa fa-solid fa-hammer"></i>
                    {t("Build/Edit Apps", "构建/编辑应用")}
                </button>
            </div>
        </FloatingPortal>
    );
});

const SettingsFloatingWindow = memo(
    ({ isOpen, onClose, referenceElement, hasConfigErrors }: FloatingWindowPropsType) => {
        const t = useUiText();
        const env = useTermoveEnv<WidgetsEnv>();
        const { refs, floatingStyles, context } = useFloating({
            open: isOpen,
            onOpenChange: onClose,
            placement: "left-start",
            middleware: [offset(-2), shift({ padding: 12 })],
            whileElementsMounted: autoUpdate,
            elements: {
                reference: referenceElement,
            },
        });

        const dismiss = useDismiss(context);
        const { getFloatingProps } = useInteractions([dismiss]);

        if (!isOpen) return null;

        const menuItems = [
            {
                icon: "laptop-mobile",
                label: t("Cross-device sessions", "跨设备会话"),
                onClick: () => {
                    const existing = findExistingBlockIdForWidget({
                        blockdef: { meta: { view: "sessions" } },
                    } as WidgetConfigType);
                    if (existing) {
                        refocusNode(existing);
                    } else {
                        env.createBlock({ meta: { view: "sessions" } }, false, true);
                    }
                    onClose();
                },
            },
            {
                icon: "stethoscope",
                label: t("Diagnostics and local data", "诊断与本地数据"),
                onClick: () => { onClose(); modalsModel.pushModal("DesktopDiagnostics"); },
            },
            {
                icon: "gear",
                label: t("Settings", "设置"),
                hasError: hasConfigErrors,
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "waveconfig",
                        },
                    };
                    env.createBlock(blockDef, false, true);
                    onClose();
                },
            },
            {
                icon: "lightbulb",
                label: t("Tips", "操作提示"),
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "tips",
                        },
                    };
                    env.createBlock(blockDef, true, true);
                    onClose();
                },
            },
            {
                icon: "lock",
                label: t("Secrets", "凭据"),
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "waveconfig",
                            file: "secrets",
                        },
                    };
                    env.createBlock(blockDef, false, true);
                    onClose();
                },
            },
            {
                icon: "book-open",
                label: t("Release Notes", "发布说明"),
                onClick: () => {
                    env.createBlock({ meta: { view: "help", file: "release" } }, false, true);
                    onClose();
                },
            },
            {
                icon: "circle-question",
                label: t("Help", "帮助"),
                onClick: () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "help",
                        },
                    };
                    env.createBlock(blockDef, false, true);
                    onClose();
                },
            },
        ];

        return (
            <FloatingPortal>
                <div
                    ref={refs.setFloating}
                    style={floatingStyles}
                    {...getFloatingProps()}
                    className="bg-modalbg border border-border rounded-lg shadow-xl p-2 z-50"
                >
                    {menuItems.map((item, idx) => (
                        <button
                            key={idx}
                            className="flex w-full items-center gap-3 px-3 py-2 rounded hover:bg-hoverbg cursor-pointer transition-colors text-secondary hover:text-white"
                            onClick={item.onClick}
                        >
                            <div className="text-lg w-5 flex justify-center">
                                <i className={makeIconClass(item.icon, false)}></i>
                            </div>
                            <div className="text-sm whitespace-nowrap">{item.label}</div>
                            {item.hasError && (
                                <i className="fa fa-solid fa-circle-exclamation text-error text-[14px] ml-auto"></i>
                            )}
                        </button>
                    ))}
                </div>
            </FloatingPortal>
        );
    }
);

SettingsFloatingWindow.displayName = "SettingsFloatingWindow";

const WidgetsAIButton = memo(({ mode }: { mode: "normal" | "compact" | "supercompact" }) => {
    const t = useUiText();
    const aiPanelOpen = useAtomValue(WorkspaceLayoutModel.getInstance().panelVisibleAtom);

    const onClick = () => {
        const currentVisible = WorkspaceLayoutModel.getInstance().getAIPanelVisible();
        WorkspaceLayoutModel.getInstance().setAIPanelVisible(!currentVisible);
    };

    const tooltip = aiPanelOpen
        ? t("Hide Termove AI (⌘⇧A)", "收起 Termove AI（⌘⇧A）")
        : t("Open Termove AI (⌘⇧A)", "打开 Termove AI（⌘⇧A）");

    return (
        <div className="w-full pb-1 mb-1 border-b border-white/10">
            <Tooltip content={tooltip} placement="left" divClassName="w-full">
                <button
                    type="button"
                    aria-label={t("Toggle Termove AI panel", "切换 Termove AI 面板")}
                    aria-expanded={aiPanelOpen}
                    aria-pressed={aiPanelOpen}
                    onClick={onClick}
                    className={clsx(
                        "flex flex-col justify-center items-center w-full py-1.5 rounded-sm transition-colors focus-visible:outline-accent cursor-pointer",
                        mode === "supercompact" ? "text-sm" : "text-lg",
                        aiPanelOpen
                            ? "bg-accent/15 text-accent hover:bg-accent/25"
                            : "text-secondary hover:bg-hoverbg hover:text-white"
                    )}
                >
                    <i className="fa fa-sparkles" aria-hidden="true" />
                    {mode === "normal" && <span className="text-xxs mt-0.5 w-full px-0.5 text-center">AI</span>}
                </button>
            </Tooltip>
        </div>
    );
});
WidgetsAIButton.displayName = "WidgetsAIButton";

const Widgets = memo(() => {
    const t = useUiText();
    const env = useTermoveEnv<WidgetsEnv>();
    const fullConfig = useAtomValue(env.atoms.fullConfigAtom);
    const hasConfigErrors = useAtomValue(env.atoms.hasConfigErrors);
    const workspaceId = useAtomValue(env.atoms.workspaceId);
    const tabBarPosition = useAtomValue(env.getSettingsKeyAtom("app:tabbar")) ?? "top";
    const hideAiButton = useAtomValue(env.getSettingsKeyAtom("app:hideaibutton"));
    const showSidebarAiToggle = env.isMacOS() && tabBarPosition === "left" && !hideAiButton;
    const [mode, setMode] = useState<"normal" | "compact" | "supercompact">("normal");
    const containerRef = useRef<HTMLDivElement>(null);
    const measurementRef = useRef<HTMLDivElement>(null);

    const featureTermoveAppBuilder = fullConfig?.settings?.["feature:waveappbuilder"] ?? false;
    const widgetsMap = fullConfig?.widgets ?? {};
    const filteredWidgets = Object.fromEntries(
        Object.entries(widgetsMap).filter(([_key, widget]) => shouldIncludeWidgetForWorkspace(widget, workspaceId))
    );
    const widgets = sortByDisplayOrder(filteredWidgets);

    const [isAppsOpen, setIsAppsOpen] = useState(false);
    const appsButtonRef = useRef<HTMLButtonElement>(null);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const settingsButtonRef = useRef<HTMLButtonElement>(null);

    const checkModeNeeded = useCallback(() => {
        if (!containerRef.current || !measurementRef.current) return;

        const containerHeight = containerRef.current.clientHeight;
        const normalHeight = measurementRef.current.scrollHeight;
        const gracePeriod = 10;

        let newMode: "normal" | "compact" | "supercompact" = "normal";

        if (normalHeight > containerHeight - gracePeriod) {
            newMode = "compact";

            // Calculate total widget count for supercompact check
            const totalWidgets = (widgets?.length || 0) + 1 + (showSidebarAiToggle ? 1 : 0);
            const minHeightPerWidget = 32;
            const requiredHeight = totalWidgets * minHeightPerWidget;

            if (requiredHeight > containerHeight) {
                newMode = "supercompact";
            }
        }

        if (newMode !== mode) {
            setMode(newMode);
        }
    }, [mode, widgets, showSidebarAiToggle]);

    useEffect(() => {
        const resizeObserver = new ResizeObserver(() => {
            checkModeNeeded();
        });

        if (containerRef.current) {
            resizeObserver.observe(containerRef.current);
        }

        return () => {
            resizeObserver.disconnect();
        };
    }, [checkModeNeeded]);

    useEffect(() => {
        checkModeNeeded();
    }, [widgets, checkModeNeeded]);

    const handleWidgetsBarContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        const menu: ContextMenuItem[] = [
            {
                label: t("Edit widgets.json", "编辑工具栏配置 (widgets.json)"),
                click: () => {
                    fireAndForget(async () => {
                        const blockDef: BlockDef = {
                            meta: {
                                view: "waveconfig",
                                file: "widgets.json",
                            },
                        };
                        await env.createBlock(blockDef, false, true);
                    });
                },
            },
        ];
        env.showContextMenu(menu, e);
    };

    return (
        <>
            <div
                ref={containerRef}
                className={clsx("flex flex-col overflow-hidden py-1 -ml-1 select-none shrink-0", mode === "normal" ? "w-16" : "w-12")}
                onContextMenu={handleWidgetsBarContextMenu}
            >
                {mode === "supercompact" ? (
                    <>
                        {showSidebarAiToggle && <WidgetsAIButton mode={mode} />}
                        <div className="grid grid-cols-2 gap-0 w-full">
                            {widgets?.map((data, idx) => (
                                <Widget key={`widget-${idx}`} widget={data} mode={mode} env={env} />
                            ))}
                        </div>
                        <div className="flex-grow" />
                        <div className="grid grid-cols-2 gap-0 w-full">
                            {env.isDev() || featureTermoveAppBuilder ? (
                                <button type="button" aria-label={t("Local TermoveApps", "本机应用")}
                                    ref={appsButtonRef}
                                    className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-sm overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                    onClick={() => setIsAppsOpen(!isAppsOpen)}
                                >
                                    <Tooltip content={t("Local TermoveApps", "本机应用")} placement="left" disable={isAppsOpen}>
                                        <div>
                                            <i className={makeIconClass("cube", true)}></i>
                                        </div>
                                    </Tooltip>
                                </button>
                            ) : null}
                            <button type="button" aria-label={t("Settings & Help", "设置与帮助")}
                                ref={settingsButtonRef}
                                className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-sm overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                            >
                                <Tooltip
                                    content={<SettingsTooltipContent hasConfigErrors={hasConfigErrors} />}
                                    placement="left"
                                    disable={isSettingsOpen}
                                >
                                    <div className="relative">
                                        <i className={makeIconClass("gear", true)}></i>
                                        {hasConfigErrors && (
                                            <i className="fa fa-solid fa-circle-exclamation text-error absolute top-0 right-0 text-[10px] pointer-events-none"></i>
                                        )}
                                    </div>
                                </Tooltip>
                            </button>
                        </div>
                    </>
                ) : (
                    <>
                        {showSidebarAiToggle && <WidgetsAIButton mode={mode} />}
                        {widgets?.map((data, idx) => (
                            <Widget key={`widget-${idx}`} widget={data} mode={mode} env={env} />
                        ))}
                        <div className="flex-grow" />
                        {env.isDev() || featureTermoveAppBuilder ? (
                            <button type="button" aria-label={t("Local TermoveApps", "本机应用")}
                                ref={appsButtonRef}
                                className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-lg overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                                onClick={() => setIsAppsOpen(!isAppsOpen)}
                            >
                                <Tooltip content={t("Local TermoveApps", "本机应用")} placement="left" disable={isAppsOpen}>
                                    <div className="flex flex-col items-center w-full">
                                        <div>
                                            <i className={makeIconClass("cube", true)}></i>
                                        </div>
                                        {mode === "normal" && (
                                            <div className="text-xxs mt-0.5 w-full px-0.5 text-center whitespace-nowrap overflow-hidden text-ellipsis">
                                                {t("apps", "应用")}
                                            </div>
                                        )}
                                    </div>
                                </Tooltip>
                            </button>
                        ) : null}
                        <button type="button" aria-label={t("Settings & Help", "设置与帮助")}
                            ref={settingsButtonRef}
                            className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-secondary text-lg overflow-hidden rounded-sm hover:bg-hoverbg hover:text-white cursor-pointer"
                            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                        >
                            <Tooltip
                                content={<SettingsTooltipContent hasConfigErrors={hasConfigErrors} />}
                                placement="left"
                                disable={isSettingsOpen}
                            >
                                <div className="flex flex-col items-center w-full">
                                    <div className="relative">
                                        <i className={makeIconClass("gear", true)}></i>
                                        {hasConfigErrors && (
                                            <i
                                                className={`fa fa-solid fa-circle-exclamation text-error absolute top-0 right-[-4px] pointer-events-none ${mode === "normal" ? "text-[14px]" : "text-[12px]"}`}
                                            ></i>
                                        )}
                                    </div>
                                    {mode === "normal" && (
                                        <div className="text-xxs mt-0.5 w-full px-0.5 text-center whitespace-nowrap overflow-hidden text-ellipsis">
                                            {t("settings", "设置")}
                                        </div>
                                    )}
                                </div>
                            </Tooltip>
                        </button>
                    </>
                )}
                {env.isDev() ? (
                    <div
                        className="flex justify-center items-center w-full py-1 text-accent text-[30px]"
                        title={t("Running Termove Dev Build", "当前正在运行 Termove 开发构建")}
                    >
                        <i className="fa fa-brands fa-dev fa-fw" />
                    </div>
                ) : null}
            </div>
            {(env.isDev() || featureTermoveAppBuilder) && appsButtonRef.current && (
                <AppsFloatingWindow
                    isOpen={isAppsOpen}
                    onClose={() => setIsAppsOpen(false)}
                    referenceElement={appsButtonRef.current}
                />
            )}
            {settingsButtonRef.current && (
                <SettingsFloatingWindow
                    isOpen={isSettingsOpen}
                    onClose={() => setIsSettingsOpen(false)}
                    referenceElement={settingsButtonRef.current}
                    hasConfigErrors={hasConfigErrors}
                />
            )}

            <div
                ref={measurementRef} inert aria-hidden="true"
                className="flex flex-col w-16 py-1 -ml-1 select-none absolute -z-10 opacity-0 pointer-events-none"
            >
                {showSidebarAiToggle && (
                    <div className="flex flex-col justify-center items-center w-full py-1.5 mb-1 border-b border-white/10 text-lg">
                        <i className="fa fa-sparkles" />
                        <div className="text-xxs mt-0.5 w-full px-0.5 text-center">AI</div>
                    </div>
                )}
                {widgets?.map((data, idx) => (
                    <Widget key={`measurement-widget-${idx}`} widget={data} mode="normal" env={env} />
                ))}
                <div className="flex-grow" />
                <div className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-lg">
                    <div>
                        <i className={makeIconClass("gear", true)}></i>
                    </div>
                    <div className="text-xxs mt-0.5 w-full px-0.5 text-center">settings</div>
                </div>
                {env.isDev() ? (
                    <div className="flex flex-col justify-center items-center w-full py-1.5 pr-0.5 text-lg">
                        <div>
                            <i className={makeIconClass("cube", true)}></i>
                        </div>
                        <div className="text-xxs mt-0.5 w-full px-0.5 text-center">apps</div>
                    </div>
                ) : null}
                {env.isDev() ? (
                    <div
                        className="flex justify-center items-center w-full py-1 text-accent text-[30px]"
                        title={t("Running Termove Dev Build", "当前正在运行 Termove 开发构建")}
                    >
                        <i className="fa fa-brands fa-dev fa-fw" />
                    </div>
                ) : null}
            </div>
        </>
    );
});

export { Widgets };
