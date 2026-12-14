// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TermoveEnv } from "@/app/waveenv/waveenv";
import { useEffect, useRef, useState } from "react";
import { isValidSessionHost } from "./sessionconfig";

export function buildGuestTunnelCommand(rawGuest: string, forwardPort: string): string | null {
    const trimmed = rawGuest.trim();
    const at = trimmed.lastIndexOf("@");
    if (at <= 0 || !forwardPort) return null;
    const userPart = trimmed.slice(0, at);
    if (!/^[a-zA-Z0-9_][\w.@-]{0,63}$/.test(userPart)) return null;
    const rest = trimmed.slice(at + 1);
    let sshHost = "";
    let sshPort = "";
    const bracketed = /^\[([0-9a-fA-F:.]+)\](?::(\d+))?$/.exec(rest);
    if (bracketed) {
        if (!isValidSessionHost(`[${bracketed[1]}]`)) return null;
        sshHost = bracketed[1];
        sshPort = bracketed[2] ?? "";
    } else if ((rest.match(/:/g) ?? []).length >= 2) {
        if (!isValidSessionHost(rest)) return null;
        sshHost = rest;
    } else {
        const hostPort = /^([^:]+):(\d+)$/.exec(rest);
        if (hostPort) {
            if (!isValidSessionHost(hostPort[1])) return null;
            sshHost = hostPort[1];
            sshPort = hostPort[2];
        } else {
            if (!isValidSessionHost(rest)) return null;
            sshHost = rest;
        }
    }
    if (sshPort) {
        const num = Number(sshPort);
        if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
    }
    const portFlag = sshPort && sshPort !== "22" ? ` -p ${sshPort}` : "";
    return `ssh -N${portFlag} -L 127.0.0.1:${forwardPort}:127.0.0.1:${forwardPort} -- ${userPart}@${sshHost}`;
}

