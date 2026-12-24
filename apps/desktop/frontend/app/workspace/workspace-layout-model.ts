// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { TermoveAIModel } from "@/app/aipanel/waveai-model";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getLayoutModelForStaticTab } from "@/layout/lib/layoutModelHooks";
import { atoms, getApi, getOrefMetaKeyAtom, recordTEvent, refocusNode } from "@/store/global";
import * as jotai from "jotai";

const AIPanel_DefaultWidth = 300;
const AIPanel_DefaultWidthRatio = 0.33;
const AIPanel_MinWidth = 300;
const AIPanel_MaxWidthRatio = 0.66;

const VTabBar_DefaultWidth = 220;
const VTabBar_MinWidth = 110;
const VTabBar_MaxWidth = 280;

class WorkspaceLayoutModel {
    private static instance: WorkspaceLayoutModel | null = null;

    panelVisibleAtom = jotai.atom(false);
    widgetsSidebarVisibleAtom: jotai.Atom<boolean>;
    private aiPanelWidth: number | null = null;
    private vtabWidth = VTabBar_DefaultWidth;
    private focusTimeoutRef: NodeJS.Timeout | null = null;

    private constructor() {
        this.widgetsSidebarVisibleAtom = jotai.atom(
            (get) =>
                get(getOrefMetaKeyAtom(WOS.makeORef("workspace", this.getWorkspaceId()), "layout:widgetsvisible")) ??
                true
        );
        this.initializeFromMeta();
    }

    static getInstance(): WorkspaceLayoutModel {
        if (!WorkspaceLayoutModel.instance) {
            WorkspaceLayoutModel.instance = new WorkspaceLayoutModel();
        }
        return WorkspaceLayoutModel.instance;
    }

    // ---- Meta / persistence helpers ----

    private getTabId(): string {
        return globalStore.get(atoms.staticTabId);
    }

    private getWorkspaceId(): string {
        return globalStore.get(atoms.workspace)?.oid ?? "";
    }

    private getPanelOpenAtom(): jotai.Atom<boolean> {
        return getOrefMetaKeyAtom(WOS.makeORef("tab", this.getTabId()), "waveai:panelopen");
    }

    private getPanelWidthAtom(): jotai.Atom<number> {
        return getOrefMetaKeyAtom(WOS.makeORef("tab", this.getTabId()), "waveai:panelwidth");
    }

    private getVTabBarWidthAtom(): jotai.Atom<number> {
        return getOrefMetaKeyAtom(WOS.makeORef("workspace", this.getWorkspaceId()), "layout:vtabbarwidth");
    }

    private initializeFromMeta(): void {
        try {
            const savedVisible = globalStore.get(this.getPanelOpenAtom());
            const savedAIWidth = globalStore.get(this.getPanelWidthAtom());
            const savedVTabWidth = globalStore.get(this.getVTabBarWidthAtom());
            globalStore.set(this.panelVisibleAtom, Boolean(savedVisible));
            this.aiPanelWidth = savedAIWidth ?? null;
            if (savedVTabWidth != null && savedVTabWidth > 0) {
                this.vtabWidth = savedVTabWidth;
            }
        } catch (e) {
            console.warn("Failed to initialize from tab meta:", e);
        }
    }

    syncFromActiveTabMeta(): void {
        if (this.focusTimeoutRef != null) {
            clearTimeout(this.focusTimeoutRef);
            this.focusTimeoutRef = null;
        }
        this.initializeFromMeta();
        getApi().setTermoveAIOpen(this.getAIPanelVisible());
    }

    getPanelLimits(width: number, showTabs: boolean, showAI: boolean) {
        const percent = (px: number) => (px / width) * 100;
        const maxTabs = showTabs ? Math.min(25, percent(VTabBar_MaxWidth)) : 0;
        // On compact viewports (e.g. 1280x720), keep the main workspace dominant (>= 60%) so
        // terminals and Remote Ops panels remain readable and never clip behind the AI drawer.
        const compactViewport = width <= 1360;
        const effectiveMinAI = compactViewport ? 250 : AIPanel_MinWidth;
        const effectiveMaxAIRatio = compactViewport ? 0.36 : AIPanel_MaxWidthRatio;
        const maxAI = showAI ? Math.min(effectiveMaxAIRatio * 100, 75 - maxTabs) : 0;
        return {
            minTabs: Math.min(percent(VTabBar_MinWidth), maxTabs),
            maxTabs,
            minAI: Math.min(percent(effectiveMinAI), maxAI),
            maxAI,
        };
    }

    getPanelLayout(width: number, showTabs: boolean, showAI: boolean): number[] {
        const limits = this.getPanelLimits(width, showTabs, showAI);
        const activeLayoutModel = getLayoutModelForStaticTab();
        const openLeafCount = activeLayoutModel ? globalStore.get(activeLayoutModel.numLeafs) : 0;
        const compactViewport = width <= 1360;
        const autoAIWidth = compactViewport
            ? Math.min(340, Math.max(260, width * 0.28))
            : openLeafCount >= 3
              ? Math.min(360, Math.max(AIPanel_DefaultWidth, width * 0.25))
              : Math.max(AIPanel_DefaultWidth, width * AIPanel_DefaultWidthRatio);
        const desiredAI = this.aiPanelWidth ?? autoAIWidth;
        const tabs = Math.min(limits.maxTabs, Math.max(limits.minTabs, (this.vtabWidth / width) * 100));
        const ai = Math.min(limits.maxAI, Math.max(limits.minAI, (desiredAI / width) * 100));
        return [tabs, 100 - tabs - ai, ai];
    }

    saveAIWidth(width: number) {
        this.aiPanelWidth = width;
        return RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("tab", this.getTabId()),
            meta: { "waveai:panelwidth": width },
        });
    }

    saveVTabWidth(width: number) {
        this.vtabWidth = width;
        return RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("workspace", this.getWorkspaceId()),
            meta: { "layout:vtabbarwidth": width },
        });
    }

    syncVTabWidthFromMeta() {
        const width = globalStore.get(this.getVTabBarWidthAtom());
        if (width > 0) this.vtabWidth = width;
    }

    getAIPanelVisible(): boolean {
        return globalStore.get(this.panelVisibleAtom);
    }

    // ---- Toggle visibility ----

    setAIPanelVisible(visible: boolean, opts?: { nofocus?: boolean }): void {
        if (this.focusTimeoutRef != null) {
            clearTimeout(this.focusTimeoutRef);
            this.focusTimeoutRef = null;
        }
        const wasVisible = this.getAIPanelVisible();
        if (visible && !wasVisible) {
            recordTEvent("action:openwaveai");
        }
        globalStore.set(this.panelVisibleAtom, visible);
        getApi().setTermoveAIOpen(visible);
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("tab", this.getTabId()),
            meta: { "waveai:panelopen": visible },
        });

        if (visible) {
            if (!opts?.nofocus) {
                this.focusTimeoutRef = setTimeout(() => {
                    TermoveAIModel.getInstance().focusInput();
                    this.focusTimeoutRef = null;
                }, 350);
            }
        } else {
            const layoutModel = getLayoutModelForStaticTab();
            const focusedNode = globalStore.get(layoutModel.focusedNode);
            if (focusedNode == null) {
                layoutModel.focusFirstNode();
                return;
            }
            const blockId = focusedNode?.data?.blockId;
            if (blockId != null) {
                refocusNode(blockId);
            }
        }
    }
}

export { WorkspaceLayoutModel };
