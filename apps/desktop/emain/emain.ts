// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { migrateEncryptedSettings } from "./keyringmigration";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import * as electron from "electron";
import { focusedBuilderWindow, getAllBuilderWindows, getBuilderWindowByWebContentsId } from "emain/emain-builder";
import { globalEvents } from "emain/emain-events";
import { sprintf } from "sprintf-js";
import * as services from "../frontend/app/store/services";
import { initElectronWshrpc, shutdownWshrpc } from "../frontend/app/store/wshrpcutil-base";
import { fireAndForget } from "../frontend/util/util";
import { AuthKey, configureAuthKeyRequestInjection, setTrustedRendererWebContentsChecker } from "./authkey";
import {
    getActivityState,
    getAndClearTermCommandsDurable,
    getAndClearTermCommandsRemote,
    getAndClearTermCommandsRun,
    getAndClearTermCommandsWsl,
    getForceQuit,
    getGlobalIsRelaunching,
    getUserConfirmedQuit,
    setForceQuit,
    setGlobalIsQuitting,
    setGlobalIsStarting,
    setUserConfirmedQuit,
    setWasActive,
    setWasInFg,
} from "./emain-activity";
import { emainText } from "./emain-i18n";
import { initIpcHandlers } from "./emain-ipc";
import { log } from "./emain-log";
import { evaluateTaskCloseGuard } from "./emain-taskguard";
import { initMenuEventSubscriptions, makeAndSetAppMenu, makeDockTaskbar } from "./emain-menu";
import {
    checkIfRunningUnderARM64Translation,
    getElectronAppBasePath,
    getElectronAppUnpackedBasePath,
    getTermoveConfigDir,
    getTermoveDataDir,
    isDev,
    unameArch,
    unamePlatform,
} from "./emain-platform";
import {
    disposeUnusedPrewarmedTabView,
    getTermoveTabViewByWebContentsId,
    prewarmPrimaryTabView,
    setMaxTabCacheSize,
} from "./emain-tabview";
import { getIsTermoveSrvDead, getTermoveSrvProc, getTermoveSrvReady, runTermoveSrv } from "./emain-wavesrv";
import {
    anyTermoveWindowHasActiveTransfersSync,
    applyThemeToAllWindows,
    cancelAndCleanupAllWindowsTransfers,
    createBrowserWindow,
    createNewTermoveWindow,
    focusedTermoveWindow,
    getAllTermoveWindows,
    getQuakeWindow,
    getTermoveWindowById,
    getTermoveWindowByWorkspaceId,
    initGlobalHotkeyEventSubscription,
    registerGlobalHotkey,
    relaunchBrowserWindows,
    TermoveBrowserWindow,
} from "./emain-window";
import { ElectronWshClient, initElectronWshClient } from "./emain-wsh";
import { getLaunchSettings } from "./launchsettings";
import { configureAutoUpdater, updater } from "./updater";

const electronApp = electron.app;

let confirmQuit = true;
let quitConfirmationInProgress = false;

const waveDataDir = getTermoveDataDir();
const waveConfigDir = getTermoveConfigDir();

let currentWindowThemeSetting: "system" | "dark" | "light" = "dark";

function syncNativeThemeFromSetting(themeSetting?: string) {
    const normalized: "system" | "dark" | "light" =
        themeSetting === "light" || themeSetting === "dark" || themeSetting === "system" ? themeSetting : "dark";
    currentWindowThemeSetting = normalized;
    electron.nativeTheme.themeSource = normalized;
    applyThemeToAllWindows(normalized);
}

electron.nativeTheme.themeSource = "dark";
electron.nativeTheme.on("updated", () => {
    if (currentWindowThemeSetting === "system") {
        applyThemeToAllWindows("system");
    }
});

console.log = log;
console.log(
    sprintf(
        "termove-app starting, data_dir=%s, config_dir=%s electronpath=%s gopath=%s arch=%s/%s electron=%s",
        waveDataDir,
        waveConfigDir,
        getElectronAppBasePath(),
        getElectronAppUnpackedBasePath(),
        unamePlatform,
        unameArch,
        process.versions.electron
    )
);
if (isDev) {
    console.log("termove-app TERMOVE_DEV set");
}

