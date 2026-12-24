// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BlockNodeModel } from "@/app/block/blocktypes";
import { setBadge } from "@/app/store/badge";
import { getFileSubject } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import {
    fetchTermoveFile,
    getApi,
    getOverrideConfigAtom,
    getSettingsKeyAtom,
    globalStore,
    isDev,
    openLink,
    WOS,
} from "@/store/global";
import * as services from "@/store/services";
import { makeDebugLog } from "@/util/dlog";
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { base64ToArray, fireAndForget } from "@/util/util";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import * as TermTypes from "@xterm/xterm";
import { Terminal } from "@xterm/xterm";
import * as jotai from "jotai";
import { debounce } from "throttle-debounce";
import {
    handleOsc16162Command,
    handleOsc52Command,
    handleOsc7Command,
    isClaudeCodeCommand,
    type ShellIntegrationStatus,
} from "./osc-handlers";
import {
    bufferLinesToText,
    createTempFileFromBlob,
    extractAllClipboardData,
    normalizeCursorStyle,
    quoteForPosixShell,
    trimTerminalSelection,
} from "./termutil";

const dlog = makeDebugLog("wave:termwrap");

const TermFileName = "term";
const TermCacheFileName = "cache:term:full";
const MinDataProcessedForCache = 100 * 1024;
const MaxLiveWriteBytesPerFrame = 64 * 1024;
const MaxLiveWriteQueueBytes = 1024 * 1024;
const HighThroughputLiveWriteBytesPerFrame = 256 * 1024;
export const SupportsImageInput = true;
const MaxRepaintTransactionMs = 2000;

let webglSupportedState = true;

export function isWebGLSupported(): boolean {
    return webglSupportedState;
}

let loggedWebGL = false;

export type HeldTermChunk = {
    data: Uint8Array;
    offset?: number;
};

function dropSnapshotOverlappingPrefix(
    chunks: HeldTermChunk[],
    snapshotData: Uint8Array | null
): HeldTermChunk[] {
    if (snapshotData == null || snapshotData.byteLength === 0 || chunks.length === 0) {
        return chunks;
    }
    let untaggedCount = 0;
    while (untaggedCount < chunks.length && chunks[untaggedCount].offset == null) {
        untaggedCount++;
    }
    if (untaggedCount === 0) {
        return chunks;
    }
    // Find the largest prefix of untagged chunks whose concatenated bytes match the tail of snapshotData.
    const prefixTotals: number[] = [];
    let running = 0;
    for (let i = 0; i < untaggedCount; i++) {
        running += chunks[i].data.byteLength;
        prefixTotals.push(running);
    }
    for (let k = untaggedCount; k >= 1; k--) {
        const totalLen = prefixTotals[k - 1];
        if (totalLen === 0 || totalLen > snapshotData.byteLength) {
            continue;
        }
        let snapPos = snapshotData.byteLength - totalLen;
        let matches = true;
        for (let i = 0; i < k && matches; i++) {
            const bytes = chunks[i].data;
            for (let j = 0; j < bytes.byteLength; j++) {
                if (snapshotData[snapPos++] !== bytes[j]) {
                    matches = false;
                    break;
                }
            }
        }
        if (matches) {
            return chunks.slice(k);
        }
    }
    return chunks;
}

type TermWrapOptions = {
    keydownHandler?: (e: KeyboardEvent) => boolean;
    useWebGl?: boolean;
    sendDataHandler?: (data: string) => void;
    isInputBlocked?: () => boolean;
    nodeModel?: BlockNodeModel;
};

export class TermWrap {
    tabId: string;
    blockId: string;
    ptyOffset: number;
    dataBytesProcessed: number;
    terminal: Terminal;
    connectElem: HTMLDivElement;
    fitAddon: FitAddon;
    searchAddon: SearchAddon;
    serializeAddon: SerializeAddon;
    mainFileSubject: SubjectWithRef<WSFileEventData>;
    loaded: boolean;
    heldData: HeldTermChunk[];
    truncateEpoch: number = 0;
    handleResize_debounced: () => void;
    hasResized: boolean;
    multiInputCallback: (data: string) => void;
    sendDataHandler: (data: string) => void;
    isInputBlocked?: () => boolean;
    onSearchResultsDidChange?: (result: { resultIndex: number; resultCount: number }) => void;
    toDispose: TermTypes.IDisposable[] = [];
    webglAddon: WebglAddon | null = null;
    webglContextLossDisposable: TermTypes.IDisposable | null = null;
    webglEnabledAtom: jotai.PrimitiveAtom<boolean>;
    pasteActive: boolean = false;
    lastUpdated: number;
    lastScrollTs: number = 0;
    promptMarkers: TermTypes.IMarker[] = [];
    shellIntegrationStatusAtom: jotai.PrimitiveAtom<ShellIntegrationStatus | null>;
    lastCommandAtom: jotai.PrimitiveAtom<string | null>;
    claudeCodeActiveAtom: jotai.PrimitiveAtom<boolean>;
    nodeModel: BlockNodeModel; // this can be null
    hoveredLinkUri: string | null = null;
    onLinkHover?: (uri: string | null, mouseX: number, mouseY: number) => void;

