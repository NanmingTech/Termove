// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import * as electron from "electron";
import { FastAverageColor } from "fast-average-color";
import fs from "fs";
import * as child_process from "node:child_process";
import * as path from "path";
import { PNG } from "pngjs";
import { Readable } from "stream";
import { RpcApi } from "../frontend/app/store/wshclientapi";
import { getWebServerEndpoint } from "../frontend/util/endpoints";
import * as keyutil from "../frontend/util/keyutil";
import { fireAndForget, parseDataUrl } from "../frontend/util/util";
import {
    incrementTermCommandsDurable,
    incrementTermCommandsRemote,
    incrementTermCommandsRun,
    incrementTermCommandsWsl,
    setWasActive,
} from "./emain-activity";
import { createBuilderWindow, getAllBuilderWindows, getBuilderWindowByWebContentsId } from "./emain-builder";
import { emainText, setEmainAppLanguageFromConfig } from "./emain-i18n";
import { callWithOriginalXdgCurrentDesktopAsync, unamePlatform } from "./emain-platform";
import { getTermoveTabViewByWebContentsId } from "./emain-tabview";
import { registerCodexPanel } from "./codex-panel";
import { registerDesktopDiagnostics } from "./desktop-diagnostics";
import { registerRemoteTools } from "./remote-tools";
import { registerSessionWatches } from "./session-watches";
import { handleCtrlShiftState, isSafeExternalUrl } from "./emain-util";
import { getTermoveVersion } from "./emain-wavesrv";
import { createNewTermoveWindow, getTermoveWindowByWebContentsId, getTermoveWindowById } from "./emain-window";
import { ElectronWshClient } from "./emain-wsh";

const electronApp = electron.app;

let webviewFocusId: number = null;
let webviewKeys: string[] = [];

export function openBuilderWindow(appId?: string) {
    const normalizedAppId = appId || "";
    const existingBuilderWindows = getAllBuilderWindows();
    const existingWindow = existingBuilderWindows.find((win) => win.builderAppId === normalizedAppId);
    if (existingWindow) {
        existingWindow.focus();
        return;
    }
    fireAndForget(() => createBuilderWindow(normalizedAppId));
}

type UrlInSessionResult = {
    stream: Readable;
    mimeType: string;
    fileName: string;
};

function getSingleHeaderVal(headers: Record<string, string | string[]>, key: string): string {
    const val = headers[key];
    if (val == null) {
        return null;
    }
    if (Array.isArray(val)) {
        return val[0];
    }
    return val;
}

function cleanMimeType(mimeType: string): string {
    if (mimeType == null) {
        return null;
    }
    const parts = mimeType.split(";");
    return parts[0].trim();
}

function getFileNameFromUrl(url: string): string {
    try {
        const pathname = new URL(url).pathname;
        const filename = pathname.substring(pathname.lastIndexOf("/") + 1);
        return filename;
    } catch (e) {
        return null;
    }
}

function getUrlInSession(session: Electron.Session, url: string): Promise<UrlInSessionResult> {
    return new Promise((resolve, reject) => {
        if (url.startsWith("data:")) {
            try {
                const parsed = parseDataUrl(url);
                const buffer = Buffer.from(parsed.buffer);
                const readable = Readable.from(buffer);
                resolve({ stream: readable, mimeType: parsed.mimeType, fileName: "image" });
            } catch (err) {
                return reject(err);
            }
            return;
        }
        const request = electron.net.request({
            url,
            method: "GET",
            session,
        });
        const readable = new Readable({
            read() {},
        });
        request.on("response", (response) => {
            const statusCode = response.statusCode;
            if (statusCode < 200 || statusCode >= 300) {
                readable.destroy();
                request.abort();
                reject(new Error(`HTTP request failed with status ${statusCode}: ${response.statusMessage || ""}`));
                return;
            }

            const mimeType = cleanMimeType(getSingleHeaderVal(response.headers, "content-type"));
            const fileName = getFileNameFromUrl(url) || "image";
            response.on("data", (chunk) => {
                readable.push(chunk);
            });
            response.on("end", () => {
                readable.push(null);
                resolve({ stream: readable, mimeType, fileName });
            });
            response.on("error", (err) => {
                readable.destroy(err);
                reject(err);
            });
        });
        request.on("error", (err) => {
            readable.destroy(err);
            reject(err);
        });
        request.end();
    });
}

