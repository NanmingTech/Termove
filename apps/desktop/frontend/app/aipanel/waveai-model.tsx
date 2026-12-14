// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    UseChatSendMessageType,
    UseChatSetMessagesType,
    TermoveUIMessage,
    TermoveUIMessagePart,
} from "@/app/aipanel/aitypes";
import { FocusManager } from "@/app/store/focusManager";
import { atoms, createBlock, getOrefMetaKeyAtom, getSettingsKeyAtom } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { uiText } from "@/app/store/ui-language";
import { isBuilderWindow } from "@/app/store/windowtype";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { BuilderFocusManager } from "@/builder/store/builder-focusmanager";
import { getWebServerEndpoint } from "@/util/endpoints";
import { base64ToArrayBuffer } from "@/util/util";
import type { ChatStatus } from "ai";
import * as jotai from "jotai";
import type React from "react";
import {
    createDataUrl,
    createImagePreview,
    formatFileSizeError,
    isAcceptableFile,
    normalizeMimeType,
    resizeImage,
    validateFileSizeFromInfo,
} from "./ai-utils";
import type { AIPanelInputRef } from "./aipanelinput";

export interface DroppedFile {
    id: string;
    file: File;
    name: string;
    type: string;
    size: number;
    previewUrl?: string;
}

const BuilderAIModeConfigs: Record<string, AIModeConfigType> = {
    "waveaibuilder@default": {
        "display:name": "Builder Default",
        "display:order": -2,
        "display:icon": "sparkles",
        "display:description": "Good mix of speed and accuracy\n(gpt-5.4 with minimal thinking)",
        "ai:provider": "wave",
        "ai:switchcompat": ["wavecloud"],
        "waveai:premium": true,
    },
    "waveaibuilder@deep": {
        "display:name": "Builder Deep",
        "display:order": -1,
        "display:icon": "lightbulb",
        "display:description": "Slower but most capable\n(gpt-5.4 with full reasoning)",
        "ai:provider": "wave",
        "ai:switchcompat": ["wavecloud"],
        "waveai:premium": true,
    },
};

export class TermoveAIModel {
    private static instance: TermoveAIModel | null = null;
    inputRef: React.RefObject<AIPanelInputRef> | null = null;
    scrollToBottomCallback: (() => void) | null = null;
    useChatSendMessage: UseChatSendMessageType | null = null;
    useChatSetMessages: UseChatSetMessagesType | null = null;
    useChatStatus: ChatStatus = "ready";
    useChatStop: (() => void) | null = null;
    // Used for injecting Termove-specific message data into DefaultChatTransport's prepareSendMessagesRequest
    realMessage: AIMessage | null = null;
    orefContextAtom: jotai.PrimitiveAtom<ORef>;
    private activeTabId: string | null = null;
    private tabSessions = new Map<
        string,
        {
            chatId: string;
            mode: string;
            input: string;
            files: DroppedFile[];
            providerDrafts: Map<string, { chatId: string; input: string; files: DroppedFile[] }>;
        }
    >();
    inBuilder: boolean = false;
    isAIStreaming = jotai.atom(false);
    preparingMessage = false;

    widgetAccessAtom!: jotai.Atom<boolean>;
    droppedFiles: jotai.PrimitiveAtom<DroppedFile[]> = jotai.atom([]);
    providerDrafts = new Map<string, { chatId: string; input: string; files: DroppedFile[] }>();
    chatId!: jotai.PrimitiveAtom<string>;
    currentAIMode!: jotai.PrimitiveAtom<string>;
    missingKeyMode = jotai.atom("");
    aiModeConfigs!: jotai.Atom<Record<string, AIModeConfigType>>;
    hasPremiumAtom!: jotai.Atom<boolean>;
    defaultModeAtom!: jotai.Atom<string>;
    errorMessage: jotai.PrimitiveAtom<string> = jotai.atom(null) as jotai.PrimitiveAtom<string>;
    containerWidth: jotai.PrimitiveAtom<number> = jotai.atom(0);
    codeBlockMaxWidth!: jotai.Atom<number>;
    inputAtom: jotai.PrimitiveAtom<string> = jotai.atom("");
    isLoadingChatAtom: jotai.PrimitiveAtom<boolean> = jotai.atom(false);
    isChatEmptyAtom: jotai.PrimitiveAtom<boolean> = jotai.atom(true);
    isTermoveAIFocusedAtom!: jotai.Atom<boolean>;
    panelVisibleAtom!: jotai.Atom<boolean>;
    restoreBackupModalToolCallId: jotai.PrimitiveAtom<string | null> = jotai.atom(null) as jotai.PrimitiveAtom<
        string | null
    >;
    restoreBackupStatus: jotai.PrimitiveAtom<"idle" | "processing" | "success" | "error"> = jotai.atom("idle");
    restoreBackupError: jotai.PrimitiveAtom<string> = jotai.atom(null) as jotai.PrimitiveAtom<string>;

