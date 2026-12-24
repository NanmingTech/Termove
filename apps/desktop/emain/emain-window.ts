// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ClientService, ObjectService, WindowService, WorkspaceService } from "@/app/store/services";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { fireAndForget } from "@/util/util";
import {
    BaseWindow,
    BaseWindowConstructorOptions,
    dialog,
    globalShortcut,
    ipcMain,
    nativeTheme,
    screen,
    webContents,
} from "electron";
import { globalEvents } from "emain/emain-events";
import path from "path";
import { debounce } from "throttle-debounce";
import {
    getGlobalIsQuitting,
    getGlobalIsRelaunching,
    setGlobalIsRelaunching,
    setWasActive,
    setWasInFg,
} from "./emain-activity";
import { emainText } from "./emain-i18n";
import { log } from "./emain-log";
import { getElectronAppBasePath, isDev, unamePlatform } from "./emain-platform";
import { evaluateTaskCloseGuard } from "./emain-taskguard";
import {
    cancelAndCleanupTransfersForTabViews,
    getOrCreateWebViewForTab,
    getTermoveTabViewByWebContentsId,
    TermoveTabView,
} from "./emain-tabview";
import { delay, ensureBoundsAreVisible, waveKeyToElectronKey } from "./emain-util";
import { ElectronWshClient } from "./emain-wsh";
import { cleanupRemoteToolsForClosedTab } from "./remote-tools";
import { updater } from "./updater";

const DevInitTimeoutMs = 5000;

export type WindowOpts = {
    unamePlatform: NodeJS.Platform;
    isPrimaryStartupWindow?: boolean;
    foregroundWindow?: boolean;
};

export const MinWindowWidth = 800;
export const MinWindowHeight = 500;

export function calculateWindowBounds(
    winSize?: { width?: number; height?: number },
    pos?: { x?: number; y?: number },
    settings?: any
): { x: number; y: number; width: number; height: number } {
    let winWidth = winSize?.width;
    let winHeight = winSize?.height;
    const winPosX = pos?.x ?? 100;
    const winPosY = pos?.y ?? 100;

    if (
        (winWidth == null || winWidth === 0 || winHeight == null || winHeight === 0) &&
        settings?.["window:dimensions"]
    ) {
        const dimensions = settings["window:dimensions"];
        const match = dimensions.match(/^(\d+)[xX](\d+)$/);

        if (match) {
            const [, dimensionWidth, dimensionHeight] = match;
            const parsedWidth = parseInt(dimensionWidth, 10);
            const parsedHeight = parseInt(dimensionHeight, 10);

            if ((!winWidth || winWidth === 0) && Number.isFinite(parsedWidth) && parsedWidth > 0) {
                winWidth = parsedWidth;
            }
            if ((!winHeight || winHeight === 0) && Number.isFinite(parsedHeight) && parsedHeight > 0) {
                winHeight = parsedHeight;
            }
        } else {
            console.warn('Invalid window:dimensions format. Expected "widthxheight".');
        }
    }

    if (winWidth == null || winWidth == 0) {
        const primaryDisplay = screen.getPrimaryDisplay();
        const { width } = primaryDisplay.workAreaSize;
        winWidth = width - winPosX - 100;
        if (winWidth > 2000) {
            winWidth = 2000;
        }
    }
    if (winHeight == null || winHeight == 0) {
        const primaryDisplay = screen.getPrimaryDisplay();
        const { height } = primaryDisplay.workAreaSize;
        winHeight = height - winPosY - 100;
        if (winHeight > 1200) {
            winHeight = 1200;
        }
    }

    winWidth = Math.max(winWidth, MinWindowWidth);
    winHeight = Math.max(winHeight, MinWindowHeight);

    const winBounds = {
        x: winPosX,
        y: winPosY,
        width: winWidth,
        height: winHeight,
    };
    return ensureBoundsAreVisible(winBounds);
}

export const waveWindowMap = new Map<string, TermoveBrowserWindow>(); // waveWindowId -> TermoveBrowserWindow

// on blur we do not set this to null (but on destroy we do), so this tracks the *last* focused window
// e.g. it persists when the app itself is not focused
export let focusedTermoveWindow: TermoveBrowserWindow = null;

// quake window for toggle hotkey (show/hide behavior)
let quakeWindow: TermoveBrowserWindow | null = null;

export function getQuakeWindow(): TermoveBrowserWindow | null {
    return quakeWindow;
}

let cachedClientId: string = null;
let hasCompletedFirstRelaunch = false;

async function getClientId() {
    if (cachedClientId != null) {
        return cachedClientId;
    }
    const clientData = await ClientService.GetClientData();
    cachedClientId = clientData?.oid;
    return cachedClientId;
}

type WindowActionQueueEntry =
    | {
          op: "switchtab";
          tabId: string;
          setInBackend: boolean;
          primaryStartupTab?: boolean;
      }
    | {
          op: "createtab";
      }
    | {
          op: "closetab";
          tabId: string;
      }
    | {
          op: "switchworkspace";
          workspaceId: string;
      };

function isNonEmptyUnsavedWorkspace(workspace: Workspace): boolean {
    return !workspace.name && !workspace.icon && workspace.tabids?.length > 1;
}

let firstWorkspaceShownMs: number = null;
export function getFirstWorkspaceShownMs() { return firstWorkspaceShownMs; }

export function resolveEffectiveThemeIsLight(themeSetting?: string): boolean {
    if (themeSetting === "light") {
        return true;
    }
    if (themeSetting === "dark") {
        return false;
    }
    return !nativeTheme.shouldUseDarkColors;
}

export function applyThemeToAllWindows(themeSetting?: string) {
    const isLight = resolveEffectiveThemeIsLight(themeSetting);
    const bgColor = isLight ? "#f5f6f7" : "#222222";
    const symbolColor = isLight ? "#1f2328" : "#c3c8c2";
    for (const win of waveWindowMap.values()) {
        if (!win || win.isDestroyed()) {
            continue;
        }
        try {
            const isTransparent = win.initialFullConfigData?.settings?.["window:transparent"] ?? false;
            const isBlur = !isTransparent && (win.initialFullConfigData?.settings?.["window:blur"] ?? false);
            if (!isTransparent && !isBlur) {
                win.setBackgroundColor(bgColor);
            }
            if (unamePlatform === "win32") {
                win.setTitleBarOverlay({
                    color: bgColor,
                    symbolColor,
                    height: 32,
                });
            } else if (unamePlatform === "linux") {
                win.setTitleBarOverlay({
                    color: "#00000000",
                    symbolColor: isLight ? "#1f2328" : "white",
                });
            }
        } catch (e) {
            console.log("error updating window theme chrome", win.waveWindowId, e);
        }
    }
}

