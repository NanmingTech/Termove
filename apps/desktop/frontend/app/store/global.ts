// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import {
    DropDirection,
    getLayoutModelForStaticTab,
    LayoutTreeActionType,
    LayoutTreeInsertNodeAction,
    newLayoutNode,
} from "@/layout/index";
import {
    DefaultNodeSize,
    LayoutTreeReplaceNodeAction,
    LayoutTreeSplitHorizontalAction,
    LayoutTreeSplitVerticalAction,
} from "@/layout/lib/types";
import { getWebServerEndpoint } from "@/util/endpoints";
import { fetch } from "@/util/fetchutil";
import { setPlatform } from "@/util/platformutil";
import {
    base64ToString,
    deepCompareReturnPrev,
    fireAndForget,
    getPrefixedSettings,
    isBlank,
    isLocalConnName,
    isWslConnName,
    NullAtom,
} from "@/util/util";
import { atom, Atom, PrimitiveAtom, useAtomValue } from "jotai";
import { setupBadgesSubscription } from "./badge";
import { createBlockAtLayoutPositionWithDeps } from "./block-drop";
import {
    applyInheritedBlockLocation,
    CreateBlockPlacement,
    getPlacementForBlockDef,
    makeCreateBlockPlacementAction,
} from "./block-placement";
import { atoms, blockComponentModelMap, ConnStatusMapAtom, initGlobalAtoms, orefAtomCache } from "./global-atoms";
import { globalStore } from "./jotaiStore";
import { modalsModel } from "./modalmodel";
import { ClientService, ObjectService } from "./services";
import { isPreviewWindow } from "./windowtype";
import * as WOS from "./wos";
import { getFileSubject, waveEventSubscribeSingle } from "./wps";

let globalPrimaryTabStartup: boolean = false;

function initGlobal(initOpts: GlobalInitOptions) {
    globalPrimaryTabStartup = initOpts.primaryTabStartup ?? false;
    setPlatform(initOpts.platform);
    initGlobalAtoms(initOpts);
    try {
        getApi().onMenuItemAbout(() => {
            modalsModel.pushModal("AboutModal");
        });
    } catch (e) {
        console.log("failed to initialize onMenuItemAbout handler", e);
    }
}

function initGlobalTermoveEventSubs(initOpts: TermoveInitOpts) {
    waveEventSubscribeSingle({
        eventType: "waveobj:update",
        handler: (event) => {
            // console.log("waveobj:update wave event handler", event);
            WOS.updateTermoveObject(event.data);
        },
    });
    waveEventSubscribeSingle({
        eventType: "config",
        handler: (event) => {
            // console.log("config wave event handler", event);
            globalStore.set(atoms.fullConfigAtom, event.data.fullconfig);
        },
    });
    waveEventSubscribeSingle({
        eventType: "waveai:modeconfig",
        handler: (event) => {
            globalStore.set(atoms.waveaiModeConfigAtom, event.data.configs);
        },
    });
    waveEventSubscribeSingle({
        eventType: "userinput",
        handler: (event) => {
            // console.log("userinput event handler", event);
            modalsModel.pushModal("UserInputModal", { ...event.data });
        },
        scope: initOpts.windowId,
    });
    waveEventSubscribeSingle({
        eventType: "blockfile",
        handler: (event) => {
            // console.log("blockfile event update", event);
            const fileSubject = getFileSubject(event.data.zoneid, event.data.filename);
            if (fileSubject != null) {
                fileSubject.next(event.data);
            }
        },
    });
    waveEventSubscribeSingle({
        eventType: "waveai:ratelimit",
        handler: (event) => {
            globalStore.set(atoms.waveAIRateLimitInfoAtom, event.data);
        },
    });
    setupBadgesSubscription();
}

const blockCache = new Map<string, Map<string, any>>();

function useBlockCache<T>(blockId: string, name: string, makeFn: () => T): T {
    let blockMap = blockCache.get(blockId);
    if (blockMap == null) {
        blockMap = new Map<string, any>();
        blockCache.set(blockId, blockMap);
    }
    let value = blockMap.get(name);
    if (value == null) {
        value = makeFn();
        blockMap.set(name, value);
    }
    return value as T;
}

