// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { handleTermoveAIContextMenu } from "@/app/aipanel/aipanel-contextmenu";
import { waveAIHasSelection } from "@/app/aipanel/waveai-focus-utils";
import { useTabBackground } from "@/app/block/blockutil";
import { ErrorBoundary } from "@/app/element/errorboundary";
import { atoms, getSettingsKeyAtom } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useTabModelMaybe } from "@/app/store/tab-model";
import { useUiText } from "@/app/store/ui-language";
import { isBuilderWindow } from "@/app/store/windowtype";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { checkKeyPressed, keydownWrapper } from "@/util/keyutil";
import { cn } from "@/util/util";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import * as jotai from "jotai";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useDrop } from "react-dnd";
import { formatFileSizeError, getModeDisplayName, isAcceptableFile, validateFileSize } from "./ai-utils";
import { AIDroppedFiles } from "./aidroppedfiles";
import { AIPanelHeader } from "./aipanelheader";
import { AIPanelInput } from "./aipanelinput";
import { AIPanelMessages } from "./aipanelmessages";
import { AIRateLimitStrip } from "./airatelimitstrip";
import { TermoveUIMessage } from "./aitypes";
import { codexInPanel } from "./draft-routing";
import { PersonalAISetup } from "./personalaisetup";
import { TelemetryRequiredMessage } from "./telemetryrequired";
import { TermoveAIModel } from "./waveai-model";

const AIBlockMask = memo(() => {
    return (
        <div
            key="block-mask"
            className="absolute top-0 left-0 right-0 bottom-0 border-1 border-transparent pointer-events-auto select-none p-0.5"
            style={{
                borderRadius: "var(--block-border-radius)",
                zIndex: "var(--zindex-block-mask-inner)",
            }}
        >
            <div
                className="w-full mt-[44px] h-[calc(100%-44px)] flex items-center justify-center"
                style={{
                    backgroundColor: "rgb(from var(--block-bg-color) r g b / 50%)",
                }}
            >
                <div className="font-bold opacity-70 mt-[-25%] text-[60px]">0</div>
            </div>
        </div>
    );
});

AIBlockMask.displayName = "AIBlockMask";

const AIDragOverlay = memo(() => {
    const t = useUiText();
    return (
        <div
            key="drag-overlay"
            className="absolute inset-0 bg-accent/15 backdrop-blur-[2px] border-2 border-dashed border-accent rounded-lg flex items-center justify-center z-20 p-4"
        >
            <div className="text-accent text-center">
                <i className="fa fa-upload text-2xl mb-2"></i>
                <div className="text-sm font-semibold">{t("Drop files to attach", "松开以添加附件")}</div>
                <div className="text-xs text-secondary mt-1">
                    {t("Images, PDFs, and text/code files supported", "支持图片、PDF 及文本/代码文件")}
                </div>
            </div>
        </div>
    );
});

AIDragOverlay.displayName = "AIDragOverlay";

function isLocalEndpoint(endpoint?: string): boolean {
    if (!endpoint) return false;
    try {
        const host = new URL(endpoint).hostname;
        return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    } catch {
        return false;
    }
}

const AIProviderStatusBar = memo(({ config, onConfigure }: { config?: AIModeConfigType; onConfigure: () => void }) => {
    const t = useUiText();
    if (!config) return null;
    const isLocal = isLocalEndpoint(config["ai:endpoint"]);
    const modelName = config["ai:model"] || getModeDisplayName(config);
    const billingLabel = isLocal
        ? t("Local model", "本地模型")
        : t("Personal API account", "个人 API 账号");

    return (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-3 py-1.5 text-[11px] text-secondary">
            <div className="flex min-w-0 items-center gap-1.5">
                <i
                    className={cn("fa text-[10px] shrink-0 text-accent/80", isLocal ? "fa-server" : "fa-key")}
                    aria-hidden="true"
                />
                <span className="truncate font-medium text-primary/90" title={modelName}>
                    {modelName}
                </span>
                <span className="opacity-40 shrink-0">·</span>
                <span className="truncate text-muted">{billingLabel}</span>
            </div>
            <button
                type="button"
                onClick={onConfigure}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer"
                title={t("Manage personal models", "管理个人模型")}
            >
                {t("Models", "模型设置")}
            </button>
        </div>
    );
});
AIProviderStatusBar.displayName = "AIProviderStatusBar";

