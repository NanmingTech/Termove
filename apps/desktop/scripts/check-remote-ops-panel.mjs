// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const ScriptPath = fileURLToPath(import.meta.url);
const DesktopDir = path.resolve(path.dirname(ScriptPath), "..");

function buildElectronMainScript() {
    return `"use strict";
const { app, BrowserWindow } = require("electron");

const baseUrl = process.env.TERMOVE_CHECK_PREVIEW_URL;
const reportUrl = process.env.TERMOVE_CHECK_REPORT_URL;

async function postReport(payload) {
    await fetch(reportUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
    });
}

async function inspectWidthInWindow(win, width, height) {
    await win.loadURL(baseUrl + "/?preview=remotetools&width=" + width + "&height=" + height);
    const report = await win.webContents.executeJavaScript(\`
        (async () => {
            const width = \${width};
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                const rt = document.querySelector(".block-content .remote-tools");
                const selects = rt ? rt.querySelectorAll("select") : [];
                const ready = selects.length >= 2 && Array.from(selects[0].options).some((o) => o.value === "zhonghua@macmini");
                if (rt && ready) break;
                await sleep(50);
            }

            const fail = (msg) => ({ ok: false, error: "[width=" + width + "] " + msg });
            const blockContent = document.querySelector("[data-testid='remotetools-preview-frame'] .block-content");
            if (!blockContent) return fail("Missing .block-content");
            const bcRect = blockContent.getBoundingClientRect();
            const bcStyle = getComputedStyle(blockContent);
            const padX = (parseFloat(bcStyle.paddingLeft) || 0) + (parseFloat(bcStyle.paddingRight) || 0);
            const padY = (parseFloat(bcStyle.paddingTop) || 0) + (parseFloat(bcStyle.paddingBottom) || 0);
            const expectedInnerW = bcRect.width - padX;
            const expectedInnerH = bcRect.height - padY;
            if (bcRect.width < width - 40 || bcRect.height < 400) {
                return fail(".block-content collapsed to " + Math.round(bcRect.width) + "x" + Math.round(bcRect.height));
            }

            const remoteTools = blockContent.querySelector(".remote-tools");
            if (!remoteTools) return fail("Missing .remote-tools inside .block-content");
            const rtRect = remoteTools.getBoundingClientRect();
            const rtStyle = getComputedStyle(remoteTools);
            if (rtStyle.display === "none" || rtStyle.visibility !== "visible" || parseFloat(rtStyle.opacity) < 0.9) {
                return fail(".remote-tools is hidden by CSS style");
            }
            if (rtRect.width < expectedInnerW - 4 || rtRect.height < expectedInnerH - 4) {
                return fail(
                    "Remote Operations outer panel width/height collapsed to " +
                    Math.round(rtRect.width) + "x" + Math.round(rtRect.height) +
                    " inside .block-content inner " +
                    Math.round(expectedInnerW) + "x" + Math.round(expectedInnerH)
                );
            }

            const centerHit = document.elementFromPoint(
                bcRect.left + bcRect.width / 2,
                bcRect.top + Math.min(bcRect.height / 2, 180)
            );
            if (!centerHit || !remoteTools.contains(centerHit)) {
                return fail("Center point inside .block-content did not hit Remote Operations content (panel appears blank)");
            }

            const checkVisibleInside = (el, label, minW = 20, minH = 14) => {
                if (!el) return label + " is missing";
                const r = el.getBoundingClientRect();
                if (r.width < minW || r.height < minH) {
                    return label + " has zero/tiny size " + Math.round(r.width) + "x" + Math.round(r.height);
                }
                if (r.left < rtRect.left - 2 || r.right > rtRect.right + 4) {
                    return label + " overflows panel horizontally (" + Math.round(r.left) + ".." + Math.round(r.right) + " vs " + Math.round(rtRect.left) + ".." + Math.round(rtRect.right) + ")";
                }
                return null;
            };

            const heading = remoteTools.querySelector("header h3");
            const headingErr = checkVisibleInside(heading, "Header title", 60, 14);
            if (headingErr) return fail(headingErr);

            const tabButtons = Array.from(remoteTools.querySelectorAll("header nav button"));
            if (tabButtons.length !== 4) {
                return fail("Expected 4 tab buttons, found " + tabButtons.length);
            }
            for (const btn of tabButtons) {
                const err = checkVisibleInside(btn, "Tab button '" + btn.textContent.trim() + "'", 40, 20);
                if (err) return fail(err);
            }

            const transferPanes = Array.from(remoteTools.querySelectorAll(".remote-tools-body section"));
            if (transferPanes.length < 2) {
                return fail("Expected 2 File Transfer panes, found " + transferPanes.length);
            }
            for (let i = 0; i < 2; i++) {
                const err = checkVisibleInside(transferPanes[i], "File Transfer pane " + (i + 1), 180, 150);
                if (err) return fail(err);
            }
            if (width >= 640) {
                const p1 = transferPanes[0].getBoundingClientRect();
                const p2 = transferPanes[1].getBoundingClientRect();
                if (Math.abs(p1.top - p2.top) > 8) {
                    return fail("Expected dual-pane side-by-side layout at width " + width);
                }
            }

            tabButtons[1].click();
            await sleep(80);
            const tunnelSection = remoteTools.querySelector("[data-remote-tab='SSH tunnels']:not([hidden])");
            if (!tunnelSection) return fail("SSH Tunnels tab body did not become visible");
            const tunnelButtons = Array.from(tunnelSection.querySelectorAll("button"));
            const savedHostBtn = tunnelButtons.find((b) => b.textContent.trim() === "zhonghua@macmini");
            const savedErr = checkVisibleInside(savedHostBtn, "SSH Tunnels saved host quick-pick (zhonghua@macmini)", 50, 16);
            if (savedErr) return fail(savedErr);
            savedHostBtn.click();
            await sleep(40);
            const tunnelInputs = Array.from(tunnelSection.querySelectorAll("input"));
            if (!tunnelInputs[0] || tunnelInputs[0].value !== "zhonghua@macmini") {
                return fail("Clicking saved host quick-pick did not populate SSH Tunnels host input");
            }
            const moreBtn = tunnelButtons.find((b) => b.getAttribute("aria-expanded") === "false");
            const moreErr = checkVisibleInside(moreBtn, "SSH Tunnels expand more hosts button", 40, 16);
            if (moreErr) return fail(moreErr);
            moreBtn.click();
            await sleep(40);
            const expandedBtn = Array.from(tunnelSection.querySelectorAll("button"))
                .find((b) => b.textContent.includes("staging-12"));
            const expandedErr = checkVisibleInside(expandedBtn, "SSH Tunnels expanded host (staging-12)", 40, 16);
            if (expandedErr) return fail(expandedErr);
            const startTunnelBtn = tunnelButtons.find((b) => /Start tunnel|启动端口转发/.test(b.textContent));
            const startErr = checkVisibleInside(startTunnelBtn, "Start tunnel button", 60, 22);
            if (startErr) return fail(startErr);
            for (const input of tunnelInputs) {
                const inErr = checkVisibleInside(input, "SSH Tunnels input", 45, 22);
                if (inErr) return fail(inErr);
            }

            tabButtons[2].click();
            await sleep(80);
            const cmdSection = remoteTools.querySelector("[data-remote-tab='Run command']:not([hidden])");
            if (!cmdSection) return fail("Batch Command tab body did not become visible");
            const cmdQuickBtn = Array.from(cmdSection.querySelectorAll("button"))
                .find((b) => b.textContent.trim() === "zhonghua@macmini");
            const cmdQuickErr = checkVisibleInside(cmdQuickBtn, "Batch Command saved host quick-pick", 50, 16);
            if (cmdQuickErr) return fail(cmdQuickErr);
            for (const ta of cmdSection.querySelectorAll("textarea")) {
                const taErr = checkVisibleInside(ta, "Batch Command textarea", 150, 40);
                if (taErr) return fail(taErr);
            }

            tabButtons[3].click();
            await sleep(80);
            const connectSection = remoteTools.querySelector("[data-remote-tab='Connect']:not([hidden])");
            if (!connectSection) return fail("Desktop & Serial tab body did not become visible");
            const radios = Array.from(connectSection.querySelectorAll("[role='radio']"));
            if (radios.length !== 5) {
                return fail("Expected 5 Desktop & Serial protocol cards, found " + radios.length);
            }
            for (const radio of radios) {
                const rErr = checkVisibleInside(radio, "Protocol card '" + radio.textContent.trim() + "'", 45, 36);
                if (rErr) return fail(rErr);
            }

            return {
                ok: true,
                requestedWidth: width,
                renderedWidth: Math.round(rtRect.width),
                renderedHeight: Math.round(rtRect.height),
            };
        })();
    \`);

    if (!report || !report.ok) {
        throw new Error((report && report.error) || ("Remote Operations check failed at width=" + width));
    }
    return report;
}

app.whenReady()
    .then(async () => {
        if (app.dock) {
            app.dock.hide();
        }
        const win = new BrowserWindow({
            show: false,
            width: 1360,
            height: 860,
            webPreferences: {
                contextIsolation: true,
                sandbox: true,
            },
        });
        try {
            const summaries = [];
            for (const width of [340, 640, 1160]) {
                summaries.push(await inspectWidthInWindow(win, width, 620));
            }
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
    const require = createRequire(import.meta.url);
    const electronBinary = require("electron");
    const tempDir = await mkdtemp(path.join(tmpdir(), "termove-remote-ops-app-"));
    const appDir = path.join(tempDir, "app");
    const userDataDir = path.join(tempDir, "userdata");
    await writeFile(path.join(tempDir, "placeholder"), "");

    const { mkdir } = await import("node:fs/promises");
    await mkdir(appDir, { recursive: true });
    await mkdir(userDataDir, { recursive: true });
    await writeFile(
        path.join(appDir, "package.json"),
        JSON.stringify({ name: "termove-remote-ops-check", version: "1.0.0", main: "main.cjs" })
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
        throw new Error("Failed to bind preview server for Remote Operations check");
    }
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
        const electronEnv = {
            ...process.env,
            TERMOVE_CHECK_PREVIEW_URL: baseUrl,
            TERMOVE_CHECK_REPORT_URL: reportUrl,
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
                reject(new Error("Timed out waiting for Electron Remote Operations layout check"));
            }, 45000);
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
                    reject(new Error(`Electron exited (code ${code}) without reporting Remote Operations layout results`));
                    return;
                }
                if (!report.ok) {
                    reject(new Error(report.error || `Remote Operations layout check failed (exit code ${code})`));
                    return;
                }
                if (code !== 0) {
                    reject(new Error(`Electron exited with code ${code}`));
                    return;
                }
                for (const item of report.summaries ?? []) {
                    console.log(
                        `Remote Operations panel verified at ${item.requestedWidth}px -> rendered ${item.renderedWidth}x${item.renderedHeight}px`
                    );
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
