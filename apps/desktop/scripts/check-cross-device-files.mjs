// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const ScriptPath = fileURLToPath(import.meta.url);
const DesktopDir = path.resolve(path.dirname(ScriptPath), "..");

function parseCliArgs(argv) {
    let screenshotDir = "";
    let prefix = process.platform === "win32" ? "win" : process.platform === "darwin" ? "mac" : "linux";
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--screenshots" && argv[i + 1]) {
            screenshotDir = path.resolve(argv[++i]);
        } else if (argv[i] === "--prefix" && argv[i + 1]) {
            prefix = argv[++i];
        }
    }
    return { screenshotDir, prefix };
}

function buildElectronMainScript() {
    return `"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");

const baseUrl = process.env.TERMOVE_CHECK_PREVIEW_URL;
const reportUrl = process.env.TERMOVE_CHECK_REPORT_URL;
const screenshotDir = process.env.TERMOVE_CHECK_SCREENSHOT_DIR || "";
const screenshotPrefix = process.env.TERMOVE_CHECK_SCREENSHOT_PREFIX || "desktop";

async function postReport(payload) {
    await fetch(reportUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
    });
}

async function saveShot(win, fileName) {
    if (!screenshotDir) return null;
    await fs.mkdir(screenshotDir, { recursive: true });
    await win.webContents.executeJavaScript(\`
        (async () => {
            const scroller = document.querySelector(".overflow-y-auto");
            if (scroller) scroller.scrollTop = 0;
            window.scrollTo(0, 0);
            if (document.fonts && document.fonts.ready) {
                await document.fonts.ready;
            }
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        })();
    \`);
    win.webContents.invalidate();
    await new Promise((r) => setTimeout(r, 250));
    const img = await win.webContents.capturePage();
    const outPath = path.join(screenshotDir, fileName);
    await fs.writeFile(outPath, img.toPNG());
    return outPath;
}

async function checkNarrowFilesSidebar(win, workspace = false) {
    const layout = workspace ? "mode=workspace&width=940" : "mode=files&width=280";
    const label = workspace ? "workspace-320px-zh" : "narrow-files-280px-zh";
    await win.loadURL(baseUrl + "/?preview=crossdevicefiles&lang=zh&height=620&" + layout);
    const res = await win.webContents.executeJavaScript(\`
        (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                const pane = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
                const buttons = pane ? Array.from(pane.querySelectorAll("button")) : [];
                const hasDriveC = buttons.some((b) => b.textContent.trim() === "C:");
                const hasReadme = pane && pane.textContent.includes("README.md");
                if (pane && hasDriveC && hasReadme) break;
                await sleep(60);
            }
            const fail = (msg) => ({ ok: false, error: "[" + \${JSON.stringify(label)} + "] " + msg });
            const bc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
            if (!bc) return fail("Missing Files .block-content");
            const bcRect = bc.getBoundingClientRect();
            if (bcRect.width < 250 || bcRect.height < 520) {
                return fail("Files .block-content collapsed to " + Math.round(bcRect.width) + "x" + Math.round(bcRect.height));
            }
            const dirRoot = bc.querySelector(".dir-table-container");
            if (!dirRoot) return fail("Missing .dir-table-container inside Files block (blocked by overlay or blank)");
            const drRect = dirRoot.getBoundingClientRect();
            if (drRect.width < bcRect.width - 16 || drRect.height < bcRect.height - 16) {
                return fail(".dir-table-container did not fill block-content: " + Math.round(drRect.width) + "x" + Math.round(drRect.height));
            }
            await document.fonts.ready;
            const toolbar = dirRoot.querySelector(".dir-toolbar");
            const drives = Array.from(toolbar.querySelectorAll(".dir-drives button"));
            const upload = toolbar.querySelector(".fa-upload")?.closest("button");
            const eye = toolbar.querySelector(".fa-eye, .fa-eye-slash")?.closest("button");
            const path = toolbar.querySelector(".dir-path");
            const filterInput = toolbar.querySelector("input[type='search']");
            if (drives.map(b => b.textContent).join() !== "C:,D:,G:") return fail("Missing Windows drives");
            if (!filterInput || filterInput.getBoundingClientRect().width < 60) {
                return fail("Missing or collapsed directory filter input");
            }
            const controls = [toolbar.querySelector(".fa-arrow-up")?.parentElement,
                toolbar.querySelector(".fa-house")?.parentElement, ...drives, path, filterInput, upload, eye];
            const bar = toolbar.getBoundingClientRect();
            let right = bar.left;
            for (const control of controls) {
                if (!control) return fail("Missing toolbar control");
                const rect = control.getBoundingClientRect();
                if (rect.width < 20 || rect.left < right || rect.right > bar.right ||
                    Math.abs(rect.top + rect.height / 2 - (bar.top + bar.height / 2)) > 1) {
                    return fail("Toolbar control out of line or overlapping: " + control.outerHTML.slice(0, 120));
                }
                right = rect.right;
            }
            const compact = path.querySelector("[popovertarget]");
            if (!compact || !path.title.endsWith("Termove")) return fail("Missing compact path");
            compact.click();
            const popup = path.querySelector(":popover-open");
            if (!popup || !popup.textContent.includes(path.title) || popup.querySelectorAll("button").length !== 3) {
                return fail("Full path or clickable ancestors missing");
            }
            const popupRect = popup.getBoundingClientRect();
            const trigger = compact.getBoundingClientRect();
            const center = (trigger.left + trigger.right) / 2;
            if (getComputedStyle(popup).backgroundColor === "rgba(0, 0, 0, 0)" ||
                popupRect.left < bar.left || popupRect.right > bar.right ||
                center < popupRect.left || center > popupRect.right ||
                popupRect.top < bar.bottom || popupRect.top > bar.bottom + 8 || popup.scrollWidth > popup.clientWidth) {
                return fail("Expected readable path below trigger: " + JSON.stringify({ bar, trigger, popupRect }));
            }
            popup.hidePopover();
            let pickerRequested = false;
            dirRoot.querySelector("input[type=file]").addEventListener("click", (event) => {
                event.preventDefault();
                pickerRequested = true;
            }, { once: true });
            upload.click();
            if (!pickerRequested) return fail("Upload did not request a file picker");
            const initialTitle = eye.title;
            eye.click();
            await sleep(50);
            if (eye.title === initialTitle) return fail("Dotfiles toggle did not change");
            eye.click();

            drives[1].click();
            const dDeadline = Date.now() + 8000;
            while (Date.now() < dDeadline) {
                if (bc.textContent.includes("ai-datasets")) break;
                await sleep(50);
            }
            if (!bc.textContent.includes("ai-datasets")) {
                return fail("Clicking D: drive pill did not switch directory listing to D:/");
            }
            return {
                ok: true,
                label: \${JSON.stringify(label)},
                width: Math.round(drRect.width),
                height: Math.round(drRect.height),
            };
        })();
    \`);
    if (!res || !res.ok) {
        throw new Error((res && res.error) || "Narrow Files sidebar check failed");
    }
    return res;
}

async function checkWorkspaceAndOpenFiles(win, lang) {
    await win.loadURL(baseUrl + "/?preview=crossdevicefiles&mode=workspace&lang=" + lang + "&width=1180&height=640");
    const beforeClick = await win.webContents.executeJavaScript(\`
        (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                const filesBc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
                const sessBc = document.querySelector("[data-testid='crossdevicefiles-sessions-pane'] .block-content");
                const hasReadme = filesBc && filesBc.textContent.includes("README.md");
                const hasWinHost = sessBc && sessBc.textContent.includes("Alienware Win11");
                if (hasReadme && hasWinHost) break;
                await sleep(60);
            }
            const fail = (msg) => ({ ok: false, error: "[workspace-" + \${JSON.stringify(lang)} + "] " + msg });
            const filesBc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
            const sessBc = document.querySelector("[data-testid='crossdevicefiles-sessions-pane'] .block-content");
            if (!filesBc || !sessBc) return fail("Missing files or sessions block-content");
            const fRect = filesBc.getBoundingClientRect();
            const sRect = sessBc.getBoundingClientRect();
            if (fRect.width < 340 || fRect.height < 540) {
                return fail("Left Files pane collapsed: " + Math.round(fRect.width) + "x" + Math.round(fRect.height));
            }
            if (sRect.width < 680 || sRect.height < 540) {
                return fail("Right Sessions pane collapsed: " + Math.round(sRect.width) + "x" + Math.round(sRect.height));
            }

            // Select Alienware Win11 in Cross-device sessions <select> and connect
            const connSelect = Array.from(sessBc.querySelectorAll("select"))
                .find((sel) => Array.from(sel.options).some((opt) => opt.value === "termove-session-win11"));
            if (connSelect) {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
                if (setter) {
                    setter.call(connSelect, "termove-session-win11");
                } else {
                    connSelect.value = "termove-session-win11";
                }
                connSelect.dispatchEvent(new Event("change", { bubbles: true }));
                await sleep(80);
            }
            const connectBtn = Array.from(sessBc.querySelectorAll("button"))
                .find((b) => /Connect and list sessions|连接并查看会话/.test(b.textContent.trim()));
            if (connectBtn && !sessBc.textContent.includes("dataset-benchmark")) {
                connectBtn.click();
            }
            const sessDeadline = Date.now() + 8000;
            while (Date.now() < sessDeadline) {
                if (sessBc.textContent.includes("dataset-benchmark")) break;
                await sleep(60);
            }
            if (!sessBc.textContent.includes("dataset-benchmark")) {
                return fail("Cross-device sessions did not render connected host tasks");
            }
            const openFilesBtns = Array.from(sessBc.querySelectorAll("button"))
                .filter((b) => /Open files|打开文件/.test(b.textContent));
            if (openFilesBtns.length < 3) {
                return fail("Expected host + 2 session 'Open files / 打开文件' buttons, found " + openFilesBtns.length);
            }
            const expectedLangWord = \${JSON.stringify(lang)} === "zh" ? "打开文件" : "Open files";
            if (!openFilesBtns.some((b) => b.textContent.includes(expectedLangWord))) {
                return fail("Expected localized button text '" + expectedLangWord + "'");
            }
            // Scroll the connected session tasks card into view inside the sessions pane for clear visual inspection
            const taskBtn = openFilesBtns[openFilesBtns.length - 1];
            taskBtn.scrollIntoView({ block: "nearest" });
            return {
                ok: true,
                filesWidth: Math.round(fRect.width),
                sessionsWidth: Math.round(sRect.width),
                openFilesButtons: openFilesBtns.length,
            };
        })();
    \`);
    if (!beforeClick || !beforeClick.ok) {
        throw new Error((beforeClick && beforeClick.error) || "Workspace check failed");
    }

    let shotPath = null;
    if (lang === "zh") {
        await new Promise((r) => setTimeout(r, 150));
        shotPath = await saveShot(win, "2026-12-13-03-" + screenshotPrefix + "-files-workspace-zh.png");
    }

    // Now click "Open files / 打开文件" on the second session (D:/ai-datasets/eval) and verify left Files switches in-place!
    const afterClick = await win.webContents.executeJavaScript(\`
        (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const sessBc = document.querySelector("[data-testid='crossdevicefiles-sessions-pane'] .block-content");
            const filesBc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
            const openFilesBtns = Array.from(sessBc.querySelectorAll("button"))
                .filter((b) => /Open files|打开文件/.test(b.textContent));
            const targetBtn = openFilesBtns[openFilesBtns.length - 1];
            targetBtn.click();
            const deadline = Date.now() + 8000;
            while (Date.now() < deadline) {
                if (filesBc.textContent.includes("eval-report.md")) break;
                await sleep(60);
            }
            if (!filesBc.textContent.includes("eval-report.md")) {
                return { ok: false, error: "Clicking session 'Open files' did not navigate left Files pane to D:/ai-datasets/eval" };
            }
            return { ok: true };
        })();
    \`);
    if (!afterClick || !afterClick.ok) {
        throw new Error((afterClick && afterClick.error) || "Session Open files navigation failed");
    }

    return {
        label: "workspace-1180px-" + lang,
        filesWidth: beforeClick.filesWidth,
        sessionsWidth: beforeClick.sessionsWidth,
        screenshot: shotPath,
    };
}

async function checkMarkdownAndUnsupportedPreview(win) {
    await win.loadURL(
        baseUrl +
            "/?preview=crossdevicefiles&mode=files&lang=en&width=880&height=600&file=" +
            encodeURIComponent("C:/projects/Termove/README.md")
    );
    const mdRes = await win.webContents.executeJavaScript(\`
        (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                const bc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
                if (bc && bc.textContent.includes("Termove Cross-Device Files")) break;
                await sleep(60);
            }
            const bc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
            if (!bc || !bc.textContent.includes("Termove Cross-Device Files")) {
                return { ok: false, error: "Markdown file preview did not render README.md content" };
            }
            const r = bc.getBoundingClientRect();
            return { ok: true, width: Math.round(r.width), height: Math.round(r.height) };
        })();
    \`);
    if (!mdRes || !mdRes.ok) {
        throw new Error((mdRes && mdRes.error) || "Markdown preview check failed");
    }
    await new Promise((r) => setTimeout(r, 150));
    const mdShot = await saveShot(win, "2026-12-13-03-" + screenshotPrefix + "-files-preview-en.png");

    await win.loadURL(
        baseUrl +
            "/?preview=crossdevicefiles&mode=files&lang=en&width=880&height=600&file=" +
            encodeURIComponent("C:/projects/Termove/firmware-bundle.bin")
    );
    const binRes = await win.webContents.executeJavaScript(\`
        (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                const bc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
                if (bc && bc.textContent.includes("firmware-bundle.bin") && bc.textContent.includes("Download File")) break;
                await sleep(60);
            }
            const bc = document.querySelector("[data-testid='crossdevicefiles-files-pane'] .block-content");
            if (!bc || !bc.textContent.includes("Download File") || !bc.textContent.includes("Copy Remote Path")) {
                return { ok: false, error: "Unsupported binary file card did not render Download / Copy Remote Path actions" };
            }
            return { ok: true };
        })();
    \`);
    if (!binRes || !binRes.ok) {
        throw new Error((binRes && binRes.error) || "Binary summary card check failed");
    }

    return {
        label: "file-preview-880px-en",
        width: mdRes.width,
        height: mdRes.height,
        screenshot: mdShot,
    };
}

app.whenReady()
    .then(async () => {
        if (app.dock) {
            app.dock.hide();
        }
        const win = new BrowserWindow({
            show: false,
            width: 1280,
            height: 780,
            webPreferences: {
                contextIsolation: true,
                sandbox: true,
            },
        });
        try {
            const summaries = [];
            summaries.push(await checkNarrowFilesSidebar(win));
            summaries.push(await checkNarrowFilesSidebar(win, true));
            summaries.push(await checkWorkspaceAndOpenFiles(win, "zh"));
            summaries.push(await checkWorkspaceAndOpenFiles(win, "en"));
            summaries.push(await checkMarkdownAndUnsupportedPreview(win));
            await postReport({ ok: true, summaries });
            win.destroy();
            app.exit(0);
        } catch (err) {
            await postReport({ ok: false, error: err instanceof Error ? err.message : String(err) }).catch(() => {});
            win.destroy();
            app.exit(1);
        }
    })
    .catch(async (err) => {
        await postReport({ ok: false, error: err instanceof Error ? err.message : String(err) }).catch(() => {});
        app.exit(1);
    });
`;
}

