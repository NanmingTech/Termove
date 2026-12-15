// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { arrayToBase64, base64ToArray } from "@/util/util";
import { atom } from "jotai";

const DefaultChunkSize = 1024 * 1024;
const TransferClearDelayMs = 2500;
const UploadPartPrefix = ".termove-upload-";
const UploadPartSuffix = ".part";

export type FileTransferDirection = "upload" | "download";
export type FileTransferStatus = "running" | "done" | "error" | "cancelled";

export type FileTransferEntry = {
    id: string;
    tabId?: string;
    direction: FileTransferDirection;
    fileName: string;
    sourcePath: string;
    destinationPath: string;
    totalBytes: number;
    transferredBytes: number;
    percent: number;
    speedBytesPerSecond: number;
    etaSeconds: number;
    status: FileTransferStatus;
    error?: string;
    startedAt: number;
    updatedAt: number;
    clearAt: number;
};

export type DuplicateUploadPromptInfo = {
    fileName: string;
    destinationPath: string;
    existing: FileInfo;
    suggestedName: string;
};

export type DuplicateUploadDecision =
    | { action: "skip" }
    | { action: "overwrite" }
    | { action: "rename"; newName: string };

export type UploadCompletedInfo = {
    fileName: string;
    destinationPath: string;
    remotePlatform?: string;
    homeDir?: string;
};

export type TransferRpc = {
    FileWriteCommand?: (client: unknown, data: FileData, opts?: RpcOpts) => Promise<void>;
    FileAppendCommand?: (client: unknown, data: FileData, opts?: RpcOpts) => Promise<void>;
    FileReadCommand?: (client: unknown, data: FileData, opts?: RpcOpts) => Promise<FileData>;
    FileInfoCommand?: (client: unknown, data: FileData, opts?: RpcOpts) => Promise<FileInfo>;
    FileDeleteCommand?: (client: unknown, data: CommandDeleteFileData, opts?: RpcOpts) => Promise<void>;
    FileMoveCommand?: (client: unknown, data: CommandFileCopyData, opts?: RpcOpts) => Promise<void>;
};

type TransferElectronApi = Pick<ElectronApi, "showSaveFileDialog" | "writeLocalFileChunk" | "deleteLocalPath">;

type UploadFileChunksOpts = {
    client: unknown;
    rpc: TransferRpc;
    file: File;
    destinationPath: string;
    chunkSize?: number;
    signal?: AbortSignal;
    onProgress?: (transferredBytes: number) => void;
};

type DownloadFileChunksOpts = {
    client: unknown;
    rpc: TransferRpc;
    electron: Pick<TransferElectronApi, "writeLocalFileChunk">;
    sourcePath: string;
    localPath: string;
    chunkSize?: number;
    signal?: AbortSignal;
    onProgress?: (transferredBytes: number) => void;
};

type StartUploadOpts = {
    tabId?: string;
    rpc: TransferRpc;
    file: File;
    destinationDir: string;
    formatRemotePath: (path: string) => Promise<string>;
    onDuplicate?: (info: DuplicateUploadPromptInfo) => Promise<DuplicateUploadDecision>;
    onComplete?: (result?: UploadCompletedInfo) => void;
    onError?: (error: Error) => void;
};

type StartDownloadOpts = {
    tabId?: string;
    rpc: TransferRpc;
    electron: TransferElectronApi;
    sourcePath: string;
    fileInfo: FileInfo;
    localPathOverride?: string;
    onComplete?: () => void;
    onError?: (error: Error) => void;
};

