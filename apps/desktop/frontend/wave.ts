// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { App } from "@/app/app";
import { loadBadges } from "@/app/store/badge";
import { GlobalModel } from "@/app/store/global-model";
import {
    globalRefocus,
    registerBuilderGlobalKeys,
    registerControlShiftStateUpdateHandler,
    registerElectronReinjectKeyHandler,
    registerGlobalKeys,
} from "@/app/store/keymodel";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { makeBuilderRouteId, makeWindowRouteId } from "@/app/store/wshrouter";
import { initWshrpc, registerTabRpcRoute, TabRpcClient } from "@/app/store/wshrpcutil";
import {
    clearInactiveMountedTabs,
    ensureMountedTab,
    installDraftProtectionListeners,
    unmountClosedTab,
} from "@/app/tab/tab-lifecycle";
import { getAllBasicTermModels } from "@/app/view/term/term-model";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { getLayoutModelForStaticTab } from "@/layout/index";
import { countersClear, countersPrint } from "@/store/counters";
import {
    atoms,
    getApi,
    getBlockComponentModel,
    globalStore,
    initGlobal,
    initGlobalTermoveEventSubs,
    loadConnStatus,
    subscribeToConnEvents,
} from "@/store/global";
import { activeTabIdAtom } from "@/store/tab-model";
import * as WOS from "@/store/wos";
import { loadFonts } from "@/util/fontutil";
import { setKeyUtilPlatform } from "@/util/keyutil";
import { isMacOS, setMacOSVersion } from "@/util/platformutil";
import { createElement } from "react";
import { createRoot } from "react-dom/client";

const platform = getApi().getPlatform();
document.title = `Termove`;
let savedInitOpts: TermoveInitOpts = null;
let primaryFontsReadyPromise: Promise<unknown> = null;
let tabSwitchChain: Promise<void> = Promise.resolve();

(window as any).WOS = WOS;
(window as any).globalStore = globalStore;
(window as any).globalAtoms = atoms;
(window as any).RpcApi = RpcApi;
(window as any).isFullScreen = false;
(window as any).countersPrint = countersPrint;
(window as any).countersClear = countersClear;
(window as any).getLayoutModelForStaticTab = getLayoutModelForStaticTab;
(window as any).modalsModel = modalsModel;

function updateZoomFactor(zoomFactor: number) {
    console.log("update zoomfactor", zoomFactor);
    document.documentElement.style.setProperty("--zoomfactor", String(zoomFactor));
    document.documentElement.style.setProperty("--zoomfactor-inv", String(1 / zoomFactor));
}

function syncWindowActiveTerm(tabId: string) {
    const layoutModel = getLayoutModelForStaticTab();
    const focusedBlockId = layoutModel ? globalStore.get(layoutModel.focusedNode)?.data?.blockId : null;
    if (focusedBlockId) {
        const vm = getBlockComponentModel(focusedBlockId)?.viewModel as { termRef?: { current?: unknown } } | undefined;
        if (vm?.termRef?.current) {
            (window as any).term = vm.termRef.current;
            return;
        }
    }
    const fallbackTerm = getAllBasicTermModels(tabId)[0]?.termRef?.current;
    if (fallbackTerm) {
        (window as any).term = fallbackTerm;
    }
}

async function initBare() {
    getApi().sendLog("Init Bare");
    document.body.style.visibility = "hidden";
    document.body.style.opacity = "0";
    document.body.classList.add("is-transparent");
    installDraftProtectionListeners();
    getApi().onTermoveInit(initTermoveWrap);
    getApi().onTabClosed(unmountClosedTab);
    getApi().onClearTabCache(clearInactiveMountedTabs);
    getApi().onBuilderInit(initBuilderWrap);
    setKeyUtilPlatform(platform);
    primaryFontsReadyPromise = loadFonts();
    updateZoomFactor(getApi().getZoomFactor());
    getApi().onZoomFactorChange((zoomFactor) => {
        updateZoomFactor(zoomFactor);
    });
    console.log("Init Bare Done");
    getApi().setWindowInitStatus("ready");
}

document.addEventListener("DOMContentLoaded", initBare);

