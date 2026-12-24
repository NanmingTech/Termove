// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { dialog, ipcMain, Notification, shell } from "electron";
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

export const ReleasesChecksumUrl = "https://github.com/NanmingTech/Termove-Releases/releases";

export interface UpdaterSecurityPolicy {
    verifiedAutoInstallAllowed: boolean;
    reason: string;
    publisherNames: string[];
}

export function evaluateUpdaterSecurityPolicy(opts: {
    platform: NodeJS.Platform;
    isWindowsStore: boolean;
    updaterConfig?: Record<string, any> | null;
}): UpdaterSecurityPolicy {
    if (opts.isWindowsStore) {
        return {
            verifiedAutoInstallAllowed: false,
            reason: "store-managed",
            publisherNames: [],
        };
    }
    const rawPub = opts.updaterConfig?.publisherName;
    const publisherNames = Array.isArray(rawPub)
        ? rawPub.map((v) => String(v ?? "").trim()).filter(Boolean)
        : typeof rawPub === "string" && rawPub.trim()
          ? [rawPub.trim()]
          : [];

    if (opts.platform === "win32") {
        // Fail closed on Windows standalone builds unless publisherName signature verification is configured.
        if (publisherNames.length === 0) {
            return {
                verifiedAutoInstallAllowed: false,
                reason: "missing-windows-publisher-signature",
                publisherNames: [],
            };
        }
        return {
            verifiedAutoInstallAllowed: true,
            reason: "windows-publisher-configured",
            publisherNames,
        };
    }

    if (opts.platform === "darwin") {
        // macOS Squirrel verifies Apple code signatures natively on signed app bundles.
        return {
            verifiedAutoInstallAllowed: true,
            reason: "macos-codesign",
            publisherNames,
        };
    }

    // Linux generic builds lack native installer signature verification in electron-updater.
    return {
        verifiedAutoInstallAllowed: false,
        reason: "linux-manual-checksum",
        publisherNames,
    };
}

function readUpdaterConfigFromResources(): Record<string, any> | null {
    const updaterConfigPath = path.join(process.resourcesPath!, "app-update.yml");
    if (!existsSync(updaterConfigPath)) {
        console.log("Updater config not found at", updaterConfigPath);
        return null;
    }
    try {
        const parsed = YAML.parse(readFileSync(updaterConfigPath, { encoding: "utf8" }).toString());
        console.log("Updater config from binary:", parsed);
        return parsed && typeof parsed === "object" ? parsed : null;
    } catch (e) {
        console.warn("Failed to parse app-update.yml:", e);
        return null;
    }
}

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