function makeTransferId(): string {
    return globalThis.crypto?.randomUUID?.() ?? `transfer-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function makeUploadPartName(): string {
    const id = (
        globalThis.crypto?.randomUUID?.() ??
        "00000000-0000-4000-8000-" + Math.random().toString(16).slice(2).padEnd(12, "0").slice(0, 12)
    ).toLowerCase();
    return `${UploadPartPrefix}${id}${UploadPartSuffix}`;
}

export function joinRemotePath(dir: string, name: string): string {
    if (dir == null || dir === "" || dir === "/") {
        return `/${name}`;
    }
    return `${dir.replace(/\/+$/, "")}/${name}`;
}

async function suggestRemoteNonCollidingName(
    rpc: TransferRpc,
    client: unknown,
    destinationDir: string,
    baseName: string,
    formatRemotePath: (path: string) => Promise<string>
): Promise<string> {
    const dot = baseName.lastIndexOf(".");
    const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
    const ext = dot > 0 ? baseName.slice(dot) : "";
    for (let i = 1; i <= 100; i++) {
        const candidate = `${stem} (${i})${ext}`;
        if (!rpc.FileInfoCommand) {
            return candidate;
        }
        const remoteUri = await formatRemotePath(joinRemotePath(destinationDir, candidate));
        const info = await rpc.FileInfoCommand(client, { info: { path: remoteUri } }, null);
        if (info?.notfound) {
            return candidate;
        }
    }
    return `${baseName}.copy`;
}

function throwIfAborted(signal?: AbortSignal) {
    if (!signal?.aborted) {
        return;
    }
    throw new DOMException("Transfer cancelled", "AbortError");
}

function isAbortError(error: unknown): boolean {
    return error instanceof DOMException && error.name === "AbortError";
}

function formatBytes(bytes: number): string {
    const kib = 1024;
    const mib = kib * 1024;
    const gib = mib * 1024;
    if (!Number.isFinite(bytes) || bytes < kib) {
        return `${Math.max(0, Math.round(bytes || 0))} B`;
    }
    if (bytes < mib) {
        return `${(bytes / kib).toFixed(1)} KiB`;
    }
    if (bytes < gib) {
        return `${(bytes / mib).toFixed(1)} MiB`;
    }
    return `${(bytes / gib).toFixed(1)} GiB`;
}

function formatEta(seconds: number, isChinese = false): string {
    if (!Number.isFinite(seconds) || seconds <= 0) {
        return "";
    }
    if (seconds < 60) {
        return isChinese ? `${seconds} 秒` : `${seconds}s`;
    }
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    if (minutes < 60) {
        return isChinese ? `${minutes} 分 ${remainingSeconds} 秒` : `${minutes}m ${remainingSeconds}s`;
    }
    const hours = Math.floor(minutes / 60);
    return isChinese ? `${hours} 小时 ${minutes % 60} 分` : `${hours}h ${minutes % 60}m`;
}

export function makeTransferEntry({
    tabId,
    direction,
    fileName,
    sourcePath,
    destinationPath,
    totalBytes,
    now = Date.now(),
}: {
    tabId?: string;
    direction: FileTransferDirection;
    fileName: string;
    sourcePath: string;
    destinationPath: string;
    totalBytes: number;
    now?: number;
}): FileTransferEntry {
    return {
        id: makeTransferId(),
        ...(tabId ? { tabId } : {}),
        direction,
        fileName,
        sourcePath,
        destinationPath,
        totalBytes: Math.max(0, totalBytes ?? 0),
        transferredBytes: 0,
        percent: totalBytes > 0 ? 0 : 100,
        speedBytesPerSecond: 0,
        etaSeconds: 0,
        status: "running",
        startedAt: now,
        updatedAt: now,
        clearAt: 0,
    };
}

export function applyTransferProgress(
    transfer: FileTransferEntry,
    transferredBytes: number,
    now = Date.now()
): FileTransferEntry {
    const elapsedSeconds = Math.max(0, (now - transfer.startedAt) / 1000);
    const boundedTransferred = Math.max(0, Math.min(transferredBytes, transfer.totalBytes || transferredBytes));
    const speedBytesPerSecond = elapsedSeconds > 0 ? Math.round(boundedTransferred / elapsedSeconds) : 0;
    const remainingBytes = Math.max(0, (transfer.totalBytes ?? 0) - boundedTransferred);
    const etaSeconds = speedBytesPerSecond > 0 ? Math.ceil(remainingBytes / speedBytesPerSecond) : 0;
    const percent = transfer.totalBytes > 0 ? Math.round((boundedTransferred / transfer.totalBytes) * 100) : 100;
    return {
        ...transfer,
        transferredBytes: boundedTransferred,
        percent: Math.max(0, Math.min(100, percent)),
        speedBytesPerSecond,
        etaSeconds,
        updatedAt: now,
    };
}

export function localizeTransferError(rawError: string | undefined, isChinese = false): string {
    const raw = (rawError ?? "").trim();
    if (!raw) {
        return isChinese ? "传输失败，请检查网络连接后重试。" : "Transfer failed. Check your connection and try again.";
    }
    const lower = raw.toLowerCase();
    if (lower.includes("401") || lower.includes("credential invalid or revoked") || lower === "auth") {
        return isChinese
            ? "设备凭据已失效或已被主机撤销（401），请重新配对或更新连接凭据。"
            : "Device credential invalid or revoked by host (401). Re-pair or update the connection credential.";
    }
    if (lower.includes("transfer cancelled") || lower.includes("aborterror") || lower === "cancelled") {
        return isChinese ? "传输已取消。" : "Transfer cancelled.";
    }
    const folderMatch = raw.match(/A folder named "([^"]+)" already exists/i);
    if (folderMatch || lower === "directory") {
        const name = folderMatch?.[1];
        return isChinese
            ? name
                ? `当前目录中已存在同名文件夹“${name}”。`
                : "目标位置已存在同名文件夹。"
            : name
              ? `A folder named "${name}" already exists in this directory.`
              : "A folder with the same name already exists in this directory.";
    }
    const existsMatch = raw.match(/^"([^"]+)" already exists in this directory\.$/i);
    if (existsMatch || lower === "exists") {
        const name = existsMatch?.[1];
        return isChinese
            ? name
                ? `当前目录中已存在“${name}”，请更换名称或选择覆盖。`
                : "目标文件已存在，请更换名称或选择覆盖。"
            : name
              ? `"${name}" already exists in this directory.`
              : "Target file already exists in this directory.";
    }
    if (lower.includes("invalid upload target file name") || lower === "invalid") {
        return isChinese ? "目标文件名无效，请检查后重试。" : "Invalid upload target file name.";
    }
    if (lower.includes("permission denied") || lower.includes("access is denied") || lower === "denied") {
        return isChinese ? "权限不足，主机拒绝访问该路径。" : "Permission denied on target path.";
    }
    if (lower.includes("no space left") || lower === "nospace") {
        return isChinese ? "目标磁盘空间不足，无法完成传输。" : "Not enough disk space on target host.";
    }
    if (
        lower.includes("econnrefused") ||
        lower.includes("econnreset") ||
        lower.includes("etimedout") ||
        lower.includes("eof") ||
        lower.includes("connection closed") ||
        lower.includes("broken pipe") ||
        lower.includes("network") ||
        lower.includes("timeout") ||
        lower.includes("empty file chunk") ||
        lower.includes("staged relay upload session not found") ||
        lower === "stale" ||
        lower === "unavailable"
    ) {
        return isChinese
            ? "传输连接已中断，未提交的临时文件已清理，可重连主机后重试。"
            : "Transfer connection was interrupted. Staged data was cleaned up; reconnect and retry.";
    }
    if (!isChinese) {
        return raw;
    }
    if (/[\u4e00-\u9fff]/.test(raw) && !/[A-Za-z]{4,}/.test(raw)) {
        return raw;
    }
    return "传输未能完成，请检查主机连接与路径权限后重试。";
}

export function formatTransferDetail(transfer: FileTransferEntry, isChinese = false): string {
    const eta = formatEta(transfer.etaSeconds, isChinese);
    const etaSuffix =
        eta === "" || transfer.status !== "running" ? "" : isChinese ? ` · 预计剩余 ${eta}` : ` · ETA ${eta}`;
    return `${transfer.percent}% · ${formatBytes(transfer.transferredBytes)} / ${formatBytes(transfer.totalBytes)} · ${formatBytes(
        transfer.speedBytesPerSecond
    )}/s${etaSuffix}`;
}

export async function uploadFileChunks({
    client,
    rpc,
    file,
    destinationPath,
    chunkSize = DefaultChunkSize,
    signal,
    onProgress,
}: UploadFileChunksOpts): Promise<void> {
    if (rpc.FileWriteCommand == null || rpc.FileAppendCommand == null) {
        throw new Error("file write RPCs are unavailable");
    }
    if (file.size === 0) {
        throwIfAborted(signal);
        await rpc.FileWriteCommand(client, { info: { path: destinationPath }, data64: "" }, null);
        onProgress?.(0);
        return;
    }
    for (let offset = 0; offset < file.size; offset += chunkSize) {
        throwIfAborted(signal);
        const end = Math.min(offset + chunkSize, file.size);
        const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
        const data: FileData = {
            info: {
                path: destinationPath,
            },
            data64: arrayToBase64(bytes),
        };
        if (offset === 0) {
            await rpc.FileWriteCommand(client, data, null);
        } else {
            await rpc.FileAppendCommand(client, data, null);
        }
        throwIfAborted(signal);
        onProgress?.(end);
    }
}

export async function uploadStagedFileWithProtection({
    client,
    rpc,
    file,
    destinationDir,
    formatRemotePath,
    onDuplicate,
    chunkSize = DefaultChunkSize,
    signal,
    onProgress,
}: {
    client: unknown;
    rpc: TransferRpc;
    file: File;
    destinationDir: string;
    formatRemotePath: (path: string) => Promise<string>;
    onDuplicate?: (info: DuplicateUploadPromptInfo) => Promise<DuplicateUploadDecision>;
    chunkSize?: number;
    signal?: AbortSignal;
    onProgress?: (transferredBytes: number, finalName: string, finalDestPath: string) => void;
}): Promise<UploadCompletedInfo | null> {
    let targetName = file.name;
    let destinationPath = joinRemotePath(destinationDir, targetName);
    let remoteDestinationUri = await formatRemotePath(destinationPath);
    let allowOverwrite = false;
    let remotePlatform: string | undefined;
    let homeDir: string | undefined;

    if (rpc.FileInfoCommand != null) {
        const existing = await rpc.FileInfoCommand(client, { info: { path: remoteDestinationUri } }, null);
        remotePlatform = existing?.remoteplatform;
        homeDir = existing?.homedir;
        if (existing && !existing.notfound) {
            if (existing.isdir) {
                throw new Error(`A folder named "${targetName}" already exists in this directory.`);
            }
            const suggestedName = await suggestRemoteNonCollidingName(
                rpc,
                client,
                destinationDir,
                targetName,
                formatRemotePath
            );
            const decision: DuplicateUploadDecision = onDuplicate
                ? await onDuplicate({
                      fileName: targetName,
                      destinationPath,
                      existing,
                      suggestedName,
                  })
                : { action: "rename", newName: suggestedName };
            if (decision.action === "skip") {
                return null;
            }
            if (decision.action === "overwrite") {
                allowOverwrite = true;
            } else {
                const cleaned = decision.newName?.trim();
                if (!cleaned || cleaned === "." || cleaned === ".." || /[\\/]/.test(cleaned)) {
                    throw new Error("Invalid upload target file name.");
                }
                targetName = cleaned;
                destinationPath = joinRemotePath(destinationDir, targetName);
                remoteDestinationUri = await formatRemotePath(destinationPath);
                const renamedExisting = await rpc.FileInfoCommand(
                    client,
                    { info: { path: remoteDestinationUri } },
                    null
                );
                if (renamedExisting && !renamedExisting.notfound) {
                    throw new Error(`"${targetName}" already exists in this directory.`);
                }
            }
        }
    }

    if (rpc.FileMoveCommand == null) {
        await uploadFileChunks({
            client,
            rpc,
            file,
            destinationPath: remoteDestinationUri,
            chunkSize,
            signal,
            onProgress: (bytes) => onProgress?.(bytes, targetName, destinationPath),
        });
        return { fileName: targetName, destinationPath, remotePlatform, homeDir };
    }

    const stagingPath = joinRemotePath(destinationDir, makeUploadPartName());
    const remoteStagingUri = await formatRemotePath(stagingPath);
    try {
        await uploadFileChunks({
            client,
            rpc,
            file,
            destinationPath: remoteStagingUri,
            chunkSize,
            signal,
            onProgress: (bytes) => onProgress?.(bytes, targetName, destinationPath),
        });
        throwIfAborted(signal);
        await rpc.FileMoveCommand(
            client,
            {
                srcuri: remoteStagingUri,
                desturi: remoteDestinationUri,
                opts: { overwrite: allowOverwrite },
            },
            null
        );
        return { fileName: targetName, destinationPath, remotePlatform, homeDir };
    } catch (error) {
        await rpc.FileDeleteCommand?.(client, { path: remoteStagingUri, recursive: false }, null).catch(() => {});
        throw error;
    }
}

export async function downloadFileChunks({
    client,
    rpc,
    electron,
    sourcePath,
    localPath,
    chunkSize = DefaultChunkSize,
    signal,
    onProgress,
}: DownloadFileChunksOpts): Promise<void> {
    if (rpc.FileInfoCommand == null || rpc.FileReadCommand == null) {
        throw new Error("file read RPCs are unavailable");
    }
    const fileInfo = await rpc.FileInfoCommand(client, { info: { path: sourcePath } }, null);
    const totalBytes = Math.max(0, fileInfo?.size ?? 0);
    if (totalBytes === 0) {
        throwIfAborted(signal);
        await electron.writeLocalFileChunk({ path: localPath, data64: "", offset: 0, truncate: true });
        onProgress?.(0);
        return;
    }
    for (let offset = 0; offset < totalBytes; offset += chunkSize) {
        throwIfAborted(signal);
        const size = Math.min(chunkSize, totalBytes - offset);
        const fileData = await rpc.FileReadCommand(
            client,
            {
                info: { path: sourcePath },
                at: { offset, size },
            },
            null
        );
        const data64 = fileData?.data64 ?? "";
        const writtenBytes = base64ToArray(data64).length;
        if (writtenBytes === 0 && size > 0) {
            throw new Error(`empty file chunk at offset ${offset}`);
        }
        await electron.writeLocalFileChunk({
            path: localPath,
            data64,
            offset,
            truncate: offset === 0,
        });
        throwIfAborted(signal);
        onProgress?.(Math.min(totalBytes, offset + writtenBytes));
    }
}

export class FileTransferModel {
    static instance: FileTransferModel = null;

    transfersAtom = atom<FileTransferEntry[]>([]);
    abortControllers = new Map<string, AbortController>();
    retryHandlers = new Map<string, () => void>();

    static getInstance(): FileTransferModel {
        if (FileTransferModel.instance == null) {
            FileTransferModel.instance = new FileTransferModel();
        }
        return FileTransferModel.instance;
    }

    hasRunningTransfers(tabId?: string): boolean {
        const current = globalStore.get(this.transfersAtom);
        return current.some(
            (transfer) => transfer.status === "running" && (!tabId || !transfer.tabId || transfer.tabId === tabId)
        );
    }

    private notifyMainProcessTransfers() {
        if (typeof window === "undefined") {
            return;
        }
        const api = (window as unknown as { api?: ElectronApi }).api;
        if (!api?.syncActiveTransfers) {
            return;
        }
        const running = globalStore.get(this.transfersAtom).filter((t) => t.status === "running");
        const localDownloadPaths = running
            .filter((t) => t.direction === "download" && Boolean(t.destinationPath))
            .map((t) => t.destinationPath);
        const tabDownloadPaths: Record<string, string[]> = {};
        for (const item of running) {
            if (item.direction === "download" && item.destinationPath && item.tabId) {
                if (!tabDownloadPaths[item.tabId]) {
                    tabDownloadPaths[item.tabId] = [];
                }
                tabDownloadPaths[item.tabId].push(item.destinationPath);
            }
        }
        api.syncActiveTransfers({
            count: running.length,
            localDownloadPaths,
            tabDownloadPaths,
        });
    }

    cancelAllTransfers() {
        const current = globalStore.get(this.transfersAtom);
        for (const transfer of current) {
            if (transfer.status === "running") {
                this.cancelTransfer(transfer.id);
            }
        }
        this.notifyMainProcessTransfers();
    }

    cancelTransfersForTab(tabId: string) {
        if (!tabId) {
            return;
        }
        const current = globalStore.get(this.transfersAtom);
        for (const transfer of current) {
            if (transfer.status === "running" && (!transfer.tabId || transfer.tabId === tabId)) {
                this.cancelTransfer(transfer.id);
            }
        }
        this.notifyMainProcessTransfers();
    }

    canRetry(id: string): boolean {
        return this.retryHandlers.has(id);
    }

    retryTransfer(id: string) {
        const fn = this.retryHandlers.get(id);
        if (!fn) {
            return;
        }
        this.removeTransfer(id);
        fn();
    }

    setTransfer(id: string, updater: (transfer: FileTransferEntry) => FileTransferEntry) {
        globalStore.set(this.transfersAtom, (current) =>
            current.map((transfer) => (transfer.id === id ? updater(transfer) : transfer))
        );
        this.notifyMainProcessTransfers();
    }

    addTransfer(transfer: FileTransferEntry) {
        globalStore.set(this.transfersAtom, (current) => [transfer, ...current]);
        this.notifyMainProcessTransfers();
    }

    removeTransfer(id: string) {
        this.abortControllers.delete(id);
        this.retryHandlers.delete(id);
        globalStore.set(this.transfersAtom, (current) => current.filter((t) => t.id !== id));
        this.notifyMainProcessTransfers();
    }

    markTransferDone(id: string) {
        this.abortControllers.delete(id);
        this.retryHandlers.delete(id);
        this.setTransfer(id, (transfer) => ({
            ...applyTransferProgress(transfer, transfer.totalBytes),
            status: "done",
            percent: 100,
            clearAt: Date.now() + TransferClearDelayMs,
        }));
    }

    markTransferError(id: string, error: unknown, status: FileTransferStatus = "error") {
        this.abortControllers.delete(id);
        if (status === "cancelled") {
            this.retryHandlers.delete(id);
        }
        this.setTransfer(id, (transfer) => ({
            ...transfer,
            status,
            error: error instanceof Error ? error.message : `${error}`,
            updatedAt: Date.now(),
            clearAt: status === "cancelled" ? Date.now() + TransferClearDelayMs : 0,
        }));
    }

    updateTransferProgress(id: string, transferredBytes: number, finalName?: string, finalDestinationPath?: string) {
        this.setTransfer(id, (transfer) => ({
            ...applyTransferProgress(transfer, transferredBytes),
            ...(finalName ? { fileName: finalName } : {}),
            ...(finalDestinationPath ? { destinationPath: finalDestinationPath } : {}),
        }));
    }

    cancelTransfer(id: string) {
        this.abortControllers.get(id)?.abort();
        this.markTransferError(id, new DOMException("Transfer cancelled", "AbortError"), "cancelled");
    }

    clearExpiredTransfers(now = Date.now()) {
        globalStore.set(this.transfersAtom, (current) =>
            current.filter((transfer) => transfer.clearAt === 0 || transfer.clearAt > now)
        );
        this.notifyMainProcessTransfers();
    }

    async startUploadFile(opts: StartUploadOpts): Promise<string> {
        const {
            tabId,
            rpc,
            file,
            destinationDir,
            formatRemotePath,
            onDuplicate,
            onComplete,
            onError,
        } = opts;
        const initialDestinationPath = joinRemotePath(destinationDir, file.name);
        const transfer = makeTransferEntry({
            tabId,
            direction: "upload",
            fileName: file.name,
            sourcePath: file.name,
            destinationPath: initialDestinationPath,
            totalBytes: file.size,
        });
        const controller = new AbortController();
        this.abortControllers.set(transfer.id, controller);
        this.retryHandlers.set(transfer.id, () => {
            void this.startUploadFile(opts);
        });
        this.addTransfer(transfer);
        uploadStagedFileWithProtection({
            client: TabRpcClient,
            rpc,
            file,
            destinationDir,
            formatRemotePath,
            onDuplicate,
            signal: controller.signal,
            onProgress: (bytes, finalName, finalDestPath) =>
                this.updateTransferProgress(transfer.id, bytes, finalName, finalDestPath),
        })
            .then((result) => {
                if (result == null) {
                    this.removeTransfer(transfer.id);
                    return;
                }
                this.updateTransferProgress(transfer.id, file.size, result.fileName, result.destinationPath);
                this.markTransferDone(transfer.id);
                onComplete?.(result);
            })
            .catch((error) => {
                if (isAbortError(error)) {
                    this.markTransferError(transfer.id, error, "cancelled");
                    return;
                }
                this.markTransferError(transfer.id, error);
                onError?.(error instanceof Error ? error : new Error(`${error}`));
            });
        return transfer.id;
    }

    async startDownloadFile(opts: StartDownloadOpts): Promise<string> {
        const {
            tabId,
            rpc,
            electron,
            sourcePath,
            fileInfo,
            localPathOverride,
            onComplete,
            onError,
        } = opts;
        const fileName = fileInfo?.name ?? sourcePath.split("/").pop() ?? "download";
        const localPath = localPathOverride || (await electron.showSaveFileDialog(fileName));
        if (localPath == null || localPath === "") {
            return null;
        }
        const transfer = makeTransferEntry({
            tabId,
            direction: "download",
            fileName,
            sourcePath,
            destinationPath: localPath,
            totalBytes: fileInfo?.size ?? 0,
        });
        const controller = new AbortController();
        this.abortControllers.set(transfer.id, controller);
        this.retryHandlers.set(transfer.id, () => {
            void this.startDownloadFile({ ...opts, localPathOverride: localPath });
        });
        this.addTransfer(transfer);
        downloadFileChunks({
            client: TabRpcClient,
            rpc,
            electron,
            sourcePath,
            localPath,
            signal: controller.signal,
            onProgress: (bytes) => this.updateTransferProgress(transfer.id, bytes),
        })
            .then(() => {
                this.markTransferDone(transfer.id);
                onComplete?.();
            })
            .catch((error) => {
                electron.deleteLocalPath(localPath).catch(() => {});
                if (isAbortError(error)) {
                    this.markTransferError(transfer.id, error, "cancelled");
                    return;
                }
                this.markTransferError(transfer.id, error);
                onError?.(error instanceof Error ? error : new Error(`${error}`));
            });
        return transfer.id;
    }
}
