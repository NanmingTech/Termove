// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useIsTabAndDocumentVisible } from "@/app/hook/useTabVisible";
import { globalStore } from "@/app/store/jotaiStore";
import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { describeSessionController } from "@/app/view/term/shared-session-state";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import type { ArchivedHost } from "./hostarchive";
import { HostArchiveView } from "./hostarchiveview";
import { PairDevice } from "./pairdevice";
import { RelayDevices } from "./relaydevices";
import {
    DefaultSessionConnection,
    isRelayHelperUrl,
    relaySecretName,
    savedSessionConnections,
    SessionConnection,
    validateSessionConnection,
} from "./sessionconfig";
import { connectionToShare, readRelayLink, readSessionLink } from "./sessionlink";
import { SessionsViewModel } from "./sessions-model";
import { connectionHint, taskStatus } from "./sessionwatch";
import { TeamAccess } from "./teamaccess";

export { SessionsViewModel };

export function SessionsView({ model }: { model: SessionsViewModel }) {
    const ui = useUiText();
    const isChinese = useIsUiChinese();
    const isTabVisible = useIsTabAndDocumentVisible();
    const [draft, setDraft] = useAtom(model.draft);
    const [hostName, setHostName] = useAtom(model.hostName);
    const rawHint = useAtomValue(model.message);
    const hintPair = useAtomValue(model.messagePair);
    const hint = hintPair ? ui(hintPair.en, hintPair.zh) : rawHint;
    const [deleteHost, setDeleteHost] = useState("");
    const [preview, setPreview] = useState<{ id: string; text: string }>();
    const [confirmTask, setConfirmTask] = useState<{ item: SessionInfo; end: boolean }>();
    const [name, setName] = useAtom(model.name);
    const [cwd, setCwd] = useAtom(model.cwd);
    const [chosen, setChosen] = useAtom(model.chosen);
    const [editing, setEditing] = useAtom(model.editing);
    const [advanced, setAdvanced] = useAtom(model.advanced);
    const knownConnections = useAtomValue(model.knownConnections);
    const fullConfig = useAtomValue(model.env.atoms.fullConfigAtom);
    const block = useAtomValue(model.env.wos.getTermoveObjectAtom<Block>("block:" + model.blockId));
    const linkedId = block?.meta?.["session:task"] as string;
    const choices = savedSessionConnections(knownConnections, fullConfig?.connections);
    const [search, setSearch] = useState("");
    const [pair, setPair] = useState<string>(null);
    const [teamTask, setTeamTask] = useState("");
    const [relayDevices, setRelayDevices] = useState(false);
    const [link, setLink] = useState("");
    const [importing, setImporting] = useState(false);
    const [targetId, setTargetId] = useState("");
    const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (!linkedId) return;
        setChosen(block.meta.connection || "local");
        setTargetId(linkedId);
    }, [linkedId]);
    const [importGroup, setImportGroup] = useState("");
    const [importedHosts, setImportedHosts] = useState<ArchivedHost[]>([]);
    const [importingHost, setImportingHost] = useState<ArchivedHost>();
    function reviewLink(source: string, group = "") {
        if (/^termove:\/\/relay\/v1(?:\?|$)/i.test(source.trim())) {
            const relayImported = readRelayLink(source);
            model.addConnection();
            setDraft({
                ...DefaultSessionConnection,
                mode: "relay",
                relayEndpoint: relayImported.endpoint,
                relayToken: "",
            });
            setTargetId(relayImported.sessionId || "");
            setImportGroup(group);
            setPair(null);
            setImporting(false);
            setLink("");
            return;
        }
        const imported = readSessionLink(source);
        model.addConnection();
        setDraft(imported.draft);
        setTargetId(imported.sessionId || "");
        setImportGroup(group);
        setPair(null);
        setImporting(false);
        setLink("");
    }
    const [groups, setGroups] = useState<Record<string, string>>(() => {
        try {
            return JSON.parse(localStorage.getItem("termove:hostgroups") || "{}") || {};
        } catch {
            return {};
        }
    });
    const groupName = (id: string) => (typeof groups[id] === "string" ? groups[id] : "");
    const matching = choices.filter((item) =>
        (item.label + " " + groupName(item.value)).toLowerCase().includes(search.toLowerCase())
    );
    useEffect(() => {
        if (!search.trim() || !chosen || chosen === "local") return;
        if (!matching.some((item) => item.value === chosen)) {
            setChosen(matching[0]?.value ?? "local");
            globalStore.set(model.connected, false);
        }
    }, [search, chosen, matching]);
    const openedConnection = useAtomValue(model.connection);
    const helper = useAtomValue(model.helper);
    const isRelayConnection = Boolean(
        openedConnection &&
            (fullConfig?.connections?.[openedConnection]?.["relay:endpoint"]?.trim() || isRelayHelperUrl(helper))
    );
    useEffect(() => {
        void model.run(() => model.loadConnections());
    }, [model]);
    const busy = useAtomValue(model.busy);
    const error = useAtomValue(model.error);
    const connected = useAtomValue(model.connected);
    useEffect(() => {
        setPreview(undefined);
        setConfirmTask(undefined);
    }, [openedConnection]);
    useEffect(() => {
        if (connected && resultsHeadingRef.current) {
            resultsHeadingRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
            resultsHeadingRef.current.focus({ preventScroll: true });
        }
    }, [connected, openedConnection]);
    const sessions = useAtomValue(model.sessions);
    const [watches, setWatches] = useState<SessionWatchStatus[]>([]);
    const [watchError, setWatchError] = useState("");
    useEffect(() => {
        if (!isTabVisible) {
            return;
        }
        let active = true;
        const refresh = () =>
            model.env.electron
                .sessionWatches({ op: "list" })
                .then((items) => {
                    if (active) {
                        setWatches(items);
                        setWatchError("");
                    }
                })
                .catch((e) => {
                    if (active) setWatchError(String(e));
                });
        void refresh();
        const timer = setInterval(refresh, 5000);
        return () => {
            active = false;
            clearInterval(timer);
        };
    }, [model, isTabVisible]);
    async function watch(action: SessionWatchAction) {
        try {
            setWatchError("");
            setWatches(await model.env.electron.sessionWatches(action));
        } catch (e) {
            setWatchError(String(e));
        }
    }
    const fieldClass = "w-full rounded border border-border bg-transparent px-3 py-2 focus:outline-accent";
    const buttonClass =
        "bg-accent/80 text-primary rounded px-3 py-2 hover:bg-accent transition-colors cursor-pointer disabled:opacity-50";
    const secondaryBtnClass =
        "cursor-pointer rounded border border-border px-3 py-2 text-primary transition-colors hover:bg-hover disabled:opacity-50";
    const field = (key: keyof SessionConnection, label: string, placeholder = "") => (
        <label className="flex flex-col gap-1 text-sm">
            {label}
            <input
                className={fieldClass}
                value={draft[key]}
                disabled={busy}
                placeholder={placeholder}
                onChange={(e) => {
                    setDraft({ ...draft, [key]: e.target.value });
                    globalStore.set(model.connected, false);
                }}
            />
        </label>
    );

    const activeHostDisplay =
        openedConnection
            ? choices.find((item) => item.value === openedConnection)?.label || openedConnection
            : ui("This computer", "这台电脑");

    return (
        <div className="@container w-full min-w-0 flex-1 h-full overflow-auto p-4 text-primary">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
                <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
                    <div>
                        <h2 className="text-lg font-semibold">
                            {ui("Cross-device sessions", "跨设备会话")}
                        </h2>
                        <p className="mt-1 text-sm text-secondary">
                            {ui(
                                "Persistent sessions stay running on the host after you disconnect or quit. Ordinary local terminal tabs end when closed. Desktop & Android can connect over SSH; iPhone/iPad (local Xcode build, no public download yet) & Android also support an authenticated personal HTTPS relay.",
                                "持久会话在断开或退出后仍留在主机继续运行（普通本地终端会在关闭或退出时结束）。桌面与 Android 支持 SSH 直连或跳板；iPhone/iPad（本地 Xcode 构建，尚无公开下载）与 Android 可通过个人 HTTPS 中继接续。"
                            )}
                        </p>
                    </div>
                </header>

                <div className="grid grid-cols-1 gap-5 @w800:grid-cols-[minmax(300px,380px)_minmax(0,1fr)] items-start">
                    {/* Left Column: Host selection, management, Tailscale & notifications */}
                    <div className="flex flex-col gap-4 rounded-lg border border-border bg-black/10 p-4">
                        <h3 className="text-sm font-semibold text-primary">
                            {ui("1. Choose or add a host", "1. 选择或添加主机")}
                        </h3>
                        {!editing ? (
                            <>
                                <label className="flex flex-col gap-1 text-sm">
                                    {ui("Find a host or group", "搜索主机或分组")}
                                    <input
                                        className={fieldClass}
                                        type="search"
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                    />
                                </label>
                                <label className="flex flex-col gap-1 text-sm">
                                    {ui("Host", "目标主机")}
                                    <select
                                        className={fieldClass}
                                        value={chosen}
                                        disabled={busy}
                                        onChange={(e) => {
                                            setChosen(e.target.value);
                                            setPair(null);
                                            setTargetId("");
                                            globalStore.set(model.connected, false);
                                            globalStore.set(model.error, "");
                                        }}
                                    >
                                        <option value="" disabled>
                                            {ui("Choose a connection", "选择连接")}
                                        </option>
                                        <option value="local">
                                            {ui("This computer — host a session", "这台电脑 · 托管持久会话")}
                                        </option>
                                        {matching.map((item) => (
                                            <option key={item.value} value={item.value}>
                                                {groupName(item.value) ? groupName(item.value) + " · " : ""}
                                                {item.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {chosen && chosen !== "local" && (
                                    <label className="flex flex-col gap-1 text-sm">
                                        {ui("Host group", "主机分组")}
                                        <input
                                            className={fieldClass}
                                            value={groupName(chosen)}
                                            maxLength={64}
                                            onChange={(e) => {
                                                const next = { ...groups, [chosen]: e.target.value };
                                                setGroups(next);
                                                localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                                            }}
                                        />
                                    </label>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        className={buttonClass}
                                        disabled={busy || !chosen}
                                        onClick={() => model.run(() => model.connectSelected())}
                                    >
                                        {busy
                                            ? ui("Connecting…", "正在连接…")
                                            : ui("Connect and list sessions", "连接并查看会话")}
                                    </button>
                                    <button
                                        type="button"
                                        className={secondaryBtnClass}
                                        disabled={busy || !chosen}
                                        onClick={() =>
                                            model.run(() => model.openFiles(chosen === "local" ? "" : chosen, "~"))
                                        }
                                    >
                                        <i className="fa-solid fa-folder-open mr-1.5" aria-hidden="true" />
                                        {ui("Open files (Host)", "打开文件（主机）")}
                                    </button>
                                </div>
                                <div className="flex flex-wrap gap-3 text-sm">
                                    <button
                                        type="button"
                                        className="cursor-pointer text-accent disabled:opacity-50"
                                        disabled={busy}
                                        onClick={() => {
                                            setImportGroup("");
                                            setTargetId("");
                                            model.addConnection();
                                        }}
                                    >
                                        {ui("Add host", "添加主机")}
                                    </button>
                                    <button
                                        type="button"
                                        className="cursor-pointer text-accent disabled:opacity-50"
                                        disabled={busy}
                                        onClick={() => model.run(() => model.loadConnections())}
                                    >
                                        {ui("Refresh list", "刷新列表")}
                                    </button>
                                    <button
                                        type="button"
                                        className="cursor-pointer text-accent"
                                        onClick={() => setImporting(!importing)}
                                    >
                                        {ui("Import link…", "导入连接链接…")}
                                    </button>
                                </div>
                                {importing && (
                                    <div className="flex flex-col gap-2 rounded border border-border p-3">
                                        <label className="flex flex-col gap-1 text-sm">
                                            {ui("Termove link", "Termove 链接")}
                                            <input
                                                className={fieldClass}
                                                value={link}
                                                onChange={(e) => setLink(e.target.value)}
                                            />
                                        </label>
                                        <button
                                            type="button"
                                            className={buttonClass}
                                            onClick={() => {
                                                try {
                                                    reviewLink(link);
                                                } catch (err) {
                                                    globalStore.set(model.error, err.message);
                                                }
                                            }}
                                        >
                                            {ui("Review connection", "检查连接")}
                                        </button>
                                    </div>
                                )}
                                {chosen && chosen !== "local" && fullConfig?.connections?.[chosen] && (
                                    <div className="flex flex-wrap gap-3 text-sm">
                                        <button
                                            type="button"
                                            className="cursor-pointer text-secondary hover:text-primary"
                                            disabled={busy}
                                            onClick={() => {
                                                const config = fullConfig.connections[chosen];
                                                const firstJump = config["ssh:proxyjump"]?.[0] || "";
                                                const internalJump =
                                                    firstJump === `${chosen}-jump` ||
                                                    Boolean(
                                                        firstJump &&
                                                            fullConfig.connections?.[firstJump]?.["display:hidden"]
                                                    );
                                                const jumpCfg = firstJump
                                                    ? fullConfig.connections?.[firstJump]
                                                    : undefined;
                                                model.addConnection();
                                                model.savedAlias = chosen;
                                                setDraft({
                                                    ...connectionToShare(chosen, fullConfig.connections),
                                                    identity: config["ssh:identityfile"]?.[0] || "",
                                                    jumpConnection: internalJump ? "" : firstJump,
                                                    jumpIdentity: internalJump
                                                        ? jumpCfg?.["ssh:identityfile"]?.[0] || ""
                                                        : "",
                                                });
                                                setHostName(config["display:name"] || "");
                                                setImportGroup(groups[chosen] || "");
                                            }}
                                        >
                                            {ui("Edit saved host", "编辑已保存的主机")}
                                        </button>
                                        <button
                                            type="button"
                                            className="cursor-pointer text-red-400 hover:text-red-300"
                                            disabled={busy}
                                            onClick={() => setDeleteHost(chosen)}
                                        >
                                            {ui("Remove saved host…", "移除已保存的主机…")}
                                        </button>
                                    </div>
                                )}
                                {deleteHost && (
                                    <div role="group" className="flex flex-col gap-2 rounded border border-red-400/40 bg-red-500/10 p-3 text-sm">
                                        <p>
                                            {ui("Remove", "移除")}{" "}
                                            {choices.find((c) => c.value === deleteHost)?.label || deleteHost}{" "}
                                            {ui(
                                                "from Termove? Existing host sessions keep running.",
                                                "？现有主机会话会继续运行。"
                                            )}
                                        </p>
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                className="cursor-pointer rounded bg-red-600/80 px-3 py-1 text-white hover:bg-red-600"
                                                disabled={busy}
                                                onClick={() =>
                                                    model.run(async () => {
                                                        await model.env.rpc
                                                            .ConnDisconnectCommand(TabRpcClient, deleteHost, {
                                                                timeout: 10000,
                                                            })
                                                            .catch(() => {});
                                                        await model.env.rpc
                                                            .SetSecretsCommand(TabRpcClient, {
                                                                [relaySecretName(deleteHost)]: null,
                                                            })
                                                            .catch(() => {});
                                                        await model.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {
                                                            host: deleteHost,
                                                            remove: true,
                                                            metamaptype: {},
                                                        });
                                                        const internalJump = `${deleteHost}-jump`;
                                                        if (fullConfig?.connections?.[internalJump]) {
                                                            await model.env.rpc
                                                                .ConnDisconnectCommand(TabRpcClient, internalJump, {
                                                                    timeout: 10000,
                                                                })
                                                                .catch(() => {});
                                                            await model.env.rpc.SetConnectionsConfigCommand(
                                                                TabRpcClient,
                                                                {
                                                                    host: internalJump,
                                                                    remove: true,
                                                                    metamaptype: {},
                                                                }
                                                            );
                                                        }
                                                        const next = { ...groups };
                                                        delete next[deleteHost];
                                                        setGroups(next);
                                                        localStorage.setItem(
                                                            "termove:hostgroups",
                                                            JSON.stringify(next)
                                                        );
                                                        setChosen("local");
                                                        setDeleteHost("");
                                                        globalStore.set(model.connected, false);
                                                        await model.loadConnections();
                                                        globalStore.set(
                                                            model.message,
                                                            ui("Saved host removed.", "已移除保存的主机。")
                                                        );
                                                    })
                                                }
                                            >
                                                {ui("Confirm removal", "确认移除")}
                                            </button>
                                            <button
                                                type="button"
                                                className={secondaryBtnClass}
                                                onClick={() => setDeleteHost("")}
                                            >
                                                {ui("Cancel", "取消")}
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {choices.length === 0 && (
                                    <p className="text-xs text-secondary">
                                        {ui(
                                            "No saved SSH hosts yet. You can host a local persistent session now or add a remote host.",
                                            "尚未保存远程 SSH 主机。可以直接在本机创建持久会话，或先添加一台远程主机。"
                                        )}
                                    </p>
                                )}
                                {chosen === "local" && (
                                    <p className="text-xs text-secondary">
                                        {ui(
                                            "To continue from your phone, enable SSH (Android) or configure your personal HTTPS relay (iOS / Android) on a reachable network.",
                                            "要在手机接续本机会话，请先在手机可访问的网络上启用 SSH（Android）或配置个人 HTTPS 中继（iOS / Android）。"
                                        )}
                                    </p>
                                )}
                                <HostArchiveView
                                    choices={choices}
                                    configs={fullConfig?.connections}
                                    groups={groups}
                                    imported={importedHosts}
                                    setImported={setImportedHosts}
                                    save={async (_name, data) =>
                                        (await model.env.electron.remoteTools({ op: "save-host-archive", archive: data }))
                                            .saved
                                    }
                                    importAll={async () => {
                                        let pending = [...importedHosts];
                                        const next = { ...groups };
                                        for (const host of importedHosts) {
                                            model.addConnection();
                                            setDraft(readSessionLink(host.link).draft);
                                            setHostName(host.name);
                                            await model.connect(true);
                                            next[model.savedAlias] = host.group || "";
                                            setGroups({ ...next });
                                            localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                                            pending = pending.slice(1);
                                            setImportedHosts(pending);
                                        }
                                    }}
                                    review={(h) => {
                                        reviewLink(h.link, h.group);
                                        setHostName(h.name);
                                        setImportingHost(h);
                                    }}
                                />
                            </>
                        ) : (
                            <div className="flex flex-col gap-3 rounded border border-border p-3">
                                <h4 className="font-medium">{ui("Add connection", "添加连接")}</h4>
                                <label className="flex flex-col gap-1 text-sm">
                                    {ui("Connection path", "连接方式")}
                                    <select
                                        className={fieldClass}
                                        value={draft.mode}
                                        disabled={busy}
                                        onChange={(e) =>
                                            setDraft({ ...draft, mode: e.target.value as SessionConnection["mode"] })
                                        }
                                    >
                                        <option value="direct">{ui("Direct SSH to a host", "直接 SSH 到主机")}</option>
                                        <option value="jump">
                                            {ui("Through my Mac / SSH jump host", "通过 SSH 跳板连接")}
                                        </option>
                                        <option value="mac">
                                            {ui("SSH to my Mac (including Tailscale)", "SSH 到我的 Mac（包括 Tailscale）")}
                                        </option>
                                        <option value="relay">
                                            {ui("Personal Relay (HTTPS)", "个人中继（HTTPS）")}
                                        </option>
                                    </select>
                                </label>
                                {draft.mode === "relay" ? (
                                    <div className="grid grid-cols-1 gap-3">
                                        <label className="flex flex-col gap-1 text-sm">
                                            {ui("Personal Relay HTTPS URL", "个人中继 HTTPS 地址")}
                                            <input
                                                className={fieldClass}
                                                value={draft.relayEndpoint || ""}
                                                disabled={busy}
                                                placeholder="https://relay.example.com:9443"
                                                onChange={(e) => {
                                                    setDraft({ ...draft, relayEndpoint: e.target.value });
                                                    globalStore.set(model.connected, false);
                                                }}
                                            />
                                        </label>
                                        <label className="flex flex-col gap-1 text-sm">
                                            {ui("Device credential token", "设备访问凭据（Token）")}
                                            <input
                                                type="password"
                                                className={fieldClass}
                                                value={draft.relayToken || ""}
                                                disabled={busy}
                                                placeholder={ui("Paste owner device token", "粘贴主人设备配对凭据")}
                                                onChange={(e) => {
                                                    setDraft({ ...draft, relayToken: e.target.value });
                                                    globalStore.set(model.connected, false);
                                                }}
                                            />
                                        </label>
                                        <p className="text-xs text-secondary">
                                            {ui(
                                                "Personal Relay credentials stay stored in your local encrypted secret store and are rejected immediately if revoked on the host.",
                                                "个人中继凭据保存在本机加密密钥库中；若主机端撤销该设备，文件与会话请求将立即被拒绝。"
                                            )}
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="grid grid-cols-1 gap-3">
                                            {field(
                                                "host",
                                                ui("Target host", "目标主机"),
                                                ui("server.example.com / Tailscale IP", "例如：server.example.com 或内网 IP")
                                            )}
                                            {field("user", ui("Target SSH user", "目标 SSH 用户"))}
                                        </div>
                                        {draft.mode === "jump" && (
                                            <>
                                                <label className="flex flex-col gap-1 text-sm">
                                                    {ui("Mac / jump host", "SSH 跳板")}
                                                    <select
                                                        className={fieldClass}
                                                        value={draft.jumpConnection || ""}
                                                        disabled={busy}
                                                        onChange={(e) =>
                                                            setDraft({ ...draft, jumpConnection: e.target.value })
                                                        }
                                                    >
                                                        <option value="">{ui("Add a new jump host", "添加新跳板")}</option>
                                                        {choices
                                                            .filter((item) => item.value !== model.savedAlias)
                                                            .map((item) => (
                                                                <option key={item.value} value={item.value}>
                                                                    {item.label}
                                                                </option>
                                                            ))}
                                                    </select>
                                                </label>
                                                {!draft.jumpConnection && (
                                                    <div className="grid grid-cols-1 gap-3">
                                                        {field(
                                                            "jumpHost",
                                                            ui("Jump host", "跳板主机"),
                                                            ui("Tailscale address or hostname", "例如：跳板机域名或 Tailscale 地址")
                                                        )}
                                                        {field("jumpUser", ui("Jump SSH user", "跳板 SSH 用户"))}
                                                    </div>
                                                )}
                                                <p className="text-xs text-secondary">
                                                    {ui(
                                                        "A saved jump host uses its existing SSH authentication. Your jump host must stay online and allow forwarding.",
                                                        "已保存的跳板沿用原来的 SSH 身份验证。跳板须在线并允许转发。"
                                                    )}
                                                </p>
                                            </>
                                        )}
                                        <button
                                            type="button"
                                            className="self-start cursor-pointer text-sm text-accent"
                                            disabled={busy}
                                            onClick={() => setAdvanced(!advanced)}
                                        >
                                            {advanced
                                                ? ui("Hide advanced options", "收起高级选项")
                                                : ui("Advanced options · ports & keys", "高级选项 · 端口与密钥")}
                                        </button>
                                        {advanced && (
                                            <div className="grid grid-cols-1 gap-3">
                                                {field("port", ui("Target port", "目标端口"))}
                                                {field(
                                                    "identity",
                                                    ui("Target identity file (optional)", "目标身份文件（可选）"),
                                                    "~/.ssh/id_ed25519"
                                                )}
                                                {draft.mode === "jump" && !draft.jumpConnection && (
                                                    <>
                                                        {field("jumpPort", ui("Jump port", "跳板端口"))}
                                                        {field(
                                                            "jumpIdentity",
                                                            ui("Jump identity file (optional)", "跳板身份文件（可选）")
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </>
                                )}
                                <label className="flex flex-col gap-1 text-sm">
                                    {ui("Host name", "主机名称")}
                                    <input
                                        className={fieldClass}
                                        value={hostName}
                                        onChange={(e) => setHostName(e.target.value)}
                                    />
                                </label>
                                <label className="flex flex-col gap-1 text-sm">
                                    {ui("Host group", "主机分组")}
                                    <input
                                        className={fieldClass}
                                        value={importGroup}
                                        onChange={(e) => setImportGroup(e.target.value)}
                                    />
                                </label>
                                <div className="flex flex-wrap gap-2">
                                    {draft.mode !== "relay" && (
                                        <button
                                            type="button"
                                            className={secondaryBtnClass}
                                            disabled={busy}
                                            onClick={() =>
                                                model.run(async () => {
                                                    validateSessionConnection(draft);
                                                    let endpoint = draft.host;
                                                    let port = draft.port;
                                                    if (draft.mode === "jump") {
                                                        if (draft.jumpConnection) {
                                                            const jumpShare = connectionToShare(
                                                                draft.jumpConnection,
                                                                fullConfig?.connections
                                                            );
                                                            endpoint = jumpShare.host || draft.jumpConnection;
                                                            port = jumpShare.port || "22";
                                                        } else {
                                                            endpoint = draft.jumpHost;
                                                            port = draft.jumpPort;
                                                        }
                                                    }
                                                    const result = await model.env.electron.remoteTools({
                                                        op: "diagnose",
                                                        host: endpoint,
                                                        port: Number(port),
                                                    });
                                                    model.setBilingualMessage(
                                                        result.message +
                                                            " SSH authentication is checked when connecting.",
                                                        result.message + " 连接时将进一步验证 SSH 登录凭据。"
                                                    );
                                                })
                                            }
                                        >
                                            {ui("Test TCP", "测试 TCP")}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className={secondaryBtnClass}
                                        disabled={busy}
                                        onClick={() =>
                                            model.run(async () => {
                                                await model.connect(true);
                                                if (importingHost) {
                                                    setImportedHosts(importedHosts.filter((h) => h !== importingHost));
                                                    setImportingHost(undefined);
                                                }
                                                const next = { ...groups, [model.savedAlias]: importGroup.trim() };
                                                setGroups(next);
                                                localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                                            })
                                        }
                                    >
                                        {ui("Save host", "保存主机")}
                                    </button>
                                    <button
                                        type="button"
                                        className={buttonClass}
                                        disabled={busy}
                                        onClick={() =>
                                            model.run(async () => {
                                                await model.connect();
                                                if (importingHost) {
                                                    setImportedHosts(importedHosts.filter((h) => h !== importingHost));
                                                    setImportingHost(undefined);
                                                }
                                                if (model.savedAlias) {
                                                    const next = { ...groups, [model.savedAlias]: importGroup.trim() };
                                                    setGroups(next);
                                                    localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                                                    setImportGroup("");
                                                }
                                            })
                                        }
                                    >
                                        {ui("Save and connect", "保存并连接")}
                                    </button>
                                    <button
                                        type="button"
                                        className="cursor-pointer px-3 py-2 text-secondary hover:text-primary disabled:opacity-50"
                                        disabled={busy}
                                        onClick={() => {
                                            setEditing(false);
                                            setTargetId("");
                                            globalStore.set(model.error, "");
                                            setImportingHost(undefined);
                                        }}
                                    >
                                        {ui("Cancel", "取消")}
                                    </button>
                                </div>
                            </div>
                        )}

                        <details className="rounded border border-border px-3 py-2 text-sm">
                            <summary className="cursor-pointer font-medium">
                                {ui(`Task notifications (${watches.length})`, `任务通知（${watches.length}）`)}
                            </summary>
                            <p className="mt-2 text-xs text-secondary">
                                {ui(
                                    "Watches stay active across tabs and windows until you quit Termove. Reconnect an offline host to resume checks.",
                                    "退出 Termove 前，应用会跨标签和窗口持续检查。离线主机重连后可继续检查；期间的事件可能遗漏。"
                                )}
                            </p>
                            {watches.map((w) => (
                                <div
                                    key={w.connection + "|" + w.id}
                                    className="mt-2 flex flex-wrap items-start justify-between gap-2 border-t border-border pt-2 text-xs"
                                >
                                    <div>
                                        <strong>{w.name}</strong> · {w.connection || ui("This computer", "本机")} ·{" "}
                                        {w.id.slice(0, 8)}
                                        <div>
                                            {w.availability === "offline"
                                                ? ui("Host disconnected; monitoring paused.", "主机已断开，监测已暂停。")
                                                : w.availability === "missing"
                                                  ? ui(
                                                        "Task no longer listed; final state may be unavailable.",
                                                        "主机列表中已不存在该任务，最终退出状态可能不可用。"
                                                    )
                                                  : w.status}
                                        </div>
                                        {w.gap && (
                                            <div className="text-secondary">
                                                {ui("Monitoring had a gap. Last observed ", "监测曾中断。最后观察时间：")}
                                                {new Date(w.lastSeen).toLocaleString()}
                                            </div>
                                        )}
                                        {w.lastEvent &&
                                            (w.availability !== "observed" || w.lastEvent !== w.status) && (
                                                <div>{w.lastEvent}</div>
                                            )}
                                    </div>
                                    <button
                                        type="button"
                                        className="cursor-pointer text-accent"
                                        onClick={() =>
                                            watch({ op: "unsubscribe", connection: w.connection, id: w.id })
                                        }
                                    >
                                        {ui("Stop watching", "停止关注")}
                                    </button>
                                </div>
                            ))}
                        </details>
                        {watchError && (
                            <p role="alert" className="text-xs text-red-400">
                                {watchError}
                            </p>
                        )}

                        <details className="rounded border border-border px-3 py-2 text-sm">
                            <summary className="cursor-pointer font-medium">
                                {ui("Private network / Tailscale guide", "私有网络 / Tailscale 指南")}
                            </summary>
                            <div className="mt-2 flex flex-col gap-2 text-xs text-secondary">
                                <p>
                                    {ui(
                                        "Install Tailscale on your phone and host computer, join the same network, and use the host's Tailscale IP or DNS name over SSH (Android/Desktop) or Personal Relay (iOS/Android).",
                                        "在手机和主机电脑安装 Tailscale 并加入同一网络后，可使用主机的 Tailscale IP 或 DNS 名称通过 SSH（Android/桌面）或个人中继（iOS/Android）连接。"
                                    )}
                                </p>
                                <button
                                    type="button"
                                    className={secondaryBtnClass}
                                    onClick={() => model.env.electron.openExternal("https://tailscale.com/download")}
                                >
                                    {ui("Tailscale installation and sign-in", "安装并登录 Tailscale")}
                                </button>
                            </div>
                        </details>
                    </div>

                    {/* Right Column: Always-visible results, prominent Create Session, and active session controls */}
                    <div className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-black/10 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3
                                ref={resultsHeadingRef}
                                tabIndex={-1}
                                className="text-base font-semibold text-primary focus:outline-none"
                            >
                                {connected
                                    ? ui(`2. Sessions on ${activeHostDisplay}`, `2. ${activeHostDisplay} 上的持久会话`)
                                    : ui("2. Host sessions & creation", "2. 持久会话列表与新建")}
                            </h3>
                            {connected && (
                                <div className="flex flex-wrap items-center gap-3 text-sm">
                                    <button
                                        type="button"
                                        className="cursor-pointer text-accent disabled:opacity-50"
                                        disabled={busy}
                                        onClick={() => model.run(() => model.refresh())}
                                    >
                                        {ui("Refresh", "刷新")}
                                    </button>
                                    <button
                                        type="button"
                                        className="cursor-pointer text-accent"
                                        onClick={() => {
                                            setRelayDevices(false);
                                            setPair("");
                                        }}
                                    >
                                        {ui("Share connection…", "分享连接…")}
                                    </button>
                                    {!isRelayConnection && (
                                        <button
                                            type="button"
                                            className="cursor-pointer text-accent disabled:opacity-50"
                                            disabled={busy}
                                            onClick={() => setRelayDevices(!relayDevices)}
                                        >
                                            {ui("Manage relay devices…", "管理中继设备…")}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        {linkedId && (
                            <p className="rounded border border-accent/40 bg-accent/10 px-3 py-2 text-sm">
                                {ui("Task notification ·", "任务通知 ·")}{" "}
                                {String(block.meta["session:title"] || linkedId)} ·{" "}
                                {String(block.meta["session:status"] || "")}
                                {ui(". Connect to view its latest output.", "。连接后查看最新输出。")}
                            </p>
                        )}
                        {hint && (
                            <p role="status" className="rounded border border-border bg-white/5 px-3 py-2 text-sm">
                                {hint}
                            </p>
                        )}
                        {error && (
                            <p
                                role="alert"
                                className="break-words rounded border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-400"
                            >
                                {connectionHint(error, draft.mode === "jump", isChinese)} {error}
                            </p>
                        )}

                        {!connected ? (
                            <div className="flex flex-col gap-3 rounded border border-dashed border-border p-5 text-sm text-secondary">
                                <p>
                                    {ui(
                                        "Choose a host on the left and click \"Connect and list sessions\" to inspect running persistent sessions or start a new one.",
                                        "请在左侧选择主机并点击「连接并查看会话」，即可在此处查看已有持久会话或新建可在手机继续的持久会话。"
                                    )}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        className={buttonClass}
                                        disabled={busy || !chosen}
                                        onClick={() => model.run(() => model.connectSelected())}
                                    >
                                        {busy
                                            ? ui("Connecting…", "正在连接…")
                                            : ui("Connect selected host now", "立即连接所选主机")}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                {!isRelayConnection && (
                                    <div className="flex flex-col gap-2.5 rounded-lg border border-accent/35 bg-accent/5 p-3.5">
                                        <div className="text-sm font-medium text-primary">
                                            {ui("Start a new persistent session", "新建持久会话")}
                                        </div>
                                        <div className="grid grid-cols-1 gap-2 @w500:grid-cols-2">
                                            <input
                                                aria-label={ui("Session name", "会话名称")}
                                                className={fieldClass}
                                                value={name}
                                                onChange={(e) => setName(e.target.value)}
                                                placeholder={ui("Session name (e.g. build / deploy)", "会话名称（如 build / deploy）")}
                                            />
                                            <input
                                                aria-label={ui("Working directory on host", "主机工作目录")}
                                                className={fieldClass}
                                                value={cwd}
                                                onChange={(e) => setCwd(e.target.value)}
                                                placeholder={ui(
                                                    "Working directory (empty = ~)",
                                                    "主机工作目录（留空则使用 ~）"
                                                )}
                                            />
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                className={buttonClass}
                                                disabled={busy}
                                                onClick={() => model.run(() => model.create())}
                                            >
                                                {ui("New persistent session", "新建持久会话")}
                                            </button>
                                            <button
                                                type="button"
                                                className={secondaryBtnClass}
                                                disabled={busy}
                                                onClick={() => model.run(() => model.open())}
                                            >
                                                {ui("Session menu / history / end task", "会话菜单、历史与结束任务")}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {relayDevices && (
                                    <RelayDevices
                                        key={openedConnection}
                                        env={model.env}
                                        connection={openedConnection}
                                        tasks={sessions}
                                        selectedTask={pair || ""}
                                        close={() => setRelayDevices(false)}
                                    />
                                )}
                                {pair !== null && !relayDevices && (
                                    <PairDevice
                                        key={pair + openedConnection}
                                        connection={openedConnection}
                                        configs={fullConfig?.connections}
                                        windows={/\.exe$/i.test(helper)}
                                        sessionId={pair}
                                        close={() => setPair(null)}
                                        relay={() => setRelayDevices(true)}
                                    />
                                )}
                                {targetId && (
                                    <p role="status" className="text-sm text-accent">
                                        {sessions.some((s) => s.id === targetId)
                                            ? ui("Linked task is highlighted below.", "下方已高亮显示链接中的任务。")
                                            : ui("Linked task was not found on this host.", "此主机上未找到链接中的任务。")}
                                    </p>
                                )}

                                <p className="text-xs text-secondary">
                                    {ui(
                                        "Take control disconnects any previous controller. Closing a persistent session panel only detaches; use End task to terminate the host process.",
                                        "接管会断开先前的控制设备。关闭持久会话面板仅断开连接；如需结束主机进程，请明确选择「结束任务」。"
                                    )}
                                </p>

                                {sessions.length === 0 ? (
                                    <p className="rounded border border-border p-4 text-sm text-secondary">
                                        {ui("No persistent sessions on this host yet. Create one above.", "此主机暂无持久会话，可在上方直接新建。")}
                                    </p>
                                ) : (
                                    <div className="flex flex-col gap-3">
                                        {sessions.map((item) => {
                                            const controllerDesc = describeSessionController(item).label;
                                            return (
                                                <div
                                                    key={item.id}
                                                    data-session-card={item.id}
                                                    className={`flex flex-col gap-3 rounded border p-3.5 ${
                                                        item.id === targetId ? "border-accent bg-accent/5" : "border-border"
                                                    }`}
                                                >
                                                    <div className="min-w-0 w-full">
                                                        <div className="truncate font-medium">{item.name}</div>
                                                        {item.cwd && (
                                                            <div className="truncate font-mono text-xs text-secondary">
                                                                {item.cwd}
                                                            </div>
                                                        )}
                                                        <div className="mt-0.5 text-xs text-secondary">
                                                            {taskStatus(item, isChinese)} · {controllerDesc} ·{" "}
                                                            {item.id.slice(0, 8)}
                                                            {item.pendingapprovals > 0 &&
                                                                ui(
                                                                    " · Awaiting team approval (" +
                                                                        item.pendingapprovals +
                                                                        ")",
                                                                    " · 待审批团队申请（" + item.pendingapprovals + "）"
                                                                )}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                    {item.running && (
                                                        <button
                                                            type="button"
                                                            className={buttonClass}
                                                            disabled={busy}
                                                            onClick={() => setConfirmTask({ item, end: false })}
                                                        >
                                                            {ui("Take over", "接管")}
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        className={secondaryBtnClass}
                                                        disabled={busy}
                                                        onClick={() =>
                                                            model.run(async () => {
                                                                const text = await model.env.rpc.SessionTaskCommand(
                                                                    TabRpcClient,
                                                                    {
                                                                        connection: openedConnection,
                                                                        id: item.id,
                                                                        action: "history",
                                                                    }
                                                                );
                                                                setPreview({ id: item.id, text });
                                                            })
                                                        }
                                                    >
                                                        {ui("Preview", "预览")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={secondaryBtnClass}
                                                        disabled={busy}
                                                        onClick={() =>
                                                            model.run(() =>
                                                                model.openFiles(openedConnection, item.cwd || "~")
                                                            )
                                                        }
                                                    >
                                                        <i className="fa-solid fa-folder-open mr-1.5" aria-hidden="true" />
                                                        {ui("Open files (Session dir)", "打开文件（会话目录）")}
                                                    </button>
                                                    {item.running && !isRelayConnection && (
                                                        <button
                                                            type="button"
                                                            className="cursor-pointer rounded border border-red-400/40 px-2.5 py-2 text-sm text-red-400 hover:bg-red-500/15"
                                                            onClick={() => setConfirmTask({ item, end: true })}
                                                        >
                                                            {ui("End task…", "结束任务…")}
                                                        </button>
                                                    )}
                                                    </div>
                                                    {preview?.id === item.id && (
                                                        <section className="w-full rounded border border-border bg-black/25 p-3">
                                                            <div className="mb-2 flex items-center justify-between gap-2">
                                                                <h4 className="text-sm font-medium">
                                                                    {ui("Recent output ·", "最近输出 ·")} {item.name}
                                                                </h4>
                                                                <div className="flex gap-2">
                                                                    {item.running && (
                                                                        <button
                                                                            type="button"
                                                                            className={buttonClass}
                                                                            onClick={() =>
                                                                                setConfirmTask({ item, end: false })
                                                                            }
                                                                        >
                                                                            {ui("Take control…", "接管…")}
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        className={secondaryBtnClass}
                                                                        onClick={() => setPreview(undefined)}
                                                                    >
                                                                        {ui("Close preview", "关闭预览")}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs">
                                                                {preview.text || ui("No output yet.", "暂无输出。")}
                                                            </pre>
                                                        </section>
                                                    )}
                                                    {confirmTask?.item.id === item.id && (
                                                        <div
                                                            role="group"
                                                            className="flex w-full flex-col gap-2 rounded border border-amber-400/40 bg-amber-500/10 p-3 text-sm"
                                                        >
                                                            <p>
                                                                {confirmTask.end
                                                                    ? ui(
                                                                          "End the process and its running work",
                                                                          "结束该进程及其正在执行的任务"
                                                                      )
                                                                    : ui(
                                                                          "Disconnect the current controller and take control",
                                                                          "断开当前控制设备并接管"
                                                                      )}{" "}
                                                                · {item.name} · {controllerDesc}
                                                            </p>
                                                            <div className="flex gap-2">
                                                                <button
                                                                    type="button"
                                                                    className={buttonClass}
                                                                    disabled={busy}
                                                                    onClick={() =>
                                                                        model.run(async () => {
                                                                            if (confirmTask.end) {
                                                                                await model.env.rpc.SessionTaskCommand(
                                                                                    TabRpcClient,
                                                                                    {
                                                                                        connection: openedConnection,
                                                                                        id: item.id,
                                                                                        action: "end",
                                                                                    }
                                                                                );
                                                                                model.setBilingualMessage(
                                                                                    "Termination requested for " +
                                                                                        item.name,
                                                                                    "已请求结束任务：" + item.name
                                                                                );
                                                                                await model.refresh();
                                                                            } else {
                                                                                await model.open(item.id, "attach");
                                                                            }
                                                                            setConfirmTask(undefined);
                                                                        })
                                                                    }
                                                                >
                                                                    {confirmTask.end
                                                                        ? ui("Confirm end task", "确认结束任务")
                                                                        : ui("Confirm takeover", "确认接管")}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className={secondaryBtnClass}
                                                                    onClick={() => setConfirmTask(undefined)}
                                                                >
                                                                    {ui("Cancel", "取消")}
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                    <div className="flex w-full flex-wrap items-center gap-4 border-t border-border/60 pt-2 text-xs">
                                                        <label className="flex cursor-pointer items-center gap-1.5">
                                                            <input
                                                                type="checkbox"
                                                                checked={watches.some(
                                                                    (w) =>
                                                                        w.connection === openedConnection &&
                                                                        w.id === item.id
                                                                )}
                                                                onChange={(e) =>
                                                                    watch({
                                                                        op: e.target.checked
                                                                            ? "subscribe"
                                                                            : "unsubscribe",
                                                                        connection: openedConnection,
                                                                        id: item.id,
                                                                    })
                                                                }
                                                            />
                                                            {ui("Notify me about this task", "关注此任务")}
                                                        </label>
                                                        <button
                                                            type="button"
                                                            className="cursor-pointer text-accent"
                                                            disabled={busy}
                                                            onClick={() => {
                                                                setRelayDevices(false);
                                                                setPair(item.id);
                                                            }}
                                                        >
                                                            {ui("Pair device…", "设备配对…")}
                                                        </button>
                                                        {!isRelayConnection && (
                                                            <button
                                                                type="button"
                                                                className="cursor-pointer text-accent"
                                                                disabled={busy}
                                                                aria-expanded={teamTask === item.id}
                                                                onClick={() =>
                                                                    setTeamTask(teamTask === item.id ? "" : item.id)
                                                                }
                                                            >
                                                                {ui("Team access…", "团队访问…")}
                                                            </button>
                                                        )}
                                                    </div>
                                                    {!isRelayConnection && teamTask === item.id && (
                                                        <TeamAccess
                                                            key={openedConnection + item.id}
                                                            env={model.env}
                                                            connection={openedConnection}
                                                            task={item}
                                                            close={() => setTeamTask("")}
                                                        />
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