export class TermoveBrowserWindow extends BaseWindow {
    waveWindowId: string;
    workspaceId: string;
    allLoadedTabViews: Map<string, TermoveTabView>;
    activeTabView: TermoveTabView;
    initialWaveWindowData: TermoveWindow;
    initialWorkspaceData: Workspace;
    initialFullConfigData: FullConfigType;
    private canClose: boolean;
    private closeConfirmationInProgress: boolean;
    private deleteAllowed: boolean;
    private actionQueue: WindowActionQueueEntry[];

    constructor(waveWindow: TermoveWindow, fullConfig: FullConfigType, opts: WindowOpts) {
        const settings = fullConfig?.settings;
        const isLightTheme = resolveEffectiveThemeIsLight(settings?.["window:theme"]);
        const defaultBgColor = isLightTheme ? "#f5f6f7" : "#222222";
        const winSymbolColor = isLightTheme ? "#1f2328" : "#c3c8c2";

        console.log("create win", waveWindow.oid);
        const winBounds = calculateWindowBounds(waveWindow.winsize, waveWindow.pos, settings);
        const winOpts: BaseWindowConstructorOptions = {
            x: winBounds.x,
            y: winBounds.y,
            width: winBounds.width,
            height: winBounds.height,
            minWidth: MinWindowWidth,
            minHeight: MinWindowHeight,
            show: false,
        };

        const isTransparent = settings?.["window:transparent"] ?? false;
        const isBlur = !isTransparent && (settings?.["window:blur"] ?? false);

        if (opts.unamePlatform === "darwin") {
            winOpts.titleBarStyle = "hiddenInset";
            winOpts.titleBarOverlay = false;
            winOpts.autoHideMenuBar = !settings?.["window:showmenubar"];
            winOpts.acceptFirstMouse = true;
            if (isTransparent) {
                winOpts.transparent = true;
            } else if (isBlur) {
                winOpts.vibrancy = "fullscreen-ui";
            } else {
                winOpts.backgroundColor = defaultBgColor;
            }
        } else if (opts.unamePlatform === "linux") {
            winOpts.titleBarStyle = settings["window:nativetitlebar"] ? "default" : "hidden";
            winOpts.titleBarOverlay = {
                symbolColor: isLightTheme ? "#1f2328" : "white",
                color: "#00000000",
            };
            winOpts.icon = path.join(getElectronAppBasePath(), "public/logos/termove-logo-dark.png");
            winOpts.autoHideMenuBar = !settings?.["window:showmenubar"];
            if (isTransparent) {
                winOpts.transparent = true;
            } else {
                winOpts.backgroundColor = defaultBgColor;
            }
        } else if (opts.unamePlatform === "win32") {
            winOpts.titleBarStyle = "hidden";
            winOpts.titleBarOverlay = {
                color: defaultBgColor,
                symbolColor: winSymbolColor,
                height: 32,
            };
            if (isTransparent) {
                winOpts.transparent = true;
            } else if (isBlur) {
                winOpts.backgroundMaterial = "acrylic";
            } else {
                winOpts.backgroundColor = defaultBgColor;
            }
        }

        super(winOpts);
        this.once("show", () => {
            if (firstWorkspaceShownMs == null) firstWorkspaceShownMs = Math.round(process.uptime() * 1000);
        });

        if (opts.unamePlatform === "win32") {
            this.setMenu(null);
        }

        const fullscreenOnLaunch = fullConfig?.settings["window:fullscreenonlaunch"];
        if (fullscreenOnLaunch && opts.foregroundWindow) {
            this.once("show", () => {
                this.setFullScreen(true);
            });
        }
        this.actionQueue = [];
        this.waveWindowId = waveWindow.oid;
        this.workspaceId = waveWindow.workspaceid;
        this.allLoadedTabViews = new Map<string, TermoveTabView>();
        const winBoundsPoller = setInterval(() => {
            if (this.isDestroyed()) {
                clearInterval(winBoundsPoller);
                return;
            }
            if (this.actionQueue.length > 0) {
                return;
            }
            this.finalizePositioning();
        }, 1000);
        this.on(
            // @ts-expect-error -- "resize" event with debounce handler not in Electron type definitions
            "resize",
            debounce(400, (e) => this.mainResizeHandler(e))
        );
        this.on("resize", () => {
            if (this.isDestroyed()) {
                return;
            }
            this.activeTabView?.positionTabOnScreen(this.getContentBounds());
        });
        this.on(
            // @ts-expect-error -- "move" event with debounce handler not in Electron type definitions
            "move",
            debounce(400, (e) => this.mainResizeHandler(e))
        );
        this.on("enter-full-screen", async () => {
            if (this.isDestroyed()) {
                return;
            }
            console.log("enter-full-screen event", this.getContentBounds());
            const tabView = this.activeTabView;
            if (tabView) {
                tabView.webContents.send("fullscreen-change", true);
            }
            this.activeTabView?.positionTabOnScreen(this.getContentBounds());
        });
        this.on("leave-full-screen", async () => {
            if (this.isDestroyed()) {
                return;
            }
            const tabView = this.activeTabView;
            if (tabView) {
                tabView.webContents.send("fullscreen-change", false);
            }
            this.activeTabView?.positionTabOnScreen(this.getContentBounds());
        });
        this.on("focus", () => {
            if (this.isDestroyed()) {
                return;
            }
            if (getGlobalIsRelaunching()) {
                return;
            }
            focusedTermoveWindow = this; // eslint-disable-line @typescript-eslint/no-this-alias
            console.log("focus win", this.waveWindowId);
            fireAndForget(() => ClientService.FocusWindow(this.waveWindowId));
            setWasInFg(true);
            setWasActive(true);
            setTimeout(() => globalEvents.emit("windows-updated"), 50);
        });
        this.on("blur", () => {
            setTimeout(() => globalEvents.emit("windows-updated"), 50);
        });
        this.on("close", (e) => {
            if (this.canClose) {
                return;
            }
            if (this.isDestroyed()) {
                return;
            }
            this.closeAllDevTools();
            console.log("win 'close' handler fired", this.waveWindowId);
            if (getGlobalIsQuitting() || updater?.status == "installing" || getGlobalIsRelaunching()) {
                return;
            }
            e.preventDefault();
            if (this.closeConfirmationInProgress) {
                return;
            }
            this.closeConfirmationInProgress = true;
            fireAndForget(async () => {
                try {
                    const numWindows = waveWindowMap.size;
                    const closingQuitsApp = numWindows <= 1 && unamePlatform !== "darwin";
                    let fullConfig: FullConfigType = null;
                    try {
                        fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient, { timeout: 2000 });
                    } catch {
                        // Keep protective defaults if config fetch fails.
                    }
                    const hasTransfer = await this.hasActiveTransfers();
                    if (hasTransfer) {
                        const choice = dialog.showMessageBoxSync(this, {
                            type: "warning",
                            defaultId: 0,
                            cancelId: 0,
                            buttons: [
                                emainText("Keep Transferring", "继续传输", fullConfig),
                                emainText("Cancel Transfers and Close", "中止传输并关闭", fullConfig),
                            ],
                            title: emainText("File Transfer in Progress", "文件正在传输", fullConfig),
                            message: emainText(
                                "A file transfer is still in progress. Closing this window will cancel unfinished transfers and clean up temporary files.\n\nClose anyway?",
                                "当前仍有未完成的文件传输。关闭窗口将中止传输并清理未完成的临时文件。\n\n确定仍要关闭吗？",
                                fullConfig
                            ),
                        });
                        if (choice === 0) {
                            return;
                        }
                        await this.cancelAndCleanupTransfers();
                    }
                    const willDeleteTabs = numWindows > 1 || !(fullConfig?.settings?.["window:savelastwindow"] ?? true);
                    const protectRunningTasks = fullConfig?.settings?.["tab:protectrunningtasks"] ?? true;
                    const confirmQuitOnLastWin =
                        closingQuitsApp &&
                        !process.env.TERMOVE_NOCONFIRMQUIT &&
                        (fullConfig?.settings?.["app:confirmquit"] ?? true);

                    if ((closingQuitsApp || willDeleteTabs) && (protectRunningTasks || confirmQuitOnLastWin)) {
                        let runningTasks: RunningTaskItem[] = [];
                        let statusUnknown = false;
                        if (protectRunningTasks) {
                            try {
                                const summary = await RpcApi.ListRunningTasksCommand(
                                    ElectronWshClient,
                                    {},
                                    { timeout: 2000 }
                                );
                                runningTasks = summary?.tasks ?? [];
                                if (!closingQuitsApp && runningTasks.length > 0) {
                                    const workspace = await WorkspaceService.GetWorkspace(this.workspaceId);
                                    const tabSet = new Set(workspace?.tabids ?? []);
                                    if (tabSet.size > 0) {
                                        runningTasks = runningTasks.filter((t) => tabSet.has(t.tabid));
                                    }
                                }
                            } catch (err) {
                                console.log("win close: error listing running tasks", this.waveWindowId, err);
                                statusUnknown = true;
                            }
                        }
                        const decision = evaluateTaskCloseGuard({
                            scope: closingQuitsApp ? "quit" : "window",
                            protectRunningTasks,
                            alwaysConfirm: confirmQuitOnLastWin,
                            tasks: runningTasks,
                            statusUnknown,
                            fullConfig,
                        });
                        if (decision.shouldPrompt && decision.prompt) {
                            const choice = dialog.showMessageBoxSync(this, {
                                type: decision.prompt.type,
                                defaultId: decision.prompt.defaultId,
                                cancelId: decision.prompt.cancelId,
                                buttons: [decision.prompt.cancelButtonLabel, decision.prompt.confirmButtonLabel],
                                title: decision.prompt.title,
                                message: decision.prompt.message,
                            });
                            if (choice === 0) {
                                return;
                            }
                        }
                    }

                    if (willDeleteTabs) {
                        if (fullConfig?.settings?.["window:confirmclose"]) {
                            const workspace = await WorkspaceService.GetWorkspace(this.workspaceId);
                            if (isNonEmptyUnsavedWorkspace(workspace)) {
                                const choice = dialog.showMessageBoxSync(this, {
                                    type: "question",
                                    defaultId: 0,
                                    cancelId: 0,
                                    buttons: [
                                        emainText("Cancel", "取消", fullConfig),
                                        emainText("Close Window", "关闭窗口", fullConfig),
                                    ],
                                    title: emainText("Confirm", "确认", fullConfig),
                                    message: emainText(
                                        "Window has unsaved tabs, closing window will delete existing tabs.\n\nContinue?",
                                        "窗口包含未保存的标签页，关闭窗口将删除现有标签页。\n\n是否继续？",
                                        fullConfig
                                    ),
                                });
                                if (choice === 0) {
                                    return;
                                }
                            }
                        }
                        this.deleteAllowed = true;
                    }
                    this.canClose = true;
                    this.close();
                } finally {
                    this.closeConfirmationInProgress = false;
                }
            });
        });
        this.on("closed", () => {
            console.log("win 'closed' handler fired", this.waveWindowId);
            if (getGlobalIsQuitting() || updater?.status == "installing") {
                console.log("win quitting or updating", this.waveWindowId);
                return;
            }
            setTimeout(() => globalEvents.emit("windows-updated"), 50);
            waveWindowMap.delete(this.waveWindowId);
            if (focusedTermoveWindow == this) {
                focusedTermoveWindow = null;
            }
            if (quakeWindow == this) {
                quakeWindow = null;
            }
            this.removeAllChildViews();
            if (getGlobalIsRelaunching()) {
                console.log("win relaunching", this.waveWindowId);
                this.destroy();
                return;
            }
            if (this.deleteAllowed) {
                console.log("win removing window from backend DB", this.waveWindowId);
                fireAndForget(() => WindowService.CloseWindow(this.waveWindowId, true));
            }
        });
        waveWindowMap.set(waveWindow.oid, this);
        setTimeout(() => globalEvents.emit("windows-updated"), 50);
    }

    private getUniqueTabViews(): Set<TermoveTabView> {
        const views = new Set<TermoveTabView>(this.allLoadedTabViews.values());
        if (this.activeTabView) {
            views.add(this.activeTabView);
        }
        return views;
    }

    hasActiveTransfersSync(): boolean {
        for (const tabView of this.getUniqueTabViews()) {
            if (tabView && !tabView.isDestroyed && tabView.activeTransferCount > 0) {
                return true;
            }
        }
        return false;
    }

    async hasActiveTransfers(): Promise<boolean> {
        if (this.hasActiveTransfersSync()) {
            return true;
        }
        for (const tabView of this.getUniqueTabViews()) {
            if (!tabView || tabView.isDestroyed || !tabView.webContents || tabView.webContents.isDestroyed()) {
                continue;
            }
            try {
                const live = await Promise.race([
                    tabView.webContents.executeJavaScript(
                        "Boolean(window.__termoveHasActiveTabTransfer && window.__termoveHasActiveTabTransfer())"
                    ),
                    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 400)),
                ]);
                if (live) {
                    return true;
                }
            } catch {
                // Ignore destroyed or unresponsive frame during check.
            }
        }
        return false;
    }

    async cancelAndCleanupTransfers(tabIdFilter?: string): Promise<void> {
        await cancelAndCleanupTransfersForTabViews(this.getUniqueTabViews(), tabIdFilter);
    }

    private closeAllDevTools() {
        const views = this.getUniqueTabViews();
        for (const tabView of views) {
            if (!tabView.isDestroyed && tabView.webContents && !tabView.webContents.isDestroyed() && tabView.webContents.isDevToolsOpened()) {
                tabView.webContents.closeDevTools();
            }
        }
        const tabViewIds = new Set(
            [...views]
                .filter((tv) => !tv.isDestroyed && tv.webContents && !tv.webContents.isDestroyed())
                .map((tv) => tv.webContents.id)
        );
        for (const wc of webContents.getAllWebContents()) {
            if (wc.getType() === "webview" && tabViewIds.has(wc.hostWebContents?.id)) {
                if (wc.isDevToolsOpened()) {
                    wc.closeDevTools();
                }
            }
        }
    }

    private removeAllChildViews() {
        for (const tabView of this.getUniqueTabViews()) {
            if (!this.isDestroyed()) {
                try {
                    this.contentView.removeChildView(tabView);
                } catch {}
            }
            tabView?.destroy();
        }
        this.activeTabView = null;
        this.allLoadedTabViews.clear();
    }

    async hasWorkspaceTab(tabId: string): Promise<boolean> {
        if (!tabId || this.isDestroyed()) {
            return false;
        }
        try {
            const ws = await WorkspaceService.GetWorkspace(this.workspaceId);
            return Boolean(ws?.tabids?.includes(tabId));
        } catch {
            return false;
        }
    }

    async switchWorkspace(workspaceId: string) {
        console.log("switchWorkspace", workspaceId, this.waveWindowId);
        if (workspaceId == this.workspaceId) {
            console.log("switchWorkspace already on this workspace", this.waveWindowId);
            return;
        }

        // If the workspace is already owned by a window, then we can just call SwitchWorkspace without first prompting the user, since it'll just focus to the other window.
        const workspaceList = await WorkspaceService.ListWorkspaces();
        if (!workspaceList?.find((wse) => wse.workspaceid === workspaceId)?.windowid) {
            const curWorkspace = await WorkspaceService.GetWorkspace(this.workspaceId);

            if (curWorkspace && isNonEmptyUnsavedWorkspace(curWorkspace)) {
                console.log(
                    `existing unsaved workspace ${this.workspaceId} has content, opening workspace ${workspaceId} in new window`
                );
                await createWindowForWorkspace(workspaceId);
                return;
            }
        }
        await this._queueActionInternal({ op: "switchworkspace", workspaceId });
    }

    async setActiveTab(tabId: string, setInBackend: boolean, primaryStartupTab = false) {
        console.log(
            "setActiveTab",
            tabId,
            this.waveWindowId,
            this.workspaceId,
            setInBackend,
            primaryStartupTab ? "(primary startup)" : ""
        );
        await this._queueActionInternal({ op: "switchtab", tabId, setInBackend, primaryStartupTab });
    }

    private async initializeTab(tabView: TermoveTabView, primaryStartupTab: boolean) {
        const initBounds = this.getContentBounds();
        tabView.setBounds({ x: 0, y: 0, width: initBounds.width, height: initBounds.height });
        if (!this.contentView.children.includes(tabView)) {
            this.contentView.addChildView(tabView);
        }
        const [clientId] = await Promise.all([
            getClientId(),
            this.awaitWithDevTimeout(tabView.initPromise, "initPromise", tabView.waveTabId),
        ]);
        const winBounds = this.getContentBounds();
        tabView.setBounds({ x: 0, y: 0, width: winBounds.width, height: winBounds.height });
        const initOpts: TermoveInitOpts = {
            tabId: tabView.waveTabId,
            clientId: clientId,
            windowId: this.waveWindowId,
            activate: true,
            ...(this.initialFullConfigData ? { fullConfig: this.initialFullConfigData } : {}),
            ...(this.initialWaveWindowData ? { waveWindow: { ...this.initialWaveWindowData, otype: "window" } } : {}),
            ...(this.initialWorkspaceData && this.initialWorkspaceData.oid === this.workspaceId
                ? { workspace: { ...this.initialWorkspaceData, otype: "workspace" } }
                : {}),
        };
        if (primaryStartupTab) {
            initOpts.primaryTabStartup = true;
        }
        this.initialFullConfigData = null;
        this.initialWaveWindowData = null;
        this.initialWorkspaceData = null;
        tabView.savedInitOpts = {
            tabId: initOpts.tabId,
            clientId: initOpts.clientId,
            windowId: initOpts.windowId,
            activate: false,
        };
        const startTime = Date.now();
        console.log(
            "initializing tab before Termove is ready, sending wave-init",
            tabView.waveTabId,
            primaryStartupTab ? "(primary startup)" : ""
        );
        tabView.webContents.send("wave-init", initOpts);
        await this.awaitWithDevTimeout(tabView.waveReadyPromise, "waveReadyPromise", tabView.waveTabId);
        console.log("wave-ready init time", Date.now() - startTime + "ms");
    }

    private async awaitWithDevTimeout<T>(promise: Promise<T>, name: string, tabId: string): Promise<T> {
        if (!isDev) {
            return promise;
        }
        let timeoutHandle: ReturnType<typeof setTimeout> = null;
        const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => {
                console.log(
                    `[dev] ${name} timed out after ${DevInitTimeoutMs}ms for tab ${tabId}, showing window for devtools`
                );
                if (!this.isDestroyed() && !this.isVisible()) {
                    this.show();
                }
                if (this.activeTabView?.webContents && !this.activeTabView.webContents.isDevToolsOpened()) {
                    this.activeTabView.webContents.openDevTools();
                }
                reject(new Error(`[dev] ${name} timed out after ${DevInitTimeoutMs}ms`));
            }, DevInitTimeoutMs);
        });
        try {
            return await Promise.race([promise, timeoutPromise]);
        } finally {
            clearTimeout(timeoutHandle);
        }
    }

    private async setTabViewIntoWindow(tabView: TermoveTabView, tabInitialized: boolean, primaryStartupTab = false) {
        const oldActiveView = this.activeTabView;
        tabView.isActiveTab = true;
        if (oldActiveView != null && oldActiveView !== tabView) {
            oldActiveView.isActiveTab = false;
        }
        this.activeTabView = tabView;
        this.allLoadedTabViews.set(tabView.waveTabId, tabView);
        if (!tabInitialized) {
            console.log("initializing window tab view", tabView.waveTabId, primaryStartupTab ? "(primary startup)" : "");
            await this.initializeTab(tabView, primaryStartupTab);
            this.finalizePositioning();
        } else {
            const clientId = await getClientId();
            const switchOpts: TermoveInitOpts = {
                tabId: tabView.waveTabId,
                clientId,
                windowId: this.waveWindowId,
                activate: true,
            };
            tabView.savedInitOpts = { ...switchOpts, activate: false };
            console.log("switching tab inside window renderer", tabView.waveTabId);
            tabView.webContents.send("wave-init", switchOpts);
            this.finalizePositioning();
        }

        // Ensure focus stays on the active WebContentsView
        tabView.webContents.focus();
        setTimeout(() => {
            if (tabView.webContents && !tabView.webContents.isDestroyed() && this.activeTabView == tabView && !tabView.webContents.isFocused()) {
                tabView.webContents.focus();
            }
        }, 10);
        setTimeout(() => {
            if (tabView.webContents && !tabView.webContents.isDestroyed() && this.activeTabView == tabView && !tabView.webContents.isFocused()) {
                tabView.webContents.focus();
            }
        }, 30);
    }

    private finalizePositioning() {
        if (this.isDestroyed()) {
            return;
        }
        const curBounds = this.getContentBounds();
        this.activeTabView?.positionTabOnScreen(curBounds);
        for (const tabView of this.getUniqueTabViews()) {
            if (tabView == this.activeTabView) {
                continue;
            }
            tabView?.positionTabOffScreen(curBounds);
        }
    }

    async queueCreateTab() {
        await this._queueActionInternal({ op: "createtab" });
    }

    async queueCloseTab(tabId: string) {
        await this._queueActionInternal({ op: "closetab", tabId });
    }

    private async _queueActionInternal(entry: WindowActionQueueEntry) {
        if (this.actionQueue.length >= 2) {
            this.actionQueue[1] = entry;
            return;
        }
        const wasEmpty = this.actionQueue.length === 0;
        this.actionQueue.push(entry);
        if (wasEmpty) {
            await this.processActionQueue();
        }
    }

    private removeTabViewLater(tabId: string, delayMs: number) {
        setTimeout(() => {
            this.removeTabView(tabId, false);
        }, delayMs);
    }

    // the queue and this function are used to serialize operations that update the window contents view
    // processActionQueue will replace [1] if it is already set
    // we don't mess with [0] because it is "in process"
    // we replace [1] because there is no point to run an action that is going to be overwritten
    private async processActionQueue() {
        while (this.actionQueue.length > 0) {
            try {
                if (this.isDestroyed()) {
                    break;
                }
                const entry = this.actionQueue[0];
                let tabId: string = null;
                // have to use "===" here to get the typechecker to work :/
                switch (entry.op) {
                    case "createtab":
                        tabId = await WorkspaceService.CreateTab(this.workspaceId, null, true);
                        break;
                    case "switchtab":
                        tabId = entry.tabId;
                        if (this.activeTabView?.waveTabId == tabId) {
                            continue;
                        }
                        if (entry.setInBackend) {
                            await WorkspaceService.SetActiveTab(this.workspaceId, tabId);
                        }
                        break;
                    case "closetab": {
                        const closedTabId = entry.tabId;
                        const rtn = await WorkspaceService.CloseTab(this.workspaceId, closedTabId, true);
                        if (rtn == null) {
                            console.log(
                                "[error] closeTab: no return value",
                                closedTabId,
                                this.workspaceId,
                                this.waveWindowId
                            );
                            return;
                        }
                        this.allLoadedTabViews.delete(closedTabId);
                        if (this.activeTabView && !this.activeTabView.isDestroyed && !this.activeTabView.webContents.isDestroyed()) {
                            cleanupRemoteToolsForClosedTab(this.activeTabView.webContents.id, closedTabId);
                            if (!rtn.closewindow) {
                                this.activeTabView.notifyTabClosed(closedTabId);
                            }
                        }
                        if (rtn.closewindow) {
                            this.close();
                            return;
                        }
                        if (!rtn.newactivetabid) {
                            return;
                        }
                        tabId = rtn.newactivetabid;
                        break;
                    }
                    case "switchworkspace": {
                        const newWs = await WindowService.SwitchWorkspace(this.waveWindowId, entry.workspaceId);
                        if (!newWs) {
                            return;
                        }
                        console.log("processActionQueue switchworkspace newWs", newWs);
                        this.removeAllChildViews();
                        console.log("destroyed all tabs", this.waveWindowId);
                        this.workspaceId = entry.workspaceId;
                        this.allLoadedTabViews = new Map();
                        tabId = newWs.activetabid;
                        break;
                    }
                }
                if (tabId == null) {
                    return;
                }
                const [tabView, tabInitialized] = await getOrCreateWebViewForTab(
                    this.waveWindowId,
                    tabId,
                    this.initialFullConfigData
                );
                const primaryStartupTabFlag = entry.op === "switchtab" ? (entry.primaryStartupTab ?? false) : false;
                await this.setTabViewIntoWindow(tabView, tabInitialized, primaryStartupTabFlag);
            } catch (e) {
                console.log("error caught in processActionQueue", e);
            } finally {
                this.actionQueue.shift();
            }
        }
    }

    private async mainResizeHandler(_: any) {
        if (this == null || this.isDestroyed() || this.fullScreen) {
            return;
        }
        const bounds = this.getBounds();
        try {
            await WindowService.SetWindowPosAndSize(
                this.waveWindowId,
                { x: bounds.x, y: bounds.y },
                { width: bounds.width, height: bounds.height }
            );
        } catch (e) {
            console.log("error sending new window bounds to backend", e);
        }
    }

    removeTabView(tabId: string, force: boolean) {
        if (!force && this.activeTabView?.waveTabId == tabId) {
            console.log("cannot remove active tab", tabId, this.waveWindowId);
            return;
        }
        this.allLoadedTabViews.delete(tabId);
        if (!force && this.activeTabView && !this.activeTabView.isDestroyed) {
            this.activeTabView.notifyTabClosed(tabId);
            return;
        }
        if (force && this.activeTabView) {
            if (!this.isDestroyed()) {
                try {
                    this.contentView.removeChildView(this.activeTabView);
                } catch {}
            }
            this.activeTabView.destroy();
            this.activeTabView = null;
        }
    }

    destroy() {
        console.log("destroy win", this.waveWindowId);
        this.deleteAllowed = true;
        super.destroy();
    }
}

