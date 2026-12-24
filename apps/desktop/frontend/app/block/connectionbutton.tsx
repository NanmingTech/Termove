// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { computeConnColorNum } from "@/app/block/blockutil";
import { recordTEvent } from "@/app/store/global";
import { useUiText } from "@/app/store/ui-language";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { IconButton } from "@/element/iconbutton";
import * as util from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";
import DotsSvg from "../asset/dots-anim-4.svg";
import { BlockEnv } from "./blockenv";

interface ConnectionButtonProps {
    connection: string;
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>;
    isTerminalBlock?: boolean;
}

export const ConnectionButton = React.memo(
    React.forwardRef<HTMLElement, ConnectionButtonProps>(
        ({ connection, changeConnModalAtom, isTerminalBlock }: ConnectionButtonProps, ref) => {
            const t = useUiText();
            const waveEnv = useTermoveEnv<BlockEnv>();
            const [_connModalOpen, setConnModalOpen] = jotai.useAtom(changeConnModalAtom);
            const isLocal = util.isLocalConnName(connection);
            const connStatus = jotai.useAtomValue(waveEnv.getConnStatusAtom(connection));
            const localName = jotai.useAtomValue(waveEnv.getLocalHostDisplayNameAtom());
            const configuredDisplayName = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connection, "display:name"));
            const configuredHost = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connection, "ssh:hostname"));
            const configuredUser = jotai.useAtomValue(waveEnv.getConnConfigKeyAtom(connection, "ssh:user"));
            const remoteDisplayLabel =
                configuredDisplayName?.trim() ||
                (configuredHost
                    ? `${configuredUser ? configuredUser + "@" : ""}${configuredHost}`
                    : connection);
            let showDisconnectedSlash = false;
            let connIconElem: React.ReactNode = null;
            const connColorNum = computeConnColorNum(connStatus);
            let color = `var(--conn-icon-color-${connColorNum})`;
            const clickHandler = function () {
                recordTEvent("action:other", { "action:type": "conndropdown", "action:initiator": "mouse" });
                setConnModalOpen(true);
            };
            let titleText = null;
            let shouldSpin = false;
            let connDisplayName: string = null;
            let extraDisplayNameClassName = "";
            if (isLocal) {
                color = "var(--color-secondary)";
                if (connection === "local:gitbash") {
                    titleText = t("Connected to Git Bash", "已连接到 Git Bash");
                    connDisplayName = "Git Bash";
                } else {
                    titleText = t("Connected to Local Machine", "已连接到本机");
                    if (localName) {
                        titleText += ` (${localName})`;
                    }
                    if (isTerminalBlock) {
                        connDisplayName = localName;
                        extraDisplayNameClassName = "text-muted group-hover:text-secondary";
                    }
                }
                connIconElem = (
                    <i
                        className={util.cn(util.makeIconClass("laptop", false), "fa-stack-1x mr-[2px]")}
                        style={{ color: color }}
                    />
                );
            } else {
                titleText = t(`Connected to ${remoteDisplayLabel}`, `已连接到 ${remoteDisplayLabel}`);
                let iconName = "arrow-right-arrow-left";
                let iconSvg = null;
                if (connStatus?.status == "connecting") {
                    color = "var(--warning-color)";
                    titleText = t(`Connecting to ${remoteDisplayLabel}`, `正在连接到 ${remoteDisplayLabel}`);
                    shouldSpin = false;
                    iconSvg = (
                        <div className="relative top-[5px] left-[9px] [&_svg]:fill-warning">
                            <DotsSvg />
                        </div>
                    );
                } else if (connStatus?.status == "error") {
                    color = "var(--error-color)";
                    titleText = t(`Error connecting to ${remoteDisplayLabel}`, `连接 ${remoteDisplayLabel} 出错`);
                    if (connStatus?.error != null) {
                        titleText += " (" + connStatus.error + ")";
                    }
                    showDisconnectedSlash = true;
                } else if (!connStatus?.connected) {
                    color = "var(--grey-text-color)";
                    titleText = t(`Disconnected from ${remoteDisplayLabel}`, `已从 ${remoteDisplayLabel} 断开`);
                    showDisconnectedSlash = true;
                } else if (connStatus?.connhealthstatus === "degraded" || connStatus?.connhealthstatus === "stalled") {
                    color = "var(--warning-color)";
                    iconName = "signal-bars-slash";
                    if (connStatus.connhealthstatus === "degraded") {
                        titleText = t(`Connection degraded: ${remoteDisplayLabel}`, `连接质量下降：${remoteDisplayLabel}`);
                    } else {
                        titleText = t(`Connection stalled: ${remoteDisplayLabel}`, `连接无响应：${remoteDisplayLabel}`);
                    }
                }
                if (iconSvg != null) {
                    connIconElem = iconSvg;
                } else {
                    connIconElem = (
                        <i
                            className={util.cn(util.makeIconClass(iconName, false), "fa-stack-1x mr-[2px]")}
                            style={{ color: color }}
                        />
                    );
                }
            }

            const wshProblem = connection && !connStatus?.wshenabled && connStatus?.status == "connected";
            const showNoWshButton = wshProblem && !isLocal;

            return (
                <>
                    <button
                        ref={ref as React.Ref<HTMLButtonElement>}
                        type="button"
                        data-testid="connection-button"
                        aria-label={titleText ?? t("Switch connection", "切换连接")}
                        aria-haspopup="dialog"
                        className="group flex items-center flex-nowrap overflow-hidden text-ellipsis min-w-0 font-normal text-primary rounded-sm bg-transparent border-0 p-0 hover:bg-highlightbg focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent cursor-pointer"
                        onClick={clickHandler}
                        title={titleText}
                    >
                        <span
                            className={util.cn(
                                "fa-stack flex-[1_1_auto] overflow-hidden",
                                shouldSpin ? "fa-spin" : null
                            )}
                        >
                            {connIconElem}
                            <i
                                className={util.cn(
                                    "fa-slash fa-solid fa-stack-1x mr-[2px] [text-shadow:0_1px_black,0_1.5px_black]",
                                    showDisconnectedSlash ? "opacity-100" : "opacity-0"
                                )}
                                style={{ color: color }}
                            />
                        </span>
                        {connDisplayName ? (
                            <span
                                className={util.cn(
                                    "flex-[1_2_auto] overflow-hidden pr-1 ellipsis",
                                    extraDisplayNameClassName
                                )}
                            >
                                {connDisplayName}
                            </span>
                        ) : isLocal ? null : (
                            <span className="flex-[1_2_auto] overflow-hidden pr-1 ellipsis">{remoteDisplayLabel}</span>
                        )}
                    </button>
                    {showNoWshButton && (
                        <IconButton
                            decl={{
                                elemtype: "iconbutton",
                                icon: "link-slash",
                                title: t("wsh is not installed for this connection", "此连接尚未启用远程增强助手 (wsh)"),
                                click: clickHandler,
                            }}
                        />
                    )}
                </>
            );
        }
    )
);
ConnectionButton.displayName = "ConnectionButton";
