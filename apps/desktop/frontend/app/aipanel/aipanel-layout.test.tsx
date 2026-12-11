// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atom } from "jotai";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/ui-language", () => ({
    useUiText: () => (en: string) => en,
    uiText: (en: string) => en,
}));

vi.mock("@/layout/index", () => ({
    getLayoutModelForStaticTab: () => ({ focusedNode: atom(null) }),
}));

import { AIPanelHeader } from "./aipanelheader";
import { CodexPanel } from "./codexpanel";
import { PersonalAISetup } from "./personalaisetup";
import { TermoveAIModel } from "./waveai-model";

const TestDir = dirname(fileURLToPath(import.meta.url));
const FrontendAppDir = dirname(TestDir);

function readAppSource(relPath: string): string {
    return readFileSync(join(FrontendAppDir, relPath), "utf8");
}

function makeMockAIModel(overrides?: Partial<TermoveAIModel>): TermoveAIModel {
    return {
        inBuilder: false,
        codeBlockMaxWidth: atom(400),
        aiModeConfigs: atom({
            "personal-openai": {
                "display:name": "OpenAI · gpt-5-mini",
                "ai:provider": "openai",
                "ai:model": "gpt-5-mini",
                "ai:apitokensecretname": "TERMOVE_PERSONAL_OPENAI_KEY",
            },
            "local-ollama": {
                "display:name": "Ollama Qwen",
                "ai:model": "qwen2.5-coder",
                "ai:endpoint": "http://localhost:11434/v1/chat/completions",
            },
        }),
        currentAIMode: atom("local-ollama"),
        closeTermoveAIPanel: vi.fn(),
        ...overrides,
    } as unknown as TermoveAIModel;
}

describe("Termove AI entry placement", () => {
    it("places TermoveAIButton on the right side of TabBar instead of the far left", () => {
        const tabbarSource = readAppSource("tab/tabbar.tsx");
        const workspaceIdx = tabbarSource.indexOf("<WorkspaceSwitcher />");
        const spacerIdx = tabbarSource.indexOf('<div className="flex-1" />');
        const rightContainerIdx = tabbarSource.indexOf("ref={rightContainerRef}");
        const aiButtonIdx = tabbarSource.indexOf("<TermoveAIButton");

        expect(workspaceIdx).toBeGreaterThan(-1);
        expect(spacerIdx).toBeGreaterThan(workspaceIdx);
        expect(rightContainerIdx).toBeGreaterThan(spacerIdx);
        expect(aiButtonIdx).toBeGreaterThan(rightContainerIdx);
    });

    it("removes the far-left AI button from VTabBar and places macOS left-tab fallback in right Widgets rail", () => {
        const vtabbarSource = readAppSource("tab/vtabbar.tsx");
        const widgetsSource = readAppSource("workspace/widgets.tsx");

        expect(vtabbarSource).not.toContain("VTabBarAIButton");
        expect(vtabbarSource).not.toContain("Toggle Termove AI panel");
        expect(widgetsSource).toContain("WidgetsAIButton");
        expect(widgetsSource).toContain("app:hideaibutton");
    });
});

describe("Termove AI panel structure", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("renders AIPanelHeader with provider switcher and actions ordered New Chat, More, Close", () => {
        vi.spyOn(TermoveAIModel, "getInstance").mockReturnValue(makeMockAIModel());

        const markup = renderToStaticMarkup(
            <AIPanelHeader
                providerLabel="OpenAI · gpt-5-mini"
                onSwitchProvider={() => {}}
                onNewChat={() => {}}
            />
        );

        expect(markup).toContain("Termove AI");
        expect(markup).toContain("OpenAI · gpt-5-mini");

        const newChatIdx = markup.indexOf("fa-plus");
        const moreIdx = markup.indexOf("fa-ellipsis-vertical");
        const closeIdx = markup.indexOf("fa-xmark");

        expect(newChatIdx).toBeGreaterThan(-1);
        expect(moreIdx).toBeGreaterThan(newChatIdx);
        expect(closeIdx).toBeGreaterThan(moreIdx);
    });

    it("renders a connecting state in CodexPanel before CLI status arrives", () => {
        vi.spyOn(TermoveAIModel, "getInstance").mockReturnValue(makeMockAIModel());

        const markup = renderToStaticMarkup(<CodexPanel directory="/work" back={() => {}} />);

        expect(markup).toContain("data-provider-setup");
        expect(markup).toContain("fa-spinner");
        expect(markup).not.toContain("Codex CLI not connected");
    });

    it("renders PersonalAISetup with grouped configured models, Codex card, and API key options", () => {
        vi.spyOn(TermoveAIModel, "getInstance").mockReturnValue(makeMockAIModel());

        const markup = renderToStaticMarkup(
            <PersonalAISetup hasHistory={false} backToChat={false} onDone={() => {}} onCancel={() => {}} />
        );

        expect(markup).toContain("data-provider-setup");
        expect(markup).toContain("data-ai-provider-entry");
        expect(markup).toContain("Configured models");
        expect(markup).toContain("Ollama Qwen");
        expect(markup).toContain("Chat with Codex");
        expect(markup).toContain("OpenAI API key");
        expect(markup).toContain("Other providers &amp; local models");
    });
});
