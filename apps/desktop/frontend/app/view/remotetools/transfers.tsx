// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { bumpFilesRefreshVersion } from "@/app/store/files-refresh";
import { uiText, useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getBestUnit, getLastModifiedTime } from "@/app/view/preview/preview-directory-utils";
import { savedSessionConnections } from "@/app/view/sessions/sessionconfig";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { base64ToArray, cn } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { fileAccess, type FileLocation as Location } from "./file-access";
import {
    RemoteDangerBtnClass,
    RemoteInputClass,
    RemotePrimaryBtnClass,
    RemoteSecondaryBtnClass,
    RemoteSelectClass,
} from "./remote-form";
import { SftpEditor } from "./sftp-editor";

export type TransferSide = "left" | "right";
type Job = {
    from: Location;
    to: Location;
    fromSide?: TransferSide;
    toSide?: TransferSide;
    entry: FileInfo;
    name?: string;
};

export function resolveRetryLocation(
    previous: Location,
    side: TransferSide | undefined,
    left: Location,
    right: Location
): Location {
    if (!previous.sftp || !side) return previous;
    const candidate = side === "left" ? left : right;
    if (
        candidate.sftp &&
        candidate.sftp.host === previous.sftp.host &&
        candidate.sftp.port === previous.sftp.port &&
        candidate.sftp.config === previous.sftp.config
    ) {
        return { ...previous, sftp: candidate.sftp };
    }
    return previous;
}
const EmptyFullConfigAtom = atom<FullConfigType>(null);
const EmptyConnStatusAtom = atom<ConnStatus[]>([]);
const InitialSftpHostLimit = 8;

const describe = (loc: Location, hostChoices?: { value: string; label: string }[]) => {
    const labelFor = (name: string) => hostChoices?.find((h) => h.value === name)?.label ?? name;
    return (
        (loc.sftp
            ? "SFTP · " + labelFor(loc.sftp.host)
            : loc.host
              ? "SSH · " + labelFor(loc.host)
              : uiText("This computer", "本机")) +
        " · " +
        loc.dir
    );
};

const child = (dir: string, name: string) => dir.replace(/[\\/]+$/, "") + "/" + name;

function safeName(name: string) {
    if (!name || name === "." || name === ".." || /[\/\\\0]/.test(name))
        throw new Error(uiText("Invalid file name in listing.", "目录列表中包含无效的文件名。"));
    return name;
}

function formatBytes(size?: number): string {
    return getBestUnit(size ?? 0);
}