function startReportServer() {
    let receivedReport = null;
    const server = createServer((req, res) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
            try {
                receivedReport = JSON.parse(Buffer.concat(chunks).toString("utf8"));
                res.writeHead(200);
                res.end("ok");
            } catch (err) {
                res.writeHead(400);
                res.end(String(err));
            }
        });
    });
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            resolve({
                server,
                reportUrl: `http://127.0.0.1:${addr.port}/report`,
                getReport: () => receivedReport,
            });
        });
    });
}

async function main() {
    const { screenshotDir, prefix } = parseCliArgs(process.argv.slice(2));
    const require = createRequire(import.meta.url);
    const electronBinary = require("electron");
    const tempDir = await mkdtemp(path.join(tmpdir(), "termove-cross-files-app-"));
    const appDir = path.join(tempDir, "app");
    const userDataDir = path.join(tempDir, "userdata");

    await mkdir(appDir, { recursive: true });
    await mkdir(userDataDir, { recursive: true });
    await writeFile(
        path.join(appDir, "package.json"),
        JSON.stringify({ name: "termove-cross-device-files-check", version: "1.0.0", main: "main.cjs" })
    );
    await writeFile(path.join(appDir, "main.cjs"), buildElectronMainScript());

    const { server: reportServer, reportUrl, getReport } = await startReportServer();
    const vite = await createViteServer({
        configFile: path.join(DesktopDir, "frontend", "preview", "vite.config.ts"),
        logLevel: "error",
        server: {
            host: "127.0.0.1",
            port: 0,
            strictPort: false,
            open: false,
        },
    });
    await vite.listen();
    const addr = vite.httpServer?.address();
    if (!addr || typeof addr === "string") {
        await vite.close();
        reportServer.close();
        throw new Error("Failed to bind preview server for Cross-Device Files check");
    }
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
        const electronEnv = {
            ...process.env,
            TERMOVE_CHECK_PREVIEW_URL: baseUrl,
            TERMOVE_CHECK_REPORT_URL: reportUrl,
            TERMOVE_CHECK_SCREENSHOT_DIR: screenshotDir,
            TERMOVE_CHECK_SCREENSHOT_PREFIX: prefix,
        };
        delete electronEnv.ELECTRON_RUN_AS_NODE;

        const electronArgs = [`--user-data-dir=${userDataDir}`];
        if (process.platform === "linux") {
            electronArgs.push("--no-sandbox", "--disable-gpu");
            if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
                electronArgs.push("--headless", "--ozone-platform=headless");
            }
        }
        electronArgs.push(appDir);

        await new Promise((resolve, reject) => {
            const child = spawn(electronBinary, electronArgs, {
                cwd: DesktopDir,
                env: electronEnv,
                stdio: ["ignore", "pipe", "pipe"],
            });
            const timer = setTimeout(() => {
                child.kill();
                reject(new Error("Timed out waiting for Electron Cross-Device Files layout check"));
            }, 60000);
            child.stdout?.on("data", (chunk) => process.stdout.write(chunk));
            child.stderr?.on("data", (chunk) => process.stderr.write(chunk));
            child.once("error", (err) => {
                clearTimeout(timer);
                reject(err);
            });
            child.once("close", (code) => {
                clearTimeout(timer);
                const report = getReport();
                if (!report) {
                    reject(new Error(`Electron exited (code ${code}) without reporting Cross-Device Files results`));
                    return;
                }
                if (!report.ok) {
                    reject(new Error(report.error || `Cross-Device Files check failed (exit code ${code})`));
                    return;
                }
                if (code !== 0) {
                    reject(new Error(`Electron exited with code ${code}`));
                    return;
                }
                for (const item of report.summaries ?? []) {
                    console.log(`Cross-Device Files verified: ${JSON.stringify(item)}`);
                }
                resolve();
            });
        });
    } finally {
        await vite.close().catch(() => {});
        reportServer.close();
        await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
}

main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
});
