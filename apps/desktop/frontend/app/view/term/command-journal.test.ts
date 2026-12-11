// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import type { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import {
    clearJournal,
    commandEnded,
    commandResult,
    commandStarted,
    readJournal,
    recordingEnabled,
    redactExcerpt,
    setRecording,
    type CommandEntry,
} from "./command-journal";

const base: CommandEntry = { id: "entry", host: "local", cwd: "", command: "sample", started: 0, output: "" };

function installMockJournalBrowserEnv() {
    const ls = new Map<string, string>();
    const stores = new Map<string, Map<string, any>>([
        ["commands", new Map()],
        ["templates", new Map()],
    ]);

    const makeRequest = <T>(compute: () => T) => {
        const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
            try {
                req.result = compute();
                req.onsuccess?.();
            } catch (err) {
                req.error = err;
                req.onerror?.();
            }
        });
        return req;
    };

    const db: any = {
        transaction: (storeName: string) => {
            const map = stores.get(storeName)!;
            const tx: any = { oncomplete: null, onabort: null, onerror: null, error: null };
            const storeObj = {
                getAll: () => makeRequest(() => [...map.values()]),
                put: (row: any) => {
                    map.set(row.id, structuredClone(row));
                },
                delete: (key: string) => {
                    map.delete(key);
                },
                clear: () => {
                    map.clear();
                },
                count: () => makeRequest(() => map.size),
                index: () => ({
                    openKeyCursor: () => {
                        const keys = [...map.values()]
                            .sort((a, b) => (a.started ?? 0) - (b.started ?? 0))
                            .map((v) => v.id);
                        let idx = 0;
                        const req: any = { result: null, onsuccess: null };
                        const step = () => {
                            if (idx < keys.length) {
                                req.result = {
                                    primaryKey: keys[idx++],
                                    continue: () => queueMicrotask(step),
                                };
                            } else {
                                req.result = null;
                            }
                            req.onsuccess?.();
                        };
                        queueMicrotask(step);
                        return req;
                    },
                }),
            };
            queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
            return {
                objectStore: () => storeObj,
                set oncomplete(fn: any) {
                    tx.oncomplete = fn;
                },
                set onabort(fn: any) {
                    tx.onabort = fn;
                },
                set onerror(fn: any) {
                    tx.onerror = fn;
                },
            };
        },
    };

    const prevLocalStorage = (globalThis as any).localStorage;
    const prevIndexedDB = (globalThis as any).indexedDB;
    const prevWindow = (globalThis as any).window;

    (globalThis as any).localStorage = {
        getItem: (k: string) => (ls.has(k) ? ls.get(k)! : null),
        setItem: (k: string, v: string) => ls.set(k, String(v)),
        removeItem: (k: string) => ls.delete(k),
    };
    (globalThis as any).indexedDB = {
        open: () => {
            const req: any = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
        },
    };
    (globalThis as any).window = new EventTarget();

    return () => {
        (globalThis as any).localStorage = prevLocalStorage;
        (globalThis as any).indexedDB = prevIndexedDB;
        (globalThis as any).window = prevWindow;
    };
}

describe("observed command results", () => {
    it("leaves a lost completion unknown", () => expect(commandResult(base)).toBe("Unknown"));
    it("retains the shell outcome without inventing a native exit code", () => {
        expect(commandResult({ ...base, outcome: "failed" })).toBe("Failed");
        expect(commandResult({ ...base, outcome: "interrupted", exit: 0 })).toBe("Interrupted");
        expect(commandResult({ ...base, exit: 130 })).toBe("Interrupted");
    });

    it("does not resurrect an in-flight command after command history is cleared", async () => {
        const restore = installMockJournalBrowserEnv();
        try {
            const fakeTerm = {
                registerMarker: () => ({ line: 0, isDisposed: false, dispose() {} }),
                buffer: {
                    active: {
                        type: "normal",
                        baseY: 0,
                        cursorY: 1,
                        getLine: (idx: number) => ({
                            translateToString: () => (idx === 0 ? "$ long-job" : "secret output"),
                        }),
                    },
                },
            } as unknown as Terminal;

            setRecording(true);
            commandStarted(fakeTerm, "long-job", "local", "/repo");
            await new Promise((r) => setTimeout(r, 15));
            expect(await readJournal<CommandEntry>("commands")).toHaveLength(1);

            await clearJournal("commands");
            expect(recordingEnabled()).toBe(false);
            expect(await readJournal<CommandEntry>("commands")).toHaveLength(0);

            // Even if the user re-enables recording before the pre-clear command exits,
            // completing that pre-clear command must not write it back into history.
            setRecording(true);
            commandEnded(fakeTerm, 0, "succeeded");
            await new Promise((r) => setTimeout(r, 15));
            expect(await readJournal<CommandEntry>("commands")).toHaveLength(0);
        } finally {
            restore();
        }
    });
});

describe("shared command excerpts", () => {
    it("removes credentials in headers, flags, URLs, private keys and assignments", () => {
        const lines = [
            "Authorization: Bearer test-token-a",
            'client --password "test-token-b with spaces"',
            "https://user:test-token-c@localhost/",
            'export MY_API_KEY="test-token-d"',
            '{"refresh_token": "test-token-f"}',
            "-----BEGIN OPENSSH PRIVATE KEY-----\ntest-token-e\n-----END OPENSSH PRIVATE KEY-----",
        ];
        const result = redactExcerpt(lines.join("\n"));
        expect(result).not.toContain("test-token");
        expect(result).toContain("localhost/");
    });
});
