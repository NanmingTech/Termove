// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { TermoveAIModel } from "@/app/aipanel/waveai-model";
import { BlockModel } from "@/app/block/block-model";
import { BlockNodeModel } from "@/app/block/blocktypes";
import { getPlacementForBlockDef } from "@/app/store/block-placement";
import { appHandleKeyDown } from "@/app/store/keymodel";
import { modalsModel } from "@/app/store/modalmodel";
import type { TabModel } from "@/app/store/tab-model";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { makeFeBlockRouteId } from "@/app/store/wshrouter";
import { DefaultRouter, TabRpcClient } from "@/app/store/wshrpcutil";
import { sessionTerminal } from "@/app/view/sessions/sessionconfig";
import { TermClaudeIcon, TerminalView } from "@/app/view/term/term";
import {
    formatSharedSessionHeaderTitle,
    isSharedSessionAwaitingReconnect,
    parseSharedSessionMeta,
} from "@/app/view/term/shared-session-state";
import { TermWshClient } from "@/app/view/term/term-wsh";
import { VDomModel } from "@/app/view/vdom/vdom-model";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import {
    atoms,
    createBlock,
    createBlockSplitHorizontally,
    createBlockSplitVertically,
    getAllBlockComponentModels,
    getApi,
    getBlockComponentModel,
    getBlockMetaKeyAtom,
    getBlockTermDurableAtom,
    getConnStatusAtom,
    getOverrideConfigAtom,
    getSettingsKeyAtom,
    globalStore,
    readAtom,
    recordTEvent,
    useBlockAtom,
    WOS,
} from "@/store/global";
import * as services from "@/store/services";
import * as keyutil from "@/util/keyutil";
import { isMacOS, isWindows } from "@/util/platformutil";
import { boundNumber, fireAndForget, stringToBase64 } from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";
import { getBlockingCommand } from "./shellblocking";
import { getTerminalMainKeyAction } from "./term-keyutil";
import { computeTheme, DefaultTermTheme, isLikelyOnSameHost, trimTerminalSelection } from "./termutil";
import { isWebGLSupported, TermWrap } from "./termwrap";

export class TermViewModel implements ViewModel {
    journalVisible = jotai.atom(false);
    viewType: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    connected: boolean;
    termRef: React.RefObject<TermWrap> = { current: null };
    blockAtom: jotai.Atom<Block>;
    termMode: jotai.Atom<string>;
    blockId: string;
    viewIcon: jotai.Atom<IconButtonDecl>;
    viewName: jotai.Atom<string>;
    viewText: jotai.Atom<HeaderElem[]>;
    blockBg: jotai.Atom<MetaType>;
    manageConnection: jotai.Atom<boolean>;
    filterOutNowsh?: jotai.Atom<boolean>;
    connStatus: jotai.Atom<ConnStatus>;
    useTermHeader: jotai.Atom<boolean>;
    termWshClient: TermWshClient;
    vdomBlockId: jotai.Atom<string>;
    vdomToolbarBlockId: jotai.Atom<string>;
    vdomToolbarTarget: jotai.PrimitiveAtom<VDomTargetToolbar>;
    fontSizeAtom: jotai.Atom<number>;
    termThemeNameAtom: jotai.Atom<string>;
    termTransparencyAtom: jotai.Atom<number>;
    termBPMAtom: jotai.Atom<boolean>;
    noPadding: jotai.PrimitiveAtom<boolean>;
    endIconButtons: jotai.Atom<IconButtonDecl[]>;
    shellProcFullStatus: jotai.PrimitiveAtom<BlockControllerRuntimeStatus>;
    shellProcStatus: jotai.Atom<string>;
    shellProcStatusUnsubFn: () => void;
    blockJobStatusAtom: jotai.PrimitiveAtom<BlockJobStatusData>;
    blockJobStatusVersionTs: number;
    blockJobStatusUnsubFn: () => void;
    termBPMUnsubFn: () => void;
    termCursorUnsubFn: () => void;
    termCursorBlinkUnsubFn: () => void;
    isCmdController: jotai.Atom<boolean>;
    isRestarting: jotai.PrimitiveAtom<boolean>;
    termDurableStatus: jotai.Atom<BlockJobStatusData | null>;
    termConfigedDurable: jotai.Atom<null | boolean>;
    searchAtoms?: SearchAtoms;

