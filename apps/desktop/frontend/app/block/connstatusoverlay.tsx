// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { BlockModel } from "@/app/block/block-model";
import { Button } from "@/app/element/button";
import { CopyButton } from "@/app/element/copybutton";
import { useDimensionsWithCallbackRef } from "@/app/hook/useDimensions";
import { changeBlockConnection } from "@/app/modals/conntypeahead-utils";
import { useIsUiChinese } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { NodeModel } from "@/layout/index";
import { WOS } from "@/store/global";
import * as util from "@/util/util";
import clsx from "clsx";
import * as jotai from "jotai";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import * as React from "react";
import { BlockEnv } from "./blockenv";
import { makeWshReconnect } from "./connstatusreconnect";

export function translateBackendConnError(rawError: string | null | undefined, isChinese: boolean): string {
    if (!rawError) {
        return "";
    }
    if (!isChinese) {
        return rawError;
    }
    let text = rawError;
    text = text.replace(
        /^Connecting from (.+?) to (.+?) \(jump number (\d+)\), Error: /i,
        "从 $1 跳转连接至 $2（第 $3 跳）失败："
    );
    text = text.replace(/^Connecting to (.+?), Error: /i, "连接 $1 失败：");
    text = text.replace(/\[([a-z-]+(?::[a-z-]+)?)\]\s*/gi, (_, code: string) => {
        const lower = code.toLowerCase();
        const codeMap: Record<string, string> = {
            "config-parse": "SSH 配置解析错误",
            "config-default": "默认 SSH 配置错误",
            "proxy-depth": "跳板机层数超限",
            "proxy-parse": "跳板机配置解析错误",
            "secret-error": "密钥库读取错误",
            "secret-notfound": "未找到密码密钥",
            "knownhosts-none": "缺少 known_hosts 文件",
            "knownhosts-format": "known_hosts 格式错误",
            "dial-error": "网络连接失败",
            "dial-error:dns": "域名解析失败",
            "dial-error:refused": "目标拒绝连接",
            "dial-error:timeout": "连接超时",
            "dial-error:context-canceled": "连接已取消或超时",
            "dial-error:no-route": "无法路由到目标主机",
            "dial-error:host-unreachable": "目标主机不可达",
            "dial-error:net-unreachable": "网络不可达",
            "dial-error:conn-reset": "连接被重置",
            "dial-error:perm-denied": "网络权限被拒绝",
            "dial-error:other": "网络拨号错误",
            "dial-proxy-jump": "跳板机连接失败",
            "hostkey-revoked": "主机密钥已被吊销",
            "hostkey-changed": "远程主机密钥已变更",
            "hostkey-verify": "主机密钥校验失败",
            "user-cancelled": "已取消操作",
            "user-timeout": "等待输入超时",
            "auth-failed": "身份认证失败",
        };
        return codeMap[lower] ? `【${codeMap[lower]}】` : "";
    });
    text = text.replace(/invalid format of user@host argument/gi, "连接地址格式无效（请使用“用户名@主机[:端口]”格式）");
    text = text.replace(/invalid IPv6 address/gi, "IPv6 地址格式无效");
    text = text.replace(/invalid SSH port/gi, "SSH 端口号无效");
    text = text.replace(/error parsing connection name:\s*/gi, "解析连接名称失败：");
    text = text.replace(/error parsing connection:\s*/gi, "解析连接失败：");
    text = text.replace(/connection not found:\s*/gi, "未找到连接：");
    text = text.replace(/ssh:passwordsecretname "([^"]+)" not found in secret store/gi, "密钥库中未找到密码密钥“$1”");
    text = text.replace(/error retrieving ssh:passwordsecretname "([^"]+)":\s*/gi, "读取密码密钥“$1”失败：");
    text = text.replace(/no identity files remaining/gi, "未找到可用的 SSH 私钥文件");
    text = text.replace(
        /ssh: handshake failed: ssh: unable to authenticate, attempted methods \[([^\]]*)\], no supported methods remain/gi,
        "SSH 握手与身份认证失败（已尝试认证方式：[$1]，没有可用的认证方式）"
    );
    text = text.replace(/ssh: handshake failed:\s*/gi, "SSH 握手失败：");
    text = text.replace(/ssh: unable to authenticate/gi, "SSH 身份认证失败");
    text = text.replace(/remote host identification has changed/gi, "远程主机密钥指纹已发生变化，请检查 known_hosts");
    text = text.replace(/canceled by the user/gi, "用户已取消");
    text = text.replace(/user selected no/gi, "用户选择了否");
    text = text.replace(/dial tcp ([^:]+:\d+):\s*/gi, "连接 TCP $1：");
    text = text.replace(/dial tcp:\s*/gi, "TCP 连接错误：");
    text = text.replace(/lookup ([^\s:]+)([^:]*): no such host/gi, "无法解析主机域名 $1");
    text = text.replace(/no such host/gi, "找不到该主机（域名解析失败）");
    text = text.replace(
        /connectex: No connection could be made because the target machine actively refused it\.?/gi,
        "目标主机拒绝了连接请求"
    );
    text = text.replace(
        /connectex: A connection attempt failed because the connected party did not properly respond after a period of time[^.]*\.?/gi,
        "连接超时，目标主机未响应"
    );
    text = text.replace(/connect: connection refused/gi, "连接被拒绝");
    text = text.replace(/connection refused/gi, "连接被拒绝");
    text = text.replace(/i\/o timeout/gi, "网络读写超时");
    text = text.replace(/context deadline exceeded/gi, "操作超时");
    text = text.replace(/context canceled/gi, "操作已取消");
    text = text.replace(/context timeout/gi, "连接超时");
    text = text.replace(/network is unreachable/gi, "网络不可达");
    text = text.replace(/no route to host/gi, "无法路由到目标主机");
    text = text.replace(/host is unreachable/gi, "目标主机不可达");
    text = text.replace(/connection reset by peer/gi, "连接被远端重置");
    text = text.replace(/ssh client is not connected/gi, "SSH 客户端未连接");
    text = text.replace(/timeout waiting for connserver to register/gi, "等待远端辅助服务响应超时");
    text = text.replace(/error installing wsh to remote:\s*/gi, "向远端安装 wsh 扩展失败：");
    text = text.replace(/error installing wsh:\s*/gi, "安装 wsh 扩展失败：");
    text = text.replace(
        /device credential invalid or revoked \(401\)/gi,
        "设备凭据已失效或已被主机撤销（401），请重新配对或更新连接凭据"
    );
    text = text.replace(
        /missing device credential for personal relay "([^"]+)"/gi,
        "缺少个人中继“$1”的设备凭据，请在连接设置或跨设备会话中配置凭据"
    );
    text = text.replace(
        /personal relay requires https:\/\/ \(or http:\/\/localhost\)/gi,
        "个人中继地址必须使用 https://（仅本机回环允许 http://localhost）"
    );
    text = text.replace(/invalid relay endpoint URL/gi, "个人中继地址格式无效");
    text = text.replace(/relay endpoint is required/gi, "未填写个人中继地址");
    return text;
}