export function getTermoveWindowByTabId(tabId: string): TermoveBrowserWindow {
    for (const ww of waveWindowMap.values()) {
        if (ww.activeTabView?.waveTabId === tabId || ww.activeTabView?.hasLoadedTab(tabId) || ww.allLoadedTabViews.has(tabId)) {
            return ww;
        }
    }
}

export async function findTermoveWindowForTabId(tabId: string): Promise<TermoveBrowserWindow> {
    if (!tabId) {
        return null;
    }
    const loadedMatch = getTermoveWindowByTabId(tabId);
    if (loadedMatch && !loadedMatch.isDestroyed() && (await loadedMatch.hasWorkspaceTab(tabId))) {
        return loadedMatch;
    }
    for (const ww of waveWindowMap.values()) {
        if (!ww.isDestroyed() && (await ww.hasWorkspaceTab(tabId))) {
            return ww;
        }
    }
    return null;
}

export function getTermoveWindowByWebContentsId(webContentsId: number): TermoveBrowserWindow {
    if (webContentsId == null) {
        return null;
    }
    const tabView = getTermoveTabViewByWebContentsId(webContentsId);
    if (tabView == null) {
        return null;
    }
    return getTermoveWindowById(tabView.waveWindowId) ?? getTermoveWindowByTabId(tabView.waveTabId);
}

