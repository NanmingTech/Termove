// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { TermoveStreamdown } from "@/app/element/streamdown";
import { Tooltip } from "@/app/element/tooltip";
import { getAllBlockComponentModels, getApi, getBlockComponentModel } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useUiText } from "@/app/store/ui-language";
import type { TermViewModel } from "@/app/view/term/term-model";
import { getLayoutModelForStaticTab } from "@/layout/index";
import { findNode } from "@/layout/lib/layoutNode";
import { checkKeyPressed, keydownWrapper } from "@/util/keyutil";
import { cn } from "@/util/util";
import { useAtom } from "jotai";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { codexDestination, codexDraft, codexScope } from "./draft-routing";
import { TermoveAIModel } from "./waveai-model";

const CodexPermissionRank: Record<CodexPermissionMode, number> = {
    "read-only": 0,
    "workspace-write": 1,
    "full-access": 2,
};

export type CodexErrorKind = "not-installed" | "workspace" | "auth" | "permission" | "unknown";

export function classifyCodexConnectionError(rawErr: string): CodexErrorKind {
    const trimmed = (rawErr || "").trim();
    if (!trimmed) {
        return "unknown";
    }
    const lower = trimmed.toLowerCase();
    // Only diagnose "Codex CLI not installed" when the error explicitly points to a missing codex executable
    // or matches the exact backend error from emain/codex-panel.ts. Never treat arbitrary ENOENT lines mentioning
    // "codex" (such as ~/.codex/config.toml or workspace directory ENOENT) as missing CLI.
    const isExactBackendNotInstalled =
        /install codex cli and make it available on path|请先安装\s*codex\s*cli\s*并将其加入系统\s*path/i.test(trimmed);
    const isExplicitCodexMissing =
        /(?:spawn\s+(?:["'][^"'\n]*[\\/])?codex(?:\.exe)?["']?\s+enoent|\bcodex(?:\.exe)?\s*:\s*command not found|['"`]?codex(?:\.exe)?['"`]?\s+is not recognized as an internal|\bcodex(?:\.exe)?\s+(?:cli\s+)?not found on path)/i.test(
            trimmed
        );
    if (isExactBackendNotInstalled || isExplicitCodexMissing) {
        return "not-installed";
    }
    if (/workspace|route|directory|cwd|chdir|not inside|trust|project root|routing/i.test(lower)) {
        return "workspace";
    }
    if (/auth|login|sign in|401|403|unauthorized|token|credential|account|登录|认证/i.test(lower)) {
        return "auth";
    }
    if (/eacces|eperm|permission denied|access denied|权限/i.test(lower)) {
        return "permission";
    }
    return "unknown";
}

function shortFolderLabel(dir?: string): string {
    if (!dir) return "~";
    const normalized = dir.replace(/[\\/]+$/, "");
    const parts = normalized.split(/[\\/]/).filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : dir;
}

const CodexCopyButton = memo(({ text }: { text: string }) => {
    const t = useUiText();
    const [copied, setCopied] = useState(false);

    const handleCopy = () => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
    };

    return (
        <button
            type="button"
            onClick={handleCopy}
            title={copied ? t("Copied", "已复制") : t("Copy message", "复制回复")}
            aria-label={copied ? t("Copied", "已复制") : t("Copy message", "复制回复")}
            className={cn(
                "mt-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer",
                copied ? "text-success" : "text-muted hover:bg-white/10 hover:text-primary"
            )}
        >
            <i className={cn("fa", copied ? "fa-check" : "fa-regular fa-copy")} aria-hidden="true" />
            <span>{copied ? t("Copied", "已复制") : t("Copy", "复制")}</span>
        </button>
    );
});
CodexCopyButton.displayName = "CodexCopyButton";

const CodexPermissionDropdown = memo(
    ({
        mode,
        disabled,
        onSelect,
    }: {
        mode: CodexPermissionMode;
        disabled?: boolean;
        onSelect: (next: CodexPermissionMode) => void;
    }) => {
        const t = useUiText();
        const [isOpen, setIsOpen] = useState(false);

        const options: Array<{
            id: CodexPermissionMode;
            icon: string;
            iconColor: string;
            shortLabel: string;
            title: string;
            desc: string;
        }> = [
            {
                id: "read-only",
                icon: "fa-shield-halved",
                iconColor: "text-accent",
                shortLabel: t("Ask", "每次询问"),
                title: t("Ask permissions", "每次询问（默认）"),
                desc: t(
                    "Asks for approval before running commands or editing files.",
                    "执行任何命令或修改文件前均先征求你的同意。"
                ),
            },
            {
                id: "workspace-write",
                icon: "fa-folder-open",
                iconColor: "text-sky-400",
                shortLabel: t("Auto", "工作区自动"),
                title: t("Auto (Workspace)", "工作区自动"),
                desc: t(
                    "Edits files and runs commands in the current folder; asks outside.",
                    "在当前工作目录内自动改文件与执行命令，跨目录或联网时询问。"
                ),
            },
            {
                id: "full-access",
                icon: "fa-bolt",
                iconColor: "text-amber-400",
                shortLabel: t("Full Access", "完全访问"),
                title: t("Full Access", "完全访问 (Full Access)"),
                desc: t(
                    "Runs commands and edits files anywhere on this PC without asking.",
                    "无沙箱限制，直接在本机执行命令和修改任意文件（免确认）。"
                ),
            },
        ];

        const current = options.find((opt) => opt.id === mode) ?? options[0];
        const isFullAccess = current.id === "full-access";

        return (
            <div className="relative flex min-w-0 items-center">
                <Tooltip
                    content={`${t("Permissions", "执行权限")}: ${current.title}`}
                    placement="top"
                >
                    <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${t("Permissions", "执行权限")}: ${current.title}`}
                        aria-expanded={isOpen}
                        onClick={() => setIsOpen((v) => !v)}
                        className={cn(
                            "flex h-6 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors cursor-pointer disabled:opacity-40",
                            isFullAccess
                                ? "border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                                : isOpen
                                  ? "border-accent/40 bg-white/12 text-primary"
                                  : "border-white/10 bg-white/[0.05] text-secondary hover:bg-white/[0.1] hover:text-primary"
                        )}
                    >
                        <i className={cn("fa text-[10px] shrink-0", current.icon, current.iconColor)} aria-hidden="true" />
                        <span className="truncate">{current.shortLabel}</span>
                        <i className="fa fa-chevron-up text-[8px] shrink-0 opacity-70" aria-hidden="true" />
                    </button>
                </Tooltip>

                {isOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
                        <div className="absolute bottom-full left-0 z-50 mb-1.5 w-[min(265px,calc(100cqw-28px))] max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-white/15 bg-modalbg py-1.5 shadow-xl">
                            <div className="px-3 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">
                                {t("Codex Permissions", "Codex 执行权限")}
                            </div>
                            {options.map((opt) => {
                                const selected = opt.id === current.id;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            setIsOpen(false);
                                            if (opt.id !== current.id) {
                                                onSelect(opt.id);
                                            }
                                        }}
                                        className="flex w-full flex-col gap-0.5 px-3 py-1.5 text-left transition-colors hover:bg-white/10 cursor-pointer"
                                    >
                                        <div className="flex w-full items-center gap-2">
                                            <i
                                                className={cn("fa w-3.5 text-center text-xs shrink-0", opt.icon, opt.iconColor)}
                                                aria-hidden="true"
                                            />
                                            <span
                                                className={cn(
                                                    "text-xs truncate",
                                                    selected
                                                        ? opt.id === "full-access"
                                                            ? "font-semibold text-amber-300"
                                                            : "font-semibold text-accent"
                                                        : "text-primary"
                                                )}
                                            >
                                                {opt.title}
                                            </span>
                                            {selected && (
                                                <i
                                                    className={cn(
                                                        "fa fa-check ml-auto text-[10px] shrink-0",
                                                        opt.id === "full-access" ? "text-amber-300" : "text-accent"
                                                    )}
                                                    aria-hidden="true"
                                                />
                                            )}
                                        </div>
                                        <div className="pl-5 text-[11px] leading-4 text-muted">{opt.desc}</div>
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        );
    }
);
CodexPermissionDropdown.displayName = "CodexPermissionDropdown";

export function CodexPanel({ directory, back }: { directory?: string; back: () => void }) {
    const t = useUiText();
    const aiModel = TermoveAIModel.getInstance();
    const [state, setState] = useState<CodexPanelState>(null);
    const [connecting, setConnecting] = useState(true);
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    const scope = codexScope(state);
    const draft = useMemo(() => codexDraft(scope), [scope]);
    useEffect(() => {
        globalStore.set(codexDestination, state);
    }, [state]);

    const [message, setMessage] = useAtom(draft.message);
    const [context, setContext] = useAtom(draft.context);
    const [files, setFiles] = useAtom(draft.files);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [historyQuery, setHistoryQuery] = useState("");
    const [notice, setNotice] = useState("");
    const [confirmLogout, setConfirmLogout] = useState(false);
    const [expandedFileId, setExpandedFileId] = useState<string | null>(null);
    const [editingContext, setEditingContext] = useState(false);
    const [copiedResume, setCopiedResume] = useState(false);

    const sectionRef = useRef<HTMLElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const messagesContainerRef = useRef<HTMLDivElement>(null);
    const shouldAutoScrollRef = useRef(true);

    const sendText = [message, context, ...files.map((f) => f.name + "\n" + f.text)].filter(Boolean).join("\n\n");
    const overLimit = sendText.length > 100000;
    const canSend = !overLimit && message.trim().length > 0;
    const busy = state?.busy || pending;

    const resizeTextarea = useCallback(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 7 * 22)}px`;
    }, []);

    useEffect(() => {
        resizeTextarea();
    }, [message, resizeTextarea]);

    useEffect(() => {
        if (!state?.connected) return;
        if (state.account && !historyOpen) {
            inputRef.current?.focus();
        }
    }, [state?.connected, state?.account, scope, historyOpen]);

    useEffect(() => {
        let open = true;
        setConnecting(true);
        const off = getApi().onCodexPanelState((next) => {
            if (open) {
                setState(next);
                setConnecting(false);
            }
        });
        getApi()
            .codexPanelAction({ type: "connect", directory })
            .then(
                (next) => {
                    if (open) {
                        setState(next);
                        setConnecting(false);
                    }
                },
                (err) => {
                    if (open) {
                        setError(err instanceof Error ? err.message : String(err));
                        setConnecting(false);
                    }
                }
            );
        return () => {
            open = false;
            off();
        };
    }, [directory]);

    const scrollToBottom = useCallback(() => {
        const container = messagesContainerRef.current;
        if (container) {
            container.scrollTop = container.scrollHeight;
        }
    }, []);

    useEffect(() => {
        if (shouldAutoScrollRef.current) {
            scrollToBottom();
        }
    }, [state?.messages, state?.approvals, state?.busy, scrollToBottom]);

    const act = useCallback(
        async (action: CodexPanelAction) => {
            setPending(true);
            setError("");
            setNotice("");
            try {
                const wasBusy = Boolean(state?.busy);
                const prevMode = state?.permissionMode ?? "read-only";
                const next = await getApi().codexPanelAction(action);
                setState(next);
                if (action.type === "stop") {
                    setNotice(t("Stop requested.", "已请求停止生成。"));
                } else if (
                    action.type === "setPermissionMode" &&
                    wasBusy &&
                    CodexPermissionRank[action.mode] < CodexPermissionRank[prevMode]
                ) {
                    setNotice(
                        t(
                            "Stopped the running task so stricter permissions take effect immediately.",
                            "已停止正在运行的任务，使收紧后的权限立即生效。"
                        )
                    );
                }
                return true;
            } catch (err) {
                setError(
                    err instanceof Error
                        ? err.message
                        : t("Codex could not complete this action.", "Codex 未能完成该操作。")
                );
                return false;
            } finally {
                setPending(false);
            }
        },
        [t, state?.busy, state?.permissionMode]
    );

    useEffect(() => {
        const handler = keydownWrapper((waveEvent: TermoveKeyboardEvent) => {
            if (
                sectionRef.current?.contains(document.activeElement) &&
                checkKeyPressed(waveEvent, "Cmd:k") &&
                state?.connected &&
                state.account &&
                !busy &&
                state.messages.length > 0
            ) {
                void act({ type: "newChat" });
                return true;
            }
            return false;
        });
        document.addEventListener("keydown", handler);
        return () => document.removeEventListener("keydown", handler);
    }, [state?.connected, state?.account, state?.messages.length, busy, act]);

    function attachSelection() {
        const layoutModel = getLayoutModelForStaticTab();
        const candidateBlockIds: string[] = [];
        const focusedId = layoutModel?.focusedNode ? globalStore.get(layoutModel.focusedNode)?.data?.blockId : undefined;
        if (focusedId) candidateBlockIds.push(focusedId);
        const rootNode = layoutModel?.treeState?.rootNode;
        for (const nodeId of layoutModel?.focusedNodeIdHistory ?? []) {
            const bid = findNode(rootNode, nodeId)?.data?.blockId;
            if (bid && !candidateBlockIds.includes(bid)) candidateBlockIds.push(bid);
        }
        let selection = "";
        for (const bid of candidateBlockIds) {
            const termModel = getBlockComponentModel(bid)?.viewModel as TermViewModel;
            const text = termModel?.termRef?.current?.terminal?.getSelection?.();
            if (text) {
                selection = text;
                break;
            }
        }
        if (!selection) {
            for (const bcm of getAllBlockComponentModels()) {
                const termModel = bcm?.viewModel as TermViewModel;
                const text = termModel?.termRef?.current?.terminal?.getSelection?.();
                if (text) {
                    selection = text;
                    break;
                }
            }
        }
        if (!selection) return setError(t("Select text in your terminal first.", "请先在终端中选择文字。"));
        if (selection.length > 64000) return setError(t("Select up to 64,000 characters.", "最多可选择 64,000 个字符。"));
        setContext(selection);
        setEditingContext(true);
        setError("");
    }

    async function handleSend() {
        if (pending || state?.busy || !canSend) return;
        const sentMessage = message;
        const sentContext = context;
        const sentFileIds = new Set(files.map((f) => f.id));
        shouldAutoScrollRef.current = true;
        if (await act({ type: "send", text: sendText })) {
            setMessage((current) => (current === sentMessage ? "" : current));
            setContext((current) => (current === sentContext ? "" : current));
            setFiles((old) => old.filter((f) => !sentFileIds.has(f.id)));
            setEditingContext(false);
            setExpandedFileId(null);
            inputRef.current?.focus();
        }
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
        const isComposing = e.nativeEvent?.isComposing || e.keyCode === 229;
        if (e.key === "Enter" && !e.shiftKey && !isComposing) {
            e.preventDefault();
            void handleSend();
        }
    }

    async function toggleHistory() {
        if (historyOpen) {
            setHistoryOpen(false);
            return;
        }
        setHistoryOpen(true);
        if (!busy) {
            await act({ type: "history" });
        }
    }

    const handleMessagesScroll = () => {
        const container = messagesContainerRef.current;
        if (!container) return;
        const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
        shouldAutoScrollRef.current = distanceFromBottom <= 50;
    };

    const codexSuggestions = [
        {
            icon: "fa-sitemap",
            label: t("Summarize this folder", "梳理当前目录结构"),
            prompt: t("Give me a quick overview of the structure and key files in this folder.", "帮我快速梳理当前目录的结构和关键文件。"),
        },
        {
            icon: "fa-code-branch",
            label: t("Review local git changes", "检查本地 Git 改动"),
            prompt: t("Inspect my current git status and summarize what changed.", "帮我查看当前 Git 状态并总结最近的改动。"),
        },
        {
            icon: "fa-bug",
            label: t("Help debug an error", "协助排查报错"),
            prompt: t("Help me debug this issue: ", "帮我排查下面这个问题："),
        },
    ];

    const filteredHistory = (state?.history ?? []).filter((item) =>
        `${item.label} ${item.directory}`.toLowerCase().includes(historyQuery.toLowerCase())
    );

    const lastMessage = state?.messages?.[state.messages.length - 1];
    const showThinkingIndicator = Boolean(state?.busy && (!lastMessage || lastMessage.speaker === "You"));

    if (connecting && !state) {
        return (
            <section
                ref={sectionRef}
                data-provider-setup
                aria-label={t("Codex chat", "Codex 对话")}
                className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm"
            >
                <i className="fa fa-spinner fa-spin text-xl text-accent" aria-hidden="true" />
                <div className="text-xs text-secondary">{t("Connecting to local Codex…", "正在连接本机 Codex…")}</div>
            </section>
        );
    }

    if (!state?.connected) {
        const rawErr = (error || state?.error || "").trim();
        const errKind = classifyCodexConnectionError(rawErr);
        const isNotInstalled = errKind === "not-installed";
        const isWorkspaceError = errKind === "workspace";
        const isAuthError = errKind === "auth";
        const isPermissionError = errKind === "permission";

        const titleText = isNotInstalled
            ? t("Codex CLI not found", "未检测到 Codex CLI")
            : isWorkspaceError
              ? t("Workspace connection failed", "工作区路由或目录连接失败")
              : isAuthError
                ? t("Codex sign-in required", "Codex 账号未登录或认证失效")
                : isPermissionError
                  ? t("Permission denied starting Codex", "启动 Codex 时权限不足")
                  : rawErr
                    ? t("Unable to connect to local Codex", "无法连接到本机 Codex 服务")
                    : t("Codex connection status unknown", "Codex 连接状态未知");

        const bodyText = isNotInstalled
            ? t(
                  "Install the Codex CLI on this computer and make sure it is on PATH, then reconnect. Codex runs locally with your own signed-in account.",
                  "未在系统 PATH 中找到 Codex CLI 可执行文件。请先安装 Codex CLI 并重新连接，Codex 使用你自己的本机登录账号。"
              )
            : isWorkspaceError
              ? t(
                    "Codex CLI is installed, but connecting it to the current workspace failed. Open a valid local folder or retry connecting.",
                    "已检测到本机环境，但当前工作区路由或目录初始化失败（与是否安装 Codex CLI 无关）。请检查当前目录并重试连接。"
                )
              : isAuthError
                ? t(
                      "Codex CLI is installed, but your session is not signed in or authentication expired. Sign in to Codex locally and reconnect.",
                      "已检测到 Codex CLI，但当前环境尚未登录或登录态已过期。请在本机完成 Codex 登录后重新连接。"
                  )
                : isPermissionError
                  ? t(
                        "Termove could not launch Codex due to filesystem or execution permissions. Check permissions on the Codex executable and workspace folder.",
                        "因系统权限限制未能启动 Codex，请检查 Codex 可执行文件与当前目录的访问权限。"
                    )
                  : rawErr
                    ? t(
                          "Codex CLI could not finish connecting. Check the technical details below, verify your local Codex status, and retry.",
                          "与本机 Codex 建立连接时发生故障（并非未安装 CLI）。可展开下方技术详情排查后重试。"
                      )
                    : t(
                          "No error details were reported yet. Click Connect to check local Codex availability or start a session.",
                          "尚未收到详细连接状态或错误信息。请点击「重新连接」检测本机 Codex 服务。"
                      );

        return (
            <section
                ref={sectionRef}
                data-provider-setup
                aria-label={t("Codex chat", "Codex 对话")}
                className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center"
            >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-secondary">
                    <i className={isNotInstalled ? "fa fa-terminal text-lg" : "fa fa-circle-exclamation text-lg text-amber-400"} aria-hidden="true" />
                </div>
                <div className="max-w-[280px] space-y-1.5">
                    <h3 className="text-sm font-semibold text-primary">{titleText}</h3>
                    <p className="text-xs leading-5 text-secondary">{bodyText}</p>
                </div>
                {rawErr && (
                    <details
                        role="alert"
                        className="w-full max-w-[300px] rounded-lg border border-red-500/30 bg-red-950/35 px-3 py-2 text-left text-xs text-red-200"
                    >
                        <summary className="cursor-pointer font-medium text-red-300">
                            {t("Technical details", "查看技术详情")}
                        </summary>
                        <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-red-200/90">
                            {rawErr}
                        </pre>
                    </details>
                )}
                <div className="flex w-full max-w-[260px] flex-col gap-2">
                    <button
                        type="button"
                        data-ai-provider-entry
                        disabled={pending}
                        onClick={() => void act({ type: "connect", directory })}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent/80 px-3 py-2 text-xs font-semibold text-black hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                    >
                        {pending && <i className="fa fa-spinner fa-spin" aria-hidden="true" />}
                        <span>{t("Reconnect to Codex", "重新连接 Codex")}</span>
                    </button>
                    <div className="flex items-center justify-center gap-3 pt-1 text-xs">
                        {isNotInstalled && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => getApi().openExternal("https://developers.openai.com/codex/cli/")}
                                    className="text-accent hover:underline cursor-pointer"
                                >
                                    {t("Install Codex CLI", "安装 Codex CLI")}
                                </button>
                                <span className="text-muted opacity-40">·</span>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={back}
                            className="text-secondary hover:text-primary cursor-pointer"
                        >
                            {t("Switch provider", "切换其他服务")}
                        </button>
                    </div>
                </div>
            </section>
        );
    }

    if (!state.account) {
        return (
            <section
                ref={sectionRef}
                data-provider-setup
                aria-label={t("Codex chat", "Codex 对话")}
                className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center"
            >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 text-accent">
                    <i className="fa fa-terminal text-lg" aria-hidden="true" />
                </div>
                <div className="max-w-[270px] space-y-1.5">
                    <h3 className="text-sm font-semibold text-primary">
                        {t("Sign in to Codex", "登录你的 Codex 账号")}
                    </h3>
                    <p className="text-xs leading-5 text-secondary">
                        {t(
                            "Sign in with your own ChatGPT account. Commands and file edits run locally and ask for your approval.",
                            "使用你自己的 ChatGPT 账号登录。所有命令和文件改动均在本机执行，且需经过你的确认。"
                        )}
                    </p>
                </div>

                <div className="flex w-full max-w-[270px] flex-col gap-2">
                    <button
                        type="button"
                        autoFocus
                        data-ai-provider-entry
                        disabled={pending}
                        onClick={() => void act({ type: state.loginPending ? "cancelLogin" : "login" })}
                        className={cn(
                            "flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50",
                            state.loginPending
                                ? "border border-white/20 bg-white/10 text-primary hover:bg-white/15"
                                : "bg-accent/80 text-black hover:bg-accent"
                        )}
                    >
                        {state.loginPending ? (
                            <>
                                <i className="fa fa-spinner fa-spin" aria-hidden="true" />
                                <span>{t("Cancel browser sign-in", "取消浏览器登录")}</span>
                            </>
                        ) : (
                            <>
                                <i className="fa fa-arrow-up-right-from-square text-[11px]" aria-hidden="true" />
                                <span>{t("Sign in with ChatGPT", "使用 ChatGPT 登录")}</span>
                            </>
                        )}
                    </button>

                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act({ type: "directory" })}
                        title={state.directory}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-secondary hover:bg-white/[0.08] hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                    >
                        <i className="fa fa-folder text-[11px] text-accent/80 shrink-0" aria-hidden="true" />
                        <span className="truncate">{state.directory}</span>
                    </button>
                </div>

                {(error || state.error) && (
                    <div
                        role="alert"
                        className="w-full max-w-[280px] rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-left text-xs text-red-300 break-words"
                    >
                        {error || state.error}
                    </div>
                )}
            </section>
        );
    }

    const accountSummary = `${state.account} · ${state.model || t("Local Codex model", "本机 Codex 模型")} · ${t("Personal Codex account", "个人 Codex 账号")}`;

    return (
        <section
            ref={sectionRef}
            data-provider-setup
            aria-label={t("Codex chat", "Codex 对话")}
            className="flex min-h-0 flex-1 flex-col overflow-hidden text-sm"
        >
            <div className="shrink-0 border-b border-white/10 bg-white/[0.02] px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                    <Tooltip
                        content={t(`Working folder: ${state.directory} (click to change)`, `工作目录：${state.directory}（点击切换）`)}
                        placement="bottom"
                        divClassName="min-w-0 flex-1"
                    >
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void act({ type: "directory" })}
                            className="flex max-w-full items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-primary hover:bg-white/[0.1] transition-colors cursor-pointer disabled:opacity-50"
                        >
                            <i className="fa fa-folder text-[11px] text-accent/80 shrink-0" aria-hidden="true" />
                            <span className="truncate font-medium">{shortFolderLabel(state.directory)}</span>
                            <i className="fa fa-chevron-down text-[8px] text-muted shrink-0" aria-hidden="true" />
                        </button>
                    </Tooltip>

                    <div className="flex shrink-0 items-center gap-0.5">
                        {state.messages.length > 0 && (
                            <Tooltip content={t("New Codex chat", "新建 Codex 对话")} placement="bottom">
                                <button
                                    type="button"
                                    aria-label={t("New chat", "新对话")}
                                    disabled={busy}
                                    onClick={() => {
                                        setHistoryOpen(false);
                                        void act({ type: "newChat" });
                                    }}
                                    className="flex h-6 w-6 items-center justify-center rounded text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-40"
                                >
                                    <i className="fa fa-plus text-[11px]" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        )}
                        <Tooltip content={t("Chats on this computer", "本机历史对话")} placement="bottom">
                            <button
                                type="button"
                                aria-label={t("Chats on this computer", "本机历史对话")}
                                aria-expanded={historyOpen}
                                disabled={busy}
                                onClick={() => void toggleHistory()}
                                className={cn(
                                    "flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40",
                                    historyOpen
                                        ? "bg-accent/20 text-accent"
                                        : "text-secondary hover:bg-white/10 hover:text-primary"
                                )}
                            >
                                <i className="fa fa-clock-rotate-left text-[11px]" aria-hidden="true" />
                            </button>
                        </Tooltip>
                        <Tooltip content={t("Sign out of Codex", "退出 Codex 账号")} placement="bottom">
                            <button
                                type="button"
                                aria-label={t("Sign out…", "退出登录…")}
                                disabled={busy}
                                onClick={() => setConfirmLogout((v) => !v)}
                                className={cn(
                                    "flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer disabled:opacity-40",
                                    confirmLogout
                                        ? "bg-red-500/20 text-red-300"
                                        : "text-secondary hover:bg-white/10 hover:text-primary"
                                )}
                            >
                                <i className="fa fa-right-from-bracket text-[11px]" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    </div>
                </div>

                <div className="mt-1 truncate text-[11px] text-muted" title={accountSummary}>
                    {accountSummary}
                </div>

                {confirmLogout && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-950/35 px-2.5 py-2 text-xs">
                        <span className="text-red-200">{t("Sign out of Codex on this computer?", "退出此电脑上的 Codex 账号？")}</span>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                    if (await act({ type: "logout" })) {
                                        setConfirmLogout(false);
                                        setHistoryOpen(false);
                                        setMessage("");
                                        setContext("");
                                    }
                                }}
                                className="rounded bg-red-500/80 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-red-500 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                {t("Sign out", "退出登录")}
                            </button>
                            <button
                                type="button"
                                onClick={() => setConfirmLogout(false)}
                                className="rounded border border-white/15 px-2 py-0.5 text-[11px] text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer"
                            >
                                {t("Cancel", "取消")}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {historyOpen ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900/60">
                    <div className="flex shrink-0 items-center gap-1.5 border-b border-white/10 px-3 py-2">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-white/12 bg-zinc-800/70 px-2.5 py-1.5 focus-within:border-accent/60">
                            <i className="fa fa-magnifying-glass text-[11px] text-muted" aria-hidden="true" />
                            <input
                                autoFocus
                                aria-label={t("Search chats", "查找对话")}
                                placeholder={t("Search by name or folder…", "按名称或目录查找…")}
                                value={historyQuery}
                                onChange={(e) => setHistoryQuery(e.target.value)}
                                className="min-w-0 flex-1 bg-transparent text-xs text-primary placeholder:text-muted/60 focus:outline-none"
                            />
                        </div>
                        <Tooltip content={t("Refresh history", "刷新列表")} placement="bottom">
                            <button
                                type="button"
                                aria-label={t("Load recent chats", "载入最近对话")}
                                disabled={busy}
                                onClick={() => void act({ type: "history" })}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-40"
                            >
                                <i className={cn("fa fa-rotate-right text-xs", pending && "fa-spin")} aria-hidden="true" />
                            </button>
                        </Tooltip>
                        <button
                            type="button"
                            aria-label={t("Close history", "关闭历史对话")}
                            onClick={() => setHistoryOpen(false)}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer"
                        >
                            <i className="fa fa-xmark text-xs" aria-hidden="true" />
                        </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                        {filteredHistory.length === 0 ? (
                            <div className="py-10 text-center text-xs text-muted">
                                {pending
                                    ? t("Loading recent chats…", "正在载入最近对话…")
                                    : t("No saved chats found.", "暂无符合条件的历史对话。")}
                            </div>
                        ) : (
                            filteredHistory.map((item) => {
                                const isCurrent = item.id === state.threadId;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        disabled={busy}
                                        onClick={async () => {
                                            if (await act({ type: "resume", id: item.id })) {
                                                setHistoryOpen(false);
                                            }
                                        }}
                                        className={cn(
                                            "flex w-full flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer disabled:opacity-50",
                                            isCurrent
                                                ? "border-accent/40 bg-accent/10"
                                                : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.08]"
                                        )}
                                    >
                                        <span className="line-clamp-2 text-xs font-medium text-primary">
                                            {item.label}
                                        </span>
                                        <span className="truncate text-[11px] text-muted" title={item.directory}>
                                            {item.directory}
                                        </span>
                                    </button>
                                );
                            })
                        )}
                    </div>

                    {state.threadId && (
                        <div className="shrink-0 border-t border-white/10 bg-black/20 px-3 py-2 text-[11px] text-secondary">
                            <div className="mb-1 text-muted">
                                {t("Resume this session via SSH:", "通过 SSH 登录此电脑后可接续此会话：")}
                            </div>
                            <div className="flex items-center gap-1.5 rounded bg-black/40 px-2 py-1">
                                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-primary select-text">
                                    codex resume {state.threadId}
                                </code>
                                <button
                                    type="button"
                                    onClick={() => {
                                        navigator.clipboard.writeText(`codex resume ${state.threadId}`);
                                        setCopiedResume(true);
                                        setTimeout(() => setCopiedResume(false), 1800);
                                    }}
                                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-accent hover:bg-white/10 cursor-pointer"
                                >
                                    {copiedResume ? t("Copied", "已复制") : t("Copy", "复制")}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div
                    ref={messagesContainerRef}
                    onScroll={handleMessagesScroll}
                    aria-live="polite"
                    className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-4"
                >
                    {state.messages.length === 0 && state.approvals.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center px-3 py-6 text-center">
                            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 text-accent">
                                <i className="fa fa-terminal text-base" aria-hidden="true" />
                            </div>
                            <h3 className="text-sm font-semibold text-primary">
                                {t("Ready in", "当前工作目录")} {shortFolderLabel(state.directory)}
                            </h3>
                            <p className="mt-1 max-w-[260px] text-xs leading-5 text-secondary">
                                {t(
                                    "Ask Codex to inspect code, explain errors, or propose commands. Actions always ask before running.",
                                    "可以让 Codex 分析代码、排查报错或编写命令。执行命令和改文件前会先征求你的同意。"
                                )}
                            </p>
                            <div className="mt-4 flex w-full max-w-[280px] flex-col gap-1.5">
                                {codexSuggestions.map((item) => (
                                    <button
                                        key={item.label}
                                        type="button"
                                        onClick={() => {
                                            setMessage(item.prompt);
                                            inputRef.current?.focus();
                                        }}
                                        className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-xs text-secondary hover:border-white/20 hover:bg-white/[0.08] hover:text-primary transition-colors cursor-pointer"
                                    >
                                        <i
                                            className={cn("fa w-3.5 text-center text-[11px] text-accent/80 shrink-0", item.icon)}
                                            aria-hidden="true"
                                        />
                                        <span className="truncate">{item.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <>
                            {state.messages.map((m, idx) => {
                                const isUser = m.speaker === "You";
                                const isStreamingThis = !isUser && state.busy && idx === state.messages.length - 1;
                                return (
                                    <article
                                        key={m.id}
                                        className={cn("flex", isUser ? "justify-end" : "justify-start")}
                                    >
                                        {isUser ? (
                                            <div className="max-w-[88%] rounded-2xl rounded-tr-sm bg-zinc-700/70 px-3.5 py-2 text-[13px] leading-relaxed text-primary whitespace-pre-wrap break-words">
                                                {m.text}
                                            </div>
                                        ) : (
                                            <div className="min-w-0 max-w-full w-full text-[13px] leading-relaxed">
                                                <TermoveStreamdown
                                                    text={m.text}
                                                    parseIncompleteMarkdown={isStreamingThis}
                                                    codeBlockMaxWidthAtom={aiModel.codeBlockMaxWidth}
                                                />
                                                {!isStreamingThis && m.text.trim() && <CodexCopyButton text={m.text} />}
                                            </div>
                                        )}
                                    </article>
                                );
                            })}

                            {showThinkingIndicator && (
                                <div className="flex items-center gap-2 px-1 text-xs text-secondary">
                                    <span className="flex items-center gap-1 text-accent">
                                        <i className="fa fa-circle text-[6px] animate-pulse" />
                                        <i className="fa fa-circle text-[6px] animate-pulse" />
                                        <i className="fa fa-circle text-[6px] animate-pulse" />
                                    </span>
                                    <span>{t("Codex is working…", "Codex 正在处理…")}</span>
                                </div>
                            )}

                            {state.approvals.map((a) => {
                                const approvalTitle =
                                    a.kind === "command"
                                        ? t("Run command?", "是否允许执行此命令？")
                                        : a.kind === "file"
                                          ? t("Allow file changes?", "是否允许修改以下文件？")
                                          : a.kind === "permissions"
                                            ? t("Grant additional permissions?", "是否授予以下附加权限？")
                                            : a.title;
                                return (
                                    <div
                                        key={a.id}
                                        aria-label={t("Approval request", "审批请求")}
                                        className="rounded-xl border border-amber-500/40 bg-amber-500/[0.08] p-3 space-y-2.5"
                                    >
                                        <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                                            <i className="fa fa-shield-halved text-amber-400 shrink-0" aria-hidden="true" />
                                            <span>{approvalTitle}</span>
                                        </div>
                                        <pre className="max-h-40 overflow-auto rounded-lg bg-black/45 p-2.5 font-mono text-[11px] leading-5 text-secondary whitespace-pre-wrap break-words">
                                            {a.detail}
                                        </pre>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <button
                                                type="button"
                                                disabled={pending}
                                                onClick={() => void act({ type: "review", id: a.id, decision: "once" })}
                                                className="rounded-lg bg-accent/80 px-2.5 py-1.5 text-xs font-semibold text-black hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {t("Allow once", "允许一次")}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={pending}
                                                onClick={() => void act({ type: "review", id: a.id, decision: "session" })}
                                                className="rounded-lg border border-accent/35 bg-accent/12 px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/20 transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {a.amendmentRule
                                                    ? t("Allow for session", "本次会话允许")
                                                    : t("Always allow (session)", "本次会话始终允许")}
                                            </button>
                                            {a.amendmentRule && (
                                                <Tooltip
                                                    content={t(
                                                        `Always allow matching command: ${a.amendmentRule}`,
                                                        `始终允许此类命令：${a.amendmentRule}`
                                                    )}
                                                    placement="top"
                                                >
                                                    <button
                                                        type="button"
                                                        disabled={pending}
                                                        onClick={() =>
                                                            void act({ type: "review", id: a.id, decision: "always" })
                                                        }
                                                        className="rounded-lg border border-white/20 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-white/[0.12] transition-colors cursor-pointer disabled:opacity-50"
                                                    >
                                                        {t("Always allow", "始终允许")}
                                                    </button>
                                                </Tooltip>
                                            )}
                                            <button
                                                type="button"
                                                disabled={pending}
                                                onClick={() => void act({ type: "review", id: a.id, decision: "decline" })}
                                                className="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {t("Decline", "拒绝")}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </>
                    )}
                </div>
            )}

            <div className="shrink-0 border-t border-white/10 bg-zinc-900/95 px-2.5 pt-2 pb-2.5 space-y-2">
                {notice && (
                    <div
                        role="status"
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs text-secondary"
                    >
                        <span>{notice}</span>
                        <button
                            type="button"
                            onClick={() => setNotice("")}
                            aria-label={t("Dismiss notice", "关闭提示")}
                            className="text-muted hover:text-primary cursor-pointer"
                        >
                            <i className="fa fa-xmark text-[10px]" aria-hidden="true" />
                        </button>
                    </div>
                )}

                {(error || state.error) && (
                    <div
                        role="alert"
                        className="flex items-start justify-between gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300 break-words"
                    >
                        <span className="min-w-0 flex-1">{error || state.error}</span>
                        {error && (
                            <button
                                type="button"
                                onClick={() => setError("")}
                                aria-label={t("Close error", "关闭错误提示")}
                                className="shrink-0 text-red-400 hover:text-red-200 cursor-pointer"
                            >
                                <i className="fa fa-xmark text-[10px]" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                )}

                {overLimit && (
                    <p
                        role="alert"
                        className="rounded-lg border border-red-500/30 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300"
                    >
                        {t(
                            "The message and attachments exceed 100,000 characters. Shorten the draft or remove a file.",
                            "消息和附件超过 100,000 个字符，请缩短草稿或移除附件。"
                        )}
                    </p>
                )}

                {(files.length > 0 || context) && (
                    <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                            {context && (
                                <div className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 text-[11px] text-accent">
                                    <button
                                        type="button"
                                        onClick={() => setEditingContext((v) => !v)}
                                        className="flex items-center gap-1 cursor-pointer hover:underline"
                                    >
                                        <i className="fa fa-terminal text-[10px]" aria-hidden="true" />
                                        <span>
                                            {t("Selection", "终端选区")} ({context.length})
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={t("Remove terminal selection", "移除终端选区")}
                                        onClick={() => {
                                            setContext("");
                                            setEditingContext(false);
                                        }}
                                        className="rounded p-0.5 hover:bg-accent/20 cursor-pointer"
                                    >
                                        <i className="fa fa-xmark text-[9px]" aria-hidden="true" />
                                    </button>
                                </div>
                            )}
                            {files.map((f) => (
                                <div
                                    key={f.id}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.06] px-2 py-0.5 text-[11px] text-primary"
                                >
                                    <button
                                        type="button"
                                        onClick={() => setExpandedFileId((cur) => (cur === f.id ? null : f.id))}
                                        className="flex min-w-0 items-center gap-1 cursor-pointer hover:text-accent"
                                    >
                                        <i className="fa fa-file-lines text-[10px] text-muted shrink-0" aria-hidden="true" />
                                        <span className="truncate max-w-[140px]">{f.name}</span>
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={`${t("Remove", "移除")} ${f.name}`}
                                        onClick={() => {
                                            setFiles((old) => old.filter((item) => item.id !== f.id));
                                            if (expandedFileId === f.id) setExpandedFileId(null);
                                        }}
                                        className="rounded p-0.5 text-muted hover:bg-white/10 hover:text-primary cursor-pointer"
                                    >
                                        <i className="fa fa-xmark text-[9px]" aria-hidden="true" />
                                    </button>
                                </div>
                            ))}
                        </div>

                        {expandedFileId &&
                            files
                                .filter((f) => f.id === expandedFileId)
                                .map((f) => (
                                    <pre
                                        key={f.id}
                                        className="max-h-28 overflow-auto rounded-lg border border-white/10 bg-black/40 p-2 font-mono text-[11px] text-secondary whitespace-pre-wrap break-words"
                                    >
                                        {f.text}
                                    </pre>
                                ))}

                        {context && editingContext && (
                            <div className="space-y-1">
                                <label
                                    htmlFor="codex-included-context"
                                    className="block text-[11px] text-secondary"
                                >
                                    {t("Included context · edit before sending", "随消息发送的上下文，可在发送前编辑")}
                                </label>
                                <textarea
                                    id="codex-included-context"
                                    rows={3}
                                    value={context}
                                    onChange={(e) => setContext(e.target.value)}
                                    className="w-full rounded-lg border border-white/15 bg-black/35 p-2 font-mono text-[11px] text-primary focus:border-accent/60 focus:outline-none resize-y"
                                />
                            </div>
                        )}
                    </div>
                )}

                <div className="rounded-xl border border-white/12 bg-zinc-800/70 focus-within:border-accent/60 transition-colors">
                    <textarea
                        ref={inputRef}
                        data-ai-provider-entry
                        aria-label={t("Message", "消息")}
                        placeholder={t(
                            "Ask Codex… (Enter to send, Shift+Enter for new line)",
                            "向 Codex 提问…（Enter 发送，Shift+Enter 换行）"
                        )}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        onKeyDown={handleKeyDown}
                        rows={2}
                        className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-[13px] leading-5 text-primary placeholder:text-muted/70 focus:outline-none overflow-y-auto"
                    />
                    <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
                        <div className="flex min-w-0 items-center gap-1">
                            <CodexPermissionDropdown
                                mode={state.permissionMode ?? "read-only"}
                                disabled={pending}
                                onSelect={(mode) => void act({ type: "setPermissionMode", mode })}
                            />
                            <Tooltip content={t("Add selected terminal text", "添加当前终端选中的文字")} placement="top">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={attachSelection}
                                    className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-40"
                                >
                                    <i className="fa fa-terminal text-[10px]" aria-hidden="true" />
                                    <span className="hidden @xs:inline">{t("Selection", "终端选区")}</span>
                                </button>
                            </Tooltip>
                            <Tooltip content={t("Attach plain text files (up to 8, 64 KB each)", "添加纯文本附件（最多 8 个，每份 64 KB）")} placement="top">
                                <label
                                    className={cn(
                                        "flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer",
                                        busy && "pointer-events-none opacity-40"
                                    )}
                                >
                                    <i className="fa fa-paperclip text-[10px]" aria-hidden="true" />
                                    <span className="hidden @xs:inline">{t("Attach", "附件")}</span>
                                    <input
                                        className="sr-only"
                                        type="file"
                                        disabled={busy}
                                        multiple
                                        onChange={async (e) => {
                                            const chosen = Array.from(e.currentTarget.files || []);
                                            e.currentTarget.value = "";
                                            if (!chosen.length) return;
                                            if (chosen.length + files.length > 8 || chosen.some((f) => f.size > 64000)) {
                                                return setError(
                                                    t(
                                                        "Choose up to eight text files, 64 KB each.",
                                                        "最多选择八个文本文件，每份不超过 64 KB。"
                                                    )
                                                );
                                            }
                                            try {
                                                const added = await Promise.all(
                                                    chosen.map(async (f) => ({
                                                        id: crypto.randomUUID(),
                                                        name: f.name,
                                                        text: await f.text(),
                                                    }))
                                                );
                                                if (added.some((f) => f.text.includes("\0"))) {
                                                    return setError(t("Choose plain text files.", "请选择纯文本文件。"));
                                                }
                                                setFiles((old) => [...old, ...added]);
                                                setError("");
                                            } catch {
                                                setError(t("Could not read the selected files.", "无法读取所选文件。"));
                                            }
                                        }}
                                    />
                                </label>
                            </Tooltip>
                        </div>

                        {state.busy ? (
                            <Tooltip content={t("Stop response", "停止生成")} placement="top">
                                <button
                                    type="button"
                                    aria-label={t("Stop response", "停止生成")}
                                    disabled={pending}
                                    onClick={() => void act({ type: "stop" })}
                                    className="flex h-7 items-center gap-1.5 rounded-lg bg-red-500/20 px-2.5 text-xs font-medium text-red-300 hover:bg-red-500/30 transition-colors cursor-pointer disabled:opacity-40"
                                >
                                    <i className="fa fa-square text-[10px]" aria-hidden="true" />
                                    <span>{t("Stop", "停止")}</span>
                                </button>
                            </Tooltip>
                        ) : (
                            <Tooltip content={t("Send to Codex (Enter)", "发送给 Codex（Enter）")} placement="top">
                                <button
                                    type="button"
                                    aria-label={t("Send to Codex", "发送给 Codex")}
                                    disabled={pending || !canSend}
                                    onClick={() => void handleSend()}
                                    className={cn(
                                        "flex h-7 w-7 items-center justify-center rounded-lg transition-colors",
                                        pending || !canSend
                                            ? "bg-white/[0.06] text-muted"
                                            : "bg-accent/80 text-black hover:bg-accent cursor-pointer"
                                    )}
                                >
                                    <i className="fa fa-arrow-up text-xs" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}
