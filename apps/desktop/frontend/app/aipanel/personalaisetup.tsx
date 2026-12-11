// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { createBlock, getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useUiText } from "@/app/store/ui-language";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getLayoutModelForStaticTab } from "@/layout/index";
import { findNode, walkNodes } from "@/layout/lib/layoutNode";
import { cn, isLocalConnName, makeIconClass } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { getModeDisplayName } from "./ai-utils";
import { CodexPanel } from "./codexpanel";
import { codexInPanel, providerPickerVisible } from "./draft-routing";
import { TermoveAIModel } from "./waveai-model";

const PersonalOpenAI = "personal-openai";
const PersonalKeyName = "TERMOVE_PERSONAL_OPENAI_KEY";

function localDirFromBlockId(blockId?: string): string | undefined {
    if (!blockId) return;
    const block = globalStore.get(WOS.getTermoveObjectAtom<Block>(WOS.makeORef("block", blockId)));
    const meta = block?.meta;
    if (!meta || !isLocalConnName(meta.connection)) return;
    if (meta.view === "term" || meta.view === "git") return meta["cmd:cwd"];
}

function currentLocalDirectory() {
    const layoutModel = getLayoutModelForStaticTab();
    const focusedBlockId = layoutModel?.focusedNode ? globalStore.get(layoutModel.focusedNode)?.data?.blockId : undefined;
    const fromFocused = localDirFromBlockId(focusedBlockId);
    if (fromFocused) return fromFocused;
    const rootNode = layoutModel?.treeState?.rootNode;
    for (const nodeId of layoutModel?.focusedNodeIdHistory ?? []) {
        const dir = localDirFromBlockId(findNode(rootNode, nodeId)?.data?.blockId);
        if (dir) return dir;
    }
    let fallback: string | undefined;
    walkNodes(rootNode, (node) => {
        if (!fallback) fallback = localDirFromBlockId(node.data?.blockId);
    });
    return fallback;
}

function shortFolderLabel(dir?: string): string {
    if (!dir) return "~";
    const normalized = dir.replace(/[\\/]+$/, "");
    const parts = normalized.split(/[\\/]/).filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : dir;
}

function summarizeEndpoint(endpoint?: string): string {
    if (!endpoint) return "";
    try {
        const url = new URL(endpoint);
        return url.host;
    } catch {
        return "";
    }
}

