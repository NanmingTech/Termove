// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { recipient } from "@/app/aipanel/draft-routing";
import { TermoveAIModel } from "@/app/aipanel/waveai-model";
import { bumpFilesRefreshVersion } from "@/app/store/files-refresh";
import { createBlock, getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn, fireAndForget } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import React, { memo } from "react";
import { createPortal } from "react-dom";
import "../../../../../../protocols/git-ui/workspace.css";
import "../../../../../../protocols/git-ui/workspace.js";
import { GitViewModel, makeGitRpcOpts } from "./git-model";
import "./git.scss";

export const GitView: React.FC<ViewComponentProps<GitViewModel>> = memo(({ contentRef, model }) => {
    const t = useUiText();
    const conn = useAtomValue(model.connection);
    const cwd = useAtomValue(model.cwdAtom);
    const mounted = React.useRef<HTMLDivElement>(null);
    const review = React.useMemo(() => document.createElement("div"), []);
    const [expanded, setExpanded] = React.useState(false);
    const ai = TermoveAIModel.getInstance();
    const mode = useAtomValue(ai.currentAIMode);
    const destination = useAtomValue(React.useMemo(() => recipient(ai, t), [ai, t]));
    const [base, setBase] = useAtom(model.reviewBase);
    const [preview, setPreview] = useAtom(model.reviewPreview);
    const reviewLoading = useAtomValue(model.reviewLoadingAtom);
    const reviewStatus = useAtomValue(model.reviewStatusAtom);
    React.useEffect(() => {
        const zh = t("en", "zh") === "zh";
        const modes = ["Codex"];
        if (destination?.kind === "key") modes.push(mode);
        const unmount = globalThis.mountGitWorkspace(
            mounted.current,
            {
                zh,
                review,
                mac: getApi().getPlatform() === "darwin",
                directories: () => model.directories(),
                chooseFolder: conn === "local" ? () => getApi().chooseGitFolder() : undefined,
                onDiff: (file) => model.compare(file),
                cwd,
                host: conn === "local" ? t("Local", "本机") : conn,
                onReady: (refresh, focus) => {
                    model.requestRefresh = refresh;
                    model.focusMessage = focus;
                },
                onReconnect: conn === "local" ? undefined : () => model.updateRemoteHelper(),
                ai: modes,
                draft: globalStore.get(model.commitMessageAtom),
                onDraft: (value: string) => globalStore.set(model.commitMessageAtom, value),
                onDirectory: (path: string) => model.setProjectCwd(path),
                onOpen: (path: string) =>
                    createBlock({
                        meta: { view: "preview", file: path, connection: conn === "local" ? undefined : conn },
                    }),
            },
            async (q) => {
                const opts = q.op === "generate" ? {} : makeGitRpcOpts(conn);
                try {
                    const parsed = JSON.parse(
                        await model.env.rpc.GitWorkCommand(
                            TabRpcClient,
                            JSON.stringify({ ...q, flag: q.op === "generate" ? zh : q.flag }),
                            { ...opts, timeout: 125000 }
                        )
                    );
                    const normSlash = (p: string) => (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
                    if (
                        q.op === "status" &&
                        !parsed?.error &&
                        parsed?.data?.cwd &&
                        cwd &&
                        cwd !== "~" &&
                        !cwd.startsWith("~/") &&
                        !cwd.startsWith("~\\") &&
                        normSlash(parsed.data.cwd) !== normSlash(cwd)
                    ) {
                        const normalizedTarget = parsed.data.root || parsed.data.cwd;
                        if (normalizedTarget && normSlash(normalizedTarget) !== normSlash(cwd)) {
                            fireAndForget(() => model.setProjectCwd(normalizedTarget));
                        }
                    }
                    if (
                        !parsed?.error &&
                        ["discard", "save", "switch", "merge", "pull", "sync", "apply", "pop"].includes(q.op)
                    ) {
                        bumpFilesRefreshVersion();
                    }
                    return parsed;
                } catch {
                    return { error: "unavailable" };
                }
            }
        );
        return () => {
            model.requestRefresh = null;
            model.focusMessage = null;
            unmount();
        };
    }, [model, cwd, conn, t, mode, destination?.scope]);
    return (
        <div ref={contentRef} className="git-panel">
            <div ref={mounted} className="git-mount" />
            {createPortal(
                <>
                    <div className="scm-group">
                        <button className="scm-heading" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                            <i className={cn("fa fa-solid w-4", expanded ? "fa-chevron-down" : "fa-chevron-right")} />
                            {t("AI code review", "AI 代码审阅")}
                        </button>
                    </div>
                    {expanded && (
                        <div className="git-review-box">
                            <label>
                                {t("Base branch", "基准分支")}{" "}
                                <input
                                    className="git-project-input"
                                    placeholder={t("Default branch", "默认分支")}
                                    value={base}
                                    onChange={(e) => {
                                        setBase(e.target.value);
                                        setPreview(null);
                                    }}
                                    disabled={reviewLoading}
                                />
                            </label>
                            <button
                                className="git-review-button"
                                disabled={reviewLoading}
                                onClick={() => fireAndForget(() => model.findIssues())}
                            >
                                <i
                                    className={cn("fa fa-solid", reviewLoading ? "fa-spinner fa-spin" : "fa-search")}
                                ></i>
                                <span>
                                    {reviewLoading
                                        ? t("Loading diff…", "正在加载差异…")
                                        : t("Preview changes for AI", "预览发送给 AI 的更改")}
                                </span>
                            </button>
                            {preview && (
                                <div>
                                    <p>
                                        {preview.cwd} · {preview.base}
                                    </p>
                                    <p>
                                        {t("AI destination", "AI 接收方")} ·{" "}
                                        {preview.destination ||
                                            t(
                                                "Choose an account or model in the AI panel",
                                                "请先在 AI 面板选择账号或模型"
                                            )}
                                    </p>
                                    {destination?.scope !== preview.scope && (
                                        <p role="status">
                                            {t(
                                                "The destination changed. Preview the changes again for the new destination.",
                                                "接收方已更改。请重新预览，再添加到新接收方的草稿。"
                                            )}
                                        </p>
                                    )}
                                    <pre className="max-h-64 overflow-auto select-text">{preview.diff}</pre>
                                    <button
                                        className="git-review-button"
                                        disabled={reviewLoading || !destination || destination.scope !== preview.scope}
                                        onClick={() => void model.attachReview()}
                                    >
                                        {t("Add to AI draft", "添加到 AI 草稿")}{" "}
                                    </button>
                                    <button className="git-secondary-button" onClick={() => setPreview(null)}>
                                        {t("Cancel", "取消")}{" "}
                                    </button>
                                </div>
                            )}
                            {reviewStatus ? (
                                <div
                                    className={cn(
                                        "git-action-status",
                                        reviewStatus.isError && "git-action-status-error"
                                    )}
                                >
                                    {reviewStatus.message}
                                </div>
                            ) : null}
                        </div>
                    )}
                </>,
                review
            )}
        </div>
    );
});
GitView.displayName = "GitView";
