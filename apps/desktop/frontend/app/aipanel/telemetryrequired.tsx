// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn } from "@/util/util";
import { useState } from "react";
import { TermoveAIModel } from "./waveai-model";

interface TelemetryRequiredMessageProps {
    className?: string;
}

const TelemetryRequiredMessage = ({ className }: TelemetryRequiredMessageProps) => {
    const t = useUiText();
    const [isEnabling, setIsEnabling] = useState(false);

    const handleEnableTelemetry = async () => {
        setIsEnabling(true);
        try {
            await RpcApi.TermoveAIEnableTelemetryCommand(TabRpcClient);
            setTimeout(() => {
                TermoveAIModel.getInstance().focusInput();
            }, 100);
        } catch (error) {
            console.error("Failed to enable telemetry:", error);
            setIsEnabling(false);
        }
    };

    return (
        <div className={cn("flex flex-col h-full", className)}>
            <div className="flex-grow"></div>
            <div className="flex items-center justify-center p-8 text-center">
                <div className="max-w-md space-y-6">
                    <div className="space-y-4">
                        <i className="fa fa-sparkles text-accent text-5xl"></i>
                        <h2 className="text-2xl font-semibold text-foreground">Termove AI</h2>
                        <p className="text-secondary leading-relaxed">
                            {t(
                                "Builder uses its configured AI service. For personal Codex, a provider key or a local model, open the AI panel in your terminal workspace.",
                                "应用构建器使用其已配置的 AI 服务。如需使用个人 Codex、服务商密钥或本地模型，请在终端工作区中打开 AI 面板。"
                            )}
                        </p>
                    </div>

                    <div className="bg-blue-900/20 border border-blue-500 rounded-lg p-4">
                        <div className="flex items-start gap-3">
                            <i className="fa fa-info-circle text-blue-400 text-lg mt-0.5"></i>
                            <div className="text-left">
                                <div className="text-blue-400 font-medium mb-1">
                                    {t("Builder service settings", "应用构建器服务设置")}
                                </div>
                                <div className="text-secondary text-sm mb-3">
                                    <p className="mb-2">
                                        {t(
                                            "Builder cloud mode requires optional usage reporting. Usage and access follow the configured Builder service.",
                                            "应用构建器云模式需要开启可选的使用情况上报，使用配额与访问权限遵循已配置的构建器服务。"
                                        )}
                                    </p>
                                </div>
                                <button
                                    onClick={handleEnableTelemetry}
                                    disabled={isEnabling}
                                    className="bg-accent/80 hover:bg-accent disabled:bg-accent/50 text-background px-4 py-2 rounded-lg font-medium cursor-pointer disabled:cursor-not-allowed"
                                >
                                    {isEnabling
                                        ? t("Enabling...", "正在开启...")
                                        : t("Enable Telemetry and Continue", "开启统计并继续")}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="text-xs text-secondary">
                        <a
                            href="https://termove.nanmingtech.com/#privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="!text-secondary hover:!text-accent/80 cursor-pointer"
                        >
                            {t("Privacy Policy", "隐私政策")}
                        </a>
                    </div>
                </div>
            </div>
            <div className="flex-grow-[2]"></div>
        </div>
    );
};

TelemetryRequiredMessage.displayName = "TelemetryRequiredMessage";

export { TelemetryRequiredMessage };