async function switchActiveTabInRenderer(initOpts: TermoveInitOpts) {
    const nextTabId = initOpts.tabId;
    if (!nextTabId) {
        return;
    }
    savedInitOpts = { ...savedInitOpts, ...initOpts };
    const nextTab = await WOS.loadAndPinTermoveObject<Tab>(WOS.makeORef("tab", nextTabId));
    if (nextTab?.layoutstate) {
        await WOS.reloadTermoveObject<LayoutState>(WOS.makeORef("layout", nextTab.layoutstate));
    }
    registerTabRpcRoute(nextTabId);
    ensureMountedTab(nextTabId);
    globalStore.set(activeTabIdAtom, nextTabId);
    globalStore.set(atoms.staticTabId, nextTabId);
    WorkspaceLayoutModel.getInstance().syncFromActiveTabMeta();
    const aiInstance = (window as any).TermoveAIModel as { switchToTab?: (id: string) => Promise<void> } | undefined;
    if (aiInstance?.switchToTab) {
        void aiInstance.switchToTab(nextTabId);
    }
    if (nextTab?.name) {
        document.title = `Termove - ${nextTab.name}`;
    }
    getApi().setWindowInitStatus("wave-ready");
    requestAnimationFrame(() => {
        syncWindowActiveTerm(nextTabId);
        setTimeout(() => {
            syncWindowActiveTerm(nextTabId);
            globalRefocus();
        }, 20);
    });
}

async function initTermoveWrap(initOpts: TermoveInitOpts) {
    try {
        if (savedInitOpts) {
            if (initOpts.tabId && initOpts.tabId !== savedInitOpts.tabId) {
                tabSwitchChain = tabSwitchChain
                    .then(() => switchActiveTabInRenderer(initOpts))
                    .catch((err) => console.error("Error switching tab in renderer", err));
                await tabSwitchChain;
            } else {
                await reinitTermove();
            }
            return;
        }
        savedInitOpts = initOpts;
        await initTermove(initOpts);
    } catch (e) {
        getApi().sendLog("Error in initTermove " + e.message + "\n" + e.stack);
        console.error("Error in initTermove", e);
    } finally {
        document.body.style.visibility = null;
        document.body.style.opacity = null;
        document.body.classList.remove("is-transparent");
    }
}

async function reinitTermove() {
    console.log("Reinit Termove");
    getApi().sendLog("Reinit Termove");

    // We use this hack to prevent a flicker of the previously-hovered tab when this view was last active.
    document.body.classList.add("nohover");
    requestAnimationFrame(() =>
        setTimeout(() => {
            document.body.classList.remove("nohover");
        }, 100)
    );

    await WOS.reloadTermoveObject<Client>(WOS.makeORef("client", savedInitOpts.clientId));
    const waveWindow = await WOS.reloadTermoveObject<TermoveWindow>(WOS.makeORef("window", savedInitOpts.windowId));
    const ws = await WOS.reloadTermoveObject<Workspace>(WOS.makeORef("workspace", waveWindow.workspaceid));
    const initialTab = await WOS.reloadTermoveObject<Tab>(WOS.makeORef("tab", savedInitOpts.tabId));
    await WOS.reloadTermoveObject<LayoutState>(WOS.makeORef("layout", initialTab.layoutstate));
    reloadAllWorkspaceTabs(ws);
    document.title = `Termove - ${initialTab.name}`; // TODO update with tab name change
    getApi().setWindowInitStatus("wave-ready");
    globalStore.set(atoms.reinitVersion, globalStore.get(atoms.reinitVersion) + 1);
    globalStore.set(atoms.updaterStatusAtom, getApi().getUpdaterStatus());
    setTimeout(() => {
        globalRefocus();
    }, 50);
}

function reloadAllWorkspaceTabs(ws: Workspace) {
    if (ws == null || !ws.tabids?.length) {
        return;
    }
    ws.tabids?.forEach((tabid) => {
        WOS.reloadTermoveObject<Tab>(WOS.makeORef("tab", tabid));
    });
}

function loadAllWorkspaceTabs(ws: Workspace) {
    if (ws == null || !ws.tabids?.length) {
        return;
    }
    ws.tabids?.forEach((tabid) => {
        WOS.getObjectValue<Tab>(WOS.makeORef("tab", tabid));
    });
}

