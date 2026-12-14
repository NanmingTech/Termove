// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { attachGitDraft, codexDestination, codexInPanel, GitDraftError, recipient } from "@/app/aipanel/draft-routing";
import { TermoveAIModel } from "@/app/aipanel/waveai-model";
import { parentDirOfEditedFile } from "@/app/store/block-placement";
import { createBlock, getApi, getBlockComponentModel, getBlockMetaKeyAtom } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { uiText } from "@/app/store/ui-language";
import { makeORef } from "@/app/store/wos";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { GitDiffViewModel } from "@/app/view/gitdiff/gitdiff-model";
import type { PreviewModel } from "@/app/view/preview/preview-model";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { getLayoutModelForStaticTab } from "@/layout/index";
import { walkNodes } from "@/layout/lib/layoutNode";
import { isBlank, makeConnRoute } from "@/util/util";
import * as jotai from "jotai";
import { lazy } from "react";
import type { GitEnv } from "./gitenv";

const GitView = lazy(() => import("./git").then((m) => ({ default: m.GitView }))) as unknown as ViewComponent;

export type Comparison = {
    cwd: string;
    path: string;
    origpath?: string;
    staged: boolean;
    hash?: string;
    conflict?: boolean;
};

export function comparisonMeta(conn: string, file: Comparison): MetaType {
    return {
        view: "gitdiff",
        connection: conn === "local" ? "" : conn,
        "cmd:cwd": file.cwd,
        "git:path": file.path,
        "git:origpath": file.origpath || "",
        "git:revision": file.hash || "",
        "git:staged": file.staged,
        "git:conflict": Boolean(file.conflict),
        "git:pinned": false,
    };
}

type ReviewPreview = { base: string; diff: string; cwd: string; destination?: string; scope?: string };

type GitActionStatus = { message: string; isError: boolean };

export function makeGitRpcRoute(conn: string): string {
    if (isBlank(conn) || conn === "local") {
        return "";
    }
    return makeConnRoute(conn);
}

export function normalizeGitProjectCwd(cwd: string): string {
    const trimmed = (cwd ?? "").trim();
    if (trimmed === "") {
        return "~";
    }
    return trimmed;
}

export function isMissingGitRpcCommand(message: string): boolean {
    return /command "git(work|status|diff|filediff|reviewdiff|stage|unstage|commit)" not found/.test(message ?? "");
}

export function formatGitRpcError(error: unknown, conn: string): string {
    if (error instanceof GitDraftError) return error.message;
    const message = String(error);
    if (isMissingGitRpcCommand(message) && !isBlank(conn) && conn !== "local") {
        return uiText(
            `Remote helper on ${conn} needs to be updated before Git commands can run.`,
            `请更新 ${conn} 的远程组件后再使用 Git。`
        );
    }
    return uiText(
        "Git could not prepare the comparison. Check the folder, revision and connection.",
        "无法准备差异对比。请检查目录、版本和连接。"
    );
}

export function makeGitRpcOpts(conn: string): RpcOpts {
    const route = makeGitRpcRoute(conn);
    if (route === "") {
        return undefined;
    }
    return { route };
}

export function makeGitReviewPrompt(base: string, cwd: string): string {
    if (uiText("en", "zh") === "zh") {
        return [
            `请审阅所附相对 ${base || "main"} 的 Git 差异。`,
            `项目：${cwd}`,
            "",
            "查找正确性缺陷、回归、边界条件、受影响的用户流程和缺少的测试。请列出可操作的问题，并尽可能注明文件和行号。如果没有发现实际问题，请明确说明。",
        ].join("\n");
    }
    return [
        `Review the attached git diff for changes against ${base || "main"}.`,
        `Project: ${cwd}`,
        "",
        "Look for correctness bugs, regressions, risky edge cases, broken user workflows, and missing tests.",
        "Prioritize actionable findings with file/line references when possible.",
        "If you do not find a real issue, say that clearly.",
    ].join("\n");
}

export class GitViewModel implements ViewModel {
    viewType = "git";
    blockId: string;
    env: GitEnv;

