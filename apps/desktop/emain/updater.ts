// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { dialog, ipcMain, Notification } from "electron";
import { autoUpdater } from "electron-updater";
import { existsSync, readFileSync } from "fs";
import path from "path";
import YAML from "yaml";
import { RpcApi } from "../frontend/app/store/wshclientapi";
import { isDev } from "../frontend/util/isdev";
import { fireAndForget } from "../frontend/util/util";
import { setUserConfirmedQuit } from "./emain-activity";
import { emainText } from "./emain-i18n";
import { delay } from "./emain-util";
import { focusedTermoveWindow, getAllTermoveWindows } from "./emain-window";
import { ElectronWshClient } from "./emain-wsh";

export let updater: Updater;

function formatReleaseNotes(notes: unknown, fallbackName: string | null): string {
    if (typeof notes === "string" && notes.trim()) {
        return notes.trim();
    }
    if (Array.isArray(notes)) {
        const parts = notes
            .map((entry) => {
                if (typeof entry === "string") {
                    return entry.trim();
                }
                if (entry && typeof entry === "object") {
                    const obj = entry as { version?: unknown; note?: unknown };
                    const note = typeof obj.note === "string" ? obj.note.trim() : "";
                    const version = typeof obj.version === "string" ? obj.version.trim() : "";
                    if (note && version) {
                        return `${version}\n${note}`;
                    }
                    return note || version;
                }
                return "";
            })
            .filter(Boolean);
        if (parts.length > 0) {
            return parts.join("\n\n");
        }
    }
    if (typeof fallbackName === "string" && fallbackName.trim()) {
        return fallbackName.trim();
    }
    return emainText("A new version of Termove is ready to install.", "Termove 新版本已就绪，可立即安装。");
}

function getUpdateChannel(settings: SettingsType): string {
    const updaterConfigPath = path.join(process.resourcesPath!, "app-update.yml");
    let updaterChannel = "latest";
    if (existsSync(updaterConfigPath)) {
        const updaterConfig = YAML.parse(readFileSync(updaterConfigPath, { encoding: "utf8" }).toString());
        console.log("Updater config from binary:", updaterConfig);
        updaterChannel = updaterConfig?.channel ?? "latest";
    } else {
        console.log("Updater config not found at", updaterConfigPath, "- defaulting to latest channel");
    }
    const settingsChannel = settings["autoupdate:channel"];
    let retVal = settingsChannel;

    // If the user setting doesn't exist yet, set it to the value of the updater config.
    // If the user was previously on the `latest` channel and has downloaded a `beta` version, update their configured channel to `beta` to prevent downgrading.
    if (!settingsChannel || (settingsChannel == "latest" && updaterChannel == "beta")) {
        console.log("Update channel setting does not exist, setting to value from updater config.");
        RpcApi.SetConfigCommand(ElectronWshClient, { "autoupdate:channel": updaterChannel });
        retVal = updaterChannel;
    }
    console.log("Update channel:", retVal);
    return retVal;
}

export class Updater {
    autoCheckInterval: NodeJS.Timeout | null;
    intervalms: number;
    autoCheckEnabled: boolean;
    availableUpdateReleaseName: string | null;
    availableUpdateReleaseNotes: string | null;
    private _status: UpdaterStatus;
    lastUpdateCheck: Date;

    constructor(settings: SettingsType) {
        this.intervalms = settings["autoupdate:intervalms"];
        console.log("Update check interval in milliseconds:", this.intervalms);
        this.autoCheckEnabled = settings["autoupdate:enabled"];
        console.log("Update check enabled:", this.autoCheckEnabled);

        this._status = "up-to-date";
        this.lastUpdateCheck = new Date(0);
        this.autoCheckInterval = null;
        this.availableUpdateReleaseName = null;

        autoUpdater.autoInstallOnAppQuit = settings["autoupdate:installonquit"];
        console.log("Install update on quit:", settings["autoupdate:installonquit"]);

        // Only update the release channel if it's specified, otherwise use the one configured in the updater.
        autoUpdater.channel = getUpdateChannel(settings);
        autoUpdater.allowDowngrade = false;

        autoUpdater.removeAllListeners();

        autoUpdater.on("error", (err) => {
            console.log("updater error");
            console.log(err);
            if (!err.toString()?.includes("net::ERR_INTERNET_DISCONNECTED")) this.status = "error";
        });

        autoUpdater.on("checking-for-update", () => {
            console.log("checking-for-update");
            this.status = "checking";
        });

        autoUpdater.on("update-available", () => {
            console.log("update-available; downloading...");
            this.status = "downloading";
        });

        autoUpdater.on("update-not-available", () => {
            console.log("update-not-available");
            this.status = "up-to-date";
        });

        autoUpdater.on("update-downloaded", (event) => {
            console.log("update-downloaded", [event]);
            this.availableUpdateReleaseName = event.releaseName ?? null;
            this.availableUpdateReleaseNotes = formatReleaseNotes(event.releaseNotes, this.availableUpdateReleaseName);

            // Display the update banner and create a system notification
            this.status = "ready";
            const updateNotification = new Notification({
                title: "Termove",
                body: emainText("A new version of Termove is ready to install.", "Termove 新版本已就绪，可立即安装。"),
            });
            updateNotification.on("click", () => {
                fireAndForget(this.promptToInstallUpdate.bind(this));
            });
            updateNotification.show();
        });
    }

    /**
     * The status of the Updater.
     */
    get status(): UpdaterStatus {
        return this._status;
    }

