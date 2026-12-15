// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { deleteTabModelForTab } from "@/app/store/tab-model";
import { unregisterTabRpcRoute } from "@/app/store/wshrpcutil";
import { FileTransferModel } from "@/app/workspace/file-transfer";
import { deleteLayoutModelForTab, getExistingLayoutModelForTabById } from "@/layout/index";
import { getAllBlockComponentModels, getBlockComponentModel, globalStore } from "@/store/global";
import * as WOS from "@/store/wos";
import { atom, PrimitiveAtom } from "jotai";

export const mountedTabIdsAtom = atom<string[]>([]) as PrimitiveAtom<string[]>;

export function collectBlockIdsForTab(tabId: string): Set<string> {
    const ids = new Set<string>();
    if (!tabId) {
        return ids;
    }
    const tabData = WOS.getObjectValue<Tab>(WOS.makeORef("tab", tabId));
    for (const blockId of tabData?.blockids ?? []) {
        if (blockId) {
            ids.add(blockId);
        }
    }
    const layoutModel = getExistingLayoutModelForTabById(tabId);
    if (layoutModel) {
        for (const leaf of globalStore.get(layoutModel.leafs) ?? []) {
            if (leaf?.data?.blockId) {
                ids.add(leaf.data.blockId);
            }
        }
        const ephemeral = globalStore.get(layoutModel.ephemeralNode);
        if (ephemeral?.data?.blockId) {
            ids.add(ephemeral.data.blockId);
        }
    }
    return ids;
}

export function hasActiveTransfersForTab(tabId?: string): boolean {
    if (FileTransferModel.getInstance().hasRunningTransfers(tabId)) {
        return true;
    }
    return false;
}

export function hasUnsavedEditsForTab(tabId?: string): boolean {
    if (hasActiveTransfersForTab(tabId)) {
        return true;
    }
    if (!tabId) {
        return getAllBlockComponentModels().some((bcm) => Boolean(bcm?.viewModel?.hasUnsavedEdits?.()));
    }
    for (const bcm of getAllBlockComponentModels()) {
        const bcmTabId = bcm?.tabId ?? (bcm?.viewModel as { tabModel?: { tabId?: string } })?.tabModel?.tabId;
        if (bcmTabId === tabId && bcm?.viewModel?.hasUnsavedEdits?.()) {
            return true;
        }
    }
    const blockIds = collectBlockIdsForTab(tabId);
    for (const blockId of blockIds) {
        if (getBlockComponentModel(blockId)?.viewModel?.hasUnsavedEdits?.()) {
            return true;
        }
    }
    return false;
}

export function ensureMountedTab(tabId: string): void {
    if (!tabId) {
        return;
    }
    const current = globalStore.get(mountedTabIdsAtom);
    if (!current.includes(tabId)) {
        globalStore.set(mountedTabIdsAtom, [...current, tabId]);
    }
}

export function unmountClosedTab(tabId: string): void {
    if (!tabId) {
        return;
    }
    FileTransferModel.getInstance().cancelTransfersForTab(tabId);
    const current = globalStore.get(mountedTabIdsAtom);
    if (current.includes(tabId)) {
        globalStore.set(
            mountedTabIdsAtom,
            current.filter((id) => id !== tabId)
        );
    }
    unregisterTabRpcRoute(tabId);
    deleteLayoutModelForTab(tabId);
    deleteTabModelForTab(tabId);
    (globalThis as { TermoveAIModel?: { deleteTabState?: (id: string) => void } }).TermoveAIModel?.deleteTabState?.(
        tabId
    );
}

export function clearInactiveMountedTabs(activeTabId: string): void {
    const current = globalStore.get(mountedTabIdsAtom);
    const kept: string[] = [];
    const evicted: string[] = [];
    for (const id of current) {
        if (id === activeTabId || hasUnsavedEditsForTab(id)) {
            kept.push(id);
        } else {
            evicted.push(id);
        }
    }
    if (evicted.length === 0) {
        return;
    }
    globalStore.set(mountedTabIdsAtom, kept);
    for (const id of evicted) {
        unregisterTabRpcRoute(id);
        deleteLayoutModelForTab(id);
        deleteTabModelForTab(id);
    }
}

let draftListenersInstalled = false;

export function installDraftProtectionListeners(): void {
    if (draftListenersInstalled || typeof window === "undefined") {
        return;
    }
    draftListenersInstalled = true;
    (window as unknown as { __termoveHasUnsavedTabEdits?: (tabId?: string) => boolean }).__termoveHasUnsavedTabEdits =
        hasUnsavedEditsForTab;
    (
        window as unknown as { __termoveHasActiveTabTransfer?: (tabId?: string) => boolean }
    ).__termoveHasActiveTabTransfer = hasActiveTransfersForTab;
    (
        window as unknown as { __termoveCancelAllTransfers?: () => void }
    ).__termoveCancelAllTransfers = () => FileTransferModel.getInstance().cancelAllTransfers();
    (
        window as unknown as { __termoveCancelTabTransfers?: (tabId: string) => void }
    ).__termoveCancelTabTransfers = (tabId: string) => FileTransferModel.getInstance().cancelTransfersForTab(tabId);

    const protectDrafts = (event: Event) => {
        const targetTabId =
            event instanceof CustomEvent && typeof event.detail?.tabId === "string" ? event.detail.tabId : undefined;
        if (hasUnsavedEditsForTab(targetTabId)) {
            event.preventDefault();
            if (event.type === "beforeunload") {
                (event as BeforeUnloadEvent).returnValue = "";
            }
        }
    };
    window.addEventListener("beforeunload", protectDrafts);
    window.addEventListener("termove-check-drafts", protectDrafts);
}