function handleWSEvent(evtMsg: WSEventType) {
    fireAndForget(async () => {
        console.log("handleWSEvent", evtMsg?.eventtype);
        if (evtMsg.eventtype == "electron:newwindow") {
            console.log("electron:newwindow", evtMsg.data);
            const windowId: string = evtMsg.data;
            const windowData: TermoveWindow = (await services.ObjectService.GetObject("window:" + windowId)) as TermoveWindow;
            if (windowData == null) {
                return;
            }
            const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
            const newWin = await createBrowserWindow(windowData, fullConfig, {
                unamePlatform,
                isPrimaryStartupWindow: false,
            });
            newWin.show();
        } else if (evtMsg.eventtype == "electron:closewindow") {
            console.log("electron:closewindow", evtMsg.data);
            if (evtMsg.data === undefined) return;
            const ww = getTermoveWindowById(evtMsg.data);
            if (ww != null) {
                ww.destroy(); // bypass the "are you sure?" dialog
            }
        } else if (evtMsg.eventtype == "electron:updateactivetab") {
            const activeTabUpdate: { workspaceid: string; newactivetabid: string } = evtMsg.data;
            console.log("electron:updateactivetab", activeTabUpdate);
            const ww = getTermoveWindowByWorkspaceId(activeTabUpdate.workspaceid);
            if (ww == null) {
                return;
            }
            await ww.setActiveTab(activeTabUpdate.newactivetabid, false);
        } else {
            console.log("unhandled electron ws eventtype", evtMsg.eventtype);
        }
    });
}

// we try to set the primary display as index [0]
function getActivityDisplays(): ActivityDisplayType[] {
    const displays = electron.screen.getAllDisplays();
    const primaryDisplay = electron.screen.getPrimaryDisplay();
    const rtn: ActivityDisplayType[] = [];
    for (const display of displays) {
        const adt = {
            width: display.size.width,
            height: display.size.height,
            dpr: display.scaleFactor,
            internal: display.internal,
        };
        if (display.id === primaryDisplay?.id) {
            rtn.unshift(adt);
        } else {
            rtn.push(adt);
        }
    }
    return rtn;
}

async function sendDisplaysTDataEvent() {
    const displays = getActivityDisplays();
    if (displays.length === 0) {
        return;
    }
    const props: TEventProps = {};
    props["display:count"] = displays.length;
    props["display:height"] = displays[0].height;
    props["display:width"] = displays[0].width;
    props["display:dpr"] = displays[0].dpr;
    props["display:all"] = displays;
    try {
        await RpcApi.RecordTEventCommand(
            ElectronWshClient,
            {
                event: "app:display",
                props,
            },
            { noresponse: true }
        );
    } catch (e) {
        console.log("error sending display tdata event", e);
    }
}

function logActiveState() {
    fireAndForget(async () => {
        const astate = getActivityState();
        const activity: ActivityUpdate = { openminutes: 1 };
        const ww = focusedTermoveWindow;
        const activeTabView = ww?.activeTabView;
        const isTermoveAIOpen = activeTabView?.isTermoveAIOpen ?? false;

        if (astate.wasInFg) {
            activity.fgminutes = 1;
        }
        if (astate.wasActive) {
            activity.activeminutes = 1;
        }
        activity.displays = getActivityDisplays();

        const termCmdCount = getAndClearTermCommandsRun();
        if (termCmdCount > 0) {
            activity.termcommandsrun = termCmdCount;
        }
        const termCmdRemoteCount = getAndClearTermCommandsRemote();
        const termCmdWslCount = getAndClearTermCommandsWsl();
        const termCmdDurableCount = getAndClearTermCommandsDurable();

        const props: TEventProps = {
            "activity:activeminutes": activity.activeminutes,
            "activity:fgminutes": activity.fgminutes,
            "activity:openminutes": activity.openminutes,
        };
        if (termCmdCount > 0) {
            props["activity:termcommandsrun"] = termCmdCount;
        }
        if (termCmdRemoteCount > 0) {
            props["activity:termcommands:remote"] = termCmdRemoteCount;
        }
        if (termCmdWslCount > 0) {
            props["activity:termcommands:wsl"] = termCmdWslCount;
        }
        if (termCmdDurableCount > 0) {
            props["activity:termcommands:durable"] = termCmdDurableCount;
        }
        if (astate.wasActive && isTermoveAIOpen) {
            props["activity:waveaiactiveminutes"] = 1;
        }
        if (astate.wasInFg && isTermoveAIOpen) {
            props["activity:waveaifgminutes"] = 1;
        }

        try {
            await RpcApi.ActivityCommand(ElectronWshClient, activity, { noresponse: true });
            await RpcApi.RecordTEventCommand(
                ElectronWshClient,
                {
                    event: "app:activity",
                    props,
                },
                { noresponse: true }
            );
        } catch (e) {
            console.log("error logging active state", e);
        } finally {
            setWasInFg(ww?.isFocused() ?? false);
            setWasActive(false);
        }
    });
}

