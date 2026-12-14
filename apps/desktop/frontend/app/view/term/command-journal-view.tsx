// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { useEffect, useState } from "react";
import {
    commandResult,
    readJournal,
    recordingEnabled,
    redactExcerpt,
    setRecording,
    writeJournal,
    type CommandEntry,
    type CommandTemplate,
} from "./command-journal";

const button = "cursor-pointer rounded border border-white/20 px-2 py-1 disabled:opacity-50";
const field = "w-full rounded border border-white/20 bg-transparent p-1";

export function CommandJournal({ close, insert }: { close: () => void; insert: (command: string) => void }) {
    const t = useUiText();
    const [entries, setEntries] = useState<CommandEntry[]>([]);
    const [templates, setTemplates] = useState<CommandTemplate[]>([]);
    const [enabled, setEnabled] = useState(recordingEnabled);
    const [query, setQuery] = useState("");
    const [result, setResult] = useState("");
    const [selected, setSelected] = useState("");
    const [preview, setPreview] = useState("");
    const [draft, setDraft] = useState("");
    const [label, setLabel] = useState("");
    const [templateId, setTemplateId] = useState<string>(null);
    const [params, setParams] = useState<Record<string, string>>({});
    const [status, setStatus] = useState("");
    const [tab, setTab] = useState<"history" | "templates">("history");
    const resultLabels: Record<string, string> = {
        Succeeded: t("Succeeded", "成功"),
        Failed: t("Failed", "失败"),
        Interrupted: t("Interrupted", "已中断"),
        Unknown: t("Unknown", "未知"),
    };
    useEffect(() => {
        let alive = true;
        let revision = 0;
        const fail = () => {
            if (alive) setStatus(t("Could not access local command records.", "无法访问本地命令历史记录。"));
        };
        async function load() {
            const now = ++revision;
            setEnabled(recordingEnabled());
            try {
                const [items, saved] = await Promise.all([
                    readJournal<CommandEntry>("commands"),
                    readJournal<CommandTemplate>("templates"),
                ]);
                if (alive && now === revision) {
                    setEntries(items.sort((a, b) => b.started - a.started));
                    setTemplates(saved);
                }
            } catch {
                fail();
            }
        }
        void load();
        window.addEventListener("termove-command-journal-change", load);
        window.addEventListener("termove-command-journal-error", fail);
        window.addEventListener("focus", load);
        window.addEventListener("storage", load);
        return () => {
            alive = false;
            window.removeEventListener("termove-command-journal-change", load);
            window.removeEventListener("termove-command-journal-error", fail);
            window.removeEventListener("focus", load);
            window.removeEventListener("storage", load);
        };
    }, []);

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            setStatus(t("Copied to clipboard.", "已复制到剪贴板。"));
        } catch {
            setStatus(t("Clipboard unavailable. Select and copy the text manually.", "剪贴板不可用，请手动选中并复制文本。"));
        }
    }
    async function save(store: "templates" | "commands", value: string | CommandTemplate) {
        try {
            await writeJournal(store, value);
            setStatus(t("Saved locally.", "已保存到本地。"));
        } catch {
            setStatus(t("Could not save the change.", "保存更改失败。"));
        }
    }
    function editTemplate(command: string, title: string, id: string = null) {
        setTemplateId(id);
        setTab("templates");
        setDraft(command);
        setLabel(title);
        setParams({});
        setStatus("");
    }
    const entry = entries.find((e) => e.id === selected);
    const keys = Array.from(new Set(Array.from(draft.matchAll(/\{\{([a-zA-Z_]\w*)\}\}/g), (m) => m[1])));
    const rendered = draft.replace(/\{\{([a-zA-Z_]\w*)\}\}/g, (text, key) => params[key] || text);
    const matches = entries.filter(
        (e) =>
            (!result || commandResult(e) === result) &&
            [e.command, e.host, e.cwd].some((v) => v.toLowerCase().includes(query.toLowerCase()))
    );

    return (
        <section
            role="dialog"
            aria-label={t("Command history", "命令历史")}
            className="absolute inset-0 z-20 flex flex-col gap-2 overflow-auto bg-panel p-3 text-sm"
            onContextMenu={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                if (e.key === "Escape") {
                    e.stopPropagation();
                    close();
                }
            }}
        >
            <div className="flex justify-between gap-2">
                <h3>{t("Command history", "命令历史")} </h3>
                <button autoFocus className={button} onClick={close}>
                    {t("Back to terminal", "返回终端")} 
                </button>
            </div>
            <div className="flex gap-2">
                <button className={button} aria-pressed={tab === "history"} onClick={() => setTab("history")}>
                    {t("History", "历史")} 
                </button>
                <button className={button} aria-pressed={tab === "templates"} onClick={() => setTab("templates")}>
                    {t("Templates", "模板")} 
                </button>
            </div>
            {tab === "history" ? (
                <>
                    <label>
                        <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => {
                                setRecording(e.target.checked);
                                setEnabled(e.target.checked);
                            }}
                        />{" "}
                        {t("Record commands and output on this computer", "在此电脑上记录命令与输出")}
                    </label>
                    <p className="text-secondary">
                        {t(
                            "Keeps the latest 300 commands reported by shell integration. Output can contain private data.",
                            "保留由 Shell 集成上报的最近 300 条命令记录。输出内容可能包含敏感信息。"
                        )}
                    </p>
                    <input
                        className={field}
                        aria-label={t("Search command history", "查找命令历史")}
                        placeholder={t("Search command, host or folder", "查找命令、主机或目录")}
                        value={query}
                        onChange={(e) => { setSelected(""); setQuery(e.target.value); }}
                    />
                    <select
                        className={field}
                        aria-label={t("Command result", "命令执行结果")}
                        value={result}
                        onChange={(e) => { setSelected(""); setResult(e.target.value); }}
                    >
                        <option value="">{t("All results", "所有结果")} </option>
                        {["Succeeded", "Failed", "Interrupted", "Unknown"].map((s) => (
                            <option key={s} value={s}>
                                {resultLabels[s] ?? s}
                            </option>
                        ))}
                    </select>
                    {!matches.length && (
                        <p>
                            {entries.length
                                ? t("No matches. Try a different search or result.", "没有匹配的记录，请尝试其他搜索词或筛选状态。")
                                : enabled
                                  ? t(
                                        "No commands recorded yet. Run a command in a shell with shell integration.",
                                        "暂无已记录的命令。请在已启用 Shell 集成的终端中执行命令。"
                                    )
                                  : t(
                                        "Recording is off. Enable it above to keep future commands.",
                                        "命令记录已关闭。勾选上方开关即可记录后续执行的命令。"
                                    )}
                        </p>
                    )}
                    {(!entry ? matches : []).map((e) => (
                        <button
                            key={e.id}
                            className={button + " text-left"}
                            onClick={() => {
                                setSelected(e.id);
                                setPreview("");
                            }}
                        >
                            <strong className="break-all">{e.command}</strong>
                            <span className="ml-2">{resultLabels[commandResult(e)] ?? commandResult(e)}</span>
                            <div className="text-secondary break-all">
                                {e.host} · {e.cwd || t("Folder unknown", "目录未知")} · {new Date(e.started).toLocaleString()}
                            </div>
                        </button>
                    ))}
                    {entry && (
                        <article className="flex flex-col gap-2 rounded border border-white/20 p-2">
                            <button className={button} onClick={() => setSelected("")}>{t("Back to results", "返回结果")} </button>
                            <strong className="break-all">{entry.command}</strong>
                            <div className="flex gap-2"><button className={button} onClick={() => void copy(entry.command)}>{t("Copy command", "复制命令")} </button>
                            <button className={button} disabled={/[\x00-\x1f\x7f]/.test(entry.command)} onClick={() => { insert(entry.command); close(); }}>{t("Insert in terminal", "填入终端")} </button></div>
                            <p>
                                {t("Exit", "退出码")} {entry.exit ?? t("unknown", "未知")} ·{" "}
                                {entry.ended == null
                                    ? t("Duration unknown", "耗时未知")
                                    : ((entry.ended - entry.started) / 1000).toFixed(2) + " s"}
                            </p>
                            <pre className="select-text whitespace-pre-wrap break-all">
                                {entry.output || t("No output captured.", "未捕获到命令输出。")}
                            </pre>
                            <div className="flex flex-wrap gap-2">
                                <button className={button} onClick={() => editTemplate(entry.command, "")}>
                                    {t("Save as template…", "另存为模板…")} 
                                </button>
                                <button
                                    className={button}
                                    onClick={() => setPreview(redactExcerpt(entry.command + "\n" + entry.output))}
                                >
                                    {t("Preview excerpt…", "预览摘录…")} 
                                </button>
                                <button
                                    className={button}
                                    onClick={async () => {
                                        await save("commands", entry.id);
                                        setPreview("");
                                    }}
                                >
                                    {t("Delete record", "删除记录")}
                                </button>
                            </div>
                            {preview && (
                                <>
                                    <label>
                                        {t("Review and remove private text", "检查并移除敏感文本")}
                                        <textarea
                                            className={field}
                                            rows={5}
                                            value={preview}
                                            onChange={(e) => setPreview(e.target.value)}
                                        />
                                    </label>
                                    <button className={button} onClick={() => void copy(preview)}>
                                        {t("Copy reviewed excerpt", "复制已检查的摘录")}
                                    </button>
                                </>
                            )}
                        </article>
                    )}
                </>
            ) : (
                <>
                    <button className={button} onClick={() => editTemplate("", "")}>
                        {t("New template", "新建模板")} 
                    </button>
                    {templates.map((template) => (
                        <div key={template.id} className="flex gap-2">
                            <button className={button} onClick={() => editTemplate(template.command, template.label, template.id)}>
                                {template.label}
                            </button>
                            <button
                                className={button}
                                onClick={async () => {
                                    await save("templates", template.id);
                                    if (template.id === templateId) editTemplate("", "");
                                }}
                            >
                                {t("Remove", "移除")} 
                            </button>
                        </div>
                    ))}
                    <label>
                        {t("Template name", "模板名称")} 
                        <input className={field} value={label} onChange={(e) => setLabel(e.target.value)} />
                    </label>
                    <label>
                        {t("Command template", "命令模板")} 
                        <textarea
                            className={field}
                            placeholder="git log -- {{path}}"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                        />
                    </label>
                    {keys.map((k) => (
                        <label key={k}>
                            {k}
                            <input
                                className={field}
                                value={params[k] || ""}
                                onChange={(e) => setParams({ ...params, [k]: e.target.value })}
                            />
                        </label>
                    ))}
                    {draft && <pre className="select-text whitespace-pre-wrap break-all">{rendered}</pre>}
                    <div className="flex gap-2">
                        <button
                            className={button}
                            disabled={!label.trim() || !draft.trim()}
                            onClick={async () => {
                                const id = templateId ?? crypto.randomUUID();
                                setTemplateId(id);
                                await save("templates", { id, label: label.trim(), command: draft });
                            }}
                        >
                            {t("Save template", "保存模板")} 
                        </button>
                        <button
                            className={button}
                            disabled={!draft.trim() || keys.some((k) => !params[k])}
                            onClick={() => void copy(rendered)}
                        >
                            {t("Copy command", "复制命令")} 
                        </button>
                    </div>
                </>
            )}
            {status && <p role="status">{status}</p>}
        </section>
    );
}