export function getTermoveWindowById(windowId: string): TermoveBrowserWindow {
    return waveWindowMap.get(windowId);
}

export function getTermoveWindowByWorkspaceId(workspaceId: string): TermoveBrowserWindow {
    for (const waveWindow of waveWindowMap.values()) {
        if (waveWindow.workspaceId === workspaceId) {
            return waveWindow;
        }
    }
}

export function getAllTermoveWindows(): TermoveBrowserWindow[] {
    return Array.from(waveWindowMap.values());
}

export function anyTermoveWindowHasActiveTransfersSync(): boolean {
    for (const ww of waveWindowMap.values()) {
        if (ww && !ww.isDestroyed() && ww.hasActiveTransfersSync()) {
            return true;
        }
    }
    return false;
}

export async function cancelAndCleanupAllWindowsTransfers(): Promise<void> {
    const allViews = new Set<TermoveTabView>();
    for (const ww of waveWindowMap.values()) {
        if (ww && !ww.isDestroyed()) {
            for (const tv of ww.allLoadedTabViews.values()) {
                allViews.add(tv);
            }
            if (ww.activeTabView) {
                allViews.add(ww.activeTabView);
            }
        }
    }
    await cancelAndCleanupTransfersForTabViews(allViews);
}

export async function createWindowForWorkspace(workspaceId: string) {
    const newWin = await WindowService.CreateWindow(null, workspaceId);
    if (!newWin) {
        console.log("error creating new window for workspace", workspaceId);
    }
    const newBwin = await createBrowserWindow(newWin, await RpcApi.GetFullConfigCommand(ElectronWshClient), {
        unamePlatform,
        isPrimaryStartupWindow: false,
    });
    newBwin.show();
}