    constructor({ blockId, nodeModel, tabModel }: ViewModelInitType) {
        this.viewType = "term";
        this.blockId = blockId;
        this.tabModel = tabModel;
        this.termWshClient = new TermWshClient(blockId, this);
        DefaultRouter.registerRoute(makeFeBlockRouteId(blockId), this.termWshClient);
        this.nodeModel = nodeModel;
        this.blockAtom = WOS.getTermoveObjectAtom<Block>(`block:${blockId}`);
        this.vdomBlockId = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.["term:vdomblockid"];
        });
        this.vdomToolbarBlockId = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.["term:vdomtoolbarblockid"];
        });
        this.vdomToolbarTarget = jotai.atom<VDomTargetToolbar>(null) as jotai.PrimitiveAtom<VDomTargetToolbar>;
        this.termMode = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.["term:mode"] ?? "term";
        });
        this.isRestarting = jotai.atom(false);
        this.viewIcon = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return { elemtype: "iconbutton", icon: "bolt" };
            }
            return { elemtype: "iconbutton", icon: "terminal" };
        });
        this.viewName = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return uiTextForGetter(get, "Termove App", "Termove 应用");
            }
            if (blockData?.meta?.controller == "cmd") {
                return "";
            }
            return "";
        });
        this.viewText = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return [
                    {
                        elemtype: "iconbutton",
                        icon: "square-terminal",
                        title: uiTextForGetter(get, "Switch back to Terminal", "切换回终端"),
                        click: () => {
                            this.setTermMode("term");
                        },
                    },
                ];
            }
            const vdomBlockId = get(this.vdomBlockId);
            const rtn: HeaderElem[] = [];
            if (vdomBlockId) {
                rtn.push({
                    elemtype: "iconbutton",
                    icon: "bolt",
                    title: uiTextForGetter(get, "Switch to Termove App", "切换到 Termove 应用"),
                    click: () => {
                        this.setTermMode("vdom");
                    },
                });
            }
            const isCmd = get(this.isCmdController);
            if (isCmd) {
                const blockMeta = get(this.blockAtom)?.meta;
                const parsedShared = parseSharedSessionMeta(blockMeta);
                const fullShellProcStatus = get(this.shellProcFullStatus);
                const shellStatus = fullShellProcStatus?.shellprocstatus ?? "init";
                if (parsedShared.isShared) {
                    const statusBadge =
                        shellStatus === "running"
                            ? parsedShared.action === "preview"
                                ? uiTextForGetter(get, "Preview", "只读预览")
                                : uiTextForGetter(get, "In control · Ctrl+] d to detach", "已接管 · Ctrl+] d 分离")
                            : uiTextForGetter(get, "Snapshot · Not connected", "历史画面 · 未连接");
                    const titleEn = parsedShared.rawCommand
                        ? `${formatSharedSessionHeaderTitle(parsedShared, blockMeta?.connection, shellStatus, false)}\nLaunch command: ${parsedShared.rawCommand}`
                        : formatSharedSessionHeaderTitle(parsedShared, blockMeta?.connection, shellStatus, false);
                    const titleZh = parsedShared.rawCommand
                        ? `${formatSharedSessionHeaderTitle(parsedShared, blockMeta?.connection, shellStatus, true)}\n启动命令：${parsedShared.rawCommand}`
                        : formatSharedSessionHeaderTitle(parsedShared, blockMeta?.connection, shellStatus, true);
                    rtn.push({
                        elemtype: "text",
                        text: statusBadge,
                        title: uiTextForGetter(get, titleEn, titleZh),
                        noGrow: true,
                    });
                } else {
                    let cmdText = blockMeta?.["cmd"];
                    const cmdArgs = blockMeta?.["cmd:args"];
                    if (cmdArgs != null && Array.isArray(cmdArgs) && cmdArgs.length > 0) {
                        cmdText = (cmdText ? cmdText + " " : "") + cmdArgs.join(" ");
                    }
                    if (cmdText) {
                        rtn.push({
                            elemtype: "text",
                            text: cmdText,
                            noGrow: true,
                        });
                    }
                }
                const isRestarting = get(this.isRestarting);
                if (isRestarting) {
                    rtn.push({
                        elemtype: "iconbutton",
                        icon: "refresh",
                        iconColor: "var(--success-color)",
                        iconSpin: true,
                        title: uiTextForGetter(get, "Restarting Command", "正在重启命令"),
                        noAction: true,
                    });
                } else {
                    if (fullShellProcStatus?.shellprocstatus == "done") {
                        if (fullShellProcStatus?.shellprocexitcode == 0) {
                            rtn.push({
                                elemtype: "iconbutton",
                                icon: "check",
                                iconColor: "var(--success-color)",
                                title: uiTextForGetter(get, "Command Exited Successfully", "命令已成功退出"),
                                noAction: true,
                            });
                        } else {
                            rtn.push({
                                elemtype: "iconbutton",
                                icon: "xmark-large",
                                iconColor: "var(--error-color)",
                                title: uiTextForGetter(
                                    get,
                                    "Exit Code: " + fullShellProcStatus?.shellprocexitcode,
                                    "退出码：" + fullShellProcStatus?.shellprocexitcode
                                ),
                                noAction: true,
                            });
                        }
                    }
                }
            }
            const persistOutput = get(getOverrideConfigAtom(this.blockId, "term:persistoutput"));
            if (persistOutput === false) {
                rtn.push({
                    elemtype: "text",
                    text: uiTextForGetter(get, "No Disk Log", "无历史"),
                    title: uiTextForGetter(
                        get,
                        "Sensitive session: terminal output is not saved to filestore.db",
                        "敏感无历史模式：此终端的输出不会写入本地数据库"
                    ),
                    noGrow: true,
                });
            }
            const isMI = get(this.tabModel.isTermMultiInput);
            if (isMI && this.isBasicTerm(get)) {
                rtn.push({
                    elemtype: "textbutton",
                    text: uiTextForGetter(get, "Multi Input ON", "多端同步输入已开启"),
                    className: "yellow !py-[2px] !px-[10px] text-[11px] font-[500]",
                    title: uiTextForGetter(
                        get,
                        "Input will be sent to all connected terminals (click to disable)",
                        "输入将同步发送到所有已连接的终端（点击关闭）"
                    ),
                    onClick: () => {
                        globalStore.set(this.tabModel.isTermMultiInput, false);
                    },
                });
            }
            return rtn;
        });
        this.manageConnection = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return false;
            }
            const isCmd = get(this.isCmdController);
            if (isCmd) {
                return false;
            }
            return true;
        });
        this.useTermHeader = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return false;
            }
            const isCmd = get(this.isCmdController);
            if (isCmd) {
                return false;
            }
            return true;
        });
        this.filterOutNowsh = jotai.atom(false);
        this.termBPMAtom = getOverrideConfigAtom(blockId, "term:allowbracketedpaste");
        this.termThemeNameAtom = useBlockAtom(blockId, "termthemeatom", () => {
            return jotai.atom<string>((get) => {
                return get(getOverrideConfigAtom(this.blockId, "term:theme")) ?? DefaultTermTheme;
            });
        });
        this.termTransparencyAtom = useBlockAtom(blockId, "termtransparencyatom", () => {
            return jotai.atom<number>((get) => {
                const value = get(getOverrideConfigAtom(this.blockId, "term:transparency")) ?? 0.5;
                return boundNumber(value, 0, 1);
            });
        });
        this.blockBg = jotai.atom((get) => {
            const fullConfig = get(atoms.fullConfigAtom);
            const themeName = get(this.termThemeNameAtom);
            const termTransparency = get(this.termTransparencyAtom);
            const [_, bgcolor] = computeTheme(fullConfig, themeName, termTransparency);
            if (bgcolor != null) {
                return { bg: bgcolor };
            }
            return null;
        });
        this.connStatus = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            const connName = blockData?.meta?.connection;
            const connAtom = getConnStatusAtom(connName);
            return get(connAtom);
        });
        this.fontSizeAtom = useBlockAtom(blockId, "fontsizeatom", () => {
            return jotai.atom<number>((get) => {
                const blockData = get(this.blockAtom);
                const fsSettingsAtom = getSettingsKeyAtom("term:fontsize");
                const settingsFontSize = get(fsSettingsAtom);
                const connName = blockData?.meta?.connection;
                const fullConfig = get(atoms.fullConfigAtom);
                const connFontSize = fullConfig?.connections?.[connName]?.["term:fontsize"];
                const rtnFontSize = blockData?.meta?.["term:fontsize"] ?? connFontSize ?? settingsFontSize ?? 12;
                if (typeof rtnFontSize != "number" || isNaN(rtnFontSize) || rtnFontSize < 4 || rtnFontSize > 64) {
                    return 12;
                }
                return rtnFontSize;
            });
        });
        this.noPadding = jotai.atom(true);
        this.endIconButtons = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            const shellProcStatus = get(this.shellProcStatus);
            const connStatus = get(this.connStatus);
            const isCmd = get(this.isCmdController);
            const rtn: IconButtonDecl[] = [
                {
                    elemtype: "iconbutton",
                    icon: "clock-rotate-left",
                    title: uiTextForGetter(get, "Command history and templates", "命令历史与模板"),
                    click: () => globalStore.set(this.journalVisible, true),
                },
            ];

            const isAIPanelOpen = get(WorkspaceLayoutModel.getInstance().panelVisibleAtom);
            if (isAIPanelOpen) {
                const shellIntegrationButton = this.getShellIntegrationIconButton(get);
                if (shellIntegrationButton) {
                    rtn.push(shellIntegrationButton);
                }
            }

            if (get(getSettingsKeyAtom("debug:webglstatus"))) {
                const webglButton = this.getWebGlIconButton(get);
                if (webglButton) {
                    rtn.push(webglButton);
                }
            }

            if (blockData?.meta?.["controller"] != "cmd" && shellProcStatus != "done") {
                return rtn;
            }
            if (connStatus?.status != "connected") {
                return rtn;
            }
            let iconName: string = null;
            let title: string = null;
            const noun = isCmd ? "Command" : "Shell";
            const nounZh = isCmd ? "命令" : "Shell";
            if (shellProcStatus == "init") {
                iconName = "play";
                title = uiTextForGetter(get, "Click to Start " + noun, "点击启动" + nounZh);
            } else if (shellProcStatus == "running") {
                iconName = "refresh";
                title = uiTextForGetter(get, noun + " Running. Click to Restart", nounZh + "正在运行，点击重启");
            } else if (shellProcStatus == "done") {
                iconName = "refresh";
                title = uiTextForGetter(get, noun + " Exited. Click to Restart", nounZh + "已退出，点击重启");
            }
            if (iconName != null) {
                const buttonDecl: IconButtonDecl = {
                    elemtype: "iconbutton",
                    icon: iconName,
                    click: () => fireAndForget(() => this.forceRestartController()),
                    title: title,
                };
                rtn.push(buttonDecl);
            }
            return rtn;
        });
        this.isCmdController = jotai.atom((get) => {
            const controllerMetaAtom = getBlockMetaKeyAtom(this.blockId, "controller");
            return get(controllerMetaAtom) == "cmd";
        });
        this.shellProcFullStatus = jotai.atom(null) as jotai.PrimitiveAtom<BlockControllerRuntimeStatus>;
        const initialShellProcStatus = services.BlockService.GetControllerStatus(blockId);
        initialShellProcStatus.then((rts) => {
            this.updateShellProcStatus(rts);
        });
        this.shellProcStatusUnsubFn = waveEventSubscribeSingle({
            eventType: "controllerstatus",
            scope: WOS.makeORef("block", blockId),
            handler: (event) => {
                this.updateShellProcStatus(event.data);
            },
        });
        this.shellProcStatus = jotai.atom((get) => {
            const fullStatus = get(this.shellProcFullStatus);
            return fullStatus?.shellprocstatus ?? "init";
        });
        this.termDurableStatus = jotai.atom((get) => {
            const isDurable = get(getBlockTermDurableAtom(this.blockId));
            if (!isDurable) {
                return null;
            }
            const blockJobStatus = get(this.blockJobStatusAtom);
            if (blockJobStatus?.jobid == null || blockJobStatus?.status == null) {
                return null;
            }
            return blockJobStatus;
        });
        this.termConfigedDurable = getBlockTermDurableAtom(this.blockId);
        this.blockJobStatusAtom = jotai.atom(null) as jotai.PrimitiveAtom<BlockJobStatusData>;
        this.blockJobStatusVersionTs = 0;
        const initialBlockJobStatus = RpcApi.BlockJobStatusCommand(TabRpcClient, blockId);
        initialBlockJobStatus
            .then((status) => {
                this.handleBlockJobStatusUpdate(status);
            })
            .catch((error) => {
                console.log("error getting initial block job status", error);
            });
        this.blockJobStatusUnsubFn = waveEventSubscribeSingle({
            eventType: "block:jobstatus",
            scope: `block:${blockId}`,
            handler: (event) => {
                this.handleBlockJobStatusUpdate(event.data);
            },
        });
        this.termBPMUnsubFn = globalStore.sub(this.termBPMAtom, () => {
            if (this.termRef.current?.terminal) {
                const allowBPM = globalStore.get(this.termBPMAtom) ?? true;
                this.termRef.current.terminal.options.ignoreBracketedPasteMode = !allowBPM;
            }
        });
        const termCursorAtom = getOverrideConfigAtom(blockId, "term:cursor");
        this.termCursorUnsubFn = globalStore.sub(termCursorAtom, () => {
            if (this.termRef.current?.terminal) {
                this.termRef.current.setCursorStyle(globalStore.get(termCursorAtom));
            }
        });
        const termCursorBlinkAtom = getOverrideConfigAtom(blockId, "term:cursorblink");
        this.termCursorBlinkUnsubFn = globalStore.sub(termCursorBlinkAtom, () => {
            if (this.termRef.current?.terminal) {
                this.termRef.current.setCursorBlink(globalStore.get(termCursorBlinkAtom) ?? false);
            }
        });
    }

    getShellIntegrationIconButton(get: jotai.Getter): IconButtonDecl | null {
        if (!this.termRef.current?.shellIntegrationStatusAtom) {
            return null;
        }
        const shellIntegrationStatus = get(this.termRef.current.shellIntegrationStatusAtom);
        const claudeCodeActive = get(this.termRef.current.claudeCodeActiveAtom);
        const icon = claudeCodeActive ? React.createElement(TermClaudeIcon) : "sparkles";
        if (shellIntegrationStatus == null) {
            return {
                elemtype: "iconbutton",
                icon,
                className: "text-muted",
                title: uiTextForGetter(
                    get,
                    "No shell integration — Termove AI unable to run commands.",
                    "未启用 Shell 集成 — Termove AI 无法在此终端中自动运行命令。"
                ),
                noAction: true,
            };
        }
        if (shellIntegrationStatus === "ready") {
            return {
                elemtype: "iconbutton",
                icon,
                className: "text-accent",
                title: uiTextForGetter(
                    get,
                    "Shell ready — Termove AI can run commands in this terminal.",
                    "Shell 已就绪 — Termove AI 可在此终端中运行命令。"
                ),
                noAction: true,
            };
        }
        if (shellIntegrationStatus === "running-command") {
            let title = claudeCodeActive
                ? uiTextForGetter(get, "Claude Code Detected", "检测到正在运行 Claude Code")
                : uiTextForGetter(
                      get,
                      "Shell busy — Termove AI unable to run commands while another command is running.",
                      "Shell 忙碌中 — 其他命令运行期间 Termove AI 无法执行新命令。"
                  );

            if (this.termRef.current) {
                const inAltBuffer = this.termRef.current.terminal?.buffer?.active?.type === "alternate";
                const lastCommand = get(this.termRef.current.lastCommandAtom);
                const blockingCmd = getBlockingCommand(lastCommand, inAltBuffer);
                if (blockingCmd) {
                    title = uiTextForGetter(
                        get,
                        `Termove AI integration disabled while you're inside ${blockingCmd}.`,
                        `当前正在运行 ${blockingCmd}，Termove AI 集成暂时停用。`
                    );
                }
            }

            return {
                elemtype: "iconbutton",
                icon,
                className: "text-warning",
                title: title,
                noAction: true,
            };
        }
        return null;
    }

    getWebGlIconButton(get: jotai.Getter): IconButtonDecl | null {
        if (!isWebGLSupported()) {
            return {
                elemtype: "iconbutton",
                icon: "microchip",
                iconColor: "var(--error-color)",
                title: uiTextForGetter(get, "WebGL not supported", "不支持 WebGL"),
                noAction: true,
            };
        }
        if (!this.termRef.current?.webglEnabledAtom) {
            return null;
        }
        const webglEnabled = get(this.termRef.current.webglEnabledAtom);
        if (webglEnabled) {
            return {
                elemtype: "iconbutton",
                icon: "microchip",
                iconColor: "var(--success-color)",
                title: uiTextForGetter(get, "WebGL enabled (click to disable)", "WebGL 已开启（点击关闭）"),
                click: () => this.toggleWebGl(),
            };
        }
        return {
            elemtype: "iconbutton",
            icon: "microchip",
            iconColor: "var(--secondary-text-color)",
            title: uiTextForGetter(get, "WebGL disabled (click to enable)", "WebGL 已关闭（点击开启）"),
            click: () => this.toggleWebGl(),
        };
    }

    get viewComponent(): ViewComponent {
        return TerminalView as ViewComponent;
    }

    isBasicTerm(getFn: jotai.Getter): boolean {
        const termMode = getFn(this.termMode);
        if (termMode == "vdom") {
            return false;
        }
        const blockData = getFn(this.blockAtom);
        if (blockData?.meta?.controller == "cmd") {
            return false;
        }
        return true;
    }

    multiInputHandler(data: string) {
        const tvms = getAllBasicTermModels(this.tabModel?.tabId);
        for (const tvm of tvms) {
            if (tvm != this) {
                tvm.sendDataToController(data);
            }
        }
    }

    isInputBlocked(): boolean {
        if (BlockModel.getInstance().isBlockInputLocked(this.blockId)) {
            return true;
        }
        const blockData = globalStore.get(this.blockAtom);
        const shellProcStatus = globalStore.get(this.shellProcStatus);
        if (isSharedSessionAwaitingReconnect(blockData?.meta, shellProcStatus)) {
            return true;
        }
        return false;
    }

    sendDataToController(data: string) {
        if (this.isInputBlocked()) {
            return;
        }
        const b64data = stringToBase64(data);
        RpcApi.ControllerInputCommand(TabRpcClient, { blockid: this.blockId, inputdata64: b64data });
    }

    setTermMode(mode: "term" | "vdom") {
        if (mode == "term") {
            mode = null;
        }
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("block", this.blockId),
            meta: { "term:mode": mode },
        });
    }

    getTermRenderer(): "webgl" | "dom" {
        return this.termRef.current?.getTermRenderer() ?? "dom";
    }

    isWebGlEnabled(): boolean {
        return this.termRef.current?.isWebGlEnabled() ?? false;
    }

    toggleWebGl() {
        if (!this.termRef.current) {
            return;
        }
        const renderer = this.termRef.current.getTermRenderer() === "webgl" ? "dom" : "webgl";
        this.termRef.current.setTermRenderer(renderer);
    }

    triggerRestartAtom() {
        globalStore.set(this.isRestarting, true);
        setTimeout(() => {
            globalStore.set(this.isRestarting, false);
        }, 300);
    }

    handleBlockJobStatusUpdate(status: BlockJobStatusData) {
        if (status?.versionts == null) {
            return;
        }
        if (status.versionts <= this.blockJobStatusVersionTs) {
            return;
        }
        this.blockJobStatusVersionTs = status.versionts;
        globalStore.set(this.blockJobStatusAtom, status);
    }

    updateShellProcStatus(fullStatus: BlockControllerRuntimeStatus) {
        if (fullStatus == null) {
            return;
        }
        const curStatus = globalStore.get(this.shellProcFullStatus);
        if (curStatus == null || curStatus.version < fullStatus.version) {
            globalStore.set(this.shellProcFullStatus, fullStatus);
        }
    }

    getVDomModel(): VDomModel {
        const vdomBlockId = globalStore.get(this.vdomBlockId);
        if (!vdomBlockId) {
            return null;
        }
        const bcm = getBlockComponentModel(vdomBlockId);
        if (!bcm) {
            return null;
        }
        return bcm.viewModel as VDomModel;
    }

    getVDomToolbarModel(): VDomModel {
        const vdomToolbarBlockId = globalStore.get(this.vdomToolbarBlockId);
        if (!vdomToolbarBlockId) {
            return null;
        }
        const bcm = getBlockComponentModel(vdomToolbarBlockId);
        if (!bcm) {
            return null;
        }
        return bcm.viewModel as VDomModel;
    }

    dispose() {
        DefaultRouter.unregisterRoute(makeFeBlockRouteId(this.blockId));
        this.shellProcStatusUnsubFn?.();
        this.blockJobStatusUnsubFn?.();
        this.termBPMUnsubFn?.();
        this.termCursorUnsubFn?.();
        this.termCursorBlinkUnsubFn?.();
    }

    giveFocus(): boolean {
        if (this.searchAtoms && globalStore.get(this.searchAtoms.isOpen)) {
            console.log("search is open, not giving focus");
            return true;
        }
        const termMode = globalStore.get(this.termMode);
        if (termMode == "term") {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.focus();
                return true;
            }
        }
        return false;
    }

    keyDownHandler(waveEvent: TermoveKeyboardEvent): boolean {
        if (keyutil.checkKeyPressed(waveEvent, "Ctrl:r")) {
            const shellIntegrationStatus = readAtom(this.termRef?.current?.shellIntegrationStatusAtom);
            if (shellIntegrationStatus === "ready") {
                recordTEvent("action:term", { "action:type": "term:ctrlr" });
            }
            // just for telemetry, we allow this keybinding through, back to the terminal
            return false;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Cmd:Escape")) {
            const blockAtom = WOS.getTermoveObjectAtom<Block>(`block:${this.blockId}`);
            const blockData = globalStore.get(blockAtom);
            const newTermMode = blockData?.meta?.["term:mode"] == "vdom" ? null : "vdom";
            const vdomBlockId = globalStore.get(this.vdomBlockId);
            if (newTermMode == "vdom" && !vdomBlockId) {
                return;
            }
            this.setTermMode(newTermMode);
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:End")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToBottom();
            }
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:Home")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToLine(0);
            }
            return true;
        }
        const mainKeyAction = getTerminalMainKeyAction(waveEvent);
        if (mainKeyAction == "scrollbottom") {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToBottom();
            }
            return true;
        }
        if (mainKeyAction == "scrolltop") {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToLine(0);
            }
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:PageDown")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollPages(1);
            }
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:PageUp")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollPages(-1);
            }
            return true;
        }
        const blockData = globalStore.get(this.blockAtom);
        if (blockData.meta?.["term:mode"] == "vdom") {
            const vdomModel = this.getVDomModel();
            return vdomModel?.keyDownHandler(waveEvent);
        }
        return false;
    }

    shouldHandleCtrlVPaste(): boolean {
        // macOS never uses Ctrl-V for paste (uses Cmd-V)
        if (isMacOS()) {
            return false;
        }

        // Get the app:ctrlvpaste setting
        const ctrlVPasteAtom = getSettingsKeyAtom("app:ctrlvpaste");
        const ctrlVPasteSetting = globalStore.get(ctrlVPasteAtom);

        // If setting is explicitly set, use it
        if (ctrlVPasteSetting != null) {
            return ctrlVPasteSetting;
        }

        // Default behavior: Windows=true, Linux/other=false
        return isWindows();
    }

    handleTerminalKeydown(event: KeyboardEvent): boolean {
        if (this.isInputBlocked()) {
            if (BlockModel.getInstance().isBlockInputLocked(this.blockId)) {
                return false;
            }
            // Shared session snapshot waiting for explicit reconnect: allow copy/app shortcuts but block shell input.
            const waveEvent = keyutil.adaptFromReactOrNativeKeyEvent(event);
            if (waveEvent.type !== "keydown") {
                return false;
            }
            if (keyutil.checkKeyPressed(waveEvent, "Ctrl:Shift:c") || keyutil.checkKeyPressed(waveEvent, "Cmd:c")) {
                const sel = this.termRef.current?.terminal?.getSelection();
                if (sel) {
                    navigator.clipboard.writeText(sel);
                }
                event.preventDefault();
                event.stopPropagation();
                return false;
            }
            if (appHandleKeyDown(waveEvent)) {
                event.preventDefault();
                event.stopPropagation();
            }
            return false;
        }
        const waveEvent = keyutil.adaptFromReactOrNativeKeyEvent(event);
        if (waveEvent.type != "keydown") {
            return true;
        }

        if (this.keyDownHandler(waveEvent)) {
            event.preventDefault();
            event.stopPropagation();
            return false;
        }

        const mainKeyAction = getTerminalMainKeyAction(waveEvent);
        if (mainKeyAction == "linebegin") {
            this.sendDataToController("\x01"); // Ctrl-A (beginning of line)
            event.preventDefault();
            event.stopPropagation();
            return false;
        }
        if (mainKeyAction == "lineend") {
            this.sendDataToController("\x05"); // Ctrl-E (end of line)
            event.preventDefault();
            event.stopPropagation();
            return false;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:Enter")) {
            const shiftEnterNewlineAtom = getOverrideConfigAtom(this.blockId, "term:shiftenternewline");
            const shiftEnterNewlineEnabled = globalStore.get(shiftEnterNewlineAtom) ?? true;
            if (shiftEnterNewlineEnabled) {
                this.sendDataToController("\n");
                event.preventDefault();
                event.stopPropagation();
                return false;
            }
        }

        // Check for Ctrl-V paste (platform-dependent)
        if (this.shouldHandleCtrlVPaste() && keyutil.checkKeyPressed(waveEvent, "Ctrl:v")) {
            event.preventDefault();
            event.stopPropagation();
            getApi().nativePaste();
            return false;
        }

        if (keyutil.checkKeyPressed(waveEvent, "Ctrl:Shift:v")) {
            event.preventDefault();
            event.stopPropagation();
            getApi().nativePaste();
            // this.termRef.current?.pasteHandler();
            return false;
        } else if (keyutil.checkKeyPressed(waveEvent, "Ctrl:Shift:c")) {
            event.preventDefault();
            event.stopPropagation();
            let sel = this.termRef.current?.terminal.getSelection();
            if (!sel) {
                return false;
            }
            if (globalStore.get(getSettingsKeyAtom("term:trimtrailingwhitespace")) !== false) {
                sel = trimTerminalSelection(sel);
            }
            navigator.clipboard.writeText(sel);
            return false;
        } else if (keyutil.checkKeyPressed(waveEvent, "Cmd:k")) {
            event.preventDefault();
            event.stopPropagation();
            this.termRef.current?.terminal?.clear();
            return false;
        }
        const shellProcStatus = globalStore.get(this.shellProcStatus);
        const blockData = globalStore.get(this.blockAtom);
        if (
            (shellProcStatus == "done" || shellProcStatus == "init") &&
            !parseSharedSessionMeta(blockData?.meta).isShared &&
            keyutil.checkKeyPressed(waveEvent, "Enter")
        ) {
            fireAndForget(() => this.forceRestartController());
            return false;
        }
        const appHandled = appHandleKeyDown(waveEvent);
        if (appHandled) {
            event.preventDefault();
            event.stopPropagation();
            return false;
        }
        return true;
    }

    setTerminalTheme(themeName: string) {
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("block", this.blockId),
            meta: { "term:theme": themeName },
        });
    }

    async reconnectSharedSession(action: "attach" | "preview") {
        const blockData = globalStore.get(this.blockAtom);
        const parsed = parseSharedSessionMeta(blockData?.meta);
        if (!parsed.isShared || !parsed.sessionId) {
            await this.forceRestartController();
            return;
        }
        const connection = blockData?.meta?.connection ?? "";
        let helper = parsed.helper;
        if (!helper && !blockData?.meta?.["session:relayattach"]) {
            try {
                const listed = await RpcApi.SessionListCommand(TabRpcClient, { connection }, { timeout: 30000 });
                helper = listed?.helper ?? "";
            } catch {
                // Fall back to existing block command if session listing fails.
            }
        }
        if (helper) {
            const rebuilt = sessionTerminal(helper, connection, parsed.sessionId, action, {
                sessionName: parsed.sessionName,
                hostLabel: parsed.hostLabel,
            });
            await RpcApi.SetMetaCommand(TabRpcClient, {
                oref: WOS.makeORef("block", this.blockId),
                meta: {
                    ...rebuilt.meta,
                    "cmd:runonce": false,
                    "cmd:runonstart": false,
                },
            });
        } else {
            await RpcApi.SetMetaCommand(TabRpcClient, {
                oref: WOS.makeORef("block", this.blockId),
                meta: { "session:action": action },
            });
        }
        await this.forceRestartController();
        setTimeout(() => this.giveFocus(), 80);
    }

    async forceRestartController() {
        if (globalStore.get(this.isRestarting)) {
            return;
        }
        this.triggerRestartAtom();
        await RpcApi.ControllerDestroyCommand(TabRpcClient, this.blockId);
        const termsize = {
            rows: this.termRef.current?.terminal?.rows,
            cols: this.termRef.current?.terminal?.cols,
        };
        await RpcApi.ControllerResyncCommand(TabRpcClient, {
            tabid: this.tabModel?.tabId ?? globalStore.get(atoms.staticTabId),
            blockid: this.blockId,
            forcerestart: true,
            rtopts: { termsize: termsize },
        });
    }

    async restartSessionWithDurability(isDurable: boolean) {
        await RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("block", this.blockId),
            meta: { "term:durable": isDurable },
        });
        await RpcApi.ControllerDestroyCommand(TabRpcClient, this.blockId);
        const termsize = {
            rows: this.termRef.current?.terminal?.rows,
            cols: this.termRef.current?.terminal?.cols,
        };
        await RpcApi.ControllerResyncCommand(TabRpcClient, {
            tabid: this.tabModel?.tabId ?? globalStore.get(atoms.staticTabId),
            blockid: this.blockId,
            forcerestart: true,
            rtopts: { termsize: termsize },
        });
    }

    getContextMenuItems(): ContextMenuItem[] {
        const menu: ContextMenuItem[] = [];
        const hasSelection = this.termRef.current?.terminal?.hasSelection();
        const selection = hasSelection ? this.termRef.current?.terminal.getSelection() : null;

        if (hasSelection) {
            menu.push({
                label: uiText("Copy", "复制"),
                click: () => {
                    if (selection) {
                        const text =
                            globalStore.get(getSettingsKeyAtom("term:trimtrailingwhitespace")) !== false
                                ? trimTerminalSelection(selection)
                                : selection;
                        navigator.clipboard.writeText(text);
                    }
                },
            });
            menu.push({ type: "separator" });
            menu.push({
                label: uiText("Send to Termove AI", "发送到 Termove AI"),
                click: () => {
                    if (selection) {
                        const aiModel = TermoveAIModel.getInstance();
                        aiModel.appendText(selection, true, { scrollToBottom: true });
                        const layoutModel = WorkspaceLayoutModel.getInstance();
                        if (!layoutModel.getAIPanelVisible()) {
                            layoutModel.setAIPanelVisible(true);
                        }
                        aiModel.focusInput();
                    }
                },
            });

            menu.push({ type: "separator" });
        }

        menu.splice(hasSelection ? 1 : 0, 0, { label: uiText("Paste", "粘贴"), click: () => getApi().nativePaste() });
        menu.push({
            label: uiText("Command history and templates…", "命令历史与模板…"),
            click: () => globalStore.set(this.journalVisible, true),
        });
        menu.push({
            label: uiText("New persistent session (continue on phone)…", "新建持久会话（可在手机继续）…"),
            click: () => {
                fireAndForget(() =>
                    createBlock({ meta: { view: "sessions" } }, false, false, getPlacementForBlockDef({ meta: { view: "sessions" } }))
                );
            },
        });
        menu.push({
            label: uiText("New sensitive terminal (no disk history)", "新建无历史敏感终端（不落盘）"),
            click: () => {
                const blockData = globalStore.get(this.blockAtom);
                const blockDef: BlockDef = {
                    meta: {
                        view: "term",
                        controller: "shell",
                        ...(blockData?.meta?.connection ? { connection: blockData.meta.connection } : {}),
                        ...(blockData?.meta?.["cmd:cwd"] ? { "cmd:cwd": blockData.meta["cmd:cwd"] } : {}),
                        "term:persistoutput": false,
                    },
                };
                fireAndForget(() => createBlock(blockDef, false, false));
            },
        });
        menu.push({
            label: uiText("Clear saved output history on disk for this terminal", "清除此终端已保存的磁盘输出历史"),
            click: () => {
                const confirmed = window.confirm(
                    uiText(
                        "Delete saved terminal output history for this block from filestore.db and checkpoint WAL?\n\nNote: This removes Termove's saved history and compacts the database file, but OS/SSD-level secure wiping still depends on full-disk encryption.",
                        "确定删除此终端保存在本地数据库（filestore.db）中的输出历史并压缩 WAL 文件吗？\n\n说明：这会清除 Termove 数据库中已保存的输出记录；普通清屏不会删除磁盘记录，操作系统或固态硬盘物理块层面的彻底擦除仍依赖全盘加密。"
                    )
                );
                if (!confirmed) {
                    return;
                }
                fireAndForget(async () => {
                    await RpcApi.ClearTerminalOutputHistoryCommand(TabRpcClient, { blockid: this.blockId });
                    this.termRef.current?.terminal?.clear();
                });
            },
        });
        const hoveredLinkUri = this.termRef.current?.hoveredLinkUri;
        if (hoveredLinkUri) {
            let hoveredURL: URL = null;
            try {
                hoveredURL = new URL(hoveredLinkUri);
            } catch (e) {
                // not a valid URL
            }
            if (hoveredURL) {
                menu.push({
                    label: hoveredURL.hostname
                        ? uiText(`Open URL (${hoveredURL.hostname})`, `打开链接 (${hoveredURL.hostname})`)
                        : uiText("Open URL", "打开链接"),
                    click: () => {
                        const blockDef: BlockDef = {
                            meta: {
                                view: "web",
                                url: hoveredURL.toString(),
                            },
                        };
                        createBlock(blockDef, false, false, getPlacementForBlockDef(blockDef));
                    },
                });
                menu.push({
                    label: uiText("Open URL in External Browser", "在外部浏览器中打开链接"),
                    click: () => {
                        getApi().openExternal(hoveredURL.toString());
                    },
                });
                menu.push({ type: "separator" });
            }
        }


        menu.push({ type: "separator" });

        const magnified = globalStore.get(this.nodeModel.isMagnified);
        menu.push({
            label: magnified ? uiText("Un-Magnify Block", "还原面板大小") : uiText("Magnify Block", "放大面板"),
            click: () => {
                this.nodeModel.toggleMagnify();
            },
        });

        menu.push({ type: "separator" });

        const settingsItems = this.getSettingsMenuItems();
        menu.push(...settingsItems);

        return menu;
    }

    getSettingsMenuItems(): ContextMenuItem[] {
        const fullConfig = globalStore.get(atoms.fullConfigAtom);
        const termThemes = fullConfig?.termthemes ?? {};
        const termThemeKeys = Object.keys(termThemes);
        const curThemeName = globalStore.get(getBlockMetaKeyAtom(this.blockId, "term:theme"));
        const defaultFontSize = globalStore.get(getSettingsKeyAtom("term:fontsize")) ?? 12;
        const defaultAllowBracketedPaste = globalStore.get(getSettingsKeyAtom("term:allowbracketedpaste")) ?? true;
        const transparencyMeta = globalStore.get(getBlockMetaKeyAtom(this.blockId, "term:transparency"));
        const blockData = globalStore.get(this.blockAtom);
        const overrideFontSize = blockData?.meta?.["term:fontsize"];

        termThemeKeys.sort((a, b) => {
            return (termThemes[a]["display:order"] ?? 0) - (termThemes[b]["display:order"] ?? 0);
        });
        const defaultTermBlockDef: BlockDef = {
            meta: {
                view: "term",
                controller: "shell",
            },
        };

        const fullMenu: ContextMenuItem[] = [];
        fullMenu.push({
            label: uiText("Split Horizontally", "左右分屏"),
            click: () => {
                const blockData = globalStore.get(this.blockAtom);
                const blockDef: BlockDef = {
                    meta: blockData?.meta || defaultTermBlockDef.meta,
                };
                createBlockSplitHorizontally(blockDef, this.blockId, "after");
            },
        });
        fullMenu.push({
            label: uiText("Split Vertically", "上下分屏"),
            click: () => {
                const blockData = globalStore.get(this.blockAtom);
                const blockDef: BlockDef = {
                    meta: blockData?.meta || defaultTermBlockDef.meta,
                };
                createBlockSplitVertically(blockDef, this.blockId, "after");
            },
        });
        fullMenu.push({ type: "separator" });

        const lastCommand = globalStore.get(this.termRef?.current?.lastCommandAtom);
        const cwd = blockData?.meta?.["cmd:cwd"];
        const canShowFileBrowser = cwd != null && isLikelyOnSameHost(lastCommand);

        if (canShowFileBrowser) {
            fullMenu.push({
                label: uiText("File Browser", "在此目录打开文件面板"),
                click: () => {
                    const blockData = globalStore.get(this.blockAtom);
                    const connection = blockData?.meta?.connection;
                    const cwd = blockData?.meta?.["cmd:cwd"];
                    const meta: Record<string, any> = {
                        view: "preview",
                        file: cwd,
                    };
                    if (connection) {
                        meta.connection = connection;
                    }
                    const blockDef: BlockDef = { meta };
                    createBlock(blockDef, false, false, "files");
                },
            });
            fullMenu.push({ type: "separator" });
        }

        fullMenu.push({
            label: uiText("Save Session As...", "将终端输出另存为..."),
            click: () => {
                if (this.termRef.current) {
                    const content = this.termRef.current.getScrollbackContent();
                    if (content) {
                        fireAndForget(async () => {
                            try {
                                const success = await getApi().saveTextFile("session.log", content);
                                if (!success) {
                                    console.log("Save scrollback cancelled by user");
                                }
                            } catch (error) {
                                console.error("Failed to save scrollback:", error);
                                const errorMessage = error?.message || uiText("An unknown error occurred", "发生未知错误");
                                modalsModel.pushModal("MessageModal", {
                                    children: uiText(
                                        `Failed to save session scrollback: ${errorMessage}`,
                                        `保存终端会话内容失败：${errorMessage}`
                                    ),
                                });
                            }
                        });
                    } else {
                        modalsModel.pushModal("MessageModal", {
                            children: uiText("No scrollback content to save.", "没有可保存的终端输出内容。"),
                        });
                    }
                }
            },
        });
        fullMenu.push({ type: "separator" });

        const builtinThemeNamesZh: Record<string, string> = {
            "Default Dark": "默认深色",
            "Warm Yellow": "暖黄",
        };
        const submenu: ContextMenuItem[] = termThemeKeys.map((themeName) => {
            const rawLabel = termThemes[themeName]["display:name"] ?? themeName;
            return {
                label: uiText(rawLabel, builtinThemeNamesZh[rawLabel] ?? rawLabel),
                type: "checkbox",
                checked: curThemeName == themeName,
                click: () => this.setTerminalTheme(themeName),
            };
        });
        submenu.unshift({
            label: uiText("Default", "默认"),
            type: "checkbox",
            checked: curThemeName == null,
            click: () => this.setTerminalTheme(null),
        });
        const transparencySubMenu: ContextMenuItem[] = [];
        transparencySubMenu.push({
            label: uiText("Default", "默认"),
            type: "checkbox",
            checked: transparencyMeta == null,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:transparency": null },
                });
            },
        });
        transparencySubMenu.push({
            label: uiText("Transparent Background", "半透明背景"),
            type: "checkbox",
            checked: transparencyMeta == 0.5,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:transparency": 0.5 },
                });
            },
        });
        transparencySubMenu.push({
            label: uiText("No Transparency", "不透明背景"),
            type: "checkbox",
            checked: transparencyMeta == 0,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:transparency": 0 },
                });
            },
        });

        const fontSizeSubMenu: ContextMenuItem[] = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(
            (fontSize: number) => {
                return {
                    label: fontSize.toString() + "px",
                    type: "checkbox",
                    checked: overrideFontSize == fontSize,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:fontsize": fontSize },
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
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:fontsize": null },
                });
            },
        });
        const overrideCursor = blockData?.meta?.["term:cursor"] as string | null | undefined;
        const overrideCursorBlink = blockData?.meta?.["term:cursorblink"] as boolean | null | undefined;
        const isCursorDefault = overrideCursor == null && overrideCursorBlink == null;
        // normalize for comparison: null/undefined/"block" all mean "block"
        const effectiveCursor = overrideCursor === "underline" || overrideCursor === "bar" ? overrideCursor : "block";
        const effectiveCursorBlink = overrideCursorBlink === true;
        const cursorSubMenu: ContextMenuItem[] = [
            {
                label: uiText("Default", "默认"),
                type: "checkbox",
                checked: isCursorDefault,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": null, "term:cursorblink": null },
                    });
                },
            },
            {
                label: uiText("Block", "方块"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "block" && !effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "block", "term:cursorblink": false },
                    });
                },
            },
            {
                label: uiText("Block (Blinking)", "方块（闪烁）"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "block" && effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "block", "term:cursorblink": true },
                    });
                },
            },
            {
                label: uiText("Bar", "竖线"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "bar" && !effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "bar", "term:cursorblink": false },
                    });
                },
            },
            {
                label: uiText("Bar (Blinking)", "竖线（闪烁）"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "bar" && effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "bar", "term:cursorblink": true },
                    });
                },
            },
            {
                label: uiText("Underline", "下划线"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "underline" && !effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "underline", "term:cursorblink": false },
                    });
                },
            },
            {
                label: uiText("Underline (Blinking)", "下划线（闪烁）"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "underline" && effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "underline", "term:cursorblink": true },
                    });
                },
            },
        ];
        fullMenu.push({
            label: uiText("Themes", "主题配色"),
            submenu: submenu,
        });
        fullMenu.push({
            label: uiText("Font Size", "字体大小"),
            submenu: fontSizeSubMenu,
        });
        fullMenu.push({
            label: uiText("Cursor", "光标样式"),
            submenu: cursorSubMenu,
        });
        fullMenu.push({
            label: uiText("Transparency", "背景透明度"),
            submenu: transparencySubMenu,
        });
        fullMenu.push({ type: "separator" });
        const advancedSubmenu: ContextMenuItem[] = [];
        const allowBracketedPaste = blockData?.meta?.["term:allowbracketedpaste"];
        advancedSubmenu.push({
            label: uiText("Allow Bracketed Paste Mode", "启用括号粘贴模式"),
            submenu: [
                {
                    label: uiText(
                        `Default (${defaultAllowBracketedPaste ? "On" : "Off"})`,
                        `默认（${defaultAllowBracketedPaste ? "开启" : "关闭"}）`
                    ),
                    type: "checkbox",
                    checked: allowBracketedPaste == null,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:allowbracketedpaste": null },
                        });
                    },
                },
                {
                    label: uiText("On", "开启"),
                    type: "checkbox",
                    checked: allowBracketedPaste === true,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:allowbracketedpaste": true },
                        });
                    },
                },
                {
                    label: uiText("Off", "关闭"),
                    type: "checkbox",
                    checked: allowBracketedPaste === false,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:allowbracketedpaste": false },
                        });
                    },
                },
            ],
        });
        advancedSubmenu.push({
            label: uiText("Force Restart Controller", "强制重启终端控制器"),
            click: () => fireAndForget(() => this.forceRestartController()),
        });
        const isClearOnStart = blockData?.meta?.["cmd:clearonstart"];
        advancedSubmenu.push({
            label: uiText("Clear Output On Restart", "重启时清空输出"),
            submenu: [
                {
                    label: uiText("On", "开启"),
                    type: "checkbox",
                    checked: isClearOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:clearonstart": true },
                        });
                    },
                },
                {
                    label: uiText("Off", "关闭"),
                    type: "checkbox",
                    checked: !isClearOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:clearonstart": false },
                        });
                    },
                },
            ],
        });
        const runOnStart = blockData?.meta?.["cmd:runonstart"];
        advancedSubmenu.push({
            label: uiText("Run On Startup", "启动时自动运行"),
            submenu: [
                {
                    label: uiText("On", "开启"),
                    type: "checkbox",
                    checked: runOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:runonstart": true },
                        });
                    },
                },
                {
                    label: uiText("Off", "关闭"),
                    type: "checkbox",
                    checked: !runOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:runonstart": false },
                        });
                    },
                },
            ],
        });
        const debugConn = blockData?.meta?.["term:conndebug"];
        advancedSubmenu.push({
            label: uiText("Debug Connection", "连接调试日志"),
            submenu: [
                {
                    label: uiText("Off", "关闭"),
                    type: "checkbox",
                    checked: !debugConn,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:conndebug": null },
                        });
                    },
                },
                {
                    label: uiText("Info", "常规信息"),
                    type: "checkbox",
                    checked: debugConn == "info",
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:conndebug": "info" },
                        });
                    },
                },
                {
                    label: uiText("Verbose", "详细日志"),
                    type: "checkbox",
                    checked: debugConn == "debug",
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:conndebug": "debug" },
                        });
                    },
                },
            ],
        });

        const isDurable = globalStore.get(getBlockTermDurableAtom(this.blockId));
        if (isDurable) {
            advancedSubmenu.push({
                label: uiText("Session Durability", "会话持久模式"),
                submenu: [
                    {
                        label: uiText("Restart Session in Standard Mode", "切换为标准会话重启"),
                        click: () => fireAndForget(() => this.restartSessionWithDurability(false)),
                    },
                ],
            });
        } else if (isDurable === false) {
            advancedSubmenu.push({
                label: uiText("Session Durability", "会话持久模式"),
                submenu: [
                    {
                        label: uiText("Restart Session in Durable Mode", "切换为持久会话重启"),
                        click: () => fireAndForget(() => this.restartSessionWithDurability(true)),
                    },
                ],
            });
        }

        fullMenu.push({
            label: uiText("Advanced", "高级选项"),
            submenu: advancedSubmenu,
        });
        if (blockData?.meta?.["term:vdomtoolbarblockid"]) {
            fullMenu.push({ type: "separator" });
            fullMenu.push({
                label: uiText("Close Toolbar", "关闭顶部工具栏"),
                click: () => {
                    RpcApi.DeleteSubBlockCommand(TabRpcClient, { blockid: blockData.meta["term:vdomtoolbarblockid"] });
                },
            });
        }
        return fullMenu;
    }
}

export function getAllBasicTermModels(tabId?: string): TermViewModel[] {
    const targetTabId = tabId ?? globalStore.get(atoms.staticTabId);
    const termModels: TermViewModel[] = [];
    const bcms = getAllBlockComponentModels();
    for (const bcm of bcms) {
        if (bcm?.viewModel?.viewType == "term") {
            const tvm = bcm.viewModel as TermViewModel;
            if (targetTabId && tvm.tabModel?.tabId && tvm.tabModel.tabId !== targetTabId) {
                continue;
            }
            if (tvm.isBasicTerm((atom) => globalStore.get(atom))) {
                termModels.push(tvm);
            }
        }
    }
    return termModels;
}
