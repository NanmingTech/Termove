// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import type { TermoveConfigViewModel } from "./waveconfig-model";

const field = "w-full rounded border border-white/20 bg-transparent px-2 py-1";
const button = "cursor-pointer rounded border border-white/20 px-3 py-1 hover:bg-white/10 disabled:opacity-50";

export function TermoveAIVisualContent({ model }: { model: TermoveConfigViewModel }) {
    const t = useUiText();
    const [testing, setTesting] = useState(false);
    const raw = useAtomValue(model.fileContentAtom);
    const saving = useAtomValue(model.isSavingAtom);
    const modified = useAtomValue(model.hasEditedAtom);
    const [testResult, setTestResult] = useState("");
    const [editing, setEditing] = useState<string>(null);
    const [name, setName] = useState("");
    const [endpoint, setEndpoint] = useState("");
    const [modelName, setModelName] = useState("");
    const [secret, setSecret] = useState("");
    const [secrets, setSecrets] = useState<string[]>([]);
    const [error, setError] = useState("");
    const [deleting, setDeleting] = useState("");
    useEffect(() => {
        let active = true;
        model.env.rpc
            .GetSecretsNamesCommand(TabRpcClient)
            .then((items) => {
                if (active) setSecrets(items ?? []);
            })
            .catch(() => {
                if (active) setError(t("Could not list your saved credentials.", "无法列出已保存的凭据。"));
            });
        return () => {
            active = false;
        };
    }, [model, t]);
    let modes: Record<string, AIModeConfigType>;
    try {
        modes = JSON.parse(raw?.trim() || "{}");
        if (!modes || Array.isArray(modes) || typeof modes !== "object") throw Error();
    } catch {
        return <p className="p-4">{t("Open JSON to correct the configuration before editing providers.", "请先打开 JSON 并修正配置，再编辑服务商。")}</p>;
    }

    function edit(id: string) {
        const m = modes[id];
        setName(m?.["display:name"] || "");
        setModelName(m?.["ai:model"] || "");
        setEndpoint(m?.["ai:endpoint"] || "");
        setSecret(m?.["ai:apitokensecretname"] || "");
        setError("");
        setDeleting("");
        setEditing(id);
    }

    function update(next: Record<string, AIModeConfigType>) {
        globalStore.set(model.fileContentAtom, JSON.stringify(next, null, 2));
        model.markAsEdited();
        void model.saveFile();
        setEditing(null);
        setDeleting("");
        setError("");
    }

    function save() {
        try {
            const url = new URL(endpoint);
            if (url.username || url.password || url.search || url.hash) throw Error();
            if (
                url.protocol !== "https:" &&
                !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
            )
                throw Error();
        } catch {
            setError(t("Use HTTPS, or HTTP on localhost. Keep credentials in Secrets.", "请使用 HTTPS，本机地址也可使用 HTTP。请将密钥保存在凭据中。"));
            return;
        }
        if (!modelName.trim() || !name.trim()) {
            setError(t("Enter a display name and model ID.", "请输入显示名称和模型 ID。"));
            return;
        }
        const id = editing || "personal-" + crypto.randomUUID();
        update({
            ...modes,
            [id]: {
                ...modes[id],
                "display:name": name.trim(),
                "ai:model": modelName.trim(),
                "ai:apitype": "openai-chat",
                "ai:endpoint": endpoint.trim(),
                "ai:apitokensecretname": secret || undefined,
            },
        });
    }

    return (
        <section className="flex flex-col gap-3 overflow-auto p-4">
            <h3>{t("Personal models", "个人模型")}</h3>
            {editing == null ? (
                <>
                    {Object.entries(modes).map(([id, mode]) => {
                        if (!mode || typeof mode !== "object") return null;
                        const editable =
                            !mode["ai:provider"] && !mode["ai:apitoken"] && mode["ai:apitype"] === "openai-chat";
                        return (
                            <div key={id} className="rounded border border-white/20 p-2">
                                <strong>{mode["display:name"] || id}</strong>
                                <p>{mode["ai:model"]}</p>
                                {mode["ai:endpoint"] && !mode["ai:apitoken"] && (
                                    <p className="break-all text-secondary">
                                        {mode["ai:endpoint"].split(/[?#]/)[0].replace(/\/\/[^/@]*@/, "//")}
                                    </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    {editable && (
                                        <button className={button} disabled={saving} onClick={() => edit(id)}>
                                            {t("Edit", "编辑")}
                                        </button>
                                    )}
                                    {editable && (
                                        <button
                                            className={button}
                                            disabled={saving || modified || testing}
                                            onClick={async () => {
                                                setTesting(true);
                                                setTestResult(t("Checking saved model (8 second timeout)…", "正在检查已保存的模型（8 秒超时）…"));
                                                try {
                                                    setTestResult(
                                                        await getApi().testSavedModel(id, mode["ai:endpoint"])
                                                    );
                                                } catch {
                                                    setTestResult(t("Could not test the saved model.", "无法测试已保存的模型。"));
                                                } finally {
                                                    setTesting(false);
                                                }
                                            }}
                                        >
                                            {t("Test saved model", "测试已保存的模型")}
                                        </button>
                                    )}
                                    {deleting === id ? (
                                        <>
                                            <button
                                                className={button}
                                                onClick={() => {
                                                    const next = { ...modes };
                                                    delete next[id];
                                                    update(next);
                                                }}
                                            >
                                                {t("Confirm removal", "确认移除")}
                                            </button>
                                            <button className={button} onClick={() => setDeleting("")}>
                                                {t("Cancel", "取消")}
                                            </button>
                                        </>
                                    ) : (
                                        <button className={button} disabled={saving} onClick={() => setDeleting(id)}>
                                            {t("Remove…", "移除…")}
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    <button className={button} disabled={saving} onClick={() => edit("")}>
                        {t("Add OpenAI-compatible or local model", "添加兼容 OpenAI 的模型或本地模型")}
                    </button>
                </>
            ) : (
                <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        save();
                    }}
                >
                    <label>
                        {t("Display name", "显示名称")}
                        <input
                            autoFocus
                            className={field}
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </label>
                    <label>
                        {t("Model ID", "模型 ID")}
                        <input
                            className={field}
                            required
                            value={modelName}
                            onChange={(e) => setModelName(e.target.value)}
                        />
                    </label>
                    <label>
                        {t("Chat completions URL", "聊天补全接口地址")}
                        <input
                            className={field}
                            required
                            type="url"
                            placeholder="http://localhost:11434/v1/chat/completions"
                            value={endpoint}
                            onChange={(e) => {
                                setEndpoint(e.target.value);
                                setSecret("");
                            }}
                        />
                    </label>
                    <label>
                        {t("Credential from Secrets", "使用已保存的凭据")}
                        <select className={field} value={secret} onChange={(e) => setSecret(e.target.value)}>
                            <option value="">{t("No credential", "无需凭据")}</option>
                            {Array.from(new Set([...secrets, ...(secret ? [secret] : [])])).map((s) => (
                                <option key={s}>{s}</option>
                            ))}
                        </select>
                    </label>
                    <div className="flex gap-2">
                        <button className={button} type="submit">
                            {t("Save model", "保存模型")}
                        </button>
                        <button className={button} type="button" onClick={() => setEditing(null)}>
                            {t("Cancel", "取消")}
                        </button>
                    </div>
                </form>
            )}
            {error && <p role="alert">{error}</p>}
            {testResult && <p role="status">{testResult}</p>}
        </section>
    );
}
