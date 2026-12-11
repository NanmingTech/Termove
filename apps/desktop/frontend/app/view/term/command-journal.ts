// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import type { IMarker, Terminal } from "@xterm/xterm";

export type CommandEntry = {
    id: string;
    command: string;
    host: string;
    cwd: string;
    started: number;
    ended?: number;
    exit?: number;
    outcome?: string;
    output: string;
};
export type CommandTemplate = { id: string; label: string; command: string };
const recordingPreference = "termove.record-command-history";
const active = new WeakMap<Terminal, { entry: CommandEntry; marker?: IMarker; generation: string; epoch: number }>();
const deletedCommandIds = new Set<string>();
let commandsClearEpoch = 0;
let database: Promise<IDBDatabase>;

export function recordingEnabled() {
    return !!localStorage.getItem(recordingPreference);
}
export function setRecording(enabled: boolean) {
    if (enabled) localStorage.setItem(recordingPreference, crypto.randomUUID());
    else localStorage.removeItem(recordingPreference);
}

function openJournal() {
    if (!database)
        database = new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open("termove-command-journal", 1);
            request.onupgradeneeded = () => {
                request.result.createObjectStore("commands", { keyPath: "id" }).createIndex("started", "started");
                request.result.createObjectStore("templates", { keyPath: "id" });
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        }).catch((error) => {
            database = null;
            throw error;
        });
    return database;
}

export async function readJournal<T>(name: "commands" | "templates"): Promise<T[]> {
    const db = await openJournal();
    return new Promise((resolve, reject) => {
        const req = db.transaction(name).objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export async function writeJournal(name: "commands" | "templates", row: CommandEntry | CommandTemplate | string) {
    if (typeof row === "string" && name === "commands") {
        deletedCommandIds.add(row);
        if (deletedCommandIds.size > 512) {
            deletedCommandIds.delete(deletedCommandIds.values().next().value);
        }
    }
    const db = await openJournal();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(name, "readwrite");
        const store = tx.objectStore(name);
        if (typeof row === "string") store.delete(row);
        else {
            store.put(row);
            if (name === "commands") {
                const count = store.count();
                count.onsuccess = () => {
                    let extra = count.result - 300;
                    if (extra <= 0) return;
                    const cursor = store.index("started").openKeyCursor();
                    cursor.onsuccess = () => {
                        const item = cursor.result;
                        if (!item || extra-- <= 0) return;
                        store.delete(item.primaryKey);
                        item.continue();
                    };
                };
            }
        }
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error);
    });
    window.dispatchEvent(new Event("termove-command-journal-change"));
}

async function persistCommandEntry(entry: CommandEntry, expectedEpoch: number) {
    if (expectedEpoch !== commandsClearEpoch || deletedCommandIds.has(entry.id)) {
        return;
    }
    const db = await openJournal();
    if (expectedEpoch !== commandsClearEpoch || deletedCommandIds.has(entry.id)) {
        return;
    }
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("commands", "readwrite");
        const store = tx.objectStore("commands");
        store.put(entry);
        const count = store.count();
        count.onsuccess = () => {
            let extra = count.result - 300;
            if (extra <= 0) return;
            const cursor = store.index("started").openKeyCursor();
            cursor.onsuccess = () => {
                const item = cursor.result;
                if (!item || extra-- <= 0) return;
                store.delete(item.primaryKey);
                item.continue();
            };
        };
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error);
    });
    window.dispatchEvent(new Event("termove-command-journal-change"));
}

export function commandStarted(term: Terminal, command: string, host: string, cwd: string) {
    active.get(term)?.marker?.dispose();
    active.delete(term);
    const generation = localStorage.getItem(recordingPreference);
    if (!generation || !command) return;
    const epoch = commandsClearEpoch;
    const entry = {
        id: crypto.randomUUID(),
        command,
        host: host || "local",
        cwd: cwd || "",
        started: Date.now(),
        output: "",
    };
    active.set(term, { entry, marker: term.registerMarker(0), generation, epoch });
    void persistCommandEntry(entry, epoch).catch(reportFailure);
}

function reportFailure() {
    window.dispatchEvent(new Event("termove-command-journal-error"));
}

export function commandEnded(term: Terminal, exit?: number, outcome?: string) {
    const current = active.get(term);
    if (!current) return;
    active.delete(term);
    const { entry, marker } = current;
    const activeGeneration = localStorage.getItem(recordingPreference);
    if (
        activeGeneration &&
        current.generation === activeGeneration &&
        current.epoch === commandsClearEpoch &&
        !deletedCommandIds.has(entry.id)
    ) {
        const buffer = term.buffer.active;
        const end = buffer.baseY + buffer.cursorY;
        const lines: string[] = [];
        if (buffer.type === "normal" && marker && !marker.isDisposed) {
            const start = Math.max(marker.line, end - 120);
            if (start > marker.line) lines.push("[earlier output omitted]");
            for (let i = start; i <= end; i++) lines.push(buffer.getLine(i)?.translateToString(true) || "");
        }
        entry.output = lines.join("\n").trimEnd().slice(-16000);
        entry.ended = Date.now();
        if (Number.isInteger(exit)) entry.exit = exit;
        if (["succeeded", "failed", "interrupted"].includes(outcome)) entry.outcome = outcome;
        void persistCommandEntry(entry, current.epoch).catch(reportFailure);
    }
    marker?.dispose();
}

export function commandResult(entry: CommandEntry) {
    if (entry.outcome === "interrupted") return "Interrupted";
    if (entry.exit == null && entry.outcome === "succeeded") return "Succeeded";
    if (entry.exit == null && entry.outcome === "failed") return "Failed";
    if (entry.exit == null) return "Unknown";
    if (entry.exit === 130 || entry.exit === -1073741510) return "Interrupted";
    return entry.exit === 0 ? "Succeeded" : "Failed";
}

export async function clearJournal(store: "templates" | "commands") {
    if (store === "commands") {
        commandsClearEpoch++;
        deletedCommandIds.clear();
        setRecording(false);
    }
    const db = await openJournal();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).clear();
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error);
    });
    window.dispatchEvent(new Event("termove-command-journal-change"));
}

export function redactExcerpt(text: string) {
    return text
        .replace(
            /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
            "[private key removed]"
        )
        .replace(/(\b(?:Bearer|Basic)\s+)[^\s]+/gi, "$1[redacted]")
        .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi, "$1[redacted]@")
        .replace(
            /(--?(?:password|passwd|token|api-key|secret|access-key)(?:=|\s+))(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
            "$1[redacted]"
        )
        .replace(
            /("(?:[\w-]*(?:api[_-]?key|token|password|secret|access[_-]?key))"\s*:\s*)"(?:\\.|[^"\\])*"/gi,
            '$1"[redacted]"'
        )
        .replace(
            /(\b(?:[\w-]*(?:api[_-]?key|token|password|secret))\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
            "$1[redacted]"
        )
        .replace(
            /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})/g,
            "[redacted]"
        );
}
