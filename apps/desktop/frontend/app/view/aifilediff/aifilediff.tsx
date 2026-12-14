// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BlockNodeModel } from "@/app/block/blocktypes";
import type { TabModel } from "@/app/store/tab-model";
import { uiText, uiTextForGetter, useIsUiChinese } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import { globalStore } from "@/store/jotaiStore";
import { base64ToString } from "@/util/util";
import * as jotai from "jotai";
import { lazy, Suspense, useEffect } from "react";

const DiffViewer = lazy(() =>
    import("@/app/view/codeeditor/diffviewer").then((m) => ({ default: m.DiffViewer }))
);

type DiffData = {
    original: string;
    modified: string;
    fileName: string;
};

export type AiFileDiffEnv = TermoveEnvSubset<{
    rpc: {
        TermoveAIGetToolDiffCommand: TermoveEnv["rpc"]["TermoveAIGetToolDiffCommand"];
    };
    wos: TermoveEnv["wos"];
}>;

export class AiFileDiffViewModel implements ViewModel {
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    env: AiFileDiffEnv;
    viewType = "aifilediff";
    blockAtom: jotai.Atom<Block>;
    diffDataAtom: jotai.PrimitiveAtom<DiffData | null>;
    errorAtom: jotai.PrimitiveAtom<string | null>;
    loadingAtom: jotai.PrimitiveAtom<boolean>;
    viewIcon: jotai.Atom<string>;
    viewName: jotai.Atom<string>;
    viewText: jotai.Atom<string>;

    constructor({ blockId, nodeModel, tabModel, waveEnv }: ViewModelInitType) {
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.env = waveEnv as AiFileDiffEnv;
        this.blockAtom = this.env.wos.getTermoveObjectAtom<Block>(`block:${blockId}`);
        this.diffDataAtom = jotai.atom(null) as jotai.PrimitiveAtom<DiffData | null>;
        this.errorAtom = jotai.atom(null) as jotai.PrimitiveAtom<string | null>;
        this.loadingAtom = jotai.atom<boolean>(true);
        this.viewIcon = jotai.atom("file-lines");
        this.viewName = jotai.atom((get) => uiTextForGetter(get, "AI Diff Viewer", "AI 差异对比"));
        this.viewText = jotai.atom((get) => {
            const diffData = get(this.diffDataAtom);
            return diffData?.fileName ?? "";
        });
    }

    get viewComponent(): ViewComponent {
        return AiFileDiffView;
    }
}

function AiFileDiffView({ blockId, model }: ViewComponentProps<AiFileDiffViewModel>) {
    const isChinese = useIsUiChinese();
    const blockData = jotai.useAtomValue(model.blockAtom);
    const diffData = jotai.useAtomValue(model.diffDataAtom);
    const error = jotai.useAtomValue(model.errorAtom);
    const loading = jotai.useAtomValue(model.loadingAtom);

    useEffect(() => {
        async function loadDiffData() {
            const chatId = blockData?.meta?.["aifilediff:chatid"];
            const toolCallId = blockData?.meta?.["aifilediff:toolcallid"];
            const fileName = blockData?.meta?.file;

            if (!chatId || !toolCallId) {
                globalStore.set(
                    model.errorAtom,
                    uiText("Missing chatId or toolCallId in block metadata", "面板元数据缺少对话 ID 或工具调用 ID")
                );
                globalStore.set(model.loadingAtom, false);
                return;
            }

            if (!fileName) {
                globalStore.set(
                    model.errorAtom,
                    uiText("Missing file name in block metadata", "面板元数据缺少文件名")
                );
                globalStore.set(model.loadingAtom, false);
                return;
            }

            try {
                const result = await model.env.rpc.TermoveAIGetToolDiffCommand(TabRpcClient, {
                    chatid: chatId,
                    toolcallid: toolCallId,
                });

                if (!result) {
                    globalStore.set(
                        model.errorAtom,
                        uiText("No diff data returned from server", "服务端未返回差异数据")
                    );
                    globalStore.set(model.loadingAtom, false);
                    return;
                }

                const originalContent = base64ToString(result.originalcontents64);
                const modifiedContent = base64ToString(result.modifiedcontents64);

                globalStore.set(model.diffDataAtom, {
                    original: originalContent,
                    modified: modifiedContent,
                    fileName: fileName,
                });
                globalStore.set(model.loadingAtom, false);
            } catch (e) {
                console.error("Error loading diff data:", e);
                globalStore.set(
                    model.errorAtom,
                    uiText(`Error loading diff data: ${e.message}`, `加载差异数据出错：${e.message}`)
                );
                globalStore.set(model.loadingAtom, false);
            }
        }

        loadDiffData();
    }, [blockData?.meta?.["aifilediff:chatid"], blockData?.meta?.["aifilediff:toolcallid"], blockData?.meta?.file]);

    if (loading) {
        return (
            <div className="flex items-center justify-center w-full h-full">
                <div className="text-secondary">{isChinese ? "正在加载差异..." : "Loading diff..."}</div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex items-center justify-center w-full h-full">
                <div className="text-red-500">{error}</div>
            </div>
        );
    }

    if (!diffData) {
        return (
            <div className="flex items-center justify-center w-full h-full">
                <div className="text-secondary">{isChinese ? "暂无差异数据" : "No diff data available"}</div>
            </div>
        );
    }

    return (
        <Suspense fallback={null}>
            <DiffViewer
                blockId={blockId}
                original={diffData.original}
                modified={diffData.modified}
                fileName={diffData.fileName}
            />
        </Suspense>
    );
}

export default AiFileDiffView;
