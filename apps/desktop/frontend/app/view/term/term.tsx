// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import ClaudeColorSvg from "@/app/asset/claude-color.svg";
import { SubBlock } from "@/app/block/block";
import type { BlockNodeModel } from "@/app/block/blocktypes";
import { NullErrorBoundary } from "@/app/element/errorboundary";
import { Search, useSearch } from "@/app/element/search";
import { useIsTabAndDocumentVisible } from "@/app/hook/useTabVisible";
import { CommandJournal } from "./command-journal-view";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { useTabModel } from "@/app/store/tab-model";
import { uiText, useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { TermViewModel } from "@/app/view/term/term-model";
import {
    describeSessionController,
    isSharedSessionAwaitingReconnect,
    parseSharedSessionMeta,
} from "@/app/view/term/shared-session-state";
import { atoms, getBlockMetaKeyAtom, getOverrideConfigAtom, getSettingsPrefixAtom, WOS } from "@/store/global";
import { makeDebugLog } from "@/util/dlog";
import { isWindows } from "@/util/platformutil";
import { fireAndForget, useAtomValueSafe } from "@/util/util";
import { computeBgStyleFromMeta } from "@/util/waveutil";
import { ISearchOptions } from "@xterm/addon-search";
import clsx from "clsx";
import * as jotai from "jotai";
import * as React from "react";
import { TermLinkTooltip } from "./term-tooltip";
import { TermStickers } from "./termsticker";
import { TermThemeUpdater } from "./termtheme";
import { computeTheme, normalizeCursorStyle } from "./termutil";
import { TermWrap } from "./termwrap";
import "./xterm.css";

const dlog = makeDebugLog("wave:term");

interface TerminalViewProps {
    blockId: string;
    model: TermViewModel;
}

const TermClaudeIcon = React.memo(() => {
    return (
        <div className="[&_svg]:w-[15px] [&_svg]:h-[15px]" aria-hidden="true">
            <ClaudeColorSvg />
        </div>
    );
});

TermClaudeIcon.displayName = "TermClaudeIcon";

const TermResyncHandler = React.memo(({ blockId, model }: TerminalViewProps) => {
    const connStatus = jotai.useAtomValue(model.connStatus);
    const [lastConnStatus, setLastConnStatus] = React.useState<ConnStatus>(connStatus);

    React.useEffect(() => {
        if (!model.termRef.current?.hasResized) {
            return;
        }
        const isConnected = connStatus?.status == "connected";
        const wasConnected = lastConnStatus?.status == "connected";
        const curConnName = connStatus?.connection;
        const lastConnName = lastConnStatus?.connection;
        if (isConnected == wasConnected && curConnName == lastConnName) {
            return;
        }
        model.termRef.current?.resyncController("resync handler");
        setLastConnStatus(connStatus);
    }, [connStatus]);

    return null;
});

const TermVDomToolbarNode = ({ vdomBlockId, blockId, model }: TerminalViewProps & { vdomBlockId: string }) => {
    React.useEffect(() => {
        const unsub = waveEventSubscribeSingle({
            eventType: "blockclose",
            scope: WOS.makeORef("block", vdomBlockId),
            handler: (_event) => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", blockId),
                    meta: {
                        "term:mode": null,
                        "term:vdomtoolbarblockid": null,
                    },
                });
            },
        });
        return () => {
            unsub();
        };
    }, []);
    const vdomNodeModel: BlockNodeModel = React.useMemo(
        () => ({
            blockId: vdomBlockId,
            isFocused: jotai.atom(false),
            isMagnified: jotai.atom(false),
            focusNode: () => {},
            toggleMagnify: () => {},
            onClose: () => {
                if (vdomBlockId != null) {
                    RpcApi.DeleteSubBlockCommand(TabRpcClient, { blockid: vdomBlockId });
                }
            },
        }),
        [vdomBlockId]
    );
    const toolbarTarget = jotai.useAtomValue(model.vdomToolbarTarget);
    const heightStr = toolbarTarget?.height ?? "1.5em";
    return (
        <div key="vdomToolbar" className="term-toolbar" style={{ height: heightStr }}>
            <SubBlock key="vdom" nodeModel={vdomNodeModel} />
        </div>
    );
};