async function initTermove(initOpts: TermoveInitOpts) {
    getApi().sendLog(
        "Init Termove " +
            JSON.stringify({
                tabId: initOpts.tabId,
                clientId: initOpts.clientId,
                windowId: initOpts.windowId,
                activate: initOpts.activate,
                primaryTabStartup: initOpts.primaryTabStartup,
            })
    );
    const globalInitOpts: GlobalInitOptions = {
        tabId: initOpts.tabId,
        clientId: initOpts.clientId,
        windowId: initOpts.windowId,
        platform,
        environment: "renderer",
        primaryTabStartup: initOpts.primaryTabStartup,
    };
    console.log("Termove Init", globalInitOpts);
    globalStore.set(activeTabIdAtom, initOpts.tabId);
    await GlobalModel.getInstance().initialize(globalInitOpts);
    initGlobal(globalInitOpts);
    (window as any).globalAtoms = atoms;

    // Init WPS event handlers on a window-scoped route so closing any individual tab keeps subscriptions alive
    const globalWS = initWshrpc(makeWindowRouteId(initOpts.windowId));
    registerTabRpcRoute(initOpts.tabId);
    ensureMountedTab(initOpts.tabId);
    (window as any).globalWS = globalWS;
    (window as any).TabRpcClient = TabRpcClient;

    // Load required objects, config, and primary fonts in parallel before first render
    let fullConfig: FullConfigType = initOpts.fullConfig ?? null;
    let waveaiModeConfig: Record<string, AIModeConfigType> = null;
    const seededWindow = initOpts.waveWindow ? { ...initOpts.waveWindow, otype: "window" as const } : null;
    const seededWorkspace = initOpts.workspace ? { ...initOpts.workspace, otype: "workspace" as const } : null;
    let initialWorkspace: Workspace = null;
    try {
        initGlobalTermoveEventSubs(initOpts);
        subscribeToConnEvents();
        const hasSeededWindow = seededWindow ? WOS.seedTermoveObject(seededWindow) : false;
        const hasSeededWorkspace = seededWorkspace ? WOS.seedTermoveObject(seededWorkspace) : false;
        if (hasSeededWorkspace) {
            initialWorkspace = seededWorkspace;
        }
        const preknownOtherTabLoads = (hasSeededWorkspace ? seededWorkspace.tabids ?? [] : [])
            .filter((tid) => Boolean(tid) && tid !== initOpts.tabId)
            .map((tid) => WOS.loadAndPinTermoveObject<Tab>(WOS.makeORef("tab", tid)));
        const [
            _connStatus,
            _badges,
            _macOSVer,
            _client,
            waveWindow,
            initialTab,
            fetchedFullConfig,
            fetchedAiModes,
            _fonts,
        ] = await Promise.all([
            loadConnStatus(),
            loadBadges(),
            isMacOS() ? RpcApi.MacOSVersionCommand(TabRpcClient).then(setMacOSVersion) : Promise.resolve(),
            WOS.loadAndPinTermoveObject<Client>(WOS.makeORef("client", initOpts.clientId)),
            hasSeededWindow
                ? Promise.resolve(seededWindow)
                : WOS.loadAndPinTermoveObject<TermoveWindow>(WOS.makeORef("window", initOpts.windowId)),
            WOS.loadAndPinTermoveObject<Tab>(WOS.makeORef("tab", initOpts.tabId)),
            fullConfig ? Promise.resolve(fullConfig) : RpcApi.GetFullConfigCommand(TabRpcClient),
            RpcApi.GetTermoveAIModeConfigCommand(TabRpcClient),
            primaryFontsReadyPromise ?? loadFonts(),
            ...preknownOtherTabLoads,
        ]);
        fullConfig = fetchedFullConfig;
        waveaiModeConfig = fetchedAiModes?.configs ?? null;
        const activeBlockLoads = (initialTab?.blockids ?? [])
            .filter(Boolean)
            .map((blockId) => WOS.loadAndPinTermoveObject<Block>(WOS.makeORef("block", blockId)));
        const [ws, _layoutState] = await Promise.all([
            initialWorkspace
                ? Promise.resolve(initialWorkspace)
                : WOS.loadAndPinTermoveObject<Workspace>(WOS.makeORef("workspace", waveWindow.workspaceid)),
            WOS.reloadTermoveObject<LayoutState>(WOS.makeORef("layout", initialTab.layoutstate)),
            ...activeBlockLoads,
        ]);
        initialWorkspace = ws;
        if (!hasSeededWorkspace && ws?.tabids?.length) {
            await Promise.all(
                ws.tabids
                    .filter((tid) => Boolean(tid) && tid !== initOpts.tabId)
                    .map((tid) => WOS.loadAndPinTermoveObject<Tab>(WOS.makeORef("tab", tid)))
            );
        }
        WOS.wpsSubscribeToObject(WOS.makeORef("workspace", waveWindow.workspaceid));
        document.title = `Termove - ${initialTab.name}`; // TODO update with tab name change
    } catch (e) {
        console.error("Failed initialization error", e);
        getApi().sendLog("Error in initialization (wave.ts, loading required objects) " + e.message + "\n" + e.stack);
    }
    registerGlobalKeys();
    registerElectronReinjectKeyHandler();
    registerControlShiftStateUpdateHandler();
    if (!fullConfig) {
        fullConfig = await RpcApi.GetFullConfigCommand(TabRpcClient);
    }
    console.log("fullconfig", fullConfig);
    globalStore.set(atoms.fullConfigAtom, fullConfig);
    if (!waveaiModeConfig) {
        const fetched = await RpcApi.GetTermoveAIModeConfigCommand(TabRpcClient);
        waveaiModeConfig = fetched.configs;
    }
    globalStore.set(atoms.waveaiModeConfigAtom, waveaiModeConfig);
    console.log("Termove First Render");
    let firstRenderResolveFn: () => void = null;
    const firstRenderPromise = new Promise<void>((resolve) => {
        firstRenderResolveFn = resolve;
    });
    const reactElem = createElement(App, { onFirstRender: firstRenderResolveFn }, null);
    const elem = document.getElementById("main");
    const root = createRoot(elem);
    root.render(reactElem);
    await firstRenderPromise;
    console.log("Termove First Render Done");
    getApi().setWindowInitStatus("wave-ready");
    if (initialWorkspace) {
        loadAllWorkspaceTabs(initialWorkspace);
    }
}

