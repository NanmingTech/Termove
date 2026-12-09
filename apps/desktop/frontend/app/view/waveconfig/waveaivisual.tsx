// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { TermoveConfigViewModel } from "@/app/view/waveconfig/waveconfig-model";
import { memo } from "react";

interface TermoveAIVisualContentProps {
    model: TermoveConfigViewModel;
}

export const TermoveAIVisualContent = memo(({ model }: TermoveAIVisualContentProps) => {
    return (
        <div className="flex flex-col gap-4 p-6 h-full">
            <div className="text-lg font-semibold">Termove AI Modes - Visual Editor</div>
            <div className="text-muted-foreground">Visual editor coming soon...</div>
        </div>
    );
});

TermoveAIVisualContent.displayName = "TermoveAIVisualContent";