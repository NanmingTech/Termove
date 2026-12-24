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

async function serverMemoryKiB(pid: number): Promise<{ rssKiB: number | null; privateKiB: number | null }> {
    if (!Number.isSafeInteger(pid) || pid <= 0) return { rssKiB: null, privateKiB: null };
    let rssKiB: number | null = null;
    let privateKiB: number | null = null;
    try {
        const endpoint = getWebServerEndpoint();
        if (endpoint) {
            const url =
                endpoint.startsWith("http://") || endpoint.startsWith("https://")
                    ? `${endpoint}/wave/diagnostics-rss`
                    : `http://${endpoint}/wave/diagnostics-rss`;
            const res = await fetch(url, {
                headers: { "X-AuthKey": AuthKey },
                signal: AbortSignal.timeout(1500),
            });
            if (res.ok) {
                const payload = (await res.json()) as { rssKiB?: number; privateKiB?: number };
                const rss = Number(payload?.rssKiB);
                if (rss > 0 && Number.isFinite(rss)) {
                    rssKiB = Math.round(rss);
                }
                const priv = Number(payload?.privateKiB);
                if (priv > 0 && Number.isFinite(priv)) {
                    privateKiB = Math.round(priv);
                }
            }
        }
    } catch {
        // Fall through to OS process query if HTTP endpoint is unreachable.
    }
    if (rssKiB != null && (privateKiB != null || process.platform !== "win32")) {
        return { rssKiB, privateKiB };
    }
    try {
        const windows = process.platform === "win32";
        const executable = windows
            ? path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
            : "/bin/ps";
        const args = windows
            ? [
                  "-NoProfile",
                  "-NonInteractive",
                  "-Command",
                  `$p=Get-Process -Id ${pid}; "$($p.WorkingSet64),$($p.PrivateMemorySize64)"`,
              ]
            : ["-o", "rss=", "-p", String(pid)];
        const { stdout } = await run(executable, args, { timeout: 4000, windowsHide: true });
        if (windows) {
            const [wsRaw, privRaw] = stdout.trim().split(",");
            const ws = Number(wsRaw);
            const priv = Number(privRaw);
            if (rssKiB == null && ws > 0 && Number.isFinite(ws)) rssKiB = Math.round(ws / 1024);
            if (privateKiB == null && priv > 0 && Number.isFinite(priv)) privateKiB = Math.round(priv / 1024);
        } else {
            const value = Number(stdout.trim());
            if (rssKiB == null && value > 0 && Number.isFinite(value)) rssKiB = Math.round(value);
        }
    } catch {
        // Ignore query error and return whatever was collected.
    }
    return { rssKiB, privateKiB };
}

export function registerDesktopDiagnostics() {
    ipcMain.handle("desktop-diagnostics", async (event) => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame)
            throw new Error(emainText("Open diagnostics in your workspace.", "请在工作区中打开诊断面板。"));
        const renderer = event.sender.getOSProcessId();
        const processes: { role: string; pid: number; rssKiB: number | null; privateKiB: number | null }[] = app
            .getAppMetrics()
            .map((p) => ({
                role: p.pid === renderer ? "Current renderer" : p.type,
                pid: p.pid,
                rssKiB: p.memory?.workingSetSize ?? null,
                privateKiB: typeof p.memory?.privateBytes === "number" ? p.memory.privateBytes : null,
            }));
        const pid = getTermoveSrvProc()?.pid;
        if (pid) {
            const srvMem = await serverMemoryKiB(pid);
            processes.push({ role: "Go backend", pid, rssKiB: srvMem.rssKiB, privateKiB: srvMem.privateKiB });
        }
        return {
            version: app.getVersion(),
            platform: process.platform,
            firstWindowMs: getFirstWorkspaceShownMs(),
            windows: getAllTermoveWindows().length,
            processes,
        };
    });
}
