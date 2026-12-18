// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { fireAndForget } from "@/util/util";
import { app, dialog, ipcMain, shell } from "electron";
import { execFileSync } from "node:child_process";
import { previousProducts } from "./keyringmigration";
import envPaths from "env-paths";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { TermoveDevVarName, TermoveDevViteVarName } from "../frontend/util/isdev";
import * as keyutil from "../frontend/util/keyutil";

// This is a little trick to ensure that Electron puts all its runtime data into a subdirectory to avoid conflicts with our own data.
// On macOS, it will store to ~/Library/Application \Support/termove/electron
// On Linux, it will store to ~/.config/termove/electron
// On Windows, it will store to %LOCALAPPDATA%/termove/electron
app.setName("termove/electron");

const isDev = !app.isPackaged;
const isDevVite = isDev && process.env.ELECTRON_RENDERER_URL;
console.log(`Running in ${isDev ? "development" : "production"} mode`);
if (isDev) {
    process.env[TermoveDevVarName] = "1";
}
if (isDevVite) {
    process.env[TermoveDevViteVarName] = "1";
}

const waveDirNamePrefix = "termove";
const waveDirNameSuffix = isDev ? "dev" : "";
const waveDirName = `${waveDirNamePrefix}${waveDirNameSuffix ? `-${waveDirNameSuffix}` : ""}`;

const paths = envPaths("termove", { suffix: waveDirNameSuffix });
const profileName = isDev ? "Termove (Dev)" : "Termove";
app.setName(profileName);
const unamePlatform = process.platform;
const unameArch: string = process.arch;
keyutil.setKeyUtilPlatform(unamePlatform);

const TermoveConfigHomeVarName = "TERMOVE_CONFIG_HOME";
const TermoveDataHomeVarName = "TERMOVE_DATA_HOME";
const TermoveHomeVarName = "TERMOVE_HOME";

const home = app.getPath("home");
// Keep the Windows socket path short and outside MSIX's AppData redirection.
const storeRoot = process.windowsStore ? path.join(home, ".termove-store") : null;
const appData = app.getPath("appData");
const configRoot = process.env.XDG_CONFIG_HOME || path.join(home, ".config");

function migrateInstallation() {
    const locations: { from: string; to: string }[] = [];
    const add = (from: string, to: string) => locations.push({ from, to });
    for (const previousTitle of previousProducts) {
        const previousName = previousTitle.toLowerCase();
        const previousDir = isDev ? previousName + "-dev" : previousName;
        const previousPaths = envPaths(previousName, { suffix: waveDirNameSuffix });
        if (process.platform === "darwin" && !isDev) {
            for (const [folder, suffix] of [
                ["Preferences", ".plist"], ["Caches", ""], ["Caches", ".ShipIt"], ["HTTPStorages", ""],
                ["HTTPStorages", ".binarycookies"], ["WebKit", ""], ["Saved Application State", ".savedState"],
            ]) {
                const dir = path.join(home, "Library", folder);
                add(path.join(dir, "dev.commandline." + previousName + suffix), path.join(dir, "dev.commandline.termove" + suffix));
            }
        }
        for (const key of Object.keys(paths) as (keyof typeof paths)[]) {
            // On Windows the final component is Data/Config/Cache under the product directory.
            if (process.platform === "win32" && key !== "temp") {
                add(path.dirname(previousPaths[key]), path.dirname(paths[key]));
                add(previousPaths[key], paths[key]);
            } else {
                add(previousPaths[key], paths[key]);
            }
        }
        add(path.join(configRoot, previousDir), path.join(configRoot, waveDirName));
        if (process.env.XDG_DATA_HOME) {
            add(path.join(process.env.XDG_DATA_HOME, previousDir), path.join(process.env.XDG_DATA_HOME, waveDirName));
        }
        add(path.join(appData, isDev ? previousTitle + " (Dev)" : previousTitle), path.join(appData, profileName));
        add(path.join(home, "." + previousDir), path.join(home, "." + waveDirName));
        if (!isDev) {
            add(path.join(appData, previousName), path.join(appData, "termove"));
        }
    }
    for (const dir of [process.env.TERMOVE_HOME, process.env.TERMOVE_DATA_HOME, process.env.TERMOVE_CONFIG_HOME, paths.data]) {
        if (dir) add("", dir);
    }
    const isolated = app.commandLine.hasSwitch("user-data-dir") && Boolean(process.env.TERMOVE_DATA_HOME);
    const selected = isolated ? locations.filter(({ from, to }) => !from && to !== paths.data) : locations;
    const uid = process.getuid?.();
    const oldNames = previousProducts.map(name => name.toLowerCase());
    const oldSockets = uid != null && oldNames.some(name => ["-", "-sessions-"].some(suffix => existsSync(path.join("/tmp", name + suffix + uid))));
    const markerRoot = isolated ? app.commandLine.getSwitchValue("user-data-dir") : appData;
    const pending = path.join(markerRoot, "." + waveDirName + "-migration-pending");
    if (existsSync(pending) || (!isolated && oldSockets) || selected.some(({ from, to }) => (from && existsSync(from)) ||
        oldNames.some(name => existsSync(path.join(to, name + ".lock")) || existsSync(path.join(to, "db", name + ".db"))))) {
        // A config-only move can be interrupted after its source path has disappeared.
        mkdirSync(markerRoot, { recursive: true });
        writeFileSync(pending, "", { mode: 0o600 });
        execFileSync(getTermoveSrvPath(), ["--migrate-installation"], { input: JSON.stringify({ locations: selected, host: !isolated }) });
        rmSync(pending, { force: true });
    }
}

