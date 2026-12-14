// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { useState } from "react";
import { ArchivedHost, decryptHosts, encryptHosts, MaxArchive } from "./hostarchive";
import { connectionToShare, readSessionLink, sessionLink } from "./sessionlink";

function cleanExportHostName(value: string, configs: Record<string, ConnKeywords>): string {
    const custom = configs?.[value]?.["display:name"]?.trim();
    if (custom) return custom.slice(0, 100);
    if (!/^termove-session-/.test(value) && !value.includes("@")) return value.slice(0, 100);
    return "";
}

function describeImportedHost(host: ArchivedHost): string {
    if (host.name) return host.name;
    try {
        const { draft } = readSessionLink(host.link);
        return draft.user ? `${draft.user}@${draft.host}` : draft.host;
    } catch {
        return "host";
    }
}

export function HostArchiveView({
    choices,
    configs,
    groups,
    review,
    imported,
    setImported,
    save,
    importAll,
}: {
    choices: { value: string; label: string }[];
    configs: Record<string, ConnKeywords>;
    groups: Record<string, string>;
    review: (h: ArchivedHost) => void;
    imported: ArchivedHost[];
    setImported: (list: ArchivedHost[]) => void;
    save: (filename: string, text: string) => Promise<boolean>;
    importAll: () => Promise<void>;
}) {
    const ui = useUiText();
    const [open, setOpen] = useState(imported.length > 0);
    const [mode, setMode] = useState(imported.length ? "import" : "export");
    const [picked, setPicked] = useState<string[]>([]);
    const [password, setPassword] = useState("");
    const [file, setFile] = useState<File>();
    const [confirmPassword, setConfirmPassword] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const candidates = choices.map((c) => {
        let link = "";
        try {
            if ((configs?.[c.value]?.["ssh:proxyjump"]?.length || 0) <= 1)
                link = sessionLink(connectionToShare(c.value, configs));
        } catch {}
        return {
            id: c.value,
            displayLabel: c.label,
            name: cleanExportHostName(c.value, configs),
            link,
            group: groups[c.value] || "",
        };
    });
    const selectedCandidates = candidates.filter((c) => Boolean(c.link) && picked.includes(c.id));

    async function submit() {
        setBusy(true);
        setMessage("");
        setImported([]);
        try {
            if (mode === "export") {
                if (password !== confirmPassword) throw Error(ui("Passphrases do not match.", "两次输入的口令不一致。"));
                const archive = await encryptHosts(
                    selectedCandidates.map(({ name, group, link }) => ({ name, group, link })),
                    password
                );
                if (!(await save("termove-hosts.json", archive))) {
                    setMessage(ui("Export cancelled.", "已取消导出。"));
                    return;
                }
                setMessage(ui("Encrypted archive saved.", "加密主机归档已保存。"));
            } else {
                if (!file || file.size > MaxArchive)
                    throw new Error(ui("Choose a Termove archive under 512 KiB.", "请选择小于 512 KiB 的 Termove 归档文件。"));
                setImported(await decryptHosts(await file.text(), password));
                setMessage(ui("Choose a host to review and connect.", "请选择要核对并连接的主机。"));
            }
            setPassword("");
            setConfirmPassword("");
        } catch (e) {
            setMessage(String(e));
        } finally {
            setBusy(false);
        }
    }

    const linkClass = "cursor-pointer text-accent disabled:opacity-50";
    const fieldClass = "w-full rounded border border-white/20 bg-transparent px-3 py-2 focus:outline-accent";
    return (
        <div>
            <button
                className={linkClass}
                aria-expanded={open}
                onClick={() => {
                    setOpen(!open);
                    setPassword("");
                    setConfirmPassword("");
                    setMessage("");
                    setImported([]);
                }}
            >
                {ui("Encrypted host archive…", "加密主机归档…")}
            </button>
            {imported.length > 0 && (
                <button
                    className={linkClass + " ml-4"}
                    disabled={busy}
                    onClick={async () => {
                        setBusy(true);
                        try {
                            await importAll();
                            setMessage(ui("Hosts saved.", "主机已全部保存。"));
                        } catch (e) {
                            setMessage(String(e));
                        } finally {
                            setBusy(false);
                        }
                    }}
                >
                    {ui("Save all", "保存全部")} {imported.length} {ui("reviewed hosts", "台已检查的主机")}
                </button>
            )}
            {open && (
                <form
                    className="mt-2 flex flex-col gap-2.5 rounded border border-white/20 p-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void submit();
                    }}
                >
                    <label className="flex flex-col gap-1 text-sm">
                        {ui("Action", "操作")}
                        <select
                            className={fieldClass}
                            value={mode}
                            disabled={busy}
                            onChange={(e) => {
                                setMode(e.target.value);
                                setPassword("");
                                setConfirmPassword("");
                                setMessage("");
                                setImported([]);
                            }}
                        >
                            <option value="export">{ui("Export selected hosts", "导出所选主机")}</option>
                            <option value="import">{ui("Import hosts", "导入主机")}</option>
                        </select>
                    </label>
                    {mode === "export" ? (
                        <fieldset className="flex flex-col gap-1.5">
                            <legend className="text-sm font-medium">{ui("Hosts to include", "要导出的主机")}</legend>
                            {!candidates.length && <p>{ui("No saved hosts.", "尚未保存主机。")}</p>}
                            {candidates.map((h) => (
                                <label key={h.id} className="flex items-center gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        disabled={busy || !h.link}
                                        checked={picked.includes(h.id)}
                                        onChange={(e) =>
                                            setPicked(
                                                e.target.checked
                                                    ? [...picked, h.id]
                                                    : picked.filter((id) => id !== h.id)
                                            )
                                        }
                                    />
                                    <span>
                                        {h.displayLabel}
                                        {!h.link && ui(" · Requires explicit SSH endpoints", " · 需配置明确的 SSH 主机地址")}
                                    </span>
                                </label>
                            ))}
                            <p className="text-sm text-secondary">
                                {ui(
                                    "Includes selected addresses and groups. Each device supplies its own SSH credentials.",
                                    "包含所选地址和分组。每台设备自行提供 SSH 凭据。"
                                )}
                            </p>
                        </fieldset>
                    ) : (
                        <label className="flex flex-col gap-1 text-sm">
                            {ui("Encrypted archive", "加密归档")}
                            <input
                                type="file"
                                accept="application/json,.json"
                                onChange={(e) => setFile(e.target.files?.[0])}
                            />
                        </label>
                    )}
                    <label className="flex flex-col gap-1 text-sm">
                        {ui("Archive passphrase", "归档口令")}
                        <input
                            className={fieldClass}
                            type="password"
                            autoComplete={mode === "export" ? "new-password" : "off"}
                            minLength={mode === "export" ? 12 : 1}
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                    </label>
                    {mode === "export" && (
                        <>
                            <label className="flex flex-col gap-1 text-sm">
                                {ui("Confirm archive passphrase", "确认归档口令")}
                                <input
                                    className={fieldClass}
                                    type="password"
                                    autoComplete="new-password"
                                    minLength={12}
                                    required
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                />
                            </label>
                            <span className="text-sm text-secondary">
                                {ui(
                                    "Use at least 12 characters. Keep the passphrase to open this archive.",
                                    "至少使用 12 个字符。请保存口令，以便重新打开归档。"
                                )}
                            </span>
                        </>
                    )}
                    <button
                        className={linkClass + " self-start"}
                        disabled={busy || (mode === "export" ? !selectedCandidates.length : !file)}
                    >
                        {busy
                            ? ui("Working…", "处理中…")
                            : mode === "export"
                              ? ui("Save encrypted archive", "保存加密归档")
                              : ui("Unlock archive", "解锁归档")}
                    </button>
                    {message && <p role="status">{message}</p>}
                    {imported.map((h, i) => (
                        <button key={i} type="button" className={linkClass + " self-start"} onClick={() => review(h)}>
                            {ui("Review ", "检查 ")}
                            {describeImportedHost(h)} {h.group && "· " + h.group}
                        </button>
                    ))}
                </form>
            )}
        </div>
    );
}