// this isn't perfect, but gets the job done without being complicated
function runActiveTimer() {
    logActiveState();
    setTimeout(runActiveTimer, 60000);
}

function hideWindowWithCatch(window: TermoveBrowserWindow) {
    if (window == null) {
        return;
    }
    try {
        if (window.isDestroyed()) {
            return;
        }
        window.hide();
    } catch (e) {
        console.log("error hiding window", e);
    }
}

electronApp.on("window-all-closed", () => {
    if (getGlobalIsRelaunching()) {
        return;
    }
    if (unamePlatform !== "darwin") {
        setUserConfirmedQuit(true);
        electronApp.quit();
    }
});
electronApp.on("before-quit", (e) => {
    const allWindows = getAllTermoveWindows();
    const allBuilders = getAllBuilderWindows();
    if (
        !getForceQuit() &&
        !getUserConfirmedQuit() &&
        !getIsTermoveSrvDead() &&
        anyTermoveWindowHasActiveTransfersSync()
    ) {
        e.preventDefault();
        const targetWin =
            (focusedTermoveWindow && !focusedTermoveWindow.isDestroyed() ? focusedTermoveWindow : null) ??
            allWindows.find((w) => w && !w.isDestroyed()) ??
            null;
        const choice = electron.dialog.showMessageBoxSync(targetWin, {
            type: "warning",
            defaultId: 0,
            cancelId: 0,
            buttons: [
                emainText("Keep Transferring", "继续传输"),
                emainText("Cancel Transfers and Quit", "中止传输并退出"),
            ],
            title: emainText("File Transfer in Progress", "文件正在传输"),
            message: emainText(
                "A file transfer is still in progress. Quitting Termove will cancel unfinished transfers and clean up temporary files.\n\nQuit anyway?",
                "当前仍有未完成的文件传输。退出 Termove 将中止传输并清理未完成的临时文件。\n\n确定仍要退出吗？"
            ),
        });
        if (choice === 0) {
            return;
        }
        fireAndForget(async () => {
            await cancelAndCleanupAllWindowsTransfers();
            setUserConfirmedQuit(true);
            electronApp.quit();
        });
        return;
    }
    if (
        !getForceQuit() &&
        !getUserConfirmedQuit() &&
        (allWindows.length > 0 || allBuilders.length > 0) &&
        !getIsTermoveSrvDead() &&
        !process.env.TERMOVE_NOCONFIRMQUIT
    ) {
        e.preventDefault();
        if (quitConfirmationInProgress) {
            return;
        }
        quitConfirmationInProgress = true;
        fireAndForget(async () => {
            try {
                let fullConfig: FullConfigType = null;
                let runningTasks: RunningTaskItem[] = [];
                let statusUnknown = false;
                try {
                    fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient, { timeout: 2000 });
                } catch {
                    // Use current in-memory confirmQuit fallback.
                }
                const effectiveConfirmQuit = fullConfig?.settings?.["app:confirmquit"] ?? confirmQuit;
                const protectRunningTasks = fullConfig?.settings?.["tab:protectrunningtasks"] ?? true;
                if (protectRunningTasks) {
                    try {
                        const summary = await RpcApi.ListRunningTasksCommand(ElectronWshClient, {}, { timeout: 2000 });
                        runningTasks = summary?.tasks ?? [];
                    } catch (err) {
                        console.log("before-quit: error listing running tasks", err);
                        statusUnknown = true;
                    }
                }
                const decision = evaluateTaskCloseGuard({
                    scope: "quit",
                    protectRunningTasks,
                    alwaysConfirm: effectiveConfirmQuit,
                    tasks: runningTasks,
                    statusUnknown,
                    fullConfig,
                });
                if (decision.shouldPrompt && decision.prompt) {
                    const targetWin =
                        (focusedTermoveWindow && !focusedTermoveWindow.isDestroyed() ? focusedTermoveWindow : null) ??
                        allWindows.find((w) => w && !w.isDestroyed()) ??
                        null;
                    const choice = electron.dialog.showMessageBoxSync(targetWin, {
                        type: decision.prompt.type,
                        buttons: [decision.prompt.cancelButtonLabel, decision.prompt.confirmButtonLabel],
                        title: decision.prompt.title,
                        message: decision.prompt.message,
                        defaultId: decision.prompt.defaultId,
                        cancelId: decision.prompt.cancelId,
                    });
                    if (choice === 0) {
                        return;
                    }
                }
                setUserConfirmedQuit(true);
                electronApp.quit();
            } finally {
                quitConfirmationInProgress = false;
            }
        });
        return;
    }
    setGlobalIsQuitting(true);
    updater?.stop();
    if (unamePlatform == "win32") {
        // win32 doesn't have a SIGINT, so we just let electron die, which
        // ends up killing wavesrv via closing it's stdin.
        return;
    }
    getTermoveSrvProc()?.kill("SIGINT");
    shutdownWshrpc();
    if (getForceQuit()) {
        return;
    }
    e.preventDefault();
    for (const window of allWindows) {
        hideWindowWithCatch(window);
    }
    for (const builder of allBuilders) {
        builder.hide();
    }
    if (getIsTermoveSrvDead()) {
        console.log("wavesrv is dead, quitting immediately");
        setForceQuit(true);
        electronApp.quit();
        return;
    }
    setTimeout(() => {
        console.log("waiting for wavesrv to exit...");
        setForceQuit(true);
        electronApp.quit();
    }, 3000);
});
process.on("SIGINT", () => {
    console.log("Caught SIGINT, shutting down");
    setUserConfirmedQuit(true);
    electronApp.quit();
});
process.on("SIGHUP", () => {
    console.log("Caught SIGHUP, shutting down");
    setUserConfirmedQuit(true);
    electronApp.quit();
});
process.on("SIGTERM", () => {
    console.log("Caught SIGTERM, shutting down");
    setUserConfirmedQuit(true);
    electronApp.quit();
});
let caughtException = false;
process.on("uncaughtException", (error) => {
    if (caughtException) {
        return;
    }

    // Check if the error is related to QUIC protocol, if so, ignore (can happen with the updater)
    if (error?.message?.includes("net::ERR_QUIC_PROTOCOL_ERROR")) {
        console.log("Ignoring QUIC protocol error:", error.message);
        console.log("Stack Trace:", error.stack);
        return;
    }

    caughtException = true;
    console.log("Uncaught Exception, shutting down: ", error);
    console.log("Stack Trace:", error.stack);
    // Optionally, handle cleanup or exit the app
    setUserConfirmedQuit(true);
    electronApp.quit();
});