    private constructor(orefContext: ORef, inBuilder: boolean) {
        this.orefContextAtom = jotai.atom(orefContext) as jotai.PrimitiveAtom<ORef>;
        this.inBuilder = inBuilder;
        if (!inBuilder && orefContext?.startsWith("tab:")) {
            this.activeTabId = orefContext.slice(4);
        }
        this.chatId = jotai.atom(null) as jotai.PrimitiveAtom<string>;
        if (inBuilder) {
            this.aiModeConfigs = jotai.atom(BuilderAIModeConfigs) as jotai.Atom<Record<string, AIModeConfigType>>;
        } else {
            this.aiModeConfigs = jotai.atom((get) => Object.fromEntries(
                Object.entries(get(atoms.waveaiModeConfigAtom) ?? {}).filter(([, config]) => config["ai:provider"] !== "wave")
            ));
        }

        this.hasPremiumAtom = jotai.atom((get) => {
            const rateLimitInfo = get(atoms.waveAIRateLimitInfoAtom);
            return !rateLimitInfo || rateLimitInfo.unknown || rateLimitInfo.preq > 0;
        });

        this.widgetAccessAtom = jotai.atom((get) => {
            if (this.inBuilder) {
                return true;
            }
            const oref = get(this.orefContextAtom);
            const widgetAccessMetaAtom = getOrefMetaKeyAtom(oref, "waveai:widgetcontext");
            const value = get(widgetAccessMetaAtom);
            return value ?? true;
        });

        this.codeBlockMaxWidth = jotai.atom((get) => {
            const width = get(this.containerWidth);
            return width > 0 ? width - 35 : 0;
        });

        this.isTermoveAIFocusedAtom = jotai.atom((get) => {
            if (this.inBuilder) {
                return get(BuilderFocusManager.getInstance().focusType) === "waveai";
            }
            return get(FocusManager.getInstance().focusType) === "waveai";
        });

        this.panelVisibleAtom = jotai.atom((get) => {
            if (this.inBuilder) {
                return true;
            }
            return get(WorkspaceLayoutModel.getInstance().panelVisibleAtom);
        });

        this.defaultModeAtom = jotai.atom((get) => {
            const telemetryEnabled = get(getSettingsKeyAtom("telemetry:enabled")) ?? false;
            if (this.inBuilder) {
                return telemetryEnabled ? "waveaibuilder@default" : "invalid";
            }
            const aiModeConfigs = get(this.aiModeConfigs);
            const mode = get(getSettingsKeyAtom("waveai:defaultmode"));
            return mode && Object.prototype.hasOwnProperty.call(aiModeConfigs, mode) ? mode : "";
        });

        const defaultMode = globalStore.get(this.defaultModeAtom);
        this.currentAIMode = jotai.atom(defaultMode);
    }

    get orefContext(): ORef {
        return globalStore.get(this.orefContextAtom);
    }

    set orefContext(value: ORef) {
        globalStore.set(this.orefContextAtom, value);
    }

