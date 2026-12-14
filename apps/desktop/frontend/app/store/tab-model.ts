// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import { atom, Atom, PrimitiveAtom } from "jotai";
import { createContext, useContext } from "react";
import { globalStore } from "./jotaiStore";
import * as WOS from "./wos";

export type TabModelEnv = TermoveEnvSubset<{
    wos: TermoveEnv["wos"];
}>;

const tabModelCache = new Map<string, TabModel>();
export const activeTabIdAtom = atom<string>(null) as PrimitiveAtom<string>;

export class TabModel {
    tabId: string;
    waveEnv: TabModelEnv;
    tabAtom: Atom<Tab>;
    tabNumBlocksAtom: Atom<number>;
    isActiveAtom: Atom<boolean>;
    isTermMultiInput = atom(false) as PrimitiveAtom<boolean>;
    metaCache: Map<string, Atom<any>> = new Map();
    startRenameCallback: (() => void) | null = null;

    constructor(tabId: string, waveEnv?: TabModelEnv) {
        this.tabId = tabId;
        this.waveEnv = waveEnv;
        this.tabAtom = atom((get) => {
            if (this.waveEnv != null) {
                return get(this.waveEnv.wos.getTermoveObjectAtom<Tab>(WOS.makeORef("tab", this.tabId)));
            }
            return WOS.getObjectValue(WOS.makeORef("tab", this.tabId), get);
        });
        this.tabNumBlocksAtom = atom((get) => {
            const tabData = get(this.tabAtom);
            return tabData?.blockids?.length ?? 0;
        });
        this.isActiveAtom = atom((get) => {
            const activeId = get(activeTabIdAtom);
            return activeId == null || activeId === this.tabId;
        });
    }

    getTabMetaAtom<T extends keyof MetaType>(metaKey: T): Atom<MetaType[T]> {
        let metaAtom = this.metaCache.get(metaKey);
        if (metaAtom == null) {
            metaAtom = atom((get) => {
                const tabData = get(this.tabAtom);
                return tabData?.meta?.[metaKey];
            });
            this.metaCache.set(metaKey, metaAtom);
        }
        return metaAtom;
    }
}

export function getTabModelByTabId(tabId: string, waveEnv?: TabModelEnv): TabModel {
    if (!waveEnv?.isMock) {
        let model = tabModelCache.get(tabId);
        if (model == null) {
            model = new TabModel(tabId, waveEnv);
            tabModelCache.set(tabId, model);
        }
        return model;
    }
    const key = `TabModel:${tabId}`;
    let model = waveEnv.mockModels.get(key);
    if (model == null) {
        model = new TabModel(tabId, waveEnv);
        waveEnv.mockModels.set(key, model);
    }
    return model;
}

export function getActiveTabModel(waveEnv?: TabModelEnv): TabModel | null {
    const activeTabId = globalStore.get(activeTabIdAtom);
    if (activeTabId == null) {
        return null;
    }
    return getTabModelByTabId(activeTabId, waveEnv);
}

export function deleteTabModelForTab(tabId: string) {
    if (tabId) {
        tabModelCache.delete(tabId);
    }
}

export const TabModelContext = createContext<TabModel | undefined>(undefined);

export function useTabModel(): TabModel {
    const ctxModel = useContext(TabModelContext);
    if (ctxModel == null) {
        throw new Error("useTabModel must be used within a TabModelProvider");
    }
    return ctxModel;
}

export function useTabModelMaybe(): TabModel {
    return useContext(TabModelContext);
}
