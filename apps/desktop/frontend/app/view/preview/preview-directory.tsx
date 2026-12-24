// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useIsTabAndDocumentVisible } from "@/app/hook/useTabVisible";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { bumpFilesRefreshVersion, filesRefreshVersionAtom } from "@/app/store/files-refresh";
import { atoms, WOS } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { isUiChinese, uiText, useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { getLayoutModelForStaticTab } from "@/layout/index";
import {
    TreeView,
    type TreeNodeData,
    type TreeSortDirection,
    type TreeSortField,
    type TreeSortSpec,
} from "@/app/treeview/treeview";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import {
    DuplicateUploadDecision,
    DuplicateUploadPromptInfo,
    FileTransferModel,
    localizeTransferError,
    UploadCompletedInfo,
} from "@/app/workspace/file-transfer";
import { checkKeyPressed, isCharacterKeyEvent } from "@/util/keyutil";
import { PLATFORM } from "@/util/platformutil";
import { addOpenMenuItems, copyFileInfoNativePath, insertFilePathIntoActiveTabTerminal } from "@/util/previewutil";
import { fireAndForget } from "@/util/util";
import { formatRemoteUri } from "@/util/waveutil";
import { offset, useDismiss, useFloating, useInteractions } from "@floating-ui/react";
import {
    Header,
    Row,
    RowData,
    Table,
    createColumnHelper,
    flexRender,
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from "@tanstack/react-table";
import clsx from "clsx";
import { PrimitiveAtom, atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { OverlayScrollbarsComponent, OverlayScrollbarsComponentRef } from "overlayscrollbars-react";
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDrag, useDrop } from "react-dnd";
import { quote as shellQuote } from "shell-quote";
import { debounce } from "throttle-debounce";
import "./directorypreview.scss";
import { EntryManagerOverlay, EntryManagerOverlayProps, EntryManagerType } from "./entry-manager";
import {
    fileInfoEntriesToTreeNodes,
    fileInfoToTreeNode,
    filterDirectoryTreeEntries,
    getDirectoryTreeSymlinkVisuals,
    getResizedDirectoryTreeColumnWidth,
    type DirectoryTreeColumnResizeBounds,
    type DirectoryTreeNodeVisuals,
} from "./preview-directory-tree";
import {
    cleanMimetype,
    getBestUnit,
    getLastModifiedTime,
    getSortIcon,
    handleFileDelete,
    handleRename,
    isIconValid,
    makeDirectoryDefaultMenuItems,
    mergeError,
    openDirectoryEntry,
    openNativePreviewForPlatform,
    overwriteError,
} from "./preview-directory-utils";
import { type PreviewModel } from "./preview-model";
import { isWindowsPathLike, toNativeRemotePath } from "./preview-path-utils";
import type { PreviewEnv } from "./previewenv";

const DirectoryTreeMaxEntries = 500;

export function normalizeFollowHostConn(conn?: string | null): string {
    const trimmed = (conn ?? "").trim();
    if (!trimmed || trimmed === "local" || trimmed.startsWith("local:")) {
        return "local";
    }
    return trimmed;
}

export function resolveFollowedTerminalBlockId(params: {
    followTerminalMode: string;
    blockIds: string[];
    focusedBlockId: string | null | undefined;
    lastFocusedTermBlockId: string | null | undefined;
    previewConn?: string | null;
    getBlock: (blockId: string) => { meta?: Record<string, any> } | null | undefined;
}): { targetBlockId: string | null; nextLastFocusedTermBlockId: string | null } {
    const { followTerminalMode, blockIds, focusedBlockId, lastFocusedTermBlockId, previewConn, getBlock } = params;
    const expectedHost = normalizeFollowHostConn(previewConn);
    const isSameHostTerm = (id: string | null | undefined): boolean => {
        if (!id || !blockIds.includes(id)) return false;
        const blk = getBlock(id);
        if (blk?.meta?.view !== "term") return false;
        return normalizeFollowHostConn(blk.meta?.connection) === expectedHost;
    };

    // Track the most recently focused same-host terminal; preserve it when focus moves to non-terminal panes (e.g. Files).
    let nextLast = isSameHostTerm(lastFocusedTermBlockId) ? lastFocusedTermBlockId! : null;
    if (isSameHostTerm(focusedBlockId)) {
        nextLast = focusedBlockId!;
    }

    if (followTerminalMode !== "auto") {
        if (isSameHostTerm(followTerminalMode)) {
            return { targetBlockId: followTerminalMode, nextLastFocusedTermBlockId: nextLast };
        }
        return { targetBlockId: null, nextLastFocusedTermBlockId: nextLast };
    }

    if (nextLast) {
        return { targetBlockId: nextLast, nextLastFocusedTermBlockId: nextLast };
    }

    for (const id of blockIds) {
        if (isSameHostTerm(id)) {
            return { targetBlockId: id, nextLastFocusedTermBlockId: id };
        }
    }
    return { targetBlockId: null, nextLastFocusedTermBlockId: null };
}

const DirectoryTreeSortColumns: { field: TreeSortField; label: string }[] = [
    { field: "modified", label: "Modified" },
    { field: "size", label: "Size" },
];

type DirectoryTreeResizableColumn = "name" | "modified" | "size";
type DirectoryTreeResizeHandleColumn = DirectoryTreeResizableColumn;
type DirectoryTreeColumnWidths = Partial<Record<DirectoryTreeResizableColumn, number>>;

const DirectoryTreeColumnResizeBoundsByColumn: Record<DirectoryTreeResizableColumn, DirectoryTreeColumnResizeBounds> = {
    name: { min: 120, max: 1600 },
    modified: { min: 92, max: 600 },
    size: { min: 48, max: 240 },
};

function hasNativeFiles(dataTransfer: DataTransfer): boolean {
    return Array.from(dataTransfer?.types ?? []).includes("Files");
}

function normalizeTreeIconName(icon: string): string {
    if (!isIconValid(icon)) {
        return null;
    }
    const iconParts = icon.trim().split(/\s+/);
    const iconName = iconParts.find((part) => !part.startsWith("fa-"));
    if (iconName == null) {
        return null;
    }
    if (iconParts.includes("fa-brands")) {
        return `brands@${iconName}`;
    }
    if (iconParts.includes("fa-regular")) {
        return `regular@${iconName}`;
    }
    return iconName;
}

function getFallbackTreeIconColor(fileInfo: FileInfo): string {
    const mimeType = fileInfo.isdir ? "directory" : (fileInfo.mimetype ?? "");
    if (mimeType === "directory") {
        return "var(--term-bright-blue)";
    }
    if (mimeType.startsWith("image/")) {
        return "var(--term-bright-green)";
    }
    if (mimeType.startsWith("video/")) {
        return "var(--term-bright-magenta)";
    }
    if (mimeType.startsWith("audio/")) {
        return "var(--term-bright-cyan)";
    }
    if (mimeType === "application/pdf") {
        return "var(--term-bright-red)";
    }
    if (mimeType.includes("json") || mimeType.includes("yaml") || mimeType.includes("toml")) {
        return "var(--term-yellow)";
    }
    if (mimeType.startsWith("text/markdown") || mimeType.startsWith("text/mdx")) {
        return "var(--term-bright-cyan)";
    }
    if (mimeType.startsWith("text/") || mimeType.includes("javascript") || mimeType.includes("typescript")) {
        return "var(--term-green)";
    }
    return "var(--term-gray)";
}

function getDirectoryTreeNodeVisuals(fileInfo: FileInfo, fullConfig: FullConfigType): DirectoryTreeNodeVisuals {
    const symlinkVisuals = getDirectoryTreeSymlinkVisuals(fileInfo);
    if (symlinkVisuals != null) {
        return symlinkVisuals;
    }
    const mimeType = fileInfo.isdir ? "directory" : (fileInfo.mimetype ?? "");
    let icon: string = null;
    let iconColor: string = null;
    let configKey = mimeType;

    while (configKey.length > 0 && (icon == null || iconColor == null)) {
        const mimeConfig = fullConfig.mimetypes?.[configKey];
        if (icon == null && isIconValid(mimeConfig?.icon)) {
            icon = normalizeTreeIconName(mimeConfig.icon);
        }
        if (iconColor == null && mimeConfig?.color) {
            iconColor = mimeConfig.color;
        }
        configKey = configKey.slice(0, -1);
    }

    return {
        icon,
        iconColor: iconColor ?? getFallbackTreeIconColor(fileInfo),
    };
}

interface DirectoryTableHeaderCellProps {
    header: Header<FileInfo, unknown>;
}

function DirectoryTableHeaderCell({ header }: DirectoryTableHeaderCellProps) {
    return (
        <div
            className="dir-table-head-cell"
            key={header.id}
            style={{ width: `calc(var(--header-${header.id}-size) * 1px)` }}
        >
            <div className="dir-table-head-cell-content" onClick={() => header.column.toggleSorting()}>
                {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                {getSortIcon(header.column.getIsSorted())}
            </div>
            <div className="dir-table-head-resize-box">
                <div
                    className="dir-table-head-resize"
                    onMouseDown={header.getResizeHandler()}
                    onTouchStart={header.getResizeHandler()}
                />
            </div>
        </div>
    );
}

declare module "@tanstack/react-table" {
    interface TableMeta<TData extends RowData> {
        updateName: (path: string, isDir: boolean) => void;
        newFile: (folder?: string) => void;
        newDirectory: (folder?: string) => void;
    }
}

interface DirectoryTableProps {
    model: PreviewModel;
    data: FileInfo[];
    search: string;
    focusIndex: number;
    setFocusIndex: (_: number) => void;
    setSearch: (_: string) => void;
    setSelectedPath: (_: string, isDir?: boolean) => void;
    setRefreshVersion: React.Dispatch<React.SetStateAction<number>>;
    entryManagerOverlayPropsAtom: PrimitiveAtom<EntryManagerOverlayProps>;
    newFile: (folder?: string) => void;
    newDirectory: (folder?: string) => void;
}

const columnHelper = createColumnHelper<FileInfo>();

function DirectoryTable({
    model,
    data,
    search,
    focusIndex,
    setFocusIndex,
    setSearch,
    setSelectedPath,
    setRefreshVersion,
    entryManagerOverlayPropsAtom,
    newFile,
    newDirectory,
}: DirectoryTableProps) {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const env = useTermoveEnv<PreviewEnv>();
    const fullConfig = useAtomValue(env.atoms.fullConfigAtom);
    const defaultSort = useAtomValue(env.getSettingsKeyAtom("preview:defaultsort")) ?? "name";
    const setErrorMsg = useSetAtom(model.errorMsgAtom);
    const getIconFromMimeType = useCallback(
        (mimeType: string): string => {
            while (mimeType.length > 0) {
                const icon = fullConfig.mimetypes?.[mimeType]?.icon ?? null;
                if (isIconValid(icon)) {
                    return `fa fa-solid fa-${icon} fa-fw`;
                }
                mimeType = mimeType.slice(0, -1);
            }
            return "fa fa-solid fa-file fa-fw";
        },
        [fullConfig.mimetypes]
    );
    const getIconColor = useCallback(
        (mimeType: string): string => fullConfig.mimetypes?.[mimeType]?.color ?? "inherit",
        [fullConfig.mimetypes]
    );
    const columns = useMemo(
        () => [
            columnHelper.accessor("mimetype", {
                cell: (info) => (
                    <i
                        className={getIconFromMimeType(info.getValue() ?? "")}
                        style={{ color: getIconColor(info.getValue() ?? "") }}
                    ></i>
                ),
                header: () => <span></span>,
                id: "logo",
                size: 25,
                enableSorting: false,
            }),
            columnHelper.accessor("name", {
                cell: (info) => <span className="dir-table-name ellipsis">{info.getValue()}</span>,
                header: () => <span className="dir-table-head-name">{t("Name", "名称")}</span>,
                sortingFn: "alphanumeric",
                size: 200,
                minSize: 90,
            }),
            columnHelper.accessor("modestr", {
                cell: (info) => <span className="dir-table-modestr">{info.getValue()}</span>,
                header: () => <span>{t("Perm", "权限")}</span>,
                size: 91,
                minSize: 90,
                sortingFn: "alphanumeric",
            }),
            columnHelper.accessor("modtime", {
                cell: (info) => <span className="dir-table-lastmod">{getLastModifiedTime(info.getValue(), isChinese)}</span>,
                header: () => <span>{t("Last Modified", "修改时间")}</span>,
                size: 91,
                minSize: 65,
                sortingFn: "datetime",
            }),
            columnHelper.accessor("size", {
                cell: (info) => <span className="dir-table-size">{getBestUnit(info.getValue())}</span>,
                header: () => <span className="dir-table-head-size">{t("Size", "大小")}</span>,
                size: 55,
                minSize: 50,
                sortingFn: "auto",
            }),
            columnHelper.accessor("mimetype", {
                cell: (info) => <span className="dir-table-type ellipsis">{cleanMimetype(info.getValue() ?? "")}</span>,
                header: () => <span className="dir-table-head-type">{t("Type", "类型")}</span>,
                size: 97,
                minSize: 97,
                sortingFn: "alphanumeric",
            }),
            columnHelper.accessor("path", {}),
        ],
        [fullConfig, isChinese, t]
    );

    const setEntryManagerProps = useSetAtom(entryManagerOverlayPropsAtom);

    const updateName = useCallback(
        (path: string, isDir: boolean) => {
            const fileName = path.split("/").at(-1);
            setEntryManagerProps({
                entryManagerType: EntryManagerType.EditName,
                startingValue: fileName,
                onSave: (newName: string) => {
                    let newPath: string;
                    if (newName !== fileName) {
                        const lastInstance = path.lastIndexOf(fileName);
                        newPath = path.substring(0, lastInstance) + newName;
                        console.log(`replacing ${fileName} with ${newName}: ${path}`);
                        handleRename(model, path, newPath, isDir, setErrorMsg);
                    }
                    setEntryManagerProps(undefined);
                },
            });
        },
        [model, setErrorMsg]
    );

    const initialSorting = defaultSort === "modtime" ? [{ id: "modtime", desc: true }] : [{ id: "name", desc: false }];

    const table = useReactTable({
        data,
        columns,
        columnResizeMode: "onChange",
        getSortedRowModel: getSortedRowModel(),
        getCoreRowModel: getCoreRowModel(),

        initialState: {
            sorting: initialSorting,
            columnVisibility: {
                path: false,
            },
        },
        enableMultiSort: false,
        enableSortingRemoval: false,
        meta: {
            updateName,
            newFile,
            newDirectory,
        },
    });
    const sortingState = table.getState().sorting;
    useEffect(() => {
        const allRows = table.getRowModel()?.flatRows || [];
        const focusedRow = allRows[focusIndex];
        setSelectedPath((focusedRow?.getValue("path") as string) ?? null, focusedRow?.original?.isdir ?? false);
    }, [focusIndex, data, setSelectedPath, sortingState]);

    const columnSizeVars = useMemo(() => {
        const headers = table.getFlatHeaders();
        const colSizes: { [key: string]: number } = {};
        for (let i = 0; i < headers.length; i++) {
            const header = headers[i]!;
            colSizes[`--header-${header.id}-size`] = header.getSize();
            colSizes[`--col-${header.column.id}-size`] = header.column.getSize();
        }
        return colSizes;
    }, [table.getState().columnSizingInfo]);

    const osRef = useRef<OverlayScrollbarsComponentRef>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const [scrollHeight, setScrollHeight] = useState(0);

    const onScroll = useCallback(
        debounce(2, () => {
            setScrollHeight(osRef.current.osInstance().elements().viewport.scrollTop);
        }),
        []
    );

    const TableComponent = table.getState().columnSizingInfo.isResizingColumn ? MemoizedTableBody : TableBody;

    return (
        <OverlayScrollbarsComponent
            options={{ scrollbars: { autoHide: "leave" } }}
            events={{ scroll: onScroll }}
            className="dir-table"
            style={{ ...columnSizeVars }}
            ref={osRef}
            data-scroll-height={scrollHeight}
        >
            <div className="dir-table-head">
                {table.getHeaderGroups().map((headerGroup) => (
                    <div className="dir-table-head-row" key={headerGroup.id}>
                        {headerGroup.headers.map((header) => (
                            <DirectoryTableHeaderCell key={header.id} header={header} />
                        ))}
                    </div>
                ))}
            </div>
            <TableComponent
                bodyRef={bodyRef}
                model={model}
                data={data}
                table={table}
                search={search}
                focusIndex={focusIndex}
                setFocusIndex={setFocusIndex}
                setSearch={setSearch}
                setSelectedPath={setSelectedPath}
                setRefreshVersion={setRefreshVersion}
                osRef={osRef.current}
            />
        </OverlayScrollbarsComponent>
    );
}

interface TableBodyProps {
    bodyRef: React.RefObject<HTMLDivElement>;
    model: PreviewModel;
    data: Array<FileInfo>;
    table: Table<FileInfo>;
    search: string;
    focusIndex: number;
    setFocusIndex: (_: number) => void;
    setSearch: (_: string) => void;
    setSelectedPath: (_: string, isDir?: boolean) => void;
    setRefreshVersion: React.Dispatch<React.SetStateAction<number>>;
    osRef: OverlayScrollbarsComponentRef;
}

function TableBody({
    bodyRef,
    model,
    table,
    search,
    focusIndex,
    setFocusIndex,
    setSearch,
    setRefreshVersion,
    osRef,
}: TableBodyProps) {
    const searchActive = useAtomValue(model.directorySearchActive);
    const dummyLineRef = useRef<HTMLDivElement>(null);
    const warningBoxRef = useRef<HTMLDivElement>(null);
    const conn = useAtomValue(model.connection);
    const setErrorMsg = useSetAtom(model.errorMsgAtom);

    useEffect(() => {
        if (focusIndex === null || !bodyRef.current || !osRef) {
            return;
        }

        const rowElement = bodyRef.current.querySelector(`[data-rowindex="${focusIndex}"]`) as HTMLDivElement;
        if (!rowElement) {
            return;
        }

        const viewport = osRef.osInstance().elements().viewport;
        const viewportHeight = viewport.offsetHeight;
        const rowRect = rowElement.getBoundingClientRect();
        const parentRect = viewport.getBoundingClientRect();
        const viewportScrollTop = viewport.scrollTop;
        const rowTopRelativeToViewport = rowRect.top - parentRect.top + viewport.scrollTop;
        const rowBottomRelativeToViewport = rowRect.bottom - parentRect.top + viewport.scrollTop;

        if (rowTopRelativeToViewport - 30 < viewportScrollTop) {
            // Row is above the visible area
            let topVal = rowTopRelativeToViewport - 30;
            if (topVal < 0) {
                topVal = 0;
            }
            viewport.scrollTo({ top: topVal });
        } else if (rowBottomRelativeToViewport + 5 > viewportScrollTop + viewportHeight) {
            // Row is below the visible area
            const topVal = rowBottomRelativeToViewport - viewportHeight + 5;
            viewport.scrollTo({ top: topVal });
        }
    }, [focusIndex]);

    const handleFileContextMenu = useCallback(
        async (e: any, finfo: FileInfo) => {
            e.preventDefault();
            e.stopPropagation();
            if (finfo == null) {
                return;
            }
            const fileName = finfo.path.split("/").pop();
            const menu: ContextMenuItem[] = [
                {
                    label: uiText("New File", "新建文件"),
                    click: () => {
                        table.options.meta.newFile(finfo.isdir ? finfo.path : finfo.dir);
                    },
                },
                {
                    label: uiText("New Folder", "新建文件夹"),
                    click: () => {
                        table.options.meta.newDirectory(finfo.isdir ? finfo.path : finfo.dir);
                    },
                },
                {
                    label: uiText("Rename", "重命名"),
                    click: () => {
                        table.options.meta.updateName(finfo.path, finfo.isdir);
                    },
                },
                {
                    type: "separator",
                },
                {
                    label: uiText("Copy File Name", "复制文件名"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(fileName)),
                },
                {
                    label: uiText("Copy Full File Name", "复制完整路径"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(finfo.path)),
                },
                {
                    label: uiText("Copy File Name (Shell Quoted)", "复制文件名（Shell 转义）"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(shellQuote([fileName]))),
                },
                {
                    label: uiText("Copy Full File Name (Shell Quoted)", "复制完整路径（Shell 转义）"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(shellQuote([finfo.path]))),
                },
            ];
            addOpenMenuItems(menu, conn, finfo);
            menu.push(
                {
                    type: "separator",
                },
                {
                    label: uiText("Default Settings", "默认设置"),
                    submenu: makeDirectoryDefaultMenuItems(model),
                },
                {
                    type: "separator",
                },
                {
                    label: uiText("Delete", "删除"),
                    click: () => handleFileDelete(model, finfo.path, !!finfo.isdir, setErrorMsg),
                }
            );
            ContextMenuModel.getInstance().showContextMenu(menu, e);
        },
        [setRefreshVersion, conn]
    );

    const allRows = table.getRowModel().flatRows;
    const dotdotRow = allRows.find((row) => row.getValue("name") === "..");
    const otherRows = allRows.filter((row) => row.getValue("name") !== "..");

    return (
        <div className="dir-table-body" ref={bodyRef}>
            {(searchActive || search !== "") && (
                <div className="flex rounded-[3px] py-1 px-2 bg-warning text-black" ref={warningBoxRef}>
                    <span>{search === "" ? uiText("Type to search (Esc to cancel)", "输入以查找（Esc 取消）") : uiText(`Searching for "${search}"`, `正在查找“${search}”`)}</span>
                    <div
                        className="ml-auto bg-transparent flex justify-center items-center flex-col p-0.5 rounded-md hover:bg-hoverbg focus:bg-hoverbg focus-within:bg-hoverbg cursor-pointer"
                        onClick={() => {
                            setSearch("");
                            globalStore.set(model.directorySearchActive, false);
                        }}
                    >
                        <i className="fa-solid fa-xmark" />
                        <input
                            type="text"
                            value={search}
                            onChange={() => {}}
                            className="w-0 h-0 opacity-0 p-0 border-none pointer-events-none"
                        />
                    </div>
                </div>
            )}
            <div className="dir-table-body-scroll-box">
                <div className="dummy dir-table-body-row" ref={dummyLineRef}>
                    <div className="dir-table-body-cell">dummy-data</div>
                </div>
                {dotdotRow && (
                    <TableRow
                        model={model}
                        row={dotdotRow}
                        focusIndex={focusIndex}
                        setFocusIndex={setFocusIndex}
                        setSearch={setSearch}
                        idx={0}
                        handleFileContextMenu={handleFileContextMenu}
                        key="dotdot"
                    />
                )}
                {otherRows.map((row, idx) => (
                    <TableRow
                        model={model}
                        row={row}
                        focusIndex={focusIndex}
                        setFocusIndex={setFocusIndex}
                        setSearch={setSearch}
                        idx={dotdotRow ? idx + 1 : idx}
                        handleFileContextMenu={handleFileContextMenu}
                        key={idx}
                    />
                ))}
            </div>
        </div>
    );
}

type TableRowProps = {
    model: PreviewModel;
    row: Row<FileInfo>;
    focusIndex: number;
    setFocusIndex: (_: number) => void;
    setSearch: (_: string) => void;
    idx: number;
    handleFileContextMenu: (e: any, finfo: FileInfo) => Promise<void>;
};

function TableRow({ model, row, focusIndex, setFocusIndex, setSearch, idx, handleFileContextMenu }: TableRowProps) {
    const dirPath = useAtomValue(model.statFilePath);
    const connection = useAtomValue(model.connection);

    const dragItem: DraggedFile = {
        relName: row.getValue("name") as string,
        absParent: dirPath,
        uri: formatRemoteUri(row.getValue("path") as string, connection),
        isDir: row.original.isdir,
    };
    const [_, drag] = useDrag(
        () => ({
            type: "FILE_ITEM",
            canDrag: true,
            item: () => dragItem,
        }),
        [dragItem]
    );

    const dragRef = useCallback(
        (node: HTMLDivElement | null) => {
            drag(node);
        },
        [drag]
    );

    return (
        <div
            className={clsx("dir-table-body-row", { focused: focusIndex === idx })}
            data-rowindex={idx}
            onDoubleClick={() => {
                const newFileName = row.getValue("path") as string;
                fireAndForget(() => openDirectoryEntry(model, newFileName, row.original.isdir, connection));
                setSearch("");
                globalStore.set(model.directorySearchActive, false);
            }}
            onClick={() => setFocusIndex(idx)}
            onContextMenu={(e) => handleFileContextMenu(e, row.original)}
            ref={dragRef}
        >
            {row.getVisibleCells().map((cell) => (
                <div
                    className={clsx("dir-table-body-cell", "col-" + cell.column.id)}
                    key={cell.id}
                    style={{ width: `calc(var(--col-${cell.column.id}-size) * 1px)` }}
                >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </div>
            ))}
        </div>
    );
}

const MemoizedTableBody = React.memo(
    TableBody,
    (prev, next) => prev.table.options.data == next.table.options.data
) as typeof TableBody;

interface DirectoryTreeProps {
    model: PreviewModel;
    data: FileInfo[];
    search: string;
    setSearch: (_: string) => void;
    setSelectedPath: (_: string, isDir?: boolean) => void;
    dirPath: string;
    refreshVersion: number | string;
    entryManagerOverlayPropsAtom: PrimitiveAtom<EntryManagerOverlayProps>;
    newFile: (folder?: string) => void;
    newDirectory: (folder?: string) => void;
}

function DirectoryTree({
    model,
    data,
    search,
    setSearch,
    setSelectedPath,
    dirPath,
    refreshVersion,
    entryManagerOverlayPropsAtom,
    newFile,
    newDirectory,
}: DirectoryTreeProps) {
    const env = useTermoveEnv<PreviewEnv>();
    const showHiddenFiles = useAtomValue(model.showHiddenFiles);
    const searchActive = useAtomValue(model.directorySearchActive);
    const conn = useAtomValue(model.connection);
    const fullConfig = useAtomValue(env.atoms.fullConfigAtom);
    const defaultSort = useAtomValue(env.getSettingsKeyAtom("preview:defaultsort")) ?? "name";
    const setErrorMsg = useSetAtom(model.errorMsgAtom);
    const setEntryManagerProps = useSetAtom(entryManagerOverlayPropsAtom);
    const [sortSpec, setSortSpec] = useState<TreeSortSpec>(() => getInitialDirectoryTreeSort(defaultSort));
    const [columnWidths, setColumnWidths] = useState<DirectoryTreeColumnWidths>({});
    const panelRef = useRef<HTMLDivElement>(null);
    const transferModel = FileTransferModel.getInstance();

    useEffect(() => {
        setSortSpec(getInitialDirectoryTreeSort(defaultSort));
    }, [defaultSort]);

    const treeData = useMemo(() => {
        const entries = filterDirectoryTreeEntries(data, showHiddenFiles, search);
        return fileInfoEntriesToTreeNodes(entries, dirPath, (entry) => getDirectoryTreeNodeVisuals(entry, fullConfig));
    }, [data, dirPath, fullConfig, search, showHiddenFiles]);

    const selectedPathSeed = treeData.rootIds[0] ?? dirPath ?? "";
    const selectedNodeSeed = treeData.initialNodes[selectedPathSeed];
    useEffect(() => {
        setSelectedPath(selectedPathSeed, selectedNodeSeed?.isDirectory ?? false);
    }, [selectedNodeSeed, selectedPathSeed, setSelectedPath]);

    const fetchDir = useCallback(
        async (id: string, limit: number) => {
            const entries: FileInfo[] = [];
            const remotePath = await model.formatRemoteUri(id, globalStore.get);
            const stream = env.rpc.FileListStreamCommand(TabRpcClient, { path: remotePath }, null);
            for await (const chunk of stream) {
                if (chunk?.fileinfo) {
                    entries.push(...chunk.fileinfo);
                }
            }
            const filteredEntries = filterDirectoryTreeEntries(entries, showHiddenFiles, search);
            const capped = filteredEntries.length > limit;
            const visibleEntries = filteredEntries.slice(0, limit);
            return {
                nodes: visibleEntries.map((entry) =>
                    fileInfoToTreeNode(entry, id, getDirectoryTreeNodeVisuals(entry, fullConfig))
                ),
                capped,
                totalKnown: filteredEntries.length,
            };
        },
        [env, fullConfig, model, search, showHiddenFiles]
    );

    const updateName = useCallback(
        (path: string, isDir: boolean) => {
            const fileName = path.split("/").at(-1);
            setEntryManagerProps({
                entryManagerType: EntryManagerType.EditName,
                startingValue: fileName,
                onSave: (newName: string) => {
                    if (newName !== fileName) {
                        const lastInstance = path.lastIndexOf(fileName);
                        const newPath = path.substring(0, lastInstance) + newName;
                        handleRename(model, path, newPath, isDir, setErrorMsg);
                    }
                    setEntryManagerProps(undefined);
                },
            });
        },
        [model, setEntryManagerProps, setErrorMsg]
    );

    const handleTreeNodeContextMenu = useCallback(
        (e: React.MouseEvent<HTMLDivElement>, _id: string, node: TreeNodeData) => {
            e.preventDefault();
            e.stopPropagation();
            const filePath = node.path ?? node.id;
            const fileName = node.label ?? filePath.split("/").pop() ?? filePath;
            const dirInfoLoadable = globalStore.get(model.loadableFileInfo);
            const dirInfo = dirInfoLoadable.state === "hasData" ? dirInfoLoadable.data : null;
            const parentDir = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) || "/" : dirPath;
            const nativeNodePath = toNativeRemotePath(filePath, dirInfo?.remoteplatform, dirInfo?.homedir);
            const finfo: FileInfo = {
                name: fileName,
                path: filePath,
                dir: parentDir,
                isdir: node.isDirectory,
                size: node.size,
                mimetype: node.mimeType ?? (node.isDirectory ? "directory" : ""),
                remoteplatform: dirInfo?.remoteplatform,
                homedir: dirInfo?.homedir,
            };
            const onDownloadFile = (remoteUri: string, downloadInfo: FileInfo) => {
                fireAndForget(async () => {
                    await transferModel.startDownloadFile({
                        tabId: model.tabModel?.tabId,
                        rpc: env.rpc,
                        electron: env.electron,
                        sourcePath: remoteUri,
                        fileInfo: downloadInfo,
                        onComplete: model.refreshCallback,
                        onError: (error) =>
                            setErrorMsg({
                                status: uiText("Download Failed", "下载失败"),
                                text: localizeTransferError(error.message, isUiChinese()),
                                level: "error",
                            }),
                    });
                });
            };
            const menu: ContextMenuItem[] = [
                {
                    label: uiText("New File", "新建文件"),
                    click: () => {
                        newFile(node.isDirectory ? node.path : node.path.slice(0, node.path.lastIndexOf("/")) || "/");
                    },
                },
                {
                    label: uiText("New Folder", "新建文件夹"),
                    click: () => {
                        newDirectory(node.isDirectory ? node.path : node.path.slice(0, node.path.lastIndexOf("/")) || "/");
                    },
                },
                {
                    label: uiText("Rename", "重命名"),
                    click: () => {
                        updateName(filePath, node.isDirectory);
                    },
                },
                {
                    type: "separator",
                },
                {
                    label: uiText("Copy File Name", "复制文件名"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(fileName)),
                },
                {
                    label: uiText("Copy File Name (Shell Quoted)", "复制文件名（Shell 转义）"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(shellQuote([fileName]))),
                },
                {
                    label: uiText("Copy Full Path (Shell Quoted)", "复制完整路径（Shell 转义）"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(shellQuote([nativeNodePath]))),
                },
            ];
            addOpenMenuItems(menu, conn, finfo, { onDownloadFile });
            menu.push(
                {
                    type: "separator",
                },
                {
                    label: uiText("Default Settings", "默认设置"),
                    submenu: makeDirectoryDefaultMenuItems(model),
                },
                {
                    type: "separator",
                },
                {
                    label: uiText("Delete", "删除"),
                    click: () => handleFileDelete(model, filePath, !!node.isDirectory, setErrorMsg),
                }
            );
            ContextMenuModel.getInstance().showContextMenu(menu, e);
        },
        [conn, env.electron, env.rpc, model, newDirectory, newFile, setErrorMsg, transferModel, updateName]
    );

    const handleSort = useCallback((field: TreeSortField) => {
        setSortSpec((current) => {
            if (current.field === field) {
                return {
                    field,
                    direction: current.direction === "asc" ? "desc" : "asc",
                };
            }
            return {
                field,
                direction: getDefaultDirectoryTreeSortDirection(field),
            };
        });
    }, []);

    const handleColumnResizeStart = useCallback(
        (column: DirectoryTreeResizeHandleColumn, event: React.PointerEvent<HTMLButtonElement>) => {
            const panel = panelRef.current;
            if (panel == null) {
                return;
            }
            const startWidths: Record<DirectoryTreeResizableColumn, number> = {
                name: getDirectoryTreeHeaderColumnWidth(panel, "name"),
                modified: getDirectoryTreeHeaderColumnWidth(panel, "modified"),
                size: getDirectoryTreeHeaderColumnWidth(panel, "size"),
            };
            const startWidth = startWidths[column];
            if (startWidth <= 0) {
                return;
            }
            const startX = event.clientX;

            event.preventDefault();
            event.stopPropagation();

            const handlePointerMove = (moveEvent: PointerEvent) => {
                const width = getResizedDirectoryTreeColumnWidth(
                    startWidth,
                    moveEvent.clientX - startX,
                    DirectoryTreeColumnResizeBoundsByColumn[column]
                );
                setColumnWidths({
                    ...startWidths,
                    [column]: width,
                });
            };
            const stopResize = () => {
                window.removeEventListener("pointermove", handlePointerMove);
                window.removeEventListener("pointerup", stopResize);
                window.removeEventListener("pointercancel", stopResize);
            };

            window.addEventListener("pointermove", handlePointerMove);
            window.addEventListener("pointerup", stopResize);
            window.addEventListener("pointercancel", stopResize);
        },
        []
    );

    const treeColumnStyle = useMemo(() => {
        const style: React.CSSProperties & Record<string, string> = {};
        if (columnWidths.name != null) {
            style["--dir-tree-name-width"] = `${columnWidths.name}px`;
            style["--dir-tree-name-min-width"] = `${columnWidths.name}px`;
        }
        if (columnWidths.modified != null) {
            style["--dir-tree-modified-width"] = `${columnWidths.modified}px`;
            style["--dir-tree-modified-track-width"] = `${columnWidths.modified}px`;
        }
        if (columnWidths.size != null) {
            style["--dir-tree-size-width"] = `${columnWidths.size}px`;
        }
        return style;
    }, [columnWidths]);

    return (
        <div className="dir-tree-panel" ref={panelRef} style={treeColumnStyle}>
            {(searchActive || search !== "") && (
                <div className="flex rounded-[3px] py-1 px-2 bg-warning text-black">
                    <span>{search === "" ? uiText("Type to search (Esc to cancel)", "输入以查找（Esc 取消）") : uiText(`Searching for "${search}"`, `正在查找“${search}”`)}</span>
                    <div
                        className="ml-auto bg-transparent flex justify-center items-center flex-col p-0.5 rounded-md hover:bg-hoverbg focus:bg-hoverbg focus-within:bg-hoverbg cursor-pointer"
                        onClick={() => {
                            setSearch("");
                            globalStore.set(model.directorySearchActive, false);
                        }}
                    >
                        <i className="fa-solid fa-xmark" />
                    </div>
                </div>
            )}
            {!showHiddenFiles && data?.length > 0 && data.some(f => f.name?.startsWith(".") && f.name !== "..") && data.every(f => f.name?.startsWith(".")) &&
                <button onClick={() => globalStore.set(model.showHiddenFiles, true)}>{uiText("Only hidden files here · Show hidden files", "此处只有隐藏文件 · 显示隐藏文件")}</button>}
            <DirectoryTreeHeader sortSpec={sortSpec} onSort={handleSort} onResizeStart={handleColumnResizeStart} />
            <TreeView
                key={dirPath}
                rootIds={treeData.rootIds}
                initialNodes={treeData.initialNodes}
                fetchDir={fetchDir}
                sortSpec={sortSpec}
                maxDirEntries={DirectoryTreeMaxEntries}
                minWidth={0}
                maxWidth={1000000}
                width="100%"
                height="100%"
                className="dir-tree"
                renderNodeDetails={(node) => <DirectoryTreeNodeDetails node={node} />}
                reloadSignal={refreshVersion}
                onOpenFile={(_id, node) => {
                    fireAndForget(() => openDirectoryEntry(model, node.path ?? node.id, node.isDirectory, conn));
                    setSearch("");
                    globalStore.set(model.directorySearchActive, false);
                }}
                onSelectionChange={(_id, node) => setSelectedPath(node.path ?? node.id, node.isDirectory)}
                onNodeContextMenu={handleTreeNodeContextMenu}
            />
        </div>
    );
}

function getDefaultDirectoryTreeSortDirection(field: TreeSortField): TreeSortDirection {
    if (field === "name") {
        return "asc";
    }
    return "desc";
}

function getInitialDirectoryTreeSort(defaultSort: string): TreeSortSpec {
    if (defaultSort === "modtime") {
        return { field: "modified", direction: "desc" };
    }
    return { field: "name", direction: "asc" };
}

function getDirectoryTreeHeaderColumnWidth(panel: HTMLElement, column: DirectoryTreeResizableColumn): number {
    const headerCell = panel.querySelector<HTMLElement>(`.dir-tree-head-${column}`);
    return Math.round(headerCell?.getBoundingClientRect().width ?? 0);
}

function DirectoryTreeSortButton({
    field,
    label,
    sortSpec,
    onSort,
    resizeColumn,
    onResizeStart,
}: {
    field: TreeSortField;
    label: string;
    sortSpec: TreeSortSpec;
    onSort: (field: TreeSortField) => void;
    resizeColumn?: DirectoryTreeResizeHandleColumn;
    onResizeStart: (column: DirectoryTreeResizeHandleColumn, event: React.PointerEvent<HTMLButtonElement>) => void;
}) {
    const active = sortSpec.field === field;
    return (
        <div className={clsx("dir-tree-head-cell", `dir-tree-head-${field}`, active && "active")}>
            <button
                type="button"
                className="dir-tree-head-sort-button"
                aria-sort={active ? (sortSpec.direction === "asc" ? "ascending" : "descending") : "none"}
                onClick={() => onSort(field)}
            >
                <span>{label}</span>
                {active && (
                    <i
                        className={clsx(
                            "fa-solid dir-tree-head-sort",
                            sortSpec.direction === "asc" ? "fa-chevron-up" : "fa-chevron-down"
                        )}
                    />
                )}
            </button>
            {resizeColumn != null && (
                <button
                    type="button"
                    className="dir-tree-head-resize"
                    aria-label={uiText(`Resize ${label} column`, `调整${label}列宽`)}
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => onResizeStart(resizeColumn, event)}
                />
            )}
        </div>
    );
}

function DirectoryTreeHeader({
    sortSpec,
    onSort,
    onResizeStart,
}: {
    sortSpec: TreeSortSpec;
    onSort: (field: TreeSortField) => void;
    onResizeStart: (column: DirectoryTreeResizeHandleColumn, event: React.PointerEvent<HTMLButtonElement>) => void;
}) {
    const t = useUiText();
    const modifiedColumn = DirectoryTreeSortColumns[0];
    const sizeColumn = DirectoryTreeSortColumns[1];

    return (
        <div className="dir-tree-head">
            <DirectoryTreeSortButton
                field="name"
                label={t("Name", "名称")}
                sortSpec={sortSpec}
                onSort={onSort}
                resizeColumn="name"
                onResizeStart={onResizeStart}
            />
            <DirectoryTreeSortButton
                field={modifiedColumn.field}
                label={t(modifiedColumn.label, "修改时间")}
                sortSpec={sortSpec}
                onSort={onSort}
                resizeColumn="modified"
                onResizeStart={onResizeStart}
            />
            <DirectoryTreeSortButton
                field={sizeColumn.field}
                label={t(sizeColumn.label, "大小")}
                sortSpec={sortSpec}
                onSort={onSort}
                resizeColumn="size"
                onResizeStart={onResizeStart}
            />
        </div>
    );
}

function formatTreeTime(unixMillis: number, isChinese: boolean): string {
    if (!Number.isFinite(unixMillis) || unixMillis <= 0) {
        return "-";
    }
    return getLastModifiedTime(unixMillis, isChinese);
}

function DirectoryTreeNodeDetails({ node }: { node: TreeNodeData }) {
    const isChinese = useIsUiChinese();
    const modified = formatTreeTime(node.modTime, isChinese);
    const size = getBestUnit(node.size);

    return (
        <>
            <span
                className="dir-tree-detail dir-tree-detail-modified"
                title={isChinese ? `修改时间：${modified}` : `Modified: ${modified}`}
            >
                <span className="dir-tree-detail-value">{modified}</span>
            </span>
            <span
                className="dir-tree-detail dir-tree-detail-size"
                title={isChinese ? `大小：${size}` : `Size: ${size}`}
            >
                <span className="dir-tree-detail-value">{size}</span>
            </span>
        </>
    );
}

function buildDirectoryBreadcrumbs(
    dirPath: string,
    remotePlatform?: string
): { label: string; targetPath: string }[] {
    if (!dirPath) {
        return [];
    }
    const clean = dirPath.replace(/\\/g, "/");
    if (isWindowsPathLike(clean, remotePlatform) && clean !== "/") {
        const stripped = clean.startsWith("/") ? clean.slice(1) : clean;
        const parts = stripped.split("/").filter(Boolean);
        if (parts.length === 0) {
            return [{ label: "/", targetPath: "/" }];
        }
        const drive = parts[0].toUpperCase();
        const crumbs: { label: string; targetPath: string }[] = [{ label: drive, targetPath: `${drive}/` }];
        let acc = drive;
        for (let i = 1; i < parts.length; i++) {
            acc = `${acc}/${parts[i]}`;
            crumbs.push({ label: parts[i], targetPath: acc });
        }
        return crumbs;
    }
    if (clean === "~" || clean.startsWith("~/")) {
        const parts = clean.split("/").filter(Boolean);
        const crumbs: { label: string; targetPath: string }[] = [{ label: "~", targetPath: "~" }];
        let acc = "~";
        for (let i = 1; i < parts.length; i++) {
            acc = `${acc}/${parts[i]}`;
            crumbs.push({ label: parts[i], targetPath: acc });
        }
        return crumbs;
    }
    const parts = clean.split("/").filter(Boolean);
    const crumbs: { label: string; targetPath: string }[] = [{ label: "/", targetPath: "/" }];
    let acc = "";
    for (const part of parts) {
        acc = `${acc}/${part}`;
        crumbs.push({ label: part, targetPath: acc });
    }
    return crumbs;
}

function DirectoryPath({ model, info }: { model: PreviewModel; info: FileInfo }) {
    const path = info?.path ?? "";
    const crumbs = useMemo(() => buildDirectoryBreadcrumbs(path, info?.remoteplatform), [path, info?.remoteplatform]);
    const fullPath = toNativeRemotePath(path, info?.remoteplatform, info?.homedir);
    const container = useRef<HTMLDivElement>(null);
    const trail = useRef<HTMLDivElement>(null);
    const popupId = React.useId();
    const [compact, setCompact] = useState(false);

    React.useLayoutEffect(() => {
        const measure = () => {
            if (!trail.current || !container.current) return;
            setCompact(trail.current.offsetWidth > container.current.clientWidth);
        };
        const observer = new ResizeObserver(measure);
        if (container.current) observer.observe(container.current);
        if (trail.current) observer.observe(trail.current);
        measure();
        return () => observer.disconnect();
    }, []);

    const buttons = crumbs.map((crumb, idx) => (
        <Fragment key={crumb.targetPath}>
            {idx > 0 && crumbs[idx - 1].label !== "/" && <span className="opacity-50">/</span>}
            <button
                type="button"
                className={clsx(
                    "cursor-pointer rounded px-1 py-0.5 hover:bg-white/10 hover:text-primary",
                    idx === crumbs.length - 1 && "font-semibold text-primary"
                )}
                onClick={(e) => {
                    e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
                    fireAndForget(() => model.goHistory(crumb.targetPath));
                }}
            >
                {crumb.label}
            </button>
        </Fragment>
    ));

    return (
        <div
            ref={container}
            className="dir-path relative min-w-0 flex-1 overflow-hidden font-mono text-[11px] text-secondary"
            title={fullPath}
        >
            <div ref={trail} className={clsx("flex w-max items-center whitespace-nowrap", compact && "invisible absolute")}>
                {buttons}
            </div>
            {compact && (
                <>
                    <button
                        type="button"
                        popoverTarget={popupId}
                        aria-label={fullPath}
                        className="flex h-6 w-full cursor-pointer items-center gap-1 rounded px-1 font-semibold text-primary hover:bg-white/10"
                    >
                        <span className="truncate">{crumbs.at(-1)?.label}</span>
                        <i className="fa-solid fa-chevron-down text-[9px] text-secondary" />
                    </button>
                    <div id={popupId} popover="auto" className="dir-path-popup" key={path}>
                        <div className="select-text border-b border-white/10 px-1 pb-1 text-primary">{fullPath}</div>
                        <div className="mt-1 flex flex-wrap items-center">{buttons}</div>
                    </div>
                </>
            )}
        </div>
    );
}

interface DirectoryPreviewProps {
    model: PreviewModel;
}

function DirectoryPreview({ model }: DirectoryPreviewProps) {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const isTabVisible = useIsTabAndDocumentVisible();
    const env = useTermoveEnv<PreviewEnv>();
    const [searchText, setSearchText] = useState("");
    const [unfilteredData, setUnfilteredData] = useState<FileInfo[]>([]);
    const [selectedPath, setSelectedPath] = useState("");
    const [selectedPathIsDir, setSelectedPathIsDir] = useState(false);
    const [refreshVersion, setRefreshVersion] = useAtom(model.refreshVersion);
    const globalFilesRefresh = useAtomValue(filesRefreshVersionAtom);
    const combinedRefreshSignal = `${refreshVersion}:${globalFilesRefresh}`;
    const [showHiddenFiles, setShowHiddenFiles] = useAtom(model.showHiddenFiles);
    const followTerminalMode = useAtomValue(model.followTerminalMode);
    const conn = useAtomValue(model.connection);
    const blockData = useAtomValue(model.blockAtom);
    const finfo = useAtomValue(model.statFile);
    const dirPath = finfo?.path ?? "";
    const setErrorMsg = useSetAtom(model.errorMsgAtom);
    const lastFollowedCwdRef = useRef<string>("");
    const lastFocusedTermBlockIdRef = useRef<string | null>(null);
    const listRequestSeqRef = useRef<number>(0);
    const listInFlightRef = useRef<boolean>(false);
    const activeDirKeyRef = useRef<string>("");
    activeDirKeyRef.current = `${normalizeFollowHostConn(conn)}::${dirPath}`;
    const transferModel = FileTransferModel.getInstance();
    const [nativeDragActive, setNativeDragActive] = useState(false);
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const [recentUpload, setRecentUpload] = useState<UploadCompletedInfo | null>(null);
    const [uploadToast, setUploadToast] = useState("");
    const [duplicateQueue, setDuplicateQueue] = useState<
        {
            info: DuplicateUploadPromptInfo;
            resolve: (decision: DuplicateUploadDecision) => void;
        }[]
    >([]);
    const [duplicateRenameInput, setDuplicateRenameInput] = useState("");

    const activeDuplicate = duplicateQueue[0] ?? null;
    useEffect(() => {
        if (activeDuplicate) {
            setDuplicateRenameInput(activeDuplicate.info.suggestedName);
        }
    }, [activeDuplicate]);

    const requestDuplicateDecision = useCallback(
        (info: DuplicateUploadPromptInfo): Promise<DuplicateUploadDecision> => {
            return new Promise<DuplicateUploadDecision>((resolve) => {
                setDuplicateQueue((prev) => [...prev, { info, resolve }]);
            });
        },
        []
    );

    const answerDuplicateDecision = useCallback((decision: DuplicateUploadDecision) => {
        setDuplicateQueue((prev) => {
            if (prev.length === 0) {
                return prev;
            }
            const [head, ...rest] = prev;
            head.resolve(decision);
            return rest;
        });
    }, []);

    const setSelectedEntry = useCallback((path: string, isDir = false) => {
        setSelectedPath(path);
        setSelectedPathIsDir(isDir);
    }, []);

    useEffect(() => {
        model.refreshCallback = () => {
            setRefreshVersion((refreshVersion) => refreshVersion + 1);
        };
        return () => {
            model.refreshCallback = null;
        };
    }, [setRefreshVersion]);

    // Auto-refresh directory listings when returning focus or periodically while visible
    // so files/folders created in an adjacent terminal appear without manual refresh.
    // Skips overlapping ticks while a FileListStream request is still in flight to avoid request pileup.
    useEffect(() => {
        if (!isTabVisible || !dirPath) {
            return;
        }
        const triggerQuietRefresh = () => {
            if (document.visibilityState === "hidden") return;
            if (activeDuplicate != null) return;
            if (listInFlightRef.current) return;
            setRefreshVersion((v) => v + 1);
        };
        window.addEventListener("focus", triggerQuietRefresh);
        const pollInterval = window.setInterval(triggerQuietRefresh, 4000);
        return () => {
            window.removeEventListener("focus", triggerQuietRefresh);
            window.clearInterval(pollInterval);
        };
    }, [isTabVisible, dirPath, activeDuplicate, setRefreshVersion]);

    // Optional Follow Terminal Directory linkage: tracks cmd:cwd on the most recently focused
    // same-host terminal in the same tab (preserving target when user clicks into the Files panel).
    useEffect(() => {
        if (!followTerminalMode || !isTabVisible) {
            lastFollowedCwdRef.current = "";
            return;
        }
        const syncFromTerminal = () => {
            const tabId = globalStore.get(atoms.staticTabId);
            if (!tabId) return;
            const tab = globalStore.get(WOS.getTermoveObjectAtom<Tab>(`tab:${tabId}`));
            const blockIds = tab?.blockids ?? [];
            const layoutModel = getLayoutModelForStaticTab();
            const focusedBlockId = layoutModel ? globalStore.get(layoutModel.focusedNode)?.data?.blockId : null;
            const { targetBlockId, nextLastFocusedTermBlockId } = resolveFollowedTerminalBlockId({
                followTerminalMode,
                blockIds,
                focusedBlockId,
                lastFocusedTermBlockId: lastFocusedTermBlockIdRef.current,
                previewConn: blockData?.meta?.connection ?? "",
                getBlock: (id) => globalStore.get(WOS.getTermoveObjectAtom<Block>(`block:${id}`)),
            });
            lastFocusedTermBlockIdRef.current = nextLastFocusedTermBlockId;
            if (!targetBlockId) return;
            const blk = globalStore.get(WOS.getTermoveObjectAtom<Block>(`block:${targetBlockId}`));
            const termCwd = (blk?.meta?.["cmd:cwd"] as string)?.trim();
            if (!termCwd) return;
            const normalizedTermCwd = termCwd.replace(/\\/g, "/");
            const normalizedDirPath = (dirPath || "").replace(/\\/g, "/");
            if (
                normalizedTermCwd !== lastFollowedCwdRef.current &&
                normalizedTermCwd !== normalizedDirPath
            ) {
                lastFollowedCwdRef.current = normalizedTermCwd;
                fireAndForget(() => model.goHistory(termCwd));
            }
        };
        syncFromTerminal();
        const timer = window.setInterval(syncFromTerminal, 1000);
        return () => window.clearInterval(timer);
    }, [followTerminalMode, isTabVisible, blockData?.meta?.connection, dirPath, model]);

    useEffect(() => {
        const reqSeq = ++listRequestSeqRef.current;
        const reqKey = `${normalizeFollowHostConn(conn)}::${dirPath}`;
        let cancelled = false;
        if (dirPath == "") {
            listInFlightRef.current = false;
            setUnfilteredData([]);
            return () => {
                cancelled = true;
            };
        }
        listInFlightRef.current = true;
        fireAndForget(async () => {
            const entries: FileInfo[] = [];
            try {
                const remotePath = await model.formatRemoteUri(dirPath, globalStore.get);
                const stream = env.rpc.FileListStreamCommand(TabRpcClient, { path: remotePath }, null);
                for await (const chunk of stream) {
                    if (cancelled || reqSeq !== listRequestSeqRef.current || reqKey !== activeDirKeyRef.current) {
                        return;
                    }
                    if (chunk?.fileinfo) {
                        entries.push(...chunk.fileinfo);
                    }
                }
                if (cancelled || reqSeq !== listRequestSeqRef.current || reqKey !== activeDirKeyRef.current) {
                    return;
                }
                if (finfo?.dir && finfo?.path !== finfo?.dir) {
                    entries.unshift({
                        name: "..",
                        path: finfo.dir,
                        isdir: true,
                        modtime: new Date().getTime(),
                        mimetype: "directory",
                    });
                }
                setUnfilteredData(entries);
            } catch (e) {
                if (cancelled || reqSeq !== listRequestSeqRef.current || reqKey !== activeDirKeyRef.current) {
                    return;
                }
                console.error("Directory Read Error", e);
                setErrorMsg({
                    status: uiText("Cannot Read Directory", "无法读取目录"),
                    text: `${e}`,
                });
                setUnfilteredData(entries);
            } finally {
                if (reqSeq === listRequestSeqRef.current) {
                    listInFlightRef.current = false;
                }
            }
        });
        return () => {
            cancelled = true;
        };
    }, [conn, dirPath, refreshVersion, globalFilesRefresh]);

    useEffect(() => {
        model.directoryKeyDownHandler = (waveEvent: TermoveKeyboardEvent): boolean => {
            if (checkKeyPressed(waveEvent, "Cmd:f")) {
                globalStore.set(model.directorySearchActive, true);
                return true;
            }
            if (checkKeyPressed(waveEvent, "Escape")) {
                setSearchText("");
                globalStore.set(model.directorySearchActive, false);
                return;
            }
            if (checkKeyPressed(waveEvent, "Enter")) {
                if (selectedPath == null || selectedPath == "") {
                    return;
                }
                fireAndForget(() => openDirectoryEntry(model, selectedPath, selectedPathIsDir, conn));
                setSearchText("");
                globalStore.set(model.directorySearchActive, false);
                return true;
            }
            if (checkKeyPressed(waveEvent, "Backspace")) {
                if (searchText.length == 0) {
                    return true;
                }
                setSearchText((current) => current.slice(0, -1));
                return true;
            }
            if (checkKeyPressed(waveEvent, "Space") && searchText == "" && !blockData?.meta?.connection) {
                return openNativePreviewForPlatform(env.electron, PLATFORM, selectedPath);
            }
            if (isCharacterKeyEvent(waveEvent)) {
                setSearchText((current) => current + waveEvent.key);
                return true;
            }
            return false;
        };
        return () => {
            model.directoryKeyDownHandler = null;
        };
    }, [conn, selectedPath, selectedPathIsDir, searchText]);

    const entryManagerPropsAtom = useState(
        atom<EntryManagerOverlayProps>(null) as PrimitiveAtom<EntryManagerOverlayProps>
    )[0];
    const [entryManagerProps, setEntryManagerProps] = useAtom(entryManagerPropsAtom);

    const { refs, floatingStyles, context } = useFloating({
        open: !!entryManagerProps,
        onOpenChange: () => setEntryManagerProps(undefined),
        middleware: [offset(({ rects }) => -rects.reference.height / 2 - rects.floating.height / 2)],
    });

    const handleDropCopy = useCallback(
        async (data: CommandFileCopyData, isDir: boolean) => {
            try {
                await env.rpc.FileCopyCommand(TabRpcClient, data, { timeout: data.opts.timeout });
            } catch (e) {
                console.warn("Copy failed:", e);
                const copyError = `${e}`;
                const allowRetry = copyError.includes(overwriteError) || copyError.includes(mergeError);
                let errorMsg: ErrorMsg;
                if (allowRetry) {
                    errorMsg = {
                        status: uiText("Confirm Overwrite File(s)", "确认覆盖文件"),
                        text: uiText("This copy operation will overwrite an existing file. Would you like to continue?", "复制将覆盖已有文件。要继续吗？"),
                        level: "warning",
                        buttons: [
                            {
                                text: uiText("Delete Then Copy", "删除后复制"),
                                onClick: async () => {
                                    data.opts.overwrite = true;
                                    await handleDropCopy(data, isDir);
                                },
                            },
                            {
                                text: uiText("Sync", "同步"),
                                onClick: async () => {
                                    data.opts.merge = true;
                                    await handleDropCopy(data, isDir);
                                },
                            },
                        ],
                    };
                } else {
                    errorMsg = {
                        status: uiText("Copy Failed", "复制失败"),
                        text: copyError,
                        level: "error",
                    };
                }
                setErrorMsg(errorMsg);
            }
            model.refreshCallback();
            bumpFilesRefreshVersion();
        },
        [model.refreshCallback]
    );

    const [, drop] = useDrop(
        () => ({
            accept: "FILE_ITEM", //a name of file drop type
            canDrop: (_, monitor) => {
                const dragItem = monitor.getItem<DraggedFile>();
                // drop if not current dir is the parent directory of the dragged item
                // requires absolute path
                if (monitor.isOver({ shallow: false }) && dragItem.absParent !== dirPath) {
                    return true;
                }
                return false;
            },
            drop: async (draggedFile: DraggedFile, monitor) => {
                if (!monitor.didDrop()) {
                    const timeoutYear = 31536000000; // one year
                    const opts: FileCopyOpts = {
                        timeout: timeoutYear,
                    };
                    const desturi = await model.formatRemoteUri(dirPath, globalStore.get);
                    const data: CommandFileCopyData = {
                        srcuri: draggedFile.uri,
                        desturi,
                        opts,
                    };
                    await handleDropCopy(data, draggedFile.isDir);
                }
            },
            // TODO: mabe add a hover option?
        }),
        [dirPath, model.formatRemoteUri, model.refreshCallback]
    );

    useEffect(() => {
        drop(refs.reference);
    }, [refs.reference]);

    const dismiss = useDismiss(context);
    const { getReferenceProps, getFloatingProps } = useInteractions([dismiss]);

    const chooseNewEntry = useCallback((type: EntryManagerType, folder = dirPath) => {
        setEntryManagerProps({
            targetFolder: folder,
            entryManagerType: type,
            onSave: (name: string) => {
                if (!name?.trim() || name === "." || name === ".." || /[\\/\\\\]/.test(name)) {
                    setErrorMsg({ status: uiText("Invalid name", "名称无效"), text: uiText("Enter a single file or folder name.", "请输入一个文件或文件夹的名称。") });
                    return;
                }
                fireAndForget(async () => {
                    try {
                        const path = await model.formatRemoteUri(`${folder}/${name}`, globalStore.get);
                        if (type === EntryManagerType.NewDirectory) {
                            await env.rpc.FileMkdirCommand(TabRpcClient, { info: { path } });
                        } else {
                            const existing = await env.rpc.FileInfoCommand(TabRpcClient, {info: {path}});
                            if (!existing.notfound) throw new Error(uiText("A file or folder with this name already exists.", "同名文件或文件夹已存在。"));
                            await env.rpc.FileCreateCommand(TabRpcClient, { info: { path, opts: { expectedsha256: "absent" } } });
                        }
                        setEntryManagerProps(undefined);
                        model.refreshCallback();
                        bumpFilesRefreshVersion();
                    } catch (e) { setErrorMsg({ status: uiText("Could not create entry", "创建失败"), text: String(e) }); }
                });
            },
        });
    }, [dirPath, env.rpc, model, setEntryManagerProps, setErrorMsg]);
    const newFile = useCallback((folder?: string) => chooseNewEntry(EntryManagerType.NewFile, folder), [chooseNewEntry]);
    const newDirectory = useCallback((folder?: string) => chooseNewEntry(EntryManagerType.NewDirectory, folder), [chooseNewEntry]);

    const handleFileContextMenu = useCallback(
        (e: any) => {
            e.preventDefault();
            e.stopPropagation();
            const menu: ContextMenuItem[] = [
                {
                    label: uiText("New File", "新建文件"),
                    click: () => {
                        newFile();
                    },
                },
                {
                    label: uiText("New Folder", "新建文件夹"),
                    click: () => {
                        newDirectory();
                    },
                },
                {
                    label: uiText("Upload Files…", "上传文件…"),
                    click: () => {
                        uploadInputRef.current?.click();
                    },
                },
                {
                    type: "separator",
                },
            ];
            addOpenMenuItems(menu, conn, finfo, {
                onDownloadFile: (remoteUri, downloadInfo) => {
                    fireAndForget(async () => {
                        await transferModel.startDownloadFile({
                            tabId: model.tabModel?.tabId,
                            rpc: env.rpc,
                            electron: env.electron,
                            sourcePath: remoteUri,
                            fileInfo: downloadInfo,
                            onComplete: model.refreshCallback,
                            onError: (error) =>
                                setErrorMsg({
                                    status: uiText("Download Failed", "下载失败"),
                                    text: localizeTransferError(error.message, isChinese),
                                    level: "error",
                                }),
                        });
                    });
                },
            });

            ContextMenuModel.getInstance().showContextMenu(menu, e);
        },
        [conn, env.electron, env.rpc, finfo, model, newDirectory, newFile, setErrorMsg, transferModel]
    );

    const startUpload = useCallback(
        (file: File) => {
            fireAndForget(async () => {
                await transferModel.startUploadFile({
                    tabId: model.tabModel?.tabId,
                    rpc: env.rpc,
                    file,
                    destinationDir: dirPath,
                    formatRemotePath: (path) => model.formatRemoteUri(path, globalStore.get),
                    onDuplicate: requestDuplicateDecision,
                    onComplete: (completed) => {
                        model.refreshCallback?.();
                        bumpFilesRefreshVersion();
                        if (completed) {
                            setRecentUpload({
                                ...completed,
                                remotePlatform: completed.remotePlatform ?? finfo?.remoteplatform,
                                homeDir: completed.homeDir ?? finfo?.homedir,
                            });
                            setUploadToast("");
                        }
                    },
                    onError: (error) =>
                        setErrorMsg({
                            status: uiText("Upload Failed", "上传失败"),
                            text: localizeTransferError(error.message, isUiChinese()),
                            level: "error",
                        }),
                });
            });
        },
        [dirPath, env.rpc, finfo?.homedir, finfo?.remoteplatform, model, requestDuplicateDecision, setErrorMsg, transferModel]
    );

    const handleNativeDragOver = useCallback(
        (event: React.DragEvent<HTMLDivElement>) => {
            if (!hasNativeFiles(event.dataTransfer) || dirPath === "") {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "copy";
            setNativeDragActive(true);
        },
        [dirPath]
    );

    const handleNativeDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
        const relatedTarget = event.relatedTarget as Node;
        if (relatedTarget != null && event.currentTarget.contains(relatedTarget)) {
            return;
        }
        setNativeDragActive(false);
    }, []);

    const handleNativeDrop = useCallback(
        (event: React.DragEvent<HTMLDivElement>) => {
            if (!hasNativeFiles(event.dataTransfer) || dirPath === "") {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            setNativeDragActive(false);
            Array.from(event.dataTransfer.files).forEach((file) => startUpload(file));
        },
        [dirPath, startUpload]
    );

    const drives = finfo?.drives ?? [];
    const isWinRemote = finfo?.remoteplatform === "windows" || isWindowsPathLike(dirPath, finfo?.remoteplatform);
    const activeDrive = useMemo(() => {
        if (!isWinRemote || !dirPath) {
            return "";
        }
        const stripped = dirPath.startsWith("/") ? dirPath.slice(1) : dirPath;
        const m = /^([A-Za-z]:)/.exec(stripped);
        return m ? m[1].toUpperCase() : "";
    }, [dirPath, isWinRemote]);
    const driveLabel = t("Windows Drives", "Windows 磁盘驱动器");
    const switchDrive = (drive: string) => fireAndForget(() => model.goHistory(`${drive}/`));
    const canGoUp = Boolean(dirPath && dirPath !== "/" && finfo?.dir && finfo.dir !== finfo.path);

    return (
        <Fragment>
            <div
                ref={refs.setReference}
                className={clsx("dir-table-container", nativeDragActive && "dir-native-drop-active")}
                onDragOver={handleNativeDragOver}
                onDragLeave={handleNativeDragLeave}
                onDrop={handleNativeDrop}
                onChangeCapture={(e) => {
                    const event = e as React.ChangeEvent<HTMLInputElement>;
                    if (event.target?.dataset?.ignoreDirSearch === "true") {
                        return;
                    }
                    if (!entryManagerProps && !activeDuplicate) {
                        setSearchText(event.target.value.toLowerCase());
                    }
                }}
                {...getReferenceProps()}
                onContextMenu={(e) => handleFileContextMenu(e)}
                onClick={() => setEntryManagerProps(undefined)}
            >
                <input
                    ref={uploadInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    data-ignore-dir-search="true"
                    onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        e.target.value = "";
                        files.forEach((f) => startUpload(f));
                    }}
                />
                <div
                    className="dir-toolbar flex shrink-0 items-center gap-0.5 border-b border-white/10 bg-white/[0.02] px-1 py-1 @min-[360px]:gap-1 @min-[360px]:px-2"
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        type="button"
                        className="dir-action disabled:opacity-40"
                        disabled={!canGoUp}
                        title={t("Parent Directory", "返回上级目录")}
                        onClick={() => fireAndForget(() => model.goParentDirectory({}))}
                    >
                        <i className="fa-solid fa-arrow-up" />
                    </button>
                    <button
                        type="button"
                        className="dir-action"
                        title={t("Home Directory (~)", "回到主目录 (~)")}
                        onClick={() => fireAndForget(() => model.goHistory("~"))}
                    >
                        <i className="fa-solid fa-house" />
                    </button>
                    {isWinRemote && drives.length > 0 && (
                        <div className="dir-drives flex shrink-0 items-center gap-0.5" role="group" aria-label={driveLabel}>
                            {drives.map((drv) => {
                                const upper = drv.toUpperCase();
                                return (
                                    <button
                                        key={upper}
                                        type="button"
                                        className={clsx(
                                            "h-[22px] w-6 cursor-pointer rounded font-mono text-[11px] transition-colors",
                                            upper === activeDrive
                                                ? "bg-accent/85 font-semibold text-primary"
                                                : "border border-white/15 text-secondary hover:bg-white/10 hover:text-primary"
                                        )}
                                        title={t(`Switch to drive ${upper}`, `切换到磁盘 ${upper}`)}
                                        onClick={() => switchDrive(upper)}
                                    >
                                        {upper}
                                    </button>
                                );
                            })}
                            <select
                                aria-label={driveLabel}
                                title={driveLabel}
                                value=""
                                data-ignore-dir-search="true"
                                className="hidden h-6 w-11 cursor-pointer rounded border border-white/15 bg-black/20 font-mono text-[11px] text-primary"
                                onKeyDown={(e) => e.stopPropagation()}
                                onChange={(e) => switchDrive(e.target.value)}
                            >
                                <option value="" disabled>
                                    {activeDrive || "…"}
                                </option>
                                {drives.map((drive) => (
                                    <option key={drive}>{drive.toUpperCase()}</option>
                                ))}
                            </select>
                        </div>
                    )}
                    <DirectoryPath model={model} info={finfo} />
                    <input
                        type="search"
                        value={searchText}
                        data-ignore-dir-search="true"
                        placeholder={t("Filter…", "筛选…")}
                        aria-label={t("Filter current directory", "筛选当前目录文件名")}
                        className="h-6 w-[clamp(62px,20cqw,112px)] min-w-0 shrink-0 rounded border border-white/15 bg-black/20 px-1.5 text-[11px] text-primary placeholder:text-secondary/70 focus:border-accent focus:outline-none"
                        onKeyDown={(e) => {
                            if (e.key === "Escape") {
                                setSearchText("");
                            }
                            e.stopPropagation();
                        }}
                        onChange={(e) => setSearchText(e.target.value)}
                    />
                    <button
                        type="button"
                        className="dir-action"
                        title={t("Upload Files", "上传文件到当前目录")}
                        onClick={() => uploadInputRef.current?.click()}
                    >
                        <i className="fa-solid fa-upload" />
                        <span className="ml-1 hidden @min-[460px]:inline">{t("Upload", "上传")}</span>
                    </button>
                    <button
                        type="button"
                        className="dir-action"
                        title={
                            showHiddenFiles
                                ? t("Hide dotfiles", "隐藏隐藏文件")
                                : t("Show dotfiles", "显示隐藏文件")
                        }
                        onClick={() => {
                            const next = !showHiddenFiles;
                            setShowHiddenFiles(next);
                            fireAndForget(() =>
                                env.rpc.SetConfigCommand(TabRpcClient, { "preview:showhiddenfiles": next })
                            );
                        }}
                    >
                        <i className={clsx("fa-solid", showHiddenFiles ? "fa-eye" : "fa-eye-slash")} />
                    </button>
                </div>
                {activeDuplicate && (
                    <div
                        role="dialog"
                        aria-label={t("File already exists", "同名文件已存在")}
                        className="flex shrink-0 flex-col gap-2 border-b border-yellow-500/40 bg-yellow-500/10 px-3 py-2 text-xs text-primary"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="font-medium">
                            {t(
                                `"${activeDuplicate.info.fileName}" already exists (${getBestUnit(activeDuplicate.info.existing?.size ?? 0)}).`,
                                `当前目录已存在“${activeDuplicate.info.fileName}”（${getBestUnit(activeDuplicate.info.existing?.size ?? 0)}）。`
                            )}
                        </div>
                        <label className="flex items-center gap-1.5">
                            <span className="shrink-0 text-secondary">{t("Save as:", "另存名称：")}</span>
                            <input
                                type="text"
                                value={duplicateRenameInput}
                                data-ignore-dir-search="true"
                                className="min-w-0 flex-1 rounded border border-white/20 bg-black/30 px-2 py-0.5 text-xs text-primary focus:border-accent focus:outline-none"
                                onKeyDown={(e) => e.stopPropagation()}
                                onChange={(e) => setDuplicateRenameInput(e.target.value)}
                            />
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                className="cursor-pointer rounded bg-accent/85 px-2.5 py-1 text-xs font-medium text-primary hover:bg-accent"
                                onClick={() =>
                                    answerDuplicateDecision({
                                        action: "rename",
                                        newName: duplicateRenameInput.trim() || activeDuplicate.info.suggestedName,
                                    })
                                }
                            >
                                {t("Rename & Upload", "改名上传")}
                            </button>
                            <button
                                type="button"
                                className="cursor-pointer rounded border border-white/20 px-2.5 py-1 text-xs text-primary hover:bg-white/10"
                                onClick={() => answerDuplicateDecision({ action: "skip" })}
                            >
                                {t("Skip", "跳过")}
                            </button>
                            <button
                                type="button"
                                className="cursor-pointer rounded border border-red-400/50 bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25"
                                onClick={() => answerDuplicateDecision({ action: "overwrite" })}
                            >
                                {t("Confirm Overwrite", "确认覆盖")}
                            </button>
                        </div>
                    </div>
                )}
                {recentUpload && (
                    <div
                        role="status"
                        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-accent/30 bg-accent/10 px-2.5 py-1.5 text-[11px] text-primary"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <span className="min-w-0 flex-1 truncate font-medium">
                            <i className="fa-solid fa-circle-check mr-1 text-accent" />
                            {t(`Uploaded ${recentUpload.fileName}`, `已上传 ${recentUpload.fileName}`)}
                        </span>
                        <button
                            type="button"
                            className="cursor-pointer rounded border border-white/20 px-1.5 py-0.5 hover:bg-white/10"
                            onClick={() =>
                                fireAndForget(async () => {
                                    const copied = await copyFileInfoNativePath({
                                        path: recentUpload.destinationPath,
                                        name: recentUpload.fileName,
                                        remoteplatform: recentUpload.remotePlatform,
                                        homedir: recentUpload.homeDir,
                                    });
                                    if (copied) {
                                        setUploadToast(t("Copied", "已复制"));
                                    }
                                })
                            }
                        >
                            {conn ? t("Copy Remote Path", "复制远端路径") : t("Copy Path", "复制路径")}
                        </button>
                        <button
                            type="button"
                            className="cursor-pointer rounded bg-accent/85 px-1.5 py-0.5 font-medium hover:bg-accent"
                            onClick={() =>
                                fireAndForget(async () => {
                                    const res = await insertFilePathIntoActiveTabTerminal(conn, {
                                        path: recentUpload.destinationPath,
                                        name: recentUpload.fileName,
                                        remoteplatform: recentUpload.remotePlatform,
                                        homedir: recentUpload.homeDir,
                                    });
                                    setUploadToast(
                                        res.inserted
                                            ? t("Inserted", "已插入终端")
                                            : t("Copied", "已复制")
                                    );
                                })
                            }
                        >
                            {t("Insert into Terminal", "插入到终端")}
                        </button>
                        {uploadToast && <span className="text-accent">{uploadToast}</span>}
                        <button
                            type="button"
                            className="cursor-pointer rounded px-1 py-0.5 text-secondary hover:text-primary"
                            aria-label={t("Dismiss", "关闭提示")}
                            onClick={() => {
                                setRecentUpload(null);
                                setUploadToast("");
                            }}
                        >
                            <i className="fa-solid fa-xmark" />
                        </button>
                    </div>
                )}
                <DirectoryTree
                    model={model}
                    data={unfilteredData}
                    search={searchText}
                    setSearch={setSearchText}
                    setSelectedPath={setSelectedEntry}
                    dirPath={dirPath}
                    refreshVersion={combinedRefreshSignal}
                    entryManagerOverlayPropsAtom={entryManagerPropsAtom}
                    newFile={newFile}
                    newDirectory={newDirectory}
                />
                {nativeDragActive && (
                    <div className="dir-upload-drop-overlay">
                        <i className="fa-solid fa-cloud-arrow-up" />
                        <span>{uiText("Drop files to upload", "拖入文件以上传")}</span>
                    </div>
                )}
            </div>
            {entryManagerProps && (
                <EntryManagerOverlay
                    {...entryManagerProps}
                    forwardRef={refs.setFloating}
                    style={floatingStyles}
                    getReferenceProps={getFloatingProps}
                    onCancel={() => setEntryManagerProps(undefined)}
                />
            )}
        </Fragment>
    );
}

export { DirectoryPreview };