function getBlockMetaKeyAtom<T extends keyof MetaType>(blockId: string, key: T): Atom<MetaType[T]> {
    const blockCache = getSingleBlockAtomCache(blockId);
    const metaAtomName = "#meta-" + key;
    let metaAtom = blockCache.get(metaAtomName);
    if (metaAtom != null) {
        return metaAtom;
    }
    metaAtom = atom((get) => {
        const blockAtom = WOS.getTermoveObjectAtom(WOS.makeORef("block", blockId));
        const blockData = get(blockAtom);
        return blockData?.meta?.[key];
    });
    blockCache.set(metaAtomName, metaAtom);
    return metaAtom;
}

function getTabMetaKeyAtom<T extends keyof MetaType>(tabId: string, key: T): Atom<MetaType[T]> {
    return getOrefMetaKeyAtom(WOS.makeORef("tab", tabId), key);
}

function getOrefMetaKeyAtom<T extends keyof MetaType>(oref: string, key: T): Atom<MetaType[T]> {
    const orefCache = getSingleOrefAtomCache(oref);
    const metaAtomName = "#meta-" + key;
    let metaAtom = orefCache.get(metaAtomName);
    if (metaAtom != null) {
        return metaAtom;
    }
    metaAtom = atom((get) => {
        const objAtom = WOS.getTermoveObjectAtom(oref);
        const objData = get(objAtom);
        return objData?.meta?.[key];
    });
    orefCache.set(metaAtomName, metaAtom);
    return metaAtom;
}

function useOrefMetaKeyAtom<T extends keyof MetaType>(oref: string, key: T): MetaType[T] {
    return useAtomValue(getOrefMetaKeyAtom(oref, key));
}

function getConnConfigKeyAtom<T extends keyof ConnKeywords>(connName: string, key: T): Atom<ConnKeywords[T]> {
    if (isPreviewWindow()) return NullAtom as Atom<ConnKeywords[T]>;
    const connCache = getSingleConnAtomCache(connName);
    const keyAtomName = "#conn-" + key;
    let keyAtom = connCache.get(keyAtomName);
    if (keyAtom != null) {
        return keyAtom;
    }
    keyAtom = atom((get) => {
        const fullConfig = get(atoms.fullConfigAtom);
        return fullConfig.connections?.[connName]?.[key];
    });
    connCache.set(keyAtomName, keyAtom);
    return keyAtom;
}

const settingsAtomCache = new Map<string, Atom<any>>();

function getOverrideConfigAtom<T extends keyof SettingsType>(blockId: string, key: T): Atom<SettingsType[T]> {
    if (isPreviewWindow()) return NullAtom as Atom<SettingsType[T]>;
    const blockCache = getSingleBlockAtomCache(blockId);
    const overrideAtomName = "#settingsoverride-" + key;
    let overrideAtom = blockCache.get(overrideAtomName);
    if (overrideAtom != null) {
        return overrideAtom;
    }
    overrideAtom = atom((get) => {
        const blockMetaKeyAtom = getBlockMetaKeyAtom(blockId, key as any);
        const metaKeyVal = get(blockMetaKeyAtom);
        if (metaKeyVal != null) {
            return metaKeyVal;
        }
        const connNameAtom = getBlockMetaKeyAtom(blockId, "connection");
        const connName = get(connNameAtom);
        const connConfigKeyAtom = getConnConfigKeyAtom(connName, key as any);
        const connConfigKeyVal = get(connConfigKeyAtom);
        if (connConfigKeyVal != null) {
            return connConfigKeyVal;
        }
        const settingsKeyAtom = getSettingsKeyAtom(key);
        const settingsVal = get(settingsKeyAtom);
        if (settingsVal != null) {
            return settingsVal;
        }
        return null;
    });
    blockCache.set(overrideAtomName, overrideAtom);
    return overrideAtom;
}

