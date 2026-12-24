// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { bumpFilesRefreshVersion, filesRefreshVersionAtom } from "@/app/store/files-refresh";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { BlockNodeModel } from "@/app/block/blocktypes";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import type { TabModel } from "@/app/store/tab-model";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getOverrideConfigAtom, refocusNode } from "@/store/global";
import * as WOS from "@/store/wos";
import { goHistory, goHistoryBack, goHistoryForward } from "@/util/historyutil";
import { adaptFromReactOrNativeKeyEvent, checkKeyPressed } from "@/util/keyutil";
import { addOpenMenuItems, copyFileInfoNativePath, insertFilePathIntoActiveTabTerminal } from "@/util/previewutil";
import { base64ToArrayBuffer, base64ToString, fireAndForget, isBlank, jotaiLoadableValue, stringToBase64 } from "@/util/util";
import { formatRemoteUri } from "@/util/waveutil";
import clsx from "clsx";
import { Atom, atom, Getter, PrimitiveAtom, WritableAtom } from "jotai";
import { loadable } from "jotai/utils";
import type * as MonacoTypes from "monaco-editor";
import { createRef, lazy } from "react";
import { makeDirectoryDefaultMenuItems } from "./preview-directory-utils";

const PreviewView = lazy(() =>
    import("./preview").then((m) => ({ default: m.PreviewView }))
) as unknown as ViewComponent;
import {
    didDragPreviewPathInput,
    formatPreviewHeaderPath,
    shouldSelectPreviewPathInputOnMouseUp,
} from "./preview-header-utils";
import type { PreviewEnv } from "./previewenv";

// TODO drive this using config
const BOOKMARKS: { label: string; labelZh: string; path: string }[] = [
    { label: "Home", labelZh: "主目录", path: "~" },
    { label: "Desktop", labelZh: "桌面", path: "~/Desktop" },
    { label: "Downloads", labelZh: "下载", path: "~/Downloads" },
    { label: "Documents", labelZh: "文档", path: "~/Documents" },
    { label: "Root", labelZh: "根目录", path: "/" },
];

const MaxFileSize = 1024 * 1024 * 10; // 10MB
const MaxCSVSize = 1024 * 1024 * 1; // 1MB

const textApplicationMimetypes = [
    "application/sql",
    "application/x-php",
    "application/x-pem-file",
    "application/x-httpd-php",
    "application/liquid",
    "application/graphql",
    "application/javascript",
    "application/typescript",
    "application/x-javascript",
    "application/x-typescript",
    "application/dart",
    "application/vnd.dart",
    "application/x-ruby",
    "application/sql",
    "application/wasm",
    "application/x-latex",
    "application/x-sh",
    "application/x-python",
    "application/x-awk",
];

function isTextFile(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return (
        mimeType.startsWith("text/") ||
        textApplicationMimetypes.includes(mimeType) ||
        (mimeType.startsWith("application/") &&
            (mimeType.includes("json") || mimeType.includes("yaml") || mimeType.includes("toml"))) ||
        mimeType.includes("xml")
    );
}

function isStreamingType(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return (
        mimeType.startsWith("application/pdf") ||
        mimeType.startsWith("video/") ||
        mimeType.startsWith("audio/") ||
        mimeType.startsWith("image/")
    );
}

function isMarkdownLike(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return mimeType.startsWith("text/markdown") || mimeType.startsWith("text/mdx");
}

function iconForFile(mimeType: string): string {
    if (mimeType == null) {
        mimeType = "unknown";
    }
    if (mimeType == "application/pdf") {
        return "file-pdf";
    } else if (mimeType.startsWith("image/")) {
        return "image";
    } else if (mimeType.startsWith("video/")) {
        return "film";
    } else if (mimeType.startsWith("audio/")) {
        return "headphones";
    } else if (isMarkdownLike(mimeType)) {
        return "file-lines";
    } else if (mimeType == "text/csv") {
        return "file-csv";
    } else if (
        mimeType.startsWith("text/") ||
        mimeType == "application/sql" ||
        (mimeType.startsWith("application/") &&
            (mimeType.includes("json") || mimeType.includes("yaml") || mimeType.includes("toml")))
    ) {
        return "file-code";
    } else {
        return "file";
    }
}

export class PreviewModel implements ViewModel {
    viewType: string;
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    noPadding?: Atom<boolean>;
    blockAtom: Atom<Block>;
    viewIcon: Atom<string | IconButtonDecl>;
    viewName: Atom<string>;
    viewText: Atom<HeaderElem[]>;
    preIconButton: Atom<IconButtonDecl>;
    endIconButtons: Atom<IconButtonDecl[]>;
    hideViewName: Atom<boolean>;
    pathInputRef: React.RefObject<HTMLInputElement>;
    pathInputPointerDownRef: React.RefObject<boolean>;
    pathInputPointerDownPointRef: React.RefObject<Point>;
    pathInputFocusedOnPointerDownRef: React.RefObject<boolean>;
    pathInputValue: PrimitiveAtom<string>;
    pathInputFocused: PrimitiveAtom<boolean>;
    editMode: Atom<boolean>;
    canPreview: PrimitiveAtom<boolean>;
    specializedView: Atom<Promise<{ specializedView?: string; errorStr?: string; unsupportedReason?: string }>>;
    loadableSpecializedView: Atom<Loadable<{ specializedView?: string; errorStr?: string; unsupportedReason?: string }>>;
    manageConnection: Atom<boolean>;
    connStatus: Atom<ConnStatus>;
    filterOutNowsh?: Atom<boolean>;

