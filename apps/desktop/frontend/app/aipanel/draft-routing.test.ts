import { atom } from "jotai";
import { afterEach, expect, it } from "vitest";
import { globalStore } from "@/app/store/jotaiStore";
import type { TermoveAIModel } from "./waveai-model";
import { attachGitDraft, codexDestination, codexDraft, codexInPanel, codexScope, providerPickerVisible, recipient } from "./draft-routing";

const model = {
    currentAIMode: atom("mine"), aiModeConfigs: atom({ mine: {"ai:provider":"openai", "ai:model":"example"} }),
    missingKeyMode: atom(""), chatId: atom("key-thread"), droppedFiles: atom([]),
    appendText() {},
} as unknown as TermoveAIModel;
afterEach(() => {
    globalStore.set(codexInPanel, false);
    globalStore.set(providerPickerVisible, false);
    globalStore.set(codexDestination, null);
    globalStore.set(model.droppedFiles, []);
});
it("appends only to the displayed Codex account, directory and conversation", () => {
    const state = { connected:true,account:"test-account",directory:"/work",threadId:"codex-thread" } as CodexPanelState;
    globalStore.set(codexInPanel,true);
    globalStore.set(codexDestination,state);
    const scope = codexScope(state);
    const draft = codexDraft(scope);
    globalStore.set(draft.message,"My unfinished message");
    attachGitDraft(model,scope,"Review this","change.patch","private test diff");
    expect(globalStore.get(draft.message)).toBe("My unfinished message\n\nReview this");
    expect(globalStore.get(draft.files)[0].text).toBe("private test diff");
    expect(globalStore.get(model.droppedFiles)).toHaveLength(0);
    globalStore.set(codexDestination,{...state,threadId:"another-thread"});
    expect(() => attachGitDraft(model,scope,"Wrong chat","other.patch","other")).toThrow(/changed/);
    expect(globalStore.get(codexDraft(codexScope({...state,threadId:"another-thread"})).files)).toHaveLength(0);
});
it("keeps Key attachments in their conversation and rejects a changed receiver", () => {
    const expected = globalStore.get(recipient(model)).scope;
    attachGitDraft(model,expected,"Review","key.patch","test");
    expect(globalStore.get(model.droppedFiles).map(f=>f.name)).toEqual(["key.patch"]);
    globalStore.set(providerPickerVisible,true);
    expect(() => attachGitDraft(model,expected,"Wrong destination","other.patch","other")).toThrow(/changed/);
    expect(globalStore.get(model.droppedFiles)).toHaveLength(1);
});