function useOverrideConfigAtom<T extends keyof SettingsType>(blockId: string | null, key: T): SettingsType[T] {
    if (blockId == null) {
        return useAtomValue(getSettingsKeyAtom(key));
    }
    return useAtomValue(getOverrideConfigAtom(blockId, key));
}

function getSettingsKeyAtom<T extends keyof SettingsType>(key: T): Atom<SettingsType[T]> {
    if (isPreviewWindow()) return NullAtom as Atom<SettingsType[T]>;
    let settingsKeyAtom = settingsAtomCache.get(key) as Atom<SettingsType[T]>;
    if (settingsKeyAtom == null) {
        settingsKeyAtom = atom((get) => {
            if (atoms?.settingsAtom == null) {
                return null;
            }
            const settings = get(atoms.settingsAtom);
            if (settings == null) {
                return null;
            }
            return settings[key];
        });
        settingsAtomCache.set(key, settingsKeyAtom);
    }
    return settingsKeyAtom;
}

function useSettingsKeyAtom<T extends keyof SettingsType>(key: T): SettingsType[T] {
    return useAtomValue(getSettingsKeyAtom(key));
}

const configBackgroundAtomCache = new Map<string, Atom<BackgroundConfigType>>();

function getConfigBackgroundAtom(bgKey: string | null): Atom<BackgroundConfigType> {
    if (isPreviewWindow() || bgKey == null) return NullAtom as Atom<BackgroundConfigType>;
    let bgAtom = configBackgroundAtomCache.get(bgKey);
    if (bgAtom == null) {
        bgAtom = atom((get) => {
            const fullConfig = get(atoms.fullConfigAtom);
            return fullConfig.backgrounds?.[bgKey];
        });
        configBackgroundAtomCache.set(bgKey, bgAtom);
    }
    return bgAtom;
}

function getSettingsPrefixAtom(prefix: string): Atom<SettingsType> {
    if (isPreviewWindow()) return NullAtom as Atom<SettingsType>;
    let settingsPrefixAtom = settingsAtomCache.get(prefix + ":");
    if (settingsPrefixAtom == null) {
        // create a stable, closured reference to use as the deepCompareReturnPrev key
        const cacheKey = {};
        settingsPrefixAtom = atom((get) => {
            const settings = get(atoms.settingsAtom);
            const newValue = getPrefixedSettings(settings, prefix);
            return deepCompareReturnPrev(cacheKey, newValue);
        });
        settingsAtomCache.set(prefix + ":", settingsPrefixAtom);
    }
    return settingsPrefixAtom;
}

function getSingleBlockAtomCache(blockId: string): Map<string, Atom<any>> {
    const blockORef = WOS.makeORef("block", blockId);
    return getSingleOrefAtomCache(blockORef);
}

function getSingleConnAtomCache(connName: string): Map<string, Atom<any>> {
    // this is not a real "oref", but it will work for the cache.
    const connORef = WOS.makeORef("conn", connName);
    return getSingleOrefAtomCache(connORef);
}

function getSingleOrefAtomCache(oref: string): Map<string, Atom<any>> {
    let orefCache = orefAtomCache.get(oref);
    if (orefCache == null) {
        orefCache = new Map<string, Atom<any>>();
        orefAtomCache.set(oref, orefCache);
    }
    return orefCache;
}