// note, this does not *show* the window.
// to show, await win.readyPromise and then win.show()
export async function createBrowserWindow(
    waveWindow: TermoveWindow,
    fullConfig: FullConfigType,
    opts: WindowOpts
): Promise<TermoveBrowserWindow> {
    if (!waveWindow) {
        console.log("createBrowserWindow: no waveWindow");
        waveWindow = await WindowService.CreateWindow(null, "");
    }
    let workspace = await WorkspaceService.GetWorkspace(waveWindow.workspaceid);
    if (!workspace) {
        console.log("createBrowserWindow: no workspace, creating new window");
        await WindowService.CloseWindow(waveWindow.oid, true);
        waveWindow = await WindowService.CreateWindow(null, "");
        workspace = await WorkspaceService.GetWorkspace(waveWindow.workspaceid);
    }
    console.log("createBrowserWindow", waveWindow.oid, workspace.oid, workspace);
    const bwin = new TermoveBrowserWindow(waveWindow, fullConfig, opts);
    bwin.initialWaveWindowData = waveWindow;
    bwin.initialWorkspaceData = workspace;
    bwin.initialFullConfigData = fullConfig;

    if (workspace.activetabid) {
        await bwin.setActiveTab(workspace.activetabid, false, opts.isPrimaryStartupWindow ?? false);
    }
    return bwin;
}