export async function transferTree(env: TermoveEnv, job: Job, signal: AbortSignal, update: (text: string) => void) {
    const { from, to, entry } = job;
    const source = fileAccess(env, from);
    const destination = fileAccess(env, to);
    const target = child(to.dir, safeName(job.name ?? entry.name));
    const stagingName = ".termove-transfer-" + crypto.randomUUID();
    const temp = child(to.dir, stagingName);
    const srcPath = child(from.dir, entry.name);
    const sameRemote =
        from.sftp != null && to.sftp != null
            ? from.sftp.id === to.sftp.id ||
              (from.sftp.host === to.sftp.host &&
                  (from.sftp.port ?? 22) === (to.sftp.port ?? 22) &&
                  from.sftp.config === to.sftp.config)
            : from.sftp == null && to.sftp == null && from.host === to.host;
    if (sameRemote && (target === srcPath || to.dir.startsWith(srcPath + "/")))
        throw new Error(uiText("Choose a different destination or a new file name.", "请选择其他目标目录或输入新文件名。"));
    const targetStat = await destination.stat(target);
    if (!targetStat.notfound)
        throw new Error(
            uiText(
                "The destination already exists. Choose another directory or rename the existing item.",
                "目标位置已存在同名项，请更换目录或先重命名已有文件。"
            )
        );
    let ownsTemp = false;
    async function copy(src: string, dest: string, file: FileInfo, depth: number) {
        signal.throwIfAborted();
        if (file.symlink || depth > 64)
            throw new Error(
                uiText(
                    "Symbolic links and directories deeper than 64 levels require a separate transfer.",
                    "符号链接或超过 64 层深度的目录需要单独传输。"
                )
            );
        if (file.isdir) {
            await destination.mkdir(dest);
            if (depth === 0) ownsTemp = true;
            for (const item of await source.list(src)) {
                if (item.name === "." || item.name === "..") continue;
                if (item.name === stagingName)
                    throw new Error(uiText("A directory cannot be copied into itself.", "不能将目录复制到其自身内部。"));
                const name = safeName(item.name);
                await copy(child(src, name), child(dest, name), item, depth + 1);
            }
            return;
        }
        await destination.create(dest, (file.mode ?? 0o600) & 0o777);
        if (depth === 0) ownsTemp = true;
        const size = file.size ?? 0;
        let offset = 0;
        while (offset < size) {
            signal.throwIfAborted();
            const length = Math.min(size - offset, 512 * 1024);
            const chunk = await source.read(src, offset, length);
            const actual = base64ToArray(chunk || "").length;
            if (actual <= 0 || actual > length)
                throw new Error(uiText("Source size changed while reading " + src, "读取过程中源文件大小发生变化：" + src));
            await destination.append(dest, chunk);
            offset += actual;
            update(file.name + " · " + Math.round((offset * 100) / size) + "%");
        }
        const after = await source.stat(src);
        if (after.notfound || after.size !== size || after.modtime !== file.modtime)
            throw new Error(uiText("Source changed during transfer: " + src, "传输过程中源文件发生变更：" + src));
    }
    try {
        await copy(srcPath, temp, entry, 0);
        signal.throwIfAborted();
        await destination.move(temp, target);
        ownsTemp = false;
        bumpFilesRefreshVersion();
    } finally {
        if (ownsTemp) await destination.discard(temp, !!entry.isdir);
    }
}

