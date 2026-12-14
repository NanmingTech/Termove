// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { stringToBase64 } from "@/util/util";

export function isWindowsPathLike(rawPath: string, remotePlatform?: string): boolean {
    if (remotePlatform === "windows") {
        return true;
    }
    if (!rawPath) {
        return false;
    }
    return /^\/?[A-Za-z]:(?:\/|\\|$)/.test(rawPath.trim());
}

export function toNativeRemotePath(rawPath: string, remotePlatform?: string, homeDir?: string): string {
    if (!rawPath) {
        return "";
    }
    let p = rawPath.trim();
    if (homeDir && (p === "~" || p.startsWith("~/") || p.startsWith("~\\"))) {
        const cleanHome = homeDir.replace(/[\\/]+$/, "");
        p = p === "~" ? cleanHome : `${cleanHome}/${p.slice(2)}`;
    }
    if (isWindowsPathLike(p, remotePlatform)) {
        let win = p.replace(/\//g, "\\");
        if (/^\\[A-Za-z]:(?:\\|$)/.test(win)) {
            win = win.slice(1);
        }
        if (/^[A-Za-z]:$/.test(win)) {
            return `${win.toUpperCase()}\\`;
        }
        if (/^[A-Za-z]:\\/.test(win)) {
            win = win[0].toUpperCase() + win.slice(1);
            return win.length > 3 ? win.replace(/\\+$/, "") : win;
        }
        return win;
    }
    if (p.length > 1 && p.endsWith("/")) {
        return p.replace(/\/+$/, "");
    }
    return p;
}

export function quotePathForTerminal(nativePath: string, remotePlatform?: string): string {
    if (!nativePath) {
        return "";
    }
    if (isWindowsPathLike(nativePath, remotePlatform)) {
        if (/^[A-Za-z0-9_.:\\/-]+$/.test(nativePath)) {
            return `${nativePath} `;
        }
        return `'${nativePath.replace(/'/g, "''")}' `;
    }
    if (/^[A-Za-z0-9_./:@+-]+$/.test(nativePath)) {
        return `${nativePath} `;
    }
    return `'${nativePath.replace(/'/g, "'\\''")}' `;
}

export function SuggestNonCollidingFileName(name: string, existingNames: ReadonlySet<string>): string {
    if (!existingNames.has(name)) {
        return name;
    }
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let i = 1; i <= 9999; i++) {
        const candidate = `${stem} (${i})${ext}`;
        if (!existingNames.has(candidate)) {
            return candidate;
        }
    }
    return `${name}.copy`;
}

export function findTargetTerminalBlockId(
    blockIds: string[] | undefined,
    getBlock: (blockId: string) => Block | null | undefined,
    preferredConnection: string | null | undefined,
    focusedBlockId?: string | null
): string | null {
    const ids = blockIds ?? [];
    if (ids.length === 0) {
        return null;
    }
    const normConn = (c?: string | null) => (!c || c === "local" ? "" : c.trim());
    const wanted = normConn(preferredConnection);
    const termIds = ids.filter((id) => getBlock(id)?.meta?.view === "term");
    if (termIds.length === 0) {
        return null;
    }
    if (focusedBlockId && termIds.includes(focusedBlockId)) {
        const focusedConn = normConn(getBlock(focusedBlockId)?.meta?.connection);
        if (focusedConn === wanted) {
            return focusedBlockId;
        }
    }
    const sameConn = termIds.find((id) => normConn(getBlock(id)?.meta?.connection) === wanted);
    if (sameConn) {
        return sameConn;
    }
    if (focusedBlockId && termIds.includes(focusedBlockId)) {
        return focusedBlockId;
    }
    return termIds[0];
}

export async function sendPathToTerminalBlock(
    rpc: {
        ControllerInputCommand: (client: unknown, data: CommandBlockInputData, opts?: RpcOpts) => Promise<void>;
    },
    client: unknown,
    blockId: string,
    rawPath: string,
    remotePlatform?: string,
    homeDir?: string
): Promise<string> {
    const nativePath = toNativeRemotePath(rawPath, remotePlatform, homeDir);
    const quoted = quotePathForTerminal(nativePath, remotePlatform);
    await rpc.ControllerInputCommand(client, {
        blockid: blockId,
        inputdata64: stringToBase64(quoted),
    });
    return nativePath;
}
