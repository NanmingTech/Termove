// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atoms, createBlock, getApi } from "@/app/store/global";
import { modalsModel } from "@/app/store/modalmodel";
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

export function DesktopDiagnostics() {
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
    useEffect(() => {
        alive.current = true;
        void refresh();
        return () => {
            alive.current = false;
        };
    }, []);

    async function refresh() {
        try {
            const next = await getApi().desktopDiagnostics();
            if (alive.current) setStats(next);
        } catch {
            if (alive.current) setMessage("Process measurements are unavailable.");
        }
    }

    async function sampleScroll() {
        const { getAllBasicTermModels } = await import("@/app/view/term/term-model");
        const term = getAllBasicTermModels()
            .map((m) => m.termRef.current?.terminal)
            .find((t) => t?.buffer.active.type === "normal" && t.buffer.active.baseY > 0);
        if (!term) {
            setMessage("Open a terminal with scrollback in this tab, then try again.");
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
                    memoryKiB: stats.processes.map(({ role, rssKiB }) => ({ role, rssKiB })),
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
            setMessage("Could not read local history.");
        }
    }

    async function workspacePreview() {
        try {
            const result = await exportWorkspace(workspace, config?.settings);
            setKind("workspace");
            setText(JSON.stringify(result, null, 2));
        } catch {
            setMessage("Could not read this workspace. Reopen it and try again.");
        }
    }

    async function manage(meta: MetaType) {
        try {
            await createBlock({ meta }, false, true);
            modalsModel.popModal();
        } catch {
            setMessage("Could not open the selected settings.");
        }
    }

    return (
        <Modal className="w-[600px] max-w-full max-h-[85vh] overflow-auto p-4" onClose={() => modalsModel.popModal()}>
            <div className="flex flex-col gap-3">
                <h2 className="font-semibold">Diagnostics and local data</h2>
                {stats && (
                    <>
                        <p>
                            First window {stats.firstWindowMs == null ? "unavailable" : stats.firstWindowMs + " ms"} ·{" "}
                            {workspace?.tabids?.length || 0} open tabs
                        </p>
                        <table>
                            <thead>
                                <tr>
                                    <th>Process</th>
                                    <th>PID</th>
                                    <th>Working set</th>
                                </tr>
                            </thead>
                            <tbody>
                                {stats.processes.map((p) => (
                                    <tr key={p.pid}>
                                        <td>{p.role}</td>
                                        <td>{p.pid}</td>
                                        <td>
                                            {p.rssKiB == null ? "Unavailable" : (p.rssKiB / 1024).toFixed(1) + " MiB"}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </>
                )}
                <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void refresh()}>
                        Refresh memory
                    </button>
                    <button className={button} disabled={busy} onClick={() => void sampleScroll()}>
                        {busy ? "Measuring…" : "Measure terminal scrolling"}
                    </button>
                    <button className={button} disabled={!stats} onClick={report}>
                        Preview diagnostic report
                    </button>
                </div>
                {scroll && (
                    <p>
                        {scroll.frames} frames · median {scroll.medianMs} ms · 95th percentile {scroll.p95Ms} ms
                    </p>
                )}
                <h3>Local command history and templates</h3>
                <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void journal()}>
                        Preview export
                    </button>
                    <button className={button} onClick={() => setConfirmDelete("commands")}>
                        Clear command history…
                    </button>
                    <button className={button} onClick={() => setConfirmDelete("templates")}>Clear templates…</button>
                </div>
                {confirmDelete && (
                    <div>
                        <p>Permanently clear {confirmDelete === "templates" ? "all saved templates" : "all recorded commands and their output"} on this computer?</p>
                        <button
                            className={button}
                            onClick={async () => {
                                try {
                                    await clearJournal(confirmDelete);
                                    setText("");
                                    setConfirmDelete(null);
                                    setMessage(confirmDelete === "templates" ? "Templates cleared." : "Command history cleared.");
                                } catch {
                                    setMessage("Could not clear history.");
                                }
                            }}
                        >
                            Delete local records
                        </button>
                        <button className={button} onClick={() => setConfirmDelete(null)}>
                            Cancel
                        </button>
                    </div>
                )}
                <details>
                    <summary className="cursor-pointer">Workspace, hosts and credentials</summary>
                    <p className="my-2 text-secondary">
                        The export records tab names and layout for reference. Display preferences can be restored below. For saved hosts, use Hosts and sessions.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <button className={button} disabled={!workspace} onClick={() => void workspacePreview()}>
                            Preview workspace export
                        </button>
                        <label className={button}>Import display preferences…
                            <input type="file" accept=".json" className="sr-only" onChange={async e => {
                                const file = e.target.files?.[0]; e.target.value = ""; setPreferences(null);
                                if (!file) return;
                                try {
                                    if (file.size > 1048576) throw new Error("Choose an export under 1 MB.");
                                    setPreferences(readDisplayPreferences(await file.text()));
                                } catch (err) { setMessage(String(err)); }
                            }} />
                        </label>
                        {preferences && <div><pre className="select-text">{JSON.stringify(preferences, null, 2)}</pre>
                            <button className={button} onClick={async () => {
                                try { await RpcApi.SetConfigCommand(TabRpcClient, preferences); setMessage("Display preferences restored."); setPreferences(null); }
                                catch (err) { setMessage(String(err)); }
                            }}>Apply these preferences</button>
                            <button className={button} onClick={() => setPreferences(null)}>Cancel</button></div>}
                        <button className={button} onClick={() => void manage({ view: "sessions" })}>
                            Hosts and sessions
                        </button>
                        <button
                            className={button}
                            onClick={() => void manage({ view: "waveconfig", file: "waveai.json" })}
                        >
                            Manage personal models
                        </button>
                        <button className={button} onClick={() => void manage({ view: "waveconfig", file: "secrets" })}>
                            Manage saved credentials
                        </button>
                        <button
                            className={button}
                            disabled={!workspace}
                            onClick={() => getApi().deleteWorkspace(workspace.oid)}
                        >
                            Delete this workspace…
                        </button>
                    </div>
                </details>
                {text && (
                    <>
                        <label>
                            Review before sharing
                            <textarea
                                className="w-full rounded border border-white/25 bg-transparent p-2 font-mono text-xs"
                                rows={7}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                            />
                        </label>
                        <div className="flex flex-wrap gap-2">
                            <button className={button} onClick={() => download("termove-" + kind + ".json", text)}>
                                Save reviewed copy
                            </button>
                            {kind === "diagnostics" && (
                                <button
                                    className={button}
                                    onClick={async () => {
                                        try {
                                            await navigator.clipboard.writeText(text);
                                            getApi().openExternal("https://termove.nanmingtech.com/feedback/en");
                                            setMessage(
                                                "Report copied. Paste it into the feedback form and review before submitting."
                                            );
                                        } catch {
                                            setMessage("Clipboard unavailable. Save a copy instead.");
                                        }
                                    }}
                                >
                                    Copy report and open feedback form…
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
