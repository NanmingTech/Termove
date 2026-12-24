// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atoms, createBlock, getApi } from "@/app/store/global";
import { modalsModel } from "@/app/store/modalmodel";
import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import {
    clearJournal,
    readJournal,
    redactExcerpt,
    type CommandEntry,
    type CommandTemplate,
} from "@/app/view/term/command-journal";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./modal";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { exportWorkspace, readDisplayPreferences } from "./workspace-export";

const button = "cursor-pointer rounded border border-white/20 px-2 py-1 disabled:opacity-50";
function download(filename: string, data: string) {
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function localizeProcessRole(role: string, t: (en: string, zh: string) => string): string {
    switch (role) {
        case "Current renderer":
            return t("Current renderer", "当前渲染进程");
        case "Go backend":
            return t("Go backend", "Go 后端服务");
        case "Browser":
            return t("Browser", "主进程");
        case "GPU":
            return t("GPU", "图形加速进程 (GPU)");
        case "Utility":
            return t("Utility", "辅助进程");
        case "Tab":
            return t("Tab", "标签页渲染进程");
        default:
            return role;
    }
}

export function DesktopDiagnostics() {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const workspace = useAtomValue(atoms.workspace);
    const config = useAtomValue(atoms.fullConfigAtom);
    const [stats, setStats] = useState<Awaited<ReturnType<ElectronApi["desktopDiagnostics"]>>>(null);
    const [scroll, setScroll] = useState<{ frames: number; medianMs: number; p95Ms: number }>(null);
    const [busy, setBusy] = useState(false);
    const [text, setText] = useState("");
    const [kind, setKind] = useState<"diagnostics" | "history" | "workspace">("diagnostics");
    const [preferences, setPreferences] = useState<SettingsType>(null);
    const [message, setMessage] = useState("");
    const [confirmDelete, setConfirmDelete] = useState<"templates" | "commands" | null>(null);
    const alive = useRef(true);
    const refreshInFlightRef = useRef<Promise<void> | null>(null);
    useEffect(() => {
        alive.current = true;
        void refresh();
        return () => {
            alive.current = false;
        };
    }, []);

    async function refresh() {
        const task = (async () => {
            try {
                const next = await getApi().desktopDiagnostics();
                if (alive.current) setStats(next);
            } catch {
                if (alive.current) setMessage(t("Process measurements are unavailable.", "暂时无法读取进程测量信息。"));
            }
        })();
        refreshInFlightRef.current = task;
        try {
            await task;
        } finally {
            if (refreshInFlightRef.current === task) {
                refreshInFlightRef.current = null;
            }
        }
    }

    async function sampleScroll() {
        if (refreshInFlightRef.current) {
            await refreshInFlightRef.current;
        }
        const { getAllBasicTermModels } = await import("@/app/view/term/term-model");
        const term = getAllBasicTermModels()
            .map((m) => m.termRef.current?.terminal)
            .find((t) => t?.buffer.active.type === "normal" && t.buffer.active.baseY > 0);
        if (!term) {
            setMessage(
                t(
                    "Open a terminal with scrollback in this tab, then try again.",
                    "请先在当前标签页中打开含有回滚输出的终端，再重试。"
                )
            );
            return;
        }
        setBusy(true);
        setMessage("");
        const previous = term.buffer.active.viewportY;
        try {
            const samples: number[] = [];
            let last = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
            for (let i = 0; i < 60 && alive.current; i++) {
                term.scrollLines(i % 2 ? 1 : -1);
                const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
                samples.push(now - last);
                last = now;
            }
            samples.sort((a, b) => a - b);
            if (alive.current)
                setScroll({
                    frames: samples.length,
                    medianMs: Math.round(samples[30]),
                    p95Ms: Math.round(samples[56]),
                });
        } finally {
            term.scrollToLine(previous);
            if (alive.current) setBusy(false);
        }
    }

    function report() {
        if (!stats) return;
        const paint = performance.getEntriesByType("paint").find((p) => p.name === "first-contentful-paint");
        setKind("diagnostics");
        setText(
            JSON.stringify(
                {
                    version: stats.version,
                    platform: stats.platform,
                    windowCount: stats.windows,
                    openTabs: workspace?.tabids?.length ?? 0,
                    firstWindowMs: stats.firstWindowMs,
                    rendererFirstPaintMs: paint ? Math.round(paint.startTime) : null,
                    memoryKiB: stats.processes.map(({ role, rssKiB, privateKiB }) => ({
                        role,
                        privateKiB: privateKiB ?? null,
                        rssKiB,
                    })),
                    memoryTotalsMiB: {
                        privateMiB: stats.processes.some((p) => p.privateKiB != null)
                            ? Number(
                                  (
                                      stats.processes.reduce((sum, p) => sum + (p.privateKiB ?? 0), 0) / 1024
                                  ).toFixed(1)
                              )
                            : null,
                        workingSetSumMiB: Number(
                            (stats.processes.reduce((sum, p) => sum + (p.rssKiB ?? 0), 0) / 1024).toFixed(1)
                        ),
                    },
                    scrollFrameSample: scroll,
                },
                null,
                2
            )
        );
    }

    async function journal() {
        try {
            const [rows, templates] = await Promise.all([
                readJournal<CommandEntry>("commands"),
                readJournal<CommandTemplate>("templates"),
            ]);
            const safe = (v: string) => redactExcerpt(v || "");
            setKind("history");
            setText(
                JSON.stringify(
                    {
                        version: 1,
                        commands: rows.map((e) => ({
                            ...e,
                            host: safe(e.host),
                            cwd: safe(e.cwd),
                            command: safe(e.command),
                            output: safe(e.output),
                        })),
                        templates: templates.map((t) => ({ ...t, label: safe(t.label), command: safe(t.command) })),
                    },
                    null,
                    2
                )
            );
        } catch {
            setMessage(t("Could not read local history.", "无法读取本地命令历史。"));
        }
    }

    async function workspacePreview() {
        try {
            const result = await exportWorkspace(workspace, config?.settings);
            setKind("workspace");
            setText(JSON.stringify(result, null, 2));
        } catch {
            setMessage(t("Could not read this workspace. Reopen it and try again.", "无法读取当前工作区，请重新打开后重试。"));
        }
    }

    async function manage(meta: MetaType) {
        try {
            await createBlock({ meta }, false, true);
            modalsModel.popModal();
        } catch {
            setMessage(t("Could not open the selected settings.", "无法打开所选设置页。"));
        }
    }

    return (
        <Modal className="w-[600px] max-w-full max-h-[85vh] overflow-auto p-4" onClose={() => modalsModel.popModal()}>
            <div className="flex flex-col gap-3">
                <h2 className="font-semibold">{t("Diagnostics and local data", "诊断与本地数据")}</h2>
                {stats && (
                    <>
                        <p>
                            {t(
                                `First window ${stats.firstWindowMs == null ? "unavailable" : stats.firstWindowMs + " ms"} · ${workspace?.tabids?.length || 0} open tabs`,
                                `首窗显示耗时 ${stats.firstWindowMs == null ? "不可用" : stats.firstWindowMs + " ms"} · 当前已打开 ${workspace?.tabids?.length || 0} 个标签页`
                            )}
                        </p>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border text-secondary">
                                    <th className="py-1 text-left">{t("Process", "进程")}</th>
                                    <th className="py-1 text-left">PID</th>
                                    <th className="py-1 text-right">{t("Private", "独占内存")}</th>
                                    <th className="py-1 text-right">{t("Working set", "工作集 (RSS)")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {stats.processes.map((p) => (
                                    <tr key={p.pid} className="border-b border-border/40">
                                        <td className="py-1">{localizeProcessRole(p.role, t)}</td>
                                        <td className="py-1 font-mono text-xs">{p.pid}</td>
                                        <td className="py-1 text-right font-mono text-xs">
                                            {p.privateKiB == null
                                                ? "—"
                                                : (p.privateKiB / 1024).toFixed(1) + " MiB"}
                                        </td>
                                        <td className="py-1 text-right font-mono text-xs">
                                            {p.rssKiB == null
                                                ? t("Unavailable", "不可用")
                                                : (p.rssKiB / 1024).toFixed(1) + " MiB"}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="font-semibold">
                                    <td className="pt-1.5" colSpan={2}>
                                        {t("Total", "合计")}
                                    </td>
                                    <td className="pt-1.5 text-right font-mono text-xs">
                                        {stats.processes.some((p) => p.privateKiB != null)
                                            ? (
                                                  stats.processes.reduce((sum, p) => sum + (p.privateKiB ?? 0), 0) /
                                                  1024
                                              ).toFixed(1) + " MiB"
                                            : "—"}
                                    </td>
                                    <td className="pt-1.5 text-right font-mono text-xs">
                                        {(
                                            stats.processes.reduce((sum, p) => sum + (p.rssKiB ?? 0), 0) / 1024
                                        ).toFixed(1) + " MiB"}
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                        <p className="text-xs text-secondary">
                            {t(
                                "Note: Chromium processes share binary and GPU pages, so summing Working Set (RSS) overstates true exclusive RAM; Private memory reflects exclusive footprint.",
                                "说明：Chromium 多进程会共享只读代码段与 GPU 内存页，工作集直接相加会高于实际独占内存；独占内存更接近真实额外占用。"
                            )}
                        </p>
                    </>
                )}
                <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void refresh()}>
                        {t("Refresh memory", "刷新内存占用")}
                    </button>
                    <button className={button} disabled={busy} onClick={() => void sampleScroll()}>
                        {busy ? t("Measuring…", "测量中…") : t("Measure terminal scrolling", "测量终端滚动帧率")}
                    </button>
                    <button className={button} disabled={!stats} onClick={report}>
                        {t("Preview diagnostic report", "预览诊断报告")}
                    </button>
                </div>
                {scroll && (
                    <p>
                        {t(
                            `${scroll.frames} frames · median ${scroll.medianMs} ms · 95th percentile ${scroll.p95Ms} ms`,
                            `${scroll.frames} 帧 · 中位帧耗时 ${scroll.medianMs} ms · P95 耗时 ${scroll.p95Ms} ms`
                        )}
                    </p>
                )}
                <h3>{t("Local command history and templates", "本地命令历史与模板")}</h3>
                <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void journal()}>
                        {t("Preview export", "预览导出内容")}
                    </button>
                    <button className={button} onClick={() => setConfirmDelete("commands")}>
                        {t("Clear command history…", "清空命令历史…")}
                    </button>
                    <button className={button} onClick={() => setConfirmDelete("templates")}>
                        {t("Clear templates…", "清空命令模板…")}
                    </button>
                </div>
                {confirmDelete && (
                    <div className="flex flex-col gap-2">
                        <p>
                            {confirmDelete === "templates"
                                ? t(
                                      "Permanently clear all saved templates on this computer?",
                                      "确定清除此设备上保存的全部命令模板吗？"
                                  )
                                : t(
                                      "Permanently clear all recorded commands and their output on this computer?",
                                      "确定清除此设备上记录的全部命令历史及其输出吗？"
                                  )}
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <button
                                className={button}
                                onClick={async () => {
                                    try {
                                        await clearJournal(confirmDelete);
                                        setText("");
                                        setConfirmDelete(null);
                                        setMessage(
                                            confirmDelete === "templates"
                                                ? t("Templates cleared.", "已清空命令模板。")
                                                : t("Command history cleared.", "已清空命令历史。")
                                        );
                                    } catch {
                                        setMessage(t("Could not clear history.", "无法清除本地记录。"));
                                    }
                                }}
                            >
                                {t("Delete local records", "确认清除本地记录")}
                            </button>
                            <button className={button} onClick={() => setConfirmDelete(null)}>
                                {t("Cancel", "取消")}
                            </button>
                        </div>
                    </div>
                )}
                <details>
                    <summary className="cursor-pointer">
                        {t("Workspace, hosts and credentials", "工作区、主机与凭据")}
                    </summary>
                    <p className="my-2 text-secondary">
                        {t(
                            "The export records tab names and layout for reference. Display preferences can be restored below. For saved hosts, use Hosts and sessions.",
                            "导出文件仅记录标签页名称和面板布局以供参考，并可在下方恢复显示偏好设置。已保存主机请在「主机与会话」中管理。"
                        )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <button className={button} disabled={!workspace} onClick={() => void workspacePreview()}>
                            {t("Preview workspace export", "预览工作区导出")}
                        </button>
                        <label className={button}>
                            {t("Import display preferences…", "导入显示偏好设置…")}
                            <input
                                type="file"
                                accept=".json"
                                className="sr-only"
                                onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    setPreferences(null);
                                    if (!file) return;
                                    try {
                                        if (file.size > 1048576)
                                            throw new Error(
                                                t("Choose an export under 1 MB.", "请选择小于 1 MB 的导出文件。")
                                            );
                                        setPreferences(readDisplayPreferences(await file.text()));
                                    } catch (err) {
                                        setMessage(String(err));
                                    }
                                }}
                            />
                        </label>
                        {preferences && (
                            <div className="flex flex-col gap-2">
                                <pre className="select-text">{JSON.stringify(preferences, null, 2)}</pre>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        className={button}
                                        onClick={async () => {
                                            try {
                                                await RpcApi.SetConfigCommand(TabRpcClient, preferences);
                                                setMessage(t("Display preferences restored.", "已恢复显示偏好设置。"));
                                                setPreferences(null);
                                            } catch (err) {
                                                setMessage(String(err));
                                            }
                                        }}
                                    >
                                        {t("Apply these preferences", "应用这些偏好设置")}
                                    </button>
                                    <button className={button} onClick={() => setPreferences(null)}>
                                        {t("Cancel", "取消")}
                                    </button>
                                </div>
                            </div>
                        )}
                        <button className={button} onClick={() => void manage({ view: "sessions" })}>
                            {t("Hosts and sessions", "主机与会话")}
                        </button>
                        <button
                            className={button}
                            onClick={() => void manage({ view: "waveconfig", file: "waveai.json" })}
                        >
                            {t("Manage personal models", "管理个人 AI 模型")}
                        </button>
                        <button className={button} onClick={() => void manage({ view: "waveconfig", file: "secrets" })}>
                            {t("Manage saved credentials", "管理已保存凭据")}
                        </button>
                        <button
                            className={button}
                            disabled={!workspace}
                            onClick={() => getApi().deleteWorkspace(workspace.oid)}
                        >
                            {t("Delete this workspace…", "删除当前工作区…")}
                        </button>
                    </div>
                </details>
                {text && (
                    <>
                        <label>
                            {t("Review before sharing", "分享前请检查内容")}
                            <textarea
                                className="w-full rounded border border-white/25 bg-transparent p-2 font-mono text-xs"
                                rows={7}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                            />
                        </label>
                        <div className="flex flex-wrap gap-2">
                            <button className={button} onClick={() => download("termove-" + kind + ".json", text)}>
                                {t("Save reviewed copy", "保存已核对副本")}
                            </button>
                            {kind === "diagnostics" && (
                                <button
                                    className={button}
                                    onClick={async () => {
                                        try {
                                            await navigator.clipboard.writeText(text);
                                            getApi().openExternal(
                                                isChinese
                                                    ? "https://termove.nanmingtech.com/feedback/zh"
                                                    : "https://termove.nanmingtech.com/feedback/en"
                                            );
                                            setMessage(
                                                t(
                                                    "Report copied. Paste it into the feedback form and review before submitting.",
                                                    "诊断报告已复制，请粘贴至反馈表单并确认无敏感信息后提交。"
                                                )
                                            );
                                        } catch {
                                            setMessage(
                                                t(
                                                    "Clipboard unavailable. Save a copy instead.",
                                                    "剪贴板不可用，请改用「保存已核对副本」。"
                                                )
                                            );
                                        }
                                    }}
                                >
                                    {t("Copy report and open feedback form…", "复制报告并打开反馈表单…")}
                                </button>
                            )}
                        </div>
                    </>
                )}
                {message && <p role="status">{message}</p>}
            </div>
        </Modal>
    );
}
