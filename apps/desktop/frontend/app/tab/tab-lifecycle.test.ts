// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { ProcessViewerViewModel } from "@/app/view/processviewer/processviewer-model";
import { registerBlockComponentModel, unregisterBlockComponentModel } from "@/store/global";
import { globalStore } from "@/store/jotaiStore";
import { activeTabIdAtom, getTabModelByTabId } from "@/store/tab-model";
import { setTermoveWindowType } from "@/store/windowtype";
import * as WOS from "@/store/wos";
import { enableDebugNamespaces, makeDebugLog } from "@/util/dlog";
import { atom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    clearInactiveMountedTabs,
    ensureMountedTab,
    hasUnsavedEditsForTab,
    mountedTabIdsAtom,
    unmountClosedTab,
} from "./tab-lifecycle";

function seedTabObject(tabId: string, blockIds: string[]) {
    const tabObj = {
        otype: "tab",
        oid: tabId,
        version: 1,
        name: `Tab ${tabId}`,
        blockids: blockIds,
        meta: {},
    } as Tab;
    WOS.mockObjectForPreview(`tab:${tabId}`, tabObj);
    WOS.updateTermoveObject({ updatetype: "update", otype: "tab", oid: tabId, obj: tabObj });
}

describe("multi-tab lifecycle, draft isolation, and background resource suspension", () => {
    beforeEach(() => {
        setTermoveWindowType("preview");
    });

    afterEach(() => {
        globalStore.set(mountedTabIdsAtom, []);
        globalStore.set(activeTabIdAtom, null);
        enableDebugNamespaces(null);
        unregisterBlockComponentModel("blk-dirty-1");
        unregisterBlockComponentModel("blk-clean-2");
    });

    it("isolates unsaved draft checks per tab while protecting window-wide unload", () => {
        seedTabObject("tab-1", ["blk-dirty-1"]);
        seedTabObject("tab-2", ["blk-clean-2"]);

        registerBlockComponentModel("blk-dirty-1", {
            viewModel: {
                viewType: "preview",
                viewComponent: null,
                hasUnsavedEdits: () => true,
            },
        });
        registerBlockComponentModel("blk-clean-2", {
            viewModel: {
                viewType: "term",
                viewComponent: null,
                hasUnsavedEdits: () => false,
            },
        });

        expect(hasUnsavedEditsForTab("tab-1")).toBe(true);
        expect(hasUnsavedEditsForTab("tab-2")).toBe(false);
        expect(hasUnsavedEditsForTab()).toBe(true);
    });

    it("keeps active and dirty background tabs mounted on cache clear and unmounts closed tabs", () => {
        seedTabObject("tab-1", ["blk-dirty-1"]);
        seedTabObject("tab-2", ["blk-clean-2"]);
        seedTabObject("tab-3", []);

        registerBlockComponentModel("blk-dirty-1", {
            viewModel: {
                viewType: "preview",
                viewComponent: null,
                hasUnsavedEdits: () => true,
            },
        });
        registerBlockComponentModel("blk-clean-2", {
            viewModel: {
                viewType: "term",
                viewComponent: null,
                hasUnsavedEdits: () => false,
            },
        });

        ensureMountedTab("tab-1");
        ensureMountedTab("tab-2");
        ensureMountedTab("tab-3");
        expect(globalStore.get(mountedTabIdsAtom)).toEqual(["tab-1", "tab-2", "tab-3"]);

        clearInactiveMountedTabs("tab-3");
        expect(globalStore.get(mountedTabIdsAtom)).toEqual(["tab-1", "tab-3"]);

        unmountClosedTab("tab-1");
        expect(globalStore.get(mountedTabIdsAtom)).toEqual(["tab-3"]);
    });

    it("suspends ProcessViewer polling on inactive tabs and resumes when the tab becomes active", async () => {
        globalStore.set(activeTabIdAtom, "tab-active");
        const bgTabModel = getTabModelByTabId("tab-bg");
        expect(globalStore.get(bgTabModel.isActiveAtom)).toBe(false);

        const listRpc = vi.fn().mockResolvedValue({ processes: [], totalcount: 0 });
        const connStatusAtom = atom({ status: "connected", connected: true, connection: "local" } as ConnStatus);
        const connMetaAtom = atom("local");

        const vm = new ProcessViewerViewModel({
            blockId: "blk-proc-bg",
            nodeModel: null,
            tabModel: bgTabModel,
            waveEnv: {
                rpc: {
                    RemoteProcessListCommand: listRpc,
                    RemoteProcessSignalCommand: vi.fn(),
                },
                getConnStatusAtom: () => connStatusAtom,
                getBlockMetaKeyAtom: () => connMetaAtom,
            } as any,
        });

        try {
            await new Promise((r) => setTimeout(r, 30));
            expect(listRpc).not.toHaveBeenCalled();

            globalStore.set(activeTabIdAtom, "tab-bg");
            await vi.waitFor(() => {
                expect(listRpc).toHaveBeenCalledTimes(1);
            });
        } finally {
            vm.dispose();
        }
    });

    it("does not touch localStorage when creating or invoking startup debug loggers", () => {
        const getItemSpy = vi.spyOn(globalThis.Storage?.prototype ?? { getItem: () => null }, "getItem");
        const log = makeDebugLog("wave:test");
        log("silent by default");
        expect(getItemSpy).not.toHaveBeenCalled();
        getItemSpy.mockRestore();
    });
});
