// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atom, type PrimitiveAtom } from "jotai";
import { globalStore } from "@/app/store/jotaiStore";
import type { TermoveAIModel } from "./waveai-model";

export const codexInPanel = atom(false);
export const providerPickerVisible = atom(false);
export const codexDestination = atom(null) as PrimitiveAtom<CodexPanelState>;
type Attachment = { id: string; name: string; text: string };
function makeDraft() {
    return { message: atom(""), context: atom(""), files: atom<Attachment[]>([]) };
}
const drafts = new Map<string, ReturnType<typeof makeDraft>>();
export function codexDraft(scope: string) {
    if (!drafts.has(scope)) drafts.set(scope, makeDraft());
    return drafts.get(scope)!;
}
export function codexScope(state: CodexPanelState) {
    return JSON.stringify([state?.account, state?.directory, state?.threadId]);
}
type Translate = (english: string, chinese: string) => string;
const english: Translate = text => text;

export function recipient(model: TermoveAIModel, t: Translate = english) {
    return atom(get => {
        if (get(codexInPanel)) {
            const state = get(codexDestination);
            if (!state?.connected || !state.account) return null;
            return { kind: "codex" as const, scope: codexScope(state), label: "Codex · " + state.account + " · " + state.directory + (state.threadId ? " · " + state.threadId.slice(-8) : " · " + t("New chat", "新对话")) };
        }
        if (get(providerPickerVisible)) return null;
        const mode = get(model.currentAIMode);
        const config = get(model.aiModeConfigs)?.[mode];
        if (!config || get(model.missingKeyMode) === mode) return null;
        const chat = get(model.chatId);
        const endpoint = config["ai:endpoint"] || config["ai:provider"] || mode;
        return { kind: "key" as const, scope: JSON.stringify([mode, endpoint, config["ai:model"], config["ai:apitokensecretname"], chat]), label: mode + " · " + endpoint + " · " + (config["ai:model"] || t("default model", "默认模型")) };
    });
}
export class GitDraftError extends Error {}

export function attachGitDraft(model: TermoveAIModel, expected: string, prompt: string, name: string, diff: string, t: Translate = english) {
    const target = globalStore.get(recipient(model,t));
    if (!target || target.scope !== expected) throw new GitDraftError(t("The AI destination changed. Review the current account and conversation.","AI 接收方已更改。请核对当前账号和对话。"));
    if (target.kind === "codex") {
        const draft = codexDraft(target.scope);
        const message = [globalStore.get(draft.message), prompt].filter(Boolean).join("\n\n");
        const attachments = [...globalStore.get(draft.files), { id: crypto.randomUUID(), name, text: diff }];
        if ([message, globalStore.get(draft.context), ...attachments.map(file => file.name + "\n" + file.text)].join("\n\n").length > 100000)
            throw new GitDraftError(t("This diff exceeds the Codex draft limit. Select a smaller change or reduce the current draft.","差异超过 Codex 草稿容量。请选择较小的更改或缩短现有草稿。"));
        globalStore.set(draft.message, message);
        globalStore.set(draft.files, attachments);
    } else {
        const file = new File([diff],name,{type:"text/x-diff"});
        globalStore.set(model.droppedFiles, [...globalStore.get(model.droppedFiles), {id:crypto.randomUUID(),file,name,type:file.type,size:file.size}]);
        model.appendText(prompt,true);
    }
    return target.label;
}