// this function should be kept up to date with IsBlockTermDurable in pkg/jobcontroller/jobcontroller.go
// Note: null/false both map to false in the Go code, but this returns a special null value
// to indicate when the block is not even eligible to be durable
function getBlockTermDurableAtom(blockId: string): Atom<null | boolean> {
    const blockCache = getSingleBlockAtomCache(blockId);
    const durableAtomName = "#termdurable";
    let durableAtom = blockCache.get(durableAtomName);
    if (durableAtom != null) {
        return durableAtom;
    }
    durableAtom = atom((get) => {
        const blockAtom = WOS.getTermoveObjectAtom<Block>(WOS.makeORef("block", blockId));
        const block = get(blockAtom);

        if (block == null) {
            return null;
        }

        // Check if view is "term", and controller is "shell"
        if (block.meta?.view != "term" || block.meta?.controller != "shell") {
            return null;
        }

        // 1. Check if block has a JobId
        if (block.jobid != null && block.jobid != "") {
            return true;
        }

        // 2. Check if connection is local or WSL (not eligible for durability)
        const connName = block.meta?.connection ?? "";
        if (isLocalConnName(connName) || isWslConnName(connName)) {
            return null;
        }

        // 3. Check config hierarchy: blockmeta → connection → global (default true)
        const durableConfigAtom = getOverrideConfigAtom(blockId, "term:durable");
        const durableConfig = get(durableConfigAtom);
        if (durableConfig != null) {
            return durableConfig;
        }

        // Default to true for non-local connections
        return true;
    });
    blockCache.set(durableAtomName, durableAtom);
    return durableAtom;
}

function useBlockAtom<T>(blockId: string, name: string, makeFn: () => Atom<T>): Atom<T> {
    const blockCache = getSingleBlockAtomCache(blockId);
    let atom = blockCache.get(name);
    if (atom == null) {
        atom = makeFn();
        blockCache.set(name, atom);
    }
    return atom as Atom<T>;
}

/**
 * Safely read an atom value, returning null if the atom is null.
 */
function readAtom<T>(atom: Atom<T>): T {
    if (atom == null) {
        return null;
    }
    return globalStore.get(atom);
}

/**
 * Get the preload api.
 */
function getApi(): ElectronApi {
    return (window as any).api;
}

async function createBlockSplitHorizontally(
    blockDef: BlockDef,
    targetBlockId: string,
    position: "before" | "after"
): Promise<string> {
    const layoutModel = getLayoutModelForStaticTab();
    const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
    const newBlockId = await ObjectService.CreateBlock(blockDef, rtOpts);
    const targetNode = layoutModel.getNodeByBlockId(targetBlockId);
    if (targetNode == null) {
        throw new Error(`targetNodeId not found for blockId: ${targetBlockId}`);
    }
    const splitSize = (Number.isFinite(targetNode.size) && targetNode.size > 0 ? targetNode.size : DefaultNodeSize) / 2;
    const splitAction: LayoutTreeSplitHorizontalAction = {
        type: LayoutTreeActionType.SplitHorizontal,
        targetNodeId: targetNode.id,
        newNode: newLayoutNode(undefined, splitSize, undefined, { blockId: newBlockId }),
        position: position,
        targetNodeSize: splitSize,
        focused: true,
    };
    layoutModel.treeReducer(splitAction);
    return newBlockId;
}

async function createBlockSplitVertically(
    blockDef: BlockDef,
    targetBlockId: string,
    position: "before" | "after"
): Promise<string> {
    const layoutModel = getLayoutModelForStaticTab();
    const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
    const newBlockId = await ObjectService.CreateBlock(blockDef, rtOpts);
    const targetNode = layoutModel.getNodeByBlockId(targetBlockId);
    if (targetNode == null) {
        throw new Error(`targetNodeId not found for blockId: ${targetBlockId}`);
    }
    const splitSize = (Number.isFinite(targetNode.size) && targetNode.size > 0 ? targetNode.size : DefaultNodeSize) / 2;
    const splitAction: LayoutTreeSplitVerticalAction = {
        type: LayoutTreeActionType.SplitVertical,
        targetNodeId: targetNode.id,
        newNode: newLayoutNode(undefined, splitSize, undefined, { blockId: newBlockId }),
        position: position,
        targetNodeSize: splitSize,
        focused: true,
    };
    layoutModel.treeReducer(splitAction);
    return newBlockId;
}

function getBlockMetaForPlacement(existingBlockId: string): MetaType {
    const block = globalStore.get(WOS.getTermoveObjectAtom<Block>(WOS.makeORef("block", existingBlockId)));
    const meta = block?.meta;
    if (meta?.view === "preview") {
        const previewModel = blockComponentModelMap.get(existingBlockId)?.viewModel as {
            loadableFileInfo?: Atom<Loadable<FileInfo>>;
        };
        const loadableInfo = previewModel?.loadableFileInfo ? globalStore.get(previewModel.loadableFileInfo) : null;
        const info = loadableInfo?.state === "hasData" ? loadableInfo.data : null;
        if (info != null && !info.isdir && info.dir) {
            return { ...meta, file: info.dir, edit: false };
        }
    }
    return meta;
}

