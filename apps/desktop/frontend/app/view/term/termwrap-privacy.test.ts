// @vitest-environment jsdom
// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";

const { mockFetchTermoveFile, mockSaveTerminalState, mockRecordCommand } = vi.hoisted(() => ({
    mockFetchTermoveFile: vi.fn(),
    mockSaveTerminalState: vi.fn(),
    mockRecordCommand: vi.fn(),
}));

vi.mock("@/store/global", async () => {
    const { atom, createStore } = await import("jotai");
    const store = createStore();
    const persistAtom = atom<boolean>(false);
    return {
        globalStore: store,
        fetchTermoveFile: mockFetchTermoveFile,
        getOverrideConfigAtom: (_blockId: string, key: string) =>
            key === "term:persistoutput" ? persistAtom : atom(undefined),
        getSettingsKeyAtom: () => atom(undefined),
        isDev: () => false,
        openLink: vi.fn(),
        getApi: () => ({}),
        WOS: { makeORef: (otype: string, oid: string) => `${otype}:${oid}` },
        __persistAtom: persistAtom,
    };
});

vi.mock("@/store/services", () => ({
    BlockService: {
        SaveTerminalState: mockSaveTerminalState,
    },
}));

vi.mock("./command-journal", () => ({
    commandStarted: mockRecordCommand,
    commandEnded: mockRecordCommand,
}));

import * as globalMod from "@/store/global";
import { stringToBase64 } from "@/util/util";
import { TermWrap } from "./termwrap";

function createLiveWriteWrap() {
    const decoder = new TextDecoder();
    const pendingWrites: Array<{ text: string; cb: () => void }> = [];
    const committedAfterClear: string[] = [];
    let clears = 0;

    const wrap = Object.create(TermWrap.prototype) as TermWrap;
    wrap.blockId = "blk-live-1";
    wrap.loaded = true;
    wrap.disposed = false;
    wrap.truncateEpoch = 0;
    wrap.ptyOffset = 0;
    wrap.dataBytesProcessed = 0;
    wrap.lastUpdated = 0;
    wrap.heldData = [];
    wrap.liveWriteQueue = [];
    wrap.liveWriteQueuedBytes = 0;
    wrap.liveWriteFlushRafId = null;
    wrap.liveWriteFlushTimerId = null;
    wrap.liveWriteInFlight = false;
    wrap.liveWriteInFlightOffset = null;
    wrap.liveWriteToken = 0;
    wrap.terminal = {
        clear: () => {
            clears++;
            committedAfterClear.length = 0;
        },
        write: (data: string | Uint8Array, cb?: () => void) => {
            const text = typeof data === "string" ? data : decoder.decode(data);
            committedAfterClear.push(text);
            pendingWrites.push({
                text,
                cb: () => {
                    cb?.();
                },
            });
        },
    } as any;

    return {
        wrap,
        pendingWrites,
        getOutput: () => committedAfterClear.join(""),
        getClears: () => clears,
    };
}

