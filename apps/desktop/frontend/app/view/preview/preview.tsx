// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { CenteredDiv } from "@/app/element/quickelems";
import { globalStore } from "@/app/store/jotaiStore";
import { isUiChinese, uiText, useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { BlockHeaderSuggestionControl } from "@/app/suggestion/suggestion";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { FileTransferModel, localizeTransferError } from "@/app/workspace/file-transfer";
import { copyFileInfoNativePath, insertFilePathIntoActiveTabTerminal } from "@/util/previewutil";
import { fireAndForget, isBlank, makeConnRoute } from "@/util/util";
import { formatRemoteUri } from "@/util/waveutil";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { lazy, memo, Suspense, useEffect, useState } from "react";
import { DirectoryPreview } from "./preview-directory";
import { getBestUnit, getLastModifiedTime } from "./preview-directory-utils";
import { ErrorOverlay } from "./preview-error-overlay";
import type { PreviewModel } from "./preview-model";
import { toNativeRemotePath } from "./preview-path-utils";
import type { PreviewEnv } from "./previewenv";

const CSVView = lazy(() => import("./csvview").then((m) => ({ default: m.CSVView })));
const CodeEditPreview = lazy(() => import("./preview-edit").then((m) => ({ default: m.CodeEditPreview })));
const MarkdownPreview = lazy(() => import("./preview-markdown").then((m) => ({ default: m.MarkdownPreview })));
const StreamingPreview = lazy(() => import("./preview-streaming").then((m) => ({ default: m.StreamingPreview })));

export type SpecializedViewProps = {
    model: PreviewModel;
    parentRef: React.RefObject<HTMLDivElement>;
};

function UnsupportedFilePreview({ model }: SpecializedViewProps) {
    const t = useUiText();
    const env = useTermoveEnv<PreviewEnv>();
    const fileInfo = useAtomValue(model.statFile);
    const conn = useAtomValue(model.connectionImmediate);
    const specialized = useAtomValue(model.specializedView);
    const setErrorMsg = useSetAtom(model.errorMsgAtom);
    const [notice, setNotice] = useState("");

    if (!fileInfo) {
        return null;
    }

    const reason = specialized?.unsupportedReason;
    let reasonText = t(
        "This binary or archive file cannot be previewed inline. Download it locally or pass its path to your terminal.",
        "此二进制或归档文件不支持直接在线文本预览，可下载到本地或将路径插入终端。"
    );
    if (reason === "too_large") {
        reasonText = t(
            "This file exceeds the 10 MB inline preview limit to keep memory usage low. Download it locally to inspect the full file.",
            "此文件超过 10 MB 在线预览上限，已跳过全量加载以保护内存，可下载到本地查看完整内容。"
        );
    } else if (reason === "csv_too_large") {
        reasonText = t(
            "This CSV file exceeds the 1 MB table preview limit. Download it locally or inspect it from the terminal.",
            "此 CSV 文件超过 1 MB 表格预览上限，可下载到本地或在终端中处理。"
        );
    }

    const nativePath = toNativeRemotePath(fileInfo.path, fileInfo.remoteplatform, fileInfo.homedir);

    return (
        <div className="flex h-full w-full items-center justify-center overflow-auto p-6">
            <div className="flex w-full max-w-md flex-col gap-3 rounded-lg border border-white/15 bg-white/[0.03] p-5 text-primary">
                <div className="flex items-start gap-3">
                    <i className="fa-solid fa-file-zipper mt-1 text-xl text-accent" />
                    <div className="min-w-0 flex-1">
                        <div className="break-all text-sm font-semibold">{fileInfo.name || fileInfo.path}</div>
                        <div className="mt-1 break-all font-mono text-xs text-secondary">{nativePath}</div>
                    </div>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary">
                    <span>
                        {t("Size:", "大小：")} {getBestUnit(fileInfo.size ?? 0)}
                    </span>
                    {fileInfo.modtime ? (
                        <span>
                            {t("Modified:", "修改时间：")} {getLastModifiedTime(fileInfo.modtime)}
                        </span>
                    ) : null}
                    {fileInfo.mimetype ? (
                        <span>
                            {t("Type:", "类型：")} {fileInfo.mimetype}
                        </span>
                    ) : null}
                </div>
                <p className="text-xs leading-relaxed text-secondary">{reasonText}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                    {conn ? (
                        <button
                            type="button"
                            className="cursor-pointer rounded bg-accent/85 px-3 py-1.5 text-xs font-medium text-primary hover:bg-accent"
                            onClick={() =>
                                fireAndForget(async () => {
                                    const remoteUri = formatRemoteUri(fileInfo.path, conn);
                                    await FileTransferModel.getInstance().startDownloadFile({
                                        tabId: model.tabModel?.tabId,
                                        rpc: env.rpc,
                                        electron: env.electron,
                                        sourcePath: remoteUri,
                                        fileInfo,
                                        onComplete: () =>
                                            setNotice(t("Download completed.", "下载已完成。")),
                                        onError: (err) =>
                                            setErrorMsg({
                                                status: uiText("Download Failed", "下载失败"),
                                                text: localizeTransferError(err.message, isUiChinese()),
                                                level: "error",
                                            }),
                                    });
                                })
                            }
                        >
                            <i className="fa-solid fa-download mr-1.5" />
                            {t("Download File", "下载到本地")}
                        </button>
                    ) : (
                        <button
                            type="button"
                            className="cursor-pointer rounded bg-accent/85 px-3 py-1.5 text-xs font-medium text-primary hover:bg-accent"
                            onClick={() => env.electron.openNativePath(fileInfo.path)}
                        >
                            <i className="fa-solid fa-up-right-from-square mr-1.5" />
                            {t("Open Externally", "用系统默认应用打开")}
                        </button>
                    )}
                    <button
                        type="button"
                        className="cursor-pointer rounded border border-white/20 px-3 py-1.5 text-xs text-primary hover:bg-white/10"
                        onClick={() =>
                            fireAndForget(async () => {
                                const copied = await copyFileInfoNativePath(fileInfo);
                                if (copied) {
                                    setNotice(t(`Copied: ${copied}`, `已复制：${copied}`));
                                }
                            })
                        }
                    >
                        {conn ? t("Copy Remote Path", "复制远端路径") : t("Copy Full Path", "复制完整路径")}
                    </button>
                    <button
                        type="button"
                        className="cursor-pointer rounded border border-white/20 px-3 py-1.5 text-xs text-primary hover:bg-white/10"
                        onClick={() =>
                            fireAndForget(async () => {
                                const res = await insertFilePathIntoActiveTabTerminal(conn, fileInfo);
                                if (res.inserted) {
                                    setNotice(t("Inserted into active terminal.", "已插入到当前终端。"));
                                } else if (res.nativePath) {
                                    setNotice(
                                        t(
                                            "No terminal open in this tab; path copied.",
                                            "当前标签页未打开终端，已复制路径。"
                                        )
                                    );
                                }
                            })
                        }
                    >
                        {t("Insert into Terminal", "插入路径到当前终端")}
                    </button>
                </div>
                {notice ? <div className="text-xs text-accent">{notice}</div> : null}
            </div>
        </div>
    );
}

const SpecializedViewMap: { [view: string]: React.ComponentType<SpecializedViewProps> } = {
    streaming: StreamingPreview,
    markdown: MarkdownPreview,
    codeedit: CodeEditPreview,
    csv: CSVViewPreview,
    directory: DirectoryPreview,
    unsupported: UnsupportedFilePreview,
};

function canPreview(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return mimeType.startsWith("text/markdown") || mimeType.startsWith("text/csv");
}

function CSVViewPreview({ model, parentRef }: SpecializedViewProps) {
    const fileContent = useAtomValue(model.fileContent);
    const fileName = useAtomValue(model.statFilePath);
    return <CSVView parentRef={parentRef} readonly={true} content={fileContent} filename={fileName} />;
}

const SpecializedView = memo(({ parentRef, model }: SpecializedViewProps) => {
    const t = useUiText();
    const specializedView = useAtomValue(model.specializedView);
    const mimeType = useAtomValue(model.fileMimeType);
    const setCanPreview = useSetAtom(model.canPreview);
    const path = useAtomValue(model.statFilePath);

    useEffect(() => {
        setCanPreview(canPreview(mimeType));
    }, [mimeType, setCanPreview]);

    if (specializedView.errorStr != null) {
        return <CenteredDiv>{specializedView.errorStr}</CenteredDiv>;
    }
    const SpecializedViewComponent = SpecializedViewMap[specializedView.specializedView];
    if (!SpecializedViewComponent) {
        return (
            <CenteredDiv>
                {t(
                    `Invalid Specialized View Component (${specializedView.specializedView})`,
                    `无效的专用视图组件 (${specializedView.specializedView})`
                )}
            </CenteredDiv>
        );
    }
    return (
        <Suspense fallback={<CenteredDiv>{t("Loading...", "加载中...")}</CenteredDiv>}>
            <SpecializedViewComponent key={path} model={model} parentRef={parentRef} />
        </Suspense>
    );
});

const fetchSuggestions = async (
    env: PreviewEnv,
    model: PreviewModel,
    query: string,
    reqContext: SuggestionRequestContext
): Promise<FetchSuggestionsResponse> => {
    const conn = await globalStore.get(model.connection);
    const connStatus = globalStore.get(model.connStatus);
    const useRemoteWsh = !isBlank(conn) && Boolean(connStatus?.wshenabled);

    if (!isBlank(conn) && !useRemoteWsh) {
        if (reqContext?.dispose) {
            return null;
        }
        const fileInfo = await globalStore.get(model.statFile);
        if (fileInfo == null) {
            return null;
        }
        const baseDir = fileInfo.isdir ? fileInfo.path : fileInfo.dir;
        const remoteUri = formatRemoteUri(baseDir, conn);
        const entries: FileInfo[] = [];
        for await (const chunk of env.rpc.FileListStreamCommand(TabRpcClient, { path: remoteUri }, null)) {
            if (chunk?.fileinfo) {
                entries.push(...chunk.fileinfo);
            }
        }
        const q = (query ?? "").trim().toLowerCase();
        const suggestions: SuggestionType[] = entries
            .filter((entry) => !q || entry.name?.toLowerCase().includes(q))
            .slice(0, 50)
            .map((entry) => ({
                type: "file",
                suggestionid: entry.path,
                display: entry.isdir ? `${entry.name}/` : entry.name,
                "file:path": entry.path,
                "file:name": entry.name,
                "file:mimetype": entry.isdir ? "directory" : entry.mimetype,
            }));
        return {
            reqnum: reqContext?.reqnum ?? 0,
            suggestions,
        };
    }

    let route = makeConnRoute(conn);
    if (isBlank(conn)) {
        route = null;
    }
    if (reqContext?.dispose) {
        env.rpc.DisposeSuggestionsCommand(TabRpcClient, reqContext.widgetid, { noresponse: true, route: route });
        return null;
    }
    const fileInfo = await globalStore.get(model.statFile);
    if (fileInfo == null) {
        return null;
    }
    const sdata = {
        suggestiontype: "file",
        "file:cwd": fileInfo.path,
        query: query,
        widgetid: reqContext.widgetid,
        reqnum: reqContext.reqnum,
        "file:connection": conn,
    };
    return await env.rpc.FetchSuggestionsCommand(TabRpcClient, sdata, {
        route: route,
    });
};

function PreviewView({
    blockRef,
    contentRef,
    model,
}: {
    blockId: string;
    blockRef: React.RefObject<HTMLDivElement>;
    contentRef: React.RefObject<HTMLDivElement>;
    model: PreviewModel;
}) {
    const t = useUiText();
    const env = useTermoveEnv<PreviewEnv>();
    const connStatus = useAtomValue(model.connStatus);
    const [errorMsg, setErrorMsg] = useAtom(model.errorMsgAtom);
    const connection = useAtomValue(model.connectionImmediate);
    const fileInfo = useAtomValue(model.statFile);

    useEffect(() => {
        if (!fileInfo) {
            return;
        }
        setErrorMsg(null);
    }, [connection, fileInfo?.path]);

    if (connStatus?.status != "connected") {
        return null;
    }
    const handleSelect = (s: SuggestionType, queryStr: string): boolean => {
        if (s == null) {
            if (isBlank(queryStr)) {
                globalStore.set(model.openFileModal, false);
                return true;
            }
            model.handleOpenFile(queryStr);
            return true;
        }
        model.handleOpenFile(s["file:path"]);
        return true;
    };
    const handleTab = (s: SuggestionType): string => {
        if (s["file:mimetype"] == "directory") {
            return s["file:name"] + "/";
        } else {
            return s["file:name"];
        }
    };
    const fetchSuggestionsFn = async (query, ctx) => {
        return await fetchSuggestions(env, model, query, ctx);
    };

    return (
        <>
            <div
                key="fullpreview"
                className="relative flex h-full min-h-0 w-full flex-col overflow-hidden scrollbar-hide-until-hover"
            >
                {errorMsg && <ErrorOverlay errorMsg={errorMsg} resetOverlay={() => setErrorMsg(null)} />}
                <div ref={contentRef} className="min-h-0 flex-grow overflow-hidden">
                    <SpecializedView parentRef={contentRef} model={model} />
                </div>
            </div>
            <BlockHeaderSuggestionControl
                blockRef={blockRef}
                openAtom={model.openFileModal}
                onClose={() => model.updateOpenFileModalAndError(false)}
                onSelect={handleSelect}
                onTab={handleTab}
                fetchSuggestions={fetchSuggestionsFn}
                placeholderText={t("Open File…", "跳转到文件或路径…")}
            />
        </>
    );
}

export { PreviewView };