    metaFilePath: Atom<string>;
    statFilePath: Atom<Promise<string>>;
    loadableFileInfo: Atom<Loadable<FileInfo>>;
    connection: Atom<Promise<string>>;
    connectionImmediate: Atom<string>;
    statFile: Atom<Promise<FileInfo>>;
    fullFile: Atom<Promise<FileData>>;
    fileMimeType: Atom<Promise<string>>;
    fileMimeTypeLoadable: Atom<Loadable<string>>;
    fileContentSaved: PrimitiveAtom<string | null>;
    editBaselineUri: string | null = null;
    editBase64: string | null = null;
    editStartedMissing = false;
    private savePending = false;
    private rawNewFileContent: PrimitiveAtom<string | null>;
    private rtInfoLoaded = false;
    private rtInfoPromise: Promise<ObjRTInfo | null> | null = null;
    private cachedRTInfo: ObjRTInfo | null = null;
    fileContent: WritableAtom<Promise<string>, [string], void>;
    newFileContent: PrimitiveAtom<string | null>;
    connectionError: PrimitiveAtom<string>;
    errorMsgAtom: PrimitiveAtom<ErrorMsg>;

    openFileModal: PrimitiveAtom<boolean>;
    openFileModalDelay: PrimitiveAtom<boolean>;
    openFileError: PrimitiveAtom<string>;
    openFileModalGiveFocusRef: React.RefObject<() => boolean>;

    markdownShowToc: PrimitiveAtom<boolean>;

    monacoRef: React.RefObject<MonacoTypes.editor.IStandaloneCodeEditor>;

    showHiddenFiles: PrimitiveAtom<boolean>;
    followTerminalMode: Atom<string>;
    refreshVersion: PrimitiveAtom<number>;
    directorySearchActive: PrimitiveAtom<boolean>;
    refreshCallback: () => void;
    directoryKeyDownHandler: (waveEvent: TermoveKeyboardEvent) => boolean;
    codeEditKeyDownHandler: (waveEvent: TermoveKeyboardEvent) => boolean;
    env: PreviewEnv;