const TermVDomNodeSingleId = ({ vdomBlockId, blockId, model }: TerminalViewProps & { vdomBlockId: string }) => {
    React.useEffect(() => {
        const unsub = waveEventSubscribeSingle({
            eventType: "blockclose",
            scope: WOS.makeORef("block", vdomBlockId),
            handler: (_event) => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", blockId),
                    meta: {
                        "term:mode": null,
                        "term:vdomblockid": null,
                    },
                });
            },
        });
        return () => {
            unsub();
        };
    }, []);
    const vdomNodeModel: BlockNodeModel = React.useMemo(() => {
        const isFocusedAtom = jotai.atom((get) => {
            return get(model.nodeModel.isFocused) && get(model.termMode) == "vdom";
        });
        return {
            blockId: vdomBlockId,
            isFocused: isFocusedAtom,
            isMagnified: jotai.atom(false),
            focusNode: () => {
                model.nodeModel.focusNode();
            },
            toggleMagnify: () => {},
            onClose: () => {
                if (vdomBlockId != null) {
                    RpcApi.DeleteSubBlockCommand(TabRpcClient, { blockid: vdomBlockId });
                }
            },
        };
    }, [vdomBlockId, model]);
    return (
        <div key="htmlElem" className="term-htmlelem">
            <SubBlock key="vdom" nodeModel={vdomNodeModel} />
        </div>
    );
};

const TermVDomNode = ({ blockId, model }: TerminalViewProps) => {
    const vdomBlockId = jotai.useAtomValue(model.vdomBlockId);
    if (vdomBlockId == null) {
        return null;
    }
    return <TermVDomNodeSingleId key={vdomBlockId} vdomBlockId={vdomBlockId} blockId={blockId} model={model} />;
};

const TermToolbarVDomNode = ({ blockId, model }: TerminalViewProps) => {
    const vdomToolbarBlockId = jotai.useAtomValue(model.vdomToolbarBlockId);
    if (vdomToolbarBlockId == null) {
        return null;
    }
    return (
        <TermVDomToolbarNode
            key={vdomToolbarBlockId}
            vdomBlockId={vdomToolbarBlockId}
            blockId={blockId}
            model={model}
        />
    );
};