export function PersonalAISetup({
    onDone,
    onCancel,
    backToChat,
    hasHistory,
}: {
    onDone: () => void;
    onCancel: () => void;
    backToChat: boolean;
    hasHistory: boolean;
}) {
    const t = useUiText();
    const model = TermoveAIModel.getInstance();
    const configs = useAtomValue(model.aiModeConfigs);
    const currentMode = useAtomValue(model.currentAIMode);
    const [enterKey, setEnterKey] = useState(false);
    const [showKey, setShowKey] = useState(false);
    const [hasSavedOpenAIKey, setHasSavedOpenAIKey] = useState(false);
    const [showCodex, setShowCodex] = useAtom(codexInPanel);
    useEffect(() => {
        globalStore.set(providerPickerVisible, true);
        return () => globalStore.set(providerPickerVisible, false);
    }, []);
    useEffect(() => {
        let active = true;
        RpcApi.GetSecretsNamesCommand(TabRpcClient)
            .then((names) => {
                if (active) setHasSavedOpenAIKey((names ?? []).includes(PersonalKeyName));
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);
    const [key, setKey] = useState("");
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    const [error, setError] = useState("");
    const choiceRef = useRef<HTMLButtonElement>(null);
    const [cwd] = useState(currentLocalDirectory);

    async function run(action: () => Promise<void>) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (err) {
            setError(
                err instanceof Error ? err.message : t("Could not complete this action. Try again.", "操作未完成，请重试。")
            );
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    async function selectMode(mode: string) {
        await RpcApi.SetConfigCommand(TabRpcClient, { "waveai:defaultmode": mode });
        model.setAIMode(mode);
        onDone();
    }

    async function openCodex() {
        const targetCwd = currentLocalDirectory() || cwd || "~";
        await createBlock(
            {
                meta: {
                    view: "term",
                    controller: "cmd",
                    cmd: "codex",
                    "cmd:shell": false,
                    "cmd:runonce": true,
                    "cmd:runonstart": false,
                    "cmd:closeonexit": false,
                    "term:durable": false,
                    "frame:title": "Codex",
                    "cmd:cwd": targetCwd,
                },
            },
            false,
            false,
            "preview"
        );
        model.closeTermoveAIPanel();
    }

    async function saveKey() {
        const config = configs[PersonalOpenAI];
        if (
            config?.["ai:provider"] !== "openai" ||
            config["ai:apitokensecretname"] !== PersonalKeyName ||
            !config["ai:model"]?.trim() ||
            (config["ai:endpoint"] && config["ai:endpoint"] !== "https://api.openai.com/v1/responses")
        ) {
            throw new Error(
                t(
                    "The OpenAI preset has changed. Check your model settings before adding this key.",
                    "OpenAI 预设已变更，请先核对模型设置再添加密钥。"
                )
            );
        }
        const backend = await RpcApi.GetSecretsLinuxStorageBackendCommand(TabRpcClient);
        if (backend === "basic_text" || backend === "unknown") {
            throw new Error(
                t("Unlock or configure your system keyring, then try again.", "请先解锁或配置系统凭据库，再重试。")
            );
        }
        const problem = await getApi().verifyPersonalOpenAIKey(key.trim(), config["ai:model"]);
        if (!mounted.current) return;
        if (problem) throw new Error(problem);
        await RpcApi.SetSecretsCommand(TabRpcClient, { [PersonalKeyName]: key.trim() });
        setKey("");
        await selectMode(PersonalOpenAI);
    }

    const readyModes = Object.entries(configs).filter(
        ([id]) => id !== PersonalOpenAI || hasSavedOpenAIKey
    );
    const openaiModel = configs[PersonalOpenAI]?.["ai:model"] || "gpt-5-mini";

    if (showCodex) return <CodexPanel directory={cwd} back={() => setShowCodex(false)} />;

    const cardClass =
        "group flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left transition-colors hover:border-white/20 hover:bg-white/[0.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent cursor-pointer disabled:opacity-50";

    return (
        <section
            data-provider-setup
            aria-label={t("AI providers", "AI 服务")}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3.5 py-4 text-sm"
        >
            {enterKey ? (
                <form
                    className="flex flex-col gap-3.5"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void run(saveKey);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                setKey("");
                                setShowKey(false);
                                setError("");
                                setEnterKey(false);
                                requestAnimationFrame(() => choiceRef.current?.focus());
                            }}
                            aria-label={t("Back", "返回")}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                        >
                            <i className="fa fa-arrow-left text-xs" aria-hidden="true" />
                        </button>
                        <h3 className="text-sm font-semibold text-primary">
                            {t("Connect to OpenAI", "连接到 OpenAI")}
                        </h3>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="personal-openai-key" className="text-xs font-medium text-secondary">
                            {t("OpenAI API key", "OpenAI API Key")}
                        </label>
                        <div className="flex items-center rounded-lg border border-white/15 bg-zinc-800/70 focus-within:border-accent/60 transition-colors">
                            <input
                                id="personal-openai-key"
                                autoFocus
                                required
                                type={showKey ? "text" : "password"}
                                autoComplete="off"
                                spellCheck={false}
                                placeholder="sk-..."
                                className="min-w-0 flex-1 bg-transparent px-3 py-2 text-xs text-primary placeholder:text-muted/60 focus:outline-none"
                                value={key}
                                disabled={busy}
                                onChange={(e) => setKey(e.target.value)}
                            />
                            <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => setShowKey((v) => !v)}
                                aria-label={showKey ? t("Hide key", "隐藏密钥") : t("Show key", "显示密钥")}
                                className="px-2.5 py-2 text-xs text-muted hover:text-primary transition-colors cursor-pointer"
                            >
                                <i className={cn("fa", showKey ? "fa-eye-slash" : "fa-eye")} aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs leading-5 text-secondary">
                        <i className="fa fa-shield-halved mt-0.5 shrink-0 text-accent/80" aria-hidden="true" />
                        <p>
                            {t(
                                `Stored encrypted in your system keyring. Messages use ${openaiModel} and are billed to your OpenAI API account.`,
                                `密钥将加密保存在系统凭据库中。消息使用 ${openaiModel}，费用计入你的 OpenAI API 账号。`
                            )}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                        <button
                            type="submit"
                            disabled={!key.trim() || busy}
                            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent/80 px-3 py-2 text-xs font-semibold text-black hover:bg-accent transition-colors cursor-pointer disabled:opacity-40"
                        >
                            {busy && <i className="fa fa-spinner fa-spin" aria-hidden="true" />}
                            <span>{busy ? t("Verifying key…", "正在验证密钥…") : t("Verify and connect", "验证并连接")}</span>
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                setKey("");
                                setShowKey(false);
                                setError("");
                                setEnterKey(false);
                                requestAnimationFrame(() => choiceRef.current?.focus());
                            }}
                            className="rounded-lg border border-white/15 px-3 py-2 text-xs text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                        >
                            {t("Back", "返回")}
                        </button>
                    </div>
                </form>
            ) : (
                <>
                    {backToChat ? (
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={onCancel}
                                    aria-label={t("Back to chat", "返回对话")}
                                    className="flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    <i className="fa fa-arrow-left text-xs" aria-hidden="true" />
                                </button>
                                <h3 className="text-sm font-semibold text-primary">
                                    {t("Switch AI provider", "切换 AI 服务")}
                                </h3>
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-1.5 pt-1">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 text-accent">
                                    <i className="fa fa-sparkles text-sm" aria-hidden="true" />
                                </div>
                                <div className="min-w-0">
                                    <h3 className="text-sm font-semibold text-primary">
                                        {t("Choose your AI provider", "选择你的 AI 服务")}
                                    </h3>
                                    <p className="text-xs text-secondary">
                                        {t(
                                            "Bring your own account, API key, or local model.",
                                            "使用你自己的账号、API Key 或本地模型。"
                                        )}
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}

                    {readyModes.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            <div className="px-0.5 text-[11px] font-medium tracking-wide text-muted uppercase">
                                {t("Configured models", "已配置的模型")}
                            </div>
                            {readyModes.map(([id, config]) => {
                                const isActive = currentMode === id;
                                const host = summarizeEndpoint(config["ai:endpoint"]);
                                const subtitle = [config["ai:model"], host].filter(Boolean).join(" · ");
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void run(() => selectMode(id))}
                                        className={cn(
                                            cardClass,
                                            isActive && "border-accent/40 bg-accent/[0.07]"
                                        )}
                                    >
                                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-secondary group-hover:text-primary">
                                            <i
                                                className={cn(makeIconClass(config["display:icon"] || "microchip", false), "text-xs")}
                                                aria-hidden="true"
                                            />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                <span className="truncate text-xs font-medium text-primary">
                                                    {getModeDisplayName(config)}
                                                </span>
                                                {isActive && (
                                                    <span className="shrink-0 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                                                        {t("Active", "当前")}
                                                    </span>
                                                )}
                                            </div>
                                            {subtitle && (
                                                <div className="truncate text-[11px] text-muted">{subtitle}</div>
                                            )}
                                        </div>
                                        <i className="fa fa-chevron-right text-[10px] text-muted group-hover:text-primary" aria-hidden="true" />
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex flex-col gap-1.5">
                        <div className="px-0.5 text-[11px] font-medium tracking-wide text-muted uppercase">
                            {t("Local agent", "本机助手")}
                        </div>
                        <div className="overflow-hidden rounded-xl border border-white/12 bg-white/[0.03] transition-colors hover:border-accent/35">
                            <button
                                type="button"
                                data-ai-provider-entry
                                disabled={busy}
                                onClick={() => setShowCodex(true)}
                                className="group flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-white/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent cursor-pointer disabled:opacity-50 transition-colors"
                            >
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                                    <i className="fa fa-terminal text-xs" aria-hidden="true" />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-semibold text-primary">
                                            {t("Chat with Codex", "使用个人 Codex 对话")}
                                        </span>
                                        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent">
                                            {t("Recommended", "推荐")}
                                        </span>
                                    </div>
                                    <div className="mt-0.5 text-[11px] leading-4 text-secondary">
                                        {t(
                                            "Chat, review approvals, and resume local sessions right in this panel.",
                                            "在右侧面板直接对话、逐项审批操作并接续本机历史会话。"
                                        )}
                                    </div>
                                </div>
                                <i className="fa fa-chevron-right text-[10px] text-muted group-hover:text-accent shrink-0" aria-hidden="true" />
                            </button>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.08] bg-black/15 px-3 py-1.5 text-[11px] text-muted">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void run(openCodex)}
                                    title={t(
                                        `Open Codex CLI in ${cwd || "home directory"}`,
                                        `在 ${cwd || "本机主目录"} 中以终端打开 Codex CLI`
                                    )}
                                    className="flex items-center gap-1 text-secondary hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    <i className="fa fa-arrow-up-right-from-square text-[9px]" aria-hidden="true" />
                                    <span>
                                        {t("Open in terminal", "在终端打开")} ({shortFolderLabel(cwd)})
                                    </span>
                                </button>
                                <span className="opacity-30">·</span>
                                <button
                                    type="button"
                                    onClick={() => getApi().openExternal("https://developers.openai.com/codex/cli/")}
                                    className="text-secondary hover:text-accent hover:underline transition-colors cursor-pointer"
                                >
                                    {t("Install Codex CLI", "安装 Codex CLI")}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <div className="px-0.5 text-[11px] font-medium tracking-wide text-muted uppercase">
                            {t("API keys & custom models", "API 密钥与自定义模型")}
                        </div>
                        <button
                            ref={choiceRef}
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                setError("");
                                setEnterKey(true);
                            }}
                            className={cardClass}
                        >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-secondary group-hover:text-primary">
                                <i className="fa fa-key text-xs" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-medium text-primary">
                                    {hasSavedOpenAIKey
                                        ? t("Update OpenAI API key", "更新个人 OpenAI API Key")
                                        : t("OpenAI API key", "添加个人 OpenAI API Key")}
                                </div>
                                <div className="truncate text-[11px] text-secondary">
                                    {t(
                                        `Stored in system keyring · ${openaiModel}`,
                                        `系统凭据库加密保存 · ${openaiModel}`
                                    )}
                                </div>
                            </div>
                            <i className="fa fa-chevron-right text-[10px] text-muted group-hover:text-primary shrink-0" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void run(() => model.openTermoveAIConfig())}
                            className={cardClass}
                        >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-secondary group-hover:text-primary">
                                <i className="fa fa-sliders text-xs" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-medium text-primary">
                                    {t("Other providers & local models", "其他服务商或本地模型")}
                                </div>
                                <div className="truncate text-[11px] text-secondary">
                                    {t(
                                        "DeepSeek, Ollama, LM Studio, or OpenAI-compatible APIs",
                                        "DeepSeek、Ollama、LM Studio 或 OpenAI 兼容接口"
                                    )}
                                </div>
                            </div>
                            <i className="fa fa-chevron-right text-[10px] text-muted group-hover:text-primary shrink-0" aria-hidden="true" />
                        </button>
                    </div>
                </>
            )}

            {hasHistory && !enterKey && (
                <p className="text-[11px] leading-4 text-muted">
                    {t(
                        "Each provider keeps its own conversation and draft in this tab.",
                        "各服务商的对话和草稿在此标签页中分别保留。"
                    )}
                </p>
            )}

            {error && (
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-xs text-red-300 break-words"
                >
                    <i className="fa fa-circle-exclamation mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{error}</span>
                </div>
            )}
        </section>
    );
}