    constructor({ blockId, nodeModel, tabModel, waveEnv }: ViewModelInitType) {
        this.viewType = "preview";
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.env = waveEnv;
        const showHiddenFiles = globalStore.get(this.env.getSettingsKeyAtom("preview:showhiddenfiles")) ?? true;
        this.showHiddenFiles = atom<boolean>(showHiddenFiles);
        this.refreshVersion = atom(0);
        this.directorySearchActive = atom(false);
        this.pathInputRef = createRef();
        this.pathInputPointerDownRef = { current: false };
        this.pathInputPointerDownPointRef = { current: null };
        this.pathInputFocusedOnPointerDownRef = { current: false };
        this.pathInputValue = atom("");
        this.pathInputFocused = atom(false);
        this.openFileModal = atom(false);
        this.openFileModalDelay = atom(false);
        this.openFileError = atom(null) as PrimitiveAtom<string>;
        this.openFileModalGiveFocusRef = createRef();
        this.manageConnection = atom(true);
        this.blockAtom = this.env.wos.getTermoveObjectAtom<Block>(`block:${blockId}`);
        this.followTerminalMode = atom<string>((get) => {
            const val = get(this.blockAtom)?.meta?.["preview:followtermblockid"];
            return typeof val === "string" ? val : "";
        });
        this.markdownShowToc = atom(false);
        this.filterOutNowsh = atom(false);
        this.monacoRef = createRef();
        this.connectionError = atom("");
        this.errorMsgAtom = atom(null) as PrimitiveAtom<ErrorMsg | null>;
        this.viewIcon = atom((get) => {
            const blockData = get(this.blockAtom);
            if (blockData?.meta?.icon) {
                return blockData.meta.icon;
            }
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return null;
            }
            const mimeTypeLoadable = get(this.fileMimeTypeLoadable);
            const mimeType = jotaiLoadableValue(mimeTypeLoadable, "");
            if (mimeType == "directory") {
                return {
                    elemtype: "iconbutton",
                    icon: "folder-open",
                    longClick: (e: React.MouseEvent<any>) => {
                        const menuItems: ContextMenuItem[] = BOOKMARKS.map((bookmark) => ({
                            label: uiText(
                                `Go to ${bookmark.label} (${bookmark.path})`,
                                `跳转到${bookmark.labelZh} (${bookmark.path})`
                            ),
                            click: () => this.goHistory(bookmark.path),
                        }));
                        ContextMenuModel.getInstance().showContextMenu(menuItems, e);
                    },
                };
            }
            return iconForFile(mimeType);
        });
        this.editMode = atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.edit ?? false;
        });
        this.viewName = atom((get) => uiTextForGetter(get, "Preview", "文件预览"));
        this.hideViewName = atom(true);
        this.viewText = atom((get) => {
            let headerPath = get(this.metaFilePath);
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return [
                    {
                        elemtype: "text",
                        text: headerPath,
                        className: "preview-filename",
                    },
                ];
            }
            const loadableSV = get(this.loadableSpecializedView);
            const isCeView = loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit";
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const pathInputFocused = get(this.pathInputFocused);
            // Directory views already render a single-row breadcrumb toolbar below the header.
            // Keep the header single-row unless the user explicitly activates raw path editing.
            if (mimeType == "directory" && !pathInputFocused) {
                const followMode = get(this.followTerminalMode);
                const elems: HeaderElem[] = [
                    {
                        elemtype: "text",
                        text: uiTextForGetter(get, "Files", "文件"),
                        className: "font-semibold text-primary",
                    },
                ];
                if (followMode) {
                    elems.push({
                        elemtype: "text",
                        text: uiTextForGetter(get, "Following terminal", "跟随终端目录"),
                        className: "text-[11px] text-accent ml-1",
                    });
                }
                return [{ elemtype: "div", children: elems }] as HeaderElem[];
            }
            const loadableFileInfo = get(this.loadableFileInfo);
            let fileInfo: FileInfo = null;
            if (loadableFileInfo.state == "hasData") {
                fileInfo = loadableFileInfo.data;
            }
            headerPath = formatPreviewHeaderPath(headerPath, fileInfo);
            const pathInputValue = pathInputFocused ? get(this.pathInputValue) : headerPath;
            const pathControlChildren: HeaderElem[] = [
                {
                    elemtype: "input",
                    value: pathInputValue,
                    ref: this.pathInputRef,
                    className: "preview-filename",
                    onChange: this.handlePathInputChange.bind(this),
                    onKeyDown: this.handlePathInputKeyDown.bind(this),
                    onFocus: this.handlePathInputFocus.bind(this),
                    onBlur: this.handlePathInputBlur.bind(this),
                    onMouseDown: this.handlePathInputPointerDown.bind(this),
                    onMouseUp: this.handlePathInputMouseUp.bind(this),
                    onPointerDown: this.handlePathInputPointerDown.bind(this),
                    onPointerUp: this.handlePathInputPointerEnd.bind(this),
                    onPointerCancel: this.handlePathInputPointerEnd.bind(this),
                },
            ];
            const viewTextChildren = pathControlChildren;
            let saveClassName = "grey";
            if (get(this.newFileContent) !== null) {
                saveClassName = "green";
            }
            if (isCeView) {
                const fileInfo = globalStore.get(this.loadableFileInfo);
                if (fileInfo.state != "hasData") {
                    viewTextChildren.push({
                        elemtype: "textbutton",
                        text: uiTextForGetter(get, "Loading…", "加载中…"),
                        className: clsx(`grey rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]`),
                        onClick: () => {},
                    });
                } else if (fileInfo.data.readonly) {
                    viewTextChildren.push({
                        elemtype: "textbutton",
                        text: uiTextForGetter(get, "Read Only", "只读"),
                        className: clsx(`yellow rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]`),
                        onClick: () => {},
                    });
                } else {
                    viewTextChildren.push({
                        elemtype: "textbutton",
                        text: uiTextForGetter(get, "Save", "保存"),
                        className: clsx(`${saveClassName} rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]`),
                        onClick: () => fireAndForget(this.handleFileSave.bind(this)),
                    });
                }
                if (get(this.canPreview)) {
                    viewTextChildren.push({
                        elemtype: "textbutton",
                        text: uiTextForGetter(get, "Preview", "预览"),
                        className: "grey rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]",
                        onClick: () => fireAndForget(() => this.setEditMode(false)),
                    });
                }
            } else if (get(this.canPreview)) {
                viewTextChildren.push({
                    elemtype: "textbutton",
                    text: uiTextForGetter(get, "Edit", "编辑"),
                    className: "grey rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]",
                    onClick: () => fireAndForget(() => this.setEditMode(true)),
                });
            }
            return [{ elemtype: "div", children: viewTextChildren }] as HeaderElem[];
        });
        this.preIconButton = atom((get) => {
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return null;
            }
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const metaPath = get(this.metaFilePath);
            if (mimeType == "directory" && metaPath == "/") {
                return null;
            }
            return {
                elemtype: "iconbutton",
                icon: "chevron-left",
                title: uiText("Parent directory", "返回上级目录"),
                click: this.goParentDirectory.bind(this),
            };
        });
        this.endIconButtons = atom((get) => {
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return null;
            }
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const loadableSV = get(this.loadableSpecializedView);
            const isCeView = loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit";
            if (mimeType == "directory") {
                const followMode = get(this.followTerminalMode);
                return [
                    {
                        elemtype: "iconbutton",
                        icon: followMode ? "link" : "link-slash",
                        iconColor: followMode ? "var(--accent-color)" : undefined,
                        title: followMode
                            ? uiTextForGetter(
                                  get,
                                  "Following active terminal directory (click to pin)",
                                  "正在跟随当前终端目录（点击固定当前目录）"
                              )
                            : uiTextForGetter(
                                  get,
                                  "Follow active terminal directory",
                                  "跟随当前终端目录（随终端 cd 自动切换）"
                              ),
                        click: () => {
                            const nextFollow = followMode ? "" : "auto";
                            fireAndForget(() =>
                                this.env.rpc.SetMetaCommand(TabRpcClient, {
                                    oref: WOS.makeORef("block", this.blockId),
                                    meta: { "preview:followtermblockid": nextFollow },
                                })
                            );
                        },
                    },
                    {
                        elemtype: "iconbutton",
                        icon: "arrows-rotate",
                        title: uiTextForGetter(get, "Refresh", "刷新"),
                        click: () => this.refreshCallback?.(),
                    },
                ] as IconButtonDecl[];
            } else if (!isCeView && isMarkdownLike(mimeType)) {
                return [
                    {
                        elemtype: "iconbutton",
                        icon: "book",
                        title: uiTextForGetter(get, "Table of Contents", "目录大纲"),
                        click: () => this.markdownShowTocToggle(),
                    },
                    {
                        elemtype: "iconbutton",
                        icon: "arrows-rotate",
                        title: uiTextForGetter(get, "Refresh", "刷新"),
                        click: () => this.refreshCallback?.(),
                    },
                ] as IconButtonDecl[];
            } else if (!isCeView && mimeType) {
                return [
                    {
                        elemtype: "iconbutton",
                        icon: "arrows-rotate",
                        title: uiTextForGetter(get, "Refresh", "刷新"),
                        click: () => this.refreshCallback?.(),
                    },
                ] as IconButtonDecl[];
            }
            return null;
        });
        this.metaFilePath = atom<string>((get) => {
            const file = get(this.blockAtom)?.meta?.file;
            if (isBlank(file)) {
                return "~";
            }
            return file;
        });
        this.statFilePath = atom<Promise<string>>(async (get) => {
            const fileInfo = await get(this.statFile);
            return fileInfo?.path;
        });
        this.connection = atom<Promise<string>>(async (get) => {
            const connName = get(this.blockAtom)?.meta?.connection;
            try {
                await this.env.rpc.ConnEnsureCommand(TabRpcClient, { connname: connName }, { timeout: 60000 });
                globalStore.set(this.connectionError, "");
            } catch (e) {
                globalStore.set(this.connectionError, e as string);
            }
            return connName;
        });
        this.connectionImmediate = atom<string>((get) => {
            return get(this.blockAtom)?.meta?.connection;
        });
        this.statFile = atom<Promise<FileInfo>>(async (get) => {
            get(this.refreshVersion);
            if (get(this.fileContentSaved) === null && get(this.newFileContent) === null) {
                get(filesRefreshVersionAtom);
            }
            const fileName = get(this.metaFilePath);
            const path = await this.formatRemoteUri(fileName, get);
            if (fileName == null) {
                return null;
            }
            await this.ensureDraftRestored(path, fileName);
            try {
                const statFile = await this.env.rpc.FileInfoCommand(TabRpcClient, {
                    info: {
                        path,
                    },
                });
                if (this.editBaselineUri !== null && this.editBaselineUri !== path) {
                    this.resetEditBaselineOnly();
                }
                if (statFile?.notfound) {
                    this.ensureEditBaseline(path, "", true);
                }
                return statFile;
            } catch (e) {
                const errorStatus: ErrorMsg = {
                    status: uiText("File Read Failed", "读取文件失败"),
                    text: `${e}`,
                };
                globalStore.set(this.errorMsgAtom, errorStatus);
            }
        });
        this.fileMimeType = atom<Promise<string>>(async (get) => {
            const fileInfo = await get(this.statFile);
            return fileInfo?.mimetype;
        });
        this.fileMimeTypeLoadable = loadable(this.fileMimeType);
        this.rawNewFileContent = atom(null) as PrimitiveAtom<string | null>;
        this.newFileContent = atom(
            (get) => get(this.rawNewFileContent),
            (_get, set, next: string | null) => {
                set(this.rawNewFileContent, next);
                this.persistDraftRTInfo(next);
            }
        ) as unknown as PrimitiveAtom<string | null>;
        this.goParentDirectory = this.goParentDirectory.bind(this);

        const fullFileAtom = atom<Promise<FileData>>(async (get) => {
            get(this.refreshVersion); // Subscribe to refreshVersion to trigger re-fetch
            if (get(this.fileContentSaved) === null && get(this.newFileContent) === null) {
                get(filesRefreshVersionAtom);
            }
            const fileName = get(this.metaFilePath);
            const path = await this.formatRemoteUri(fileName, get);
            if (fileName == null) {
                return null;
            }
            await this.ensureDraftRestored(path, fileName);
            try {
                const file = await this.env.rpc.FileReadCommand(TabRpcClient, {
                    info: {
                        path,
                    },
                });
                if (this.editBaselineUri !== null && this.editBaselineUri !== path) {
                    this.resetEditBaselineOnly();
                }
                this.ensureEditBaseline(path, file?.data64 ?? "", !!file?.info?.notfound);
                return file;
            } catch (e) {
                const errorStatus: ErrorMsg = {
                    status: uiText("File Read Failed", "读取文件失败"),
                    text: `${e}`,
                };
                globalStore.set(this.errorMsgAtom, errorStatus);
            }
        });

        this.fileContentSaved = atom(null) as PrimitiveAtom<string | null>;
        const fileContentAtom = atom(
            async (get) => {
                const fileName = get(this.metaFilePath);
                if (fileName != null && !this.rtInfoLoaded) {
                    const path = await this.formatRemoteUri(fileName, get);
                    await this.ensureDraftRestored(path, fileName);
                }
                const newContent = get(this.newFileContent);
                if (newContent != null) {
                    return newContent;
                }
                const savedContent = get(this.fileContentSaved);
                if (savedContent != null) {
                    return savedContent;
                }
                const fullFile = await get(fullFileAtom);
                return base64ToString(fullFile?.data64);
            },
            (_, set, update: string) => {
                set(this.fileContentSaved, update);
            }
        );

        this.fullFile = fullFileAtom;
        this.fileContent = fileContentAtom;

        this.specializedView = atom<Promise<{ specializedView?: string; errorStr?: string; unsupportedReason?: string }>>(async (get) => {
            return this.getSpecializedView(get);
        });
        this.loadableSpecializedView = loadable(this.specializedView);
        this.canPreview = atom(false);
        this.loadableFileInfo = loadable(this.statFile);
        this.connStatus = atom((get) => {
            const blockData = get(this.blockAtom);
            const connName = blockData?.meta?.connection;
            const connAtom = this.env.getConnStatusAtom(connName);
            return get(connAtom);
        });

        this.noPadding = atom(true);
    }

    markdownShowTocToggle() {
        globalStore.set(this.markdownShowToc, !globalStore.get(this.markdownShowToc));
    }

    get viewComponent(): ViewComponent {
        return PreviewView;
    }

    async getSpecializedView(getFn: Getter): Promise<{ specializedView?: string; errorStr?: string; unsupportedReason?: string }> {
        const mimeType = await getFn(this.fileMimeType);
        const fileInfo = await getFn(this.statFile);
        const connErr = getFn(this.connectionError);
        const editMode = getFn(this.editMode);
        const genErr = getFn(this.errorMsgAtom);

        if (!fileInfo) {
            return { errorStr: uiText(`Load Error: ${genErr?.text ?? ""}`, `读取失败：${genErr?.text ?? ""}`) };
        }
        if (connErr != "") {
            return { errorStr: uiText(`Connection Error: ${connErr}`, `连接错误：${connErr}`) };
        }
        if (fileInfo?.notfound) {
            return { specializedView: "codeedit" };
        }
        if (mimeType == "directory") {
            return { specializedView: "directory" };
        }
        if (mimeType != null && isStreamingType(mimeType)) {
            return { specializedView: "streaming" };
        }
        if (fileInfo.size > MaxFileSize) {
            return { specializedView: "unsupported", unsupportedReason: "too_large" };
        }
        if (mimeType == "text/csv" && fileInfo.size > MaxCSVSize) {
            return { specializedView: "unsupported", unsupportedReason: "csv_too_large" };
        }
        if (mimeType == "text/csv") {
            if (editMode) {
                return { specializedView: "codeedit" };
            }
            return { specializedView: "csv" };
        }
        if (mimeType != null && isMarkdownLike(mimeType)) {
            if (editMode) {
                return { specializedView: "codeedit" };
            }
            return { specializedView: "markdown" };
        }
        if ((mimeType != null && isTextFile(mimeType)) || fileInfo.size == 0) {
            return { specializedView: "codeedit" };
        }
        return { specializedView: "unsupported", unsupportedReason: "binary" };
    }

    updateOpenFileModalAndError(isOpen, errorMsg = null) {
        globalStore.set(this.openFileModal, isOpen);
        globalStore.set(this.openFileError, errorMsg);
        if (isOpen) {
            globalStore.set(this.openFileModalDelay, true);
        } else {
            const delayVal = globalStore.get(this.openFileModalDelay);
            if (delayVal) {
                setTimeout(() => {
                    globalStore.set(this.openFileModalDelay, false);
                }, 200);
            }
        }
    }

    toggleOpenFileModal() {
        const modalOpen = globalStore.get(this.openFileModal);
        const delayVal = globalStore.get(this.openFileModalDelay);
        if (!modalOpen && delayVal) {
            return;
        }
        this.updateOpenFileModalAndError(!modalOpen);
    }

    getHeaderPath(): string {
        const filePath = globalStore.get(this.metaFilePath);
        const loadableFileInfo = globalStore.get(this.loadableFileInfo);
        const fileInfo = loadableFileInfo.state == "hasData" ? loadableFileInfo.data : null;
        return formatPreviewHeaderPath(filePath, fileInfo);
    }

    handlePathInputChange(event: React.ChangeEvent<HTMLInputElement>) {
        globalStore.set(this.pathInputValue, event.target.value);
    }

    handlePathInputPointerDown(event: React.PointerEvent<HTMLInputElement> | React.MouseEvent<HTMLInputElement>) {
        if (!this.pathInputPointerDownRef.current) {
            this.pathInputFocusedOnPointerDownRef.current = document.activeElement === event.currentTarget;
            this.pathInputPointerDownPointRef.current = { x: event.clientX, y: event.clientY };
        }
        this.pathInputPointerDownRef.current = true;
    }

    handlePathInputPointerEnd() {
        this.pathInputPointerDownRef.current = false;
    }

    handlePathInputMouseUp(event: React.MouseEvent<HTMLInputElement>) {
        const pointerDragged = didDragPreviewPathInput(
            this.pathInputPointerDownPointRef.current,
            event.clientX,
            event.clientY
        );
        const shouldSelect = shouldSelectPreviewPathInputOnMouseUp(
            this.pathInputFocusedOnPointerDownRef.current,
            event.currentTarget.selectionStart,
            event.currentTarget.selectionEnd,
            pointerDragged
        );
        globalStore.set(this.pathInputFocused, true);
        globalStore.set(this.pathInputValue, event.currentTarget.value);
        if (shouldSelect) {
            event.currentTarget.select();
        }
        this.pathInputFocusedOnPointerDownRef.current = false;
        this.pathInputPointerDownPointRef.current = null;
        this.handlePathInputPointerEnd();
    }

    handlePathInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
        const waveEvent = adaptFromReactOrNativeKeyEvent(event);
        if (
            !globalStore.get(this.pathInputFocused) &&
            !checkKeyPressed(waveEvent, "Enter") &&
            !checkKeyPressed(waveEvent, "Escape")
        ) {
            globalStore.set(this.pathInputFocused, true);
            globalStore.set(this.pathInputValue, event.currentTarget.value);
        }
        if (checkKeyPressed(waveEvent, "Enter")) {
            event.preventDefault();
            event.stopPropagation();
            const nextPath = globalStore.get(this.pathInputValue);
            if (isBlank(nextPath)) {
                return;
            }
            fireAndForget(async () => {
                await this.goHistory(nextPath);
                this.pathInputRef.current?.blur();
            });
            return;
        }
        if (checkKeyPressed(waveEvent, "Escape")) {
            event.preventDefault();
            event.stopPropagation();
            globalStore.set(this.pathInputValue, this.getHeaderPath());
            this.pathInputRef.current?.blur();
            refocusNode(this.blockId);
        }
    }

    handlePathInputFocus(event: React.FocusEvent<HTMLInputElement>) {
        if (this.pathInputPointerDownRef.current) {
            return;
        }
        globalStore.set(this.pathInputFocused, true);
        globalStore.set(this.pathInputValue, event.target.value);
        event.target.select();
    }

    handlePathInputBlur() {
        this.pathInputPointerDownRef.current = false;
        this.pathInputPointerDownPointRef.current = null;
        this.pathInputFocusedOnPointerDownRef.current = false;
        globalStore.set(this.pathInputFocused, false);
        globalStore.set(this.pathInputValue, this.getHeaderPath());
    }

    private fetchInitialRTInfo(): Promise<ObjRTInfo | null> {
        if (this.rtInfoLoaded) {
            return Promise.resolve(this.cachedRTInfo);
        }
        if (typeof this.env?.rpc?.GetRTInfoCommand !== "function") {
            this.rtInfoLoaded = true;
            this.cachedRTInfo = null;
            return Promise.resolve(null);
        }
        if (this.rtInfoPromise == null) {
            this.rtInfoPromise = this.env.rpc
                .GetRTInfoCommand(TabRpcClient, { oref: WOS.makeORef("block", this.blockId) })
                .then((info) => {
                    this.cachedRTInfo = info ?? null;
                    this.rtInfoLoaded = true;
                    return this.cachedRTInfo;
                })
                .catch(() => {
                    this.cachedRTInfo = null;
                    this.rtInfoLoaded = true;
                    return null;
                });
        }
        return this.rtInfoPromise;
    }

    private async ensureDraftRestored(path: string, metaFileName: string): Promise<void> {
        if (!this.rtInfoLoaded) {
            await this.fetchInitialRTInfo();
        }
        const rt = this.cachedRTInfo;
        if (!rt || !rt["preview:drafthas"]) {
            return;
        }
        const draftUri = rt["preview:drafturi"] ?? "";
        const draftMetaFile = rt["preview:draftmetafile"] ?? "";
        if (draftUri !== path && (!metaFileName || draftMetaFile !== metaFileName)) {
            return;
        }
        this.cachedRTInfo = null;
        this.editBaselineUri = path;
        this.editBase64 = rt["preview:baselinedata64"] ?? "";
        this.editStartedMissing = !!rt["preview:baselineabsent"];
        const restoredDraft = base64ToString(rt["preview:draftdata64"] ?? "");
        globalStore.set(this.rawNewFileContent, restoredDraft);
        if (draftUri !== path) {
            this.persistDraftRTInfo(restoredDraft);
        }
    }

    private persistDraftRTInfo(draft: string | null) {
        if (typeof this.env?.rpc?.SetRTInfoCommand !== "function") {
            return;
        }
        const oref = WOS.makeORef("block", this.blockId);
        if (draft === null) {
            this.cachedRTInfo = null;
            fireAndForget(() =>
                this.env.rpc.SetRTInfoCommand(
                    TabRpcClient,
                    {
                        oref,
                        data: {
                            "preview:drafthas": false,
                            "preview:drafturi": "",
                            "preview:draftmetafile": "",
                            "preview:draftdata64": "",
                            "preview:baselinedata64": "",
                            "preview:baselineabsent": false,
                        },
                    },
                    { noresponse: true }
                )
            );
            return;
        }
        const metaFile = globalStore.get(this.metaFilePath) ?? "";
        const conn = globalStore.get(this.connectionImmediate);
        const uri = this.editBaselineUri || formatRemoteUri(metaFile, conn);
        const savedText = globalStore.get(this.fileContentSaved);
        const baseline64 =
            this.editBase64 ?? (savedText !== null ? stringToBase64(savedText) : "");
        fireAndForget(() =>
            this.env.rpc.SetRTInfoCommand(
                TabRpcClient,
                {
                    oref,
                    data: {
                        "preview:drafthas": true,
                        "preview:drafturi": uri,
                        "preview:draftmetafile": metaFile,
                        "preview:draftdata64": stringToBase64(draft),
                        "preview:baselinedata64": baseline64,
                        "preview:baselineabsent": this.editStartedMissing,
                    },
                },
                { noresponse: true }
            )
        );
    }

    private resetEditBaselineOnly() {
        this.editBaselineUri = null;
        this.editBase64 = null;
        this.editStartedMissing = false;
    }

    resetEditState() {
        this.resetEditBaselineOnly();
        globalStore.set(this.fileContentSaved, null);
        globalStore.set(this.newFileContent, null);
    }

    ensureEditBaseline(uri: string, data64: string, notfound: boolean) {
        if (!uri) {
            return;
        }
        if (this.editBaselineUri !== uri || this.editBase64 === null) {
            this.editBaselineUri = uri;
            this.editBase64 = notfound ? "" : (data64 ?? "");
            this.editStartedMissing = notfound;
            const currentDraft = globalStore.get(this.rawNewFileContent);
            if (currentDraft !== null) {
                this.persistDraftRTInfo(currentDraft);
            }
        }
    }

    hasUnsavedEdits() { return this.savePending || globalStore.get(this.newFileContent) !== null; }

    confirmDiscardChanges(): boolean {
        return !this.savePending && (globalStore.get(this.newFileContent) === null ||
            window.confirm(uiText(`Discard unsaved changes to ${globalStore.get(this.metaFilePath)}?`, `放弃对 ${globalStore.get(this.metaFilePath)} 的未保存更改？`)));
    }

    async goHistory(newPath: string) {
        let fileName = globalStore.get(this.metaFilePath);
        if (fileName == null) {
            fileName = "";
        }
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const updateMeta = goHistory("file", fileName, newPath, blockMeta);
        if (updateMeta == null || !this.confirmDiscardChanges()) {
            return;
        }
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta);

        this.resetEditState();
    }

    async goParentDirectory({ fileInfo = null }: { fileInfo?: FileInfo | null }) {
        // optional parameter needed for recursive case
        const defaultFileInfo = await globalStore.get(this.statFile);
        if (fileInfo === null) {
            fileInfo = defaultFileInfo;
        }
        if (fileInfo == null) {
            this.updateOpenFileModalAndError(false);
            return true;
        }
        try {
            this.updateOpenFileModalAndError(false);
            await this.goHistory(fileInfo.dir);
            refocusNode(this.blockId);
        } catch (e) {
            globalStore.set(this.openFileError, e.message);
            console.error("Error opening file", fileInfo.dir, e);
        }
    }

    async goHistoryBack() {
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const curPath = globalStore.get(this.metaFilePath);
        const updateMeta = goHistoryBack("file", curPath, blockMeta, true);
        if (updateMeta == null || !this.confirmDiscardChanges()) {
            return;
        }
        updateMeta.edit = false;
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta);
        this.resetEditState();
    }

    async goHistoryForward() {
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const curPath = globalStore.get(this.metaFilePath);
        const updateMeta = goHistoryForward("file", curPath, blockMeta);
        if (updateMeta == null || !this.confirmDiscardChanges()) {
            return;
        }
        updateMeta.edit = false;
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta);
        this.resetEditState();
    }

    async setEditMode(edit: boolean) {
        if (!edit && !this.confirmDiscardChanges()) return;
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, { ...blockMeta, edit });
        if (!edit) globalStore.set(this.newFileContent, null);
    }

    async handleFileSave() {
        if (this.savePending) return;
        const filePath = await globalStore.get(this.statFilePath);
        if (this.savePending || filePath == null) {
            return;
        }
        const newFileContent = globalStore.get(this.newFileContent);
        if (newFileContent == null) {
            console.log("not saving file, newFileContent is null");
            return;
        }
        this.savePending = true;
        try {
            const path = await this.formatRemoteUri(filePath, globalStore.get);
            const data64 = stringToBase64(newFileContent);
            const baseline = this.editBase64 ?? (await globalStore.get(this.fullFile))?.data64 ?? "";
            const digest = await crypto.subtle.digest("SHA-256", base64ToArrayBuffer(baseline));
            const expectedsha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
            try {
                // Compare here as well for hosts running an earlier helper.
                const stat = await this.env.rpc.FileInfoCommand(TabRpcClient, { info: { path } });
                if (!!stat.notfound !== this.editStartedMissing) throw new Error("file changed since editing began");
                if (!stat.notfound) {
                    const current = await this.env.rpc.FileReadCommand(TabRpcClient, { info: { path } });
                    if (current?.info?.notfound || (current?.data64 ?? "") !== baseline) throw new Error("file changed since editing began");
                }
                await this.env.rpc.FileWriteCommand(TabRpcClient, {
                    info: { path, opts: { expectedsha256: this.editStartedMissing ? "absent" : expectedsha256 } }, data64,
                });
            } catch (error) {
                if (!String(error).includes("file changed since editing began")) throw error;
                const cleanBasePath = filePath.replace(/(\.termove-recovery-[0-9a-zA-Z-]+)+(?=\.[^./\\]+$|$)/, "");
                const dotIdx = cleanBasePath.lastIndexOf(".");
                const slashIdx = Math.max(cleanBasePath.lastIndexOf("/"), cleanBasePath.lastIndexOf("\\"));
                const shortId = crypto.randomUUID().slice(0, 8);
                const recovery =
                    dotIdx > slashIdx + 1
                        ? `${cleanBasePath.slice(0, dotIdx)}.termove-recovery-${shortId}${cleanBasePath.slice(dotIdx)}`
                        : `${cleanBasePath}.termove-recovery-${shortId}`;
                const recoveryUri = await this.formatRemoteUri(recovery, globalStore.get);
                globalStore.set(this.errorMsgAtom, {
                    status: uiText("File Modified on Host", "远端文件已被外部修改"),
                    text: uiText(
                        "This file changed on the host after you started editing. Choose how to proceed so no work is lost:",
                        "在你开始编辑后，主机上的该文件已发生变化。请选择处理方式以避免覆盖外部改动："
                    ),
                    level: "warning",
                    buttons: [
                        {
                            text: uiText("Save Recovery Copy", "另存恢复副本"),
                            onClick: () =>
                                fireAndForget(async () => {
                                    await this.env.rpc.FileWriteCommand(TabRpcClient, {
                                        info: { path: recoveryUri, mode: 0o600, opts: { expectedsha256: "absent" } },
                                        data64,
                                    });
                                    bumpFilesRefreshVersion();
                                    globalStore.set(this.newFileContent, null);
                                    globalStore.set(this.errorMsgAtom, null);
                                    await this.goHistory(recovery);
                                }),
                        },
                        {
                            text: uiText("Reload Host Version", "保留外部版本并重新加载"),
                            onClick: () =>
                                fireAndForget(async () => {
                                    globalStore.set(this.errorMsgAtom, null);
                                    await this.handleFileRevert(true);
                                }),
                        },
                        {
                            text: uiText("Confirm Overwrite", "确认覆盖"),
                            onClick: () =>
                                fireAndForget(async () => {
                                    await this.env.rpc.FileWriteCommand(TabRpcClient, {
                                        info: { path },
                                        data64,
                                    });
                                    this.editBaselineUri = path;
                                    this.editStartedMissing = false;
                                    this.editBase64 = data64;
                                    globalStore.set(this.fileContent, newFileContent);
                                    if (globalStore.get(this.newFileContent) === newFileContent) {
                                        globalStore.set(this.newFileContent, null);
                                    }
                                    globalStore.set(this.errorMsgAtom, null);
                                    bumpFilesRefreshVersion();
                                }),
                        },
                    ],
                });
                return;
            }
            if ((await this.formatRemoteUri(await globalStore.get(this.statFilePath),globalStore.get)) !== path) {
                bumpFilesRefreshVersion();
                return;
            }
            this.editBaselineUri = path;
            this.editStartedMissing = false;
            this.editBase64 = data64;
            globalStore.set(this.fileContent, newFileContent);
            if (globalStore.get(this.newFileContent) === newFileContent) globalStore.set(this.newFileContent, null);
            bumpFilesRefreshVersion();
            console.log("saved file", filePath);
        } catch (e) {
            const errorStatus: ErrorMsg = {
                status: uiText("Save Failed", "保存失败"),
                text: `${e}`,
            };
            globalStore.set(this.errorMsgAtom, errorStatus);
        } finally {
            this.savePending = false;
        }
    }

    async handleFileRevert(skipConfirm = false) {
        if (!skipConfirm && !this.confirmDiscardChanges()) return;
        const path = await this.formatRemoteUri(await globalStore.get(this.statFilePath), globalStore.get);
        const draft = globalStore.get(this.newFileContent);
        try {
            const remote = await this.env.rpc.FileReadCommand(TabRpcClient, {info: {path}});
            if (draft !== globalStore.get(this.newFileContent) ||
                path !== await this.formatRemoteUri(await globalStore.get(this.statFilePath), globalStore.get)) return;
            const content = base64ToString(remote.data64 ?? "");
            this.editBaselineUri = path;
            this.editStartedMissing = !!remote.info?.notfound;
            this.editBase64 = remote.data64 ?? "";
            globalStore.set(this.fileContentSaved, content);
            this.monacoRef.current?.setValue(content);
            globalStore.set(this.newFileContent, null);
        } catch (error) {
            globalStore.set(this.errorMsgAtom, { status: uiText("Reload failed", "重新加载失败"), text: String(error) });
        }
    }

    async handleOpenFile(filePath: string) {
        const fileInfo = await globalStore.get(this.statFile);
        this.updateOpenFileModalAndError(false);
        if (fileInfo == null) {
            return true;
        }
        try {
            this.goHistory(filePath);
            refocusNode(this.blockId);
        } catch (e) {
            globalStore.set(this.openFileError, e.message);
            console.error("Error opening file", filePath, e);
        }
    }

    isSpecializedView(sv: string): boolean {
        const loadableSV = globalStore.get(this.loadableSpecializedView);
        return loadableSV.state == "hasData" && loadableSV.data.specializedView == sv;
    }

    getSettingsMenuItems(): ContextMenuItem[] {
        const defaultFontSize = globalStore.get(this.env.getSettingsKeyAtom("editor:fontsize")) ?? 12;
        const blockData = globalStore.get(this.blockAtom);
        const overrideFontSize = blockData?.meta?.["editor:fontsize"];
        const menuItems: ContextMenuItem[] = [];
        const finfo = jotaiLoadableValue(globalStore.get(this.loadableFileInfo), null);
        const currentConn = globalStore.get(this.connectionImmediate);
        menuItems.push({
            label: currentConn ? uiText("Copy Remote Path", "复制远端路径") : uiText("Copy Full Path", "复制完整路径"),
            click: () =>
                fireAndForget(async () => {
                    const info = finfo ?? (await globalStore.get(this.statFile));
                    if (info == null) {
                        return;
                    }
                    await copyFileInfoNativePath(info);
                }),
        });
        menuItems.push({
            label: uiText("Insert Path into Terminal", "插入路径到当前终端"),
            click: () =>
                fireAndForget(async () => {
                    const info = finfo ?? (await globalStore.get(this.statFile));
                    if (info == null) {
                        return;
                    }
                    await insertFilePathIntoActiveTabTerminal(currentConn, info);
                }),
        });
        menuItems.push({
            label: uiText("Copy File Name", "复制文件名"),
            click: () =>
                fireAndForget(async () => {
                    const fileInfo = await globalStore.get(this.statFile);
                    if (fileInfo == null || fileInfo.name == null) {
                        return;
                    }
                    await navigator.clipboard.writeText(fileInfo.name);
                }),
        });
        addOpenMenuItems(menuItems, currentConn, finfo);
        const loadableSV = globalStore.get(this.loadableSpecializedView);
        const wordWrapAtom = getOverrideConfigAtom(this.blockId, "editor:wordwrap");
        const wordWrap = globalStore.get(wordWrapAtom) ?? false;
        menuItems.push({ type: "separator" });
        if (loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit") {
            const fontSizeSubMenu: ContextMenuItem[] = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(
                (fontSize: number) => {
                    return {
                        label: fontSize.toString() + "px",
                        type: "checkbox",
                        checked: overrideFontSize == fontSize,
                        click: () => {
                            this.env.rpc.SetMetaCommand(TabRpcClient, {
                                oref: WOS.makeORef("block", this.blockId),
                                meta: { "editor:fontsize": fontSize },
                            });
                        },
                    };
                }
            );
            fontSizeSubMenu.unshift({
                label: uiText(`Default (${defaultFontSize}px)`, `默认 (${defaultFontSize}px)`),
                type: "checkbox",
                checked: overrideFontSize == null,
                click: () => {
                    this.env.rpc.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "editor:fontsize": null },
                    });
                },
            });
            menuItems.push({
                label: uiText("Editor Font Size", "编辑器字号"),
                submenu: fontSizeSubMenu,
            });
            if (globalStore.get(this.newFileContent) != null) {
                menuItems.push({ type: "separator" });
                menuItems.push({
                    label: uiText("Save File", "保存文件"),
                    click: () => fireAndForget(this.handleFileSave.bind(this)),
                });
                menuItems.push({
                    label: uiText("Revert File", "还原文件"),
                    click: () => fireAndForget(this.handleFileRevert.bind(this)),
                });
            }
            menuItems.push({ type: "separator" });
            menuItems.push({
                label: uiText("Word Wrap", "自动换行"),
                type: "checkbox",
                checked: wordWrap,
                click: () =>
                    fireAndForget(async () => {
                        const blockOref = WOS.makeORef("block", this.blockId);
                        await this.env.services.object.UpdateObjectMeta(blockOref, {
                            "editor:wordwrap": !wordWrap,
                        });
                    }),
            });
        }
        if (loadableSV.state == "hasData" && loadableSV.data.specializedView == "directory") {
            menuItems.push({ type: "separator" });
            menuItems.push({ label: uiText("Default Settings", "默认设置"), enabled: false });
            menuItems.push(...makeDirectoryDefaultMenuItems(this));
        }
        return menuItems;
    }

    giveFocus(): boolean {
        const openModalOpen = globalStore.get(this.openFileModal);
        if (openModalOpen) {
            this.openFileModalGiveFocusRef.current?.();
            return true;
        }
        if (this.monacoRef.current) {
            this.monacoRef.current.focus();
            return true;
        }
        return false;
    }

    keyDownHandler(e: TermoveKeyboardEvent): boolean {
        if (checkKeyPressed(e, "Cmd:ArrowLeft")) {
            fireAndForget(this.goHistoryBack.bind(this));
            return true;
        }
        if (checkKeyPressed(e, "Cmd:ArrowRight")) {
            fireAndForget(this.goHistoryForward.bind(this));
            return true;
        }
        if (checkKeyPressed(e, "Cmd:ArrowUp")) {
            // handle up directory
            fireAndForget(() => this.goParentDirectory({}));
            return true;
        }
        if (checkKeyPressed(e, "Cmd:o")) {
            this.toggleOpenFileModal();
            return true;
        }
        const canPreview = globalStore.get(this.canPreview);
        if (canPreview) {
            if (checkKeyPressed(e, "Cmd:e")) {
                const editMode = globalStore.get(this.editMode);
                fireAndForget(() => this.setEditMode(!editMode));
                return true;
            }
        }
        if (this.directoryKeyDownHandler) {
            const handled = this.directoryKeyDownHandler(e);
            if (handled) {
                return true;
            }
        }
        if (this.codeEditKeyDownHandler) {
            const handled = this.codeEditKeyDownHandler(e);
            if (handled) {
                return true;
            }
        }
        return false;
    }

    async formatRemoteUri(path: string, get: Getter): Promise<string> {
        return formatRemoteUri(path, await get(this.connection));
    }
}