    async switchToTab(nextTabId: string): Promise<void> {
        if (this.inBuilder || !nextTabId || nextTabId === this.activeTabId) {
            return;
        }
        if (this.activeTabId) {
            this.tabSessions.set(this.activeTabId, {
                chatId: globalStore.get(this.chatId),
                mode: globalStore.get(this.currentAIMode),
                input: globalStore.get(this.inputAtom),
                files: globalStore.get(this.droppedFiles),
                providerDrafts: new Map(this.providerDrafts),
            });
        }
        this.activeTabId = nextTabId;
        this.orefContext = WOS.makeORef("tab", nextTabId);
        this.clearError();

        const saved = this.tabSessions.get(nextTabId);
        if (saved) {
            this.providerDrafts = new Map(saved.providerDrafts);
            globalStore.set(this.chatId, saved.chatId);
            globalStore.set(this.currentAIMode, saved.mode);
            globalStore.set(this.inputAtom, saved.input);
            globalStore.set(this.droppedFiles, saved.files);
            if (saved.chatId && this.useChatSetMessages) {
                try {
                    const messages = await this.reloadChatFromBackend(saved.chatId);
                    if (this.activeTabId === nextTabId) {
                        this.useChatSetMessages?.(messages);
                    }
                } catch {
                    if (this.activeTabId === nextTabId) {
                        this.useChatSetMessages?.([]);
                    }
                }
            } else {
                this.useChatSetMessages?.([]);
            }
            return;
        }

        this.providerDrafts = new Map();
        globalStore.set(this.inputAtom, "");
        globalStore.set(this.droppedFiles, []);
        globalStore.set(this.chatId, null);
        globalStore.set(this.isChatEmptyAtom, true);
        this.useChatSetMessages?.([]);
        if (this.useChatSetMessages && WorkspaceLayoutModel.getInstance().getAIPanelVisible()) {
            await this.uiLoadInitialChat();
        }
    }

    deleteTabState(tabId: string): void {
        if (!tabId) {
            return;
        }
        const saved = this.tabSessions.get(tabId);
        if (saved) {
            for (const f of saved.files) {
                if (f.previewUrl) {
                    URL.revokeObjectURL(f.previewUrl);
                }
            }
            this.tabSessions.delete(tabId);
        }
    }

    getPanelVisibleAtom(): jotai.Atom<boolean> {
        return this.panelVisibleAtom;
    }

    static getInstance(): TermoveAIModel {
        if (!TermoveAIModel.instance) {
            let orefContext: ORef;
            if (isBuilderWindow()) {
                const builderId = globalStore.get(atoms.builderId);
                orefContext = WOS.makeORef("builder", builderId);
            } else {
                const tabId = globalStore.get(atoms.staticTabId);
                orefContext = WOS.makeORef("tab", tabId);
            }
            TermoveAIModel.instance = new TermoveAIModel(orefContext, isBuilderWindow());
            (window as any).TermoveAIModel = TermoveAIModel.instance;
        }
        return TermoveAIModel.instance;
    }

    static resetInstance(): void {
        TermoveAIModel.instance = null;
    }

    getUseChatEndpointUrl(): string {
        return `${getWebServerEndpoint()}/api/post-chat-message`;
    }

    async addFile(file: File): Promise<DroppedFile> {
        // Resize images before storing
        const processedFile = await resizeImage(file);

        const droppedFile: DroppedFile = {
            id: crypto.randomUUID(),
            file: processedFile,
            name: processedFile.name,
            type: processedFile.type,
            size: processedFile.size,
        };

        // Create 128x128 preview data URL for images
        if (processedFile.type.startsWith("image/")) {
            const previewDataUrl = await createImagePreview(processedFile);
            if (previewDataUrl) {
                droppedFile.previewUrl = previewDataUrl;
            }
        }

        const currentFiles = globalStore.get(this.droppedFiles);
        globalStore.set(this.droppedFiles, [...currentFiles, droppedFile]);

        return droppedFile;
    }

