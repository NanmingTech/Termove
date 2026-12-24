// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { BlockModel } from "@/app/block/block-model";
import { computeConnColorNum } from "@/app/block/blockutil";
import { translateBackendConnError } from "@/app/block/connstatusoverlay";
import { TypeAheadModal } from "@/app/modals/typeaheadmodal";
import { ConnectionsModel } from "@/app/store/connections-model";
import {
    atoms,
    createBlock,
    getConnStatusAtom,
    getLocalHostDisplayNameAtom,
    globalStore,
    WOS,
} from "@/app/store/global";
import { globalRefocusWithTimeout } from "@/app/store/keymodel";
import { uiText, useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { NodeModel } from "@/layout/index";
import * as keyutil from "@/util/keyutil";
import * as util from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";
import { changeBlockConnection, formatSshConnectionLabel } from "./conntypeahead-utils";

// newConnList -> connList => filteredList -> remoteItems -> sortedRemoteItems => remoteSuggestion
// filteredList -> createNew

function filterConnections(
    connList: Array<string>,
    connSelected: string,
    fullConfig: FullConfigType,
    filterOutNowsh: boolean
): Array<string> {
    const connectionsConfig = fullConfig?.connections;
    const query = connSelected.toLowerCase();
    return connList.filter((conn) => {
        const cfg = connectionsConfig?.[conn];
        const hidden = cfg?.["display:hidden"] ?? false;
        const wshEnabled = cfg?.["conn:wshenabled"] ?? true;
        const label = formatSshConnectionLabel(conn, cfg);
        const matches = conn.includes(connSelected) || label.toLowerCase().includes(query);
        return matches && !hidden && (wshEnabled || !filterOutNowsh);
    });
}

function sortConnSuggestionItems(
    connSuggestions: Array<SuggestionConnectionItem>,
    fullConfig: FullConfigType
): Array<SuggestionConnectionItem> {
    const connectionsConfig = fullConfig.connections;
    return connSuggestions.sort((itemA: SuggestionConnectionItem, itemB: SuggestionConnectionItem) => {
        const connNameA = itemA.value;
        const connNameB = itemB.value;
        const valueA = connectionsConfig?.[connNameA]?.["display:order"] ?? 0;
        const valueB = connectionsConfig?.[connNameB]?.["display:order"] ?? 0;
        return valueA - valueB;
    });
}

function createRemoteSuggestionItems(
    filteredList: Array<string>,
    connection: string,
    connStatusMap: Map<string, ConnStatus>,
    fullConfig?: FullConfigType
): Array<SuggestionConnectionItem> {
    return filteredList.map((connName) => {
        const connStatus = connStatusMap.get(connName);
        const connColorNum = computeConnColorNum(connStatus);
        const item: SuggestionConnectionItem = {
            status: "connected",
            icon: "arrow-right-arrow-left",
            iconColor:
                connStatus?.status == "connected" ? `var(--conn-icon-color-${connColorNum})` : "var(--grey-text-color)",
            value: connName,
            label: formatSshConnectionLabel(connName, fullConfig?.connections?.[connName]),
            current: connName == connection,
        };
        return item;
    });
}

function createWslSuggestionItems(
    filteredList: Array<string>,
    connection: string,
    connStatusMap: Map<string, ConnStatus>
): Array<SuggestionConnectionItem> {
    return filteredList.map((connName) => {
        const connStatus = connStatusMap.get(`wsl://${connName}`);
        const connColorNum = computeConnColorNum(connStatus);
        const item: SuggestionConnectionItem = {
            status: "connected",
            icon: "arrow-right-arrow-left",
            iconColor:
                connStatus?.status == "connected" ? `var(--conn-icon-color-${connColorNum})` : "var(--grey-text-color)",
            value: "wsl://" + connName,
            label: "wsl://" + connName,
            current: "wsl://" + connName == connection,
        };
        return item;
    });
}

function createFilteredLocalSuggestionItem(
    localName: string,
    connection: string,
    connSelected: string
): Array<SuggestionConnectionItem> {
    if (localName.includes(connSelected)) {
        const localSuggestion: SuggestionConnectionItem = {
            status: "connected",
            icon: "laptop",
            iconColor: "var(--grey-text-color)",
            value: "",
            label: localName,
            current: util.isBlank(connection),
        };
        return [localSuggestion];
    }
    return [];
}

function getReconnectItem(
    connStatus: ConnStatus,
    connSelected: string,
    blockId: string,
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>
): SuggestionConnectionItem | null {
    if (connSelected != "" || (connStatus.status != "disconnected" && connStatus.status != "error")) {
        return null;
    }
    const reconnectSuggestionItem: SuggestionConnectionItem = {
        status: "connected",
        icon: "arrow-right-arrow-left",
        iconColor: "var(--grey-text-color)",
        label: uiText(`Reconnect to ${connStatus.connection}`, `重新连接 ${connStatus.connection}`),
        value: "",
        onSelect: async (_: string) => {
            globalStore.set(changeConnModalAtom, false);
            const prtn = RpcApi.ConnConnectCommand(
                TabRpcClient,
                { host: connStatus.connection, logblockid: blockId },
                { timeout: 60000 }
            );
            prtn.catch((e) => console.log("error reconnecting", connStatus.connection, e));
        },
    };
    return reconnectSuggestionItem;
}

function getLocalSuggestions(
    localName: string,
    connList: Array<string>,
    connection: string,
    connSelected: string,
    connStatusMap: Map<string, ConnStatus>,
    fullConfig: FullConfigType,
    filterOutNowsh: boolean,
    hasGitBash: boolean
): SuggestionConnectionScope | null {
    const wslFiltered = filterConnections(connList, connSelected, fullConfig, filterOutNowsh);
    const wslSuggestionItems = createWslSuggestionItems(wslFiltered, connection, connStatusMap);
    const localSuggestionItem = createFilteredLocalSuggestionItem(localName, connection, connSelected);

    const gitBashItems: Array<SuggestionConnectionItem> = [];
    if (hasGitBash && "Git Bash".toLowerCase().includes(connSelected.toLowerCase())) {
        gitBashItems.push({
            status: "connected",
            icon: "laptop",
            iconColor: "var(--grey-text-color)",
            value: "local:gitbash",
            label: "Git Bash",
            current: connection === "local:gitbash",
        });
    }

    const combinedSuggestionItems = [...localSuggestionItem, ...gitBashItems, ...wslSuggestionItems];
    const sortedSuggestionItems = sortConnSuggestionItems(combinedSuggestionItems, fullConfig);
    if (sortedSuggestionItems.length == 0) {
        return null;
    }
    const localSuggestions: SuggestionConnectionScope = {
        headerText: uiText("Local", "本机"),
        items: sortedSuggestionItems,
    };
    return localSuggestions;
}

function getRemoteSuggestions(
    connList: Array<string>,
    connection: string,
    connSelected: string,
    connStatusMap: Map<string, ConnStatus>,
    fullConfig: FullConfigType,
    filterOutNowsh: boolean
): SuggestionConnectionScope | null {
    const internalKeys = Object.keys(fullConfig?.connections ?? {}).filter(
        (key) => key && !util.isLocalConnName(key) && !key.startsWith("wsl://")
    );
    const mergedConnList = [...new Set([...connList, ...internalKeys])];
    const filtered = filterConnections(mergedConnList, connSelected, fullConfig, filterOutNowsh);
    const suggestionItems = createRemoteSuggestionItems(filtered, connection, connStatusMap, fullConfig);
    const sortedSuggestionItems = sortConnSuggestionItems(suggestionItems, fullConfig);
    if (sortedSuggestionItems.length == 0) {
        return null;
    }
    const remoteSuggestions: SuggestionConnectionScope = {
        headerText: uiText("Remote", "远程主机"),
        items: sortedSuggestionItems,
    };
    return remoteSuggestions;
}

function getDisconnectItem(
    connection: string,
    connStatusMap: Map<string, ConnStatus>,
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>
): SuggestionConnectionItem | null {
    if (util.isLocalConnName(connection)) {
        return null;
    }
    const connStatus = connStatusMap.get(connection);
    if (!connStatus || connStatus.status != "connected") {
        return null;
    }
    const disconnectSuggestionItem: SuggestionConnectionItem = {
        status: "connected",
        icon: "xmark",
        iconColor: "var(--grey-text-color)",
        label: uiText(`Disconnect ${connStatus.connection}`, `断开连接 ${connStatus.connection}`),
        value: "",
        onSelect: async (_: string) => {
            globalStore.set(changeConnModalAtom, false);
            const prtn = RpcApi.ConnDisconnectCommand(TabRpcClient, connection, { timeout: 60000 });
            prtn.catch((e) => console.log("error disconnecting", connStatus.connection, e));
        },
    };
    return disconnectSuggestionItem;
}

function getConnectionsEditItem(
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>,
    connSelected: string
): SuggestionConnectionItem | null {
    if (connSelected != "") {
        return null;
    }
    const connectionsEditItem: SuggestionConnectionItem = {
        status: "disconnected",
        icon: "gear",
        iconColor: "var(--grey-text-color)",
        value: "Edit Connections",
        label: uiText("Edit Connections", "管理连接与 SSH 主机…"),
        onSelect: () => {
            util.fireAndForget(async () => {
                globalStore.set(changeConnModalAtom, false);
                const blockDef: BlockDef = {
                    meta: {
                        view: "waveconfig",
                        file: "connections.json",
                    },
                };
                await createBlock(blockDef, false, true);
            });
        },
    };
    return connectionsEditItem;
}

function getNewConnectionSuggestionItem(
    connSelected: string,
    localName: string,
    remoteConns: Array<string>,
    wslConns: Array<string>,
    changeConnection: (connName: string) => Promise<void>,
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>
): SuggestionConnectionItem | null {
    const allCons = ["", localName, ...remoteConns, ...wslConns];
    if (allCons.includes(connSelected)) {
        // do not offer to create a new connection if one
        // with the exact name already exists
        return null;
    }
    const newConnectionSuggestion: SuggestionConnectionItem = {
        status: "connected",
        icon: "plus",
        iconColor: "var(--grey-text-color)",
        label: uiText(`${connSelected} (New Connection)`, `${connSelected}（新建连接）`),
        value: "",
        onSelect: (_: string) => {
            changeConnection(connSelected);
            globalStore.set(changeConnModalAtom, false);
        },
    };
    return newConnectionSuggestion;
}

const ChangeConnectionBlockModal = React.memo(
    ({
        blockId,
        viewModel,
        blockRef,
        connBtnRef,
        changeConnModalAtom,
        nodeModel,
    }: {
        blockId: string;
        viewModel: ViewModel;
        blockRef: React.RefObject<HTMLDivElement>;
        connBtnRef: React.RefObject<HTMLElement>;
        changeConnModalAtom: jotai.PrimitiveAtom<boolean>;
        nodeModel: NodeModel;
    }) => {
        const t = useUiText();
        const isChinese = useIsUiChinese();
        const [connSelected, setConnSelected] = React.useState("");
        const changeConnModalOpen = jotai.useAtomValue(changeConnModalAtom);
        const [blockData] = WOS.useTermoveObjectValue<Block>(WOS.makeORef("block", blockId));
        const connection = blockData?.meta?.connection;
        const connStatusAtom = getConnStatusAtom(connection);
        const connStatus = jotai.useAtomValue(connStatusAtom);
        const [connList, setConnList] = React.useState<Array<string>>([]);
        const [wslList, setWslList] = React.useState<Array<string>>([]);
        const allConnStatus = jotai.useAtomValue(atoms.allConnStatus);
        const [rowIndex, setRowIndex] = React.useState(0);
        const connStatusMap = new Map<string, ConnStatus>();
        const fullConfig = jotai.useAtomValue(atoms.fullConfigAtom);
        let filterOutNowsh = util.useAtomValueSafe(viewModel.filterOutNowsh) ?? true;
        const hasGitBash = jotai.useAtomValue(ConnectionsModel.getInstance().hasGitBashAtom);
        const localName = jotai.useAtomValue(getLocalHostDisplayNameAtom());

        let maxActiveConnNum = 1;
        for (const conn of allConnStatus) {
            if (conn.activeconnnum > maxActiveConnNum) {
                maxActiveConnNum = conn.activeconnnum;
            }
            connStatusMap.set(conn.connection, conn);
        }
        React.useEffect(() => {
            if (!changeConnModalOpen) {
                setConnList([]);
                return;
            }
            const prtn = RpcApi.ConnListCommand(TabRpcClient, { timeout: 2000 });
            prtn.then((newConnList) => {
                setConnList(newConnList ?? []);
            }).catch((e) => console.log("unable to load conn list from backend. using blank list: ", e));
            const p2rtn = RpcApi.WslListCommand(TabRpcClient, { timeout: 2000 });
            p2rtn
                .then((newWslList) => {
                    console.log(newWslList);
                    setWslList(newWslList ?? []);
                })
                .catch((e) => {
                    // removing this log and failing silentyly since it will happen
                    // if a system isn't using the wsl. and would happen every time the
                    // typeahead was opened. good candidate for verbose log level.
                    //console.log("unable to load wsl list from backend. using blank list: ", e)
                });
        }, [changeConnModalOpen, fullConfig?.connections]);

        const effectiveConnList = React.useMemo(() => {
            const configKeys = Object.keys(fullConfig?.connections ?? {}).filter(
                (key) => !key.startsWith("wsl://") && !util.isLocalConnName(key)
            );
            return Array.from(new Set([...configKeys, ...connList]));
        }, [fullConfig?.connections, connList]);

        React.useEffect(() => {
            BlockModel.getInstance().setBlockInputLocked(blockId, changeConnModalOpen);
            return () => {
                BlockModel.getInstance().setBlockInputLocked(blockId, false);
            };
        }, [blockId, changeConnModalOpen]);

        const currentHostLabel = React.useMemo(() => {
            if (util.isLocalConnName(connection)) {
                if (connection === "local:gitbash") {
                    return "Git Bash";
                }
                return localName ? `${t("Local", "本机")} (${localName})` : t("Local", "本机");
            }
            return formatSshConnectionLabel(connection, fullConfig?.connections?.[connection]);
        }, [connection, localName, fullConfig?.connections, t]);

        const changeConnection = React.useCallback(
            async (connName: string) => {
                const targetLabel = util.isLocalConnName(connName)
                    ? connName === "local:gitbash"
                        ? "Git Bash"
                        : localName || t("Local", "本机")
                    : connName;
                if (!util.isLocalConnName(connName) && connName !== (blockData?.meta?.connection ?? "")) {
                    BlockModel.getInstance().setBlockConnSwitchState(blockId, {
                        blockId,
                        targetConn: connName,
                        currentHostLabel,
                        status: "connecting",
                        updatedAt: Date.now(),
                    });
                }
                try {
                    await changeBlockConnection({
                        rpc: RpcApi,
                        rpcClient: TabRpcClient,
                        blockId,
                        blockORef: WOS.makeORef("block", blockId),
                        blockMeta: blockData?.meta,
                        connName,
                    });
                    BlockModel.getInstance().setBlockConnSwitchState(blockId, null);
                } catch (e) {
                    const rawMessage = e instanceof Error ? e.message : String(e ?? "");
                    const friendlyError = translateBackendConnError(rawMessage, isChinese) || rawMessage;
                    BlockModel.getInstance().setBlockConnSwitchState(blockId, {
                        blockId,
                        targetConn: targetLabel,
                        currentHostLabel,
                        status: "error",
                        error:
                            friendlyError ||
                            t(
                                "Connection failed. Check host, port, network, and credentials.",
                                "连接失败，请检查主机地址、端口、网络与凭据。"
                            ),
                        updatedAt: Date.now(),
                    });
                    console.log("error connecting", blockId, connName, e);
                }
            },
            [blockId, blockData, currentHostLabel, isChinese, localName, t]
        );

        const reconnectSuggestionItem = getReconnectItem(connStatus, connSelected, blockId, changeConnModalAtom);
        const localSuggestions = getLocalSuggestions(
            localName,
            wslList,
            connection,
            connSelected,
            connStatusMap,
            fullConfig,
            filterOutNowsh,
            hasGitBash
        );
        const remoteSuggestions = getRemoteSuggestions(
            effectiveConnList,
            connection,
            connSelected,
            connStatusMap,
            fullConfig,
            filterOutNowsh
        );
        const connectionsEditItem = getConnectionsEditItem(changeConnModalAtom, connSelected);
        const disconnectItem = getDisconnectItem(connection, connStatusMap, changeConnModalAtom);
        const newConnectionSuggestionItem = getNewConnectionSuggestionItem(
            connSelected,
            localName,
            effectiveConnList,
            wslList,
            changeConnection,
            changeConnModalAtom
        );

        const suggestions: Array<SuggestionsType> = [
            ...(reconnectSuggestionItem ? [reconnectSuggestionItem] : []),
            ...(localSuggestions ? [localSuggestions] : []),
            ...(remoteSuggestions ? [remoteSuggestions] : []),
            ...(disconnectItem ? [disconnectItem] : []),
            ...(connectionsEditItem ? [connectionsEditItem] : []),
            ...(newConnectionSuggestionItem ? [newConnectionSuggestionItem] : []),
        ];

        let selectionList: Array<SuggestionConnectionItem> = suggestions.flatMap((item) => {
            if ("items" in item) {
                return item.items;
            }
            return item;
        });

        // quick way to change icon color when highlighted
        selectionList = selectionList.map((item, index) => {
            if (index == rowIndex && item.iconColor == "var(--grey-text-color)") {
                item.iconColor = "var(--main-text-color)";
            }
            return item;
        });

        const handleTypeAheadKeyDown = React.useCallback(
            (waveEvent: TermoveKeyboardEvent): boolean => {
                if (keyutil.checkKeyPressed(waveEvent, "Enter")) {
                    const rowItem = selectionList[rowIndex];
                    if (!rowItem) return true;
                    if ("onSelect" in rowItem && rowItem.onSelect) {
                        rowItem.onSelect(rowItem.value);
                    } else {
                        changeConnection(rowItem.value);
                        globalStore.set(changeConnModalAtom, false);
                        globalRefocusWithTimeout(10);
                    }
                    setRowIndex(0);
                    return true;
                }
                if (keyutil.checkKeyPressed(waveEvent, "Escape")) {
                    globalStore.set(changeConnModalAtom, false);
                    setConnSelected("");
                    globalRefocusWithTimeout(10);
                    return true;
                }
                if (keyutil.checkKeyPressed(waveEvent, "ArrowUp")) {
                    setRowIndex((idx) => Math.max(idx - 1, 0));
                    return true;
                }
                if (keyutil.checkKeyPressed(waveEvent, "ArrowDown")) {
                    setRowIndex((idx) => Math.min(idx + 1, selectionList.length - 1));
                    return true;
                }
                setRowIndex(0);
                return false;
            },
            [changeConnModalAtom, viewModel, blockId, connSelected, selectionList]
        );
        React.useEffect(() => {
            // this is specifically for the case when the list shrinks due
            // to a search filter
            setRowIndex((idx) => Math.min(idx, selectionList.flat().length - 1));
        }, [selectionList, setRowIndex]);
        // this check was also moved to BlockFrame to prevent all the above code from running unnecessarily
        if (!changeConnModalOpen) {
            return null;
        }
        return (
            <TypeAheadModal
                blockRef={blockRef}
                anchorRef={connBtnRef}
                suggestions={suggestions}
                onSelect={(selected: string) => {
                    changeConnection(selected);
                    globalStore.set(changeConnModalAtom, false);
                    globalRefocusWithTimeout(10);
                }}
                selectIndex={rowIndex}
                autoFocus={true}
                onKeyDown={(e) => keyutil.keydownWrapper(handleTypeAheadKeyDown)(e)}
                onChange={(current: string) => setConnSelected(current)}
                value={connSelected}
                label={t("Connect to (username@host)...", "连接到（用户名@主机地址）…")}
                onClickBackdrop={() => globalStore.set(changeConnModalAtom, false)}
            />
        );
    }
);

export { ChangeConnectionBlockModal };