const AIWelcomeMessage = memo(({ model }: { model: TermoveAIModel }) => {
    const t = useUiText();
    const suggestions = [
        {
            icon: "fa-bug",
            label: t("Explain the latest terminal error", "解释当前终端里的报错"),
            prompt: t("Explain the latest error in my terminal and how to fix it.", "帮我分析当前终端里最新的报错，并给出修复方法。"),
        },
        {
            icon: "fa-terminal",
            label: t("Write a shell command", "帮我写一条 Shell 命令"),
            prompt: t("Write a shell command to ", "帮我写一条命令用来"),
        },
        {
            icon: "fa-folder-open",
            label: t("Summarize files in this workspace", "分析当前工作区文件"),
            prompt: t("Summarize the key files and current state of this workspace.", "帮我梳理当前工作区的核心文件和状态。"),
        },
    ];

    const applyPrompt = (prompt: string) => {
        globalStore.set(model.inputAtom, prompt);
        model.focusInput();
    };

    return (
        <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-accent/25 bg-accent/15 text-accent">
                <i className="fa fa-sparkles text-base" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-primary">
                {t("How can I help?", "有什么可以帮你？")}
            </h3>
            <p className="mt-1.5 max-w-[260px] text-xs leading-5 text-secondary">
                {t(
                    "Ask about your terminal, drop files to analyze, or toggle context to inspect active panes.",
                    "可以直接提问、拖入文件分析，或开启上下文让 AI 读取当前终端内容。"
                )}
            </p>
            <div className="mt-5 flex w-full max-w-[280px] flex-col gap-1.5">
                {suggestions.map((item) => (
                    <button
                        key={item.label}
                        type="button"
                        onClick={() => applyPrompt(item.prompt)}
                        className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-xs text-secondary hover:border-white/20 hover:bg-white/[0.08] hover:text-primary transition-colors cursor-pointer"
                    >
                        <i className={cn("fa w-3.5 text-center text-[11px] text-accent/80 shrink-0", item.icon)} aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                    </button>
                ))}
            </div>
        </div>
    );
});
AIWelcomeMessage.displayName = "AIWelcomeMessage";

const AIBuilderWelcomeMessage = memo(() => {
    const t = useUiText();
    return (
        <div className="text-secondary py-8">
            <div className="text-center">
                <i className="fa fa-sparkles text-4xl text-accent mb-4 block"></i>
                <p className="text-lg font-bold text-primary">{t("TermoveApp Builder", "Termove 应用构建器")}</p>
            </div>
            <div className="mt-4 text-left max-w-md mx-auto">
                <p className="text-sm mb-6">
                    {t(
                        "The TermoveApp builder helps create Termove widgets that integrate seamlessly into Termove.",
                        "Termove 应用构建器可帮助您构建无缝集成到 Termove 的交互式小部件。"
                    )}
                </p>
            </div>
        </div>
    );
});

AIBuilderWelcomeMessage.displayName = "AIBuilderWelcomeMessage";

const AIErrorMessage = memo(() => {
    const t = useUiText();
    const model = TermoveAIModel.getInstance();
    const errorMessage = jotai.useAtomValue(model.errorMessage);

    if (!errorMessage) {
        return null;
    }

    return (
        <div className="mx-2.5 mb-2 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-red-300">
            <i className="fa fa-circle-exclamation mt-0.5 shrink-0 text-xs text-red-400" aria-hidden="true" />
            <div className="min-w-0 flex-1 text-xs leading-5 max-h-[100px] overflow-y-auto break-words">
                {errorMessage}
                <button
                    type="button"
                    onClick={() => model.clearChat()}
                    className="ml-2 text-xs text-red-200 hover:text-white cursor-pointer underline"
                >
                    {t("New Chat", "新对话")}
                </button>
            </div>
            <button
                type="button"
                onClick={() => model.clearError()}
                className="shrink-0 rounded p-0.5 text-red-400 hover:bg-red-500/20 hover:text-red-200 cursor-pointer"
                aria-label={t("Close error", "关闭错误提示")}
            >
                <i className="fa fa-times text-xs" aria-hidden="true" />
            </button>
        </div>
    );
});