let lastTermoveWindowCount = 0;
let lastIsBuilderWindowActive = false;
globalEvents.on("windows-updated", () => {
    const wwCount = getAllTermoveWindows().length;
    const isBuilderActive = focusedBuilderWindow != null;
    if (wwCount == lastTermoveWindowCount && isBuilderActive == lastIsBuilderWindowActive) {
        return;
    }
    lastTermoveWindowCount = wwCount;
    lastIsBuilderWindowActive = isBuilderActive;
    console.log("windows-updated", wwCount, "builder-active:", isBuilderActive);
    makeAndSetAppMenu();
});

async function appMain() {
    // Set disableHardwareAcceleration as early as possible, if required.
    const launchSettings = getLaunchSettings();
    syncNativeThemeFromSetting(launchSettings?.["window:theme"]);
    if (launchSettings?.["window:disablehardwareacceleration"]) {
        console.log("disabling hardware acceleration, per launch settings");
        electronApp.disableHardwareAcceleration();
    }
    const startTs = Date.now();
    const instanceLock = electronApp.requestSingleInstanceLock();
    if (!instanceLock) {
        console.log("termove-app could not get single-instance-lock, shutting down");
        setUserConfirmedQuit(true);
        electronApp.quit();
        return;
    }
    try {
        await migrateEncryptedSettings(getTermoveConfigDir());
    } catch {
        electron.dialog.showErrorBox(
            emainText("Termove · Encrypted settings", "Termove · 加密配置"),
            emainText(
                "Unlock the previous desktop keyring and allow access, then restart Termove to retry. Your encrypted settings have been preserved.",
                "请解锁系统密钥环并允许访问，然后重启 Termove 重试。您的加密配置已安全保留。"
            )
        );
        setUserConfirmedQuit(true);
        electronApp.quit();
        return;
    }
    electronApp.on("second-instance", (_event, argv, workingDirectory) => {
        console.log("second-instance event, argv:", argv, "workingDirectory:", workingDirectory);
        fireAndForget(createNewTermoveWindow);
    });
    setTrustedRendererWebContentsChecker(
        (wcId) => getTermoveTabViewByWebContentsId(wcId) != null || getBuilderWindowByWebContentsId(wcId) != null
    );
    let ipcInitialized = false;
    const ensureIpcReady = () => {
        if (!ipcInitialized) {
            ipcInitialized = true;
            initIpcHandlers();
        }
    };
    const whenReadyPromise = electronApp.whenReady().then(() => {
        ensureIpcReady();
        prewarmPrimaryTabView(launchSettings);
    });
    try {
        await runTermoveSrv(handleWSEvent);
    } catch (e) {
        console.log(e.toString());
    }
    const [ready] = await Promise.all([getTermoveSrvReady(), whenReadyPromise]);
    console.log("wavesrv ready signal received", ready, Date.now() - startTs, "ms");
    configureAuthKeyRequestInjection(electron.session.defaultSession);
    ensureIpcReady();

    try {
        initElectronWshClient();
        initElectronWshrpc(ElectronWshClient, { authKey: AuthKey });
        initMenuEventSubscriptions();
    } catch (e) {
        console.log("error initializing wshrpc", e);
    }
    const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
    syncNativeThemeFromSetting(fullConfig?.settings?.["window:theme"]);
    checkIfRunningUnderARM64Translation(fullConfig);
    if (fullConfig?.settings?.["app:confirmquit"] != null) {
        confirmQuit = fullConfig.settings["app:confirmquit"];
    }
    waveEventSubscribeSingle({
        eventType: "config",
        handler: (event: any) => {
            const nextSettings = event?.data?.fullconfig?.settings;
            if (nextSettings != null) {
                syncNativeThemeFromSetting(nextSettings["window:theme"]);
                if (nextSettings["app:confirmquit"] != null) {
                    confirmQuit = nextSettings["app:confirmquit"];
                }
            }
        },
    });
    await relaunchBrowserWindows();
    disposeUnusedPrewarmedTabView();
    setTimeout(runActiveTimer, 60000); // record first 1-minute activity sample after 60s
    setTimeout(sendDisplaysTDataEvent, 15000);

    makeAndSetAppMenu();
    makeDockTaskbar();
    await configureAutoUpdater();
    setGlobalIsStarting(false);
    if (fullConfig?.settings?.["window:maxtabcachesize"] != null) {
        setMaxTabCacheSize(fullConfig.settings["window:maxtabcachesize"]);
    }

    electronApp.on("activate", () => {
        const allWindows = getAllTermoveWindows();
        const anyVisible = allWindows.some((w) => !w.isDestroyed() && w.isVisible());
        if (anyVisible) {
            return;
        }
        const qw = getQuakeWindow();
        if (qw != null && !qw.isDestroyed()) {
            qw.show();
            qw.focus();
            return;
        }
        if (allWindows.length === 0) {
            fireAndForget(createNewTermoveWindow);
        }
    });
    electron.powerMonitor.on("resume", () => {
        console.log("system resumed from sleep, notifying server");
        fireAndForget(async () => {
            try {
                await RpcApi.NotifySystemResumeCommand(ElectronWshClient, { noresponse: true });
            } catch (e) {
                console.log("error calling NotifySystemResumeCommand", e);
            }
        });
    });
    const rawGlobalHotKey = launchSettings?.["app:globalhotkey"];
    if (rawGlobalHotKey) {
        registerGlobalHotkey(rawGlobalHotKey);
    }
    initGlobalHotkeyEventSubscription();
}

appMain().catch((e) => {
    console.log("appMain error", e);
    setUserConfirmedQuit(true);
    electronApp.quit();
});