function saveImageFileWithNativeDialog(
    sender: electron.WebContents,
    defaultFileName: string,
    mimeType: string,
    readStream: Readable
) {
    if (defaultFileName == null || defaultFileName == "") {
        defaultFileName = "image";
    }
    const ww = electron.BrowserWindow.fromWebContents(sender);
    if (ww == null) {
        readStream.destroy();
        return;
    }
    const mimeToExtension: { [key: string]: string } = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/gif": "gif",
        "image/webp": "webp",
        "image/bmp": "bmp",
        "image/tiff": "tiff",
        "image/heic": "heic",
        "image/svg+xml": "svg",
    };
    function addExtensionIfNeeded(fileName: string, mimeType: string): string {
        const extension = mimeToExtension[mimeType];
        if (!path.extname(fileName) && extension) {
            return `${fileName}.${extension}`;
        }
        return fileName;
    }
    defaultFileName = addExtensionIfNeeded(defaultFileName, mimeType);
    electron.dialog
        .showSaveDialog(ww, {
            title: emainText("Save Image", "保存图片"),
            defaultPath: defaultFileName,
            filters: [
                {
                    name: emainText("Images", "图片"),
                    extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tiff", "heic"],
                },
            ],
        })
        .then((file) => {
            if (file.canceled) {
                readStream.destroy();
                return;
            }
            const writeStream = fs.createWriteStream(file.filePath);
            readStream.pipe(writeStream);
            writeStream.on("finish", () => {
                console.log("saved file", file.filePath);
            });
            writeStream.on("error", (err) => {
                console.log("error saving file (writeStream)", err);
                readStream.destroy();
            });
            readStream.on("error", (err) => {
                console.error("error saving file (readStream)", err);
                writeStream.destroy();
            });
        })
        .catch((err) => {
            console.log("error trying to save file", err);
        });
}

export function initIpcHandlers() {
    registerCodexPanel();
    registerDesktopDiagnostics();
    registerRemoteTools();
    registerSessionWatches();
    electron.ipcMain.handle("test-saved-model", async (event, id: string, expectedEndpoint: string) => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame)
            throw new Error(emainText("Open model settings in a workspace.", "请在工作区中打开模型设置。"));
        const fullCfg = await RpcApi.GetFullConfigCommand(ElectronWshClient);
        setEmainAppLanguageFromConfig(fullCfg);
        const mode = fullCfg.waveai?.[id];
        if (!mode || !expectedEndpoint || mode["ai:endpoint"] !== expectedEndpoint || mode["ai:provider"] === "wave")
            return emainText(
                "Save the model and check the selected endpoint before testing.",
                "请先保存模型并检查所选接口地址，再进行测试。",
                fullCfg
            );
        const url = new URL(expectedEndpoint);
        if (
            url.username ||
            url.password ||
            url.search ||
            url.hash ||
            (url.protocol !== "https:" &&
                !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
        )
            return emainText(
                "Use HTTPS or a loopback HTTP endpoint.",
                "请使用 HTTPS 地址，或本机回环 HTTP 地址。",
                fullCfg
            );
        if (!/\/(chat\/completions|responses)\/?$/.test(url.pathname))
            return emainText(
                "This endpoint does not advertise an OpenAI-compatible model list.",
                "此接口地址未提供兼容 OpenAI 的模型列表。",
                fullCfg
            );
        url.pathname = url.pathname.replace(/\/(chat\/completions|responses)\/?$/, "/models");
        let token = mode["ai:apitoken"];
        const name = mode["ai:apitokensecretname"];
        if (!token && name) {
            token = (await RpcApi.GetSecretsCommand(ElectronWshClient, [name]))[name];
            if (!token)
                return emainText(
                    "The selected credential is missing. Open Secrets to add it.",
                    "未找到所选凭据，请在「凭据」页中添加。",
                    fullCfg
                );
        }
        try {
            const response = await electron.net.fetch(url.href, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                redirect: "error",
                credentials: "omit",
                cache: "no-store",
                signal: AbortSignal.timeout(8000),
            });
            if (!response.ok)
                return emainText(
                    `The provider returned HTTP ${response.status} for its model list.`,
                    `服务商的模型列表接口返回了 HTTP ${response.status}。`,
                    fullCfg
                );
            const body = await response.json();
            return Array.isArray(body.data) && body.data.some((m) => m.id === mode["ai:model"])
                ? emainText("Connected. The provider lists this model.", "连接成功，服务商已列出此模型。", fullCfg)
                : emainText(
                      "Connected, but this model ID was not listed.",
                      "已连通接口，但模型列表中未包含该模型 ID。",
                      fullCfg
                  );
        } catch {
            return emainText(
                "Model list unavailable. Check the URL, certificate and local server.",
                "无法获取模型列表，请检查接口地址、证书或本地服务状态。",
                fullCfg
            );
        }
    });
