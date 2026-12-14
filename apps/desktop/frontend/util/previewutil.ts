import {
    atoms,
    createBlock,
    getApi,
    getFocusedBlockId,
    globalStore,
    refocusNode,
    WOS,
} from "@/app/store/global";
import { uiText } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import {
    findTargetTerminalBlockId,
    sendPathToTerminalBlock,
    toNativeRemotePath,
} from "@/app/view/preview/preview-path-utils";
import { makeNativeLabel } from "./platformutil";
import { fireAndForget } from "./util";
import { formatRemoteUri } from "./waveutil";

type OpenMenuOptions = {
    onDownloadFile?: (remoteUri: string, finfo: FileInfo) => void;
    onPathActionDone?: (message: string) => void;
};

export async function copyFileInfoNativePath(finfo: FileInfo): Promise<string> {
    if (!finfo?.path) {
        return "";
    }
    const nativePath = toNativeRemotePath(finfo.path, finfo.remoteplatform, finfo.homedir);
    await navigator.clipboard.writeText(nativePath);
    return nativePath;
}

export async function insertFilePathIntoActiveTabTerminal(
    conn: string,
    finfo: FileInfo
): Promise<{ inserted: boolean; nativePath: string }> {
    const nativePath = toNativeRemotePath(finfo?.path ?? "", finfo?.remoteplatform, finfo?.homedir);
    if (!nativePath) {
        return { inserted: false, nativePath: "" };
    }
    const tabId = globalStore.get(atoms.staticTabId);
    const tab = tabId ? globalStore.get(WOS.getTermoveObjectAtom<Tab>(WOS.makeORef("tab", tabId))) : null;
    const focusedBlockId = getFocusedBlockId();
    const targetBlockId = findTargetTerminalBlockId(
        tab?.blockids,
        (id) => globalStore.get(WOS.getTermoveObjectAtom<Block>(WOS.makeORef("block", id))),
        conn,
        focusedBlockId
    );
    if (!targetBlockId) {
        await navigator.clipboard.writeText(nativePath);
        return { inserted: false, nativePath };
    }
    await sendPathToTerminalBlock(
        RpcApi,
        TabRpcClient,
        targetBlockId,
        finfo.path,
        finfo.remoteplatform,
        finfo.homedir
    );
    refocusNode(targetBlockId);
    return { inserted: true, nativePath };
}

export function addOpenMenuItems(
    menu: ContextMenuItem[],
    conn: string,
    finfo: FileInfo,
    opts: OpenMenuOptions = {}
): ContextMenuItem[] {
    if (!finfo) {
        return menu;
    }
    menu.push({
        type: "separator",
    });
    menu.push({
        label: conn ? uiText("Copy Remote Path", "复制远端路径") : uiText("Copy Full Path", "复制完整路径"),
        click: () =>
            fireAndForget(async () => {
                const copied = await copyFileInfoNativePath(finfo);
                if (copied) {
                    opts.onPathActionDone?.(uiText(`Copied path: ${copied}`, `已复制路径：${copied}`));
                }
            }),
    });
    menu.push({
        label: uiText("Insert Path into Terminal", "插入路径到当前终端"),
        click: () =>
            fireAndForget(async () => {
                const res = await insertFilePathIntoActiveTabTerminal(conn, finfo);
                if (!res.nativePath) {
                    return;
                }
                if (res.inserted) {
                    opts.onPathActionDone?.(
                        uiText(`Inserted into terminal: ${res.nativePath}`, `已插入到终端：${res.nativePath}`)
                    );
                } else {
                    opts.onPathActionDone?.(
                        uiText(
                            `No terminal open in this tab; copied path: ${res.nativePath}`,
                            `当前标签页未打开终端，已复制路径：${res.nativePath}`
                        )
                    );
                }
            }),
    });
    menu.push({
        type: "separator",
    });
    if (!conn) {
        menu.push({
            label: makeNativeLabel(true),
            click: () => {
                getApi().openNativePath(finfo.isdir ? finfo.path : finfo.dir);
            },
        });
        if (!finfo.isdir) {
            menu.push({
                label: makeNativeLabel(false),
                click: () => {
                    getApi().openNativePath(finfo.path);
                },
            });
        }
    } else if (!finfo.isdir) {
        menu.push({
            label: uiText("Download File", "下载到本地"),
            click: () => {
                const remoteUri = formatRemoteUri(finfo.path, conn);
                if (opts.onDownloadFile != null) {
                    opts.onDownloadFile(remoteUri, finfo);
                    return;
                }
                getApi().downloadFile(remoteUri);
            },
        });
    }
    menu.push({
        type: "separator",
    });
    if (!finfo.isdir) {
        menu.push({
            label: uiText("Open Preview in New Block", "在右侧新分栏预览"),
            click: () =>
                fireAndForget(async () => {
                    const blockDef: BlockDef = {
                        meta: {
                            view: "preview",
                            file: finfo.path,
                            connection: conn,
                        },
                    };
                    await createBlock(blockDef, false, false, "preview");
                }),
        });
    }
    menu.push({
        label: uiText("Open Terminal Here", "在此目录打开终端"),
        click: () => {
            const termBlockDef: BlockDef = {
                meta: {
                    controller: "shell",
                    view: "term",
                    "cmd:cwd": finfo.isdir ? finfo.path : finfo.dir,
                    connection: conn,
                },
            };
            fireAndForget(() => createBlock(termBlockDef));
        },
    });
    return menu;
}