function formatElapsedTime(elapsedMs: number, isChinese: boolean): string {
    if (elapsedMs <= 0) {
        return "";
    }

    const elapsedSeconds = Math.floor(elapsedMs / 1000);

    if (elapsedSeconds < 60) {
        return isChinese ? `${elapsedSeconds} 秒` : `${elapsedSeconds}s`;
    }

    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (elapsedMinutes < 60) {
        return isChinese ? `${elapsedMinutes} 分钟` : `${elapsedMinutes}m`;
    }

    const elapsedHours = Math.floor(elapsedMinutes / 60);
    const remainingMinutes = elapsedMinutes % 60;

    if (elapsedHours < 24) {
        if (remainingMinutes === 0) {
            return isChinese ? `${elapsedHours} 小时` : `${elapsedHours}h`;
        }
        return isChinese ? `${elapsedHours} 小时 ${remainingMinutes} 分钟` : `${elapsedHours}h${remainingMinutes}m`;
    }

    return isChinese ? "超过一天" : "more than a day";
}

const StalledOverlay = React.memo(
    ({
        connName,
        displayName,
        connStatus,
        onReconnect,
        overlayRefCallback,
    }: {
        connName: string;
        displayName?: string;
        connStatus: ConnStatus;
        onReconnect: () => void;
        overlayRefCallback: (el: HTMLDivElement | null) => void;
    }) => {
        const [elapsedTime, setElapsedTime] = React.useState<string>("");
        const isChinese = useIsUiChinese();

        const waveEnv = useTermoveEnv<BlockEnv>();
        const handleDisconnect = React.useCallback(() => {
            const prtn = waveEnv.rpc.ConnDisconnectCommand(TabRpcClient, connName, { timeout: 5000 });
            prtn.catch((e) => console.log("error disconnecting", connName, e));
        }, [connName, waveEnv]);

        React.useEffect(() => {
            if (!connStatus.lastactivitybeforestalledtime) {
                return;
            }

            const updateElapsed = () => {
                const now = Date.now();
                const lastActivity = connStatus.lastactivitybeforestalledtime!;
                const elapsed = now - lastActivity;
                setElapsedTime(formatElapsedTime(elapsed, isChinese));
            };

            updateElapsed();
            const interval = setInterval(updateElapsed, 1000);

            return () => clearInterval(interval);
        }, [connStatus.lastactivitybeforestalledtime, isChinese]);

        const buttonClassName =
            "outlined grey text-[11px] py-[3px] px-[7px] @max-w350:text-[12px] @max-w350:py-[5px] @max-w350:px-[6px]";

        return (
            <div
                className="@container absolute top-[calc(var(--header-height)+6px)] left-1.5 right-1.5 z-[var(--zindex-block-mask-inner)] overflow-hidden rounded-md bg-[var(--conn-status-overlay-bg-color)] backdrop-blur-[50px] shadow-lg opacity-90"
                ref={overlayRefCallback}
            >
                <div className="flex items-center gap-3 w-full pt-2.5 pb-2.5 pr-2 pl-3">
                    <i
                        className="fa-solid fa-triangle-exclamation text-warning text-base shrink-0"
                        title={isChinese ? "连接响应停滞" : "Connection Stalled"}
                    ></i>
                    <div className="text-[11px] font-semibold leading-4 tracking-[0.11px] text-white min-w-0 flex-1 break-words @max-xxs:hidden">
                        {isChinese
                            ? `到“${displayName || connName}”的连接无响应${elapsedTime ? `（已持续 ${elapsedTime} 无活动）` : ""}`
                            : `Connection to "${displayName || connName}" is stalled${elapsedTime ? ` (no activity for ${elapsedTime})` : ""}`}
                    </div>
                    <div className="flex-1 hidden @max-xxs:block"></div>
                    {isChinese ? (
                        <Button className={buttonClassName} onClick={onReconnect} title="重新连接">
                            <span className="@max-w350:hidden!">重新连接</span>
                            <i className="fa-sharp fa-solid fa-rotate-right hidden! @max-w350:inline!"></i>
                        </Button>
                    ) : (
                        <Button className={buttonClassName} onClick={onReconnect} title="Reconnect">
                            <span className="@max-w350:hidden!">Reconnect</span>
                            <i className="fa-sharp fa-solid fa-rotate-right hidden! @max-w350:inline!"></i>
                        </Button>
                    )}
                    <Button
                        className={buttonClassName}
                        onClick={handleDisconnect}
                        title={isChinese ? "断开连接" : "Disconnect"}
                    >
                        <span className="@max-w350:hidden!">{isChinese ? "断开连接" : "Disconnect"}</span>
                        <i className="fa-solid fa-link-slash hidden! @max-w350:inline!"></i>
                    </Button>
                </div>
            </div>
        );
    }
);
StalledOverlay.displayName = "StalledOverlay";