function TransferPane({
    env,
    title,
    hosts,
    location,
    change,
    version,
    selection,
    select,
    config,
    locked,
    onEditorStatusChange,
}: {
    env: TermoveEnv;
    title: string;
    hosts: ReturnType<typeof savedSessionConnections>;
    location: Location;
    change: (loc: Location) => void;
    version: number;
    selection: FileInfo[];
    select: (items: FileInfo[]) => void;
    config?: string;
    locked: boolean;
    onEditorStatusChange?: (id: string, state: { dirty: boolean; saving: boolean } | null) => void;
}) {
    const ui = useUiText();
    const isChinese = ui("en", "zh") === "zh";
    const [entries, setEntries] = useState<FileInfo[]>([]);
    const [error, setError] = useState("");
    const [path, setPath] = useState(location.dir);
    const [parent, setParent] = useState("");
    const [setup, setSetup] = useState(false);
    const [server, setServer] = useState("");
    const [port, setPort] = useState("");
    const [connecting, setConnecting] = useState(false);
    const [pendingHost, setPendingHost] = useState("");
    const [loading, setLoading] = useState(false);
    const [events, setEvents] = useState<string[]>([]);
    const [attempt, setAttempt] = useState(0);
    const [showAllSftpHosts, setShowAllSftpHosts] = useState(false);

    function record(text: string) {
        setEvents((old) => [new Date().toLocaleTimeString() + " · " + text, ...old].slice(0, 50));
    }

    const [editor, setEditor] = useState("");
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    useEffect(
        () => () => {
            if (location.sftp)
                void env.electron.remoteTools({ op: "sftp-close", id: location.sftp.id }).catch(() => {});
        },
        [location.sftp?.id]
    );

    async function connectSftp(overrideHost?: string, overridePort?: string) {
        const targetHost = (overrideHost ?? server).trim();
        const rawPort = (overridePort ?? port).trim();
        setError("");
        setConnecting(true);
        try {
            const number = rawPort ? Number(rawPort) : undefined;
            if (number != null && (!Number.isInteger(number) || number < 1 || number > 65535))
                throw Error(ui("Enter a valid SSH port.", "请输入有效的 SSH 端口号。"));
            const { sftp } = await env.electron.remoteTools({
                op: "sftp-connect",
                host: targetHost,
                port: number,
                config,
            });
            if (!mounted.current) {
                await env.electron.remoteTools({ op: "sftp-close", id: sftp.id });
                return;
            }
            const sameEndpoint =
                location.sftp?.host === targetHost &&
                location.sftp?.port === number &&
                location.sftp?.config === config;
            change({
                host: targetHost,
                dir: sameEndpoint ? location.dir : sftp.home,
                sftp: { id: sftp.id, host: targetHost, port: number, config },
            });
            setSetup(false);
        } catch (e) {
            setError(String(e));
            record("SFTP · " + targetHost + " · " + String(e));
        } finally {
            setConnecting(false);
        }
    }

    useEffect(() => {
        let active = true;
        setPath(location.dir);
        setError("");
        setEntries([]);
        setParent("");
        select([]);
        setLoading(true);
        (async () => {
            if (location.host && !location.sftp)
                await env.rpc.ConnEnsureCommand(TabRpcClient, { connname: location.host }, { timeout: 60000 });
            const files = fileAccess(env, location);
            const info = await files.stat(location.dir);
            if (info.notfound || !info.isdir) throw new Error(ui("Folder unavailable.", "目录不可用。"));
            const listed = await files.list(location.dir);
            if (active) {
                setEntries(
                    (listed ?? [])
                        .filter((e) => e.name !== "." && e.name !== "..")
                        .sort((a, b) => Number(!!b.isdir) - Number(!!a.isdir) || a.name.localeCompare(b.name))
                );
                setParent(info.dir !== info.path ? info.dir : "");
                if (location.host) record(describe(location, hosts) + " · " + ui("Folder opened", "已打开目录"));
            }
        })()
            .catch((e) => {
                if (active) {
                    setError(
                        String(e) +
                            (location.host && !location.sftp
                                ? ui(
                                      " Check SSH and Unix socket forwarding, or choose Connect with SFTP.",
                                      " 请检查 SSH 与 Unix socket 转发，或选择通过 SFTP 连接。"
                                  )
                                : "")
                    );
                    if (location.host) record(describe(location, hosts) + " · " + String(e));
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [location.host, location.dir, location.sftp?.id, version, attempt]);

    function openEntry(entry: FileInfo) {
        const file = child(location.dir, entry.name);
        if (entry.isdir) change({ ...location, dir: file });
        else if (location.sftp) setEditor(entry.path);
        else
            void env
                .createBlock({ meta: { view: "preview", file, connection: location.host } }, false, false, "preview")
                .catch((e) => setError(String(e)));
    }

    if (editor && location.sftp) {
        return (
            <SftpEditor
                env={env}
                location={location}
                path={editor}
                onStatusChange={onEditorStatusChange}
                close={() => {
                    setEditor("");
                    change({ ...location });
                }}
            />
        );
    }

    const statusBadge = loading
        ? { dot: "bg-amber-400 animate-pulse", text: ui("Loading…", "正在加载…") }
        : error
          ? { dot: "bg-red-400", text: ui("Unavailable", "不可用") }
          : { dot: "bg-accent", text: ui("Ready", "就绪") };

    return (
        <section className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/12 bg-white/[0.025] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <h4 className="text-xs font-semibold text-primary">{title}</h4>
                    <span
                        role="status"
                        title={
                            (location.host
                                ? describe(location, hosts)
                                : ui("This computer", "这台电脑") + " · " + location.dir) +
                            " · " +
                            statusBadge.text
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-secondary"
                    >
                        <span className={cn("h-1.5 w-1.5 rounded-full", statusBadge.dot)} />
                        <span>{statusBadge.text}</span>
                    </span>
                </div>

                <div className="flex items-center gap-1.5">
                    {location.sftp && !setup && (
                        <button
                            type="button"
                            disabled={locked}
                            onClick={() => {
                                setServer(location.sftp.host);
                                setPort(String(location.sftp.port ?? ""));
                                setSetup(true);
                            }}
                            className="rounded-md border border-white/12 px-2 py-0.5 text-[11px] text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-40"
                        >
                            {ui("Reconnect SFTP", "重连 SFTP")}
                        </button>
                    )}
                    {location.host && (
                        <button
                            type="button"
                            disabled={locked}
                            onClick={() => {
                                setPendingHost("");
                                setSetup(false);
                                record(describe(location, hosts) + " · " + ui("Disconnected folder", "已断开文件夹连接"));
                                change({ host: "", dir: "~" });
                            }}
                            className="rounded-md border border-white/12 px-2 py-0.5 text-[11px] text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-40"
                        >
                            {ui("Disconnect", "断开")}
                        </button>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only">{ui("Connection", "连接")}</label>
                <select
                    aria-label={ui("Connection", "连接")}
                    disabled={locked || connecting}
                    value={setup ? "sftp:new" : pendingHost || (location.sftp ? "sftp:current" : location.host)}
                    onChange={(e) => {
                        setPendingHost("");
                        if (e.target.value === "sftp:new") {
                            setSetup(true);
                            return;
                        }
                        setSetup(false);
                        if (!e.target.value) change({ host: "", dir: "~" });
                        else if (e.target.value !== "sftp:current") setPendingHost(e.target.value);
                    }}
                    className={cn(RemoteSelectClass, "flex-1")}
                >
                    <option value="">{ui("This computer", "这台电脑")}</option>
                    {location.sftp && (
                        <option value="sftp:current">
                            SFTP · {hosts.find((h) => h.value === location.sftp.host)?.label ?? location.sftp.host}
                        </option>
                    )}
                    <option value="sftp:new">{ui("Connect with SFTP…", "通过 SFTP 连接…")}</option>
                    {hosts.map(({ value, label }) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
                {pendingHost && (
                    <button
                        type="button"
                        disabled={locked || connecting}
                        onClick={() => {
                            const nextHost = pendingHost;
                            setPendingHost("");
                            if (config) {
                                void connectSftp(nextHost, "");
                            } else {
                                change({ host: nextHost, dir: "~" });
                            }
                        }}
                        className={RemotePrimaryBtnClass}
                    >
                        {config ? ui("Connect SFTP", "连接 SFTP") : ui("Connect SSH", "连接 SSH")}
                    </button>
                )}
            </div>

            {setup && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void connectSftp();
                    }}
                    className="rounded-lg border border-white/12 bg-black/25 p-2.5 space-y-2"
                >
                    <div className="grid grid-cols-1 @w450:grid-cols-3 gap-2">
                        <label className="@w450:col-span-2 flex flex-col gap-1 text-[11px] text-secondary">
                            {ui("SFTP host or OpenSSH alias", "SFTP 主机或 OpenSSH 别名")}
                            <input
                                autoFocus
                                value={server}
                                onChange={(e) => setServer(e.target.value)}
                                placeholder="user@host"
                                className={RemoteInputClass}
                            />
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] text-secondary">
                            {ui("SSH port", "SSH 端口")}
                            <input
                                value={port}
                                onChange={(e) => setPort(e.target.value)}
                                placeholder="22"
                                className={RemoteInputClass}
                            />
                        </label>
                    </div>
                    {hosts.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[11px] text-muted mr-0.5">{ui("Known:", "已有主机：")}</span>
                            {(showAllSftpHosts ? hosts : hosts.slice(0, InitialSftpHostLimit)).map((h) => (
                                <button
                                    key={h.value}
                                    type="button"
                                    onClick={() => {
                                        setServer(h.value);
                                        setPort("");
                                    }}
                                    className={cn(
                                        "rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                                        server === h.value
                                            ? "border-accent/45 bg-accent/15 text-accent"
                                            : "border-white/10 bg-white/[0.04] text-secondary hover:bg-white/[0.1] hover:text-primary"
                                    )}
                                >
                                    {h.label}
                                </button>
                            ))}
                            {hosts.length > InitialSftpHostLimit && (
                                <button
                                    type="button"
                                    aria-expanded={showAllSftpHosts}
                                    onClick={() => setShowAllSftpHosts((prev) => !prev)}
                                    className="rounded-md border border-dashed border-white/15 bg-white/[0.02] px-2 py-0.5 text-[11px] text-muted hover:bg-white/[0.08] hover:text-primary transition-colors cursor-pointer"
                                >
                                    {showAllSftpHosts
                                        ? ui("Show less", "收起")
                                        : ui(
                                              `+${hosts.length - InitialSftpHostLimit} more`,
                                              `展开其余 ${hosts.length - InitialSftpHostLimit} 个`
                                          )}
                                </button>
                            )}
                        </div>
                    )}
                    <p className="text-[11px] leading-4 text-muted">
                        {ui(
                            "Uses your OpenSSH key or agent. For a new host, verify its fingerprint in an SSH terminal first.",
                            "使用本机 OpenSSH 密钥或代理。初次连接新主机请先在 SSH 终端核对服务器指纹。"
                        )}
                    </p>
                    <div className="flex items-center gap-2">
                        <button type="submit" disabled={!server.trim() || connecting} className={RemotePrimaryBtnClass}>
                            {connecting && <i className="fa fa-spinner fa-spin" aria-hidden="true" />}
                            <span>{connecting ? ui("Connecting…", "正在连接…") : ui("Connect SFTP", "连接 SFTP")}</span>
                        </button>
                        <button type="button" onClick={() => setSetup(false)} className={RemoteSecondaryBtnClass}>
                            {ui("Cancel", "取消")}
                        </button>
                    </div>
                </form>
            )}

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    change({ ...location, dir: path });
                }}
                className="flex items-center gap-1.5"
            >
                <button
                    type="button"
                    disabled={!parent}
                    onClick={() => parent && change({ ...location, dir: parent })}
                    title={ui("Parent folder", "上级目录")}
                    aria-label={ui("Parent folder", "上级目录")}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-xs text-secondary hover:bg-white/[0.1] hover:text-primary transition-colors cursor-pointer disabled:opacity-30"
                >
                    <i className="fa fa-arrow-up" aria-hidden="true" />
                </button>
                <input
                    aria-label={ui("Folder", "目录")}
                    value={path}
                    onChange={(e) => setPath(e.target.value)}
                    className={cn(RemoteInputClass, "flex-1 font-mono")}
                />
                <button type="submit" className={RemoteSecondaryBtnClass}>
                    {ui("Go", "前往")}
                </button>
            </form>

            {error && (
                <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-2.5 py-2 text-xs text-red-300 break-words"
                >
                    <span>{error}</span>
                    {location.host && !location.sftp && (
                        <button
                            type="button"
                            disabled={loading}
                            onClick={() => setAttempt((a) => a + 1)}
                            className={cn(RemoteSecondaryBtnClass, "self-start")}
                        >
                            {ui("Retry SSH folder", "重试 SSH 连接")}
                        </button>
                    )}
                </div>
            )}

            <div className="min-h-[160px] max-h-[280px] overflow-y-auto rounded-lg border border-white/10 bg-black/25 divide-y divide-white/[0.06]">
                {loading && entries.length === 0 ? (
                    <div className="flex h-[160px] items-center justify-center gap-2 text-xs text-muted">
                        <i className="fa fa-spinner fa-spin text-accent" aria-hidden="true" />
                        <span>{ui("Loading folder…", "正在读取目录…")}</span>
                    </div>
                ) : entries.length === 0 ? (
                    <div className="flex h-[160px] items-center justify-center text-xs text-muted">
                        {error ? ui("Could not load entries.", "无法读取目录内容。") : ui("This folder is empty.", "此目录为空。")}
                    </div>
                ) : (
                    entries.map((entry) => {
                        const isSelected = selection.some((item) => item.name === entry.name);
                        return (
                            <div
                                key={entry.name}
                                className={cn(
                                    "flex items-center gap-1.5 px-2 py-1.5 transition-colors",
                                    isSelected ? "bg-accent/12" : "hover:bg-white/[0.05]"
                                )}
                            >
                                <button
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() =>
                                        select(
                                            isSelected
                                                ? selection.filter((item) => item.name !== entry.name)
                                                : [...selection, entry]
                                        )
                                    }
                                    onDoubleClick={() => openEntry(entry)}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                                >
                                    <i
                                        className={cn(
                                            "fa text-xs shrink-0",
                                            isSelected ? "fa-square-check text-accent" : "fa-regular fa-square text-muted/60"
                                        )}
                                        aria-hidden="true"
                                    />
                                    <i
                                        className={cn(
                                            "fa text-xs shrink-0",
                                            entry.isdir ? "fa-folder" : "fa-file text-secondary/70"
                                        )}
                                        style={entry.isdir ? { color: "var(--term-bright-blue)" } : undefined}
                                        aria-hidden="true"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-xs text-primary" title={entry.name}>
                                            {entry.name}
                                        </div>
                                        <div className="truncate text-[11px] text-muted">
                                            {entry.isdir ? ui("Folder", "目录") : formatBytes(entry.size)}
                                            {entry.modtime ? ` · ${getLastModifiedTime(entry.modtime, isChinese)}` : ""}
                                        </div>
                                    </div>
                                </button>
                                <button
                                    type="button"
                                    aria-label={ui("Open " + entry.name, "打开 " + entry.name)}
                                    title={entry.isdir ? ui("Open folder", "进入目录") : ui("Open file", "打开文件")}
                                    onClick={() => openEntry(entry)}
                                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs text-muted hover:bg-white/10 hover:text-primary transition-colors cursor-pointer"
                                >
                                    <i className="fa fa-chevron-right text-[10px]" aria-hidden="true" />
                                </button>
                            </div>
                        );
                    })
                )}
            </div>

            {events.length > 0 && (
                <details className="text-[11px] text-muted">
                    <summary className="cursor-pointer hover:text-secondary">
                        {ui("Connection log", "连接记录")} ({events.length})
                    </summary>
                    <ol className="mt-1.5 max-h-24 overflow-y-auto space-y-0.5 rounded bg-black/30 p-2 font-mono text-[10px]">
                        {events.map((line, i) => (
                            <li key={i} className="break-all">
                                {line}
                            </li>
                        ))}
                    </ol>
                </details>
            )}
        </section>
    );
}

export function Transfers({
    env,
    hosts,
    config,
    onEditorStatusChange,
    onTransferBusyChange,
}: {
    env: TermoveEnv;
    hosts: string[];
    config?: string;
    onEditorStatusChange?: (id: string, state: { dirty: boolean; saving: boolean } | null) => void;
    onTransferBusyChange?: (busy: boolean) => void;
}) {
    const ui = useUiText();
    const fullConfig = useAtomValue(env.atoms?.fullConfigAtom ?? EmptyFullConfigAtom);
    const allConnStatus = useAtomValue(env.atoms?.allConnStatus ?? EmptyConnStatusAtom);
    const savedConnections: Record<string, ConnKeywords> = config ? {} : { ...(fullConfig?.connections ?? {}) };
    if (!config) {
        for (const status of allConnStatus ?? []) {
            const name = status?.connection;
            if (
                name &&
                status?.connected &&
                status?.status === "connected" &&
                name !== "local" &&
                !name.startsWith("local:") &&
                !name.includes("://") &&
                savedConnections[name] == null
            ) {
                savedConnections[name] = {};
            }
        }
    }
    const choices = savedSessionConnections(hosts, savedConnections);
    const [left, setLeft] = useState<Location>({ host: "", dir: "~" });
    const [right, setRight] = useState<Location>({ host: "", dir: "~" });
    const [a, setA] = useState<FileInfo[]>([]);
    const [b, setB] = useState<FileInfo[]>([]);
    const [version, refresh] = useState(0);
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(false);
    const [retry, setRetry] = useState<Job[]>([]);
    const [newName, setNewName] = useState("");
    const [log, setLog] = useState<string[]>([]);
    const controller = useRef<AbortController>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const [isStacked, setIsStacked] = useState(false);

    useEffect(() => {
        const el = gridRef.current;
        if (!el || typeof ResizeObserver === "undefined") {
            return;
        }
        const update = () => setIsStacked(el.clientWidth > 0 && el.clientWidth < 600);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => () => controller.current?.abort(), []);
    useEffect(() => {
        onTransferBusyChange?.(busy);
        return () => {
            onTransferBusyChange?.(false);
        };
    }, [busy, onTransferBusyChange]);

    async function start(jobs: Job[]) {
        if (controller.current) return;
        controller.current = new AbortController();
        setBusy(true);
        setRetry([]);
        setNewName("");
        let index = 0;
        try {
            for (; index < jobs.length; index++) {
                const job = jobs[index];
                setStatus(ui("Copying ", "正在复制 ") + job.entry.name);
                await transferTree(env, job, controller.current.signal, setStatus);
                const result =
                    describe(job.from, choices) +
                    "/" +
                    job.entry.name +
                    " → " +
                    describe(job.to, choices) +
                    "/" +
                    (job.name || job.entry.name);
                setLog((items) => [result, ...items].slice(0, 100));
                setStatus(ui("Copied ", "已复制 ") + job.entry.name);
            }
            refresh((n) => n + 1);
        } catch (e) {
            const detail = controller.current.signal.aborted ? ui("Transfer cancelled", "传输已取消") : String(e);
            setStatus(detail);
            setLog((items) => [jobs[index].entry.name + " · " + detail, ...items].slice(0, 100));
            setRetry(jobs.slice(index));
        } finally {
            controller.current = null;
            setBusy(false);
        }
    }

    const paneATitle = isStacked ? ui("Top folder", "上方目录") : ui("Left folder", "左侧目录");
    const paneBTitle = isStacked ? ui("Bottom folder", "下方目录") : ui("Right folder", "右侧目录");

    return (
        <div className="space-y-3">
            <div ref={gridRef} className="grid grid-cols-1 @w600:grid-cols-2 gap-3">
                <TransferPane
                    env={env}
                    title={paneATitle}
                    hosts={choices}
                    location={left}
                    change={setLeft}
                    version={version}
                    selection={a}
                    select={setA}
                    config={config}
                    locked={busy}
                    onEditorStatusChange={onEditorStatusChange}
                />
                <TransferPane
                    env={env}
                    title={paneBTitle}
                    hosts={choices}
                    location={right}
                    change={setRight}
                    version={version}
                    selection={b}
                    select={setB}
                    config={config}
                    locked={busy}
                    onEditorStatusChange={onEditorStatusChange}
                />
            </div>

            {(a.length > 0 || b.length > 0) && (
                <div className="rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-primary space-y-1.5">
                    {a.length > 0 && (
                        <div
                            data-testid="transfer-direction-a"
                            className="whitespace-normal break-words leading-snug"
                            title={`${describe(left, choices)} (${a.length}) → ${describe(right, choices)}`}
                        >
                            <strong>{ui("Transfer direction:", "传输方向：")}</strong>{" "}
                            <span>{describe(left, choices)} ({a.length})</span>{" "}
                            <span className="text-accent font-semibold" aria-hidden="true">→</span>{" "}
                            <span>{describe(right, choices)}</span>
                        </div>
                    )}
                    {b.length > 0 && (
                        <div
                            data-testid="transfer-direction-b"
                            className="whitespace-normal break-words leading-snug"
                            title={`${describe(right, choices)} (${b.length}) → ${describe(left, choices)}`}
                        >
                            <strong>{ui("Transfer direction:", "传输方向：")}</strong>{" "}
                            <span>{describe(right, choices)} ({b.length})</span>{" "}
                            <span className="text-accent font-semibold" aria-hidden="true">→</span>{" "}
                            <span>{describe(left, choices)}</span>
                        </div>
                    )}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.025] px-3 py-2.5">
                <button
                    type="button"
                    disabled={busy || !a.length}
                    onClick={() =>
                        void start(
                            a.map((entry) => ({
                                from: left,
                                to: right,
                                fromSide: "left",
                                toSide: "right",
                                entry,
                            }))
                        )
                    }
                    className={RemotePrimaryBtnClass}
                >
                    <span>
                        {isStacked ? ui("Copy to bottom", "复制到下方") : ui("Copy to right", "复制到右侧")}
                        {a.length > 0 ? ` (${a.length})` : ""} {isStacked ? "↓" : "→"}
                    </span>
                </button>
                <button
                    type="button"
                    disabled={busy || !b.length}
                    onClick={() =>
                        void start(
                            b.map((entry) => ({
                                from: right,
                                to: left,
                                fromSide: "right",
                                toSide: "left",
                                entry,
                            }))
                        )
                    }
                    className={RemotePrimaryBtnClass}
                >
                    <span>
                        {isStacked ? "↑" : "←"} {isStacked ? ui("Copy to top", "复制到上方") : ui("Copy to left", "复制到左侧")}
                        {b.length > 0 ? ` (${b.length})` : ""}
                    </span>
                </button>
                {busy && (
                    <button
                        type="button"
                        onClick={() => controller.current?.abort()}
                        className={RemoteDangerBtnClass}
                    >
                        <i className="fa fa-stop text-[10px]" aria-hidden="true" />
                        <span>{ui("Cancel", "取消")}</span>
                    </button>
                )}
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => refresh((n) => n + 1)}
                    className={cn(RemoteSecondaryBtnClass, "ml-auto")}
                >
                    <i className="fa fa-rotate-right text-[10px]" aria-hidden="true" />
                    <span>{ui("Refresh", "刷新")}</span>
                </button>
            </div>

            {status && (
                <p role="status" className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-secondary">
                    {status}
                </p>
            )}

            {retry.length > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.08] p-3 space-y-2.5 text-xs">
                    <div className="font-medium text-amber-200 break-words">
                        {describe(retry[0].from, choices)}/{retry[0].entry.name} → {describe(retry[0].to, choices)} ·{" "}
                        {retry.length} {ui("remaining", "项剩余")}
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                        <label className="flex-1 min-w-[200px] flex flex-col gap-1 text-[11px] text-secondary">
                            {ui("Alternative destination name for this item (optional)", "为此项改用新的目标名称（可选）")}
                            <input
                                value={newName}
                                onChange={(e) => setNewName(e.target.value)}
                                placeholder={retry[0].entry.name}
                                className={RemoteInputClass}
                            />
                        </label>
                        <button
                            type="button"
                            onClick={() => {
                                void start(
                                    retry.map((job, i) => ({
                                        ...job,
                                        name: i === 0 && newName ? newName : job.name,
                                        from: resolveRetryLocation(job.from, job.fromSide, left, right),
                                        to: resolveRetryLocation(job.to, job.toSide, left, right),
                                    }))
                                );
                            }}
                            className={RemotePrimaryBtnClass}
                        >
                            {ui("Retry transfer", "重试传输")}
                        </button>
                    </div>
                </div>
            )}

            {log.length > 0 && (
                <details className="text-xs text-muted">
                    <summary className="cursor-pointer hover:text-secondary">
                        {ui("Transfer log", "传输记录")} ({log.length})
                    </summary>
                    <ol className="mt-1.5 max-h-32 overflow-y-auto space-y-1 rounded-lg border border-white/10 bg-black/30 p-2.5 font-mono text-[11px]">
                        {log.map((line, i) => (
                            <li key={i} className="break-all">
                                {line}
                            </li>
                        ))}
                    </ol>
                </details>
            )}
        </div>
    );
}