const SharedSessionReconnectBanner = React.memo(({ blockId, model }: TerminalViewProps) => {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const [blockData] = WOS.useTermoveObjectValue<Block>(WOS.makeORef("block", blockId));
    const shellProcStatus = jotai.useAtomValue(model.shellProcStatus);
    const awaiting = isSharedSessionAwaitingReconnect(blockData?.meta, shellProcStatus);
    const parsed = React.useMemo(() => parseSharedSessionMeta(blockData?.meta), [blockData?.meta]);
    const [sessionInfo, setSessionInfo] = React.useState<SessionInfo | null>(null);
    const [checking, setChecking] = React.useState(false);
    const [checkError, setCheckError] = React.useState("");
    const [confirmTakeover, setConfirmTakeover] = React.useState(false);
    const [reconnecting, setReconnecting] = React.useState(false);

    const refreshStatus = React.useCallback(async () => {
        if (!parsed.sessionId) {
            return;
        }
        setChecking(true);
        setCheckError("");
        try {
            const conn = blockData?.meta?.connection ?? "";
            const res = await RpcApi.SessionListCommand(TabRpcClient, { connection: conn }, { timeout: 15000 });
            const matched = (res?.sessions ?? []).find((item) => item.id === parsed.sessionId) ?? null;
            setSessionInfo(matched);
            if (!matched) {
                setCheckError(
                    t(
                        "Session was not found in the host's active list (it may have ended).",
                        "主机活动列表中未找到此会话（可能已结束）。"
                    )
                );
            }
        } catch (e) {
            setCheckError(e instanceof Error ? e.message : String(e ?? ""));
        } finally {
            setChecking(false);
        }
    }, [parsed.sessionId, blockData?.meta?.connection, t]);

    React.useEffect(() => {
        if (!awaiting) {
            setConfirmTakeover(false);
            setReconnecting(false);
            return;
        }
        void refreshStatus();
    }, [awaiting, refreshStatus]);

    if (!awaiting) {
        return null;
    }

    const controllerInfo = describeSessionController(sessionInfo);
    const isEnded = sessionInfo != null && !sessionInfo.running;
    const isRelayOnly = Boolean(blockData?.meta?.["session:relayattach"]);

    const handleResume = async (mode: "attach" | "preview", forceConfirm = false) => {
        if (mode === "attach" && controllerInfo.controlledByOther && !forceConfirm) {
            setConfirmTakeover(true);
            return;
        }
        setConfirmTakeover(false);
        setReconnecting(true);
        try {
            await model.reconnectSharedSession(mode);
        } catch (e) {
            setCheckError(e instanceof Error ? e.message : String(e ?? ""));
            setReconnecting(false);
        }
    };

    return (
        <div
            role="status"
            aria-live="polite"
            data-testid="shared-session-reconnect-banner"
            className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-zinc-950/95 px-3 py-2 text-xs text-primary"
        >
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-amber-300">
                    <i className="fa-solid fa-pause-circle" aria-hidden="true" />
                    <span>
                        {t(
                            "Historical snapshot · Not connected (keyboard input locked)",
                            "历史画面 · 尚未连接（键盘输入已锁定，不会吞掉命令）"
                        )}
                    </span>
                </div>
                <div className="mt-1 text-[11px] text-secondary">
                    {checking
                        ? t("Checking live session status on host…", "正在检查主机上的会话实时状态…")
                        : checkError
                          ? checkError
                          : controllerInfo.label}
                </div>
                {confirmTakeover && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded border border-amber-400/50 bg-amber-500/10 px-2 py-1.5 text-[11px]">
                        <span>
                            {isChinese
                                ? `此会话正由「${controllerInfo.controllerDevice}」控制，确定接管并切回本机输入吗？`
                                : `This session is currently controlled by "${controllerInfo.controllerDevice}". Take control on this computer?`}
                        </span>
                        <button
                            type="button"
                            disabled={reconnecting}
                            onClick={() => void handleResume("attach", true)}
                            className="cursor-pointer rounded bg-amber-500 px-2 py-0.5 text-[11px] font-medium text-black hover:bg-amber-400"
                        >
                            {t("Confirm takeover", "确认接管")}
                        </button>
                        <button
                            type="button"
                            onClick={() => setConfirmTakeover(false)}
                            className="cursor-pointer rounded border border-white/20 px-2 py-0.5 text-[11px] text-secondary hover:text-primary"
                        >
                            {t("Cancel", "取消")}
                        </button>
                    </div>
                )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {!isEnded && (
                    <button
                        type="button"
                        disabled={reconnecting}
                        onClick={() => void handleResume("attach")}
                        className="cursor-pointer rounded bg-accent/80 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-accent disabled:opacity-50"
                    >
                        {reconnecting
                            ? t("Connecting…", "正在连接…")
                            : controllerInfo.controlledByOther
                              ? t("Take over & resume", "接管并继续")
                              : t("Reconnect & resume", "重新接入并继续")}
                    </button>
                )}
                {!isEnded && !isRelayOnly && (
                    <button
                        type="button"
                        disabled={reconnecting}
                        onClick={() => void handleResume("preview", true)}
                        className="cursor-pointer rounded border border-white/20 px-2 py-1 text-[11px] text-secondary transition-colors hover:bg-white/10 hover:text-primary disabled:opacity-50"
                    >
                        {t("Preview only", "只读预览")}
                    </button>
                )}
                <button
                    type="button"
                    disabled={checking || reconnecting}
                    onClick={() => void refreshStatus()}
                    className="cursor-pointer rounded border border-white/20 px-2 py-1 text-[11px] text-secondary transition-colors hover:bg-white/10 hover:text-primary disabled:opacity-50"
                >
                    {t("Refresh", "刷新状态")}
                </button>
            </div>
        </div>
    );
});
SharedSessionReconnectBanner.displayName = "SharedSessionReconnectBanner";

