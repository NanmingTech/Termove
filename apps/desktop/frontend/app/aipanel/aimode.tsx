// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Tooltip } from "@/app/element/tooltip";
import { atoms, getSettingsKeyAtom } from "@/app/store/global";
import { useUiText } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn, fireAndForget, makeIconClass } from "@/util/util";
import { useAtomValue } from "jotai";
import { memo, useRef, useState } from "react";
import { getFilteredAIModeConfigs, getModeDisplayName } from "./ai-utils";
import { TermoveAIModel } from "./waveai-model";

interface AIModeMenuItemProps {
    config: AIModeConfigWithMode;
    isSelected: boolean;
    isDisabled: boolean;
    isPremiumDisabled: boolean;
    onClick: () => void;
    isFirst?: boolean;
    isLast?: boolean;
}

const AIModeMenuItem = memo(
    ({ config, isSelected, isDisabled, isPremiumDisabled, onClick, isFirst, isLast }: AIModeMenuItemProps) => {
        const t = useUiText();
        return (
            <button
                type="button"
                key={config.mode}
                onClick={onClick}
                disabled={isDisabled}
                className={cn(
                    "w-full flex flex-col gap-0.5 px-3 text-left transition-colors",
                    isFirst ? "pt-1.5 pb-1" : isLast ? "pt-1 pb-1.5" : "py-1",
                    isDisabled ? "text-zinc-500" : "text-primary hover:bg-white/10 cursor-pointer"
                )}
            >
                <div className="flex items-center gap-2 w-full">
                    <i className={cn(makeIconClass(config["display:icon"] || "sparkles", false), "text-xs shrink-0")}></i>
                    <span className={cn("text-xs truncate", isSelected && "font-semibold text-accent")}>
                        {getModeDisplayName(config)}
                        {isPremiumDisabled && t(" (premium)", "（高级）")}
                    </span>
                    {isSelected && <i className="fa fa-check ml-auto text-[10px] text-accent shrink-0"></i>}
                </div>
                {config["display:description"] && (
                    <div
                        className={cn("text-[11px] pl-5 leading-4", isDisabled ? "text-zinc-500" : "text-muted")}
                        style={{ whiteSpace: "pre-line" }}
                    >
                        {config["display:description"]}
                    </div>
                )}
            </button>
        );
    }
);

AIModeMenuItem.displayName = "AIModeMenuItem";

interface ConfigSection {
    sectionName: string;
    configs: AIModeConfigWithMode[];
    isIncompatible?: boolean;
    noTelemetry?: boolean;
}

function computeCompatibleSections(
    currentMode: string,
    aiModeConfigs: Record<string, AIModeConfigType>,
    waveProviderConfigs: AIModeConfigWithMode[],
    otherProviderConfigs: AIModeConfigWithMode[],
    t: (en: string, zh: string) => string
): ConfigSection[] {
    const currentConfig = aiModeConfigs[currentMode];
    const allConfigs = [...waveProviderConfigs, ...otherProviderConfigs];

    if (!currentConfig) {
        return [{ sectionName: t("Incompatible Models", "不兼容的模型"), configs: allConfigs, isIncompatible: true }];
    }

    const currentSwitchCompat = currentConfig["ai:switchcompat"] || [];
    const compatibleConfigs: AIModeConfigWithMode[] = [{ ...currentConfig, mode: currentMode }];
    const incompatibleConfigs: AIModeConfigWithMode[] = [];

    if (currentSwitchCompat.length === 0) {
        allConfigs.forEach((config) => {
            if (config.mode !== currentMode) {
                incompatibleConfigs.push(config);
            }
        });
    } else {
        allConfigs.forEach((config) => {
            if (config.mode === currentMode) return;

            const configSwitchCompat = config["ai:switchcompat"] || [];
            const hasMatch = currentSwitchCompat.some((currentTag: string) => configSwitchCompat.includes(currentTag));

            if (hasMatch) {
                compatibleConfigs.push(config);
            } else {
                incompatibleConfigs.push(config);
            }
        });
    }

    const sections: ConfigSection[] = [];
    const compatibleSectionName =
        compatibleConfigs.length === 1 ? t("Current", "当前模型") : t("Compatible Models", "兼容模型");
    sections.push({ sectionName: compatibleSectionName, configs: compatibleConfigs });

    if (incompatibleConfigs.length > 0) {
        sections.push({
            sectionName: t("Other Models", "其他模型"),
            configs: incompatibleConfigs,
            isIncompatible: true,
        });
    }

    return sections;
}

