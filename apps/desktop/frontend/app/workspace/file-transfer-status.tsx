// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useIsUiChinese } from "@/app/store/ui-language";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import * as React from "react";
import { FileTransferEntry, FileTransferModel, formatTransferDetail, localizeTransferError } from "./file-transfer";

function getTransferLabel(transfer: FileTransferEntry, isChinese: boolean): string {
    if (transfer.status === "done") {
        return transfer.direction === "upload"
            ? isChinese
                ? "上传完成"
                : "Uploaded"
            : isChinese
              ? "下载完成"
              : "Downloaded";
    }
    if (transfer.status === "cancelled") {
        return isChinese ? "已取消" : "Cancelled";
    }
    if (transfer.status === "error") {
        return isChinese ? "传输失败" : "Transfer failed";
    }
    return transfer.direction === "upload" ? (isChinese ? "正在上传" : "Uploading") : isChinese ? "正在下载" : "Downloading";
}

function getTransferIcon(transfer: FileTransferEntry): string {
    if (transfer.status === "error") {
        return "fa-triangle-exclamation";
    }
    if (transfer.status === "cancelled") {
        return "fa-ban";
    }
    if (transfer.status === "done") {
        return "fa-check";
    }
    return transfer.direction === "upload" ? "fa-arrow-up" : "fa-arrow-down";
}

function getTransferDetail(transfer: FileTransferEntry, isChinese: boolean): string {
    if (transfer.status === "error") {
        return localizeTransferError(transfer.error, isChinese);
    }
    return formatTransferDetail(transfer, isChinese);
}

function WorkspaceFileTransferStatus() {
    const model = FileTransferModel.getInstance();
    const isChinese = useIsUiChinese();
    const transfers = useAtomValue(model.transfersAtom);
    const [expanded, setExpanded] = React.useState(false);
    const activeTransfers = transfers.filter(
        (transfer) => transfer.status === "running" || transfer.status === "error" || transfer.clearAt > 0
    );
    const visibleTransfers = expanded ? activeTransfers : activeTransfers.slice(0, 3);

    React.useEffect(() => {
        const nextClearAt = transfers
            .map((transfer) => transfer.clearAt)
            .filter((clearAt) => clearAt > Date.now())
            .sort((left, right) => left - right)[0];
        if (nextClearAt == null) {
            return;
        }
        const timeout = window.setTimeout(() => model.clearExpiredTransfers(), Math.max(0, nextClearAt - Date.now()));
        return () => window.clearTimeout(timeout);
    }, [model, transfers]);

    if (visibleTransfers.length === 0) {
        return null;
    }

    return (
        <div className="max-h-48 overflow-auto shrink-0 border-t border-border bg-background/95 text-[11px] text-primary shadow-[0_-2px_10px_rgba(0,0,0,0.18)] backdrop-blur-sm">
            {activeTransfers.length > 3 && (
                <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
                    {expanded
                        ? isChinese
                            ? "收起传输列表"
                            : "Show fewer transfers"
                        : isChinese
                          ? `展开全部 ${activeTransfers.length} 项传输`
                          : `Show all ${activeTransfers.length} transfers`}
                </button>
            )}
            {visibleTransfers.map((transfer) => (
                <div key={transfer.id} className="relative h-7 overflow-hidden">
                    <div className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground/10">
                        <div
                            className={cn(
                                "h-full transition-[width] duration-200",
                                transfer.status === "error"
                                    ? "bg-red-400"
                                    : transfer.status === "cancelled"
                                      ? "bg-zinc-400"
                                      : "bg-accent"
                            )}
                            style={{ width: `${transfer.percent}%` }}
                        />
                    </div>
                    <div className="flex h-full min-w-0 items-center gap-2 px-3">
                        <i
                            className={cn(
                                "fa-solid fa-fw shrink-0",
                                getTransferIcon(transfer),
                                transfer.status === "error" && "text-error"
                            )}
                        />
                        <span className="shrink-0 font-medium">{getTransferLabel(transfer, isChinese)}</span>
                        <span className="min-w-0 max-w-44 truncate text-secondary">{transfer.fileName}</span>
                        <span
                            className={cn(
                                "ml-auto min-w-0 truncate tabular-nums",
                                transfer.status === "error" ? "text-primary" : "text-secondary"
                            )}
                            title={getTransferDetail(transfer, isChinese)}
                        >
                            {getTransferDetail(transfer, isChinese)}
                        </span>
                        {transfer.status === "running" && (
                            <button
                                type="button"
                                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-hoverbg"
                                aria-label={
                                    isChinese ? `取消 ${transfer.fileName} 的传输` : `Cancel ${transfer.fileName} transfer`
                                }
                                onClick={() => model.cancelTransfer(transfer.id)}
                            >
                                <i className="fa-solid fa-xmark" />
                            </button>
                        )}
                        {transfer.status === "error" && (
                            <div className="flex shrink-0 items-center gap-1">
                                {model.canRetry(transfer.id) && (
                                    <button
                                        type="button"
                                        className="cursor-pointer rounded border border-border px-1.5 py-0.5 text-[10px] text-primary hover:bg-hoverbg"
                                        onClick={() => model.retryTransfer(transfer.id)}
                                    >
                                        {isChinese ? "重试" : "Retry"}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="cursor-pointer rounded border border-border px-1.5 py-0.5 text-[10px] text-secondary hover:bg-hoverbg hover:text-primary"
                                    aria-label={
                                        isChinese
                                            ? `关闭 ${transfer.fileName} 的错误提示`
                                            : `Dismiss ${transfer.fileName} transfer error`
                                    }
                                    onClick={() => model.removeTransfer(transfer.id)}
                                >
                                    {isChinese ? "关闭" : "Dismiss"}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            ))}
        </div>
    );
}

export { WorkspaceFileTransferStatus };
