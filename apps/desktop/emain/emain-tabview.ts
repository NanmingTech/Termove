// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import { adaptFromElectronKeyEvent, checkKeyPressed } from "@/util/keyutil";
import { CHORD_TIMEOUT } from "@/util/sharedconst";
import { dialog, Rectangle, shell, WebContentsView } from "electron";
import { createNewTermoveWindow, getTermoveWindowById } from "emain/emain-window";
import fs from "node:fs";
import path from "path";
import { getWebServerEndpoint } from "../frontend/util/endpoints";
import { AuthKey, configureAuthKeyRequestInjection } from "./authkey";
import { getGlobalIsQuitting, setWasActive } from "./emain-activity";
import { emainText } from "./emain-i18n";
import { getElectronAppBasePath, isDevVite, unamePlatform } from "./emain-platform";
import {
    attachWebviewSecurityHandler,
    decreaseZoomLevel,
    handleCtrlShiftFocus,
    handleCtrlShiftState,
    increaseZoomLevel,
    isAllowedWebviewNavigationUrl,
    isSafeExternalUrl,
    resetZoomLevel,
    shFrameNavHandler,
    shNavHandler,
} from "./emain-util";
import { ElectronWshClient } from "./emain-wsh";

function handleWindowsMenuAccelerators(
    waveEvent: TermoveKeyboardEvent,
    tabView: TermoveTabView,
    fullConfig: FullConfigType
): boolean {
    const waveWindow = getTermoveWindowById(tabView.waveWindowId);

    if (checkKeyPressed(waveEvent, "Alt:F4")) {
        waveWindow?.close();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:Shift:n")) {
        createNewTermoveWindow();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:Shift:r")) {
        tabView.webContents.reloadIgnoringCache();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:v")) {
        const ctrlVPaste = fullConfig?.settings?.["app:ctrlvpaste"];
        const shouldPaste = ctrlVPaste ?? true;
        if (!shouldPaste) {
            return false;
        }
        tabView.webContents.paste();
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:0")) {
        resetZoomLevel(tabView.webContents);
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:=") || checkKeyPressed(waveEvent, "Ctrl:Shift:=")) {
        increaseZoomLevel(tabView.webContents);
        return true;
    }

    if (checkKeyPressed(waveEvent, "Ctrl:-") || checkKeyPressed(waveEvent, "Ctrl:Shift:-")) {
        decreaseZoomLevel(tabView.webContents);
        return true;
    }

    if (checkKeyPressed(waveEvent, "F11")) {
        if (waveWindow) {
            waveWindow.setFullScreen(!waveWindow.isFullScreen());
        }
        return true;
    }

    for (let i = 1; i <= 9; i++) {
        if (checkKeyPressed(waveEvent, `Alt:Ctrl:${i}`)) {
            const workspaceNum = i - 1;
            RpcApi.WorkspaceListCommand(ElectronWshClient).then((workspaceList) => {
                if (workspaceList && workspaceNum < workspaceList.length) {
                    const workspace = workspaceList[workspaceNum];
                    if (waveWindow) {
                        waveWindow.switchWorkspace(workspace.workspacedata.oid);
                    }
                }
            });
            return true;
        }
    }

    if (checkKeyPressed(waveEvent, "Alt:Shift:i")) {
        tabView.webContents.toggleDevTools();
        return true;
    }

    return false;
}

function computeBgColor(fullConfig: FullConfigType): string {
    const settings = fullConfig?.settings;
    const isTransparent = settings?.["window:transparent"] ?? false;
    const isBlur = !isTransparent && (settings?.["window:blur"] ?? false);
    if (isTransparent) {
        return "#00000000";
    } else if (isBlur) {
        return "#00000000";
    } else {
        return "#222222";
    }
}

const wcIdToTermoveTabMap = new Map<number, TermoveTabView>();
const windowIdToTermoveTabMap = new Map<string, TermoveTabView>();

export function getTermoveTabViewByWebContentsId(webContentsId: number): TermoveTabView {
    if (webContentsId == null) {
        return null;
    }
    return wcIdToTermoveTabMap.get(webContentsId);
}

