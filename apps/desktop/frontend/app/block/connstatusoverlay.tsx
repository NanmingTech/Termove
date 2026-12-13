// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Button } from "@/app/element/button";
import { CopyButton } from "@/app/element/copybutton";
import { useDimensionsWithCallbackRef } from "@/app/hook/useDimensions";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { NodeModel } from "@/layout/index";
import * as util from "@/util/util";
import clsx from "clsx";
import * as jotai from "jotai";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import * as React from "react";
import { BlockEnv } from "./blockenv";
import { makeWshReconnect } from "./connstatusreconnect";

function formatElapsedTime(elapsedMs: number): string {
    if (elapsedMs <= 0) {
        return "";
    }

    const elapsedSeconds = Math.floor(elapsedMs / 1000);

    if (elapsedSeconds < 60) {
        return `${elapsedSeconds}s`;
    }

    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (elapsedMinutes < 60) {
        return `${elapsedMinutes}m`;
    }

    const elapsedHours = Math.floor(elapsedMinutes / 60);
    const remainingMinutes = elapsedMinutes % 60;

    if (elapsedHours < 24) {
        if (remainingMinutes === 0) {
            return `${elapsedHours}h`;
        }
        return `${elapsedHours}h${remainingMinutes}m`;
    }

    return "more than a day";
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
                setElapsedTime(formatElapsedTime(elapsed));
            };

            updateElapsed();
            const interval = setInterval(updateElapsed, 1000);

            return () => clearInterval(interval);
        }, [connStatus.lastactivitybeforestalledtime]);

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
                        title="Connection Stalled"
                    ></i>
                    <div className="text-[11px] font-semibold leading-4 tracking-[0.11px] text-white min-w-0 flex-1 break-words @max-xxs:hidden">
                        Connection to "{displayName || connName}" is stalled
                        {elapsedTime && ` (no activity for ${elapsedTime})`}
                    </div>
                    <div className="flex-1 hidden @max-xxs:block"></div>
                    <Button
                        className={buttonClassName}
                        onClick={onReconnect}
                        title="Reconnect"
                    >
                        <span className="@max-w350:hidden!">Reconnect</span>
                        <i className="fa-sharp fa-solid fa-rotate-right hidden! @max-w350:inline!"></i>
                    </Button>
                    <Button
                        className={buttonClassName}
                        onClick={handleDisconnect}
                        title="Disconnect"
                    >
                        <span className="@max-w350:hidden!">Disconnect</span>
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
        const connName = jotai.useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "connection"));
        const [connModalOpen] = jotai.useAtom(changeConnModalAtom);
        const connStatus = jotai.useAtomValue(waveEnv.getConnStatusAtom(connName));
        const isLayoutMode = jotai.useAtomValue(waveEnv.atoms.controlShiftDelayAtom);
        const [overlayRefCallback, _, domRect] = useDimensionsWithCallbackRef(30);
        const width = domRect?.width;
        const [showError, setShowError] = React.useState(false);
        const wshConfigEnabled =
            jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "conn:wshenabled")) ?? true;
        const configuredDisplayName = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "display:name"));
        const configuredHost = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connName, "ssh:hostname"));
        const connDisplayName = configuredDisplayName?.trim() || configuredHost?.trim() || connName;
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

        let statusText = `Disconnected from "${connDisplayName}"`;
        let showReconnect = true;
        if (connStatus.status == "connecting") {
            statusText = `Connecting to "${connDisplayName}"...`;
            showReconnect = false;
        }
        if (connStatus.status == "connected") {
            showReconnect = false;
        }
        if (showWshError) {
            statusText = `Remote helper error on "${connDisplayName}"`;
        }
        let reconDisplay = null;
        let reconClassName = "outlined grey";
        if (width && width < 350) {
            reconDisplay = <i className="fa-sharp fa-solid fa-rotate-right"></i>;
            reconClassName = clsx(reconClassName, "text-[12px] py-[5px] px-[6px]");
        } else {
            reconDisplay = "Reconnect";
            reconClassName = clsx(reconClassName, "text-[11px] py-[3px] px-[7px]");
        }
        const showIcon = connStatus.status != "connecting";

        React.useEffect(() => {
            const showWshErrorTemp =
                connStatus.status == "connected" &&
                connStatus.wsherror &&
                connStatus.wsherror != "" &&
                wshConfigEnabled;

            setShowWshError(showWshErrorTemp);
        }, [connStatus, wshConfigEnabled]);

        const handleCopy = React.useCallback(
            async (e: React.MouseEvent) => {
                const errTexts = [];
                if (showError) {
                    errTexts.push(`error: ${connStatus.error}`);
                }
                if (showWshError) {
                    errTexts.push(`unable to use wsh: ${connStatus.wsherror}`);
                }
                const textToCopy = errTexts.join("\n");
                await navigator.clipboard.writeText(textToCopy);
            },
            [showError, showWshError, connStatus.error, connStatus.wsherror]
        );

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
                                    <CopyButton className="copy-button" onClick={handleCopy} title="Copy" />
                                    {showError ? <div>error: {connStatus.error}</div> : null}
                                    {showWshError ? <div>unable to use wsh: {connStatus.wsherror}</div> : null}
                                </OverlayScrollbarsComponent>
                            )}
                            {showWshError && (
                                <Button className={reconClassName} onClick={handleReconnectWsh} disabled={isReconnecting}>
                                    {isReconnecting ? "Reconnecting..." : "Reconnect"}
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
