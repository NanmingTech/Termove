// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
    fetchTermoveFileMock,
    getFileSubjectMock,
    controllerResyncMock,
    getRTInfoMock,
    writtenChunks,
    subscribers,
} = vi.hoisted(() => ({
    fetchTermoveFileMock: vi.fn(),
    getFileSubjectMock: vi.fn(),
    controllerResyncMock: vi.fn(),
    getRTInfoMock: vi.fn(),
    writtenChunks: [] as string[],
    subscribers: [] as Array<(msg: WSFileEventData) => void>,
}));

vi.mock("@xterm/xterm", () => {
    class MockTerminal {
        rows = 24;
        cols = 80;
        options: Record<string, any> = {};
        textarea = document.createElement("textarea");
        buffer = { active: { type: "normal", viewportY: 0, baseY: 0, cursorY: 0, length: 0, getLine: () => null } };
        parser = {
            registerOscHandler: () => ({ dispose: () => {} }),
            registerCsiHandler: () => ({ dispose: () => {} }),
        };
        loadAddon() {}
        open() {}
        clear() {}
        resize(cols: number, rows: number) {
            this.cols = cols;
            this.rows = rows;
        }
        onBell() {
            return { dispose: () => {} };
        }
        onData() {
            return { dispose: () => {} };
        }
        onScroll() {
            return { dispose: () => {} };
        }
        onSelectionChange() {
            return { dispose: () => {} };
        }
        attachCustomKeyEventHandler() {}
        getSelection() {
            return "";
        }
        write(data: string | Uint8Array, cb?: () => void) {
            const text = typeof data === "string" ? data : new TextDecoder().decode(data);
            writtenChunks.push(text);
            cb?.();
        }
        dispose() {}
    }
    return { Terminal: MockTerminal };
});

vi.mock("@xterm/addon-fit", () => ({
    FitAddon: class {
        fit() {}
    },
}));
vi.mock("@xterm/addon-search", () => ({
    SearchAddon: class {
        onDidChangeResults() {
            return { dispose: () => {} };
        }
    },
}));
vi.mock("@xterm/addon-serialize", () => ({
    SerializeAddon: class {
        serialize() {
            return "";
        }
    },
}));
vi.mock("@xterm/addon-web-links", () => ({
    WebLinksAddon: class {},
}));
vi.mock("@xterm/addon-webgl", () => ({
    WebglAddon: class {
        onContextLoss() {
            return { dispose: () => {} };
        }
        dispose() {}
    },
}));

vi.mock("@/app/store/wps", () => ({
    getFileSubject: getFileSubjectMock,
}));

vi.mock("@/app/store/badge", () => ({
    setBadge: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        GetRTInfoCommand: getRTInfoMock,
        ControllerResyncCommand: controllerResyncMock,
        ControllerInputCommand: vi.fn(),
        ElectronSystemBellCommand: vi.fn(),
    },
}));

vi.mock("@/app/store/wshrpcutil", () => ({
    TabRpcClient: {},
}));

vi.mock("@/store/services", () => ({
    BlockService: {
        SaveTerminalState: vi.fn(),
    },
}));

vi.mock("@/store/global", async () => {
    const jotai = await import("jotai");
    return {
        fetchTermoveFile: fetchTermoveFileMock,
        getApi: () => ({ getPathForFile: () => "" }),
        getOverrideConfigAtom: () => jotai.atom(false),
        getSettingsKeyAtom: () => jotai.atom(false),
        globalStore: jotai.createStore(),
        isDev: () => false,
        openLink: vi.fn(),
        WOS: {
            makeORef: (otype: string, oid: string) => `${otype}:${oid}`,
        },
    };
});

import { TermWrap } from "./termwrap";

function toBytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

function toBase64(text: string): string {
    return Buffer.from(text, "utf8").toString("base64");
}