export class TermoveTabView extends WebContentsView {
    waveWindowId: string;
    isActiveTab: boolean = true;
    isTermoveAIOpen: boolean;
    private _waveTabId: string;
    loadedTabIds = new Set<string>();
    lastUsedTs: number;
    createdTs: number;
    initPromise: Promise<void>;
    initResolve: () => void;
    savedInitOpts: TermoveInitOpts;
    waveReadyPromise: Promise<void>;
    waveReadyResolve: () => void;
    isInitialized: boolean = false;
    isTermoveReady: boolean = false;
    isDestroyed: boolean = false;
    keyboardChordMode: boolean = false;
    resetChordModeTimeout: NodeJS.Timeout = null;
    currentFullConfig: FullConfigType = null;
    activeTransferCount: number = 0;
    activeDownloadPaths = new Set<string>();
    activeTabDownloadPaths = new Map<string, string[]>();

    constructor(fullConfig: FullConfigType) {
        console.log("createBareTabView");
        super({
            webPreferences: {
                preload: path.join(getElectronAppBasePath(), "preload", "index.cjs"),
                webviewTag: true,
                backgroundThrottling: false,
            },
        });
        this.createdTs = Date.now();
        this.lastUsedTs = this.createdTs;
        this.isTermoveAIOpen = false;
        this.savedInitOpts = null;
        const rawDims = fullConfig?.settings?.["window:dimensions"];
        const dimMatch = typeof rawDims === "string" ? /^(\d+)\s*x\s*(\d+)$/i.exec(rawDims.trim()) : null;
        const initWidth = dimMatch ? Math.max(400, Number(dimMatch[1])) : 1280;
        const initHeight = dimMatch ? Math.max(300, Number(dimMatch[2])) : 800;
        this.setBounds({ x: 0, y: 0, width: initWidth, height: initHeight });
        this.resetInitPromises();
        const wcId = this.webContents.id;
        wcIdToTermoveTabMap.set(wcId, this);
        if (isDevVite) {
            this.webContents.loadURL(`${process.env.ELECTRON_RENDERER_URL}/index.html`);
        } else {
            this.webContents.loadFile(path.join(getElectronAppBasePath(), "frontend", "index.html"));
        }
        this.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
            if (isMainFrame && !isInPlace && this.isInitialized) {
                this.loadedTabIds = new Set(this._waveTabId ? [this._waveTabId] : []);
            }
        });
        let lastRecovery = 0;
        this.webContents.on("render-process-gone", async (_event, details) => {
            if (["killed", "crashed", "oom", "abnormal-exit"].includes(details.reason)) {
                void cancelAndCleanupTransfersForTabViews([this]);
            }
            if (!this.waveTabId || !["killed", "crashed", "oom", "abnormal-exit"].includes(details.reason)) return;
            // Let Electron finish removing the old render frame before starting a replacement.
            await new Promise<void>((resolve) => setImmediate(resolve));
            if (getGlobalIsQuitting() || this.webContents.isDestroyed()) return;
            if (Date.now() - lastRecovery < 60000) {
                const window = getTermoveWindowById(this.waveWindowId);
                if (!window || window.isDestroyed()) return;
                const answer = await dialog.showMessageBox(window, {
                    type: "warning",
                    message: emainText("This workspace stopped responding again.", "此工作区再次停止响应。"),
                    detail: emainText(
                        "Reload the saved workspace and reconnect to available terminals?",
                        "是否重新加载已保存的工作区并重连可用终端？"
                    ),
                    buttons: [emainText("Reload workspace", "重新加载工作区"), emainText("Later", "稍后")],
                    defaultId: 1,
                    cancelId: 1,
                });
                if (answer.response !== 0) return;
            }
            lastRecovery = Date.now();
            this.loadedTabIds = new Set(this._waveTabId ? [this._waveTabId] : []);
            this.resetInitPromises();
            if (!this.webContents.isDestroyed()) this.webContents.reload();
        });
        this.webContents.on("destroyed", () => {
            wcIdToTermoveTabMap.delete(wcId);
            if (this.waveWindowId && windowIdToTermoveTabMap.get(this.waveWindowId) === this) {
                windowIdToTermoveTabMap.delete(this.waveWindowId);
            }
            this.loadedTabIds.clear();
            this.activeTransferCount = 0;
            this.activeDownloadPaths.clear();
            this.activeTabDownloadPaths.clear();
            this.isDestroyed = true;
        });
        this.setBackgroundColor(computeBgColor(fullConfig));
        this.currentFullConfig = fullConfig;
    }

    applyFullConfig(fullConfig: FullConfigType) {
        if (!fullConfig) {
            return;
        }
        this.currentFullConfig = fullConfig;
        if (!this.isDestroyed) {
            this.setBackgroundColor(computeBgColor(fullConfig));
        }
    }

    private resetInitPromises() {
        this.isInitialized = false;
        this.isTermoveReady = false;
        this.initPromise = new Promise((resolve) => {
            this.initResolve = resolve;
        });
        this.initPromise.then(() => {
            this.isInitialized = true;
            console.log("tabview init", Date.now() - this.createdTs + "ms");
        });
        this.waveReadyPromise = new Promise((resolve) => {
            this.waveReadyResolve = resolve;
        });
        this.waveReadyPromise.then(() => {
            this.isTermoveReady = true;
        });
    }

    get waveTabId(): string {
        return this._waveTabId;
    }

    set waveTabId(waveTabId: string) {
        this._waveTabId = waveTabId;
        if (waveTabId) {
            this.loadedTabIds.add(waveTabId);
        }
    }

    hasLoadedTab(tabId: string): boolean {
        return Boolean(tabId && this.loadedTabIds.has(tabId));
    }

    notifyTabClosed(tabId: string) {
        this.loadedTabIds.delete(tabId);
        if (!this.isDestroyed && !this.webContents.isDestroyed()) {
            this.webContents.send("wave-tab-closed", tabId);
        }
    }

    clearInactiveLoadedTabs() {
        this.loadedTabIds = new Set(this._waveTabId ? [this._waveTabId] : []);
        if (!this.isDestroyed && !this.webContents.isDestroyed()) {
            this.webContents.send("wave-clear-tab-cache", this._waveTabId);
        }
    }

    setKeyboardChordMode(mode: boolean) {
        this.keyboardChordMode = mode;
        if (mode) {
            if (this.resetChordModeTimeout) {
                clearTimeout(this.resetChordModeTimeout);
            }
            this.resetChordModeTimeout = setTimeout(() => {
                this.keyboardChordMode = false;
            }, CHORD_TIMEOUT);
        } else {
            if (this.resetChordModeTimeout) {
                clearTimeout(this.resetChordModeTimeout);
                this.resetChordModeTimeout = null;
            }
        }
    }

    positionTabOnScreen(winBounds: Rectangle) {
        const curBounds = this.getBounds();
        if (
            curBounds.width == winBounds.width &&
            curBounds.height == winBounds.height &&
            curBounds.x == 0 &&
            curBounds.y == 0
        ) {
            return;
        }
        this.setBounds({ x: 0, y: 0, width: winBounds.width, height: winBounds.height });
    }

    positionTabOffScreen(winBounds: Rectangle) {
        this.setBounds({
            x: -15000,
            y: -15000,
            width: winBounds.width,
            height: winBounds.height,
        });
    }

    isOnScreen() {
        const bounds = this.getBounds();
        return bounds.x == 0 && bounds.y == 0;
    }

    destroy() {
        console.log("destroy tabview", this.waveWindowId, this.waveTabId);
        if (this.waveWindowId && windowIdToTermoveTabMap.get(this.waveWindowId) === this) {
            windowIdToTermoveTabMap.delete(this.waveWindowId);
        }
        this.loadedTabIds.clear();
        if (!this.isDestroyed) {
            this.webContents?.close();
        }
        this.isDestroyed = true;
    }
}

