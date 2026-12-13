// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { DiffViewer } from "@/app/view/codeeditor/diffviewer";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import React, { memo } from "react";
import type { GitDiffViewModel } from "./gitdiff-model";
import "./gitdiff.scss";

export const GitDiffView: React.FC<ViewComponentProps<GitDiffViewModel>> = memo(({ blockId, contentRef, model }) => {
    const t = useUiText();
    const diffData = useAtomValue(model.diffDataAtom);
    const loading = useAtomValue(model.loadingAtom);
    const error = useAtomValue(model.errorAtom);

    const cwd = useAtomValue(model.cwdAtom);
    const path = useAtomValue(model.pathAtom);
    const original = useAtomValue(model.origPathAtom);
    const revision = useAtomValue(model.revisionAtom);
    const staged = useAtomValue(model.stagedAtom);
    const connection = useAtomValue(model.connection);
    React.useEffect(() => {
        void model.refresh();
    }, [model, cwd, path, original, revision, staged, connection]);
    if (loading && !diffData) {
        return (
            <div ref={contentRef} className="git-diff-view git-diff-centered">
                {t("Loading diff…", "正在加载差异…")}
            </div>
        );
    }

    if (error) {
        return (
            <div ref={contentRef} className={cn("git-diff-view", "git-diff-error")}>
                {error}
            </div>
        );
    }

    if (!diffData) {
        return (
            <div ref={contentRef} className="git-diff-view git-diff-centered">
                {t("No diff data", "没有差异数据")}
            </div>
        );
    }

    return (
        <div ref={contentRef} className="git-diff-view">
            <DiffViewer
                blockId={blockId}
                original={diffData.original}
                modified={diffData.modified}
                fileName={diffData.fileName}
            />
        </div>
    );
});

GitDiffView.displayName = "GitDiffView";
