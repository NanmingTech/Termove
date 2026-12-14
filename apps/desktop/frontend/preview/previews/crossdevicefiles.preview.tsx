// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { Block } from "@/app/block/block";
import { getAtoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { stringToBase64 } from "@/util/util";
import { PrimitiveAtom } from "jotai";
import * as React from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { makeMockNodeModel } from "../mock/mock-node-model";
import { MockTermoveEnv, PreviewTabId } from "../mock/mockwaveenv";
import { useRpcOverride, useRpcStreamOverride } from "../mock/use-rpc-override";

const FilesBlockId = "11111111-2222-4333-8444-555555555501";
const SessionsBlockId = "11111111-2222-4333-8444-555555555502";
const FilesNodeId = "preview-crossdevicefiles-files-node";
const SessionsNodeId = "preview-crossdevicefiles-sessions-node";

const WinConnection = "termove-session-win11";
const RelayConnection = "termove-relay-studio";
const MacConnection = "zhonghua@macmini";

const ReadmeMarkdown = [
    "# Termove Cross-Device Files",
    "",
    "Browse, preview, edit, upload, and download across **macOS**, **Windows (`C:` / `D:`)**, **Linux**, **Android**, and **iPhone / iPad**.",
    "",
    "- Direct SFTP & Personal Relay access without requiring remote `wsh` installation",
    "- One-click **Copy Remote Path** & **Insert into Terminal** for Claude / Codex",
    "- Conflict-safe lightweight UTF-8 editing and duplicate-upload protection",
].join("\n");

const EvalReportMarkdown = [
    "# Dataset Evaluation Report (`D:/ai-datasets/eval`)",
    "",
    "| Metric | Score |",
    "| --- | --- |",
    "| Pass@1 | 94.8% |",
    "| Latency | 112 ms |",
].join("\n");

const WinDrives = ["C:", "D:"];
const WinHome = "C:/Users/Alienware";

type MockEntryMap = Record<string, FileInfo[]>;

const WinDirectories: MockEntryMap = {
    "/": [
        {
            name: "C:",
            path: "C:/",
            dir: "/",
            isdir: true,
            size: 0,
            modtime: 1765600000000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "D:",
            path: "D:/",
            dir: "/",
            isdir: true,
            size: 0,
            modtime: 1765600000000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "C:/": [
        {
            name: "Users",
            path: "C:/Users",
            dir: "C:/",
            isdir: true,
            size: 0,
            modtime: 1765600010000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "projects",
            path: "C:/projects",
            dir: "C:/",
            isdir: true,
            size: 0,
            modtime: 1765600020000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "C:/Users": [
        {
            name: "Alienware",
            path: "C:/Users/Alienware",
            dir: "C:/Users",
            isdir: true,
            size: 0,
            modtime: 1765600030000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "C:/Users/Alienware": [
        {
            name: "Desktop",
            path: "C:/Users/Alienware/Desktop",
            dir: "C:/Users/Alienware",
            isdir: true,
            size: 0,
            modtime: 1765600040000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "notes.txt",
            path: "C:/Users/Alienware/notes.txt",
            dir: "C:/Users/Alienware",
            isdir: false,
            size: 128,
            modtime: 1765600050000,
            mimetype: "text/plain",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "C:/projects": [
        {
            name: "Termove",
            path: "C:/projects/Termove",
            dir: "C:/projects",
            isdir: true,
            size: 0,
            modtime: 1765600060000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "C:/projects/Termove": [
        {
            name: ".env.example",
            path: "C:/projects/Termove/.env.example",
            dir: "C:/projects/Termove",
            isdir: false,
            size: 96,
            modtime: 1765600090000,
            mimetype: "text/plain",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "apps",
            path: "C:/projects/Termove/apps",
            dir: "C:/projects/Termove",
            isdir: true,
            size: 0,
            modtime: 1765600100000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "protocols",
            path: "C:/projects/Termove/protocols",
            dir: "C:/projects/Termove",
            isdir: true,
            size: 0,
            modtime: 1765600110000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "README.md",
            path: "C:/projects/Termove/README.md",
            dir: "C:/projects/Termove",
            isdir: false,
            size: ReadmeMarkdown.length,
            modtime: 1765600120000,
            mimetype: "text/markdown",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "ui-bug-mobile.png",
            path: "C:/projects/Termove/ui-bug-mobile.png",
            dir: "C:/projects/Termove",
            isdir: false,
            size: 184320,
            modtime: 1765600130000,
            mimetype: "image/png",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "firmware-bundle.bin",
            path: "C:/projects/Termove/firmware-bundle.bin",
            dir: "C:/projects/Termove",
            isdir: false,
            size: 25165824,
            modtime: 1765600140000,
            mimetype: "application/octet-stream",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "D:/": [
        {
            name: "ai-datasets",
            path: "D:/ai-datasets",
            dir: "D:/",
            isdir: true,
            size: 0,
            modtime: 1765600200000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "builds",
            path: "D:/builds",
            dir: "D:/",
            isdir: true,
            size: 0,
            modtime: 1765600210000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "D:/ai-datasets": [
        {
            name: "eval",
            path: "D:/ai-datasets/eval",
            dir: "D:/ai-datasets",
            isdir: true,
            size: 0,
            modtime: 1765600220000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
    "D:/ai-datasets/eval": [
        {
            name: "eval-report.md",
            path: "D:/ai-datasets/eval/eval-report.md",
            dir: "D:/ai-datasets/eval",
            isdir: false,
            size: EvalReportMarkdown.length,
            modtime: 1765600230000,
            mimetype: "text/markdown",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
        {
            name: "metrics.json",
            path: "D:/ai-datasets/eval/metrics.json",
            dir: "D:/ai-datasets/eval",
            isdir: false,
            size: 642,
            modtime: 1765600240000,
            mimetype: "application/json",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        },
    ],
};

function stripWshUri(rawUriOrPath: string): string {
    const raw = (rawUriOrPath || "~").trim();
    const match = /^wsh:\/\/[^/]+(.*)$/.exec(raw);
    if (!match) {
        return raw;
    }
    const rest = match[1] || "/";
    if (/^\/(?:~|[A-Za-z]:)/.test(rest)) {
        return rest.slice(1);
    }
    return rest;
}

function normalizeLookupPath(rawPath: string): string {
    const raw = (rawPath || "~").trim().replace(/\\/g, "/");
    if (!raw || raw === "~") {
        return WinHome;
    }
    if (raw.startsWith("~/")) {
        return `${WinHome}/${raw.slice(2)}`;
    }
    if (/^[A-Za-z]:$/.test(raw)) {
        return `${raw.toUpperCase()}/`;
    }
    if (/^[A-Za-z]:\//.test(raw)) {
        const drive = raw[0].toUpperCase() + raw.slice(1);
        return drive.length > 3 ? drive.replace(/\/+$/, "") : drive;
    }
    return raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
}

function lookupFileInfo(rawUriOrPath: string): FileInfo {
    const clean = normalizeLookupPath(stripWshUri(rawUriOrPath || "~"));
    if (WinDirectories[clean]) {
        const isDriveRoot = /^[A-Z]:\/$/.test(clean);
        const parentDir =
            clean === "/"
                ? "/"
                : isDriveRoot
                  ? "/"
                  : clean.includes("/")
                    ? clean.slice(0, clean.lastIndexOf("/")) || "/"
                    : "/";
        const normalizedParent = /^[A-Z]:$/.test(parentDir) ? `${parentDir}/` : parentDir;
        const baseName =
            clean === "/" ? "/" : isDriveRoot ? clean.slice(0, 2) : clean.slice(clean.lastIndexOf("/") + 1);
        return {
            path: clean,
            dir: normalizedParent,
            name: baseName,
            isdir: true,
            size: 0,
            modtime: 1765600100000,
            mimetype: "directory",
            drives: WinDrives,
            remoteplatform: "windows",
            homedir: WinHome,
        };
    }
    for (const entries of Object.values(WinDirectories)) {
        const hit = entries.find((item) => item.path === clean);
        if (hit) {
            return { ...hit };
        }
    }
    return {
        path: clean,
        dir: clean.slice(0, Math.max(0, clean.lastIndexOf("/"))) || "C:/",
        name: clean.slice(clean.lastIndexOf("/") + 1),
        isdir: false,
        size: 0,
        notfound: true,
        drives: WinDrives,
        remoteplatform: "windows",
        homedir: WinHome,
    };
}

function readClampedDimension(param: string, fallback: number, min: number, max: number): number {
    const raw = Number(new URLSearchParams(window.location.search).get(param));
    if (!Number.isFinite(raw) || raw <= 0) {
        return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(raw)));
}

export function CrossDeviceFilesPreview() {
    const env = useTermoveEnv() as MockTermoveEnv & {
        mockSetTermoveObj?: (oref: string, obj: TermoveObj) => void;
    };
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode") || "workspace";
    const lang = params.get("lang") === "zh" ? "zh" : "en";
    const initialFile = params.get("file") || "C:/projects/Termove";
    const width = readClampedDimension("width", mode === "workspace" ? 1180 : 320, 260, 1800);
    const height = readClampedDimension("height", 640, 380, 1200);

    React.useState(() => {
        try {
            Object.defineProperty(window.navigator, "language", {
                value: lang === "zh" ? "zh-CN" : "en-US",
                configurable: true,
            });
        } catch {}
        const connections: Record<string, ConnKeywords> = {
            [WinConnection]: {
                "display:name": "Alienware Win11",
                "ssh:hostname": "192.168.31.88",
                "ssh:user": "Alienware",
                "ssh:port": "22",
                "conn:wshenabled": false,
            },
            [RelayConnection]: {
                "display:name": "Studio Relay",
                "relay:endpoint": "https://relay.termove.dev",
                "conn:wshenabled": false,
            },
            [MacConnection]: {
                "display:name": "Mac mini",
                "ssh:hostname": "macmini.local",
                "ssh:user": "zhonghua",
                "ssh:port": "22",
                "conn:wshenabled": true,
            },
        };
        const nextConfig: FullConfigType = {
            ...(globalStore.get(env.atoms.fullConfigAtom as PrimitiveAtom<FullConfigType>) ?? ({} as FullConfigType)),
            settings: {
                ...(globalStore.get(env.atoms.fullConfigAtom)?.settings ?? {}),
                "app:language": lang,
                "preview:showhiddenfiles": true,
            } as SettingsType,
            connections,
        };
        globalStore.set(env.atoms.fullConfigAtom as PrimitiveAtom<FullConfigType>, nextConfig);
        globalStore.set(getAtoms().fullConfigAtom as PrimitiveAtom<FullConfigType>, nextConfig);

        for (const connName of [WinConnection, RelayConnection, MacConnection]) {
            const connAtom = env.getConnStatusAtom(connName) as PrimitiveAtom<ConnStatus>;
            globalStore.set(connAtom, {
                status: "connected",
                connection: connName,
                connected: true,
                wshenabled: connName === MacConnection,
                wsherror: connName === MacConnection ? "" : "wsh is disabled on this host (SFTP / Personal Relay mode)",
                hasconnected: true,
                activeconnnum: 1,
            });
        }

        env.mockSetTermoveObj?.(`block:${FilesBlockId}`, {
            otype: "block",
            oid: FilesBlockId,
            version: 1,
            meta: {
                view: "preview",
                connection: WinConnection,
                file: initialFile,
            },
        } as Block);
        env.mockSetTermoveObj?.(`block:${SessionsBlockId}`, {
            otype: "block",
            oid: SessionsBlockId,
            version: 1,
            meta: {
                view: "sessions",
            },
        } as Block);

        const tabAtom = env.wos.getTermoveObjectAtom<Tab>(`tab:${PreviewTabId}`);
        const currentTab = globalStore.get(tabAtom);
        if (currentTab) {
            const existingIds = currentTab.blockids ?? [];
            const nextIds = Array.from(new Set([...existingIds, FilesBlockId, SessionsBlockId]));
            env.mockSetTermoveObj?.(`tab:${PreviewTabId}`, {
                ...currentTab,
                blockids: nextIds,
            });
        }
        env.services.object.UpdateObjectMeta = async (oref: string, meta: MetaType) => {
            await env.rpc.SetMetaCommand(null as any, { oref, meta });
        };
        return true;
    });

    useRpcOverride("ConnListCommand", async () => ["local", WinConnection, RelayConnection, MacConnection]);
    useRpcOverride("WslListCommand", async () => []);
    useRpcOverride("ConnEnsureCommand", async () => null);
    useRpcOverride("ConnStatusCommand", async () => [
        globalStore.get(env.getConnStatusAtom(WinConnection)),
        globalStore.get(env.getConnStatusAtom(RelayConnection)),
        globalStore.get(env.getConnStatusAtom(MacConnection)),
    ]);
    useRpcOverride("FileInfoCommand", async (_client, data: FileData) => lookupFileInfo(data?.info?.path ?? "~"));
    useRpcOverride("FileJoinCommand", async (_client, paths: string[]) => {
        if (!paths || paths.length === 0) return lookupFileInfo("~");
        let cur = normalizeLookupPath(stripWshUri(paths[0]));
        for (const seg of paths.slice(1)) {
            if (!seg || seg === ".") continue;
            if (seg === "..") {
                if (/^[A-Z]:\/$/.test(cur)) {
                    cur = "/";
                } else {
                    const idx = cur.lastIndexOf("/");
                    cur = idx <= 2 && /^[A-Z]:/.test(cur) ? `${cur.slice(0, 2)}/` : cur.slice(0, idx) || "/";
                }
            } else if (/^[A-Za-z]:/.test(seg) || seg === "/") {
                cur = normalizeLookupPath(seg);
            } else {
                cur = cur.endsWith("/") ? `${cur}${seg}` : `${cur}/${seg}`;
            }
        }
        return lookupFileInfo(cur);
    });
    useRpcOverride("FileReadCommand", async (_client, data: FileData) => {
        const info = lookupFileInfo(data?.info?.path ?? "~");
        let content = "";
        if (info.path.endsWith("README.md")) {
            content = ReadmeMarkdown;
        } else if (info.path.endsWith("eval-report.md")) {
            content = EvalReportMarkdown;
        } else if (info.path.endsWith("metrics.json")) {
            content = JSON.stringify({ passAt1: 0.948, latencyMs: 112 }, null, 2);
        } else {
            content = "TERMOVE_ENV=development\n";
        }
        return {
            info,
            data64: stringToBase64(content),
        };
    });
    useRpcStreamOverride("FileListStreamCommand", async function* (_client, data: FileListData) {
        const dirKey = normalizeLookupPath(stripWshUri(data?.path ?? "~"));
        yield { fileinfo: WinDirectories[dirKey] ?? [] };
    });
    useRpcOverride("SessionListCommand", async () => ({
        helper: "Windows OpenSSH + wsh session host",
        sessions: [
            {
                id: "sess-claude-01",
                name: "claude-code-files",
                cwd: "C:/projects/Termove",
                command: "claude",
                status: "running",
                attached: 1,
                createdat: "2026-12-13T12:00:00Z",
                updatedat: "2026-12-13T14:40:00Z",
                lastoutput: "Ready to inspect uploaded mobile screenshot C:/projects/Termove/ui-bug-mobile.png",
            },
            {
                id: "sess-eval-02",
                name: "dataset-benchmark",
                cwd: "D:/ai-datasets/eval",
                command: "python eval.py",
                status: "running",
                attached: 0,
                createdat: "2026-12-13T11:30:00Z",
                updatedat: "2026-12-13T14:38:00Z",
                lastoutput: "Completed D:/ai-datasets/eval/eval-report.md (Pass@1 = 94.8%)",
            },
        ] as unknown as SessionInfo[],
    }));

    const leftWidth = mode === "workspace" ? Math.max(310, Math.round(width * 0.34)) : width;
    const rightWidth = mode === "workspace" ? width - leftWidth - 12 : 0;

    const filesNodeModel = React.useMemo(
        () =>
            makeMockNodeModel({
                nodeId: FilesNodeId,
                blockId: FilesBlockId,
                innerRect: { width: `${leftWidth}px`, height: `${height}px` },
                numLeafs: mode === "workspace" ? 2 : 1,
            }),
        [leftWidth, height, mode]
    );

    const sessionsNodeModel = React.useMemo(
        () =>
            makeMockNodeModel({
                nodeId: SessionsNodeId,
                blockId: SessionsBlockId,
                innerRect: { width: `${Math.max(320, rightWidth)}px`, height: `${height}px` },
                numLeafs: 2,
            }),
        [rightWidth, height]
    );

    return (
        <DndProvider backend={HTML5Backend}>
            <div className="flex flex-col gap-2 px-4 py-2">
                <div
                    data-testid="crossdevicefiles-preview-frame"
                    className="flex items-stretch gap-3"
                    style={{ width: `${width}px`, height: `${height}px` }}
                >
                    <div
                        data-testid="crossdevicefiles-files-pane"
                        style={{ width: `${leftWidth}px`, height: `${height}px` }}
                    >
                        <Block preview={false} nodeModel={filesNodeModel} />
                    </div>
                    {mode === "workspace" && (
                        <div
                            data-testid="crossdevicefiles-sessions-pane"
                            style={{ width: `${rightWidth}px`, height: `${height}px` }}
                        >
                            <Block preview={false} nodeModel={sessionsNodeModel} />
                        </div>
                    )}
                </div>
            </div>
        </DndProvider>
    );
}

export default CrossDeviceFilesPreview;