let MaxCacheSize = 10;

export function setMaxTabCacheSize(size: number) {
    console.log("setMaxTabCacheSize", size);
    MaxCacheSize = size;
}

export function getMaxTabCacheSize(): number {
    return MaxCacheSize;
}

export function getTermoveTabView(waveTabId: string): TermoveTabView | undefined {
    if (!waveTabId) {
        return undefined;
    }
    for (const tabView of wcIdToTermoveTabMap.values()) {
        if (tabView.waveTabId === waveTabId || tabView.hasLoadedTab(waveTabId)) {
            tabView.lastUsedTs = Date.now();
            return tabView;
        }
    }
    return undefined;
}

export function clearTabCache() {
    for (const tabView of wcIdToTermoveTabMap.values()) {
        tabView.clearInactiveLoadedTabs();
    }
}

let prewarmedPrimaryTabView: TermoveTabView = null;

function createConfiguredTabView(fullConfig: FullConfigType): TermoveTabView {
    const tabView = new TermoveTabView(fullConfig);
    tabView.webContents.on("will-prevent-unload", (event) => {
        const choice = dialog.showMessageBoxSync({
            type: "warning",
            buttons: [
                emainText("Keep editing", "继续编辑"),
                emainText("Discard and continue", "放弃更改并继续"),
            ],
            defaultId: 0,
            cancelId: 0,
            message: emainText(
                "This tab contains unsaved edits. Discard them and continue?",
                "此标签页包含未保存的更改。放弃这些更改并继续吗？"
            ),
        });
        if (choice === 1) event.preventDefault();
    });
    tabView.webContents.on("will-navigate", shNavHandler);
    tabView.webContents.on("will-frame-navigate", shFrameNavHandler);
    attachWebviewSecurityHandler(
        tabView.webContents,
        path.join(getElectronAppBasePath(), "preload", "preload-webview.cjs")
    );
    tabView.webContents.on("did-attach-webview", (_event, wc) => {
        wc.on("will-navigate", (navEvent, navUrl) => {
            if (!isAllowedWebviewNavigationUrl(navUrl)) {
                console.log("webview blocked disallowed navigation", navUrl);
                navEvent.preventDefault();
            }
        });
        wc.setWindowOpenHandler((details) => {
            if (wc == null || wc.isDestroyed() || tabView.webContents == null || tabView.webContents.isDestroyed()) {
                return { action: "deny" };
            }
            tabView.webContents.send("webview-new-window", wc.id, details);
            return { action: "deny" };
        });
    });
    tabView.webContents.on("before-input-event", (e, input) => {
        const waveEvent = adaptFromElectronKeyEvent(input);
        handleCtrlShiftState(tabView.webContents, waveEvent);
        setWasActive(true);
        if (input.type == "keyDown" && tabView.keyboardChordMode) {
            e.preventDefault();
            tabView.setKeyboardChordMode(false);
            tabView.webContents.send("reinject-key", waveEvent);
            return;
        }

        if (unamePlatform === "win32" && input.type == "keyDown") {
            if (handleWindowsMenuAccelerators(waveEvent, tabView, tabView.currentFullConfig)) {
                e.preventDefault();
                return;
            }
        } else if (unamePlatform === "linux" && input.type == "keyDown" && checkKeyPressed(waveEvent, "Alt:F4")) {
            getTermoveWindowById(tabView.waveWindowId)?.close();
            e.preventDefault();
            return;
        }
    });
    tabView.webContents.setWindowOpenHandler(({ url }) => {
        if (isSafeExternalUrl(url)) {
            console.log("openExternal fallback", url);
            shell.openExternal(url);
        }
        console.log("window-open denied", url);
        return { action: "deny" };
    });
    tabView.webContents.on("blur", () => {
        handleCtrlShiftFocus(tabView.webContents, false);
    });
    if (getWebServerEndpoint()) {
        configureAuthKeyRequestInjection(tabView.webContents.session);
    }
    return tabView;
}

