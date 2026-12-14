// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { createBlock, getAllBlockComponentModels } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { makeORef } from "@/app/store/wos";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { GitViewModel } from "@/app/view/git/git-model";
import { isBlank } from "@/util/util";
import * as jotai from "jotai";
import { lazy } from "react";
import { formatGitRpcError, makeGitRpcOpts, normalizeGitProjectCwd } from "../git/git-model";
import type { GitDiffEnv } from "./gitdiffenv";

const GitDiffView = lazy(() =>
    import("./gitdiff").then((m) => ({ default: m.GitDiffView }))
) as unknown as ViewComponent;

export type GitDiffData = {
    original: string;
    modified: string;
    fileName: string;
};

export class GitDiffViewModel implements ViewModel {
    viewType = "gitdiff";
    blockId: string;
    env: GitDiffEnv;

    viewIcon = jotai.atom<string>("code-compare");
    viewName = jotai.atom<string>((get) => uiTextForGetter(get, "Git Diff", "Git 差异"));
    noPadding = jotai.atom<boolean>(true);
    manageConnection = jotai.atom<boolean>(true);
    filterOutNowsh = jotai.atom<boolean>(true);

    diffDataAtom: jotai.PrimitiveAtom<GitDiffData>;
    loadingAtom: jotai.PrimitiveAtom<boolean>;
    errorAtom: jotai.PrimitiveAtom<string>;

    connection: jotai.Atom<string>;
    cwdAtom: jotai.Atom<string>;
    pathAtom: jotai.Atom<string>;
    origPathAtom: jotai.Atom<string>;
    stagedAtom: jotai.Atom<boolean>;
    viewText: jotai.Atom<HeaderElem[]>;

    revisionAtom: jotai.Atom<string>;
    pinnedAtom: jotai.Atom<boolean>;
    conflictAtom: jotai.Atom<boolean>;
    working = jotai.atom(false);
    refreshEpoch = 0;

    constructor({ blockId, waveEnv }: ViewModelInitType) {
        this.blockId = blockId;
        this.env = waveEnv;
        this.diffDataAtom = jotai.atom<GitDiffData>(null) as jotai.PrimitiveAtom<GitDiffData>;
        this.loadingAtom = jotai.atom<boolean>(false);
        this.errorAtom = jotai.atom<string>(null) as jotai.PrimitiveAtom<string>;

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
        this.pathAtom = this.env.getBlockMetaKeyAtom(blockId, "git:path");
        this.origPathAtom = this.env.getBlockMetaKeyAtom(blockId, "git:origpath");
        this.stagedAtom = this.env.getBlockMetaKeyAtom(blockId, "git:staged");
        this.revisionAtom = this.env.getBlockMetaKeyAtom(blockId, "git:revision");
        this.pinnedAtom = this.env.getBlockMetaKeyAtom(blockId, "git:pinned");
        this.conflictAtom = this.env.getBlockMetaKeyAtom(blockId, "git:conflict");
        this.viewText = jotai.atom((get) => {
            const revision = get(this.revisionAtom);
            const staged = get(this.stagedAtom);
            const pinned = get(this.pinnedAtom);
            const busy = get(this.working);
            const suffix = revision
                ? revision.slice(0, 8)
                : staged
                  ? uiTextForGetter(get, "Index", "暂存区")
                  : uiTextForGetter(get, "Working tree", "工作区");
            const header: HeaderElem[] = [
                { elemtype: "text", text: (get(this.pathAtom) || "") + " · " + suffix, className: "preview-filename" },
            ];
            const action = (icon: string, title: string, op: string) =>
                header.push({ elemtype: "iconbutton", icon, title, disabled: busy, click: () => void this.action(op) });
            if (!revision) {
                action(
                    staged ? "minus" : "plus",
                    staged ? uiTextForGetter(get, "Unstage", "取消暂存") : uiTextForGetter(get, "Stage", "暂存"),
                    staged ? "unstage" : "stage"
                );
                if (!get(this.conflictAtom))
                    action("rotate-left", uiTextForGetter(get, "Discard changes", "放弃更改"), "discard");
            }
            action("arrow-up-right-from-square", uiTextForGetter(get, "Open file", "打开原文件"), "open");
            action(
                pinned ? "thumbtack-slash" : "thumbtack",
                pinned ? uiTextForGetter(get, "Unpin", "取消固定") : uiTextForGetter(get, "Pin comparison", "固定对比"),
                "pin"
            );
            header.push({
                elemtype: "iconbutton",
                icon: "refresh",
                title: uiTextForGetter(get, "Refresh diff", "刷新差异"),
                iconSpin: get(this.loadingAtom),
                click: () => this.refresh(),
            });
            return header;
        });
    }