async function initBuilderWrap(initOpts: BuilderInitOpts) {
    try {
        await initBuilder(initOpts);
    } catch (e) {
        getApi().sendLog("Error in initBuilder " + e.message + "\n" + e.stack);
        console.error("Error in initBuilder", e);
    } finally {
        document.body.style.visibility = null;
        document.body.style.opacity = null;
        document.body.classList.remove("is-transparent");
    }
}

async function initBuilder(initOpts: BuilderInitOpts) {
    getApi().sendLog("Init Builder " + JSON.stringify(initOpts));
    const globalInitOpts: GlobalInitOptions = {
        clientId: initOpts.clientId,
        windowId: initOpts.windowId,
        platform,
        environment: "renderer",
        builderId: initOpts.builderId,
    };
    console.log("Tsunami Builder Init", globalInitOpts);
    await GlobalModel.getInstance().initialize(globalInitOpts);
    initGlobal(globalInitOpts);
    (window as any).globalAtoms = atoms;

    const globalWS = initWshrpc(makeBuilderRouteId(initOpts.builderId));
    (window as any).globalWS = globalWS;
    (window as any).TabRpcClient = TabRpcClient;
    await loadConnStatus();

    let appIdToUse: string = null;
    try {
        const oref = WOS.makeORef("builder", initOpts.builderId);
        const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, { oref });
        if (rtInfo && rtInfo["builder:appid"]) {
            appIdToUse = rtInfo["builder:appid"];
        }
    } catch (e) {
        console.log("Could not load saved builder appId from rtinfo:", e);
    }

    document.title = appIdToUse ? `TermoveApp Builder (${appIdToUse})` : "TermoveApp Builder";

    globalStore.set(atoms.builderAppId, appIdToUse);

    const _client = await WOS.loadAndPinTermoveObject<Client>(WOS.makeORef("client", initOpts.clientId));

    registerBuilderGlobalKeys();
    registerElectronReinjectKeyHandler();
    const [{ loadMonaco }, { BuilderApp }, fullConfig, waveaiModeConfig] = await Promise.all([
        import("@/app/monaco/monaco-env"),
        import("@/builder/builder-app"),
        RpcApi.GetFullConfigCommand(TabRpcClient),
        RpcApi.GetTermoveAIModeConfigCommand(TabRpcClient),
        primaryFontsReadyPromise ?? loadFonts(),
    ]);
    await loadMonaco();
    console.log("fullconfig", fullConfig);
    globalStore.set(atoms.fullConfigAtom, fullConfig);
    globalStore.set(atoms.waveaiModeConfigAtom, waveaiModeConfig.configs);

    console.log("Tsunami Builder First Render");
    let firstRenderResolveFn: () => void = null;
    const firstRenderPromise = new Promise<void>((resolve) => {
        firstRenderResolveFn = resolve;
    });
    const reactElem = createElement(BuilderApp, { initOpts, onFirstRender: firstRenderResolveFn }, null);
    const elem = document.getElementById("main");
    const root = createRoot(elem);
    root.render(reactElem);
    await firstRenderPromise;
    console.log("Tsunami Builder First Render Done");
}