ipcMain.on("set-active-tab", async (event, tabId) => {
    const ww = getTermoveWindowByWebContentsId(event.sender.id);
    console.log("set-active-tab", tabId, ww?.waveWindowId);
    await ww?.setActiveTab(tabId, true);
});

ipcMain.on("create-tab", async (event, _opts) => {
    const senderWc = event.sender;
    const ww = getTermoveWindowByWebContentsId(senderWc.id);
    if (ww != null) {
        await ww.queueCreateTab();
    }
    event.returnValue = true;
    return null;
});

ipcMain.on("set-waveai-open", (event, isOpen: boolean) => {
    const tabView = getTermoveTabViewByWebContentsId(event.sender.id);
    if (tabView) {
        tabView.isTermoveAIOpen = isOpen;
    }
});

ipcMain.handle("close-tab", async (event, workspaceId: string, tabId: string, confirmClose: boolean) => {
    const ww = getTermoveWindowByWorkspaceId(workspaceId);
    if (ww == null) {
        console.log(`close-tab: no window found for workspace ws=${workspaceId} tab=${tabId}`);
        return false;
    }
    const tabView = ww.activeTabView;
    const contents = tabView?.webContents;
    const tabJson = JSON.stringify(tabId);
    let hasTransfer = false;
    const dirty =
        Boolean(tabView?.hasLoadedTab(tabId)) &&
        Boolean(contents && !contents.isDestroyed()) &&
        Boolean(
            await (async () => {
                const res = await contents.executeJavaScript(
                    `({ dirty: Boolean(window.__termoveHasUnsavedTabEdits ? window.__termoveHasUnsavedTabEdits(${tabJson}) : !window.dispatchEvent(new CustomEvent("termove-check-drafts", { cancelable: true, detail: { tabId: ${tabJson} } }))), transfer: Boolean(window.__termoveHasActiveTabTransfer && window.__termoveHasActiveTabTransfer(${tabJson})) })`
                );
                hasTransfer = Boolean(res?.transfer);
                return Boolean(res?.dirty);
            })()
        );
    let fullConfig: FullConfigType = null;
    let runningTasks: RunningTaskItem[] = [];
    let statusUnknown = false;
    try {
        fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient, { timeout: 2000 });
    } catch {
        // Ignore config lookup failure and keep protective defaults.
    }
    const protectRunningTasks = fullConfig?.settings?.["tab:protectrunningtasks"] ?? true;
    if (protectRunningTasks) {
        try {
            const summary = await RpcApi.ListRunningTasksCommand(ElectronWshClient, { tabid: tabId }, { timeout: 2000 });
            runningTasks = summary?.tasks ?? [];
        } catch (e) {
            console.log("close-tab: error listing running tasks", tabId, e);
            statusUnknown = true;
        }
    }
    const decision = evaluateTaskCloseGuard({
        scope: "tab",
        protectRunningTasks,
        alwaysConfirm: confirmClose,
        dirty,
        hasTransfer,
        tasks: runningTasks,
        statusUnknown,
        fullConfig,
    });
    if (decision.shouldPrompt && decision.prompt) {
        const choice = dialog.showMessageBoxSync(ww, {
            type: decision.prompt.type,
            defaultId: decision.prompt.defaultId,
            cancelId: decision.prompt.cancelId,
            buttons: [decision.prompt.cancelButtonLabel, decision.prompt.confirmButtonLabel],
            title: decision.prompt.title,
            message: decision.prompt.message,
        });
        if (choice === 0) {
            return false;
        }
    }
    if (hasTransfer) {
        await ww.cancelAndCleanupTransfers(tabId);
    }
    await ww.queueCloseTab(tabId);
    return true;
});