function computeModelSections(
    waveProviderConfigs: AIModeConfigWithMode[],
    otherProviderConfigs: AIModeConfigWithMode[],
    telemetryEnabled: boolean,
    inBuilder: boolean,
    t: (en: string, zh: string) => string
): ConfigSection[] {
    const sections: ConfigSection[] = [];

    if (inBuilder && waveProviderConfigs.length > 0) {
        sections.push({
            sectionName: "Termove AI Cloud",
            configs: waveProviderConfigs,
            noTelemetry: !telemetryEnabled,
        });
    }
    if (otherProviderConfigs.length > 0) {
        sections.push({ sectionName: t("Personal Models", "个人模型"), configs: otherProviderConfigs });
    }

    return sections;
}

interface AIModeDropdownProps {
    compatibilityMode?: boolean;
    dropUp?: boolean;
    onSwitchProvider?: () => void;
}

export const AIModeDropdown = memo(({ compatibilityMode = false, dropUp = false, onSwitchProvider }: AIModeDropdownProps) => {
    const t = useUiText();
    const model = TermoveAIModel.getInstance();
    const currentMode = useAtomValue(model.currentAIMode);
    const aiModeConfigs = useAtomValue(model.aiModeConfigs);
    const waveaiModeConfigs = useAtomValue(atoms.waveaiModeConfigAtom);
    const widgetContextEnabled = useAtomValue(model.widgetAccessAtom);
    const hasPremium = useAtomValue(model.hasPremiumAtom);
    const showCloudModes = useAtomValue(getSettingsKeyAtom("waveai:showcloudmodes"));
    const telemetryEnabled = useAtomValue(getSettingsKeyAtom("telemetry:enabled")) ?? false;
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const { waveProviderConfigs, otherProviderConfigs } = getFilteredAIModeConfigs(
        aiModeConfigs,
        showCloudModes,
        model.inBuilder,
        hasPremium,
        currentMode
    );

    const sections: ConfigSection[] = compatibilityMode
        ? computeCompatibleSections(currentMode, aiModeConfigs, waveProviderConfigs, otherProviderConfigs, t)
        : computeModelSections(waveProviderConfigs, otherProviderConfigs, telemetryEnabled, model.inBuilder, t);

    const showSectionHeaders = compatibilityMode || sections.length > 1;

    const handleSelect = (mode: string) => {
        const config = aiModeConfigs[mode];
        if (!config) return;
        if (model.inBuilder && !hasPremium && config["waveai:premium"]) {
            return;
        }
        model.setAIMode(mode);
        setIsOpen(false);
    };

    const displayConfig = aiModeConfigs[currentMode];
    const displayName = displayConfig ? getModeDisplayName(displayConfig) : `${t("Invalid", "无效")} (${currentMode})`;
    const displayIcon = displayConfig ? displayConfig["display:icon"] || "sparkles" : "question";
    const resolvedConfig = waveaiModeConfigs[currentMode];
    const hasToolsSupport = resolvedConfig && resolvedConfig["ai:capabilities"]?.includes("tools");
    const showNoToolsWarning = widgetContextEnabled && resolvedConfig && !hasToolsSupport;

    const handleNewChatClick = () => {
        model.clearChat();
        setIsOpen(false);
    };

    const handleConfigureClick = () => {
        fireAndForget(async () => {
            RpcApi.RecordTEventCommand(
                TabRpcClient,
                {
                    event: "action:other",
                    props: {
                        "action:type": "waveai:configuremodes:contextmenu",
                    },
                },
                { noresponse: true }
            );
            await model.openTermoveAIConfig();
            setIsOpen(false);
        });
    };

    const handleEnableTelemetry = () => {
        fireAndForget(async () => {
            await RpcApi.TermoveAIEnableTelemetryCommand(TabRpcClient);
            setTimeout(() => {
                model.focusInput();
            }, 100);
        });
    };

    return (
        <div className="relative flex min-w-0 items-center gap-1" ref={dropdownRef}>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className={cn(
                    "group flex h-6 max-w-[155px] items-center gap-1.5 rounded-md border px-2 text-[11px] text-secondary hover:text-primary transition-colors cursor-pointer",
                    isOpen
                        ? "border-accent/40 bg-white/12 text-primary"
                        : "border-white/10 bg-white/[0.05] hover:bg-white/[0.1]"
                )}
                title={`${t("Model", "模型")}: ${displayName}`}
            >
                <i className={cn(makeIconClass(displayIcon, false), "text-[10px] shrink-0 text-accent/80")} aria-hidden="true"></i>
                <span className="truncate">{displayName}</span>
                <i className={cn("fa text-[8px] shrink-0 opacity-70", dropUp ? "fa-chevron-up" : "fa-chevron-down")} aria-hidden="true"></i>
            </button>

            {showNoToolsWarning && (
                <Tooltip
                    content={
                        <div className="max-w-xs">
                            {t(
                                'This model does not declare "tools" capability in ai:capabilities, so it cannot inspect widgets or edit files.',
                                '当前模型未启用 "tools" 能力，无法读取工作区面板或直接操作文件。'
                            )}
                        </div>
                    }
                    placement={dropUp ? "top" : "bottom"}
                >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] text-amber-400">
                        <i className="fa fa-triangle-exclamation" aria-hidden="true"></i>
                    </span>
                </Tooltip>
            )}

            {isOpen && (
                <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
                    <div
                        className={cn(
                            "absolute left-0 z-50 w-[min(250px,calc(100cqw-28px))] max-w-[calc(100vw-32px)] max-h-[min(320px,55vh)] overflow-y-auto rounded-xl border border-white/15 bg-modalbg py-1 shadow-xl",
                            dropUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
                        )}
                    >
                        {sections.map((section, sectionIndex) => {
                            const isFirstSection = sectionIndex === 0;
                            const isLastSection = sectionIndex === sections.length - 1;

                            return (
                                <div key={section.sectionName}>
                                    {!isFirstSection && <div className="border-t border-white/10 my-1.5" />}
                                    {showSectionHeaders && (
                                        <>
                                            <div
                                                className={cn(
                                                    "px-3 pb-1 text-[10px] font-medium text-muted uppercase tracking-wide",
                                                    isFirstSection ? "pt-1.5" : "pt-0.5"
                                                )}
                                            >
                                                {section.sectionName}
                                            </div>
                                            {section.isIncompatible && (
                                                <div className="px-3 pb-1 text-[11px] text-amber-300/90">
                                                    {t("Start a new chat to switch", "新建对话后可切换到以下模型")}
                                                </div>
                                            )}
                                            {section.noTelemetry && (
                                                <button
                                                    type="button"
                                                    onClick={handleEnableTelemetry}
                                                    className="px-3 pb-1 text-left text-[11px] text-accent hover:underline cursor-pointer w-full"
                                                >
                                                    {t("(enable telemetry to unlock Cloud)", "（开启统计以解锁云模式）")}
                                                </button>
                                            )}
                                        </>
                                    )}
                                    {section.configs.map((config, index) => {
                                        const isFirst = index === 0 && isFirstSection && !showSectionHeaders;
                                        const isLast = index === section.configs.length - 1 && isLastSection;
                                        const isPremiumDisabled = model.inBuilder && !hasPremium && config["waveai:premium"];
                                        const isIncompatibleDisabled = section.isIncompatible || false;
                                        const isTelemetryDisabled = section.noTelemetry || false;
                                        const isDisabled =
                                            isPremiumDisabled || isIncompatibleDisabled || isTelemetryDisabled;
                                        const isSelected = currentMode === config.mode;
                                        return (
                                            <AIModeMenuItem
                                                key={config.mode}
                                                config={config}
                                                isSelected={isSelected}
                                                isDisabled={isDisabled}
                                                isPremiumDisabled={isPremiumDisabled}
                                                onClick={() => handleSelect(config.mode)}
                                                isFirst={isFirst}
                                                isLast={isLast}
                                            />
                                        );
                                    })}
                                </div>
                            );
                        })}
                        <div className="border-t border-white/10 my-1" />
                        <button
                            type="button"
                            onClick={handleNewChatClick}
                            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-secondary hover:bg-white/10 hover:text-primary cursor-pointer transition-colors text-left"
                        >
                            <i className={cn(makeIconClass("plus", false), "w-3.5 text-center")} aria-hidden="true"></i>
                            <span>{t("New Chat", "新对话")}</span>
                        </button>
                        {onSwitchProvider && (
                            <button
                                type="button"
                                onClick={() => {
                                    setIsOpen(false);
                                    onSwitchProvider();
                                }}
                                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-secondary hover:bg-white/10 hover:text-primary cursor-pointer transition-colors text-left"
                            >
                                <i className={cn(makeIconClass("arrow-right-arrow-left", false), "w-3.5 text-center")} aria-hidden="true"></i>
                                <span>{t("Switch Provider / Codex…", "切换服务商 / Codex…")}</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleConfigureClick}
                            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-secondary hover:bg-white/10 hover:text-primary cursor-pointer transition-colors text-left"
                        >
                            <i className={cn(makeIconClass("gear", false), "w-3.5 text-center")} aria-hidden="true"></i>
                            <span>{t("Configure Models", "管理模型与服务商")}</span>
                        </button>
                    </div>
                </>
            )}
        </div>
    );
});

AIModeDropdown.displayName = "AIModeDropdown";