const TerminalView = ({ blockId, model }: ViewComponentProps<TermViewModel>) => {
    const showJournal = jotai.useAtomValue(model.journalVisible);
    const viewRef = React.useRef<HTMLDivElement>(null);
    const connectElemRef = React.useRef<HTMLDivElement>(null);
    const [termWrapInst, setTermWrapInst] = React.useState<TermWrap | null>(null);
    const rawTermMode = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "term:mode"));
    const blockConnection = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "connection"));
    const blockTermScrollback = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "term:scrollback"));
    const blockController = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "controller"));
    const blockBgAttr = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "bg"));
    const blockBgOpacity = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "bg:opacity"));
    const blockBgBlendMode = jotai.useAtomValue(getBlockMetaKeyAtom(blockId, "bg:blendmode"));
    const termSettingsAtom = getSettingsPrefixAtom("term");
    const termSettings = jotai.useAtomValue(termSettingsAtom);
    let termMode = rawTermMode ?? "term";
    if (termMode != "term" && termMode != "vdom") {
        termMode = "term";
    }
    const termModeRef = React.useRef(termMode);

    const tabModel = useTabModel();
    const isTabActive = jotai.useAtomValue(tabModel.isActiveAtom);
    const isTabAndDocVisible = useIsTabAndDocumentVisible(tabModel);
    const termFontSize = jotai.useAtomValue(model.fontSizeAtom);
    const fullConfig = jotai.useAtomValue(atoms.fullConfigAtom);
    const connFontFamily = fullConfig?.connections?.[blockConnection]?.["term:fontfamily"];
    const termFontFamily = termSettings?.["term:fontfamily"] ?? connFontFamily ?? "Hack";
    const termScrollback = Math.max(0, Math.min(50000, Math.floor(
        blockTermScrollback ?? termSettings?.["term:scrollback"] ?? 2000
    )));
    const disableWebGlSetting = termSettings?.["term:disablewebgl"];
    const useWebGl = disableWebGlSetting != null ? !disableWebGlSetting : !isWindows();
    const macOptionIsMeta = jotai.useAtomValue(getOverrideConfigAtom(blockId, "term:macoptionismeta")) ?? false;
    const isFocused = jotai.useAtomValue(model.nodeModel.isFocused);
    const isMI = jotai.useAtomValue(tabModel.isTermMultiInput);
    const isBasicTerm = termMode != "vdom" && blockController != "cmd"; // needs to match isBasicTerm

    // search
    const searchProps = useSearch({
        anchorRef: viewRef,
        viewModel: model,
        caseSensitive: false,
        wholeWord: false,
        regex: false,
    });
    const searchIsOpen = jotai.useAtomValue<boolean>(searchProps.isOpen);
    const caseSensitive = useAtomValueSafe<boolean>(searchProps.caseSensitive);
    const wholeWord = useAtomValueSafe<boolean>(searchProps.wholeWord);
    const regex = useAtomValueSafe<boolean>(searchProps.regex);
    const searchVal = jotai.useAtomValue<string>(searchProps.searchValue);
    const searchDecorations = React.useMemo(
        () => ({
            matchOverviewRuler: "#000000",
            activeMatchColorOverviewRuler: "#000000",
            activeMatchBorder: "#FF9632",
            matchBorder: "#FFFF00",
        }),
        []
    );
    const searchOpts = React.useMemo<ISearchOptions>(
        () => ({
            regex,
            wholeWord,
            caseSensitive,
            decorations: searchDecorations,
        }),
        [regex, wholeWord, caseSensitive]
    );
    const [searchError, setSearchError] = React.useState("");
    const handleSearchError = React.useCallback((e: Error) => {
        setSearchError(e.message || uiText("Invalid search expression.", "无效的搜索表达式。"));
    }, []);
    const executeSearch = React.useCallback(
        (searchText: string, direction: "next" | "previous") => {
            setSearchError("");
            if (searchText === "") {
                model.termRef.current?.searchAddon.clearDecorations();
                return;
            }
            try {
                if (searchOpts.regex) new RegExp(searchText);
                model.termRef.current?.searchAddon[direction === "next" ? "findNext" : "findPrevious"](
                    searchText,
                    searchOpts
                );
            } catch (e) {
                handleSearchError(e);
            }
        },
        [searchOpts, handleSearchError]
    );
    searchProps.onSearch = React.useCallback(
        (searchText: string) => executeSearch(searchText, "previous"),
        [executeSearch]
    );
    searchProps.onPrev = React.useCallback(() => executeSearch(searchVal, "previous"), [executeSearch, searchVal]);
    searchProps.onNext = React.useCallback(() => executeSearch(searchVal, "next"), [executeSearch, searchVal]);
    // Return input focus to the terminal when the search is closed
    React.useEffect(() => {
        if (!searchIsOpen) {
            model.giveFocus();
        }
    }, [searchIsOpen]);
    // rerun search when the searchOpts change
    React.useEffect(() => {
        model.termRef.current?.searchAddon.clearDecorations();
        searchProps.onSearch(searchVal);
    }, [searchOpts]);
    // end search

    React.useEffect(() => {
        const fullConfig = globalStore.get(atoms.fullConfigAtom);
        const termThemeName = globalStore.get(model.termThemeNameAtom);
        const termTransparency = globalStore.get(model.termTransparencyAtom);
        const [termTheme, _] = computeTheme(fullConfig, termThemeName, termTransparency);
        const termAllowBPM = globalStore.get(model.termBPMAtom) ?? true;
        const termCursorStyle = normalizeCursorStyle(globalStore.get(getOverrideConfigAtom(blockId, "term:cursor")));
        const termCursorBlink = globalStore.get(getOverrideConfigAtom(blockId, "term:cursorblink")) ?? false;
        const wasFocused = model.termRef.current != null && globalStore.get(model.nodeModel.isFocused);
        const termWrap = new TermWrap(
            tabModel.tabId,
            blockId,
            connectElemRef.current,
            {
                theme: termTheme,
                fontSize: termFontSize,
                fontFamily: termFontFamily,
                drawBoldTextInBrightColors: false,
                fontWeight: "normal",
                fontWeightBold: "bold",
                allowTransparency: true,
                scrollback: termScrollback,
                allowProposedApi: true, // Required by @xterm/addon-search to enable search functionality and decorations
                ignoreBracketedPasteMode: !termAllowBPM,
                macOptionIsMeta,
                cursorStyle: termCursorStyle,
                cursorBlink: termCursorBlink,
                overviewRuler: { width: 6 },
            },
            {
                keydownHandler: model.handleTerminalKeydown.bind(model),
                useWebGl: useWebGl && globalStore.get(tabModel.isActiveAtom),
                sendDataHandler: model.sendDataToController.bind(model),
                isInputBlocked: model.isInputBlocked.bind(model),
                nodeModel: model.nodeModel,
            }
        );
        if (globalStore.get(tabModel.isActiveAtom)) {
            (window as any).term = termWrap;
        }
        model.termRef.current = termWrap;
        setTermWrapInst(termWrap);
        const rszObs = new ResizeObserver(() => {
            termWrap.handleResize_debounced();
        });
        rszObs.observe(connectElemRef.current);
        termWrap.onSearchResultsDidChange = (results) => {
            globalStore.set(searchProps.resultsIndex, results.resultIndex);
            globalStore.set(searchProps.resultsCount, results.resultCount);
        };
        fireAndForget(termWrap.initTerminal.bind(termWrap));
        if (wasFocused) {
            setTimeout(() => {
                model.giveFocus();
            }, 10);
        }
        return () => {
            termWrap.dispose();
            rszObs.disconnect();
            setTermWrapInst(null);
        };
    }, [blockId, model, tabModel.tabId]);

    React.useEffect(() => {
        termWrapInst?.setFont(termFontSize, termFontFamily);
    }, [termWrapInst, termFontSize, termFontFamily]);

    React.useEffect(() => {
        if (!termWrapInst) return;
        termWrapInst.terminal.options.scrollback = termScrollback;
        termWrapInst.terminal.options.macOptionIsMeta = macOptionIsMeta;
    }, [termWrapInst, termScrollback, macOptionIsMeta]);

    React.useEffect(() => {
        if (!termWrapInst) {
            return;
        }
        if (!isTabActive) {
            termWrapInst.setTermRenderer("dom");
            return;
        }
        if (!isTabAndDocVisible && termWrapInst.loaded) {
            termWrapInst.setTermRenderer("dom");
            return;
        }
        const activateActiveTerm = (enableWebGlNow: boolean) => {
            if (termWrapInst.disposed) {
                return;
            }
            termWrapInst.handleResize();
            if (!useWebGl) {
                termWrapInst.setTermRenderer("dom");
            } else if (enableWebGlNow) {
                termWrapInst.setTermRenderer("webgl");
            }
            const rowCount = termWrapInst.terminal.rows;
            if (rowCount > 0) {
                termWrapInst.terminal.refresh(0, rowCount - 1);
            }
            if (globalStore.get(model.nodeModel.isFocused)) {
                (window as any).term = termWrapInst;
                if (!globalStore.get(searchProps.isOpen)) {
                    model.giveFocus();
                }
            } else if (!(window as any).term || (window as any).term.tabId !== tabModel.tabId) {
                (window as any).term = termWrapInst;
            }
        };
        activateActiveTerm(false);
        let raf2Id = 0;
        const rafId = requestAnimationFrame(() => {
            raf2Id = requestAnimationFrame(() => activateActiveTerm(true));
        });
        return () => {
            cancelAnimationFrame(rafId);
            if (raf2Id) {
                cancelAnimationFrame(raf2Id);
            }
        };
    }, [termWrapInst, useWebGl, isTabActive, isTabAndDocVisible, model, tabModel.tabId]);

    React.useEffect(() => {
        if (isFocused && isTabActive && termWrapInst && !termWrapInst.disposed) {
            (window as any).term = termWrapInst;
        }
    }, [isFocused, isTabActive, termWrapInst]);

    React.useEffect(() => {
        if (termModeRef.current == "vdom" && termMode == "term") {
            // focus the terminal
            model.giveFocus();
        }
        termModeRef.current = termMode;
    }, [termMode]);

    React.useEffect(() => {
        if (isMI && isBasicTerm && isFocused && model.termRef.current != null) {
            model.termRef.current.multiInputCallback = (data: string) => {
                model.multiInputHandler(data);
            };
        } else {
            if (model.termRef.current != null) {
                model.termRef.current.multiInputCallback = null;
            }
        }
    }, [isMI, isBasicTerm, isFocused]);

    const stickerConfig = {
        charWidth: 8,
        charHeight: 16,
        rows: model.termRef.current?.terminal.rows ?? 24,
        cols: model.termRef.current?.terminal.cols ?? 80,
        blockId: blockId,
    };

    const termBg = React.useMemo(
        () =>
            computeBgStyleFromMeta(
                blockBgAttr ? { bg: blockBgAttr, "bg:opacity": blockBgOpacity, "bg:blendmode": blockBgBlendMode } : null
            ),
        [blockBgAttr, blockBgOpacity, blockBgBlendMode]
    );

    const handleContextMenu = React.useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            const menuItems = model.getContextMenuItems();
            ContextMenuModel.getInstance().showContextMenu(menuItems, e);
        },
        [model]
    );

    return (
        <div className={clsx("view-term", "term-mode-" + termMode)} ref={viewRef} onContextMenu={handleContextMenu}>
            {termBg && <div key="term-bg" className="absolute inset-0 z-0 pointer-events-none" style={termBg} />}
            <SharedSessionReconnectBanner blockId={blockId} model={model} />
            <TermResyncHandler blockId={blockId} model={model} />
            <TermThemeUpdater blockId={blockId} model={model} termRef={model.termRef} />
            <TermStickers config={stickerConfig} />
            <TermToolbarVDomNode key="vdom-toolbar" blockId={blockId} model={model} />
            <TermVDomNode key="vdom" blockId={blockId} model={model} />
            <div key="connect-elem" className="term-connectelem" ref={connectElemRef} />
            <NullErrorBoundary debugName="TermLinkTooltip">
                <TermLinkTooltip termWrap={termWrapInst} />
            </NullErrorBoundary>
            <Search {...searchProps} />
            {searchIsOpen && searchError && <p role="alert" className="absolute right-2 top-10 z-10 bg-panel p-2">{searchError}</p>}
            {showJournal && <CommandJournal insert={(command) => model.termRef.current?.terminal.paste(command)} close={() => { globalStore.set(model.journalVisible, false); model.giveFocus(); }} />}
        </div>
    );
};

export { TermClaudeIcon, TerminalView };