    viewIcon = jotai.atom<string>("code-branch");
    viewName = jotai.atom<string>("Git");
    noPadding = jotai.atom<boolean>(true);
    manageConnection = jotai.atom<boolean>(true);
    filterOutNowsh = jotai.atom<boolean>(true);

    commitMessageAtom = jotai.atom("");
    reviewStatusAtom = jotai.atom<GitActionStatus>(null) as jotai.PrimitiveAtom<GitActionStatus>;
    reviewLoadingAtom = jotai.atom(false);
    connection: jotai.Atom<string>;
    cwdAtom: jotai.Atom<string>;
    viewText: jotai.Atom<HeaderElem[]>;
    focusMessage: () => boolean;
    requestRefresh: () => void;

    constructor({ blockId, waveEnv }: ViewModelInitType) {
        this.blockId = blockId;
        this.env = waveEnv;
        this.connection = jotai.atom((get) => {
            const connValue = get(this.env.getBlockMetaKeyAtom(blockId, "connection"));
            if (isBlank(connValue)) {
                return "local";
            }
            return connValue;
        });
        this.cwdAtom = jotai.atom((get) => {
            const cwd = get(this.env.getBlockMetaKeyAtom(blockId, "cmd:cwd"));
            if (isBlank(cwd)) {
                return "~";
            }
            return cwd;
        });
        this.viewText = jotai.atom<HeaderElem[]>([]);
    }

    directories(): string[] {
        const paths = new Set<string>();
        const current = globalStore.get(this.connection);
        walkNodes(getLayoutModelForStaticTab().treeState.rootNode, (node) => {
            const id = node.data?.blockId;
            if (!id || (globalStore.get(getBlockMetaKeyAtom(id, "connection")) || "local") !== current) return;
            const view = globalStore.get(getBlockMetaKeyAtom(id, "view"));
            if (view === "term") paths.add(globalStore.get(getBlockMetaKeyAtom(id, "cmd:cwd")) || "~");
            if (view === "preview") {
                const preview = getBlockComponentModel(id)?.viewModel as PreviewModel;
                const result = preview?.loadableFileInfo && globalStore.get(preview.loadableFileInfo);
                const info = result?.state === "hasData" ? result.data : null;
                const rawFile = globalStore.get(getBlockMetaKeyAtom(id, "file"));
                const isEdit = Boolean(globalStore.get(getBlockMetaKeyAtom(id, "edit")));
                paths.add(
                    info ? (info.isdir ? info.path : info.dir) : isEdit && rawFile ? parentDirOfEditedFile(rawFile) : rawFile
                );
            }
        });
        return Array.from(paths).filter(Boolean);
    }

    async compare(file: Comparison) {
        const layout = getLayoutModelForStaticTab();
        const meta = comparisonMeta(globalStore.get(this.connection), file);
        let reusable: string;
        walkNodes(layout.treeState.rootNode, (node) => {
            const id = node.data?.blockId;
            if (
                id &&
                !reusable &&
                globalStore.get(getBlockMetaKeyAtom(id, "view")) === "gitdiff" &&
                !globalStore.get(getBlockMetaKeyAtom(id, "git:pinned"))
            )
                reusable = id;
        });
        if (layout.magnifiedNodeId) layout.magnifyNodeToggle(layout.magnifiedNodeId);
        if (!reusable) {
            await createBlock({ meta });
            return;
        }
        // Reopening the same file after an external edit does not trigger a metadata change.
        const sameTarget = Object.keys(meta).every(
            (key: keyof MetaType) => globalStore.get(getBlockMetaKeyAtom(reusable, key)) === meta[key]
        );
        if (sameTarget) {
            const diff = getBlockComponentModel(reusable)?.viewModel as GitDiffViewModel;
            await diff?.refresh();
        } else {
            await this.env.rpc.SetMetaCommand(TabRpcClient, { oref: makeORef("block", reusable), meta });
        }
        const node = layout.getNodeByBlockId(reusable);
        if (node) layout.focusNode(node.id);
    }

    get viewComponent(): ViewComponent {
        return GitView;
    }

    giveFocus(): boolean {
        return this.focusMessage?.() ?? false;
    }

    async setProjectCwd(cwd: string) {
        globalStore.set(this.reviewPreview, null);
        await this.env.rpc.SetMetaCommand(TabRpcClient, {
            oref: makeORef("block", this.blockId),
            meta: { "cmd:cwd": normalizeGitProjectCwd(cwd) },
        });
    }