AIErrorMessage.displayName = "AIErrorMessage";

const ConfigChangeModeFixer = memo(() => {
    const model = TermoveAIModel.getInstance();
    const telemetryEnabled = jotai.useAtomValue(getSettingsKeyAtom("telemetry:enabled")) ?? false;
    const aiModeConfigs = jotai.useAtomValue(model.aiModeConfigs);

    useEffect(() => {
        model.fixModeAfterConfigChange();
    }, [telemetryEnabled, aiModeConfigs, model]);

    return null;
});

ConfigChangeModeFixer.displayName = "ConfigChangeModeFixer";

type AIPanelComponentInnerProps = {
    roundTopLeft: boolean;
};

const AIPanelComponentInner = memo(({ roundTopLeft }: AIPanelComponentInnerProps) => {
    const t = useUiText();
    const [isDragOver, setIsDragOver] = useState(false);
    const [isReactDndDragOver, setIsReactDndDragOver] = useState(false);
    const [initialLoadDone, setInitialLoadDone] = useState(false);
    const [choosingProvider, setChoosingProvider] = useState(false);
    const model = TermoveAIModel.getInstance();
    const containerRef = useRef<HTMLDivElement>(null);
    const waveEnv = useTermoveEnv();
    const isLayoutMode = jotai.useAtomValue(atoms.controlShiftDelayAtom);
    const showOverlayBlockNums = jotai.useAtomValue(getSettingsKeyAtom("app:showoverlayblocknums")) ?? true;
    const isFocused = jotai.useAtomValue(model.isTermoveAIFocusedAtom);
    const focusFollowsCursorMode = jotai.useAtomValue(getSettingsKeyAtom("app:focusfollowscursor")) ?? "off";
    const telemetryEnabled = jotai.useAtomValue(getSettingsKeyAtom("telemetry:enabled")) ?? false;
    const isPanelVisible = jotai.useAtomValue(model.getPanelVisibleAtom());
    const tabModel = useTabModelMaybe();
    const [tabBorderColor, tabActiveBorderColor] = useTabBackground(waveEnv, tabModel?.tabId);
    const currentMode = jotai.useAtomValue(model.currentAIMode);
    const aiModeConfigs = jotai.useAtomValue(model.aiModeConfigs);
    const missingKeyMode = jotai.useAtomValue(model.missingKeyMode);
    const showCodex = jotai.useAtomValue(codexInPanel);
    const hasProvider = Boolean(aiModeConfigs[currentMode]) && missingKeyMode !== currentMode;
    const allowAccess = model.inBuilder ? telemetryEnabled : hasProvider && !choosingProvider;
    const currentConfig = aiModeConfigs[currentMode];

    useEffect(() => {
        if (!model.inBuilder && isPanelVisible && currentMode) {
            model.hasModeCredential(currentMode).catch(() =>
                model.setError(
                    t(
                        "Could not open your system keyring. Unlock it and try again.",
                        "无法打开系统密钥环，请先解锁后再试。"
                    )
                )
            );
        }
    }, [model, isPanelVisible, currentMode, t]);

    const { messages, sendMessage, status, setMessages, error, stop } = useChat<TermoveUIMessage>({
        transport: new DefaultChatTransport({
            api: model.getUseChatEndpointUrl(),
            prepareSendMessagesRequest: (_opts) => {
                const msg = model.getAndClearMessage();
                const body: any = {
                    msg,
                    chatid: globalStore.get(model.chatId),
                    widgetaccess: globalStore.get(model.widgetAccessAtom),
                    aimode: globalStore.get(model.currentAIMode),
                };
                if (isBuilderWindow()) {
                    body.builderid = globalStore.get(atoms.builderId);
                    body.builderappid = globalStore.get(atoms.builderAppId);
                } else {
                    body.tabid = tabModel?.tabId ?? globalStore.get(atoms.staticTabId);
                }
                return { body };
            },
        }),
        onError: (error) => {
            console.error("AI Chat error:", error);
            model.setError(error.message || t("An error occurred", "发生错误"));
        },
    });

    const isBusy = status === "streaming" || status === "submitted";

    model.registerUseChatData(sendMessage, setMessages, status, stop);

    // console.log("AICHAT messages", messages);
    (window as any).aichatmessages = messages;
    (window as any).aichatstatus = status;

    const handleKeyDown = (waveEvent: TermoveKeyboardEvent): boolean => {
        if (containerRef.current?.contains(document.activeElement) && !containerRef.current.querySelector("[data-provider-setup]") && checkKeyPressed(waveEvent, "Cmd:k")) {
            model.clearChat();
            return true;
        }
        return false;
    };

    useEffect(() => {
        globalStore.set(model.isAIStreaming, status === "streaming" || status === "submitted");
    }, [status]);

    useEffect(() => {
        const keyHandler = keydownWrapper(handleKeyDown);
        document.addEventListener("keydown", keyHandler);
        return () => {
            document.removeEventListener("keydown", keyHandler);
        };
    }, []);

    useEffect(() => {
        const loadChat = async () => {
            await model.uiLoadInitialChat();
            setInitialLoadDone(true);
        };
        loadChat();
    }, [model]);

    useEffect(() => {
        const updateWidth = () => {
            if (containerRef.current) {
                globalStore.set(model.containerWidth, containerRef.current.offsetWidth);
            }
        };

        updateWidth();

        const resizeObserver = new ResizeObserver(updateWidth);
        if (containerRef.current) {
            resizeObserver.observe(containerRef.current);
        }

        return () => {
            resizeObserver.disconnect();
        };
    }, [model]);

    useEffect(() => {
        if (model.inBuilder) model.ensureRateLimitSet();
    }, [model]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        await model.handleSubmit();
        setTimeout(() => {
            model.focusInput();
        }, 100);
    };

    const hasFilesDragged = (dataTransfer: DataTransfer): boolean => {
        // Check if the drag operation contains files by looking at the types
        return dataTransfer.types.includes("Files");
    };

    const handleDragOver = (e: React.DragEvent) => {
        if (!allowAccess) {
            return;
        }

        const hasFiles = hasFilesDragged(e.dataTransfer);

        // Only handle native file drags here, let react-dnd handle FILE_ITEM drags
        if (!hasFiles) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        if (!isDragOver) {
            setIsDragOver(true);
        }
    };

    const handleDragEnter = (e: React.DragEvent) => {
        if (!allowAccess) {
            return;
        }

        const hasFiles = hasFilesDragged(e.dataTransfer);

        // Only handle native file drags here, let react-dnd handle FILE_ITEM drags
        if (!hasFiles) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        setIsDragOver(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        if (!allowAccess) {
            return;
        }

        const hasFiles = hasFilesDragged(e.dataTransfer);

        // Only handle native file drags here, let react-dnd handle FILE_ITEM drags
        if (!hasFiles) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        // Only set drag over to false if we're actually leaving the drop zone
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const x = e.clientX;
        const y = e.clientY;

        if (x <= rect.left || x >= rect.right || y <= rect.top || y >= rect.bottom) {
            setIsDragOver(false);
        }
    };

    const handleDrop = async (e: React.DragEvent) => {
        if (!allowAccess) {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(false);
            return;
        }

        // Check if this is a FILE_ITEM drag from react-dnd
        // If so, let react-dnd handle it instead
        if (!e.dataTransfer.files.length) {
            return; // Let react-dnd handle FILE_ITEM drags
        }

        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);

        const files = Array.from(e.dataTransfer.files);
        const acceptableFiles = files.filter(isAcceptableFile);

        for (const file of acceptableFiles) {
            const sizeError = validateFileSize(file);
            if (sizeError) {
                model.setError(formatFileSizeError(sizeError));
                return;
            }
            await model.addFile(file);
        }

        if (acceptableFiles.length < files.length) {
            const rejectedCount = files.length - acceptableFiles.length;
            const rejectedFiles = files.filter((f) => !isAcceptableFile(f));
            const fileNames = rejectedFiles.map((f) => f.name).join(", ");
            model.setError(
                t(
                    `${rejectedCount} file${rejectedCount > 1 ? "s" : ""} rejected (unsupported type): ${fileNames}. Supported: images, PDFs, and text/code files.`,
                    `已拒绝 ${rejectedCount} 个不支持的文件类型：${fileNames}。仅支持图片、PDF 及文本/代码文件。`
                )
            );
        }
    };

    const handleFileItemDrop = useCallback(
        (draggedFile: DraggedFile) => {
            if (!allowAccess) {
                return;
            }
            model.addFileFromRemoteUri(draggedFile);
        },
        [model, allowAccess]
    );

    const [{ isOver, canDrop }, drop] = useDrop(
        () => ({
            accept: "FILE_ITEM",
            drop: handleFileItemDrop,
            collect: (monitor) => ({
                isOver: monitor.isOver(),
                canDrop: monitor.canDrop(),
            }),
        }),
        [handleFileItemDrop]
    );

    // Update drag over state for FILE_ITEM drags
    useEffect(() => {
        if (isOver && canDrop) {
            setIsReactDndDragOver(true);
        } else {
            setIsReactDndDragOver(false);
        }
    }, [isOver, canDrop]);

    // Attach the drop ref to the container
    useEffect(() => {
        if (containerRef.current) {
            drop(containerRef.current);
        }
    }, [drop]);

    const handleFocusCapture = useCallback(
        (_event: React.FocusEvent) => {
            // console.log("Termove AI focus capture", getElemAsStr(event.target));
            model.requestTermoveAIFocus();
        },
        [model]
    );

    const handlePointerEnter = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            if (focusFollowsCursorMode !== "on") return;
            if (event.pointerType === "touch" || event.buttons > 0) return;
            if (isFocused) return;
            model.focusInput();
        },
        [focusFollowsCursorMode, isFocused, model]
    );

    const handleClick = (e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        const isInteractive = target.closest('button, a, input, textarea, select, label, [role="button"], [tabindex]');

        if (isInteractive) {
            return;
        }

        const hasSelection = waveAIHasSelection();
        if (hasSelection) {
            model.requestTermoveAIFocus();
            return;
        }

        setTimeout(() => {
            if (!waveAIHasSelection()) {
                model.focusInput();
            }
        }, 0);
    };

    const showBlockMask = isLayoutMode && showOverlayBlockNums;
    const borderColor = isFocused ? (tabActiveBorderColor ?? null) : (tabBorderColor ?? null);
    const headerProviderLabel = showCodex && !allowAccess
        ? "Codex"
        : allowAccess && !model.inBuilder && currentConfig
          ? getModeDisplayName(currentConfig)
          : undefined;
    const handleHeaderSwitchProvider = showCodex && !allowAccess
        ? () => globalStore.set(codexInPanel, false)
        : allowAccess && !model.inBuilder
          ? () => setChoosingProvider(true)
          : undefined;

    return (
        <div
            ref={containerRef}
            data-waveai-panel="true"
            className={cn(
                "@container bg-zinc-900/90 flex flex-col relative overflow-hidden",
                model.inBuilder ? "mt-0 h-full" : "mt-1 h-[calc(100%-4px)]",
                (isDragOver || isReactDndDragOver) && "bg-zinc-800 border-accent",
                isFocused && !borderColor ? "border-[1.5px] border-accent" : "border-[1.5px] border-white/12"
            )}
            style={{
                borderTopLeftRadius: roundTopLeft ? 10 : 0,
                borderTopRightRadius: model.inBuilder ? 0 : 10,
                borderBottomRightRadius: model.inBuilder ? 0 : 10,
                borderBottomLeftRadius: 10,
                borderColor: borderColor ?? undefined,
            }}
            onFocusCapture={handleFocusCapture}
            onPointerEnter={handlePointerEnter}
            onDragOver={handleDragOver}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={handleClick}
            inert={!isPanelVisible ? true : undefined}
            data-aipanel="true"
        >
            <ConfigChangeModeFixer />
            {(isDragOver || isReactDndDragOver) && allowAccess && <AIDragOverlay />}
            {showBlockMask && <AIBlockMask />}
            <AIPanelHeader
                providerLabel={headerProviderLabel}
                onSwitchProvider={handleHeaderSwitchProvider}
                switchProviderDisabled={allowAccess && isBusy}
                onNewChat={allowAccess ? () => model.clearChat() : undefined}
            />
            {model.inBuilder && <AIRateLimitStrip />}

            <div key="main-content" className="flex-1 flex flex-col min-h-0">
                {!allowAccess ? (
                    model.inBuilder ? <TelemetryRequiredMessage /> : initialLoadDone && isPanelVisible && (
                        <>
                            {!showCodex && messages.length > 0 && (
                                <div className="max-h-[40%] shrink-0 overflow-y-auto border-b border-white/10">
                                    <AIPanelMessages
                                        messages={messages}
                                        status={status}
                                        showModePicker={false}
                                        headerLabel={t("Previous conversation", "历史对话")}
                                        onContextMenu={(e) => handleTermoveAIContextMenu(e, true)}
                                    />
                                </div>
                            )}
                            <PersonalAISetup
                                hasHistory={messages.length > 0}
                                onDone={() => setChoosingProvider(false)}
                                backToChat={choosingProvider && hasProvider}
                                onCancel={() => {
                                    if (choosingProvider && hasProvider) setChoosingProvider(false);
                                    else model.closeTermoveAIPanel();
                                }}
                            />
                        </>
                    )
                ) : (
                    <>
                        {!model.inBuilder && (
                            <AIProviderStatusBar
                                config={currentConfig}
                                onConfigure={() => void model.openTermoveAIConfig()}
                            />
                        )}
                        {messages.length === 0 && initialLoadDone ? (
                            <div
                                className="flex flex-1 flex-col overflow-y-auto"
                                onContextMenu={(e) => handleTermoveAIContextMenu(e, true)}
                            >
                                {model.inBuilder ? <AIBuilderWelcomeMessage /> : <AIWelcomeMessage model={model} />}
                            </div>
                        ) : (
                            <AIPanelMessages
                                messages={messages}
                                status={status}
                                showModePicker={false}
                                onContextMenu={(e) => handleTermoveAIContextMenu(e, true)}
                            />
                        )}
                        <AIErrorMessage />
                        <AIDroppedFiles model={model} />
                        <AIPanelInput
                            onSubmit={handleSubmit}
                            status={status}
                            model={model}
                            hasMessages={messages.length > 0}
                            onSwitchProvider={!model.inBuilder ? () => setChoosingProvider(true) : undefined}
                        />
                    </>
                )}
            </div>
        </div>
    );
});

AIPanelComponentInner.displayName = "AIPanelInner";

type AIPanelComponentProps = {
    roundTopLeft: boolean;
};

const AIPanelComponent = ({ roundTopLeft }: AIPanelComponentProps) => {
    return (
        <ErrorBoundary>
            <AIPanelComponentInner roundTopLeft={roundTopLeft} />
        </ErrorBoundary>
    );
};

AIPanelComponent.displayName = "AIPanel";

export { AIPanelComponent as AIPanel };
