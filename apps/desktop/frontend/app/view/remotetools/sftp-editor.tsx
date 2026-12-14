// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { bumpFilesRefreshVersion } from "@/app/store/files-refresh";
import { useUiText } from "@/app/store/ui-language";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { arrayToBase64, base64ToArrayBuffer } from "@/util/util";
import { useEffect, useRef, useState } from "react";
import { fileAccess, type FileLocation } from "./file-access";
import { RemoteDangerBtnClass, RemotePrimaryBtnClass, RemoteSecondaryBtnClass } from "./remote-form";

const limit = 384 * 1024;

async function hash(bytes: ArrayBuffer) {
    const value = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function SftpEditor({
    env,
    location,
    path,
    close,
    onStatusChange,
}: {
    env: TermoveEnv;
    location: FileLocation;
    path: string;
    close: () => void;
    onStatusChange?: (id: string, state: { dirty: boolean; saving: boolean } | null) => void;
}) {
    const ui = useUiText();
    const editorId = useRef(crypto.randomUUID()).current;
    const [draft, setDraft] = useState("");
    const [expected, setExpected] = useState("");
    const [target, setTarget] = useState(path);
    const [message, setMessage] = useState("");
    const [saving, setSaving] = useState(false);
    const [changed, setChanged] = useState(false);
    const [confirmDiscard, setConfirmDiscard] = useState(false);

    useEffect(() => {
        onStatusChange?.(editorId, { dirty: changed, saving });
    }, [editorId, changed, saving, onStatusChange]);

    useEffect(() => {
        return () => {
            onStatusChange?.(editorId, null);
        };
    }, [editorId, onStatusChange]);

    useEffect(() => {
        let active = true;
        (async () => {
            const files = fileAccess(env, location);
            const info = await files.stat(path);
            if (info.isdir || info.symlink || info.size > limit)
                throw Error(
                    ui(
                        "The SFTP text editor supports regular UTF-8 files up to 384 KiB. Copy this file to edit it locally.",
                        "SFTP 文本编辑器仅支持不超过 384 KiB 的常规 UTF-8 文本文件，请复制回本机后编辑。"
                    )
                );
            const data = info.size ? await files.read(path, 0, info.size) : "";
            const bytes = base64ToArrayBuffer(data);
            const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
            if (text.includes("\0"))
                throw Error(ui("Copy this binary file to open it locally.", "这是二进制文件，请复制回本机后打开。"));
            const revision = await hash(bytes);
            if (active) {
                setDraft(text);
                setExpected(revision);
            }
        })().catch((e) => {
            if (active) setMessage(String(e));
        });
        return () => {
            active = false;
        };
    }, [path, location.sftp?.id]);

    async function save() {
        setSaving(true);
        try {
            const bytes = new TextEncoder().encode(draft);
            if (bytes.length > limit)
                throw Error(ui("The draft exceeds the 384 KiB text editor limit.", "编辑内容超过了 384 KiB 的文本编辑上限。"));
            const { sftpValue } = await env.electron.remoteTools({
                op: "sftp-request",
                id: location.sftp.id,
                operation: { op: "save-editor", path: target, expected, data: arrayToBase64(bytes) },
            });
            const saved = String(sftpValue);
            setMessage(saved === target ? ui("Saved.", "已保存。") : ui("Original retained. Your edits are in ", "原件已保留，修改已保存为 ") + saved);
            setTarget(saved);
            setExpected(await hash(bytes.buffer));
            setChanged(false);
            bumpFilesRefreshVersion();
        } catch (e) {
            setMessage(String(e));
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/12 bg-white/[0.025] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                    <i className="fa fa-file-pen text-xs text-accent" aria-hidden="true" />
                    <h4 className="truncate font-mono text-xs font-medium text-primary" title={target}>
                        {target}
                    </h4>
                    {changed && (
                        <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            {ui("Unsaved", "未保存")}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        disabled={!changed || saving}
                        onClick={() => void save()}
                        className={RemotePrimaryBtnClass}
                    >
                        {saving && <i className="fa fa-spinner fa-spin" aria-hidden="true" />}
                        <span>{ui("Save", "保存")}</span>
                    </button>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => (changed ? setConfirmDiscard(true) : close())}
                        className={RemoteSecondaryBtnClass}
                    >
                        {ui("Close", "关闭")}
                    </button>
                </div>
            </div>

            {confirmDiscard && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs">
                    <span className="text-amber-200">{ui("Discard unsaved edits?", "放弃未保存的修改？")}</span>
                    <div className="flex items-center gap-1.5">
                        <button type="button" onClick={close} className={RemoteDangerBtnClass}>
                            {ui("Discard edits", "放弃修改")}
                        </button>
                        <button
                            type="button"
                            onClick={() => setConfirmDiscard(false)}
                            className={RemoteSecondaryBtnClass}
                        >
                            {ui("Keep editing", "继续编辑")}
                        </button>
                    </div>
                </div>
            )}

            {expected && (
                <textarea
                    aria-label={ui("File contents", "文件内容")}
                    value={draft}
                    spellCheck={false}
                    onChange={(e) => {
                        setDraft(e.target.value);
                        setChanged(true);
                    }}
                    disabled={saving}
                    className="min-h-[240px] w-full resize-y rounded-lg border border-white/15 bg-black/40 p-2.5 font-mono text-xs leading-5 text-primary focus:border-accent/60 focus:outline-none disabled:opacity-50"
                />
            )}

            {message && (
                <p role="status" className="text-xs text-secondary break-words">
                    {message}
                </p>
            )}
        </section>
    );
}