async function createBlock(
    blockDef: BlockDef,
    magnified = false,
    ephemeral = false,
    placement?: CreateBlockPlacement
): Promise<string> {
    const layoutModel = getLayoutModelForStaticTab();
    const resolvedPlacement = placement ?? getPlacementForBlockDef(blockDef);
    const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
    const resolvedBlockDef = applyInheritedBlockLocation(
        blockDef,
        layoutModel.treeState?.rootNode,
        layoutModel.treeState?.focusedNodeId,
        resolvedPlacement,
        getBlockMetaForPlacement,
        layoutModel.focusedNodeIdHistory
    );
    const blockId = await ObjectService.CreateBlock(resolvedBlockDef, rtOpts);
    if (ephemeral) {
        layoutModel.newEphemeralNode(blockId);
        return blockId;
    }
    await layoutModel.dismissEphemeralNode?.();
    const newNode = newLayoutNode(undefined, undefined, undefined, { blockId });
    const placementAction = magnified
        ? null
        : makeCreateBlockPlacementAction(
              layoutModel.treeState?.rootNode,
              newNode,
              resolvedPlacement,
              getBlockMetaForPlacement,
              layoutModel.displayContainerRef.current?.getBoundingClientRect().width
          );
    const insertNodeAction: LayoutTreeInsertNodeAction = {
        type: LayoutTreeActionType.InsertNode,
        node: newNode,
        magnified,
        focused: true,
    };
    layoutModel.treeReducer(placementAction ?? insertNodeAction);
    return blockId;
}

async function createBlockAtLayoutPosition(
    blockDef: BlockDef,
    targetNodeId?: string,
    direction?: DropDirection,
    placement: CreateBlockPlacement = "default"
): Promise<string> {
    const layoutModel = getLayoutModelForStaticTab();
    return createBlockAtLayoutPositionWithDeps(blockDef, targetNodeId, direction, placement, {
        layoutModel,
        createBlockObject: (resolvedBlockDef, rtOpts) => ObjectService.CreateBlock(resolvedBlockDef, rtOpts),
        getBlockMeta: getBlockMetaForPlacement,
    });
}

async function replaceBlock(blockId: string, blockDef: BlockDef, focus: boolean): Promise<string> {
    if (getBlockComponentModel(blockId)?.viewModel?.confirmDiscardChanges?.() === false) return blockId;
    const layoutModel = getLayoutModelForStaticTab();
    const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
    const newBlockId = await ObjectService.CreateBlock(blockDef, rtOpts);
    setTimeout(() => {
        fireAndForget(() => ObjectService.DeleteBlock(blockId));
    }, 300);
    const targetNodeId = layoutModel.getNodeByBlockId(blockId)?.id;
    if (targetNodeId == null) {
        throw new Error(`targetNodeId not found for blockId: ${blockId}`);
    }
    const replaceNodeAction: LayoutTreeReplaceNodeAction = {
        type: LayoutTreeActionType.ReplaceNode,
        targetNodeId: targetNodeId,
        newNode: newLayoutNode(undefined, undefined, undefined, { blockId: newBlockId }),
        focused: focus,
    };
    layoutModel.treeReducer(replaceNodeAction);
    return newBlockId;
}