    async action(op: string) {
        if (globalStore.get(this.working)) return;
        const cwd = globalStore.get(this.cwdAtom);
        const path = globalStore.get(this.pathAtom);
        const conn = globalStore.get(this.connection);
        const staged = !!globalStore.get(this.stagedAtom);
        const epoch = this.refreshEpoch;
        const update = (meta: MetaType) =>
            this.env.rpc.SetMetaCommand(TabRpcClient, { oref: makeORef("block", this.blockId), meta });
        globalStore.set(this.working, true);
        try {
            if (op === "pin") {
                await update({ "git:pinned": !globalStore.get(this.pinnedAtom) });
                return;
            }
            if (op === "open") {
                await createBlock({
                    meta: { view: "preview", file: cwd + "/" + path, connection: conn === "local" ? undefined : conn },
                });
                return;
            }
            if (
                op === "discard" &&
                !window.confirm(
                    (staged
                        ? uiText(
                              "Discard index and working changes to 1 file? Added files will be deleted. This cannot be undone.",
                              "永久放弃 1 个文件的暂存和工作区更改？新增文件会被删除，操作不可恢复。"
                          )
                        : uiText(
                              "Discard changes to 1 file? Untracked files will be deleted. This cannot be undone.",
                              "放弃 1 个文件的更改？未跟踪文件会被删除，操作不可恢复。"
                          )) +
                        "\n" +
                        path
                )
            )
                return;
            const result = JSON.parse(
                await this.env.rpc.GitWorkCommand(
                    TabRpcClient,
                    JSON.stringify({ cwd, op, paths: [path], flag: staged, confirmed: true }),
                    makeGitRpcOpts(conn)
                )
            );
            if (result.error) throw new Error(result.error);
            for (const { viewModel } of getAllBlockComponentModels()) {
                if (viewModel?.viewType === "git") (viewModel as GitViewModel).requestRefresh?.();
            }
            if (epoch !== this.refreshEpoch) return;
            if (op === "discard") await this.refresh();
            else await update({ "git:staged": op === "stage", "git:conflict": false });
        } catch {
            if (epoch === this.refreshEpoch)
                globalStore.set(
                    this.errorAtom,
                    uiText("The operation failed. Refresh and check this file.", "操作失败，请刷新并检查文件状态。")
                );
        } finally {
            globalStore.set(this.working, false);
        }
    }

    get viewComponent(): ViewComponent {
        return GitDiffView;
    }

    async refresh(): Promise<void> {
        const epoch = ++this.refreshEpoch;
        const cwd = normalizeGitProjectCwd(globalStore.get(this.cwdAtom));
        const conn = globalStore.get(this.connection);
        const path = globalStore.get(this.pathAtom);
        const origPath = globalStore.get(this.origPathAtom);
        const staged = globalStore.get(this.stagedAtom) ?? false;
        if (isBlank(path)) {
            globalStore.set(this.errorAtom, uiText("Choose a file to compare.", "请选择要对比的文件。"));
            globalStore.set(this.loadingAtom, false);
            return;
        }
        globalStore.set(this.loadingAtom, true);
        globalStore.set(this.errorAtom, null);
        try {
            const revision = globalStore.get(this.revisionAtom);
            const response = revision
                ? JSON.parse(
                      await this.env.rpc.GitWorkCommand(
                          TabRpcClient,
                          JSON.stringify({
                              op: "show",
                              cwd,
                              paths: [path],
                              name: revision,
                              flag: true,
                          }),
                          makeGitRpcOpts(conn)
                      )
                  ).data
                : await this.env.rpc.GitFileDiffCommand(
                      TabRpcClient,
                      { cwd, path, origpath: origPath, staged },
                      makeGitRpcOpts(conn)
                  );
            if (epoch !== this.refreshEpoch) {
                return;
            }
            if (typeof response?.original !== "string" || typeof response?.modified !== "string")
                throw new Error("missing comparison");
            globalStore.set(this.diffDataAtom, {
                original: response.original,
                modified: response.modified,
                fileName: path,
            });
            globalStore.set(this.loadingAtom, false);
        } catch (e) {
            if (epoch !== this.refreshEpoch) {
                return;
            }
            globalStore.set(this.errorAtom, formatGitRpcError(e, conn));
            globalStore.set(this.loadingAtom, false);
        }
    }
}