export function prewarmPrimaryTabView(launchSettings?: SettingsType) {
    if (prewarmedPrimaryTabView != null) {
        return;
    }
    const seedConfig = (launchSettings ? { settings: launchSettings } : null) as FullConfigType;
    prewarmedPrimaryTabView = createConfiguredTabView(seedConfig);
}

export function disposeUnusedPrewarmedTabView() {
    if (prewarmedPrimaryTabView != null) {
        const unused = prewarmedPrimaryTabView;
        prewarmedPrimaryTabView = null;
        if (!unused.isDestroyed) {
            unused.destroy();
        }
    }
}

// returns [tabview, initialized] — reuses a single WebContentsView per TermoveBrowserWindow
export async function getOrCreateWebViewForTab(
    waveWindowId: string,
    tabId: string,
    providedFullConfig?: FullConfigType
): Promise<[TermoveTabView, boolean]> {
    const existing = windowIdToTermoveTabMap.get(waveWindowId);
    if (existing && !existing.isDestroyed && !existing.webContents.isDestroyed()) {
        existing.lastUsedTs = Date.now();
        existing.waveTabId = tabId;
        if (providedFullConfig) {
            existing.applyFullConfig(providedFullConfig);
        }
        if (existing.savedInitOpts) {
            existing.savedInitOpts = {
                ...existing.savedInitOpts,
                tabId,
                activate: true,
            };
        }
        return [existing, Boolean(existing.savedInitOpts)];
    }
    const fullConfig = providedFullConfig ?? (await RpcApi.GetFullConfigCommand(ElectronWshClient));
    let tabView: TermoveTabView = null;
    if (
        prewarmedPrimaryTabView != null &&
        !prewarmedPrimaryTabView.isDestroyed &&
        !prewarmedPrimaryTabView.webContents.isDestroyed()
    ) {
        tabView = prewarmedPrimaryTabView;
        prewarmedPrimaryTabView = null;
        tabView.applyFullConfig(fullConfig);
        if (getWebServerEndpoint()) {
            configureAuthKeyRequestInjection(tabView.webContents.session);
        }
    } else {
        prewarmedPrimaryTabView = null;
        tabView = createConfiguredTabView(fullConfig);
    }
    tabView.waveWindowId = waveWindowId;
    tabView.lastUsedTs = Date.now();
    tabView.waveTabId = tabId;
    windowIdToTermoveTabMap.set(waveWindowId, tabView);
    return [tabView, false];
}