ipcMain.handle("confirm-close-block", async (event, blockId: string) => {
    const ww = getTermoveWindowByWebContentsId(event.sender.id);
    if (!blockId) {
        return true;
    }
    let fullConfig: FullConfigType = null;
    try {
        fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient, { timeout: 2000 });
    } catch {
        // Keep protective default when config lookup fails.
    }
    const protectRunningTasks = fullConfig?.settings?.["tab:protectrunningtasks"] ?? true;
    if (!protectRunningTasks) {
        return true;
    }
    let runningTasks: RunningTaskItem[] = [];
    let statusUnknown = false;
    try {
        const summary = await RpcApi.ListRunningTasksCommand(
            ElectronWshClient,
            { blockid: blockId },
            { timeout: 2000 }
        );
        runningTasks = summary?.tasks ?? [];
    } catch (e) {
        console.log("confirm-close-block: error listing running tasks", blockId, e);
        statusUnknown = true;
    }
    const decision = evaluateTaskCloseGuard({
        scope: "block",
        protectRunningTasks,
        tasks: runningTasks,
        statusUnknown,
        fullConfig,
    });
    if (!decision.shouldPrompt || !decision.prompt) {
        return true;
    }
    const choice = dialog.showMessageBoxSync(ww ?? null, {
        type: decision.prompt.type,
        defaultId: decision.prompt.defaultId,
        cancelId: decision.prompt.cancelId,
        buttons: [decision.prompt.cancelButtonLabel, decision.prompt.confirmButtonLabel],
        title: decision.prompt.title,
        message: decision.prompt.message,
    });
    return choice !== 0;
});

ipcMain.on("switch-workspace", (event, workspaceId) => {
    fireAndForget(async () => {
        const ww = getTermoveWindowByWebContentsId(event.sender.id);
        console.log("switch-workspace", workspaceId, ww?.waveWindowId);
        await ww?.switchWorkspace(workspaceId);
    });
});

export async function createWorkspace(window: TermoveBrowserWindow) {
    const newWsId = await WorkspaceService.CreateWorkspace("", "", "", true);
    if (newWsId) {
        if (window) {
            await window.switchWorkspace(newWsId);
        } else {
            await createWindowForWorkspace(newWsId);
        }
    }
}

ipcMain.on("create-workspace", (event) => {
    fireAndForget(async () => {
        const ww = getTermoveWindowByWebContentsId(event.sender.id);
        console.log("create-workspace", ww?.waveWindowId);
        await createWorkspace(ww);
    });
});

ipcMain.on("delete-workspace", (event, workspaceId) => {
    fireAndForget(async () => {
        const ww = getTermoveWindowByWebContentsId(event.sender.id);
        console.log("delete-workspace", workspaceId, ww?.waveWindowId);

        const workspaceList = await WorkspaceService.ListWorkspaces();

        const _workspaceHasWindow = !!workspaceList.find((wse) => wse.workspaceid === workspaceId)?.windowid;

        const choice = dialog.showMessageBoxSync(ww, {
            type: "question",
            buttons: [emainText("Cancel", "取消"), emainText("Delete Workspace", "删除工作区")],
            title: emainText("Confirm", "确认"),
            message:
                workspaceList.length <= 1
                    ? emainText(
                          "Delete the last saved workspace and its tabs? The workspace window may close.",
                          "删除最后一个已保存的工作区及其标签页？工作区窗口可能会关闭。"
                      )
                    : emainText(
                          "Delete this workspace and all its tabs and panels?",
                          "删除此工作区及其所有标签页和面板？"
                      ),
        });
        if (choice === 0) {
            console.log("user cancelled workspace delete", workspaceId, ww?.waveWindowId);
            return;
        }

        const newWorkspaceId = await WorkspaceService.DeleteWorkspace(workspaceId);
        console.log("delete-workspace done", workspaceId, ww?.waveWindowId);
        if (ww?.workspaceId == workspaceId) {
            if (newWorkspaceId) {
                await ww.switchWorkspace(newWorkspaceId);
            } else {
                console.log("delete-workspace closing window", workspaceId, ww?.waveWindowId);
                ww.destroy();
            }
        }
    });
});

export async function createNewTermoveWindow() {
    log("createNewTermoveWindow");
    const clientData = await ClientService.GetClientData();
    const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
    let recreatedWindow = false;
    const allWindows = getAllTermoveWindows();
    if (allWindows.length === 0 && clientData?.windowids?.length >= 1) {
        console.log("no windows, but clientData has windowids, recreating first window");
        // reopen the first window
        const existingWindowId = clientData.windowids[0];
        const existingWindowData = (await ObjectService.GetObject("window:" + existingWindowId)) as TermoveWindow;
        if (existingWindowData != null) {
            const win = await createBrowserWindow(existingWindowData, fullConfig, {
                unamePlatform,
                isPrimaryStartupWindow: false,
            });
            if (quakeWindow == null) {
                quakeWindow = win;
            }
            win.show();
            recreatedWindow = true;
        }
    }
    if (recreatedWindow) {
        console.log("recreated window, returning");
        return;
    }
    console.log("creating new window");
    const newBrowserWindow = await createBrowserWindow(null, fullConfig, {
        unamePlatform,
        isPrimaryStartupWindow: false,
    });
    if (quakeWindow == null) {
        quakeWindow = newBrowserWindow;
    }
    newBrowserWindow.show();
}

export async function relaunchBrowserWindows() {
    console.log("relaunchBrowserWindows");
    setGlobalIsRelaunching(true);
    const windows = getAllTermoveWindows();
    if (windows.length > 0) {
        for (const window of windows) {
            console.log("relaunch -- closing window", window.waveWindowId);
            window.close();
        }
        await delay(1200);
    }
    setGlobalIsRelaunching(false);

    const clientData = await ClientService.GetClientData();
    const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
    const windowIds = clientData.windowids ?? [];
    const wins: TermoveBrowserWindow[] = [];
    const isFirstRelaunch = !hasCompletedFirstRelaunch;
    const primaryWindowId = windowIds.length > 0 ? windowIds[0] : null;
    for (const windowId of windowIds.slice().reverse()) {
        const windowData: TermoveWindow = await WindowService.GetWindow(windowId);
        if (windowData == null) {
            console.log("relaunch -- window data not found, closing window", windowId);
            await WindowService.CloseWindow(windowId, true);
            continue;
        }
        const isPrimaryStartupWindow = isFirstRelaunch && windowId === primaryWindowId;
        console.log(
            "relaunch -- creating window",
            windowId,
            windowData,
            isPrimaryStartupWindow ? "(primary startup)" : ""
        );
        const win = await createBrowserWindow(windowData, fullConfig, {
            unamePlatform,
            isPrimaryStartupWindow,
            foregroundWindow: windowId === primaryWindowId,
        });
        wins.push(win);
        if (windowId === primaryWindowId) {
            quakeWindow = win;
            console.log("designated quake window", win.waveWindowId);
        }
    }
    hasCompletedFirstRelaunch = true;
    for (const win of wins) {
        console.log("show window", win.waveWindowId);
        win.show();
    }
}