    private set status(value: UpdaterStatus) {
        this._status = value;
        getAllTermoveWindows().forEach((window) => {
            if (window.isDestroyed()) {
                return;
            }
            const allTabs = Array.from(window.allLoadedTabViews.values());
            allTabs.forEach((tab) => {
                if (!tab.isDestroyed && tab.webContents && !tab.webContents.isDestroyed()) {
                    tab.webContents.send("app-update-status", value);
                }
            });
        });
    }

    /**
     * Check for updates and start the background update check, if configured.
     */
    async start() {
        if (this.autoCheckEnabled) {
            console.log("starting updater");
            this.autoCheckInterval = setInterval(() => {
                fireAndForget(() => this.checkForUpdates(false));
            }, 600000); // intervals are unreliable when an app is suspended so we will check every 10 mins if the interval has passed.
            await this.checkForUpdates(false);
        }
    }

    /**
     * Stop the background update check, if configured.
     */
    stop() {
        console.log("stopping updater");
        if (this.autoCheckInterval) {
            clearInterval(this.autoCheckInterval);
            this.autoCheckInterval = null;
        }
    }

    /**
     * Checks if the configured interval time has passed since the last update check, and if so, checks for updates using the `autoUpdater` object
     * @param userInput Whether the user is requesting this. If so, an alert will report the result of the check.
     */
    async checkForUpdates(userInput: boolean) {
        const now = new Date();

        // Run an update check always if the user requests it, otherwise only if there's an active update check interval and enough time has elapsed.
        if (
            userInput ||
            (this.autoCheckInterval &&
                (!this.lastUpdateCheck || Math.abs(now.getTime() - this.lastUpdateCheck.getTime()) > this.intervalms))
        ) {
            const result = await autoUpdater.checkForUpdates();

            // If the user requested this check and we do not have an available update, let them know with a popup dialog. No need to tell them if there is an update, because we show a banner once the update is ready to install.
            if (userInput && !result.downloadPromise) {
                const dialogOpts: Electron.MessageBoxOptions = {
                    type: "info",
                    message: emainText("There are currently no updates available.", "当前已是最新版本，暂无可用更新。"),
                };
                if (focusedTermoveWindow && !focusedTermoveWindow.isDestroyed()) {
                    dialog.showMessageBox(focusedTermoveWindow, dialogOpts);
                }
            }

            // Only update the last check time if this is an automatic check. This ensures the interval remains consistent.
            if (!userInput) this.lastUpdateCheck = now;
        }
    }

    /**
     * Prompts the user to install the downloaded application update and restarts the application
     */
    async promptToInstallUpdate() {
        const fallbackMessage = emainText(
            "A new version of Termove is ready to install.",
            "Termove 新版本已就绪，可立即安装。"
        );
        const dialogOpts: Electron.MessageBoxOptions = {
            type: "info",
            buttons: [emainText("Restart", "重启并更新"), emainText("Later", "稍后")],
            title: emainText("Application Update", "应用更新"),
            message:
                process.platform === "win32"
                    ? this.availableUpdateReleaseNotes || this.availableUpdateReleaseName || fallbackMessage
                    : this.availableUpdateReleaseName || fallbackMessage,
            detail: emainText(
                "A new version has been downloaded. Restart the application to apply the updates.",
                "新版本已下载完成，重启应用即可完成更新。"
            ),
        };

        const allWindows = getAllTermoveWindows().filter((window) => !window.isDestroyed());
        const targetWindow =
            focusedTermoveWindow && !focusedTermoveWindow.isDestroyed() ? focusedTermoveWindow : allWindows[0];
        if (targetWindow) {
            await dialog.showMessageBox(targetWindow, dialogOpts).then(({ response }) => {
                if (response === 0) {
                    fireAndForget(this.installUpdate.bind(this));
                }
            });
        }
    }

    /**
     * Restarts the app and installs an update if it is available.
     */
    async installUpdate() {
        if (this.status == "ready") {
            this.status = "installing";
            await delay(1000);
            setUserConfirmedQuit(true);
            autoUpdater.quitAndInstall();
        }
    }
}

export function getResolvedUpdateChannel(): string {
    if (process.windowsStore) return "Microsoft Store";
    return isDev() ? "dev" : (autoUpdater.channel ?? "latest");
}

ipcMain.on("install-app-update", () => {
    if (updater) fireAndForget(() => updater.promptToInstallUpdate());
});
ipcMain.on("get-app-update-status", (event) => {
    event.returnValue = updater?.status;
});
ipcMain.on("get-updater-channel", (event) => {
    event.returnValue = getResolvedUpdateChannel();
});

let autoUpdateLock = false;

/**
 * Configures the auto-updater based on the user's preference
 */
export async function configureAutoUpdater() {
    if (process.windowsStore) {
        console.log("Updates managed by Microsoft Store");
        return;
    }
    if (isDev()) {
        console.log("skipping auto-updater in dev mode");
        return;
    }

    // simple lock to prevent multiple auto-update configuration attempts, this should be very rare
    if (autoUpdateLock) {
        console.log("auto-update configuration already in progress, skipping");
        return;
    }
    autoUpdateLock = true;

    try {
        console.log("Configuring updater");
        const settings = (await RpcApi.GetFullConfigCommand(ElectronWshClient)).settings;
        updater = new Updater(settings);
        await updater.start();
    } catch (e) {
        console.warn("error configuring updater", e.toString());
    }

    autoUpdateLock = false;
}