export function TeamAccess({
    env,
    connection,
    task,
    close,
}: {
    env: TermoveEnv;
    connection: string;
    task: SessionInfo;
    close: () => void;
}) {
    const ui = useUiText();
    const [roster, setRoster] = useState<SessionTeamRoster>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [minutes, setMinutes] = useState("15");
    const [kind, setKind] = useState("host");
    const [title, setTitle] = useState("");
    const [value, setValue] = useState("");
    const [guestHost, setGuestHost] = useState("");
    const [receipt, setReceipt] = useState("");
    const revision = useRef(0);
    const [confirm, setConfirm] = useState<{ command: TeamCommand; prompt: string }>();
    const call = (command: TeamCommand) =>
        env.rpc.SessionTeamCommand(TabRpcClient, { connection, sessionid: task.id, command }, { timeout: 15000 });
    useEffect(() => {
        let active = true;
        let timer: ReturnType<typeof setTimeout>;
        const refresh = async () => {
            const version = revision.current;
            try {
                const data = await call({ action: "list" });
                if (active && version === revision.current) {
                    setRoster(data);
                    setError("");
                }
            } catch (e) {
                if (active && version === revision.current) setError(String(e));
            } finally {
                if (active) timer = setTimeout(refresh, 2500);
            }
        };
        void refresh();
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [env, connection, task.id]);
    async function run(command: TeamCommand) {
        if (busy) return;
        setBusy(true);
        revision.current++;
        setError("");
        try {
            setRoster(await call(command));
            setConfirm(undefined);
            if (command.action === "host" || command.action === "command") {
                setTitle("");
                setValue("");
            }
        } catch (err) {
            setError(String(err));
        } finally {
            revision.current++;
            setBusy(false);
        }
    }
    const button = "cursor-pointer text-accent disabled:opacity-50";
    const field = "rounded border border-white/20 bg-transparent px-2 py-1";
    return (
        <section aria-label={ui("Team access", "团队访问")} className="flex w-full flex-col gap-3 rounded border border-white/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3>{ui("Team access ·", "团队访问 ·")} {task.name}</h3>
                <div className="flex gap-4">
                    <button className={button} disabled={busy} onClick={() => run({ action: "list" })}>{ui("Refresh", "刷新")}</button>
                    <button className={button} onClick={close}>{ui("Close", "关闭")}</button>
                </div>
            </div>
            <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                    e.preventDefault();
                    void run({ action: "invite", minutes: Number(minutes) });
                }}
            >
                <label>{ui("Access duration (minutes)", "访问时长（分钟）")}<br />
                    <input
                        className={field}
                        type="number"
                        min={1}
                        max={480}
                        required
                        value={minutes}
                        onChange={(e) => setMinutes(e.target.value)}
                    />
                </label>
                <button className={button} disabled={busy}>{ui("Create read-only invitation", "创建只读邀请")}</button>
            </form>
            {error && <p role="alert">{error}</p>}
            {roster?.invitations?.map((inv) => (
                <div className="flex flex-col gap-1" key={inv.id}>
                    <label>{ui("Invitation · expires", "邀请 · 到期时间")}{new Date(inv.expires).toLocaleString()}
                        <input
                            className={field + " w-full"}
                            readOnly
                            value={inv.url}
                            onFocus={(e) => e.currentTarget.select()}
                        />
                    </label>
                    <button
                        className={button}
                        onClick={() =>
                            navigator.clipboard
                                .writeText(inv.url)
                                .then(() => setReceipt(ui("Invitation copied", "邀请链接已复制")))
                                .catch((e) => setError(String(e)))
                        }
                    >
                        {ui("Copy invitation", "复制邀请")}
                    </button>
                    <details>
                        <summary className={button}>{ui("How a remote guest connects", "远程访客如何连接")}</summary>
                        <p>{ui("The guest signs in to a separate SSH account on this host and keeps this tunnel open, then opens the invitation in a browser.", "访客通过本机上独立的 SSH 账号建立隧道，保持隧道开启，再用浏览器打开邀请。")}</p>
                        <label>
                            {ui("Guest SSH account and host", "访客的 SSH 账号和主机")}
                            <input
                                className={field + " ml-2"}
                                value={guestHost}
                                placeholder="guest@host.example[:2222]"
                                onChange={(e) => setGuestHost(e.target.value)}
                            />
                        </label>
                        {(() => {
                            const tunnelCmd = buildGuestTunnelCommand(guestHost, new URL(inv.url).port);
                            if (!tunnelCmd) return null;
                            return (
                                <>
                                    <code className="select-text break-all">{tunnelCmd}</code>
                                    <button
                                        className={button}
                                        onClick={() => {
                                            void navigator.clipboard
                                                .writeText(tunnelCmd)
                                                .then(() => setReceipt(ui("Tunnel command copied", "隧道命令已复制")))
                                                .catch((e) => setError(String(e)));
                                        }}
                                    >
                                        {ui("Copy tunnel command", "复制隧道命令")}
                                    </button>
                                </>
                            );
                        })()}
                    </details>
                    {inv.closed ? (
                        <p>
                            {ui(
                                "Closed to new applications. Admitted members keep their current role.",
                                "已停止接受新申请，已批准成员保留当前权限。"
                            )}
                        </p>
                    ) : (
                        <button
                            className={button}
                            disabled={busy}
                            onClick={() =>
                                setConfirm({
                                    command: { action: "close-applications", id: inv.id },
                                    prompt: ui(
                                        "Close this invitation to new applications? Current members keep their access.",
                                        "停止此邀请接受新的加入申请吗？现有成员仍保留当前权限。"
                                    ),
                                })
                            }
                        >
                            {ui("Close new applications", "停止接受新申请")}
                        </button>
                    )}
                    <button
                        className={button + " self-start"}
                        disabled={busy}
                        onClick={() =>
                            setConfirm({
                                command: { action: "revoke", id: inv.id },
                                prompt: ui(
                                    "Revoke this invitation and disconnect all its members?",
                                    "撤销此邀请并断开其下所有成员的连接吗？"
                                ),
                            })
                        }
                    >
                        {ui("Revoke invitation", "撤销邀请")}
                    </button>
                </div>
            ))}
            <h4>{ui("Members", "成员")}</h4>
            <p role="status">{receipt}</p>
            {roster && !roster.members?.length && <p>{ui("Waiting for requests. This list updates automatically.", "正在等待申请。此列表自动更新。")}</p>}
            {roster?.members?.map((m) => (
                <div key={m.id} className="flex flex-wrap gap-3">
                    <span>
                        {m.name} · {m.id} ·{" "}
                        {m.role === "owner"
                            ? ui("owner", "所有者")
                            : m.role === "controller"
                              ? ui("controller", "控制者")
                              : m.role === "viewer"
                                ? ui("viewer", "只读查看")
                                : m.role === "pending"
                                  ? ui("pending", "待审批")
                                  : m.role}
                        {m.requested && ui(" · Requests control", " · 申请控制权")}
                    </span>
                    <button
                        className={button}
                        onClick={() =>
                            navigator.clipboard
                                .writeText(m.id)
                                .then(() => setReceipt(ui("Verification code copied", "核对码已复制")))
                                .catch((e) => setError(String(e)))
                        }
                    >
                        {ui("Copy code", "复制核对码")}
                    </button>
                    {m.requested && (
                        <button className={button} disabled={busy} onClick={() => run({ action: "deny-control", id: m.id })}>
                            {ui("Decline control · keep read-only access", "拒绝本次控制，保留只读")}
                        </button>
                    )}
                    {m.role === "pending" && (
                        <button
                            className={button}
                            disabled={busy}
                            onClick={() =>
                                setConfirm({
                                    command: { action: "admit", id: m.id },
                                    prompt: ui(
                                        "Confirm the guest gave you code " +
                                            m.id +
                                            " through a separate channel. Allow them to view this terminal?",
                                        "请确认访客已通过独立渠道向您提供核对码 " + m.id + "。允许其只读查看此终端吗？"
                                    ),
                                })
                            }
                        >
                            {ui("Admit viewer", "允许查看")}
                        </button>
                    )}
                    {m.requested && (
                        <button
                            className={button}
                            disabled={busy}
                            onClick={() =>
                                setConfirm({
                                    command: { action: "grant", id: m.id },
                                    prompt: ui(
                                        "Give " +
                                            m.name +
                                            " shell input with this account’s privileges and disconnect the current controller?",
                                        "授予 " + m.name + " 使用本账号权限输入终端命令的权力，并断开当前控制者吗？"
                                    ),
                                })
                            }
                        >
                            {ui("Grant control", "授予控制权")}
                        </button>
                    )}
                    {m.role === "controller" && (
                        <button className={button} disabled={busy} onClick={() => run({ action: "reclaim" })}>
                            {ui("End guest control · leave terminal available", "结束访客控制，释放终端")}
                        </button>
                    )}
                    <button
                        className={button}
                        disabled={busy}
                        onClick={() =>
                            setConfirm({
                                command: { action: "revoke", id: m.id },
                                prompt: ui(
                                    "Revoke this member’s current access? Close new applications as well to prevent another request.",
                                    "撤销该成员当前的访问权限吗？如需阻止其再次申请，请同时停止接受新申请。"
                                ),
                            })
                        }
                    >
                        {ui("Revoke access", "撤销访问权限")}
                    </button>
                </div>
            ))}
            {confirm && (
                <div className="rounded border border-white/20 p-2" role="group" aria-label={ui("Confirm access change", "确认更改访问权限")}>
                    <p>{confirm.prompt}</p>
                    <button className={button + " mr-4"} disabled={busy} onClick={() => run(confirm.command)}>{ui("Confirm", "确认")}</button>
                    <button disabled={busy} onClick={() => setConfirm(undefined)}>{ui("Cancel", "取消")}</button>
                </div>
            )}
            <details>
                <summary className={button}>{ui("Shared hosts and command handbook", "共享主机与命令手册")}</summary>
                {roster?.resources?.map((r) => (
                    <div key={r.id} className="flex flex-wrap gap-2">
                        <span>
                            {r.title} · {r.text}
                        </span>
                        <button className={button} disabled={busy} onClick={() => run({ action: "unshare", id: r.id })}>{ui("Remove", "移除")}</button>
                    </div>
                ))}
                <form
                    className="mt-2 flex flex-col gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void run({ action: kind, title, text: value });
                    }}
                >
                    <label>{ui("Share", "分享")}{" "}
                        <select className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
                            <option value="host">{ui("Host address", "主机地址")}</option>
                            <option value="command">{ui("Command", "命令")}</option>
                        </select>
                    </label>
                    <label>{ui("Title", "标题")}{" "}
                        <input
                            required
                            className={field}
                            maxLength={128}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                        />
                    </label>
                    <label>
                        {kind === "host" ? ui("Hostname or IP address", "主机名或 IP 地址") : ui("Command text", "命令内容")}{" "}
                        <input
                            className={field}
                            required
                            maxLength={4096}
                            value={value}
                            onChange={(e) => setValue(e.target.value)}
                        />
                    </label>
                    <button className={button + " self-start"} disabled={busy || !roster?.invitations?.length}>{ui("Share with session members", "分享给会话成员")}</button>
                </form>
            </details>
            <details>
                <summary className={button}>{ui("Access history", "访问记录")}</summary>
                <p>{ui("Latest 256 actions, kept in memory until this session host closes. Command contents are private.", "最近 256 次操作保存在内存中，直至此会话宿主关闭。不记录命令正文。")}</p>
                <ol>
                    {[...(roster?.audit || [])].reverse().map((r, i) => (
                        <li key={i}>
                            {new Date(r.at).toLocaleString()} · {r.actor} · {r.action} · {r.target}
                        </li>
                    ))}
                </ol>
            </details>
        </section>
    );
}
