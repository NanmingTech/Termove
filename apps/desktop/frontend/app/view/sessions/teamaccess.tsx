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
            {roster?.invitations?.map((inv) => {
                let parsedUrl: URL | null = null;
                try {
                    parsedUrl = new URL(inv.url);
                } catch {
                    parsedUrl = null;
                }
                const isLoopback =
                    parsedUrl != null &&
                    ["127.0.0.1", "localhost", "::1", "[::1]"].includes(parsedUrl.hostname.toLowerCase());
                const tunnelCmd = parsedUrl ? buildGuestTunnelCommand(guestHost, parsedUrl.port) : null;
                return (
                <div className="flex flex-col gap-2 rounded border border-border bg-black/15 p-3" key={inv.id}>
                    {isLoopback && (
                        <div className="rounded border border-amber-400/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-200 leading-5">
                            <strong>{ui("Localhost or existing tunnel only (127.0.0.1): ", "仅本机或已有隧道可用（127.0.0.1）：")}</strong>
                            {ui(
                                "For safety, Termove never opens a public port automatically. A remote colleague CANNOT open this link directly without first forwarding port " +
                                    (parsedUrl?.port || "") +
                                    " over an existing SSH/VPN/Tailscale tunnel. Keep read-only access, ask them to verify reachability, and confirm their verification code verbally before admitting.",
                                "出于安全考虑，Termove 不会自动开放公网端口。同事无法在另一台电脑直接打开此 127.0.0.1 链接，须先通过已有的 SSH、VPN 或 Tailscale 隧道转发端口 " +
                                    (parsedUrl?.port || "") +
                                    "，确认可达后在浏览器打开，再口头核对验证码批准只读加入。"
                            )}
                        </div>
                    )}
                    <label className="text-xs text-secondary">
                        {ui("Invitation · expires ", "邀请链接 · 到期时间：")}
                        {new Date(inv.expires).toLocaleString()}
                        <input
                            className={field + " mt-1 w-full font-mono text-xs text-primary"}
                            readOnly
                            value={inv.url}
                            onFocus={(e) => e.currentTarget.select()}
                        />
                    </label>
                    <div className="flex flex-wrap gap-3 text-xs">
                        <button
                            type="button"
                            className={button}
                            onClick={() =>
                                navigator.clipboard
                                    .writeText(inv.url)
                                    .then(() => setReceipt(ui("Invitation link copied", "邀请链接已复制")))
                                    .catch((e) => setError(String(e)))
                            }
                        >
                            {ui("Copy invitation link", "复制邀请链接")}
                        </button>
                        {tunnelCmd && (
                            <button
                                type="button"
                                className={button}
                                onClick={() => {
                                    const bundle = ui(
                                        `1) Start SSH port forward (uses your existing SSH access to the host):\n${tunnelCmd}\n2) Optional reachability check (new terminal, expect 200):\ncurl -fsS -o /dev/null -w "%{http_code}\\n" ${inv.url}\n3) Open in browser:\n${inv.url}\n4) Share the verification code verbally for read-only approval.`,
                                        `1) 先开启 SSH 端口转发（使用已有主机 SSH 通道即可，无需共享我的登录账号）：\n${tunnelCmd}\n2) 可选可达性检查（新终端运行，正常返回 200）：\ncurl -fsS -o /dev/null -w "%{http_code}\\n" ${inv.url}\n3) 在浏览器打开：\n${inv.url}\n4) 将页面核对码口头告知主机所有者以批准只读查看。`
                                    );
                                    void navigator.clipboard
                                        .writeText(bundle)
                                        .then(() => setReceipt(ui("Tunnel + invitation steps copied", "隧道命令与邀请步骤已复制")))
                                        .catch((e) => setError(String(e)));
                                }}
                            >
                                {ui("Copy guest steps (tunnel + link)", "复制完整访客指引（隧道 + 链接）")}
                            </button>
                        )}
                    </div>
                    <details open={isLoopback} className="rounded border border-border/70 bg-black/10 p-2.5 text-xs">
                        <summary className={button}>{ui("How a remote guest connects (SSH port forward & reachability check)", "远程访客连接步骤（SSH 端口转发与可达性核验）")}</summary>
                        <p className="mt-1.5 text-secondary">
                            {ui(
                                "If the guest already has an SSH account or private tunnel to this host, no new OS user is needed. Enter their SSH user and reachable host (e.g. Tailscale or LAN address) to generate the port-forward command; keep it running, then open the loopback link above in their browser.",
                                "若访客已有访问本机的 SSH 账号或既有私有隧道，无需新建系统账号。填写访客的 SSH 账号与可达主机地址（如 Tailscale 或局域网地址）即可生成转发命令；保持隧道开启并确认页面可达后，再在浏览器打开上方链接。"
                            )}
                        </p>
                        <label className="mt-2 flex flex-wrap items-center gap-2">
                            <span>{ui("Guest SSH account and host", "访客的 SSH 账号和主机")}</span>
                            <input
                                className={field + " flex-1 min-w-[200px] font-mono"}
                                value={guestHost}
                                placeholder="guest@host.example[:2222]"
                                onChange={(e) => setGuestHost(e.target.value)}
                            />
                        </label>
                        {tunnelCmd && (
                            <div className="mt-2 flex flex-col gap-1.5">
                                <code className="select-text break-all rounded bg-black/30 p-2 font-mono">{tunnelCmd}</code>
                                <div className="text-secondary">
                                    {ui("Reachability check after opening tunnel (expect 200):", "开启隧道后可用以下命令检查可达性（正常返回 200）：")}{" "}
                                    <code className="select-text font-mono text-primary">curl -fsS -o /dev/null -w &quot;%{"{http_code}"}\n&quot; {inv.url}</code>
                                </div>
                                <button
                                    type="button"
                                    className={button + " self-start"}
                                    onClick={() => {
                                        void navigator.clipboard
                                            .writeText(tunnelCmd)
                                            .then(() => setReceipt(ui("Tunnel command copied", "隧道命令已复制")))
                                            .catch((e) => setError(String(e)));
                                    }}
                                >
                                    {ui("Copy tunnel command", "复制隧道命令")}
                                </button>
                            </div>
                        )}
                    </details>
                    {inv.closed ? (
                        <p className="text-xs text-secondary">
                            {ui(
                                "Closed to new applications. Admitted members keep their current role.",
                                "已停止接受新申请，已批准成员保留当前权限。"
                            )}
                        </p>
                    ) : (
                        <button
                            type="button"
                            className={button + " self-start text-xs"}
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
                        type="button"
                        className={button + " self-start text-xs"}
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
                );
            })}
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
