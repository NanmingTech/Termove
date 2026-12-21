// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ipcMain, webContents } from "electron";
import { getWebServerEndpoint, getWSServerEndpoint } from "../frontend/util/endpoints";

const AuthKeyHeader = "X-AuthKey";
export const TermoveAuthKeyEnv = "TERMOVE_AUTH_KEY";
export const AuthKey = crypto.randomUUID();

export type TrustedWebContentsChecker = (webContentsId: number) => boolean;

let trustedRendererChecker: TrustedWebContentsChecker = () => false;

export function setTrustedRendererWebContentsChecker(checker: TrustedWebContentsChecker) {
    trustedRendererChecker = checker;
}

export function isTrustedRendererWebContentsId(webContentsId: number | null | undefined): boolean {
    if (webContentsId == null) {
        return false;
    }
    const wc = webContents.fromId(webContentsId);
    if (!wc || wc.isDestroyed() || wc.getType() === "webview") {
        return false;
    }
    return trustedRendererChecker(webContentsId);
}

ipcMain.on("get-auth-key", (event) => {
    if (!isTrustedRendererWebContentsId(event.sender?.id) || event.senderFrame !== event.sender?.mainFrame) {
        event.returnValue = "";
        return;
    }
    event.returnValue = AuthKey;
});

const configuredSessions = new WeakSet<Electron.Session>();

export function configureAuthKeyRequestInjection(session: Electron.Session) {
    const webEndpoint = getWebServerEndpoint();
    const wsEndpoint = getWSServerEndpoint();
    if (!session || !webEndpoint || !wsEndpoint || configuredSessions.has(session)) {
        return;
    }
    configuredSessions.add(session);
    const filter: Electron.WebRequestFilter = {
        urls: [`${webEndpoint}/*`, `${wsEndpoint}/*`],
    };
    session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
        if (details.webContentsId == null || isTrustedRendererWebContentsId(details.webContentsId)) {
            details.requestHeaders[AuthKeyHeader] = AuthKey;
        }
        callback({ requestHeaders: details.requestHeaders });
    });
}
