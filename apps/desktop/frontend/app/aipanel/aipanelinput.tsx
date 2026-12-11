// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { formatFileSizeError, isAcceptableFile, validateFileSize } from "@/app/aipanel/ai-utils";
import { waveAIHasFocusWithin } from "@/app/aipanel/waveai-focus-utils";
import { type TermoveAIModel } from "@/app/aipanel/waveai-model";
import { useUiText } from "@/app/store/ui-language";
import { Tooltip } from "@/element/tooltip";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { memo, useCallback, useEffect, useRef } from "react";
import { AIModeDropdown } from "./aimode";

interface AIPanelInputProps {
    onSubmit: (e: React.FormEvent) => void;
    status: string;
    model: TermoveAIModel;
    hasMessages?: boolean;
    onSwitchProvider?: () => void;
}

export interface AIPanelInputRef {
    focus: () => void;
    resize: () => void;
    scrollToBottom: () => void;
}

export const AIPanelInput = memo(({ onSubmit, status, model, hasMessages = false, onSwitchProvider }: AIPanelInputProps) => {
    const t = useUiText();
    const [input, setInput] = useAtom(model.inputAtom);
    const droppedFiles = useAtomValue(model.droppedFiles);
    const widgetAccess = useAtomValue(model.widgetAccessAtom);
    const isFocused = useAtomValue(model.isTermoveAIFocusedAtom);
    const isChatEmpty = useAtomValue(model.isChatEmptyAtom);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const isPanelOpen = useAtomValue(model.getPanelVisibleAtom());

    let placeholder: string;
    if (!isChatEmpty) {
        placeholder = t(
            "Reply… (Enter to send, Shift+Enter for new line)",
            "继续对话…（Enter 发送，Shift+Enter 换行）"
        );
    } else if (model.inBuilder) {
        placeholder = t("What would you like to build…", "你想构建什么应用…");
    } else {
        placeholder = t(
            "Ask Termove AI… (Enter to send, Shift+Enter for new line)",
            "向 Termove AI 提问…（Enter 发送，Shift+Enter 换行）"
        );
    }

    const resizeTextarea = useCallback(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        textarea.style.height = "auto";
        const scrollHeight = textarea.scrollHeight;
        const maxHeight = 7 * 22;
        textarea.style.height = `${Math.min(scrollHeight, maxHeight)}px`;
    }, []);

    useEffect(() => {
        const inputRefObject: React.RefObject<AIPanelInputRef> = {
            current: {
                focus: () => {
                    textareaRef.current?.focus();
                },
                resize: resizeTextarea,
                scrollToBottom: () => {
                    const textarea = textareaRef.current;
                    if (textarea) {
                        textarea.scrollTop = textarea.scrollHeight;
                    }
                },
            },
        };
        model.registerInputRef(inputRefObject);
        return () => {
            if (model.inputRef === inputRefObject) {
                model.registerInputRef(null);
            }
        };
    }, [model, resizeTextarea]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        const isComposing = e.nativeEvent?.isComposing || e.keyCode == 229;
        if (e.key === "Enter" && !e.shiftKey && !isComposing) {
            e.preventDefault();
            onSubmit(e as any);
        }
    };

    const handleFocus = useCallback(() => {
        model.requestTermoveAIFocus();
    }, [model]);

    const handleBlur = useCallback(
        (e: React.FocusEvent) => {
            if (e.relatedTarget === null) {
                return;
            }

            if (waveAIHasFocusWithin(e.relatedTarget)) {
                return;
            }

            model.requestNodeFocus();
        },
        [model]
    );

    useEffect(() => {
        resizeTextarea();
    }, [input, resizeTextarea]);

    useEffect(() => {
        if (isPanelOpen) {
            resizeTextarea();
        }
    }, [isPanelOpen, resizeTextarea]);

    const handleUploadClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        const acceptableFiles = files.filter(isAcceptableFile);

        for (const file of acceptableFiles) {
            const sizeError = validateFileSize(file);
            if (sizeError) {
                model.setError(formatFileSizeError(sizeError));
                if (e.target) {
                    e.target.value = "";
                }
                return;
            }
            await model.addFile(file);
        }

        if (acceptableFiles.length < files.length) {
            console.warn(`${files.length - acceptableFiles.length} files were rejected due to unsupported file types`);
        }

        if (e.target) {
            e.target.value = "";
        }
    };

    const isStreaming = status === "streaming" || status === "submitted";
    const canSend = (status === "ready" || status === "error") && (input.trim().length > 0 || droppedFiles.length > 0);

    return (
        <div className="shrink-0 border-t border-white/10 bg-zinc-900/95 px-2.5 pt-2 pb-2.5">
            <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,.txt,.md,.js,.jsx,.ts,.tsx,.go,.py,.java,.c,.cpp,.h,.hpp,.html,.css,.scss,.sass,.json,.xml,.yaml,.yml,.sh,.bat,.sql"
                onChange={handleFileChange}
                className="hidden"
            />
            <form onSubmit={onSubmit}>
                <div
                    className={cn(
                        "rounded-xl border bg-zinc-800/70 transition-colors",
                        isFocused ? "border-accent/55" : "border-white/12 focus-within:border-accent/55"
                    )}
                >
                    <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        onFocus={handleFocus}
                        onBlur={handleBlur}
                        placeholder={placeholder}
                        aria-label={t("Ask Termove AI", "向 Termove AI 提问")}
                        className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-[13px] leading-5 text-primary placeholder:text-muted/70 focus:outline-none overflow-y-auto"
                        rows={2}
                    />
                    <div className="flex items-center justify-between gap-1.5 px-2 pb-2 pt-1">
                        <div className="flex min-w-0 items-center gap-1">
                            <AIModeDropdown
                                dropUp
                                compatibilityMode={hasMessages}
                                onSwitchProvider={onSwitchProvider}
                            />
                            {!model.inBuilder && (
                                <Tooltip
                                    content={
                                        widgetAccess
                                            ? t(
                                                  "Workspace context is ON — AI can read your terminal and panes",
                                                  "工作区上下文已开启：AI 可读取当前终端与面板内容"
                                              )
                                            : t(
                                                  "Workspace context is OFF — click to let AI read your terminal and panes",
                                                  "工作区上下文已关闭：点击允许 AI 读取终端与面板内容"
                                              )
                                    }
                                    placement="top"
                                >
                                    <button
                                        type="button"
                                        aria-pressed={widgetAccess}
                                        aria-label={t("Toggle workspace context", "切换工作区上下文")}
                                        onClick={() => {
                                            model.setWidgetAccess(!widgetAccess);
                                            setTimeout(() => {
                                                model.focusInput();
                                            }, 0);
                                        }}
                                        className={cn(
                                            "flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[11px] transition-colors cursor-pointer",
                                            widgetAccess
                                                ? "border-accent/35 bg-accent/12 text-accent hover:bg-accent/20"
                                                : "border-white/10 bg-white/[0.04] text-muted hover:bg-white/[0.08] hover:text-primary"
                                        )}
                                    >
                                        <i className="fa fa-layer-group text-[10px]" aria-hidden="true" />
                                        <span className="hidden @xs:inline">{t("Context", "上下文")}</span>
                                    </button>
                                </Tooltip>
                            )}
                            <Tooltip content={t("Attach files", "添加附件")} placement="top">
                                <button
                                    type="button"
                                    aria-label={t("Attach files", "添加附件")}
                                    onClick={handleUploadClick}
                                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-white/10 hover:text-primary transition-colors cursor-pointer"
                                >
                                    <i className="fa fa-paperclip text-xs" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        </div>

                        {isStreaming ? (
                            <Tooltip content={t("Stop response", "停止生成")} placement="top">
                                <button
                                    type="button"
                                    aria-label={t("Stop response", "停止生成")}
                                    onClick={() => model.stopResponse()}
                                    className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-red-500/20 px-2.5 text-xs font-medium text-red-300 hover:bg-red-500/30 transition-colors cursor-pointer"
                                >
                                    <i className="fa fa-square text-[10px]" aria-hidden="true" />
                                    <span>{t("Stop", "停止")}</span>
                                </button>
                            </Tooltip>
                        ) : (
                            <Tooltip content={t("Send message (Enter)", "发送消息（Enter）")} placement="top">
                                <button
                                    type="submit"
                                    aria-label={t("Send message", "发送消息")}
                                    disabled={!canSend}
                                    className={cn(
                                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                                        canSend
                                            ? "bg-accent/80 text-black hover:bg-accent cursor-pointer"
                                            : "bg-white/[0.06] text-muted"
                                    )}
                                >
                                    <i className="fa fa-arrow-up text-xs" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        )}
                    </div>
                </div>
            </form>
        </div>
    );
});

AIPanelInput.displayName = "AIPanelInput";