function getDisplayForQuakeToggle() {
    // We cannot reliably query the OS-wide active window in Electron.
    // Cursor position is the best cross-platform proxy for the user's active display.
    const cursorPoint = screen.getCursorScreenPoint();
    const displayAtCursor = screen
        .getAllDisplays()
        .find(
            (display) =>
                cursorPoint.x >= display.bounds.x &&
                cursorPoint.x < display.bounds.x + display.bounds.width &&
                cursorPoint.y >= display.bounds.y &&
                cursorPoint.y < display.bounds.y + display.bounds.height
        );
    return displayAtCursor ?? screen.getDisplayNearestPoint(cursorPoint);
}

function moveWindowToDisplay(win: TermoveBrowserWindow, targetDisplay: Electron.Display) {
    if (!win || !targetDisplay || win.isDestroyed()) {
        return;
    }
    const curBounds = win.getBounds();
    const sourceDisplay = screen.getDisplayMatching(curBounds);
    if (sourceDisplay.id === targetDisplay.id) {
        return;
    }

    const sourceArea = sourceDisplay.workArea;
    const targetArea = targetDisplay.workArea;
    const nextHeight = Math.min(curBounds.height, targetArea.height);
    const nextWidth = Math.min(curBounds.width, targetArea.width);
    const maxXOffset = Math.max(0, targetArea.width - nextWidth);
    const maxYOffset = Math.max(0, targetArea.height - nextHeight);
    const sourceXOffset = curBounds.x - sourceArea.x;
    const sourceYOffset = curBounds.y - sourceArea.y;
    const nextX = targetArea.x + Math.min(Math.max(sourceXOffset, 0), maxXOffset);
    const nextY = targetArea.y + Math.min(Math.max(sourceYOffset, 0), maxYOffset);

    win.setBounds({ ...curBounds, x: nextX, y: nextY, width: nextWidth, height: nextHeight });
}

const FullscreenTransitionTimeoutMs = 2000;

// handles a theoretical race condition where the user spams the hotkey before the toggle finishes
let quakeToggleInProgress = false;
let quakeRestoreFullscreenOnShow = false;

function waitForFullscreenLeave(window: TermoveBrowserWindow): Promise<void> {
    if (!window.isFullScreen()) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        // eslint-disable-next-line prefer-const
        let timeout: ReturnType<typeof setTimeout>;
        const onLeave = () => {
            clearTimeout(timeout);
            resolve();
        };
        timeout = setTimeout(() => {
            window.removeListener("leave-full-screen", onLeave);
            reject(new Error("fullscreen transition timeout"));
        }, FullscreenTransitionTimeoutMs);
        window.once("leave-full-screen", onLeave);
    });
}

function waitForFullscreenEnter(window: TermoveBrowserWindow): Promise<void> {
    if (window.isFullScreen()) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        // eslint-disable-next-line prefer-const
        let timeout: ReturnType<typeof setTimeout>;
        const onEnter = () => {
            clearTimeout(timeout);
            resolve();
        };
        timeout = setTimeout(() => {
            window.removeListener("enter-full-screen", onEnter);
            reject(new Error("fullscreen transition timeout"));
        }, FullscreenTransitionTimeoutMs);
        window.once("enter-full-screen", onEnter);
    });
}

async function quakeToggle() {
    if (quakeToggleInProgress) {
        return;
    }
    quakeToggleInProgress = true;
    try {
        let window = quakeWindow;
        if (window?.isDestroyed()) {
            quakeWindow = null;
            window = null;
        }
        if (window == null) {
            await createNewTermoveWindow();
            return;
        }
        // Some environments don't hide or move the window if it's fullscreen (even when hidden), so leave fullscreen first
        if (window.isFullScreen()) {
            // macos has a really long fullscreen animation and can have issues restoring from fullscreen, so we skip on macos
            quakeRestoreFullscreenOnShow = process.platform !== "darwin";
            const leavePromise = waitForFullscreenLeave(window);
            window.setFullScreen(false);
            try {
                await leavePromise;
            } catch {
                // timeout — proceed anyway
            }
            if (window.isDestroyed()) {
                return;
            }
        }
        if (window.isVisible()) {
            window.hide();
        } else {
            const targetDisplay = getDisplayForQuakeToggle();
            moveWindowToDisplay(window, targetDisplay);
            window.show();
            if (quakeRestoreFullscreenOnShow) {
                const enterPromise = waitForFullscreenEnter(window);
                window.setFullScreen(true);
                try {
                    await enterPromise;
                } catch {
                    // timeout — proceed anyway
                }
            }
            quakeRestoreFullscreenOnShow = false;
            window.focus();
            if (window.activeTabView?.webContents) {
                window.activeTabView.webContents.focus();
            }
        }
    } finally {
        quakeToggleInProgress = false;
    }
}

let currentRawGlobalHotKey: string = null;
let currentGlobalHotKey: string = null;

export function registerGlobalHotkey(rawGlobalHotKey: string) {
    if (rawGlobalHotKey === currentRawGlobalHotKey) {
        return;
    }
    if (currentGlobalHotKey != null) {
        globalShortcut.unregister(currentGlobalHotKey);
        currentGlobalHotKey = null;
        currentRawGlobalHotKey = null;
    }
    if (!rawGlobalHotKey) {
        return;
    }
    try {
        const electronHotKey = waveKeyToElectronKey(rawGlobalHotKey);
        const ok = globalShortcut.register(electronHotKey, () => {
            fireAndForget(quakeToggle);
        });
        currentRawGlobalHotKey = rawGlobalHotKey;
        currentGlobalHotKey = electronHotKey;
        console.log("registered globalhotkey", rawGlobalHotKey, "=>", electronHotKey, "ok=", ok);
    } catch (e) {
        console.log("error registering global hotkey", rawGlobalHotKey, ":", e);
    }
}

export function initGlobalHotkeyEventSubscription() {
    waveEventSubscribeSingle({
        eventType: "config",
        handler: (event) => {
            try {
                const hotkey = event?.data?.fullconfig?.settings?.["app:globalhotkey"];
                registerGlobalHotkey(hotkey ?? null);
            } catch (e) {
                console.log("error handling config event for globalhotkey", e);
            }
        },
    });
}
