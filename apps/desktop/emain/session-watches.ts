// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import { app, ipcMain, Notification } from "electron";
import { emainText } from "./emain-i18n";
import { getTermoveTabViewByWebContentsId } from "./emain-tabview";
import { ElectronWshClient } from "./emain-wsh";
import { findTermoveWindowForTabId, getAllTermoveWindows } from "./emain-window";
import { SessionWatchlist } from "./session-watchlist";

export function registerSessionWatches() {
    const tabs = new Map<string,string>();
    const activeAlerts = new Set<Notification>();
    const watches = new SessionWatchlist(
        async (connection) => {
            if (!connection)
                return (
                    (await RpcApi.SessionListCommand(ElectronWshClient, { connection: "" }, { timeout: 10000 }))
                        .sessions || []
                );
            // Read from an already connected helper. Background watches never initiate SSH login.
            return (
                (
                    await RpcApi.RemoteSessionListCommand(ElectronWshClient, {
                        route: "conn:" + connection,
                        timeout: 6000,
                    })
                ).sessions || []
            );
        },
        (title, body, task) => {
            if (!Notification.isSupported()) return;
            const alert = new Notification({
                title: title + " · " + (task.connection || emainText("This computer", "本机")),
                body,
            });
            activeAlerts.add(alert);
            const releaseAlert = () => activeAlerts.delete(alert);
            alert.once("close", releaseAlert);
            alert.once("failed", releaseAlert);
            alert.on("click", async () => {
                releaseAlert();
                const original = tabs.get(task.connection + "\0" + task.id);
                const ownerWin = original ? await findTermoveWindowForTabId(original) : null;
                const win = ownerWin || getAllTermoveWindows().find((w) => !w.isDestroyed());
                if (!win) return;
                const tabid = ownerWin && original ? original : win.activeTabView?.waveTabId;
                if (!tabid) return;
                if (win.isMinimized()) win.restore();
                win.show(); win.focus();
                try {
                    await win.setActiveTab(tabid,true);
                    const meta = {view:"sessions",connection:task.connection, "session:task":task.id,"session:title":task.name,"session:status":task.status};
                    await RpcApi.CreateBlockCommand(ElectronWshClient, {tabid, focused:true, blockdef:{meta}});
                } catch (error) { console.warn("Could not open the selected task",error); }
            });
            alert.show();
        }
    );
    let timer: ReturnType<typeof setTimeout>;
    let running = false,
        stopped = false;
    function schedule() {
        if (stopped || timer || running || !watches.list().length) return;
        timer = setTimeout(async () => {
            timer = undefined;
            running = true;
            try {
                await watches.poll();
            } finally {
                running = false;
                schedule();
            }
        }, 5000);
        timer.unref();
    }
    app.once("will-quit", () => {
        stopped = true;
        clearTimeout(timer);
    });
    ipcMain.handle("session-watches", async (event, action: SessionWatchAction) => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame)
            throw new Error(emainText("Open task notifications in your workspace.", "请在工作区中打开任务提醒。"));
        const result = await watches.change(action);
        if (action.op === "subscribe") tabs.set(action.connection + "\0" + action.id, getTermoveTabViewByWebContentsId(event.sender.id).waveTabId);
        if (action.op === "unsubscribe") tabs.delete(action.connection + "\0" + action.id);
        schedule();
        return result;
    });
}