// when file is not found, returns {data: null, fileInfo: null}
async function fetchTermoveFile(
    zoneId: string,
    fileName: string,
    offset?: number
): Promise<{ data: Uint8Array; fileInfo: TermoveFile }> {
    const usp = new URLSearchParams();
    usp.set("zoneid", zoneId);
    usp.set("name", fileName);
    if (offset != null) {
        usp.set("offset", offset.toString());
    }
    const resp = await fetch(getWebServerEndpoint() + "/wave/file?" + usp.toString());
    if (!resp.ok) {
        if (resp.status === 404) {
            return { data: null, fileInfo: null };
        }
        throw new Error("error getting Termove file: " + resp.statusText);
    }
    if (resp.status == 204) {
        return { data: null, fileInfo: null };
    }
    const fileInfo64 = resp.headers.get("X-ZoneFileInfo");
    if (fileInfo64 == null) {
        throw new Error(`missing zone file info for ${zoneId}:${fileName}`);
    }
    const fileInfo = JSON.parse(base64ToString(fileInfo64));
    const data = await resp.arrayBuffer();
    return { data: new Uint8Array(data), fileInfo };
}

function setNodeFocus(nodeId: string) {
    const layoutModel = getLayoutModelForStaticTab();
    layoutModel.focusNode(nodeId);
}

const objectIdWeakMap = new WeakMap();
let objectIdCounter = 0;
function getObjectId(obj: any): number {
    if (!objectIdWeakMap.has(obj)) {
        objectIdWeakMap.set(obj, objectIdCounter++);
    }
    return objectIdWeakMap.get(obj);
}

let cachedIsDev: boolean = null;

function isDev() {
    if (cachedIsDev == null) {
        cachedIsDev = getApi().getIsDev();
    }
    return cachedIsDev;
}

let cachedUserName: string = null;

function getUserName(): string {
    if (cachedUserName == null) {
        cachedUserName = getApi().getUserName();
    }
    return cachedUserName;
}

let cachedHostName: string = null;

function getHostName(): string {
    if (cachedHostName == null) {
        cachedHostName = getApi().getHostName();
    }
    return cachedHostName;
}

const LocalHostDisplayNameAtom: Atom<string> = atom((get) => {
    const configValue = get(getSettingsKeyAtom("conn:localhostdisplayname"));
    if (configValue != null) {
        return configValue;
    }
    return getUserName() + "@" + getHostName();
});

function getLocalHostDisplayNameAtom(): Atom<string> {
    return LocalHostDisplayNameAtom;
}

/**
 * Open a link in a new window, or in a new web widget. The user can set all links to open in a new web widget using the `web:openlinksinternally` setting.
 * @param uri The link to open.
 * @param forceOpenInternally Force the link to open in a new web widget.
 */
async function openLink(uri: string, forceOpenInternally = false) {
    if (forceOpenInternally || globalStore.get(atoms.settingsAtom)?.["web:openlinksinternally"]) {
        const blockDef: BlockDef = {
            meta: {
                view: "web",
                url: uri,
            },
        };
        await createBlock(blockDef, false, false, getPlacementForBlockDef(blockDef));
    } else {
        getApi().openExternal(uri);
    }
}

function registerBlockComponentModel(blockId: string, bcm: BlockComponentModel) {
    blockComponentModelMap.set(blockId, bcm);
}

function unregisterBlockComponentModel(blockId: string) {
    blockComponentModelMap.delete(blockId);
}

function getBlockComponentModel(blockId: string): BlockComponentModel {
    return blockComponentModelMap.get(blockId);
}

function getAllBlockComponentModels(): BlockComponentModel[] {
    return Array.from(blockComponentModelMap.values());
}

function getFocusedBlockId(): string {
    const layoutModel = getLayoutModelForStaticTab();
    if (layoutModel?.focusedNode == null) return null;
    const focusedLayoutNode = globalStore.get(layoutModel.focusedNode);
    return focusedLayoutNode?.data?.blockId;
}

// pass null to refocus the currently focused block
function refocusNode(blockId: string) {
    if (blockId == null) {
        blockId = getFocusedBlockId();
        if (blockId == null) {
            return;
        }
    }
    const layoutModel = getLayoutModelForStaticTab();
    const layoutNodeId = layoutModel.getNodeByBlockId(blockId);
    if (layoutNodeId?.id == null) {
        return;
    }
    layoutModel.focusNode(layoutNodeId.id);
    const bcm = getBlockComponentModel(blockId);
    const ok = bcm?.viewModel?.giveFocus?.();
    if (!ok) {
        const inputElem = document.getElementById(`${blockId}-dummy-focus`);
        inputElem?.focus();
    }
}

