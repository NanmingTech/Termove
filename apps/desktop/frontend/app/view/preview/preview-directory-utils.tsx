// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { bumpFilesRefreshVersion } from "@/app/store/files-refresh";
import { isUiChinese, uiText } from "@/app/store/ui-language";
import { type CreateBlockPlacement } from "@/app/store/block-placement";
import { createBlock } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { PlatformMacOS } from "@/util/platformutil";
import { fireAndForget, isBlank } from "@/util/util";
import dayjs from "dayjs";
import React from "react";
import { type PreviewModel } from "./preview-model";

export const recursiveError = "recursive flag must be set for directory operations";
export const overwriteError = "set overwrite flag to delete the existing file";
export const mergeError = "set overwrite flag to delete the existing contents or set merge flag to merge the contents";

type DirectoryOpenModel = Pick<PreviewModel, "goHistory">;
type CreateBlockFn = (
    blockDef: BlockDef,
    magnified?: boolean,
    ephemeral?: boolean,
    placement?: CreateBlockPlacement
) => Promise<string>;
type NativePreviewElectron = {
    onQuicklook: (filePath: string) => void;
    openNativePath: (filePath: string) => void;
};

export const displaySuffixes = {
    B: " B",
    kB: " KB",
    MB: " MB",
    GB: " GB",
    TB: " TB",
    KiB: " KB",
    MiB: " MB",
    GiB: " GB",
    TiB: " TB",
};

export function getBestUnit(bytes: number, si = false, sigfig = 3): string {
    if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "-";
    if (bytes === 0) return "0 B";

    const units = si ? ["kB", "MB", "GB", "TB"] : ["KiB", "MiB", "GiB", "TiB"];
    const divisor = si ? 1000 : 1024;

    const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(divisor)), units.length);
    const unit = idx === 0 ? "B" : units[idx - 1];
    const value = bytes / Math.pow(divisor, idx);

    return `${parseFloat(value.toPrecision(sigfig))}${displaySuffixes[unit] ?? unit}`;
}

function padDay(day: number) {
    return String(day).padStart(2, " ");
}

export function getLastModifiedTime(unixMillis: number, isChinese = isUiChinese()): string {
    const file = dayjs(unixMillis);
    const now = dayjs();

    const day = padDay(file.date());
    const time = file.format("HH:mm");

    if (now.isSame(file, "year")) {
        if (isChinese) {
            return `${file.format("MM-DD")} ${time}`;
        }
        return `${file.format("MMM")} ${day} ${time}`;
    }

    return `${file.format("YYYY-MM-DD")}`;
}

const iconRegex = /^[a-z0-9- ]+$/;

export function isIconValid(icon: string): boolean {
    if (isBlank(icon)) {
        return false;
    }
    return icon.match(iconRegex) != null;
}

export function getSortIcon(sortType: string | boolean): React.ReactNode {
    switch (sortType) {
        case "asc":
            return <i className="fa-solid fa-chevron-up dir-table-head-direction"></i>;
        case "desc":
            return <i className="fa-solid fa-chevron-down dir-table-head-direction"></i>;
        default:
            return null;
    }
}

export function cleanMimetype(input: string): string {
    const truncated = input.split(";")[0];
    return truncated.trim();
}

export async function openDirectoryEntry(
    model: DirectoryOpenModel,
    path: string,
    isDir: boolean,
    connection: string,
    createBlockFn: CreateBlockFn = createBlock
) {
    if (isBlank(path)) {
        return;
    }
    if (isDir) {
        await model.goHistory(path);
        return;
    }
    const blockDef: BlockDef = {
        meta: {
            view: "preview",
            file: path,
            connection,
        },
    };
    await createBlockFn(blockDef, false, false, "preview");
}

export function openNativePreviewForPlatform(
    electron: NativePreviewElectron,
    platform: NodeJS.Platform,
    path: string
): boolean {
    if (isBlank(path)) {
        return false;
    }
    if (platform == PlatformMacOS) {
        electron.onQuicklook(path);
        return true;
    }
    electron.openNativePath(path);
    return true;
}