const approvedDownloadPaths = new Set<string>();

const DangerousNativeOpenExtensions = new Set([
    ".exe",
    ".msi",
    ".bat",
    ".cmd",
    ".ps1",
    ".vbs",
    ".vbe",
    ".js",
    ".jse",
    ".wsf",
    ".wsh",
    ".scr",
    ".hta",
    ".com",
    ".lnk",
    ".url",
    ".app",
    ".command",
]);

const AllowedEnvPrefixes = ["TERMOVE_", "WAVETERM_", "WAVE_", "WCLOUD_"];
const AllowedEnvKeys = new Set(["NODE_ENV"]);

function isTrustedMainFrame(event: electron.IpcMainEvent | electron.IpcMainInvokeEvent): boolean {
    if (!event?.sender || event.sender.isDestroyed() || event.sender.getType() === "webview") {
        return false;
    }
    if (event.senderFrame !== event.sender.mainFrame) {
        return false;
    }
    return (
        getTermoveTabViewByWebContentsId(event.sender.id) != null ||
        getBuilderWindowByWebContentsId(event.sender.id) != null
    );
}

function isAllowedEnvVarName(varName: unknown): varName is string {
    if (typeof varName !== "string" || !varName) {
        return false;
    }
    if (AllowedEnvKeys.has(varName)) {
        return true;
    }
    return AllowedEnvPrefixes.some((prefix) => varName.startsWith(prefix));
}