async function loadConnStatus() {
    const connStatusArr = await ClientService.GetAllConnStatus();
    if (connStatusArr == null) {
        return;
    }
    for (const connStatus of connStatusArr) {
        const curAtom = getConnStatusAtom(connStatus.connection);
        globalStore.set(curAtom, connStatus);
    }
}

function subscribeToConnEvents() {
    waveEventSubscribeSingle({
        eventType: "connchange",
        handler: (event) => {
            try {
                const connStatus = event.data;
                if (connStatus == null || isBlank(connStatus.connection)) {
                    return;
                }
                console.log("connstatus update", connStatus);
                const curAtom = getConnStatusAtom(connStatus.connection);
                globalStore.set(curAtom, connStatus);
            } catch (e) {
                console.log("connchange error", e);
            }
        },
    });
}

function makeDefaultConnStatus(conn: string): ConnStatus {
    if (isLocalConnName(conn)) {
        return {
            connection: conn,
            connected: true,
            error: null,
            status: "connected",
            hasconnected: true,
            activeconnnum: 0,
            wshenabled: false,
        };
    }
    return {
        connection: conn,
        connected: false,
        error: null,
        status: "disconnected",
        hasconnected: false,
        activeconnnum: 0,
        wshenabled: false,
    };
}

function getConnStatusAtom(conn: string): PrimitiveAtom<ConnStatus> {
 if(conn && !conn.includes("://")){
 conn=conn.replace(/^([^:]+|.*\]):22$/, "$1");
 if(!conn.includes("[") && conn.split(":").length>2){const i=conn.lastIndexOf("@")+1;conn=conn.slice(0,i)+"["+conn.slice(i)+"]";}
 }
    const connStatusMap = globalStore.get(ConnStatusMapAtom);
    let rtn = connStatusMap.get(conn);
    if (rtn == null) {
        rtn = atom(makeDefaultConnStatus(conn));
        const newConnStatusMap = new Map(connStatusMap);
        newConnStatusMap.set(conn, rtn);
        globalStore.set(ConnStatusMapAtom, newConnStatusMap);
    }
    return rtn;
}

function createTab() {
    getApi().createTab();
}

function setActiveTab(tabId: string) {
    getApi().setActiveTab(tabId);
}

function recordTEvent(event: string, props?: TEventProps) {
    if (isPreviewWindow()) return;
    if (props == null) {
        props = {};
    }
    RpcApi.RecordTEventCommand(TabRpcClient, { event, props }, { noresponse: true });
}

export {
    atoms,
    createBlock,
    createBlockAtLayoutPosition,
    createBlockSplitHorizontally,
    createBlockSplitVertically,
    createTab,
    fetchTermoveFile,
    getAllBlockComponentModels,
    getApi,
    getBlockComponentModel,
    getBlockMetaKeyAtom,
    getBlockTermDurableAtom,
    getConfigBackgroundAtom,
    getConnConfigKeyAtom,
    getConnStatusAtom,
    getFocusedBlockId,
    getHostName,
    getLocalHostDisplayNameAtom,
    getObjectId,
    getOrefMetaKeyAtom,
    getOverrideConfigAtom,
    getSettingsKeyAtom,
    getSettingsPrefixAtom,
    getTabMetaKeyAtom,
    getUserName,
    globalPrimaryTabStartup,
    globalStore,
    initGlobal,
    initGlobalTermoveEventSubs,
    isDev,
    loadConnStatus,
    makeDefaultConnStatus,
    openLink,
    readAtom,
    recordTEvent,
    refocusNode,
    registerBlockComponentModel,
    replaceBlock,
    setActiveTab,
    setNodeFocus,
    setPlatform,
    subscribeToConnEvents,
    unregisterBlockComponentModel,
    useBlockAtom,
    useBlockCache,
    useOrefMetaKeyAtom,
    useOverrideConfigAtom,
    useSettingsKeyAtom,
    WOS,
};
