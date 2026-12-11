// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { handleTermoveAIContextMenu } from "@/app/aipanel/aipanel-contextmenu";
import { Tooltip } from "@/app/element/tooltip";
import { useUiText } from "@/app/store/ui-language";
import { memo } from "react";
import { TermoveAIModel } from "./waveai-model";

export interface AIPanelHeaderProps {
    providerLabel?: string;
    onSwitchProvider?: () => void;
    switchProviderDisabled?: boolean;
    onNewChat?: () => void;
    newChatDisabled?: boolean;
}

export const AIPanelHeader = memo(
    ({
        providerLabel,
        onSwitchProvider,
        switchProviderDisabled,
        onNewChat,
        newChatDisabled,
    }: AIPanelHeaderProps) => {
        const t = useUiText();
        const model = TermoveAIModel.getInstance();
        const inBuilder = model.inBuilder;

        const handleKebabClick = (e: React.MouseEvent) => {
            handleTermoveAIContextMenu(e, false);
        };

        const handleContextMenu = (e: React.MouseEvent) => {
            handleTermoveAIContextMenu(e, false);
        };

        const iconBtnClass =
            "flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

        return (
            <div
                className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 select-none min-w-0"
                onContextMenu={handleContextMenu}
            >
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold tracking-tight text-primary whitespace-nowrap">
                        <i className="fa fa-sparkles text-xs text-accent" aria-hidden="true" />
                        <span>Termove AI</span>
                    </h2>
                    {!inBuilder && providerLabel && onSwitchProvider && (
                        <Tooltip content={t("Switch AI provider or account", "切换 AI 服务或账号")} placement="bottom">
                            <button
                                type="button"
                                disabled={switchProviderDisabled}
                                onClick={onSwitchProvider}
                                className="flex min-w-0 max-w-[160px] items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-secondary hover:bg-white/[0.1] hover:text-primary transition-colors cursor-pointer disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                            >
                                <span className="truncate">{providerLabel}</span>
                                <i className="fa fa-chevron-down text-[8px] shrink-0 opacity-70" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    )}
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                    {onNewChat && (
                        <Tooltip content={t("New chat", "新对话")} placement="bottom">
                            <button
                                type="button"
                                aria-label={t("New chat", "新对话")}
                                disabled={newChatDisabled}
                                onClick={onNewChat}
                                className={iconBtnClass}
                            >
                                <i className="fa fa-plus text-xs" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    )}
                    <Tooltip content={t("More options", "更多选项")} placement="bottom">
                        <button
                            type="button"
                            aria-label={t("More options", "更多选项")}
                            onClick={handleKebabClick}
                            className={iconBtnClass}
                        >
                            <i className="fa fa-ellipsis-vertical text-xs" aria-hidden="true" />
                        </button>
                    </Tooltip>
                    {!inBuilder && (
                        <Tooltip content={t("Hide AI panel", "收起 AI 面板")} placement="bottom">
                            <button
                                type="button"
                                aria-label={t("Hide AI panel", "收起 AI 面板")}
                                onClick={() => model.closeTermoveAIPanel()}
                                className={iconBtnClass}
                            >
                                <i className="fa fa-xmark text-xs" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    )}
                </div>
            </div>
        );
    }
);

AIPanelHeader.displayName = "AIPanelHeader";