export function handleRename(
    model: PreviewModel,
    path: string,
    newPath: string,
    isDir: boolean,
    setErrorMsg: (msg: ErrorMsg) => void
) {
    fireAndForget(async () => {
        try {
            let srcuri = await model.formatRemoteUri(path, globalStore.get);
            if (isDir) {
                srcuri += "/";
            }
            await model.env.rpc.FileMoveCommand(TabRpcClient, {
                srcuri,
                desturi: await model.formatRemoteUri(newPath, globalStore.get),
            });
        } catch (e) {
            const errorText = `${e}`;
            console.warn(`Rename failed: ${errorText}`);
            const errorMsg: ErrorMsg = {
                status: uiText("Rename Failed", "重命名失败"),
                text: `${e}`,
            };
            setErrorMsg(errorMsg);
        }
        model.refreshCallback();
        bumpFilesRefreshVersion();
    });
}

export function handleFileDelete(
    model: PreviewModel,
    path: string,
    recursive: boolean,
    setErrorMsg: (msg: ErrorMsg) => void
) {
    fireAndForget(async () => {
        const formattedPath = await model.formatRemoteUri(path, globalStore.get);
        try {
            if (!window.confirm(uiText(`Permanently delete ${formattedPath}${recursive ? " and all of its contents" : ""}?`, `永久删除 ${formattedPath}${recursive ? " 及其全部内容" : ""}？`))) return;
            await model.env.rpc.FileDeleteCommand(TabRpcClient, {
                path: formattedPath,
                recursive,
            });
        } catch (e) {
            const errorText = `${e}`;
            console.warn(`Delete failed: ${errorText}`);
            let errorMsg: ErrorMsg;
            if (errorText.includes(recursiveError) && !recursive) {
                errorMsg = {
                    status: uiText("Confirm Delete Directory", "确认删除目录"),
                    text: uiText(`This directory contains files. Delete ${formattedPath} and its contents?`, `此目录非空。删除 ${formattedPath} 及其全部内容？`),
                    level: "warning",
                    buttons: [
                        {
                            text: uiText("Delete Recursively", "删除目录及其全部内容"),
                            onClick: () => handleFileDelete(model, path, true, setErrorMsg),
                        },
                    ],
                };
            } else {
                errorMsg = {
                    status: uiText("Delete Failed", "删除失败"),
                    text: `${e}`,
                };
            }
            setErrorMsg(errorMsg);
        }
        model.refreshCallback();
        bumpFilesRefreshVersion();
    });
}

export function makeDirectoryDefaultMenuItems(model: PreviewModel): ContextMenuItem[] {
    const defaultSort = globalStore.get(model.env.getSettingsKeyAtom("preview:defaultsort")) ?? "name";
    const showHiddenFiles = globalStore.get(model.showHiddenFiles) ?? true;
    return [
        {
            label: uiText("Directory Sort Order", "目录排序"),
            submenu: [
                {
                    label: uiText("Name", "名称"),
                    type: "checkbox",
                    checked: defaultSort === "name",
                    click: () =>
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:defaultsort": "name" })
                        ),
                },
                {
                    label: uiText("Last Modified", "修改时间"),
                    type: "checkbox",
                    checked: defaultSort === "modtime",
                    click: () =>
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:defaultsort": "modtime" })
                        ),
                },
            ],
        },
        {
            label: uiText("Show Hidden Files", "显示隐藏文件"),
            submenu: [
                {
                    label: uiText("On", "开启"),
                    type: "checkbox",
                    checked: showHiddenFiles,
                    click: () => {
                        globalStore.set(model.showHiddenFiles, true);
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:showhiddenfiles": true })
                        );
                    },
                },
                {
                    label: uiText("Off", "关闭"),
                    type: "checkbox",
                    checked: !showHiddenFiles,
                    click: () => {
                        globalStore.set(model.showHiddenFiles, false);
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:showhiddenfiles": false })
                        );
                    },
                },
            ],
        },
    ];
}
