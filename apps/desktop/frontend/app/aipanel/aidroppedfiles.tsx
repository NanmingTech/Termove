// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { memo } from "react";
import { formatFileSize, getFileIcon } from "./ai-utils";
import type { TermoveAIModel } from "./waveai-model";

interface AIDroppedFilesProps {
    model: TermoveAIModel;
}

export const AIDroppedFiles = memo(({ model }: AIDroppedFilesProps) => {
    const t = useUiText();
    const droppedFiles = useAtomValue(model.droppedFiles);

    if (droppedFiles.length === 0) {
        return null;
    }

    return (
        <div className="shrink-0 border-t border-white/10 bg-zinc-900/80 px-2.5 py-2">
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {droppedFiles.map((file) => (
                    <div
                        key={file.id}
                        className="flex max-w-full items-center gap-2 rounded-lg border border-white/12 bg-white/[0.06] pl-1.5 pr-1 py-1 text-xs"
                    >
                        {file.previewUrl ? (
                            <img
                                src={file.previewUrl}
                                alt={file.name}
                                className="h-6 w-6 shrink-0 rounded object-cover"
                            />
                        ) : (
                            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-white/[0.08] text-secondary">
                                <i className={cn("fa text-xs", getFileIcon(file.name, file.type))} aria-hidden="true" />
                            </div>
                        )}
                        <div className="min-w-0">
                            <div className="max-w-[140px] truncate text-[11px] font-medium text-primary" title={file.name}>
                                {file.name}
                            </div>
                            <div className="text-[10px] text-muted">{formatFileSize(file.size)}</div>
                        </div>
                        <button
                            type="button"
                            onClick={() => model.removeFile(file.id)}
                            aria-label={`${t("Remove", "移除")} ${file.name}`}
                            title={t("Remove file", "移除附件")}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted hover:bg-white/10 hover:text-primary transition-colors cursor-pointer"
                        >
                            <i className="fa fa-xmark text-[10px]" aria-hidden="true" />
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
});

AIDroppedFiles.displayName = "AIDroppedFiles";
