// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { cn } from "@/util/util";
import { useEffect, useRef, useState } from "react";
import {
    type HostChoice,
    RemoteDangerBtnClass,
    RemoteInputClass,
    RemotePrimaryBtnClass,
    RemoteSecondaryBtnClass,
    useRemoteAction,
} from "./remote-form";

const InitialBatchQuickPickLimit = 12;

function parseTargetList(raw: string): string[] {
    return [
        ...new Set(
            raw
                .split(/[\n,]+/)
                .map((s) => s.trim())
                .filter(Boolean)
        ),
    ];
}

type CommandResultItem = {
    host: string;
    status: "ok" | "error" | "skipped";
    summary: string;
    output: string;
};

export function CommandTool({
    env,
    hosts = [],
    hostChoices,
    config,
}: {
    env: TermoveEnv;
    hosts?: string[];
    hostChoices?: HostChoice[];
    config?: string;
}) {
    const ui = useUiText();
    const [targets, setTargets] = useState("");
    const [command, setCommand] = useState("");
    const [plan, setPlan] = useState<{ hosts: string[]; command: string }>(null);
    const [results, setResults] = useState<CommandResultItem[]>([]);
    const [totalHosts, setTotalHosts] = useState(0);
    const { busy, message, setMessage, action } = useRemoteAction();
    const api = env.electron.remoteTools;
    const running = useRef<string>(null);
    const [currentHost, setCurrentHost] = useState("");
    const [showAllQuickPick, setShowAllQuickPick] = useState(false);

    function cancel() {
        const id = running.current;
        running.current = null;
        if (id) void api({ op: "cancel-run", id }).catch(() => {});
    }

    useEffect(() => cancel, []);
    useEffect(() => setPlan(null), [config]);

    const cleanKnownHosts = hosts.filter((h) => h && !h.includes("://") && h !== "*");
    const quickPickChoices: HostChoice[] =
        hostChoices && hostChoices.length > 0
            ? hostChoices.filter((item) => item.value && !item.value.includes("://") && item.value !== "*")
            : cleanKnownHosts.map((h) => ({ value: h, label: h }));
    const labelFor = (hostName: string) => quickPickChoices.find((c) => c.value === hostName)?.label ?? hostName;
    const selectedTargets = parseTargetList(targets);

    function toggleKnownHost(hostName: string) {
        const current = parseTargetList(targets);
        const next = current.includes(hostName)
            ? current.filter((h) => h !== hostName)
            : [...current, hostName];
        setTargets(next.join("\n"));
        setPlan(null);
    }

    function preview() {
        const names = parseTargetList(targets);
        if (!names.length || names.length > 16 || !command.trim())
            throw new Error(
                ui(
                    "Enter a command and 1 to 16 OpenSSH host names.",
                    "请输入命令并指定 1 至 16 台 OpenSSH 主机名。"
                )
            );
        setPlan({ hosts: names, command });
        setResults([]);
    }

    async function execute() {
        if (!plan) return;
        const confirmed = plan;
        const id = crypto.randomUUID();
        running.current = id;
        setPlan(null);
        setResults([]);
        setTotalHosts(confirmed.hosts.length);
        for (const target of confirmed.hosts) {
            if (running.current !== id) {
                setResults((list) => [
                    ...list,
                    { host: target, status: "skipped", summary: ui("Skipped", "已跳过"), output: "" },
                ]);
                continue;
            }
            setCurrentHost(target);
            try {
                const result = await api({ op: "run", host: target, command: confirmed.command, id, config });
                const stoppedLocally = running.current !== id;
                const summary = stoppedLocally
                    ? ui("Local SSH stopped; remote process status unknown", "已停止本机 SSH，远端进程状态未知")
                    : `${result.exit === 0 ? ui("Completed", "完成") : ui("Failed", "失败")} · ${ui("Exit", "退出码")} ${result.exit}`;
                const output =
                    (result.truncated ? ui("Output truncated to last 65,536 characters.\n", "输出已截断至最后 65,536 个字符。\n") : "") +
                    (result.message ?? "");
                setResults((list) => [
                    ...list,
                    {
                        host: target,
                        status: stoppedLocally ? "skipped" : result.exit === 0 ? "ok" : "error",
                        summary,
                        output,
                    },
                ]);
            } catch (e) {
                setResults((list) => [
                    ...list,
                    { host: target, status: "error", summary: ui("Error", "错误"), output: String(e) },
                ]);
            }
        }
        if (running.current === id) running.current = null;
        setCurrentHost("");
    }

    return (
        <section className="max-w-3xl space-y-4">
            <div className="rounded-xl border border-white/12 bg-white/[0.025] p-4 space-y-3.5">
                <div className="space-y-1.5">
                    <label htmlFor="remote-batch-hosts" className="block text-xs font-medium text-secondary">
                        {ui("Target OpenSSH hosts (1–16, one per line)", "目标 OpenSSH 主机（1–16 台，每行一个）")}
                    </label>
                    {quickPickChoices.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pb-1">
                            <span className="text-[11px] text-muted mr-0.5">{ui("Quick pick:", "快捷添加：")}</span>
                            {(showAllQuickPick
                                ? quickPickChoices
                                : quickPickChoices.slice(0, InitialBatchQuickPickLimit)
                            ).map((item) => {
                                const active = selectedTargets.includes(item.value);
                                return (
                                    <button
                                        key={item.value}
                                        type="button"
                                        disabled={busy}
                                        onClick={() => toggleKnownHost(item.value)}
                                        className={cn(
                                            "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer disabled:opacity-40",
                                            active
                                                ? "border-accent/45 bg-accent/15 text-accent"
                                                : "border-white/10 bg-white/[0.04] text-secondary hover:bg-white/[0.1] hover:text-primary"
                                        )}
                                    >
                                        <i className={cn("fa text-[9px]", active ? "fa-check" : "fa-plus")} aria-hidden="true" />
                                        <span>{item.label}</span>
                                    </button>
                                );
                            })}
                            {quickPickChoices.length > InitialBatchQuickPickLimit && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    aria-expanded={showAllQuickPick}
                                    onClick={() => setShowAllQuickPick((prev) => !prev)}
                                    className="rounded-md border border-dashed border-white/15 bg-white/[0.02] px-2 py-0.5 text-[11px] text-muted hover:bg-white/[0.08] hover:text-primary transition-colors cursor-pointer disabled:opacity-40"
                                >
                                    {showAllQuickPick
                                        ? ui("Show less", "收起")
                                        : ui(
                                              `+${quickPickChoices.length - InitialBatchQuickPickLimit} more`,
                                              `展开其余 ${quickPickChoices.length - InitialBatchQuickPickLimit} 个`
                                          )}
                                </button>
                            )}
                        </div>
                    )}
                    <textarea
                        id="remote-batch-hosts"
                        rows={3}
                        value={targets}
                        disabled={busy}
                        placeholder={"web-01\nweb-02"}
                        onChange={(e) => {
                            setTargets(e.target.value);
                            setPlan(null);
                        }}
                        className={cn(RemoteInputClass, "font-mono resize-y")}
                    />
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="remote-batch-cmd" className="block text-xs font-medium text-secondary">
                        {ui("Command to run", "要执行的命令")}
                    </label>
                    <textarea
                        id="remote-batch-cmd"
                        rows={3}
                        value={command}
                        disabled={busy}
                        placeholder="uname -a && uptime"
                        onChange={(e) => {
                            setCommand(e.target.value);
                            setPlan(null);
                        }}
                        className={cn(RemoteInputClass, "font-mono resize-y")}
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={busy || !targets.trim() || !command.trim()}
                        onClick={() => void action(async () => preview())}
                        className={RemotePrimaryBtnClass}
                    >
                        <i className="fa fa-eye text-[10px]" aria-hidden="true" />
                        <span>{ui("Preview execution plan", "预览执行计划")}</span>
                    </button>
                    {busy && running.current && (
                        <button
                            type="button"
                            onClick={() => {
                                cancel();
                                setMessage(
                                    ui(
                                        "Stopped the local SSH client. Remaining hosts are skipped. Check the remote process on its host.",
                                        "已停止本机 SSH 客户端，剩余主机将跳过。请在对应主机上核对远端进程状态。"
                                    )
                                );
                            }}
                            className={RemoteDangerBtnClass}
                        >
                            <i className="fa fa-stop text-[10px]" aria-hidden="true" />
                            <span>{ui("Stop", "停止")}</span>
                        </button>
                    )}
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

            {plan && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/[0.08] p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                        <i className="fa fa-shield-halved text-amber-400" aria-hidden="true" />
                        <span>
                            {ui(
                                `Confirm command on ${plan.hosts.length} ${plan.hosts.length === 1 ? "host" : "hosts"}`,
                                `确认在 ${plan.hosts.length} 台主机上依次执行`
                            )}
                        </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {plan.hosts.map((h) => (
                            <span
                                key={h}
                                className="rounded-md border border-amber-400/30 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-amber-100"
                            >
                                {labelFor(h)}
                            </span>
                        ))}
                    </div>
                    <pre className="max-h-40 overflow-auto rounded-lg bg-black/45 p-2.5 font-mono text-xs text-primary whitespace-pre-wrap break-words">
                        {plan.command}
                    </pre>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void action(execute)}
                            className={RemotePrimaryBtnClass}
                        >
                            <i className="fa fa-play text-[10px]" aria-hidden="true" />
                            <span>
                                {ui("Run on", "确认运行于")} {plan.hosts.length}{" "}
                                {plan.hosts.length === 1 ? ui("host", "台主机") : ui("hosts", "台主机")}
                            </span>
                        </button>
                        <button type="button" onClick={() => setPlan(null)} className={RemoteSecondaryBtnClass}>
                            {ui("Cancel", "取消")}
                        </button>
                    </div>
                </div>
            )}

            {currentHost && (
                <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-xs text-accent"
                >
                    <i className="fa fa-spinner fa-spin" aria-hidden="true" />
                    <span>
                        {ui("Running on", "正在运行：")} <strong className="font-mono">{labelFor(currentHost)}</strong> ·{" "}
                        {results.length}/{totalHosts} {ui("finished", "台已完成")}
                    </span>
                </div>
            )}

            {results.length > 0 && (
                <div className="space-y-2.5">
                    {results.map((r) => (
                        <div
                            key={r.host}
                            className="overflow-hidden rounded-xl border border-white/12 bg-white/[0.025]"
                        >
                            <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-black/20 px-3 py-2">
                                <span className="font-mono text-xs font-semibold text-primary">{labelFor(r.host)}</span>
                                <span
                                    className={cn(
                                        "rounded-full px-2 py-0.5 text-[10px] font-medium",
                                        r.status === "ok"
                                            ? "bg-accent/20 text-accent"
                                            : r.status === "error"
                                              ? "bg-red-500/20 text-red-300"
                                              : "bg-amber-500/20 text-amber-200"
                                    )}
                                >
                                    {r.summary}
                                </span>
                            </div>
                            {r.output.trim() && (
                                <pre className="max-h-64 overflow-auto p-3 font-mono text-[11px] leading-5 text-secondary whitespace-pre-wrap break-words">
                                    {r.output}
                                </pre>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
