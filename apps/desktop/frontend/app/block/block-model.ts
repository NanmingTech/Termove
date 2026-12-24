// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import * as jotai from "jotai";

export interface BlockHighlightType {
    blockId: string;
    icon: string;
}

export interface BlockConnSwitchState {
    blockId: string;
    targetConn: string;
    currentHostLabel: string;
    status: "connecting" | "error";
    error?: string;
    updatedAt: number;
}

export class BlockModel {
    private static instance: BlockModel | null = null;
    private blockHighlightAtomCache = new Map<string, jotai.Atom<BlockHighlightType | null>>();
    private blockConnSwitchAtomCache = new Map<string, jotai.Atom<BlockConnSwitchState | null>>();
    private blockInputLockedAtomCache = new Map<string, jotai.Atom<boolean>>();

    blockHighlightAtom: jotai.PrimitiveAtom<BlockHighlightType> = jotai.atom(null) as jotai.PrimitiveAtom<BlockHighlightType>;
    blockConnSwitchMapAtom: jotai.PrimitiveAtom<Record<string, BlockConnSwitchState>> = jotai.atom({});
    blockInputLockedMapAtom: jotai.PrimitiveAtom<Record<string, boolean>> = jotai.atom({});

    private constructor() {
        // Empty for now
    }

    getBlockHighlightAtom(blockId: string): jotai.Atom<BlockHighlightType | null> {
        let atom = this.blockHighlightAtomCache.get(blockId);
        if (!atom) {
            atom = jotai.atom((get) => {
                const highlight = get(this.blockHighlightAtom);
                if (highlight?.blockId === blockId) {
                    return highlight;
                }
                return null;
            });
            this.blockHighlightAtomCache.set(blockId, atom);
        }
        return atom;
    }

    setBlockHighlight(highlight: BlockHighlightType | null) {
        globalStore.set(this.blockHighlightAtom, highlight);
    }

    getBlockConnSwitchStateAtom(blockId: string): jotai.Atom<BlockConnSwitchState | null> {
        let atom = this.blockConnSwitchAtomCache.get(blockId);
        if (!atom) {
            atom = jotai.atom((get) => {
                return get(this.blockConnSwitchMapAtom)[blockId] ?? null;
            });
            this.blockConnSwitchAtomCache.set(blockId, atom);
        }
        return atom;
    }

    setBlockConnSwitchState(blockId: string, state: BlockConnSwitchState | null) {
        const cur = globalStore.get(this.blockConnSwitchMapAtom);
        if (state == null) {
            if (!(blockId in cur)) {
                return;
            }
            const next = { ...cur };
            delete next[blockId];
            globalStore.set(this.blockConnSwitchMapAtom, next);
            return;
        }
        globalStore.set(this.blockConnSwitchMapAtom, { ...cur, [blockId]: state });
    }

    getBlockInputLockedAtom(blockId: string): jotai.Atom<boolean> {
        let atom = this.blockInputLockedAtomCache.get(blockId);
        if (!atom) {
            atom = jotai.atom((get) => Boolean(get(this.blockInputLockedMapAtom)[blockId]));
            this.blockInputLockedAtomCache.set(blockId, atom);
        }
        return atom;
    }

    setBlockInputLocked(blockId: string, locked: boolean) {
        const cur = globalStore.get(this.blockInputLockedMapAtom);
        if (Boolean(cur[blockId]) === locked) {
            return;
        }
        if (!locked) {
            const next = { ...cur };
            delete next[blockId];
            globalStore.set(this.blockInputLockedMapAtom, next);
            return;
        }
        globalStore.set(this.blockInputLockedMapAtom, { ...cur, [blockId]: true });
    }

    isBlockInputLocked(blockId: string): boolean {
        return Boolean(globalStore.get(this.blockInputLockedMapAtom)[blockId]);
    }

    static getInstance(): BlockModel {
        if (!BlockModel.instance) {
            BlockModel.instance = new BlockModel();
        }
        return BlockModel.instance;
    }

    static resetInstance(): void {
        BlockModel.instance = null;
    }
}