// An explicit profile and data/config home are also used for isolated desktop runs.
try {
    if (storeRoot) {
        const profile = ensurePathExists(path.join(storeRoot, "electron"));
        app.setPath("userData", profile);
        app.setPath("sessionData", profile);
    } else {
        migrateInstallation();
    }
} catch (error) {
    dialog.showErrorBox("Termove · Profile migration", String(error));
    app.exit(1);
    throw error;
}
if (!storeRoot && !app.commandLine.hasSwitch("user-data-dir")) {
    const nested = path.join(appData, "termove", "electron");
    if (existsSync(nested) && !existsSync(path.join(appData, profileName, "Preferences"))) {
        app.setPath("userData", nested);
    }
}

export function checkIfRunningUnderARM64Translation(fullConfig: FullConfigType) {
    if (!fullConfig.settings["app:dismissarchitecturewarning"] && app.runningUnderARM64Translation) {
        console.log("Running under ARM64 translation, alerting user");
        const dialogOpts: Electron.MessageBoxOptions = {
            type: "warning",
            buttons: ["Dismiss", "Learn More"],
            title: "Termove has detected a performance issue",
            message: `Termove is running in ARM64 translation mode which may impact performance.\n\nRecommendation: Download the native ARM64 version from our website for optimal performance.`,
        };

        const choice = dialog.showMessageBoxSync(null, dialogOpts);
        if (choice === 1) {
            // Open the documentation URL
            console.log("User chose to learn more");
            fireAndForget(() =>
                shell.openExternal(
                    "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/faq.mdx#why-does-termove-warn-me-about-arm64-translation-when-it-launches"
                )
            );
            throw new Error("User redirected to docsite to learn more about ARM64 translation, exiting");
        } else {
            console.log("User dismissed the dialog");
        }
    }
}

/**
 * Gets the path to the old Termove home directory (defaults to `~/.termove`).
 * @returns The path to the directory if it exists and contains valid data for the current app, otherwise null.
 */
function getTermoveHomeDir(): string {
    let home = process.env[TermoveHomeVarName];
    if (!home) {
        const homeDir = app.getPath("home");
        if (homeDir) {
            home = path.join(homeDir, `.${waveDirName}`);
        }
    }
    // If home exists and it has `termove.lock` in it, we know it has valid data from Termove >=v0.8. Otherwise, it could be for the legacy app (<v0.8)
    if (home && existsSync(home) && existsSync(path.join(home, "termove.lock"))) {
        return home;
    }
    return null;
}