    async addFileFromRemoteUri(draggedFile: DraggedFile): Promise<void> {
        if (draggedFile.isDir) {
            this.setError(
                uiText(
                    "Cannot add directories to Termove AI. Please select a file.",
                    "不支持向 Termove AI 添加目录，请选择单个文件。"
                )
            );
            return;
        }

        try {
            const fileInfo = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: draggedFile.uri } }, null);
            if (fileInfo.notfound) {
                this.setError(uiText(`File not found: ${draggedFile.relName}`, `未找到文件：${draggedFile.relName}`));
                return;
            }
            if (fileInfo.isdir) {
                this.setError(
                    uiText(
                        "Cannot add directories to Termove AI. Please select a file.",
                        "不支持向 Termove AI 添加目录，请选择单个文件。"
                    )
                );
                return;
            }

            const mimeType = fileInfo.mimetype || "application/octet-stream";
            const fileSize = fileInfo.size || 0;
            const sizeError = validateFileSizeFromInfo(draggedFile.relName, fileSize, mimeType);
            if (sizeError) {
                this.setError(formatFileSizeError(sizeError));
                return;
            }

            const fileData = await RpcApi.FileReadCommand(TabRpcClient, { info: { path: draggedFile.uri } }, null);
            if (!fileData.data64) {
                this.setError(
                    uiText(`Failed to read file: ${draggedFile.relName}`, `读取文件失败：${draggedFile.relName}`)
                );
                return;
            }

            const buffer = base64ToArrayBuffer(fileData.data64);
            const file = new File([buffer], draggedFile.relName, { type: mimeType });
            if (!isAcceptableFile(file)) {
                this.setError(
                    uiText(
                        `File type not supported: ${draggedFile.relName}. Supported: images, PDFs, and text/code files.`,
                        `不支持该文件类型：${draggedFile.relName}。仅支持图片、PDF 及文本/代码文件。`
                    )
                );
                return;
            }

            await this.addFile(file);
        } catch (error) {
            console.error("Error handling FILE_ITEM drop:", error);
            const errorMsg = error instanceof Error ? error.message : String(error);
            this.setError(uiText(`Failed to add file: ${errorMsg}`, `添加文件失败：${errorMsg}`));
        }
    }

    removeFile(fileId: string) {
        const currentFiles = globalStore.get(this.droppedFiles);
        const updatedFiles = currentFiles.filter((f) => f.id !== fileId);
        globalStore.set(this.droppedFiles, updatedFiles);
    }

    clearFiles() {
        const currentFiles = globalStore.get(this.droppedFiles);

        // Cleanup all preview URLs
        currentFiles.forEach((file) => {
            if (file.previewUrl) {
                URL.revokeObjectURL(file.previewUrl);
            }
        });

        globalStore.set(this.droppedFiles, []);
    }

    clearChat() {
        this.useChatStop?.();
        this.clearFiles();
        this.clearError();
        globalStore.set(this.isChatEmptyAtom, true);
        const newChatId = crypto.randomUUID();
        globalStore.set(this.chatId, newChatId);

        RpcApi.SetRTInfoCommand(TabRpcClient, {
            oref: this.orefContext,
            data: { "waveai:chatid": newChatId },
        });

        this.useChatSetMessages?.([]);
    }

    setError(message: string) {
        globalStore.set(this.errorMessage, message);
    }

    clearError() {
        globalStore.set(this.errorMessage, null);
    }

    registerInputRef(ref: React.RefObject<AIPanelInputRef>) {
        this.inputRef = ref;
    }

    registerScrollToBottom(callback: () => void) {
        this.scrollToBottomCallback = callback;
    }

    registerUseChatData(
        sendMessage: UseChatSendMessageType,
        setMessages: UseChatSetMessagesType,
        status: ChatStatus,
        stop: () => void
    ) {
        this.useChatSendMessage = sendMessage;
        this.useChatSetMessages = setMessages;
        this.useChatStatus = status;
        this.useChatStop = stop;
    }

    scrollToBottom() {
        this.scrollToBottomCallback?.();
    }

    focusInput() {
        if (!this.inBuilder && !WorkspaceLayoutModel.getInstance().getAIPanelVisible()) {
            WorkspaceLayoutModel.getInstance().setAIPanelVisible(true);
        }
        if (this.inputRef?.current) {
            this.inputRef.current.focus();
        } else if (!this.inBuilder) {
            document.querySelector<HTMLElement>('[data-aipanel="true"]:not([inert]) [data-ai-provider-entry]')?.focus();
        }
    }

    async reloadChatFromBackend(chatIdValue: string): Promise<TermoveUIMessage[]> {
        const chatData = await RpcApi.GetTermoveAIChatCommand(TabRpcClient, { chatid: chatIdValue });
        const messages: UIMessage[] = chatData?.messages ?? [];
        globalStore.set(this.isChatEmptyAtom, messages.length === 0);
        return messages as TermoveUIMessage[];
    }

    async stopResponse() {
        this.useChatStop?.();
        await new Promise((resolve) => setTimeout(resolve, 500));

        const chatIdValue = globalStore.get(this.chatId);
        if (!chatIdValue) {
            return;
        }
        try {
            const messages = await this.reloadChatFromBackend(chatIdValue);
            this.useChatSetMessages?.(messages);
        } catch (error) {
            console.error("Failed to reload chat after stop:", error);
        }
    }

    getAndClearMessage(): AIMessage | null {
        const msg = this.realMessage;
        this.realMessage = null;
        return msg;
    }

    hasNonEmptyInput(): boolean {
        const input = globalStore.get(this.inputAtom);
        return input != null && input.trim().length > 0;
    }

    appendText(text: string, newLine?: boolean, opts?: { scrollToBottom?: boolean }) {
        const currentInput = globalStore.get(this.inputAtom);
        let newInput = currentInput;

        if (newInput.length > 0) {
            if (newLine) {
                if (!newInput.endsWith("\n")) {
                    newInput += "\n";
                }
            } else if (!newInput.endsWith(" ") && !newInput.endsWith("\n")) {
                newInput += " ";
            }
        }

        newInput += text;
        globalStore.set(this.inputAtom, newInput);

        if (opts?.scrollToBottom && this.inputRef?.current) {
            setTimeout(() => this.inputRef.current.scrollToBottom(), 10);
        }
    }

    setModel(model: string) {
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: this.orefContext,
            meta: { "waveai:model": model },
        });
    }

    setWidgetAccess(enabled: boolean) {
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: this.orefContext,
            meta: { "waveai:widgetcontext": enabled },
        });
    }

    isValidMode(mode: string): boolean {
        const telemetryEnabled = globalStore.get(getSettingsKeyAtom("telemetry:enabled")) ?? false;
        if (!mode || (this.inBuilder && !telemetryEnabled)) {
            return false;
        }

        const aiModeConfigs = globalStore.get(this.aiModeConfigs);
        if (aiModeConfigs == null || !Object.prototype.hasOwnProperty.call(aiModeConfigs, mode)) {
            return false;
        }

        return true;
    }

    setAIMode(mode: string) {
        if (!this.isValidMode(mode)) {
            this.setAIModeToDefault();
        } else {
            const previous = globalStore.get(this.currentAIMode);
            let chatId = globalStore.get(this.chatId);
            if (!this.inBuilder && previous !== mode) {
                if (previous && chatId) this.providerDrafts.set(previous, {
                    chatId, input: globalStore.get(this.inputAtom), files: globalStore.get(this.droppedFiles),
                });
                const saved = this.providerDrafts.get(mode);
                chatId = saved?.chatId || crypto.randomUUID();
                globalStore.set(this.chatId, chatId);
                globalStore.set(this.inputAtom, saved?.input || "");
                globalStore.set(this.droppedFiles, saved?.files || []);
                globalStore.set(this.isChatEmptyAtom,true);
                this.useChatSetMessages?.([]);
                if (saved) {
                    void RpcApi.GetTermoveAIChatCommand(TabRpcClient,{chatid:chatId}).then(chat => {
                        if (globalStore.get(this.chatId) !== saved.chatId) return;
                        const messages = (chat?.messages || []) as TermoveUIMessage[];
                        globalStore.set(this.isChatEmptyAtom,messages.length === 0);
                        this.useChatSetMessages?.(messages);
                    }).catch(() => {
                        if (globalStore.get(this.chatId) === saved.chatId)
                            this.setError(
                                uiText(
                                    "Could not reload this conversation. Your draft is still available.",
                                    "无法重新加载此对话，但您的草稿仍已保留。"
                                )
                            );
                    });
                }
            }
            globalStore.set(this.missingKeyMode, "");
            globalStore.set(this.currentAIMode, mode);
            RpcApi.SetRTInfoCommand(TabRpcClient, {
                oref: this.orefContext,
                data: { "waveai:mode": mode, ...(chatId ? {"waveai:chatid": chatId} : {}) },
            });
        }
    }

    setAIModeToDefault() {
        const defaultMode = globalStore.get(this.defaultModeAtom);
        globalStore.set(this.currentAIMode, defaultMode);
        RpcApi.SetRTInfoCommand(TabRpcClient, {
            oref: this.orefContext,
            data: { "waveai:mode": null },
        });
    }

    fixModeAfterConfigChange() {
        if (!this.isValidMode(globalStore.get(this.currentAIMode))) {
            globalStore.set(this.currentAIMode, this.inBuilder ? globalStore.get(this.defaultModeAtom) : "");
        }
    }

    async hasModeCredential(mode: string): Promise<boolean> {
        const config = globalStore.get(this.aiModeConfigs)[mode];
        const name = config?.["ai:apitokensecretname"];
        if (this.inBuilder || !name || config["ai:apitoken"]) return true;
        const names = await RpcApi.GetSecretsNamesCommand(TabRpcClient);
        const present = (names ?? []).includes(name);
        if (globalStore.get(this.currentAIMode) === mode) {
            globalStore.set(this.missingKeyMode, present ? "" : mode);
        }
        return present;
    }

    async getRTInfo(): Promise<Record<string, any>> {
        const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, {
            oref: this.orefContext,
        });
        return rtInfo ?? {};
    }

    async loadInitialChat(): Promise<TermoveUIMessage[]> {
        const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, {
            oref: this.orefContext,
        });
        let chatIdValue = rtInfo?.["waveai:chatid"];
        if (chatIdValue == null) {
            chatIdValue = crypto.randomUUID();
            RpcApi.SetRTInfoCommand(TabRpcClient, {
                oref: this.orefContext,
                data: { "waveai:chatid": chatIdValue },
            });
        }
        globalStore.set(this.chatId, chatIdValue);

        const aiModeValue = rtInfo?.["waveai:mode"];
        if (aiModeValue == null) {
            const defaultMode = globalStore.get(this.defaultModeAtom);
            globalStore.set(this.currentAIMode, defaultMode);
        } else if (this.isValidMode(aiModeValue)) {
            globalStore.set(this.currentAIMode, aiModeValue);
        } else {
            globalStore.set(this.currentAIMode, this.inBuilder ? globalStore.get(this.defaultModeAtom) : "");
        }

        try {
            return await this.reloadChatFromBackend(chatIdValue);
        } catch (error) {
            console.error("Failed to load chat:", error);
            this.setError(
                uiText("Failed to load chat. Starting new chat...", "加载对话失败，正在创建新对话...")
            );

            this.clearChat();
            return [];
        }
    }

    async handleSubmit() {
        if (this.preparingMessage) return;
        this.preparingMessage = true;
        try {
            await this.submitToSelectedMode();
        } finally {
            this.preparingMessage = false;
        }
    }

    private async submitToSelectedMode() {
        const mode = globalStore.get(this.currentAIMode);
        if (!this.isValidMode(mode)) {
            this.setError(
                uiText("Choose an AI provider before sending a message.", "请先选择 AI 服务商再发送消息。")
            );
            return;
        }
        const input = globalStore.get(this.inputAtom);
        const droppedFiles = globalStore.get(this.droppedFiles);

        if (input.trim() === "/clear" || input.trim() === "/new") {
            this.clearChat();
            globalStore.set(this.inputAtom, "");
            return;
        }

        if (
            (!input.trim() && droppedFiles.length === 0) ||
            (this.useChatStatus !== "ready" && this.useChatStatus !== "error") ||
            globalStore.get(this.isLoadingChatAtom)
        ) {
            return;
        }

        this.clearError();
        try {
            if (!(await this.hasModeCredential(mode)) || mode !== globalStore.get(this.currentAIMode)) return;
        } catch {
            this.setError(
                uiText(
                    "Could not open your system keyring. Unlock it and try again.",
                    "无法打开系统密钥环，请先解锁后再试。"
                )
            );
            return;
        }

        const aiMessageParts: AIMessagePart[] = [];
        const uiMessageParts: TermoveUIMessagePart[] = [];

        if (input.trim()) {
            aiMessageParts.push({ type: "text", text: input.trim() });
            uiMessageParts.push({ type: "text", text: input.trim() });
        }

        for (const droppedFile of droppedFiles) {
            const normalizedMimeType = normalizeMimeType(droppedFile.file);
            const dataUrl = await createDataUrl(droppedFile.file);

            aiMessageParts.push({
                type: "file",
                filename: droppedFile.name,
                mimetype: normalizedMimeType,
                url: dataUrl,
                size: droppedFile.file.size,
                previewurl: droppedFile.previewUrl,
            });

            uiMessageParts.push({
                type: "data-userfile",
                data: {
                    filename: droppedFile.name,
                    mimetype: normalizedMimeType,
                    size: droppedFile.file.size,
                    previewurl: droppedFile.previewUrl,
                },
            });
        }

        const realMessage: AIMessage = {
            messageid: crypto.randomUUID(),
            parts: aiMessageParts,
        };
        if (mode !== globalStore.get(this.currentAIMode)) return;
        this.realMessage = realMessage;

        // console.log("SUBMIT MESSAGE", realMessage);

        this.useChatSendMessage?.({ parts: uiMessageParts });

        globalStore.set(this.isChatEmptyAtom, false);
        globalStore.set(this.inputAtom, "");
        this.clearFiles();
    }

    async uiLoadInitialChat() {
        globalStore.set(this.isLoadingChatAtom, true);
        const messages = await this.loadInitialChat();
        this.useChatSetMessages?.(messages);
        globalStore.set(this.isLoadingChatAtom, false);
        setTimeout(() => {
            this.scrollToBottom();
        }, 100);
    }

    async ensureRateLimitSet() {
        const currentInfo = globalStore.get(atoms.waveAIRateLimitInfoAtom);
        if (currentInfo != null) {
            return;
        }
        try {
            const rateLimitInfo = await RpcApi.GetTermoveAIRateLimitCommand(TabRpcClient);
            if (rateLimitInfo != null) {
                globalStore.set(atoms.waveAIRateLimitInfoAtom, rateLimitInfo);
            }
        } catch (error) {
            console.error("Failed to fetch rate limit info:", error);
        }
    }

    handleAIFeedback(feedback: "good" | "bad") {
        RpcApi.RecordTEventCommand(
            TabRpcClient,
            {
                event: "waveai:feedback",
                props: {
                    "waveai:feedback": feedback,
                },
            },
            { noresponse: true }
        );
    }

    requestTermoveAIFocus() {
        if (this.inBuilder) {
            BuilderFocusManager.getInstance().setTermoveAIFocused();
        } else {
            FocusManager.getInstance().requestTermoveAIFocus();
        }
    }

    requestNodeFocus() {
        if (this.inBuilder) {
            BuilderFocusManager.getInstance().setAppFocused();
        } else {
            FocusManager.getInstance().requestNodeFocus();
        }
    }

    getChatId(): string {
        return globalStore.get(this.chatId);
    }

    toolUseSendApproval(toolcallid: string, approval: string) {
        RpcApi.TermoveAIToolApproveCommand(TabRpcClient, {
            toolcallid: toolcallid,
            approval: approval,
        });
    }

    async openDiff(fileName: string, toolcallid: string) {
        const chatId = this.getChatId();

        if (!chatId || !fileName) {
            console.error("Missing chatId or fileName for opening diff", chatId, fileName);
            return;
        }

        const blockDef: BlockDef = {
            meta: {
                view: "aifilediff",
                file: fileName,
                "aifilediff:chatid": chatId,
                "aifilediff:toolcallid": toolcallid,
            },
        };
        await createBlock(blockDef, false, true);
    }

    async openTermoveAIConfig() {
        const blockDef: BlockDef = {
            meta: {
                view: "waveconfig",
                file: "waveai.json",
            },
        };
        await createBlock(blockDef, false, true);
    }

    openRestoreBackupModal(toolcallid: string) {
        globalStore.set(this.restoreBackupModalToolCallId, toolcallid);
    }

    closeRestoreBackupModal() {
        globalStore.set(this.restoreBackupModalToolCallId, null);
        globalStore.set(this.restoreBackupStatus, "idle");
        globalStore.set(this.restoreBackupError, null);
    }

    async restoreBackup(toolcallid: string, backupFilePath: string, restoreToFileName: string) {
        globalStore.set(this.restoreBackupStatus, "processing");
        globalStore.set(this.restoreBackupError, null);
        try {
            await RpcApi.FileRestoreBackupCommand(TabRpcClient, {
                backupfilepath: backupFilePath,
                restoretofilename: restoreToFileName,
            });
            console.log("Backup restored successfully:", { toolcallid, backupFilePath, restoreToFileName });
            globalStore.set(this.restoreBackupStatus, "success");
        } catch (error) {
            console.error("Failed to restore backup:", error);
            const errorMsg = error?.message || String(error);
            globalStore.set(this.restoreBackupError, errorMsg);
            globalStore.set(this.restoreBackupStatus, "error");
        }
    }

    canCloseTermoveAIPanel(): boolean {
        if (this.inBuilder) {
            return false;
        }
        return true;
    }

    closeTermoveAIPanel() {
        if (this.inBuilder) {
            return;
        }
        WorkspaceLayoutModel.getInstance().setAIPanelVisible(false);
    }
}
