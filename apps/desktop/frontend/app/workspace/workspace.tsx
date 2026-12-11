// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { AIPanel } from "@/app/aipanel/aipanel";
import { ErrorBoundary } from "@/app/element/errorboundary";
import { CenteredDiv } from "@/app/element/quickelems";
import { ModalsRenderer } from "@/app/modals/modalsrenderer";
import { TabBar } from "@/app/tab/tabbar";
import { TabContent } from "@/app/tab/tabcontent";
import { VTabBar } from "@/app/tab/vtabbar";
import { WorkspaceFileTransferStatus } from "@/app/workspace/file-transfer-status";
import { WorkspaceSysinfoStatus } from "@/app/workspace/sysinfo-status";
import { Widgets } from "@/app/workspace/widgets";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { atoms, getApi, getSettingsKeyAtom } from "@/store/global";
import { isMacOS } from "@/util/platformutil";
import { useAtomValue } from "jotai";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ImperativePanelGroupHandle, Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";

const MacOSTabBarSpacer = memo(() => {
    return (
        <div
            className="w-full shrink-0"
            style={
                {
                    height: "calc(8px * var(--zoomfactor-inv))",
                    WebkitAppRegion: "drag",
                    backdropFilter: "blur(20px)",
                    background: "rgba(0, 0, 0, 0.35)",
                } as React.CSSProperties
            }
        />
    );
});
MacOSTabBarSpacer.displayName = "MacOSTabBarSpacer";

const WorkspaceElem = memo(() => {
    const workspaceLayoutModel = WorkspaceLayoutModel.getInstance();
    const tabId = useAtomValue(atoms.staticTabId);
    const ws = useAtomValue(atoms.workspace);
    const hideStatus = useAtomValue(getSettingsKeyAtom("app:hidestatusbar"));
    const tabBarPosition = useAtomValue(getSettingsKeyAtom("app:tabbar")) ?? "top";
    const showLeftTabBar = tabBarPosition === "left";
    const aiPanelVisible = useAtomValue(workspaceLayoutModel.panelVisibleAtom);
    const widgetsSidebarVisible = useAtomValue(workspaceLayoutModel.widgetsSidebarVisibleAtom);
    const groupRef = useRef<ImperativePanelGroupHandle>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [containerWidth, setContainerWidth] = useState(window.innerWidth);
    const width = Math.max(1, containerWidth - (showLeftTabBar ? 2 : 0) - (aiPanelVisible ? 2 : 0));
    const [tabs, content, ai] = workspaceLayoutModel.getPanelLayout(width, showLeftTabBar, aiPanelVisible);
    const limits = workspaceLayoutModel.getPanelLimits(width, showLeftTabBar, aiPanelVisible);

    useLayoutEffect(() => {
        const container = containerRef.current;
        const measure = () => setContainerWidth(container.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(container);
        return () => observer.disconnect();
    }, [tabId]);

    useLayoutEffect(() => {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const panels = containerRef.current.querySelectorAll<HTMLElement>(":scope > [data-panel-group] > [data-panel]");
        const clear = () => panels.forEach((panel) => panel.style.removeProperty("transition"));
        panels.forEach((panel) => { panel.style.transition = "flex-grow 0.2s ease-in-out"; });
        const timer = window.setTimeout(clear, 220);
        return () => { window.clearTimeout(timer); clear(); };
    }, [showLeftTabBar, aiPanelVisible]);

    useLayoutEffect(() => {
        const restoreLayout = () => groupRef.current?.setLayout(
            workspaceLayoutModel.getPanelLayout(width, showLeftTabBar, aiPanelVisible)
        );
        restoreLayout();
        const onFocus = () => {
            workspaceLayoutModel.syncVTabWidthFromMeta();
            restoreLayout();
        };
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, [width, showLeftTabBar, aiPanelVisible, tabId, workspaceLayoutModel]);

    useEffect(() => {
        getApi().setTermoveAIOpen(workspaceLayoutModel.getAIPanelVisible());
    }, []);

    function saveWidth(panel: "tabs" | "ai") {
        if (panel === "ai" ? !workspaceLayoutModel.getAIPanelVisible() : !showLeftTabBar) return;
        const sizes = groupRef.current?.getLayout();
        if (!sizes) return;
        const pixels = Math.round(width * sizes[panel === "ai" ? 2 : 0] / 100);
        if (pixels <= 0) return;
        const save = panel === "ai"
            ? workspaceLayoutModel.saveAIWidth(pixels)
            : workspaceLayoutModel.saveVTabWidth(pixels);
        save.catch((error) => console.warn("Could not save panel width:", error));
    }

    function saveKeyboardResize(key: string, panel: "tabs" | "ai") {
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) saveWidth(panel);
    }

    const handleClass = "w-[2px] bg-transparent hover:bg-zinc-500/20 transition-colors";

    return (
        <div className="flex flex-col w-full flex-grow overflow-hidden">
            {!(showLeftTabBar && isMacOS()) && <TabBar key={ws.oid} workspace={ws} noTabs={showLeftTabBar} />}
            {showLeftTabBar && isMacOS() && <MacOSTabBarSpacer />}
            <div className="flex flex-row flex-grow min-h-0 overflow-hidden">
                <ErrorBoundary key={tabId}>
                    <div ref={containerRef} className="flex-1 min-w-0">
                        <PanelGroup direction="horizontal" ref={groupRef}>
                            <Panel id="vertical-tabs" order={0} defaultSize={tabs} minSize={limits.minTabs} maxSize={limits.maxTabs}>
                                {showLeftTabBar && <VTabBar workspace={ws} />}
                            </Panel>
                            <PanelResizeHandle aria-label="Resize vertical tabs" disabled={!showLeftTabBar}
                                tabIndex={showLeftTabBar ? 0 : -1} className={showLeftTabBar ? handleClass : "hidden"}
                                onDragging={(dragging) => { if (!dragging) saveWidth("tabs"); }}
                                onKeyUp={(e) => saveKeyboardResize(e.key, "tabs")} />
                            <Panel id="workspace-content" order={1} defaultSize={content} minSize={20}>
                                {tabId === "" ? <CenteredDiv>No Active Tab</CenteredDiv> : (
                                    <div className="flex h-full min-w-0 flex-col">
                                        <TabContent key={tabId} tabId={tabId} noTopPadding={showLeftTabBar && isMacOS()} />
                                        {!hideStatus && <WorkspaceSysinfoStatus key={`sysinfo-status-${tabId}`} tabId={tabId} />}
                                        <WorkspaceFileTransferStatus />
                                    </div>
                                )}
                            </Panel>
                            <PanelResizeHandle aria-label="Resize AI panel" disabled={!aiPanelVisible}
                                tabIndex={aiPanelVisible ? 0 : -1} className={aiPanelVisible ? handleClass : "hidden"}
                                onDragging={(dragging) => { if (!dragging) saveWidth("ai"); }}
                                onKeyUp={(e) => saveKeyboardResize(e.key, "ai")} />
                            <Panel id="ai-panel" order={2} defaultSize={ai} minSize={limits.minAI} maxSize={limits.maxAI}>
                                <div className="w-full h-full pl-0.5">
                                    {tabId !== "" && <AIPanel roundTopLeft />}
                                </div>
                            </Panel>
                        </PanelGroup>
                    </div>
                    {tabId !== "" && widgetsSidebarVisible && <Widgets />}
                    <ModalsRenderer />
                </ErrorBoundary>
            </div>
        </div>
    );
});

WorkspaceElem.displayName = "WorkspaceElem";

export { WorkspaceElem as Workspace };