function getUpdateChannel(settings: SettingsType, updaterConfig: Record<string, any> | null): string {
    const updaterChannel = updaterConfig?.channel ?? "latest";
    const settingsChannel = settings["autoupdate:channel"];
    let retVal = settingsChannel;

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
    verifiedAutoInstallAllowed: boolean;
    securityPolicyReason: string;
    availableUpdateVersion: string | null;
    availableUpdateReleaseName: string | null;
    availableUpdateReleaseNotes: string | null;
    private _status: UpdaterStatus;
    lastUpdateCheck: Date;

    constructor(settings: SettingsType) {
        const updaterConfig = readUpdaterConfigFromResources();
        const policy = evaluateUpdaterSecurityPolicy({
            platform: process.platform,
            isWindowsStore: Boolean(process.windowsStore),
            updaterConfig,
        });
        this.verifiedAutoInstallAllowed = policy.verifiedAutoInstallAllowed;
        this.securityPolicyReason = policy.reason;

        this.intervalms = settings["autoupdate:intervalms"];
        console.log("Update check interval in milliseconds:", this.intervalms);
        this.autoCheckEnabled = settings["autoupdate:enabled"];
        console.log("Update check enabled:", this.autoCheckEnabled, "verifiedAutoInstall:", this.verifiedAutoInstallAllowed, "reason:", policy.reason);

        this._status = "up-to-date";
        this.lastUpdateCheck = new Date(0);
        this.autoCheckInterval = null;
        this.availableUpdateVersion = null;
        this.availableUpdateReleaseName = null;
        this.availableUpdateReleaseNotes = null;

        // Fail closed: never auto-download or auto-install on quit when signature verification is unavailable.
        autoUpdater.autoDownload = this.verifiedAutoInstallAllowed;
        autoUpdater.autoInstallOnAppQuit =
            this.verifiedAutoInstallAllowed && Boolean(settings["autoupdate:installonquit"]);
        console.log(
            "Updater policy: autoDownload=",
            autoUpdater.autoDownload,
            "autoInstallOnAppQuit=",
            autoUpdater.autoInstallOnAppQuit
        );

        autoUpdater.channel = getUpdateChannel(settings, updaterConfig);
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

        autoUpdater.on("update-available", (info) => {
            this.availableUpdateVersion = info?.version ?? null;
            this.availableUpdateReleaseName = info?.releaseName ?? (info?.version ? `v${info.version}` : null);
            this.availableUpdateReleaseNotes = formatReleaseNotes(info?.releaseNotes, this.availableUpdateReleaseName);
            if (!this.verifiedAutoInstallAllowed) {
                console.log(
                    "update-available (notify-only: signature verification unavailable)",
                    this.availableUpdateVersion
                );
                this.status = "manual-available";
                const notify = new Notification({
                    title: "Termove",
                    body: emainText(
                        `Termove ${this.availableUpdateVersion ?? ""} is available. Verify SHA-256 on GitHub Releases to update.`,
                        `发现 Termove 新版本 ${this.availableUpdateVersion ?? ""}。当前未配置签名校验，请前往发布页核对 SHA-256 后手动更新。`
                    ),
                });
                notify.on("click", () => {
                    fireAndForget(this.promptToInstallUpdate.bind(this));
                });
                notify.show();
                return;
            }
            console.log("update-available; downloading verified update...");
            this.status = "downloading";
        });

        autoUpdater.on("update-not-available", () => {
            console.log("update-not-available");
            this.status = "up-to-date";
        });

        autoUpdater.on("update-downloaded", (event) => {
            if (!this.verifiedAutoInstallAllowed) {
                console.warn("Ignoring update-downloaded on unverified build");
                this.status = "manual-available";
                return;
            }
            console.log("update-downloaded", [event]);
            this.availableUpdateVersion = event.version ?? this.availableUpdateVersion;
            this.availableUpdateReleaseName = event.releaseName ?? null;
            this.availableUpdateReleaseNotes = formatReleaseNotes(event.releaseNotes, this.availableUpdateReleaseName);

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

    async start() {
        if (this.autoCheckEnabled) {
            console.log("starting updater");
            this.autoCheckInterval = setInterval(() => {
                fireAndForget(() => this.checkForUpdates(false));
            }, 600000);
            await this.checkForUpdates(false);
        }
    }

    stop() {
        console.log("stopping updater");
        if (this.autoCheckInterval) {
            clearInterval(this.autoCheckInterval);
            this.autoCheckInterval = null;
        }
    }

    async checkForUpdates(userInput: boolean) {
        const now = new Date();

        if (
            userInput ||
            (this.autoCheckInterval &&
                (!this.lastUpdateCheck || Math.abs(now.getTime() - this.lastUpdateCheck.getTime()) > this.intervalms))
        ) {
            const result = await autoUpdater.checkForUpdates();

            if (userInput && this.status === "manual-available") {
                await this.promptToInstallUpdate();
            } else if (userInput && !result?.downloadPromise) {
                const dialogOpts: Electron.MessageBoxOptions = {
                    type: "info",
                    message: emainText("There are currently no updates available.", "当前已是最新版本，暂无可用更新。"),
                };
                if (focusedTermoveWindow && !focusedTermoveWindow.isDestroyed()) {
                    dialog.showMessageBox(focusedTermoveWindow, dialogOpts);
                }
            }

            if (!userInput) this.lastUpdateCheck = now;
        }
    }

    async promptToInstallUpdate() {
        const allWindows = getAllTermoveWindows().filter((window) => !window.isDestroyed());
        const targetWindow =
            focusedTermoveWindow && !focusedTermoveWindow.isDestroyed() ? focusedTermoveWindow : allWindows[0];

        if (!this.verifiedAutoInstallAllowed) {
            const verLabel = this.availableUpdateVersion || this.availableUpdateReleaseName || "";
            const dialogOpts: Electron.MessageBoxOptions = {
                type: "info",
                buttons: [
                    emainText("Later", "稍后"),
                    emainText("Open Releases & SHA-256", "打开 GitHub 发布页与 SHA-256"),
                ],
                defaultId: 0,
                cancelId: 0,
                title: emainText("Manual Update Verification Required", "需手动核对签名与 SHA-256 后更新"),
                message: emainText(
                    `A newer version of Termove${verLabel ? " (" + verLabel + ")" : ""} is available.`,
                    `检测到 Termove 新版本${verLabel ? "（" + verLabel + "）" : ""}。`
                ),
                detail: emainText(
                    "Automatic download and install-on-quit are disabled because this standalone build does not have code-signature publisher verification configured. Download the installer from GitHub Releases and verify its SHA-256 checksum before installing.",
                    "由于当前独立安装包未配置代码签名发布者校验，已自动禁用静默下载与退出时自动安装。请前往 GitHub 发布页下载安装包，并在安装前核对官方提供的 SHA-256 校验值。"
                ),
            };
            const show = targetWindow
                ? dialog.showMessageBox(targetWindow, dialogOpts)
                : dialog.showMessageBox(dialogOpts);
            const { response } = await show;
            if (response === 1) {
                await shell.openExternal(ReleasesChecksumUrl);
            }
            return;
        }

        const fallbackMessage = emainText(
            "A new version of Termove is ready to install.",
            "Termove 新版本已就绪，可立即安装。"
        );
        const dialogOpts: Electron.MessageBoxOptions = {
            type: "info",
            buttons: [emainText("Later", "稍后"), emainText("Restart and Install", "重启并更新")],
            defaultId: 0,
            cancelId: 0,
            title: emainText("Application Update", "应用更新"),
            message:
                process.platform === "win32"
                    ? this.availableUpdateReleaseNotes || this.availableUpdateReleaseName || fallbackMessage
                    : this.availableUpdateReleaseName || fallbackMessage,
            detail: emainText(
                "A verified update has been downloaded. Restart Termove to apply it.",
                "已验签的新版本已下载完成，重启应用即可完成更新。"
            ),
        };

        if (targetWindow) {
            await dialog.showMessageBox(targetWindow, dialogOpts).then(({ response }) => {
                if (response === 1) {
                    fireAndForget(this.installUpdate.bind(this));
                }
            });
        }
    }

    async installUpdate() {
        if (!this.verifiedAutoInstallAllowed) {
            console.warn("Refusing installUpdate on unverified build");
            return;
        }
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

export async function configureAutoUpdater() {
    if (process.windowsStore) {
        console.log("Updates managed by Microsoft Store");
        return;
    }
    if (isDev()) {
        console.log("skipping auto-updater in dev mode");
        return;
    }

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