function createDeferred<T>() {
    let resolve!: (val: T) => void;
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

describe("TermWrap initial snapshot and incremental queue stitching", () => {
    let termWrap: TermWrap | null = null;

    beforeEach(() => {
        writtenChunks.length = 0;
        subscribers.length = 0;
        fetchTermoveFileMock.mockReset();
        controllerResyncMock.mockReset().mockResolvedValue(undefined);
        getRTInfoMock.mockReset().mockResolvedValue({});
        getFileSubjectMock.mockReset().mockReturnValue({
            subscribe: (fn: (msg: WSFileEventData) => void) => {
                subscribers.push(fn);
                return { unsubscribe: () => {} };
            },
            release: () => {},
        });
    });

    afterEach(() => {
        termWrap?.dispose();
        termWrap = null;
    });

    function emitAppend(text: string, offset?: number) {
        const msg: WSFileEventData = {
            zoneid: "block-1",
            filename: "term",
            fileop: "append",
            data64: toBase64(text),
            ...(offset != null ? { offset } : {}),
        };
        for (const sub of subscribers) {
            sub(msg);
        }
    }

    function makeTermWrap(): TermWrap {
        const elem = document.createElement("div");
        termWrap = new TermWrap("tab-1", "block-1", elem, {}, {});
        return termWrap;
    }

    it.each([
        ["with explicit offset", true],
        ["without explicit offset", false],
    ])("writes 7-byte output once (ptyOffset=7) when present in both snapshot and queue (%s)", async (_, useOffset) => {
        const sevenBytes = "hello\r\n"; // 7 bytes
        const followUp = "world"; // 5 bytes
        expect(toBytes(sevenBytes).byteLength).toBe(7);

        const termFetch = createDeferred<{ data: Uint8Array | null; fileInfo: any }>();
        fetchTermoveFileMock.mockImplementation(async (_zone: string, fileName: string) => {
            if (fileName === "cache:term:full") {
                return { data: null, fileInfo: null };
            }
            return termFetch.promise;
        });

        const tw = makeTermWrap();
        const initPromise = tw.initTerminal();
        await Promise.resolve();

        // While initial "term" snapshot fetch is in flight, the same 7-byte event arrives on the live WS subject.
        emitAppend(sevenBytes, useOffset ? 0 : undefined);

        // Snapshot resolves containing those exact 7 bytes.
        termFetch.resolve({
            data: toBytes(sevenBytes),
            fileInfo: { zoneid: "block-1", name: "term", size: 7, meta: {} },
        });
        await initPromise;

        expect(writtenChunks.join("")).toBe(sevenBytes);
        expect(tw.ptyOffset).toBe(7);

        // Subsequent live output must still be written without loss.
        emitAppend(followUp, useOffset ? 7 : undefined);
        expect(writtenChunks.join("")).toBe(sevenBytes + followUp);
        expect(tw.ptyOffset).toBe(12);
    });

    it.each([
        ["with explicit offset", true],
        ["without explicit offset", false],
    ])("writes 7-byte output once (ptyOffset=7) when snapshot precedes event and does not drop queued follow-up (%s)", async (_, useOffset) => {
        const sevenBytes = "hello\r\n"; // 7 bytes
        const followUp = "world"; // 5 bytes

        const cacheFetch = createDeferred<{ data: Uint8Array | null; fileInfo: any }>();
        const termFetch = createDeferred<{ data: Uint8Array | null; fileInfo: any }>();
        fetchTermoveFileMock.mockImplementation(async (_zone: string, fileName: string) => {
            if (fileName === "cache:term:full") {
                return cacheFetch.promise;
            }
            return termFetch.promise;
        });

        const tw = makeTermWrap();
        const initPromise = tw.initTerminal();
        await Promise.resolve();

        // Event arrives early while cache fetch is still pending, before "term" snapshot resolves as empty (204).
        emitAppend(sevenBytes, useOffset ? 0 : undefined);
        cacheFetch.resolve({ data: null, fileInfo: null });
        await Promise.resolve();

        // Snapshot predates the 7-byte write (empty / 204), and a second chunk arrives in the queue before drain.
        emitAppend(followUp, useOffset ? 7 : undefined);
        termFetch.resolve({ data: null, fileInfo: null });
        await initPromise;

        expect(writtenChunks.join("")).toBe(sevenBytes + followUp);
        expect(tw.ptyOffset).toBe(12);
    });

    it.each([
        ["with explicit offset", true],
        ["without explicit offset", false],
    ])("preserves follow-up queued chunk after overlapping 7-byte snapshot chunk (%s)", async (_, useOffset) => {
        const sevenBytes = "hello\r\n"; // 7 bytes
        const followUp = "world"; // 5 bytes

        const termFetch = createDeferred<{ data: Uint8Array | null; fileInfo: any }>();
        fetchTermoveFileMock.mockImplementation(async (_zone: string, fileName: string) => {
            if (fileName === "cache:term:full") {
                return { data: null, fileInfo: null };
            }
            return termFetch.promise;
        });

        const tw = makeTermWrap();
        const initPromise = tw.initTerminal();
        await Promise.resolve();

        // Both the overlapping 7-byte chunk AND a newer 5-byte chunk are queued while snapshot only has the first 7 bytes.
        emitAppend(sevenBytes, useOffset ? 0 : undefined);
        emitAppend(followUp, useOffset ? 7 : undefined);
        termFetch.resolve({
            data: toBytes(sevenBytes),
            fileInfo: { zoneid: "block-1", name: "term", size: 7, meta: {} },
        });
        await initPromise;

        expect(writtenChunks.join("")).toBe(sevenBytes + followUp);
        expect(tw.ptyOffset).toBe(12);
    });
});
