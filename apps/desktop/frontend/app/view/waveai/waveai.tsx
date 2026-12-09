// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Button } from "@/app/element/button";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { atom } from "jotai";
import { useCallback } from "react";

export class TermoveAiModel implements ViewModel {
    viewType = "waveai";
    viewIcon = atom("sparkles");
    viewName = atom("Termove AI");
    noPadding = atom(true);
    viewComponent = TermoveAiDeprecatedView;

    constructor(_: ViewModelInitType) {}
}

function TermoveAiDeprecatedView() {
    const handleOpenAIPanel = useCallback(() => {
        WorkspaceLayoutModel.getInstance().setAIPanelVisible(true);
    }, []);

    return (
        <div className="flex h-full w-full flex-col px-6 text-center">
            <div className="flex-[4]" />
            <div className="mx-auto flex w-full max-w-[760px] flex-col items-center">
                <h2 className="text-xl font-semibold text-primary">This legacy Termove AI block is no longer supported</h2>
                <p className="mt-3 text-sm leading-6 text-secondary">
                    This older AI widget has been retired. Please use the modern Termove AI panel for AI chats, terminal
                    context, tools, and uploads going forward.
                </p>
                <Button className="mt-6 cursor-pointer" onClick={handleOpenAIPanel}>
                    Open Termove AI panel
                </Button>
            </div>
            <div className="flex-[6]" />
        </div>
    );
}