describe("Item 8: TermWrap live write coalescing high-water mark, truncate epoch & background draining", () => {
    it("deduplicates overlapping append arriving before prior xterm.write callback completes", async () => {
        const rafCallbacks: Array<() => void> = [];
        const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
            rafCallbacks.push(() => cb(performance.now()));
            return rafCallbacks.length;
        });
        try {
            const { wrap, pendingWrites, getOutput } = createLiveWriteWrap();

            // 1. Send 'abc' at offset 0 (in-flight; xterm callback has not fired yet)
            wrap.handleNewFileSubjectData({
                fileop: "append",
                data64: stringToBase64("abc"),
                offset: 0,
            } as WSFileEventData);
            expect(pendingWrites).toHaveLength(1);
            expect(wrap.ptyOffset).toBe(0);
            expect(wrap.liveWriteInFlightOffset).toBe(3);

            // 2. Before callback fires, overlapping 'bcdef' arrives at offset 1
            wrap.handleNewFileSubjectData({
                fileop: "append",
                data64: stringToBase64("bcdef"),
                offset: 1,
            } as WSFileEventData);

            // Drain first write callback, then scheduled RAF flush, then second write callback
            pendingWrites.shift()!.cb();
            await Promise.resolve();
            await Promise.resolve();
            while (rafCallbacks.length > 0) {
                rafCallbacks.shift()!();
            }
            while (pendingWrites.length > 0) {
                pendingWrites.shift()!.cb();
                await Promise.resolve();
            }

            expect(getOutput()).toBe("abcdef");
            expect(wrap.ptyOffset).toBe(6);
            expect(wrap.liveWriteQueuedBytes).toBe(0);
        } finally {
            rafSpy.mockRestore();
        }
    });

    it("ignores stale xterm.write callbacks after truncate and accepts fresh offset-0 output", async () => {
        const { wrap, pendingWrites, getOutput, getClears } = createLiveWriteWrap();

        // 1. Send 'oldbuffer' at offset 0 (callback pending)
        wrap.handleNewFileSubjectData({
            fileop: "append",
            data64: stringToBase64("oldbuffer"),
            offset: 0,
        } as WSFileEventData);
        expect(pendingWrites).toHaveLength(1);
        const staleWrite = pendingWrites.shift()!;

        // 2. Truncate arrives before old callback finishes
        wrap.handleNewFileSubjectData({ fileop: "truncate" } as WSFileEventData);
        expect(getClears()).toBe(1);
        expect(wrap.ptyOffset).toBe(0);

        // 3. Stale write callback completes AFTER truncate — must NOT clobber ptyOffset to 9
        staleWrite.cb();
        await Promise.resolve();
        expect(wrap.ptyOffset).toBe(0);

        // 4. Fresh 'new' at offset 0 arrives and must NOT be dropped
        wrap.handleNewFileSubjectData({
            fileop: "append",
            data64: stringToBase64("new"),
            offset: 0,
        } as WSFileEventData);
        expect(pendingWrites).toHaveLength(1);
        pendingWrites.shift()!.cb();
        await Promise.resolve();

        expect(getOutput()).toBe("new");
        expect(wrap.ptyOffset).toBe(3);
    });

    it("uses timer fallback instead of stalled RAF when document is hidden so queued bytes drain", async () => {
        vi.useFakeTimers();
        const rafSpy = vi.spyOn(window, "requestAnimationFrame");
        const hiddenDesc = Object.getOwnPropertyDescriptor(document, "hidden");
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        try {
            const { wrap, pendingWrites } = createLiveWriteWrap();
            const chunk = "x".repeat(8192);
            wrap.handleNewFileSubjectData({
                fileop: "append",
                data64: stringToBase64(chunk),
                offset: 0,
            } as WSFileEventData);
            expect(rafSpy).not.toHaveBeenCalled();
            expect(wrap.liveWriteQueuedBytes).toBe(8192);

            vi.advanceTimersByTime(20);
            expect(pendingWrites).toHaveLength(1);
            pendingWrites.shift()!.cb();
            await Promise.resolve();
            expect(wrap.liveWriteQueuedBytes).toBe(0);
            expect(wrap.ptyOffset).toBe(8192);
        } finally {
            if (hiddenDesc) {
                Object.defineProperty(document, "hidden", hiddenDesc);
            } else {
                Object.defineProperty(document, "hidden", { value: false, configurable: true });
            }
            rafSpy.mockRestore();
            vi.useRealTimers();
        }
    });
});

describe("Item 10: terminal non-persistent privacy mode (>100 KiB cache & restart)", () => {
    it("skips SaveTerminalState even after >100 KiB output and skips loadInitialTerminalData on restart", async () => {
        const persistAtom = (globalMod as any).__persistAtom;
        globalMod.globalStore.set(persistAtom, false);
        mockFetchTermoveFile.mockClear();
        mockSaveTerminalState.mockClear();

        // Construct a minimal prototype instance to exercise loadInitialTerminalData & processAndCacheData
        const wrap = Object.create(TermWrap.prototype) as TermWrap;
        wrap.blockId = "blk-secret-1";
        wrap.truncateEpoch = 0;
        wrap.dataBytesProcessed = 256 * 1024; // > 100 KiB threshold
        wrap.lastScrollTs = 0;
        wrap.lastUpdated = 0;
        wrap.liveWriteInFlight = false;
        wrap.liveWriteQueue = [];
        wrap.ptyOffset = 256 * 1024;
        wrap.serializeAddon = { serialize: vi.fn(() => "SECRET_TOKEN=abc123") } as any;
        wrap.terminal = { rows: 24, cols: 80 } as any;

        expect(wrap.isOutputPersistenceEnabled()).toBe(false);

        // 1. >100 KiB output must NOT trigger SaveTerminalState or serialize()
        wrap.processAndCacheData();
        expect(mockSaveTerminalState).not.toHaveBeenCalled();
        expect(wrap.serializeAddon.serialize).not.toHaveBeenCalled();
        expect(wrap.dataBytesProcessed).toBe(0);

        // 2. Restart / initial load must NOT fetch persisted filestore cache or main output
        const snap = await wrap.loadInitialTerminalData();
        expect(snap.snapshotData).toBeNull();
        expect(snap.snapshotEnd).toBe(0);
        expect(mockFetchTermoveFile).not.toHaveBeenCalled();
    });
});
