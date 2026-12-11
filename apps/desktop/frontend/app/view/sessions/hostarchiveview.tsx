// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { useState } from "react";
import { ArchivedHost, decryptHosts, encryptHosts, MaxArchive } from "./hostarchive";
import { connectionToShare, sessionLink } from "./sessionlink";

export function HostArchiveView({
    choices,
    configs,
    groups,
    review,
    imported, setImported, save, importAll,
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
        return { id: c.value, name: c.label.slice(0, 100), link, group: groups[c.value] || "" };
    });
    async function submit() {
        setBusy(true);
        setMessage("");
        setImported([]);
        try {
            if (mode === "export") {
                if (password !== confirmPassword) throw Error("Passphrases do not match.");
                const archive = await encryptHosts(
                    candidates.filter((c) => picked.includes(c.id)),
                    password
                );
                if (!await save("termove-hosts.json", archive)) { setMessage("Export cancelled."); return; }
                setMessage("Encrypted archive saved.");
            } else {
                if (!file || file.size > MaxArchive) throw new Error("Choose a Termove archive under 512 KiB.");
                setImported(await decryptHosts(await file.text(), password));
                setMessage("Choose a host to review and connect.");
            }
            setPassword("");
            setConfirmPassword("");
        } catch (e) {
            setMessage(String(e));
        } finally {
            setBusy(false);
        }
    }
    const link = "cursor-pointer text-accent disabled:opacity-50";
    return (
        <div>
            <button
                className={link}
                aria-expanded={open}
                onClick={() => {
                    setOpen(!open);
                    setPassword("");
                    setMessage("");
                    setImported([]);
                }}
            >{ui("Encrypted host archive…", "加密主机归档…")}</button>
            {open && mode === "export" && <label>{ui("Confirm archive passphrase", "确认归档口令")}<input type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} /></label>}
            {imported.length > 0 && <button disabled={busy} onClick={async () => {
                setBusy(true);
                try { await importAll(); setMessage("Hosts saved."); } catch(e) { setMessage(String(e)); } finally { setBusy(false); }
            }}>{ui("Save all", "保存全部")} {imported.length} {ui("reviewed hosts", "台已检查的主机")}</button>}
            {open && (
                <form
                    className="mt-2 flex flex-col gap-2 rounded border border-white/20 p-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void submit();
                    }}
                >
                    <label>{ui("Action", "操作")}{" "}
                        <select
                            value={mode}
                            disabled={busy}
                            onChange={(e) => {
                                setMode(e.target.value);
                                setPassword("");
                                setMessage("");
                                setImported([]);
                            }}
                        >
                            <option value="export">{ui("Export selected hosts", "导出所选主机")}</option>
                            <option value="import">{ui("Import hosts", "导入主机")}</option>
                        </select>
                    </label>
                    {mode === "export" ? (
                        <fieldset>
                            <legend>{ui("Hosts to include", "要导出的主机")}</legend>
                            {!candidates.length && <p>{ui("No saved hosts.", "尚未保存主机。")}</p>}
                            {candidates.map((h) => (
                                <label key={h.id} className="flex items-center gap-2">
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
                                    {h.name}
                                    {!h.link && " · Requires explicit SSH endpoints"}
                                </label>
                            ))}
                            <p className="text-sm text-secondary">{ui("Includes selected addresses and groups. Each device supplies its own SSH credentials.", "包含所选地址和分组。每台设备自行提供 SSH 凭据。")}</p>
                        </fieldset>
                    ) : (
                        <label>{ui("Encrypted archive", "加密归档")}{" "}
                            <input
                                type="file"
                                accept="application/json,.json"
                                onChange={(e) => setFile(e.target.files?.[0])}
                            />
                        </label>
                    )}
                    <label>{ui("Archive passphrase", "归档口令")}{" "}
                        <input
                            type="password"
                            autoComplete={mode === "export" ? "new-password" : "off"}
                            minLength={mode === "export" ? 12 : 1}
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                    </label>
                    {mode === "export" && (
                        <span className="text-sm text-secondary">{ui("Use at least 12 characters. Keep the passphrase to open this archive.", "至少使用 12 个字符。请保存口令，以便重新打开归档。")}</span>
                    )}
                    <button
                        className={link + " self-start"}
                        disabled={busy || (mode === "export" ? !picked.length : !file)}
                    >
                        {busy ? ui("Working…", "处理中…") : mode === "export" ? "Save encrypted archive" : "Unlock archive"}
                    </button>
                    {message && <p role="status">{message}</p>}
                    {imported.map((h, i) => (
                        <button key={i} type="button" className={link + " self-start"} onClick={() => review(h)}>{ui("Review", "检查")}{h.name || "host"} {h.group && "· " + h.group}
                        </button>
                    ))}
                </form>
            )}
        </div>
    );
}