export async function cleanupStagedUploadsOnBackend(): Promise<void> {
    try {
        const endpoint = getWebServerEndpoint();
        if (!endpoint) {
            return;
        }
        const url =
            endpoint.startsWith("http://") || endpoint.startsWith("https://")
                ? `${endpoint}/wave/cancel-staged-uploads`
                : `http://${endpoint}/wave/cancel-staged-uploads`;
        await fetch(url, {
            method: "POST",
            headers: { "X-AuthKey": AuthKey },
            signal: AbortSignal.timeout(1500),
        });
    } catch {
        // Ignore if wavesrv is already shutting down.
    }
}

export async function cancelAndCleanupTransfersForTabViews(
    tabViews: Iterable<TermoveTabView>,
    tabIdFilter?: string
): Promise<void> {
    const localPathsToDelete = new Set<string>();
    const jsPromises: Promise<unknown>[] = [];

    for (const tabView of tabViews) {
        if (!tabView) {
            continue;
        }
        if (tabIdFilter) {
            const tabPaths = tabView.activeTabDownloadPaths.get(tabIdFilter) ?? [];
            for (const p of tabPaths) {
                if (p) {
                    localPathsToDelete.add(p);
                    tabView.activeDownloadPaths.delete(p);
                }
            }
            tabView.activeTabDownloadPaths.delete(tabIdFilter);
        } else {
            for (const p of tabView.activeDownloadPaths) {
                if (p) {
                    localPathsToDelete.add(p);
                }
            }
            tabView.activeDownloadPaths.clear();
            tabView.activeTabDownloadPaths.clear();
            tabView.activeTransferCount = 0;
        }

        if (!tabView.isDestroyed && tabView.webContents && !tabView.webContents.isDestroyed()) {
            const expr = tabIdFilter
                ? `Boolean(window.__termoveCancelTabTransfers && (window.__termoveCancelTabTransfers(${JSON.stringify(tabIdFilter)}), true))`
                : `Boolean(window.__termoveCancelAllTransfers && (window.__termoveCancelAllTransfers(), true))`;
            jsPromises.push(
                Promise.race([
                    tabView.webContents.executeJavaScript(expr).catch(() => {}),
                    new Promise<void>((resolve) => setTimeout(resolve, 350)),
                ])
            );
        }
    }

    await Promise.all(jsPromises);
    await Promise.all([
        cleanupStagedUploadsOnBackend(),
        ...[...localPathsToDelete].map((p) => fs.promises.rm(p, { force: true }).catch(() => {})),
    ]);
}
