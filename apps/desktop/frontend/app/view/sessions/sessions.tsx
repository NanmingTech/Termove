// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useIsTabAndDocumentVisible } from "@/app/hook/useTabVisible";
import { globalStore } from "@/app/store/jotaiStore";
import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { HostArchiveView } from "./hostarchiveview";
import type { ArchivedHost } from "./hostarchive";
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
    useEffect(() => { setPreview(undefined); setConfirmTask(undefined); }, [openedConnection]);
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
    const fieldClass = "w-full rounded border border-white/20 bg-transparent px-3 py-2 focus:outline-accent";
    const buttonClass =
        "bg-accent/80 text-primary rounded px-3 py-2 hover:bg-accent transition-colors cursor-pointer disabled:opacity-50";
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
    return (
        <div className="h-full overflow-auto p-5 text-primary">
            <div className="mx-auto flex max-w-2xl flex-col gap-5">
                <div>
                    <h2 className="text-lg">{ui("Continue on another device", "在其他设备继续")}</h2>
                    <p className="mt-2 text-sm text-secondary">{ui("Sessions stay on your host when you disconnect. Connect from a computer or Android over SSH, or use your personal relay on iPhone, iPad or Android.", "断开后会话仍留在主机上。电脑和 Android 可使用 SSH；iPhone、iPad 与 Android 也可通过个人中继接续。")}</p>
                </div>
                <details className="rounded border border-white/15 px-3 py-2">
                    <summary className="cursor-pointer">{ui("Task notifications (", "任务通知（")}{watches.length})</summary>
                    <p className="mt-2 text-sm text-secondary">{ui("Watches stay active across tabs and windows until you quit Termove. Reconnect an offline host to resume checks. Events during a gap may be missed.", "退出 Termove 前，应用会跨标签和窗口持续检查。离线主机重连后可继续检查；期间的事件可能遗漏。")}</p>
                    {watches.map((w) => (
                        <div
                            key={w.connection + "|" + w.id}
                            className="mt-2 flex flex-wrap items-start justify-between gap-2"
                        >
                            <div>
                                <strong>{w.name}</strong> · {w.connection || ui("This computer", "本机")} · {w.id.slice(0, 8)}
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
                                    <div className="text-xs text-secondary">{ui("Monitoring had a gap. Last observed", "监测曾中断。最后观察时间")}{new Date(w.lastSeen).toLocaleString()}.
                                    </div>
                                )}
                                {w.lastEvent && (w.availability !== "observed" || w.lastEvent !== w.status) && (
                                    <div className="text-sm">{w.lastEvent}</div>
                                )}
                            </div>
                            <button
                                className="cursor-pointer text-accent"
                                onClick={() => watch({ op: "unsubscribe", connection: w.connection, id: w.id })}
                            >{ui("Stop watching", "停止关注")}</button>
                        </div>
                    ))}
                </details>
                {watchError && <p role="alert">{watchError}</p>}
                {!editing ? (
                    <>
                        <label className="flex flex-col gap-1">{ui("Find a host or group", "搜索主机或分组")}<input
                                className={fieldClass}
                                type="search"
                                value={search}
                                onChange={(e) => {
                                    const value = e.target.value;
                                    setSearch(value);
                                }}
                            />
                        </label>
                        <label className="flex flex-col gap-1">{ui("Saved connection", "已保存的连接")}<select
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
                                <option value="" disabled>{ui("Choose a connection", "选择连接")}</option>
                                <option value="local">{ui("This computer — host a session", "这台电脑 · 托管会话")}</option>
                                {matching.map((item) => (
                                    <option key={item.value} value={item.value}>
                                        {groupName(item.value) ? groupName(item.value) + " · " : ""}
                                        {item.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {chosen && chosen !== "local" && (
                            <label className="flex flex-col gap-1">{ui("Host group", "主机分组")}<input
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
                        <button
                            className="cursor-pointer self-start text-accent"
                            onClick={() => setImporting(!importing)}
                        >{ui("Import connection link…", "导入连接链接…")}</button>
                        {importing && (
                            <div className="flex flex-col gap-2">
                                <label>{ui("Termove link", "Termove 链接")}<input
                                        className={fieldClass}
                                        value={link}
                                        onChange={(e) => setLink(e.target.value)}
                                    />
                                </label>
                                <button
                                    className={buttonClass}
                                    onClick={() => {
                                        try {
                                            reviewLink(link);
                                        } catch (err) {
                                            globalStore.set(model.error, err.message);
                                        }
                                    }}
                                >{ui("Review connection", "检查连接")}</button>
                            </div>
                        )}
                        {chosen && chosen !== "local" && fullConfig?.connections?.[chosen] && <div className="flex flex-wrap gap-3">
                            <button disabled={busy} onClick={() => {
                                const config = fullConfig.connections[chosen];
                                const firstJump = config["ssh:proxyjump"]?.[0] || "";
                                const internalJump =
                                    firstJump === `${chosen}-jump` ||
                                    Boolean(firstJump && fullConfig.connections?.[firstJump]?.["display:hidden"]);
                                const jumpCfg = firstJump ? fullConfig.connections?.[firstJump] : undefined;
                                model.addConnection();
                                model.savedAlias = chosen;
                                setDraft({
                                    ...connectionToShare(chosen, fullConfig.connections),
                                    identity: config["ssh:identityfile"]?.[0] || "",
                                    jumpConnection: internalJump ? "" : firstJump,
                                    jumpIdentity: internalJump ? jumpCfg?.["ssh:identityfile"]?.[0] || "" : "",
                                });
                                setHostName(config["display:name"] || "");
                                setImportGroup(groups[chosen] || "");
                            }}>{ui("Edit saved host", "编辑已保存的主机")}</button>
                            <button disabled={busy} onClick={() => setDeleteHost(chosen)}>{ui("Remove saved host…", "移除已保存的主机…")}</button>
                        </div>}
                        {deleteHost && <div role="group"><p>{ui("Remove", "移除")} {choices.find(c => c.value === deleteHost)?.label || deleteHost} {ui("from Termove? Existing host sessions keep running.", "？现有主机会话会继续运行。")}</p>
                            <button disabled={busy} onClick={() => model.run(async () => {
                                await model.env.rpc.ConnDisconnectCommand(TabRpcClient, deleteHost, { timeout: 10000 }).catch(() => {});
                                await model.env.rpc
                                    .SetSecretsCommand(TabRpcClient, { [relaySecretName(deleteHost)]: null })
                                    .catch(() => {});
                                await model.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {host: deleteHost, remove: true, metamaptype: {}});
                                const internalJump = `${deleteHost}-jump`;
                                if (fullConfig?.connections?.[internalJump]) {
                                    await model.env.rpc.ConnDisconnectCommand(TabRpcClient, internalJump, { timeout: 10000 }).catch(() => {});
                                    await model.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {host: internalJump, remove: true, metamaptype: {}});
                                }
                                const next = {...groups}; delete next[deleteHost]; setGroups(next); localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                                setChosen("local"); setDeleteHost(""); globalStore.set(model.connected, false);
                                await model.loadConnections();
                                globalStore.set(model.message, ui("Saved host removed.", "已移除保存的主机。"));
                            })}>{ui("Confirm removal", "确认移除")}</button>
                            <button onClick={() => setDeleteHost("")}>{ui("Cancel", "取消")}</button>
                        </div>}
                        <HostArchiveView
                            choices={choices}
                            configs={fullConfig?.connections}
                            groups={groups}
                            imported={importedHosts} setImported={setImportedHosts}
                            save={async (_name,data) => (await model.env.electron.remoteTools({op:"save-host-archive",archive:data})).saved}
                            importAll={async () => {
                                let pending = [...importedHosts];
                                const next = {...groups};
                                for (const host of importedHosts) {
                                    model.addConnection(); setDraft(readSessionLink(host.link).draft); setHostName(host.name);
                                    await model.connect(true);
                                    next[model.savedAlias] = host.group || ""; setGroups({...next}); localStorage.setItem("termove:hostgroups",JSON.stringify(next));
                                    pending = pending.slice(1); setImportedHosts(pending);
                                }
                            }}
                            review={(h) => {reviewLink(h.link, h.group); setHostName(h.name); setImportingHost(h);}}
                        />
                        {choices.length === 0 && (
                            <p className="text-sm text-secondary">{ui("No saved SSH hosts yet. Add one once, then choose it here next time.", "尚未保存 SSH 主机。添加一次后即可在这里选择。")}</p>
                        )}
                        {chosen === "local" && (
                            <p className="text-sm text-secondary">{ui("To continue from your phone, enable SSH on this computer and pair it using an address the phone can reach.", "要在手机上接续，请在这台电脑上启用 SSH，并使用手机可访问的地址配对。")}</p>
                        )}
                        <div className="flex flex-wrap gap-2">
                            <button
                                className={buttonClass}
                                disabled={busy || !chosen}
                                onClick={() => model.run(() => model.connectSelected())}
                            >
                                {busy ? ui("Connecting…", "正在连接…") : ui("Connect and list sessions", "连接并查看会话")}
                            </button>
                            <button
                                type="button"
                                className="cursor-pointer rounded border border-white/20 px-3 py-2 text-primary transition-colors hover:bg-white/10 disabled:opacity-50"
                                disabled={busy || !chosen}
                                onClick={() => model.run(() => model.openFiles(chosen === "local" ? "" : chosen, "~"))}
                            >
                                <i className="fa-solid fa-folder-open mr-1.5" />
                                {ui("Open files", "打开文件")}
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-4 text-sm">
                            <button
                                className="cursor-pointer text-accent disabled:opacity-50"
                                disabled={busy}
                                onClick={() => {
                                    setImportGroup("");
                                    setTargetId("");
                                    model.addConnection();
                                }}
                            >{ui("Add connection", "添加连接")}</button>
                            <button
                                className="cursor-pointer text-accent disabled:opacity-50"
                                disabled={busy}
                                onClick={() => model.run(() => model.loadConnections())}
                            >{ui("Refresh connections", "刷新连接列表")}</button>
                        </div>
                    </>
                ) : (
                    <div className="flex flex-col gap-4 rounded border border-white/15 p-4">
                        <h3>{ui("Add connection", "添加连接")}</h3>
                        <label className="flex flex-col gap-1">{ui("Connection path", "连接方式")}<select
                                className={fieldClass}
                                value={draft.mode}
                                disabled={busy}
                                onChange={(e) =>
                                    setDraft({ ...draft, mode: e.target.value as SessionConnection["mode"] })
                                }
                            >
                                <option value="direct">{ui("Direct SSH to a host", "直接 SSH 到主机")}</option>
                                <option value="jump">{ui("Through my Mac / SSH jump host", "通过 SSH 跳板连接")}</option>
                                <option value="mac">{ui("SSH to my Mac (including Tailscale)", "SSH 到我的 Mac（包括 Tailscale）")}</option>
                                <option value="relay">{ui("Personal Relay (HTTPS)", "个人中继（HTTPS）")}</option>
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
                                <p className="text-sm text-secondary">
                                    {ui(
                                        "Personal Relay credentials stay stored in your local encrypted secret store and are rejected immediately if revoked on the host.",
                                        "个人中继凭据保存在本机加密密钥库中；若主机端撤销该设备，文件与会话请求将立即被拒绝。"
                                    )}
                                </p>
                            </div>
                        ) : (
                        <>
                        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                            {field(
                                "host",
                                ui("Target host", "目标主机"),
                                ui("server.example.com / Mac Tailscale address", "例如：server.example.com 或内网 IP")
                            )}
                            {field("user", ui("Target SSH user", "目标 SSH 用户"))}
                        </div>
                        {draft.mode === "jump" && (
                            <>
                                <label className="flex flex-col gap-1">{ui("Mac / jump host", "SSH 跳板")}<select
                                        className={fieldClass}
                                        value={draft.jumpConnection || ""}
                                        disabled={busy}
                                        onChange={(e) => setDraft({ ...draft, jumpConnection: e.target.value })}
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
                                    <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                                        {field(
                                            "jumpHost",
                                            ui("Jump host", "跳板主机"),
                                            ui("Mac Tailscale address", "例如：跳板机域名或 Tailscale 地址")
                                        )}
                                        {field("jumpUser", ui("Jump SSH user", "跳板 SSH 用户"))}
                                    </div>
                                )}
                                <p className="text-sm text-secondary">{ui("A saved jump host uses its existing SSH authentication. Your Mac must stay online and allow forwarding.", "已保存的跳板沿用原来的 SSH 身份验证。跳板须在线并允许转发。")}</p>
                            </>
                        )}
                        <button
                            className="self-start cursor-pointer text-sm text-accent"
                            disabled={busy}
                            onClick={() => setAdvanced(!advanced)}
                        >
                            {advanced ? ui("Hide advanced options", "收起高级选项") : ui("Advanced options · ports and identity files", "高级选项 · 端口与身份文件")}
                        </button>
                        {advanced && (
                            <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                                {field("port", ui("Target port", "目标端口"))}
                                {field("identity", ui("Target identity file (optional)", "目标身份文件（可选）"), "~/.ssh/id_ed25519")}
                                {draft.mode === "jump" && !draft.jumpConnection && (
                                    <>
                                        {field("jumpPort", ui("Jump port", "跳板端口"))}
                                        {field("jumpIdentity", ui("Jump identity file (optional)", "跳板身份文件（可选）"))}
                                    </>
                                )}
                            </div>
                        )}
                        <p className="text-sm text-secondary">{ui("SSH uses port 22 by default. Passwords and key passphrases are requested when you connect.", "SSH 默认端口为 22。连接时按需输入密码或密钥口令。")}</p>
                        </>
                        )}
                        <label>{ui("Host name", "主机名称")}<input className={fieldClass} value={hostName} onChange={e => setHostName(e.target.value)} /></label>
                        <label>{ui("Host group", "主机分组")}<input className={fieldClass} value={importGroup} onChange={e => setImportGroup(e.target.value)} /></label>
                        <div className="flex gap-3">
                            {draft.mode !== "relay" && (
                            <button disabled={busy} onClick={() => model.run(async () => {
                                validateSessionConnection(draft);
                                let endpoint = draft.host;
                                let port = draft.port;
                                if (draft.mode === "jump") {
                                    if (draft.jumpConnection) {
                                        const jumpShare = connectionToShare(draft.jumpConnection, fullConfig?.connections);
                                        endpoint = jumpShare.host || draft.jumpConnection;
                                        port = jumpShare.port || "22";
                                    } else {
                                        endpoint = draft.jumpHost;
                                        port = draft.jumpPort;
                                    }
                                }
                                const result = await model.env.electron.remoteTools({op:"diagnose",host:endpoint,port:Number(port)});
                                model.setBilingualMessage(
                                    result.message + " SSH authentication is checked when connecting.",
                                    result.message + " 连接时将进一步验证 SSH 登录凭据。"
                                );
                            })}>{ui("Test TCP connection", "测试 TCP 连接")}</button>
                            )}
                            <button disabled={busy} onClick={() => model.run(async () => {
                                await model.connect(true);
                                if (importingHost) { setImportedHosts(importedHosts.filter(h=>h!==importingHost)); setImportingHost(undefined); }
                                const next = {...groups, [model.savedAlias]: importGroup.trim()}; setGroups(next); localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                            })}>{ui("Save host", "保存主机")}</button>
                            <button
                                className={buttonClass}
                                disabled={busy}
                                onClick={() =>
                                    model.run(async () => {
                                        await model.connect();
                                        if (importingHost) { setImportedHosts(importedHosts.filter(h=>h!==importingHost)); setImportingHost(undefined); }
                                        if (model.savedAlias) {
                                            const next = { ...groups, [model.savedAlias]: importGroup.trim() };
                                            setGroups(next);
                                            localStorage.setItem("termove:hostgroups", JSON.stringify(next));
                                            setImportGroup("");
                                        }
                                    })
                                }
                            >{ui("Save and connect", "保存并连接")}</button>
                            <button
                                className="cursor-pointer px-3 py-2 disabled:opacity-50"
                                disabled={busy}
                                onClick={() => {
                                    setEditing(false);
                                    setTargetId("");
                                    globalStore.set(model.error, "");
                                    setImportingHost(undefined);
                                }}
                            >{ui("Cancel", "取消")}</button>
                        </div>
                    </div>
                )}
                <details>
                    <summary className="cursor-pointer">{ui("Use my own Tailscale network", "使用自己的 Tailscale 网络")}</summary>
                    <div className="mt-3 flex flex-col gap-3 text-sm text-secondary">
                        <p>{ui("Install Tailscale on your phone and Mac. Sign in through the official app, join the same network and allow access. On Android, approve the system VPN prompt. Return here and use the Mac's Tailscale IP or DNS name as the host or jump host.", "在手机和电脑上安装 Tailscale，通过官方应用登录同一网络并授权。Android 需要允许系统 VPN 提示。返回此处，使用电脑的 Tailscale IP 或 DNS 名称连接。")}</p>
                        <p>{ui("Tailscale connects the network; SSH still verifies the host and your account. Existing VPNs may need to be disconnected on Android. Termove does not receive your Tailscale password.", "Tailscale 提供网络连接，SSH 仍会验证主机和账号。Android 可能需断开其他 VPN。Termove 不会收到你的 Tailscale 密码。")}</p>
                        <button
                            className={buttonClass}
                            onClick={() => model.env.electron.openExternal("https://tailscale.com/download")}
                        >{ui("Tailscale installation and sign-in", "安装并登录 Tailscale")}</button>
                    </div>
                </details>
                {linkedId && <p>{ui("Task notification ·", "任务通知 ·")} {String(block.meta["session:title"] || linkedId)} · {String(block.meta["session:status"] || "")}{ui(". Connect to view its latest output.", "。连接后查看最新输出。")}</p>}
                {hint && <p role="status">{hint}</p>}
                {error && (
                    <p role="alert" className="break-words text-red-400">
                        {connectionHint(error, draft.mode === "jump", isChinese)} {error}
                    </p>
                )}
                {connected && (
                    <>
                        <div className="flex flex-wrap gap-4">
                            <button
                                type="button"
                                className="cursor-pointer text-accent"
                                disabled={busy}
                                onClick={() => model.run(() => model.openFiles(openedConnection, "~"))}
                            >
                                <i className="fa-solid fa-folder-open mr-1.5" />
                                {ui("Open files", "打开文件")}
                            </button>
                            <button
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
                                    className="cursor-pointer text-accent"
                                    disabled={busy}
                                    onClick={() => setRelayDevices(!relayDevices)}
                                >{ui("Manage relay devices…", "管理中继设备…")}</button>
                            )}
                        </div>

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
                            <p role="status">
                                {sessions.some((s) => s.id === targetId)
                                    ? ui("Linked task is listed below.", "下方已列出链接中的任务。")
                                    : ui("Linked task was not found on this host.", "此主机上未找到链接中的任务。")}
                            </p>
                        )}
                        <div className="flex items-center justify-between">
                            <h3>{ui("Sessions on this host", "此主机上的会话")}</h3>
                            <button
                                className="cursor-pointer text-accent"
                                disabled={busy}
                                onClick={() => model.run(() => model.refresh())}
                            >{ui("Refresh", "刷新")}</button>
                        </div>
                        <p className="text-sm text-secondary">{ui("Take over disconnects the previous controller. Closing the terminal disconnects you; use the session menu to explicitly end a task. After restarting Termove, choose Take over again.", "接管会断开之前的控制设备。关闭终端只会断开当前设备。要结束进程，请明确选择结束任务。")}</p>
                        {sessions.length === 0 && <p className="text-secondary">{ui("No sessions yet. Create one below.", "暂无会话。可在下方创建。")}</p>}
                        {sessions.map((item) => (
                            <div
                                key={item.id}
                                className={`flex flex-wrap items-center gap-3 rounded border p-3 ${item.id === targetId ? "border-accent" : "border-white/15"}`}
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="truncate">{item.name}</div>
                                    {item.cwd && (
                                        <div className="truncate font-mono text-xs text-secondary">{item.cwd}</div>
                                    )}
                                    <div className="text-xs text-secondary">
                                        {taskStatus(item, isChinese)} ·{" "}
                                        {item.device || ui("Controller unknown", "控制设备未知")} ·{" "}
                                        {item.id.slice(0, 8)}
                                        {item.pendingapprovals > 0 &&
                                            ui(
                                                " · Awaiting team approval (" + item.pendingapprovals + ")",
                                                " · 待审批团队申请（" + item.pendingapprovals + "）"
                                            )}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="cursor-pointer rounded border border-white/20 px-3 py-2 text-sm text-primary transition-colors hover:bg-white/10 disabled:opacity-50"
                                    disabled={busy}
                                    onClick={() => model.run(() => model.openFiles(openedConnection, item.cwd || "~"))}
                                >
                                    <i className="fa-solid fa-folder-open mr-1.5" />
                                    {ui("Open files", "打开文件")}
                                </button>
                                <button
                                    className={buttonClass}
                                    disabled={busy}
                                    onClick={() => model.run(async () => {
                                        const text = await model.env.rpc.SessionTaskCommand(TabRpcClient, {connection:openedConnection, id:item.id, action:"history"});
                                        setPreview({id:item.id, text});
                                    })}
                                >{ui("Preview session", "预览会话")}</button>
                                {preview?.id === item.id && <section className="w-full rounded border border-white/15 p-2">
                                    <h4>{ui("Recent output ·", "最近输出 ·")} {item.name}</h4>
                                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
                                        {preview.text || ui("No output yet.", "暂无输出。")}
                                    </pre>
                                    {item.running && <button className={buttonClass} onClick={() => setConfirmTask({item, end:false})}>{ui("Take control…", "接管…")}</button>}
                                    <button onClick={() => setPreview(undefined)}>{ui("Close preview", "关闭预览")}</button>
                                </section>}
                                {item.running && !isRelayConnection && <button onClick={() => setConfirmTask({item,end:true})}>{ui("End task…", "结束任务…")}</button>}
                                {confirmTask?.item.id === item.id && <div role="group" className="w-full">
                                    <p>{confirmTask.end ? ui("End the process and its running work", "结束该进程及其正在执行的任务") : ui("Disconnect the current controller and take control", "断开当前控制设备并接管")} · {item.name} · {item.device || ui("Current controller unknown", "当前控制设备未知")}</p>
                                    <button disabled={busy} onClick={() => model.run(async () => {
                                        if (confirmTask.end) {
                                            await model.env.rpc.SessionTaskCommand(TabRpcClient,{connection:openedConnection,id:item.id,action:"end"});
                                            model.setBilingualMessage(
                                                "Termination requested for " + item.name,
                                                "已请求结束任务：" + item.name
                                            );
                                            await model.refresh();
                                        } else { await model.open(item.id, "attach"); }
                                        setConfirmTask(undefined);
                                    })}>{confirmTask.end ? ui("Confirm end task", "确认结束任务") : ui("Confirm takeover", "确认接管")}</button>
                                    <button onClick={() => setConfirmTask(undefined)}>{ui("Cancel", "取消")}</button>
                                </div>}
                                <label className="flex gap-2 items-center text-sm">
                                    <input
                                        type="checkbox"
                                        checked={watches.some(
                                            (w) => w.connection === openedConnection && w.id === item.id
                                        )}
                                        onChange={(e) =>
                                            watch({
                                                op: e.target.checked ? "subscribe" : "unsubscribe",
                                                connection: openedConnection,
                                                id: item.id,
                                            })
                                        }
                                    />{ui("Notify me about this task", "关注此任务")}</label>
                                <button
                                    className="cursor-pointer text-accent"
                                    disabled={busy}
                                    onClick={() => {
                                        setRelayDevices(false);
                                        setPair(item.id);
                                    }}
                                >{ui("Pair device…", "设备配对…")}</button>
                                {!isRelayConnection && (
                                    <button
                                        className="cursor-pointer text-accent"
                                        disabled={busy}
                                        aria-expanded={teamTask === item.id}
                                        onClick={() => setTeamTask(teamTask === item.id ? "" : item.id)}
                                    >{ui("Team access…", "团队访问…")}</button>
                                )}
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
                        ))}
                        {!isRelayConnection && (
                        <div className="flex flex-col gap-3 border-t border-white/15 pt-4">
                            <input
                                aria-label={ui("Session name", "会话名称")}
                                className={fieldClass}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={ui("Session name", "会话名称")}
                            />
                            <input
                                aria-label={ui("Working directory on host", "主机工作目录")}
                                className={fieldClass}
                                value={cwd}
                                onChange={(e) => setCwd(e.target.value)}
                                placeholder={ui(
                                    "Working directory on host (empty = home)",
                                    "主机工作目录（留空则使用主目录 ~）"
                                )}
                            />
                            <div className="flex flex-wrap gap-2">
                                <button
                                    className={buttonClass}
                                    disabled={busy}
                                    onClick={() => model.run(() => model.create())}
                                >{ui("New persistent session", "新建持久会话")}</button>
                                <button
                                    className={buttonClass}
                                    disabled={busy}
                                    onClick={() => model.run(() => model.open())}
                                >{ui("Session menu / history / end task", "会话菜单、历史与结束任务")}</button>
                            </div>
                        </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