/**
 * Ensure the given path exists, creating it recursively if it doesn't.
 * @param path The path to ensure.
 * @returns The same path, for chaining.
 */
function ensurePathExists(path: string): string {
    if (!existsSync(path)) {
        mkdirSync(path, { recursive: true });
    }
    return path;
}

/**
 * Gets the path to the directory where Termove configurations are stored. Creates the directory if it does not exist.
 * Handles backwards compatibility with the old Termove Home directory model, where configurations and data were stored together.
 * @returns The path where configurations should be stored.
 */
function getTermoveConfigDir(): string {
    if (storeRoot) return ensurePathExists(path.join(storeRoot, "config"));
    // If the Termove home directory exists, use it for backwards compatibility
    const waveHomeDir = getTermoveHomeDir();
    if (waveHomeDir) {
        return path.join(waveHomeDir, "config");
    }

    const override = process.env[TermoveConfigHomeVarName];
    const xdgConfigHome = process.env.XDG_CONFIG_HOME;
    let retVal: string;
    if (override) {
        retVal = override;
    } else if (xdgConfigHome) {
        retVal = path.join(xdgConfigHome, waveDirName);
    } else {
        const root = path.join(app.getPath("home"), ".config");
        retVal = path.join(root, waveDirName);
    }
    return ensurePathExists(retVal);
}

/**
 * Gets the path to the directory where Termove data is stored. Creates the directory if it does not exist.
 * Handles backwards compatibility with the old Termove Home directory model, where configurations and data were stored together.
 * @returns The path where data should be stored.
 */
function getTermoveDataDir(): string {
    if (storeRoot) return ensurePathExists(path.join(storeRoot, "data"));
    // If the Termove home directory exists, use it for backwards compatibility
    const waveHomeDir = getTermoveHomeDir();
    if (waveHomeDir) {
        return waveHomeDir;
    }

    const override = process.env[TermoveDataHomeVarName];
    const xdgDataHome = process.env.XDG_DATA_HOME;
    let retVal: string;
    if (override) {
        retVal = override;
    } else if (xdgDataHome) {
        retVal = path.join(xdgDataHome, waveDirName);
    } else {
        retVal = paths.data;
    }
    return ensurePathExists(retVal);
}

function getElectronAppBasePath(): string {
    // import.meta.dirname in dev points to termove/dist/main
    return path.dirname(import.meta.dirname);
}

function getElectronAppUnpackedBasePath(): string {
    return getElectronAppBasePath().replace("app.asar", "app.asar.unpacked");
}

function getElectronAppResourcesPath(): string {
    if (isDev) {
        // import.meta.dirname in dev points to termove/dist/main
        return path.dirname(import.meta.dirname);
    }
    return process.resourcesPath;
}



function getTermoveSrvPath(): string {
    const wavesrvBinName = `wavesrv.${unameArch}`;
    if (process.platform === "win32") {
        const winBinName = `${wavesrvBinName}.exe`;
        const appPath = path.join(getElectronAppUnpackedBasePath(), "bin", winBinName);
        return `${appPath}`;
    }
    return path.join(getElectronAppUnpackedBasePath(), "bin", wavesrvBinName);
}

function getTermoveSrvCwd(): string {
    return getTermoveDataDir();
}

ipcMain.on("get-is-dev", (event) => {
    event.returnValue = isDev;
});
ipcMain.on("get-platform", (event, url) => {
    event.returnValue = unamePlatform;
});
ipcMain.on("get-user-name", (event) => {
    const userInfo = os.userInfo();
    event.returnValue = userInfo.username;
});
ipcMain.on("get-host-name", (event) => {
    event.returnValue = os.hostname();
});
ipcMain.on("get-webview-preload", (event) => {
    event.returnValue = path.join(getElectronAppBasePath(), "preload", "preload-webview.cjs");
});
ipcMain.on("get-data-dir", (event) => {
    event.returnValue = getTermoveDataDir();
});
ipcMain.on("get-config-dir", (event) => {
    event.returnValue = getTermoveConfigDir();
});
ipcMain.on("get-home-dir", (event) => {
    event.returnValue = app.getPath("home");
});