function expandLeadingHomePath(rawPath: string): string {
    if (rawPath === "~") {
        return electronApp.getPath("home");
    }
    if (rawPath.startsWith("~/") || rawPath.startsWith("~\\")) {
        return path.join(electronApp.getPath("home"), rawPath.slice(2));
    }
    return rawPath;
}

    electron.ipcMain.on("open-external", (event, url) => {
        if (!isTrustedMainFrame(event)) {
            return;
        }
        if (url && typeof url === "string" && isSafeExternalUrl(url)) {
            fireAndForget(() =>
                callWithOriginalXdgCurrentDesktopAsync(() =>
                    electron.shell.openExternal(url).catch((err) => {
                        console.error(`Failed to open URL ${url}:`, err);
                    })
                )
            );
        } else {
            console.error("Invalid or disallowed URL received in open-external event:", url);
        }
    });

    electron.ipcMain.on("webview-image-contextmenu", (event: electron.IpcMainEvent, payload: { src: string }) => {
        const menu = new electron.Menu();
        const win = getTermoveWindowByWebContentsId(event.sender.hostWebContents?.id);
        if (win == null) {
            return;
        }
        menu.append(
            new electron.MenuItem({
                label: emainText("Save Image", "保存图片"),
                click: () => {
                    const resultP = getUrlInSession(event.sender.session, payload.src);
                    resultP
                        .then((result) => {
                            saveImageFileWithNativeDialog(
                                event.sender.hostWebContents,
                                result.fileName,
                                result.mimeType,
                                result.stream
                            );
                        })
                        .catch((e) => {
                            console.log("error getting image", e);
                        });
                },
            })
        );
        menu.popup();
    });

    electron.ipcMain.on("webview-mouse-navigate", (event: electron.IpcMainEvent, direction: string) => {
        if (direction === "back") {
            event.sender.navigationHistory.goBack();
        } else if (direction === "forward") {
            event.sender.navigationHistory.goForward();
        }
    });

    electron.ipcMain.on("download", (event, payload) => {
        if (!isTrustedMainFrame(event) || typeof payload?.filePath !== "string" || !payload.filePath) {
            return;
        }
        const baseName = encodeURIComponent(path.basename(payload.filePath));
        const streamingUrl =
            getWebServerEndpoint() + "/wave/stream-file/" + baseName + "?path=" + encodeURIComponent(payload.filePath);
        event.sender.downloadURL(streamingUrl);
    });

    electron.ipcMain.handle("verify-personal-openai-key", async (event, key: string, model: string) => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame) {
            return emainText("Open AI settings in your Termove workspace.", "请在 Termove 工作区中打开 AI 设置。");
        }
        if (typeof key !== "string" || !key || key.length > 4096 || /\s/.test(key)) {
            return emainText("Enter a valid OpenAI API key.", "请输入有效的 OpenAI API 密钥。");
        }
        if (typeof model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/.test(model))
            return emainText("Choose a valid OpenAI model in Settings.", "请在设置中选择有效的 OpenAI 模型。");
        try {
            const response = await electron.net.fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, {
                headers: { Authorization: `Bearer ${key}` },
                redirect: "error",
                credentials: "omit",
                cache: "no-store",
                signal: AbortSignal.timeout(10000),
            });
            if (response.status === 401)
                return emainText("OpenAI rejected this key. Check it and try again.", "OpenAI 拒绝了此密钥，请核对后重试。");
            if (response.status === 403 || response.status === 404)
                return emainText(
                    `This key cannot look up ${model}. Check its model access and permissions.`,
                    `此密钥无法访问模型 ${model}，请检查模型访问权限。`
                );
            if (response.status === 429)
                return emainText("OpenAI is rate limiting requests. Try again later.", "OpenAI 请求频率受限，请稍后重试。");
            if (response.ok && (await response.json()).id === model) return null;
        } catch {
            return emainText("Could not reach OpenAI. Check your network and try again.", "无法连接 OpenAI，请检查网络后重试。");
        }
        return emainText(
            `OpenAI could not verify access to ${model}. Try again later.`,
            `OpenAI 暂时无法验证对 ${model} 的访问权限，请稍后重试。`
        );
    });

    electron.ipcMain.handle("show-save-file-dialog", async (event, defaultPath: string) => {
        if (!isTrustedMainFrame(event)) {
            return null;
        }
        const ww = electron.BrowserWindow.fromWebContents(event.sender);
        if (ww == null) {
            return null;
        }
        const result = await electron.dialog.showSaveDialog(ww, {
            title: emainText("Save File", "保存文件"),
            defaultPath: path.basename(defaultPath || "download"),
        });
        if (result.canceled || !result.filePath) {
            return null;
        }
        approvedDownloadPaths.add(path.resolve(result.filePath));
        return result.filePath;
    });

    electron.ipcMain.handle("write-local-file-chunk", async (event, data: LocalFileChunkData) => {
        if (!isTrustedMainFrame(event)) {
            throw new Error("unauthorized ipc sender");
        }
        if (data?.path == null || data.path === "") {
            throw new Error("file path is required");
        }
        const resolvedPath = path.resolve(data.path);
        if (!approvedDownloadPaths.has(resolvedPath)) {
            throw new Error("file path was not approved by save dialog");
        }
        const offset = data.offset ?? 0;
        const buffer = Buffer.from(data.data64 ?? "", "base64");
        await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
        const handle = await fs.promises.open(resolvedPath, data.truncate ? "w" : "r+");
        try {
            await handle.write(buffer, 0, buffer.length, offset);
        } finally {
            await handle.close();
        }
    });

    electron.ipcMain.handle("delete-local-path", async (event, filePath: string) => {
        if (!isTrustedMainFrame(event)) {
            return;
        }
        if (filePath == null || filePath === "") {
            return;
        }
        const resolvedPath = path.resolve(filePath);
        if (!approvedDownloadPaths.has(resolvedPath)) {
            return;
        }
        await fs.promises.rm(resolvedPath, { force: true });
    });

    electron.ipcMain.on("sync-active-transfers", (event, state: ActiveTransfersSyncState) => {
        if (!isTrustedMainFrame(event)) {
            return;
        }
        const tabView = getTermoveTabViewByWebContentsId(event.sender.id);
        if (!tabView) {
            return;
        }
        const isApprovedPath = (p: unknown): p is string =>
            typeof p === "string" && p.length > 0 && approvedDownloadPaths.has(path.resolve(p));
        tabView.activeTransferCount = Math.max(0, Number(state?.count) || 0);
        tabView.activeDownloadPaths = new Set(
            Array.isArray(state?.localDownloadPaths)
                ? state.localDownloadPaths.filter(isApprovedPath).map((p) => path.resolve(p))
                : []
        );
        tabView.activeTabDownloadPaths.clear();
        if (state?.tabDownloadPaths && typeof state.tabDownloadPaths === "object") {
            for (const [tabId, paths] of Object.entries(state.tabDownloadPaths)) {
                if (tabId && Array.isArray(paths)) {
                    tabView.activeTabDownloadPaths.set(
                        tabId,
                        paths.filter(isApprovedPath).map((p) => path.resolve(p))
                    );
                }
            }
        }
    });

    electron.ipcMain.on("get-cursor-point", (event) => {
        const tabView = getTermoveTabViewByWebContentsId(event.sender.id);
        if (tabView == null) {
            event.returnValue = null;
            return;
        }
        const screenPoint = electron.screen.getCursorScreenPoint();
        const windowRect = tabView.getBounds();
        const retVal: Electron.Point = {
            x: screenPoint.x - windowRect.x,
            y: screenPoint.y - windowRect.y,
        };
        event.returnValue = retVal;
    });

    electron.ipcMain.handle("choose-git-folder", async (event) => {
        const tab = getTermoveTabViewByWebContentsId(event.sender.id);
        if (!tab || event.senderFrame !== event.sender.mainFrame) return "";
        const parent = getTermoveWindowById(tab.waveWindowId);
        if (!parent) return "";
        const result = await electron.dialog.showOpenDialog(parent, { properties: ["openDirectory"] });
        return result.canceled ? "" : result.filePaths[0];
    });

    electron.ipcMain.handle("capture-screenshot", async (event, rect) => {
        if (!isTrustedMainFrame(event)) {
            throw new Error("unauthorized ipc sender");
        }
        const tabView = getTermoveTabViewByWebContentsId(event.sender.id);
        if (!tabView) {
            throw new Error("No tab view found for the given webContents id");
        }
        const image = await tabView.webContents.capturePage(rect);
        const base64String = image.toPNG().toString("base64");
        return `data:image/png;base64,${base64String}`;
    });

    electron.ipcMain.on("get-env", (event, varName) => {
        if (!isTrustedMainFrame(event) || !isAllowedEnvVarName(varName)) {
            event.returnValue = null;
            return;
        }
        event.returnValue = process.env[varName] ?? null;
    });

    electron.ipcMain.on("get-about-modal-details", (event) => {
        event.returnValue = getTermoveVersion() as AboutModalDetails;
    });

    electron.ipcMain.on("get-zoom-factor", (event) => {
        event.returnValue = event.sender.getZoomFactor();
    });

    const hasBeforeInputRegisteredMap = new Map<number, boolean>();

    electron.ipcMain.on("webview-focus", (event: Electron.IpcMainEvent, focusedId: number) => {
        webviewFocusId = focusedId;
        console.log("webview-focus", focusedId);
        if (focusedId == null) {
            return;
        }
        const parentWc = event.sender;
        const webviewWc = electron.webContents.fromId(focusedId);
        if (webviewWc == null) {
            webviewFocusId = null;
            return;
        }
        if (!hasBeforeInputRegisteredMap.get(focusedId)) {
            hasBeforeInputRegisteredMap.set(focusedId, true);
            webviewWc.on("before-input-event", (e, input) => {
                let waveEvent = keyutil.adaptFromElectronKeyEvent(input);
                handleCtrlShiftState(parentWc, waveEvent);
                if (webviewFocusId != focusedId) {
                    return;
                }
                if (input.type != "keyDown") {
                    return;
                }
                for (let keyDesc of webviewKeys) {
                    if (keyutil.checkKeyPressed(waveEvent, keyDesc)) {
                        e.preventDefault();
                        parentWc.send("reinject-key", waveEvent);
                        console.log("webview reinject-key", keyDesc);
                        return;
                    }
                }
            });
            webviewWc.on("destroyed", () => {
                hasBeforeInputRegisteredMap.delete(focusedId);
            });
        }
    });

    electron.ipcMain.on("register-global-webview-keys", (event, keys: string[]) => {
        webviewKeys = keys ?? [];
    });

    electron.ipcMain.on("set-keyboard-chord-mode", (event) => {
        event.returnValue = null;
        const tabView = getTermoveTabViewByWebContentsId(event.sender.id);
        tabView?.setKeyboardChordMode(true);
    });

    electron.ipcMain.handle("set-is-active", () => {
        setWasActive(true);
    });

    const fac = new FastAverageColor();
    electron.ipcMain.on("update-window-controls-overlay", async (event, rect: Dimensions) => {
        if (unamePlatform === "darwin") return;
        try {
            const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
            if (fullConfig?.settings?.["window:nativetitlebar"] && unamePlatform !== "win32") return;

            const zoomFactor = event.sender.getZoomFactor();
            const electronRect: Electron.Rectangle = {
                x: rect.left * zoomFactor,
                y: rect.top * zoomFactor,
                height: rect.height * zoomFactor,
                width: rect.width * zoomFactor,
            };
            const overlay = await event.sender.capturePage(electronRect);
            const overlayBuffer = overlay.toPNG();
            const png = PNG.sync.read(overlayBuffer);
            const color = fac.prepareResult(fac.getColorFromArray4(png.data));
            const ww = getTermoveWindowByWebContentsId(event.sender.id);
            if (ww == null) return;
            ww.setTitleBarOverlay({
                color: unamePlatform === "linux" ? color.rgba : "#00000000",
                symbolColor: color.isDark ? "white" : "black",
            });
        } catch (e) {
            console.error("Error updating window controls overlay:", e);
        }
    });

    electron.ipcMain.on("quicklook", (event, filePath: string) => {
        if (!isTrustedMainFrame(event) || typeof filePath !== "string" || !filePath) return;
        if (unamePlatform !== "darwin") return;
        child_process.execFile("/usr/bin/qlmanage", ["-p", filePath], (error, stdout, stderr) => {
            if (error) {
                console.error(`Error opening Quick Look: ${error}`);
            }
        });
    });

    electron.ipcMain.handle("clear-webview-storage", async (event, webContentsId: number) => {
        if (!isTrustedMainFrame(event)) {
            throw new Error("unauthorized ipc sender");
        }
        try {
            const wc = electron.webContents.fromId(webContentsId);
            if (
                wc &&
                !wc.isDestroyed() &&
                wc.getType() === "webview" &&
                wc.hostWebContents?.id === event.sender.id &&
                wc.session &&
                wc.session !== electron.session.defaultSession
            ) {
                await wc.session.clearStorageData();
                console.log("Cleared cookies and storage for webContentsId:", webContentsId);
            }
        } catch (e) {
            console.error("Failed to clear cookies and storage:", e);
            throw e;
        }
    });

    electron.ipcMain.on("open-native-path", (event, filePath: string) => {
        if (!isTrustedMainFrame(event) || typeof filePath !== "string" || !filePath.trim()) {
            return;
        }
        const trimmed = filePath.trim();
        if (/^(\\\\|\/\/)/.test(trimmed)) {
            console.error("Blocked UNC network path in open-native-path:", trimmed);
            return;
        }
        const resolvedPath = path.resolve(expandLeadingHomePath(trimmed));
        console.log("open-native-path", resolvedPath);
        const ext = path.extname(resolvedPath).toLowerCase();
        if (DangerousNativeOpenExtensions.has(ext)) {
            electron.shell.showItemInFolder(resolvedPath);
            return;
        }
        fireAndForget(() =>
            callWithOriginalXdgCurrentDesktopAsync(() =>
                electron.shell.openPath(resolvedPath).then((excuse) => {
                    if (excuse) console.error(`Failed to open ${resolvedPath} in native application: ${excuse}`);
                })
            )
        );
    });

    electron.ipcMain.on("set-window-init-status", (event, status: "ready" | "wave-ready") => {
        const tabView = getTermoveTabViewByWebContentsId(event.sender.id);
        if (tabView != null && tabView.initResolve != null) {
            if (status === "ready") {
                tabView.initResolve();
                if (tabView.savedInitOpts) {
                    console.log("savedInitOpts calling wave-init", tabView.waveTabId);
                    tabView.webContents.send("wave-init", tabView.savedInitOpts);
                }
            } else if (status === "wave-ready") {
                tabView.waveReadyResolve();
            }
            return;
        }

        const builderWindow = getBuilderWindowByWebContentsId(event.sender.id);
        if (builderWindow != null) {
            if (status === "ready") {
                if (builderWindow.savedInitOpts) {
                    console.log("savedInitOpts calling builder-init", builderWindow.savedInitOpts.builderId);
                    builderWindow.webContents.send("builder-init", builderWindow.savedInitOpts);
                }
            }
            return;
        }

        console.log("set-window-init-status: no window found for webContentsId", event.sender.id);
    });

    electron.ipcMain.on("fe-log", (event, logStr: string) => {
        console.log("fe-log", logStr);
    });

    electron.ipcMain.on(
        "increment-term-commands",
        (event, opts?: { isRemote?: boolean; isWsl?: boolean; isDurable?: boolean }) => {
            incrementTermCommandsRun();
            if (opts?.isRemote) {
                incrementTermCommandsRemote();
            }
            if (opts?.isWsl) {
                incrementTermCommandsWsl();
            }
            if (opts?.isDurable) {
                incrementTermCommandsDurable();
            }
        }
    );

    electron.ipcMain.on("native-paste", (event) => {
        event.sender.paste();
    });

    electron.ipcMain.on("open-builder", (event, appId?: string) => {
        openBuilderWindow(appId);
    });

    electron.ipcMain.on("set-builder-window-appid", (event, appId: string) => {
        const bw = getBuilderWindowByWebContentsId(event.sender.id);
        if (bw == null) {
            return;
        }
        bw.builderAppId = appId;
        console.log("set-builder-window-appid", bw.builderId, appId);
    });

    electron.ipcMain.on("open-new-window", () => fireAndForget(createNewTermoveWindow));

    electron.ipcMain.on("close-builder-window", async (event) => {
        const bw = getBuilderWindowByWebContentsId(event.sender.id);
        if (bw == null) {
            return;
        }
        const builderId = bw.builderId;
        if (builderId) {
            try {
                await RpcApi.SetRTInfoCommand(ElectronWshClient, {
                    oref: `builder:${builderId}`,
                    data: {} as ObjRTInfo,
                    delete: true,
                });
            } catch (e) {
                console.error("Error deleting builder rtinfo:", e);
            }
        }
        const wc = bw.webContents;
        if (wc.isDevToolsOpened()) {
            wc.closeDevTools();
        }
        for (const guest of electron.webContents.getAllWebContents()) {
            if (guest.getType() === "webview" && guest.hostWebContents?.id === wc.id) {
                if (guest.isDevToolsOpened()) {
                    guest.closeDevTools();
                }
            }
        }
        bw.destroy();
    });

    electron.ipcMain.on("do-refresh", (event) => {
        event.sender.reloadIgnoringCache();
    });

    electron.ipcMain.handle("save-text-file", async (event, fileName: string, content: string) => {
        const ww = electron.BrowserWindow.fromWebContents(event.sender);
        if (ww == null) {
            return false;
        }
        const result = await electron.dialog.showSaveDialog(ww, {
            title: emainText("Save Scrollback", "保存终端回滚记录"),
            defaultPath: fileName || "session.log",
            filters: [{ name: emainText("Text Files", "文本文件"), extensions: ["txt", "log"] }],
        });
        if (result.canceled || !result.filePath) {
            return false;
        }
        try {
            await fs.promises.writeFile(result.filePath, content, "utf-8");
            console.log("saved scrollback to", result.filePath);
            return true;
        } catch (err) {
            console.error("error saving scrollback file", err);
            return false;
        }
    });
}
