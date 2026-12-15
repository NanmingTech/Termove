// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { app, ipcMain } from "electron";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { getWebServerEndpoint } from "../frontend/util/endpoints";
import { AuthKey } from "./authkey";
import { emainText } from "./emain-i18n";
import { getTermoveTabViewByWebContentsId } from "./emain-tabview";
import { getTermoveSrvProc } from "./emain-wavesrv";
import { getAllTermoveWindows, getFirstWorkspaceShownMs } from "./emain-window";

const run = promisify(execFile);

async function serverRssKiB(pid: number) {
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    try {
        const endpoint = getWebServerEndpoint();
        if (endpoint) {
            const url = endpoint.startsWith("http://") || endpoint.startsWith("https://")
                ? `${endpoint}/wave/diagnostics-rss`
                : `http://${endpoint}/wave/diagnostics-rss`;
            const res = await fetch(url, {
                headers: { "X-AuthKey": AuthKey },
                signal: AbortSignal.timeout(1500),
            });
            if (res.ok) {
                const payload = (await res.json()) as { rssKiB?: number };
                const rss = Number(payload?.rssKiB);
                if (rss > 0 && Number.isFinite(rss)) {
                    return Math.round(rss);
                }
            }
        }
    } catch {
        // Fall through to OS process query if HTTP endpoint is unreachable.
    }
    try {
        const windows = process.platform === "win32";
        const executable = windows
            ? path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
            : "/bin/ps";
        const args = windows
            ? ["-NoProfile", "-NonInteractive", "-Command", "(Get-Process -Id " + pid + ").WorkingSet64"]
            : ["-o", "rss=", "-p", String(pid)];
        const { stdout } = await run(executable, args, { timeout: 4000, windowsHide: true });
        const value = Number(stdout.trim());
        return value > 0 && Number.isFinite(value) ? Math.round(value / (windows ? 1024 : 1)) : null;
    } catch {
        return null;
    }
}

export function registerDesktopDiagnostics() {
    ipcMain.handle("desktop-diagnostics", async (event) => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame)
            throw new Error(emainText("Open diagnostics in your workspace.", "请在工作区中打开诊断面板。"));
        const renderer = event.sender.getOSProcessId();
        const processes = app.getAppMetrics().map((p) => ({
            role: p.pid === renderer ? "Current renderer" : p.type,
            pid: p.pid,
            rssKiB: p.memory?.workingSetSize ?? null,
        }));
        const pid = getTermoveSrvProc()?.pid;
        if (pid) processes.push({ role: "Go backend", pid, rssKiB: await serverRssKiB(pid) });
        return {
            version: app.getVersion(),
            platform: process.platform,
            firstWindowMs: getFirstWorkspaceShownMs(),
            windows: getAllTermoveWindows().length,
            processes,
        };
    });
}