export const ConnStatusOverlay = React.memo(
    ({
        nodeModel,
        viewModel,
        changeConnModalAtom,
    }: {
        nodeModel: NodeModel;
        viewModel: ViewModel;
        changeConnModalAtom: jotai.PrimitiveAtom<boolean>;
    }) => {
        const waveEnv = useTermoveEnv<BlockEnv>();
        const isChinese = useIsUiChinese();
        const connName = jotai.useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "connection"));
        const [connModalOpen, setConnModalOpen] = jotai.useAtom(changeConnModalAtom);
        const connStatus = jotai.useAtomValue(waveEnv.getConnStatusAtom(connName));
        const switchState = jotai.useAtomValue(BlockModel.getInstance().getBlockConnSwitchStateAtom(nodeModel.blockId));
        const [blockData] = WOS.useTermoveObjectValue<Block>(WOS.makeORef("block", nodeModel.blockId));
        const isLayoutMode = jotai.useAtomValue(waveEnv.atoms.controlShiftDelayAtom);
        const [overlayRefCallback, _, domRect] = useDimensionsWithCallbackRef(30);
        const width = domRect?.width;
        const [showError, setShowError] = React.useState(false);
        const wshConfigEnabled =
            jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "conn:wshenabled")) ?? true;
        const configuredDisplayName = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "display:name"));
        const configuredHost = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "ssh:hostname"));
        const configuredRelay = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "relay:endpoint"));
        const connDisplayName =
            configuredDisplayName?.trim() || configuredHost?.trim() || configuredRelay?.trim() || connName;
        const [showWshError, setShowWshError] = React.useState(false);
        const [isReconnecting, setIsReconnecting] = React.useState(false);

        React.useEffect(() => {
            if (width) {
                const hasError = !util.isBlank(connStatus.error);
                const showError = hasError && width >= 250 && connStatus.status == "error";
                setShowError(showError);
            }
        }, [width, connStatus, setShowError]);

        const handleTryReconnect = React.useCallback(() => {
            const prtn = (async () => {
                if (connStatus.status == "connected") {
                    try {
                        await waveEnv.rpc.ConnDisconnectCommand(TabRpcClient, connName, { timeout: 15000 });
                    } catch (e) {
                        console.log("error disconnecting stalled connection", connName, e);
                    }
                }
                await waveEnv.rpc.ConnConnectCommand(
                    TabRpcClient,
                    { host: connName, logblockid: nodeModel.blockId },
                    { timeout: 60000 }
                );
            })();
            prtn.catch((e) => console.log("error reconnecting", connName, e));
        }, [connName, connStatus.status, nodeModel.blockId, waveEnv]);

        const reconnectWsh = React.useMemo(
            () =>
                makeWshReconnect({
                    reinstall: () =>
                        waveEnv.rpc.ConnReinstallWshCommand(
                            TabRpcClient,
                            { connname: connName, logblockid: nodeModel.blockId },
                            { timeout: 120000 }
                        ),
                    disconnect: () =>
                        waveEnv.rpc.ConnDisconnectCommand(TabRpcClient, connName, { timeout: 30000 }),
                    connect: () =>
                        waveEnv.rpc.ConnConnectCommand(
                            TabRpcClient,
                            { host: connName, logblockid: nodeModel.blockId },
                            { timeout: 120000 }
                        ),
                }),
            [connName, nodeModel.blockId, waveEnv]
        );

        const handleReconnectWsh = React.useCallback(async () => {
            setIsReconnecting(true);
            try {
                await reconnectWsh();
            } catch (e) {
                console.log("error reconnecting wsh", connName, e);
            } finally {
                setIsReconnecting(false);
            }
        }, [connName, reconnectWsh]);

        const handleRemoveWshError = React.useCallback(async () => {
            try {
                await waveEnv.rpc.DismissWshFailCommand(TabRpcClient, connName);
            } catch (e) {
                console.log("unable to dismiss wsh error: ", e);
            }
        }, [connName, waveEnv]);

        let statusText = isChinese ? `已断开与“${connDisplayName}”的连接` : `Disconnected from "${connDisplayName}"`;
        let showReconnect = true;
        if (connStatus.status == "connecting") {
            statusText = isChinese ? `正在连接“${connDisplayName}”...` : `Connecting to "${connDisplayName}"...`;
            showReconnect = false;
        }
        if (connStatus.status == "connected") {
            showReconnect = false;
        }
        if (showWshError) {
            statusText = isChinese ? `“${connDisplayName}”远程辅助程序出错` : `Remote helper error on "${connDisplayName}"`;
        }
        let reconDisplay = null;
        let reconClassName = "outlined grey";
        if (width && width < 350) {
            reconDisplay = <i className="fa-sharp fa-solid fa-rotate-right"></i>;
            reconClassName = clsx(reconClassName, "text-[12px] py-[5px] px-[6px]");
        } else {
            reconDisplay = isChinese ? "重新连接" : "Reconnect";
            reconClassName = clsx(reconClassName, "text-[11px] py-[3px] px-[7px]");
        }
        const showIcon = connStatus.status != "connecting";
        const localizedErrorText = translateBackendConnError(connStatus.error, isChinese);
        const localizedWshErrorText = translateBackendConnError(connStatus.wsherror, isChinese);
        const wshReconnectEn = isReconnecting ? "Reconnecting..." : "Reconnect";
        const wshReconnectLabel = isChinese ? (isReconnecting ? "正在重新连接..." : "重新连接") : wshReconnectEn;

        React.useEffect(() => {
            const showWshErrorTemp =
                viewModel?.viewType !== "preview" &&
                connStatus.status == "connected" &&
                connStatus.wsherror &&
                connStatus.wsherror != "" &&
                wshConfigEnabled;

            setShowWshError(showWshErrorTemp);
        }, [connStatus, wshConfigEnabled, viewModel?.viewType]);

        const handleCopy = React.useCallback(
            async (e: React.MouseEvent) => {
                const errTexts = [];
                if (showError) {
                    errTexts.push(isChinese ? `错误：${localizedErrorText}` : `error: ${connStatus.error}`);
                }
                if (showWshError) {
                    errTexts.push(
                        isChinese ? `无法使用 wsh：${localizedWshErrorText}` : `unable to use wsh: ${connStatus.wsherror}`
                    );
                }
                const textToCopy = errTexts.join("\n");
                await navigator.clipboard.writeText(textToCopy);
            },
            [showError, showWshError, connStatus.error, connStatus.wsherror, isChinese, localizedErrorText, localizedWshErrorText]
        );

        const handleRetrySwitch = React.useCallback(() => {
            if (!switchState?.targetConn) {
                return;
            }
            const targetConn = switchState.targetConn;
            const currentHostLabel = switchState.currentHostLabel;
            BlockModel.getInstance().setBlockConnSwitchState(nodeModel.blockId, {
                blockId: nodeModel.blockId,
                targetConn,
                currentHostLabel,
                status: "connecting",
                updatedAt: Date.now(),
            });
            util.fireAndForget(async () => {
                try {
                    await changeBlockConnection({
                        rpc: RpcApi,
                        rpcClient: TabRpcClient,
                        blockId: nodeModel.blockId,
                        blockORef: WOS.makeORef("block", nodeModel.blockId),
                        blockMeta: blockData?.meta,
                        connName: targetConn,
                    });
                    BlockModel.getInstance().setBlockConnSwitchState(nodeModel.blockId, null);
                } catch (e) {
                    const rawMessage = e instanceof Error ? e.message : String(e ?? "");
                    const friendlyError = translateBackendConnError(rawMessage, isChinese) || rawMessage;
                    BlockModel.getInstance().setBlockConnSwitchState(nodeModel.blockId, {
                        blockId: nodeModel.blockId,
                        targetConn,
                        currentHostLabel,
                        status: "error",
                        error:
                            friendlyError ||
                            (isChinese
                                ? "连接失败，请检查主机地址、端口、网络与凭据。"
                                : "Connection failed. Check host, port, network, and credentials."),
                        updatedAt: Date.now(),
                    });
                }
            });
        }, [switchState, nodeModel.blockId, waveEnv.rpc, blockData?.meta, isChinese]);

        const handleDismissSwitch = React.useCallback(() => {
            BlockModel.getInstance().setBlockConnSwitchState(nodeModel.blockId, null);
        }, [nodeModel.blockId]);

        if (switchState != null && !connModalOpen && !isLayoutMode) {
            const isError = switchState.status === "error";
            return (
                <div
                    role="alert"
                    aria-live="assertive"
                    data-testid="conn-switch-banner"
                    className={clsx(
                        "absolute top-[calc(var(--header-height)+6px)] left-2 right-2 z-[var(--zindex-block-mask-inner)] rounded-md border px-3 py-2.5 shadow-lg backdrop-blur-md",
                        isError
                            ? "border-red-500/60 bg-zinc-950/95 text-primary"
                            : "border-amber-500/50 bg-zinc-950/92 text-primary"
                    )}
                >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <i
                                className={clsx(
                                    "mt-0.5 text-sm shrink-0",
                                    isError
                                        ? "fa-solid fa-circle-exclamation text-red-400"
                                        : "fa-solid fa-spinner fa-spin text-amber-400"
                                )}
                                aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold leading-5 text-primary break-words">
                                    {isError
                                        ? isChinese
                                            ? `连接“${switchState.targetConn}”失败，当前仍在：${switchState.currentHostLabel}`
                                            : `Failed to connect to "${switchState.targetConn}". Still on: ${switchState.currentHostLabel}`
                                        : isChinese
                                          ? `正在连接到“${switchState.targetConn}”，当前仍在：${switchState.currentHostLabel}…`
                                          : `Connecting to "${switchState.targetConn}" (still on ${switchState.currentHostLabel})…`}
                                </div>
                                {isError && switchState.error && (
                                    <div className="mt-1 text-[11px] leading-4 text-secondary break-words">
                                        {switchState.error}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                            {isError && (
                                <>
                                    <Button
                                        className="outlined grey text-[11px] py-[3px] px-[8px]"
                                        onClick={handleRetrySwitch}
                                    >
                                        {isChinese ? "重试" : "Retry"}
                                    </Button>
                                    <Button
                                        className="outlined grey text-[11px] py-[3px] px-[8px]"
                                        onClick={() => setConnModalOpen(true)}
                                    >
                                        {isChinese ? "切换主机" : "Switch Host"}
                                    </Button>
                                </>
                            )}
                            <Button
                                className="outlined grey text-[11px] py-[3px] px-[7px]"
                                aria-label={isChinese ? "关闭连接提示" : "Dismiss connection notice"}
                                title={isChinese ? "关闭提示" : "Dismiss"}
                                onClick={handleDismissSwitch}
                            >
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </Button>
                        </div>
                    </div>
                </div>
            );
        }

        if (configuredRelay?.trim() || connName?.startsWith("relay:")) {
            return null;
        }
        const showStalled = connStatus.status == "connected" && connStatus.connhealthstatus == "stalled";
        if (!showWshError && !showStalled && (isLayoutMode || connStatus.status == "connected" || connModalOpen)) {
            return null;
        }

        if (showStalled && !showWshError) {
            return (
                <StalledOverlay
                    connName={connName}
                    displayName={connDisplayName}
                    connStatus={connStatus}
                    onReconnect={handleTryReconnect}
                    overlayRefCallback={overlayRefCallback}
                />
            );
        }

        return (
            <div className="connstatus-overlay" ref={overlayRefCallback}>
                <div className="connstatus-content">
                    <div className={clsx("connstatus-status-icon-wrapper", { "has-error": showError || showWshError })}>
                        {showIcon && <i className="fa-solid fa-triangle-exclamation"></i>}
                        <div className="connstatus-status ellipsis">
                            <div className="connstatus-status-text">{statusText}</div>
                            {(showError || showWshError) && (
                                <OverlayScrollbarsComponent
                                    className="connstatus-error"
                                    options={{ scrollbars: { autoHide: "leave" } }}
                                >
                                    <CopyButton
                                        className="copy-button"
                                        onClick={handleCopy}
                                        title={isChinese ? "复制" : "Copy"}
                                    />
                                    {showError ? (
                                        <div>{isChinese ? `错误：${localizedErrorText}` : `error: ${connStatus.error}`}</div>
                                    ) : null}
                                    {showWshError ? (
                                        <div>
                                            {isChinese
                                                ? `无法使用 wsh：${localizedWshErrorText}`
                                                : `unable to use wsh: ${connStatus.wsherror}`}
                                        </div>
                                    ) : null}
                                </OverlayScrollbarsComponent>
                            )}
                            {showWshError && (
                                <Button className={reconClassName} onClick={handleReconnectWsh} disabled={isReconnecting}>
                                    {wshReconnectLabel}
                                </Button>
                            )}
                        </div>
                    </div>
                    {showReconnect ? (
                        <div className="connstatus-actions">
                            <Button className={reconClassName} onClick={handleTryReconnect}>
                                {reconDisplay}
                            </Button>
                        </div>
                    ) : null}
                    {showWshError ? (
                        <div className="connstatus-actions">
                            <Button className={`fa-xmark fa-solid ${reconClassName}`} onClick={handleRemoveWshError} />
                        </div>
                    ) : null}
                </div>
            </div>
        );
    }
);
ConnStatusOverlay.displayName = "ConnStatusOverlay";