    async updateRemoteHelper(): Promise<void> {
        const conn = globalStore.get(this.connection);
        if (isBlank(conn) || conn === "local") {
            return;
        }
        await this.env.rpc.ConnReinstallWshCommand(
            TabRpcClient,
            { connname: conn, logblockid: this.blockId },
            { timeout: 120000 }
        );
        try {
            await this.env.rpc.ConnDisconnectCommand(TabRpcClient, conn, { timeout: 30000 });
        } catch {
            // The connection may already be down after reinstalling wsh.
        }
        await this.env.rpc.ConnConnectCommand(
            TabRpcClient,
            { host: conn, logblockid: this.blockId },
            { timeout: 120000 }
        );
        const routeReady = await this.env.rpc.WaitForRouteCommand(
            TabRpcClient,
            { routeid: makeGitRpcRoute(conn), waitms: 20000 },
            { timeout: 25000 }
        );
        if (!routeReady) {
            throw new Error(`remote helper route for ${conn} did not come back online`);
        }
        this.requestRefresh?.();
    }

    reviewBase = jotai.atom("");
    reviewPreview = jotai.atom<ReviewPreview>(null) as jotai.PrimitiveAtom<ReviewPreview>;
    async findIssues(): Promise<void> {
        const target = globalStore.get(recipient(TermoveAIModel.getInstance(), uiText));
        globalStore.set(this.reviewPreview, null);
        const cwd = normalizeGitProjectCwd(globalStore.get(this.cwdAtom));
        const conn = globalStore.get(this.connection);
        globalStore.set(this.reviewLoadingAtom, true);
        globalStore.set(this.reviewStatusAtom, {
            message: uiText("Preparing review diff…", "正在准备审阅差异…"),
            isError: false,
        });
        try {
            const response = await this.env.rpc.GitReviewDiffCommand(
                TabRpcClient,
                { cwd, base: globalStore.get(this.reviewBase).trim() },
                makeGitRpcOpts(conn)
            );
            if ((response.diff ?? "").trim() === "") {
                globalStore.set(this.reviewStatusAtom, {
                    message: uiText(`No changes against ${response.base}`, `与 ${response.base} 相比没有更改`),
                    isError: false,
                });
                return;
            }
            globalStore.set(this.reviewPreview, {
                base: response.base,
                diff: response.diff,
                cwd,
                destination: target?.label,
                scope: target?.scope,
            });
            globalStore.set(this.reviewStatusAtom, null);
        } catch (e) {
            globalStore.set(this.reviewStatusAtom, { message: formatGitRpcError(e, conn), isError: true });
        } finally {
            globalStore.set(this.reviewLoadingAtom, false);
        }
    }

    async attachReview() {
        const response = globalStore.get(this.reviewPreview);
        if (!response || globalStore.get(this.reviewLoadingAtom)) return;
        const conn = globalStore.get(this.connection);
        globalStore.set(this.reviewLoadingAtom, true);
        try {
            const prompt = makeGitReviewPrompt(response.base, response.cwd);
            if (globalStore.get(codexInPanel)) {
                const current = await getApi().codexPanelAction({ type: "state" });
                globalStore.set(codexDestination, current);
            }
            const destination = attachGitDraft(
                TermoveAIModel.getInstance(),
                response.scope,
                prompt,
                `git-diff-${response.base.replace(/\//g, "-")}.patch`,
                response.diff,
                uiText
            );
            WorkspaceLayoutModel.getInstance().setAIPanelVisible(true, { nofocus: true });
            globalStore.set(this.reviewPreview, null);
            globalStore.set(this.reviewStatusAtom, {
                message: uiText(
                    `Added the diff against ${response.base} to the draft for ${destination}.`,
                    `已将相对 ${response.base} 的差异添加到 ${destination} 的草稿。`
                ),
                isError: false,
            });
        } catch (e) {
            globalStore.set(this.reviewStatusAtom, { message: formatGitRpcError(e, conn), isError: true });
        } finally {
            globalStore.set(this.reviewLoadingAtom, false);
        }
    }
}