/**
 * Gets the value of the XDG_CURRENT_DESKTOP environment variable. If ORIGINAL_XDG_CURRENT_DESKTOP is set, it will be returned instead.
 * This corrects for a strange behavior in Electron, where it sets its own value for XDG_CURRENT_DESKTOP to improve Chromium compatibility.
 * @see https://www.electronjs.org/docs/latest/api/environment-variables#original_xdg_current_desktop
 * @returns The value of the XDG_CURRENT_DESKTOP environment variable, or ORIGINAL_XDG_CURRENT_DESKTOP if set, or undefined if neither are set.
 */
function getXdgCurrentDesktop(): string {
    if (process.env.ORIGINAL_XDG_CURRENT_DESKTOP) {
        return process.env.ORIGINAL_XDG_CURRENT_DESKTOP;
    } else if (process.env.XDG_CURRENT_DESKTOP) {
        return process.env.XDG_CURRENT_DESKTOP;
    } else {
        return undefined;
    }
}

/**
 * Calls the given callback with the value of the XDG_CURRENT_DESKTOP environment variable set to ORIGINAL_XDG_CURRENT_DESKTOP if it is set.
 * @see https://www.electronjs.org/docs/latest/api/environment-variables#original_xdg_current_desktop
 * @param callback The callback to call.
 */
function callWithOriginalXdgCurrentDesktop(callback: () => void) {
    const currXdgCurrentDesktopDefined = "XDG_CURRENT_DESKTOP" in process.env;
    const currXdgCurrentDesktop = process.env.XDG_CURRENT_DESKTOP;
    const originalXdgCurrentDesktop = getXdgCurrentDesktop();
    if (originalXdgCurrentDesktop) {
        process.env.XDG_CURRENT_DESKTOP = originalXdgCurrentDesktop;
    }
    callback();
    if (originalXdgCurrentDesktop) {
        if (currXdgCurrentDesktopDefined) {
            process.env.XDG_CURRENT_DESKTOP = currXdgCurrentDesktop;
        } else {
            delete process.env.XDG_CURRENT_DESKTOP;
        }
    }
}

/**
 * Calls the given async callback with the value of the XDG_CURRENT_DESKTOP environment variable set to ORIGINAL_XDG_CURRENT_DESKTOP if it is set.
 * @see https://www.electronjs.org/docs/latest/api/environment-variables#original_xdg_current_desktop
 * @param callback The async callback to call.
 */
async function callWithOriginalXdgCurrentDesktopAsync(callback: () => Promise<void>) {
    const currXdgCurrentDesktopDefined = "XDG_CURRENT_DESKTOP" in process.env;
    const currXdgCurrentDesktop = process.env.XDG_CURRENT_DESKTOP;
    const originalXdgCurrentDesktop = getXdgCurrentDesktop();
    if (originalXdgCurrentDesktop) {
        process.env.XDG_CURRENT_DESKTOP = originalXdgCurrentDesktop;
    }
    await callback();
    if (originalXdgCurrentDesktop) {
        if (currXdgCurrentDesktopDefined) {
            process.env.XDG_CURRENT_DESKTOP = currXdgCurrentDesktop;
        } else {
            delete process.env.XDG_CURRENT_DESKTOP;
        }
    }
}

export {
    callWithOriginalXdgCurrentDesktop,
    callWithOriginalXdgCurrentDesktopAsync,
    getElectronAppBasePath,
    getElectronAppResourcesPath,
    getElectronAppUnpackedBasePath,
    getTermoveConfigDir,
    getTermoveDataDir,
    getTermoveSrvCwd,
    getTermoveSrvPath,
    getXdgCurrentDesktop,
    isDev,
    isDevVite,
    unameArch,
    unamePlatform,
    TermoveConfigHomeVarName,
    TermoveDataHomeVarName,
};
