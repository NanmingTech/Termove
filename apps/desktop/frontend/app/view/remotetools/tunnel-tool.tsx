// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { cn } from "@/util/util";
import { useEffect, useState } from "react";
import {
    type HostChoice,
    HostField,
    port,
    RemoteDangerBtnClass,
    RemoteInputClass,
    RemotePrimaryBtnClass,
    RemoteSecondaryBtnClass,
    useRemoteAction,
} from "./remote-form";

export function TunnelTool({
    env,
    hosts,
    hostChoices,
    visible,
    config,
}: {
    env: TermoveEnv;
    hosts: string[];
    hostChoices?: HostChoice[];
    visible: boolean;
    config?: string;
}) {
    const ui = useUiText();
    const [host, setHost] = useState("");
    const [local, setLocal] = useState("8080");
    const [dest, setDest] = useState("localhost");
    const [remote, setRemote] = useState("80");
    const [tunnels, setTunnels] = useState<RemoteToolResult["tunnels"]>([]);
    const [copiedId, setCopiedId] = useState("");
    const { busy, message, setMessage, action } = useRemoteAction();
    const api = env.electron.remoteTools;

    useEffect(() => {
        if (!visible) return;
        let active = true;
        const reload = () =>
            api({ op: "tunnels" })
                .then((v) => {
                    if (active) setTunnels(v.tunnels);
                })
                .catch((e) => {
                    if (active) setMessage(String(e));
                });
        void reload();
        const timer = setInterval(reload, 1500);
        return () => {
            active = false;
            clearInterval(timer);
        };
    }, [visible]);

    const runningCount = tunnels.filter((t) => t.active !== false).length;
    const stoppedCount = tunnels.length - runningCount;

    return (
        <section className="max-w-3xl space-y-4">
            <div className="rounded-xl border border-white/12 bg-white/[0.025] p-4 space-y-3.5">
                <HostField host={host} hosts={hosts} hostChoices={hostChoices} change={setHost} />

                <div className="grid grid-cols-1 @w600:grid-cols-[1fr_auto_1.4fr_1fr] items-end gap-2.5">
                    <label className="flex flex-col gap-1 text-xs font-medium text-secondary">
                        {ui("Local port (127.0.0.1)", "本机端口 (127.0.0.1)")}
                        <input
                            value={local}
                            onChange={(e) => setLocal(e.target.value)}
                            placeholder="8080"
                            className={cn(RemoteInputClass, "font-mono")}
                        />
                    </label>
                    <div className="hidden @w600:flex h-[30px] items-center justify-center text-muted">
                        <i className="fa fa-arrow-right text-xs" aria-hidden="true" />
                    </div>
                    <label className="flex flex-col gap-1 text-xs font-medium text-secondary">
                        {ui("Destination host (on remote)", "远端目标主机")}
                        <input
                            value={dest}
                            onChange={(e) => setDest(e.target.value)}
                            placeholder="localhost"
                            className={cn(RemoteInputClass, "font-mono")}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-medium text-secondary">
                        {ui("Destination port", "目标端口")}
                        <input
                            value={remote}
                            onChange={(e) => setRemote(e.target.value)}
                            placeholder="80"
                            className={cn(RemoteInputClass, "font-mono")}
                        />
                    </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-muted">
                        {ui(
                            "Binds only to 127.0.0.1 on this computer using your OpenSSH config and agent.",
                            "仅监听本机回环地址 127.0.0.1，使用本机 OpenSSH 配置与密钥代理。"
                        )}
                    </span>
                    <button
                        type="button"
                        disabled={busy || !host.trim()}
                        onClick={() =>
                            void action(async () => {
                                await api({
                                    op: "forward",
                                    config,
                                    host: host.trim(),
                                    localPort: port(local.trim()),
                                    destination: dest.trim(),
                                    remotePort: port(remote.trim()),
                                });
                                setTunnels((await api({ op: "tunnels" })).tunnels);
                            })
                        }
                        className={RemotePrimaryBtnClass}
                    >
                        {busy && <i className="fa fa-spinner fa-spin" aria-hidden="true" />}
                        <i className="fa fa-play text-[10px]" aria-hidden="true" />
                        <span>{ui("Start tunnel", "启动端口转发")}</span>
                    </button>
                </div>

                {message && (
                    <p
                        role="status"
                        className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-secondary break-words"
                    >
                        {message}
                    </p>
                )}
            </div>

            <div className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                    <h4 className="text-xs font-semibold text-secondary">
                        {ui("Active tunnels", "运行中的隧道")} ({runningCount})
                        {stoppedCount > 0 && (
                            <span className="ml-2 font-normal text-muted">
                                · {stoppedCount} {ui("exited", "已退出")}
                            </span>
                        )}
                    </h4>
                </div>

                {tunnels.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/12 px-4 py-6 text-center text-xs text-muted">
                        {ui(
                            "No active SSH tunnels. Configure a port mapping above and click Start tunnel.",
                            "当前没有运行中的 SSH 隧道。在上方填写主机与端口后点击「启动端口转发」。"
                        )}
                    </div>
                ) : (
                    <div className="space-y-2">
                        {tunnels.map((t) => {
                            const localAddr = `127.0.0.1:${t.localPort}`;
                            const isDead = t.active === false;
                            const isOpen = !isDead && t.status?.toLowerCase() === "open";
                            const hostLabel = hostChoices?.find((c) => c.value === t.host)?.label ?? t.host;
                            return (
                                <div
                                    key={t.id}
                                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/[0.025] px-3.5 py-2.5"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span
                                                className={cn(
                                                    "h-2 w-2 shrink-0 rounded-full",
                                                    isOpen
                                                        ? "bg-accent"
                                                        : isDead
                                                          ? "bg-red-400"
                                                          : "bg-amber-400 animate-pulse"
                                                )}
                                            />
                                            <code className="font-mono text-xs font-semibold text-primary">
                                                {localAddr} → {t.destination}:{t.remotePort}
                                            </code>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(localAddr);
                                                    setCopiedId(t.id);
                                                    setTimeout(() => setCopiedId((cur) => (cur === t.id ? "" : cur)), 1600);
                                                }}
                                                className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-secondary hover:bg-white/10 hover:text-primary cursor-pointer"
                                            >
                                                {copiedId === t.id ? ui("Copied", "已复制") : ui("Copy local", "复制本地地址")}
                                            </button>
                                        </div>
                                        <div className="text-[11px] text-muted">
                                            {hostLabel} ·{" "}
                                            {t.status === "Connecting"
                                                ? ui("Connecting", "连接中")
                                                : t.status === "Open"
                                                  ? ui("Open", "已接通")
                                                  : t.status === "Closed"
                                                    ? ui("Closed", "已关闭")
                                                    : t.status.startsWith("SSH ended (")
                                                      ? ui(t.status, t.status.replace("SSH ended (", "SSH 已结束（").replace(/\)$/, "）"))
                                                      : t.status}{" "}
                                            ·{" "}
                                            {t.own === false
                                                ? ui("Another workspace tab", "其他工作区标签")
                                                : ui("This tab", "当前标签")}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        {t.own === false && !isDead && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void action(async () => {
                                                        await api({ op: "show-tunnel-owner", id: t.id });
                                                    })
                                                }
                                                className={RemoteSecondaryBtnClass}
                                            >
                                                {ui("Go to owning tab", "转到所属标签")}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            disabled={t.own === false && !isDead}
                                            onClick={() =>
                                                void action(async () => {
                                                    await api({ op: "stop", id: t.id });
                                                    setTunnels((await api({ op: "tunnels" })).tunnels);
                                                })
                                            }
                                            className={RemoteDangerBtnClass}
                                        >
                                            {isDead
                                                ? ui("Remove", "移除")
                                                : ui("Stop and remove", "停止并移除")}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
}