    // Paste deduplication
    // xterm.js paste() method triggers onData event, which can cause duplicate sends
    lastPasteData: string = "";
    lastPasteTime: number = 0;

    // dev only (for debugging)
    recentWrites: { idx: number; data: string; ts: number }[] = [];
    recentWritesCounter: number = 0;

    // for repaint transaction scrolling behavior
    lastClearScrollbackTs: number = 0;
    lastMode2026SetTs: number = 0;
    lastMode2026ResetTs: number = 0;
    inSyncTransaction: boolean = false;
    inRepaintTransaction: boolean = false;
    disposed: boolean = false;
    idleTimeoutId: ReturnType<typeof setTimeout> | null = null;
    idleCallbackId: number | null = null;
    initialResyncPromise: Promise<void> | null = null;
    lastFitWidth: number = 0;
    lastFitHeight: number = 0;
    liveWriteQueue: HeldTermChunk[] = [];
    liveWriteQueuedBytes: number = 0;
    liveWriteFlushRafId: number | null = null;
    liveWriteFlushTimerId: ReturnType<typeof setTimeout> | null = null;
    liveWriteInFlight: boolean = false;
    liveWriteInFlightOffset: number | null = null;
    liveWriteToken: number = 0;

    constructor(
        tabId: string,
        blockId: string,
        connectElem: HTMLDivElement,
        options: TermTypes.ITerminalOptions & TermTypes.ITerminalInitOnlyOptions,
        waveOptions: TermWrapOptions
    ) {
        this.loaded = false;
        this.tabId = tabId;
        this.blockId = blockId;
        this.sendDataHandler = waveOptions.sendDataHandler;
        this.isInputBlocked = waveOptions.isInputBlocked;
        this.nodeModel = waveOptions.nodeModel;
        this.ptyOffset = 0;
        this.dataBytesProcessed = 0;
        this.hasResized = false;
        this.lastUpdated = Date.now();
        this.promptMarkers = [];
        this.shellIntegrationStatusAtom = jotai.atom(null) as jotai.PrimitiveAtom<ShellIntegrationStatus | null>;
        this.lastCommandAtom = jotai.atom(null) as jotai.PrimitiveAtom<string | null>;
        this.claudeCodeActiveAtom = jotai.atom(false);
        this.webglEnabledAtom = jotai.atom(false) as jotai.PrimitiveAtom<boolean>;
        this.terminal = new Terminal(options);
        this.fitAddon = new FitAddon();
        this.serializeAddon = new SerializeAddon();
        this.searchAddon = new SearchAddon();
        this.terminal.loadAddon(this.searchAddon);
        this.terminal.loadAddon(this.fitAddon);
        this.terminal.loadAddon(this.serializeAddon);
        this.terminal.loadAddon(
            new WebLinksAddon(
                (e, uri) => {
                    e.preventDefault();
                    switch (PLATFORM) {
                        case PlatformMacOS:
                            if (e.metaKey) {
                                fireAndForget(() => openLink(uri));
                            }
                            break;
                        default:
                            if (e.ctrlKey) {
                                fireAndForget(() => openLink(uri));
                            }
                            break;
                    }
                },
                {
                    hover: (e, uri) => {
                        this.hoveredLinkUri = uri;
                        this.onLinkHover?.(uri, e.clientX, e.clientY);
                    },
                    leave: () => {
                        this.hoveredLinkUri = null;
                        this.onLinkHover?.(null, 0, 0);
                    },
                }
            )
        );
        this.setTermRenderer("dom");
        // Register OSC handlers
        this.terminal.parser.registerOscHandler(7, (data: string) => {
            try {
                return handleOsc7Command(data, this.blockId, this.loaded);
            } catch (e) {
                console.error("[termwrap] osc 7 handler error", this.blockId, e);
                return false;
            }
        });
        this.terminal.parser.registerOscHandler(52, (data: string) => {
            try {
                return handleOsc52Command(data, this.blockId, this.loaded, this);
            } catch (e) {
                console.error("[termwrap] osc 52 handler error", this.blockId, e);
                return false;
            }
        });
        this.terminal.parser.registerOscHandler(16162, (data: string) => {
            try {
                return handleOsc16162Command(data, this.blockId, this.loaded, this);
            } catch (e) {
                console.error("[termwrap] osc 16162 handler error", this.blockId, e);
                return false;
            }
        });
        this.toDispose.push(
            this.terminal.parser.registerCsiHandler({ final: "J" }, (params) => {
                if (params == null || params.length < 1) {
                    return false;
                }
                if (params[0] === 3) {
                    this.lastClearScrollbackTs = Date.now();
                    if (this.inSyncTransaction) {
                        console.log("[termwrap] repaint transaction starting");
                        this.inRepaintTransaction = true;
                    }
                }
                return false;
            })
        );
        this.toDispose.push(
            this.terminal.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
                if (params == null || params.length < 1) {
                    return false;
                }
                if (params[0] === 2026) {
                    this.lastMode2026SetTs = Date.now();
                    this.inSyncTransaction = true;
                }
                return false;
            })
        );
        this.toDispose.push(
            this.terminal.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
                if (params == null || params.length < 1) {
                    return false;
                }
                if (params[0] === 2026) {
                    this.lastMode2026ResetTs = Date.now();
                    this.inSyncTransaction = false;
                    const wasRepaint = this.inRepaintTransaction;
                    this.inRepaintTransaction = false;
                    if (wasRepaint && Date.now() - this.lastClearScrollbackTs <= MaxRepaintTransactionMs) {
                        setTimeout(() => {
                            console.log("[termwrap] repaint transaction complete, scrolling to bottom");
                            this.terminal.scrollToBottom();
                        }, 20);
                    }
                }
                return false;
            })
        );
        this.toDispose.push(
            this.terminal.onBell(() => {
                if (!this.loaded) {
                    return true;
                }
                console.log("BEL received in terminal", this.blockId);
                const bellSoundEnabled =
                    globalStore.get(getOverrideConfigAtom(this.blockId, "term:bellsound")) ?? false;
                if (bellSoundEnabled) {
                    fireAndForget(() => RpcApi.ElectronSystemBellCommand(TabRpcClient, { route: "electron" }));
                }
                const bellIndicatorEnabled =
                    globalStore.get(getOverrideConfigAtom(this.blockId, "term:bellindicator")) ?? false;
                if (bellIndicatorEnabled) {
                    setBadge(this.blockId, { icon: "bell", color: "#fbbf24", priority: 1 });
                }
                return true;
            })
        );
        this.terminal.attachCustomKeyEventHandler((e: KeyboardEvent) => {
            if (!waveOptions.keydownHandler) {
                return true;
            }
            return waveOptions.keydownHandler(e);
        });
        this.connectElem = connectElem;
        this.mainFileSubject = null;
        this.heldData = [];
        this.handleResize_debounced = debounce(50, this.handleResize.bind(this));
        this.terminal.open(this.connectElem);

        const dragoverHandler = (e: DragEvent) => {
            e.preventDefault();
            if (e.dataTransfer) {
                e.dataTransfer.dropEffect = "copy";
            }
        };
        const dropHandler = (e: DragEvent) => {
            e.preventDefault();
            if (!e.dataTransfer || e.dataTransfer.files.length === 0) {
                return;
            }
            const paths: string[] = [];
            for (let i = 0; i < e.dataTransfer.files.length; i++) {
                const file = e.dataTransfer.files[i];
                const filePath = getApi().getPathForFile(file);
                if (filePath) {
                    paths.push(quoteForPosixShell(filePath));
                }
            }
            if (paths.length > 0) {
                this.terminal.paste(paths.join(" ") + " ");
            }
        };
        this.connectElem.addEventListener("dragover", dragoverHandler);
        this.connectElem.addEventListener("drop", dropHandler);
        this.toDispose.push({
            dispose: () => {
                this.connectElem.removeEventListener("dragover", dragoverHandler);
                this.connectElem.removeEventListener("drop", dropHandler);
            },
        });
        this.handleResize();
        const pasteHandler = this.pasteHandler.bind(this);
        this.connectElem.addEventListener("paste", pasteHandler, true);
        const wheelHandler = () => {
            this.lastScrollTs = Date.now();
        };
        this.connectElem.addEventListener("wheel", wheelHandler, { passive: true });
        this.toDispose.push({
            dispose: () => {
                this.connectElem.removeEventListener("paste", pasteHandler, true);
                this.connectElem.removeEventListener("wheel", wheelHandler);
            },
        });
    }

    getZoneId(): string {
        return this.blockId;
    }

    setCursorStyle(cursorStyle: string) {
        this.terminal.options.cursorStyle = normalizeCursorStyle(cursorStyle);
    }

    setFont(size: number, family: string) {
        const term = this.terminal;
        if (term.options.fontSize === size && term.options.fontFamily === family) return;
        const buffer = term.buffer.active;
        const readingHistory = buffer.type === "normal" && buffer.viewportY < buffer.baseY;
        // A continuation row can disappear on reflow. Mark its logical line and remember the cell offset.
        let firstRow = buffer.viewportY;
        while (readingHistory && firstRow > 0 && buffer.getLine(firstRow)?.isWrapped) firstRow--;
        const cellOffset = (buffer.viewportY - firstRow) * term.cols;
        const anchor = readingHistory ? term.registerMarker(firstRow - buffer.baseY - buffer.cursorY) : null;
        try {
            term.options.fontFamily = family;
            term.options.fontSize = size;
            this.lastFitWidth = 0;
            this.lastFitHeight = 0;
            this.handleResize();
            if (anchor && !anchor.isDisposed) {
                let row = anchor.line;
                const target = row + Math.floor(cellOffset / term.cols);
                while (row < target && buffer.getLine(row + 1)?.isWrapped) row++;
                const top = Math.min(row, buffer.baseY);
                term.scrollToLine(top);
                // After fit(), xterm may still measure its pixel scrollbar with the old cell height.
                // The first scroll synchronizes its buffer with the viewport before the final correction.
                if (buffer.viewportY !== top) term.scrollToLine(top);
            }
        } finally {
            anchor?.dispose();
        }
    }

    setCursorBlink(cursorBlink: boolean) {
        this.terminal.options.cursorBlink = cursorBlink ?? false;
    }

    setTermRenderer(renderer: "webgl" | "dom") {
        if (this.disposed) {
            return;
        }
        if (renderer === "webgl") {
            if (this.webglAddon != null) {
                return;
            }
            if (!webglSupportedState) {
                renderer = "dom";
            }
        } else {
            if (this.webglAddon == null) {
                return;
            }
        }
        if (this.webglAddon != null) {
            this.webglContextLossDisposable?.dispose();
            this.webglContextLossDisposable = null;
            try {
                this.webglAddon.dispose();
            } catch (_) {
                /* ignore context teardown errors */
            }
            this.webglAddon = null;
            globalStore.set(this.webglEnabledAtom, false);
        }
        if (renderer === "webgl") {
            let addon: WebglAddon = null;
            try {
                addon = new WebglAddon();
                this.webglContextLossDisposable = addon.onContextLoss(() => {
                    this.setTermRenderer("dom");
                });
                this.terminal.loadAddon(addon);
                this.webglAddon = addon;
                globalStore.set(this.webglEnabledAtom, true);
                if (!loggedWebGL) {
                    console.log("loaded webgl!");
                    loggedWebGL = true;
                }
            } catch (e) {
                webglSupportedState = false;
                console.warn("WebGL terminal renderer unavailable, falling back to DOM renderer:", e);
                this.webglContextLossDisposable?.dispose();
                this.webglContextLossDisposable = null;
                try {
                    addon?.dispose();
                } catch (_) {
                    /* ignore */
                }
                this.webglAddon = null;
                globalStore.set(this.webglEnabledAtom, false);
            }
        }
    }

    getTermRenderer(): "webgl" | "dom" {
        return this.webglAddon != null ? "webgl" : "dom";
    }

    isWebGlEnabled(): boolean {
        return this.webglAddon != null;
    }

    async initTerminal() {
        const copyOnSelectAtom = getSettingsKeyAtom("term:copyonselect");
        const trimTrailingWhitespaceAtom = getSettingsKeyAtom("term:trimtrailingwhitespace");
        this.toDispose.push(this.terminal.onData(this.handleTermData.bind(this)));
        this.toDispose.push(
            this.terminal.onScroll(() => {
                this.lastScrollTs = Date.now();
            })
        );
        this.toDispose.push(
            this.terminal.onSelectionChange(
                debounce(50, () => {
                    if (!globalStore.get(copyOnSelectAtom)) {
                        return;
                    }
                    // Don't copy-on-select when the search bar has focus — navigating
                    // search results changes the terminal selection programmatically.
                    const active = document.activeElement;
                    if (active != null && active.closest(".search-container") != null) {
                        return;
                    }
                    let selectedText = this.terminal.getSelection();
                    if (selectedText.length > 0) {
                        if (globalStore.get(trimTrailingWhitespaceAtom) !== false) {
                            selectedText = trimTerminalSelection(selectedText);
                        }
                        navigator.clipboard.writeText(selectedText);
                    }
                })
            )
        );
        if (this.onSearchResultsDidChange != null) {
            this.toDispose.push(this.searchAddon.onDidChangeResults(this.onSearchResultsDidChange.bind(this)));
        }

        this.mainFileSubject = getFileSubject(this.getZoneId(), TermFileName);
        this.mainFileSubject.subscribe(this.handleNewFileSubjectData.bind(this));
        if (!this.hasResized) {
            this.handleResize();
            if (!this.hasResized) {
                this.hasResized = true;
                this.initialResyncPromise = this.resyncController("init terminal");
            }
        }

        const rtInfoTask = (async () => {
            try {
                const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                });
                let shellState: ShellIntegrationStatus = null;

                if (rtInfo && rtInfo["shell:integration"]) {
                    shellState = rtInfo["shell:state"] as ShellIntegrationStatus;
                    globalStore.set(this.shellIntegrationStatusAtom, shellState || null);
                } else {
                    globalStore.set(this.shellIntegrationStatusAtom, null);
                }

                const lastCmd = rtInfo ? rtInfo["shell:lastcmd"] : null;
                const isCC = shellState === "running-command" && isClaudeCodeCommand(lastCmd);
                globalStore.set(this.lastCommandAtom, lastCmd || null);
                globalStore.set(this.claudeCodeActiveAtom, isCC);
            } catch (e) {
                console.log("Error loading runtime info:", e);
            }
        })();

        try {
            const [, , snapshot] = await Promise.all([
                this.initialResyncPromise ?? Promise.resolve(),
                rtInfoTask,
                this.loadInitialTerminalData(),
            ]);
            let isFirstDrain = true;
            while (this.heldData.length > 0 && !this.disposed) {
                let pending = this.heldData.splice(0, this.heldData.length);
                if (isFirstDrain) {
                    isFirstDrain = false;
                    if (snapshot.epoch === this.truncateEpoch) {
                        pending = dropSnapshotOverlappingPrefix(pending, snapshot.snapshotData);
                    }
                }
                for (const chunk of pending) {
                    if (this.disposed) {
                        break;
                    }
                    if (chunk.offset != null) {
                        const end = chunk.offset + chunk.data.byteLength;
                        if (end <= this.ptyOffset) {
                            continue;
                        }
                        if (chunk.offset < this.ptyOffset) {
                            const slice = chunk.data.subarray(this.ptyOffset - chunk.offset);
                            await this.doTerminalWrite(slice, end);
                            this.dataBytesProcessed += slice.byteLength;
                        } else {
                            await this.doTerminalWrite(chunk.data, end);
                            this.dataBytesProcessed += chunk.data.byteLength;
                        }
                    } else {
                        await this.doTerminalWrite(chunk.data, null);
                    }
                }
            }
        } finally {
            this.heldData = [];
            this.loaded = true;
        }
        this.runProcessIdleTimeout();
    }

    dispose() {
        this.disposed = true;
        if (this.idleTimeoutId != null) {
            clearTimeout(this.idleTimeoutId);
            this.idleTimeoutId = null;
        }
        if (this.idleCallbackId != null && typeof window.cancelIdleCallback === "function") {
            window.cancelIdleCallback(this.idleCallbackId);
            this.idleCallbackId = null;
        }
        this.cancelScheduledLiveWriteFlush();
        this.liveWriteQueue = [];
        this.liveWriteQueuedBytes = 0;
        this.liveWriteInFlight = false;
        this.liveWriteInFlightOffset = null;
        this.liveWriteToken++;
        (this.handleResize_debounced as { cancel?: () => void })?.cancel?.();
        if ((window as any).term === this) {
            (window as any).term = null;
        }
        this.promptMarkers.forEach((marker) => {
            try {
                marker.dispose();
            } catch (_) {
                /* nothing */
            }
        });
        this.promptMarkers = [];
        this.webglContextLossDisposable?.dispose();
        this.webglContextLossDisposable = null;
        if (this.webglAddon != null) {
            try {
                this.webglAddon.dispose();
            } catch (_) {
                /* nothing */
            }
            this.webglAddon = null;
        }
        this.terminal.dispose();
        this.toDispose.forEach((d) => {
            try {
                d.dispose();
            } catch (_) {
                /* nothing */
            }
        });
        this.mainFileSubject?.release();
    }

    handleTermData(data: string) {
        if (!this.loaded) {
            return;
        }
        if (this.isInputBlocked?.()) {
            return;
        }

        this.sendDataHandler?.(data);
        this.multiInputCallback?.(data);
    }

    addFocusListener(focusFn: () => void) {
        this.terminal.textarea.addEventListener("focus", focusFn);
    }

    cancelScheduledLiveWriteFlush() {
        if (this.liveWriteFlushRafId != null && typeof window.cancelAnimationFrame === "function") {
            window.cancelAnimationFrame(this.liveWriteFlushRafId);
            this.liveWriteFlushRafId = null;
        }
        if (this.liveWriteFlushTimerId != null) {
            clearTimeout(this.liveWriteFlushTimerId);
            this.liveWriteFlushTimerId = null;
        }
    }

    getLiveHighWaterOffset(): number {
        let highWater = this.ptyOffset;
        if (this.liveWriteInFlightOffset != null && this.liveWriteInFlightOffset > highWater) {
            highWater = this.liveWriteInFlightOffset;
        }
        for (let i = this.liveWriteQueue.length - 1; i >= 0; i--) {
            const qOff = this.liveWriteQueue[i].offset;
            if (qOff != null) {
                if (qOff > highWater) {
                    highWater = qOff;
                }
                break;
            }
        }
        return highWater;
    }

    dispatchLiveWrite(data: Uint8Array, offset?: number) {
        const token = ++this.liveWriteToken;
        this.liveWriteInFlight = true;
        this.liveWriteInFlightOffset = offset ?? this.getLiveHighWaterOffset() + data.byteLength;
        void this.doTerminalWrite(data, offset).finally(() => {
            if (this.liveWriteToken !== token) {
                return;
            }
            this.liveWriteInFlight = false;
            this.liveWriteInFlightOffset = null;
            if (!this.disposed && this.liveWriteQueue.length > 0) {
                this.scheduleLiveWriteFlush();
            }
        });
    }

    enqueueLiveChunk(data: Uint8Array, offset?: number) {
        if (this.disposed || data.byteLength === 0) {
            return;
        }
        // Fast path: keep small interactive chunks (echoes/keystrokes) zero-latency when queue is idle.
        if (
            !this.liveWriteInFlight &&
            this.liveWriteQueue.length === 0 &&
            this.liveWriteFlushRafId == null &&
            this.liveWriteFlushTimerId == null &&
            data.byteLength <= 4096
        ) {
            this.dispatchLiveWrite(data, offset);
            return;
        }
        this.liveWriteQueue.push({ data, offset });
        this.liveWriteQueuedBytes += data.byteLength;
        this.scheduleLiveWriteFlush();
    }

    scheduleLiveWriteFlush() {
        if (
            this.disposed ||
            this.liveWriteInFlight ||
            this.liveWriteFlushRafId != null ||
            this.liveWriteFlushTimerId != null
        ) {
            return;
        }
        const hidden = typeof document !== "undefined" && document.hidden;
        const useTimer =
            hidden ||
            this.liveWriteQueuedBytes >= MaxLiveWriteQueueBytes ||
            typeof window.requestAnimationFrame !== "function";
        if (useTimer) {
            this.liveWriteFlushTimerId = setTimeout(() => {
                this.liveWriteFlushTimerId = null;
                this.flushLiveWriteQueue();
            }, hidden ? 16 : 0);
            return;
        }
        this.liveWriteFlushRafId = window.requestAnimationFrame(() => {
            this.liveWriteFlushRafId = null;
            this.flushLiveWriteQueue();
        });
    }

    flushLiveWriteQueue() {
        if (this.disposed || this.liveWriteInFlight || this.liveWriteQueue.length === 0) {
            return;
        }
        // Coalesce queued chunks up to MaxLiveWriteBytesPerFrame so large bursts
        // (e.g. 3,000-line output) yield between frames instead of starving scroll input.
        // Raise batch size under high queue pressure so background/flood streams stay bounded in memory.
        const byteBudget =
            this.liveWriteQueuedBytes >= MaxLiveWriteQueueBytes
                ? HighThroughputLiveWriteBytesPerFrame
                : MaxLiveWriteBytesPerFrame;
        const batch: Uint8Array[] = [];
        let batchBytes = 0;
        let finalOffset: number | undefined = undefined;
        while (this.liveWriteQueue.length > 0 && batchBytes < byteBudget) {
            const head = this.liveWriteQueue[0];
            if (batchBytes > 0 && batchBytes + head.data.byteLength > byteBudget) {
                break;
            }
            this.liveWriteQueue.shift();
            if (head.data.byteLength > byteBudget && batch.length === 0) {
                const slice = head.data.subarray(0, byteBudget);
                const rest = head.data.subarray(byteBudget);
                const sliceOffset = head.offset != null ? head.offset - rest.byteLength : undefined;
                this.liveWriteQueue.unshift({ data: rest, offset: head.offset });
                batch.push(slice);
                batchBytes += slice.byteLength;
                this.liveWriteQueuedBytes = Math.max(0, this.liveWriteQueuedBytes - slice.byteLength);
                finalOffset = sliceOffset;
                break;
            }
            batch.push(head.data);
            batchBytes += head.data.byteLength;
            this.liveWriteQueuedBytes = Math.max(0, this.liveWriteQueuedBytes - head.data.byteLength);
            if (head.offset != null) {
                finalOffset = head.offset;
            }
        }
        if (batch.length === 0) {
            return;
        }
        let payload: Uint8Array;
        if (batch.length === 1) {
            payload = batch[0];
        } else {
            payload = new Uint8Array(batchBytes);
            let pos = 0;
            for (const part of batch) {
                payload.set(part, pos);
                pos += part.byteLength;
            }
        }
        this.dispatchLiveWrite(payload, finalOffset);
    }

    handleNewFileSubjectData(msg: WSFileEventData) {
        if (msg.fileop == "truncate") {
            this.truncateEpoch++;
            this.ptyOffset = 0;
            this.cancelScheduledLiveWriteFlush();
            this.liveWriteQueue = [];
            this.liveWriteQueuedBytes = 0;
            this.liveWriteInFlight = false;
            this.liveWriteInFlightOffset = null;
            this.liveWriteToken++;
            this.terminal.clear();
            this.heldData = [];
        } else if (msg.fileop == "append") {
            const decodedData = base64ToArray(msg.data64);
            const offset = typeof msg.offset === "number" ? msg.offset : undefined;
            if (this.loaded) {
                if (offset != null) {
                    const end = offset + decodedData.byteLength;
                    const highWater = this.getLiveHighWaterOffset();
                    if (end <= highWater) {
                        return;
                    }
                    if (offset < highWater) {
                        const slice = decodedData.subarray(highWater - offset);
                        this.dataBytesProcessed += slice.byteLength;
                        this.enqueueLiveChunk(slice, end);
                        return;
                    }
                    this.dataBytesProcessed += decodedData.byteLength;
                    this.enqueueLiveChunk(decodedData, end);
                    return;
                }
                this.enqueueLiveChunk(decodedData, undefined);
            } else {
                this.heldData.push({ data: decodedData, offset });
            }
        } else {
            console.log("bad fileop for terminal", msg);
            return;
        }
    }

    doTerminalWrite(data: string | Uint8Array, setPtyOffset?: number): Promise<void> {
        if (isDev() && this.loaded) {
            const dataStr = data instanceof Uint8Array ? new TextDecoder().decode(data) : data;
            this.recentWrites.push({ idx: this.recentWritesCounter++, ts: Date.now(), data: dataStr });
            if (this.recentWrites.length > 50) {
                this.recentWrites.shift();
            }
        }
        const writeEpoch = this.truncateEpoch;
        let resolve: () => void = null;
        const prtn = new Promise<void>((presolve, _) => {
            resolve = presolve;
        });
        this.terminal.write(data, () => {
            if (this.truncateEpoch === writeEpoch) {
                if (setPtyOffset != null) {
                    this.ptyOffset = setPtyOffset;
                } else {
                    this.ptyOffset += data.length;
                    this.dataBytesProcessed += data.length;
                }
                this.lastUpdated = Date.now();
            }
            resolve();
        });
        return prtn;
    }

    isOutputPersistenceEnabled(): boolean {
        const persist = globalStore.get(getOverrideConfigAtom(this.blockId, "term:persistoutput"));
        return persist !== false;
    }

    async loadInitialTerminalData(): Promise<{ snapshotData: Uint8Array | null; snapshotEnd: number; epoch: number }> {
        if (!this.isOutputPersistenceEnabled()) {
            return { snapshotData: null, snapshotEnd: 0, epoch: this.truncateEpoch };
        }
        const startTs = Date.now();
        const zoneId = this.getZoneId();
        const { data: cacheData, fileInfo: cacheFile } = await fetchTermoveFile(zoneId, TermCacheFileName);
        let ptyOffset = 0;
        if (cacheFile != null) {
            ptyOffset = cacheFile.meta?.["ptyoffset"] ?? 0;
            if (cacheData != null && cacheData.byteLength > 0) {
                const curTermSize: TermSize = { rows: this.terminal.rows, cols: this.terminal.cols };
                const fileTermSize: TermSize = cacheFile.meta?.["termsize"];
                let didResize = false;
                if (
                    fileTermSize != null &&
                    (fileTermSize.rows != curTermSize.rows || fileTermSize.cols != curTermSize.cols)
                ) {
                    console.log("terminal restore size mismatch, temp resize", fileTermSize, curTermSize);
                    this.terminal.resize(fileTermSize.cols, fileTermSize.rows);
                    didResize = true;
                }
                await this.doTerminalWrite(cacheData, ptyOffset);
                if (didResize) {
                    this.terminal.resize(curTermSize.cols, curTermSize.rows);
                }
            } else {
                this.ptyOffset = ptyOffset;
            }
        }
        const epochAtFetch = this.truncateEpoch;
        const { data: mainData, fileInfo: mainFile } = await fetchTermoveFile(zoneId, TermFileName, ptyOffset);
        console.log(
            `terminal loaded cachefile:${cacheData?.byteLength ?? 0} main:${mainData?.byteLength ?? 0} bytes, ${Date.now() - startTs}ms`
        );
        if (this.truncateEpoch !== epochAtFetch) {
            return { snapshotData: null, snapshotEnd: this.ptyOffset, epoch: epochAtFetch };
        }
        if (mainFile != null) {
            const bytes = mainData ?? new Uint8Array(0);
            const snapshotEnd =
                typeof mainFile.size === "number" && mainFile.size >= ptyOffset + bytes.byteLength
                    ? mainFile.size
                    : ptyOffset + bytes.byteLength;
            if (bytes.byteLength > 0) {
                await this.doTerminalWrite(bytes, snapshotEnd);
                this.dataBytesProcessed += bytes.byteLength;
            } else {
                this.ptyOffset = snapshotEnd;
            }
            return { snapshotData: bytes, snapshotEnd, epoch: epochAtFetch };
        }
        this.ptyOffset = ptyOffset;
        return { snapshotData: null, snapshotEnd: ptyOffset, epoch: epochAtFetch };
    }

    async resyncController(reason: string) {
        dlog("resync controller", this.blockId, reason);
        const rtOpts: RuntimeOpts = { termsize: { rows: this.terminal.rows, cols: this.terminal.cols } };
        try {
            await RpcApi.ControllerResyncCommand(TabRpcClient, {
                tabid: this.tabId,
                blockid: this.blockId,
                rtopts: rtOpts,
            });
        } catch (e) {
            console.log(`error controller resync (${reason})`, this.blockId, e);
        }
    }

    handleResize() {
        if (
            this.disposed ||
            !this.connectElem ||
            this.connectElem.clientWidth <= 0 ||
            this.connectElem.clientHeight <= 0
        ) {
            return;
        }
        const elemW = this.connectElem.clientWidth;
        const elemH = this.connectElem.clientHeight;
        if (this.hasResized && elemW === this.lastFitWidth && elemH === this.lastFitHeight) {
            return;
        }
        this.lastFitWidth = elemW;
        this.lastFitHeight = elemH;
        const oldRows = this.terminal.rows;
        const oldCols = this.terminal.cols;
        this.fitAddon.fit();
        if (oldRows !== this.terminal.rows || oldCols !== this.terminal.cols) {
            const termSize: TermSize = { rows: this.terminal.rows, cols: this.terminal.cols };
            console.log(
                "[termwrap] resize",
                `${oldRows}x${oldCols}`,
                "->",
                `${this.terminal.rows}x${this.terminal.cols}`
            );
            RpcApi.ControllerInputCommand(TabRpcClient, { blockid: this.blockId, termsize: termSize });
        }
        dlog("resize", `${this.terminal.rows}x${this.terminal.cols}`, `${oldRows}x${oldCols}`, this.hasResized);
        if (!this.hasResized) {
            this.hasResized = true;
            this.initialResyncPromise = this.resyncController("initial resize");
        }
    }

    processAndCacheData(idleDeadline?: IdleDeadline) {
        if (!this.isOutputPersistenceEnabled()) {
            this.dataBytesProcessed = 0;
            return;
        }
        if (this.dataBytesProcessed < MinDataProcessedForCache) {
            return;
        }
        if (this.liveWriteInFlight || this.liveWriteQueue.length > 0) {
            return;
        }
        const now = Date.now();
        if (now - this.lastScrollTs < 4000 || now - this.lastUpdated < 2000) {
            return;
        }
        if (idleDeadline && typeof idleDeadline.timeRemaining === "function" && idleDeadline.timeRemaining() < 12) {
            return;
        }
        const serializedOutput = this.serializeAddon.serialize();
        const termSize: TermSize = { rows: this.terminal.rows, cols: this.terminal.cols };
        console.log("idle timeout term", this.dataBytesProcessed, serializedOutput.length, termSize);
        fireAndForget(() =>
            services.BlockService.SaveTerminalState(this.blockId, serializedOutput, "full", this.ptyOffset, termSize)
        );
        this.dataBytesProcessed = 0;
    }

    runProcessIdleTimeout() {
        if (this.disposed) {
            return;
        }
        this.idleTimeoutId = setTimeout(() => {
            this.idleTimeoutId = null;
            if (this.disposed) {
                return;
            }
            this.idleCallbackId = window.requestIdleCallback((deadline) => {
                this.idleCallbackId = null;
                if (this.disposed) {
                    return;
                }
                this.processAndCacheData(deadline);
                this.runProcessIdleTimeout();
            });
        }, 5000);
    }

    async pasteHandler(e?: ClipboardEvent): Promise<void> {
        if (this.isInputBlocked?.()) {
            e?.preventDefault();
            e?.stopPropagation();
            return;
        }
        this.pasteActive = true;
        e?.preventDefault();
        e?.stopPropagation();

        try {
            const clipboardData = await extractAllClipboardData(e);
            let firstImage = true;
            for (const data of clipboardData) {
                if (data.image && SupportsImageInput) {
                    if (!firstImage) {
                        await new Promise((r) => setTimeout(r, 150));
                    }
                    const tempPath = await createTempFileFromBlob(data.image);
                    this.terminal.paste(tempPath + " ");
                    firstImage = false;
                }
                if (data.text) {
                    this.terminal.paste(data.text);
                }
            }
        } catch (err) {
            console.error("Paste error:", err);
        } finally {
            setTimeout(() => {
                this.pasteActive = false;
            }, 30);
        }
    }

    getScrollbackContent(): string {
        if (!this.terminal) {
            return "";
        }
        const buffer = this.terminal.buffer.active;
        const lines = bufferLinesToText(buffer, 0, buffer.length);
        return lines.join("\n");
    }
}
