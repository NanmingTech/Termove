// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { base64ToArrayBuffer, base64ToString, stringToBase64 } from "@/util/util";
import { atom } from "jotai";
import { describe, expect, it } from "vitest";
import { PreviewModel } from "./preview-model";

async function sha256Hex(b64: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", base64ToArrayBuffer(b64));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function createFakeHostAndPreviewModel(initialFiles: Record<string, string>, connName = "") {
    const disk = new Map<string, string>(Object.entries(initialFiles));
    const blockId = "preview-block-1";
    const initialPath = Object.keys(initialFiles)[0] ?? "/tmp/notes.txt";
    const blockAtom = atom<Block>({
        oid: blockId,
        otype: "block",
        version: 1,
        meta: {
            view: "preview",
            file: initialPath,
            ...(connName ? { connection: connName } : {}),
        },
    });
    const connStatusAtom = atom<ConnStatus>({
        status: "connected",
        connected: true,
        connection: connName || "local",
        hasconnected: true,
        activeconnnum: 1,
        error: "",
        wshenabled: false,
        connhealthstatus: "good",
    });

    const normalizeKey = (uri: string) => {
        if (connName && uri.startsWith(`wsh://${connName}/`)) {
            const rest = uri.slice(`wsh://${connName}/`.length);
            return rest.startsWith("/") ? rest : `/${rest}`;
        }
        return uri;
    };

    const rtInfoStore = new Map<string, Record<string, any>>();

    const waveEnv: any = {
        getSettingsKeyAtom: () => atom(undefined),
        getConnStatusAtom: () => connStatusAtom,
        wos: {
            getTermoveObjectAtom: () => blockAtom,
        },
        services: {
            object: {
                UpdateObjectMeta: async (_oref: string, updateMeta: Record<string, any>) => {
                    const prev = globalStore.get(blockAtom);
                    globalStore.set(blockAtom, {
                        ...prev,
                        meta: {
                            ...prev.meta,
                            ...updateMeta,
                        },
                    });
                },
            },
        },
        rpc: {
            ConnEnsureCommand: async () => {},
            SetConfigCommand: async () => {},
            SetMetaCommand: async () => {},
            GetRTInfoCommand: async (_client: unknown, data: CommandGetRTInfoData) => {
                return rtInfoStore.get(data.oref) ?? {};
            },
            SetRTInfoCommand: async (_client: unknown, data: CommandSetRTInfoData) => {
                const prev = rtInfoStore.get(data.oref) ?? {};
                rtInfoStore.set(data.oref, { ...prev, ...data.data });
            },
            FileInfoCommand: async (_client: unknown, data: FileData) => {
                const key = normalizeKey(data.info.path);
                if (!disk.has(key)) {
                    return {
                        path: key,
                        dir: key.slice(0, key.lastIndexOf("/")) || "/",
                        name: key.split("/").pop() ?? "file",
                        notfound: true,
                        size: 0,
                        mimetype: "text/plain",
                        readonly: false,
                    };
                }
                const text = disk.get(key)!;
                return {
                    path: key,
                    dir: key.slice(0, key.lastIndexOf("/")) || "/",
                    name: key.split("/").pop() ?? "file",
                    notfound: false,
                    size: text.length,
                    mimetype: "text/plain",
                    readonly: false,
                };
            },
            FileReadCommand: async (_client: unknown, data: FileData) => {
                const key = normalizeKey(data.info.path);
                if (!disk.has(key)) {
                    return {
                        info: { path: key, notfound: true },
                        data64: "",
                    };
                }
                return {
                    info: { path: key, notfound: false },
                    data64: stringToBase64(disk.get(key)!),
                };
            },
            FileWriteCommand: async (_client: unknown, data: FileData) => {
                const key = normalizeKey(data.info.path);
                const expected = data.info?.opts?.expectedsha256;
                if (expected) {
                    if (expected === "absent") {
                        if (disk.has(key)) {
                            throw new Error("file changed since editing began");
                        }
                    } else {
                        if (!disk.has(key)) {
                            throw new Error("file changed since editing began");
                        }
                        const curSha = await sha256Hex(stringToBase64(disk.get(key)!));
                        if (curSha !== expected) {
                            throw new Error("file changed since editing began");
                        }
                    }
                }
                disk.set(key, base64ToString(data.data64 ?? ""));
            },
        },
    };

    const nodeModel: any = {
        blockId,
        isFocused: atom(true),
    };
    const tabModel: any = {
        tabId: "tab-1",
    };

    const makeModel = () => new PreviewModel({ blockId, nodeModel, tabModel, waveEnv });
    const model = makeModel();
    return { model, makeModel, rtInfoStore, disk, initialPath };
}

describe("PreviewModel consecutive saves and host conflict detection", () => {
    it("allows consecutive saves without false conflicts when no external modification occurred", async () => {
        const { model, disk, initialPath } = createFakeHostAndPreviewModel(
            { "/Users/qa/notes.txt": "version-A" },
            "QA-Mac"
        );

        expect(await globalStore.get(model.fileContent)).toBe("version-A");

        globalStore.set(model.newFileContent, "version-B");
        await model.handleFileSave();
        expect(globalStore.get(model.errorMsgAtom)).toBeNull();
        expect(disk.get(initialPath)).toBe("version-B");
        expect(globalStore.get(model.newFileContent)).toBeNull();

        globalStore.set(model.newFileContent, "version-B2");
        await model.handleFileSave();
        expect(globalStore.get(model.errorMsgAtom)).toBeNull();
        expect(disk.get(initialPath)).toBe("version-B2");
        expect(globalStore.get(model.newFileContent)).toBeNull();

        globalStore.set(model.newFileContent, "version-B3");
        await model.handleFileSave();
        expect(globalStore.get(model.errorMsgAtom)).toBeNull();
        expect(disk.get(initialPath)).toBe("version-B3");
    });

    it("detects conflict and preserves host file when host reverts B back to initial A after first save", async () => {
        const { model, disk, initialPath } = createFakeHostAndPreviewModel(
            { "/Users/qa/notes.txt": "initial-A" },
            "QA-Mac"
        );

        expect(await globalStore.get(model.fileContent)).toBe("initial-A");

        globalStore.set(model.newFileContent, "saved-B");
        await model.handleFileSave();
        expect(disk.get(initialPath)).toBe("saved-B");
        expect(globalStore.get(model.errorMsgAtom)).toBeNull();

        // Host externally reverts file back to initial-A!
        disk.set(initialPath, "initial-A");

        globalStore.set(model.newFileContent, "next-D");
        await model.handleFileSave();

        const err = globalStore.get(model.errorMsgAtom);
        expect(err).not.toBeNull();
        expect(err?.buttons).toHaveLength(3);
        expect(disk.get(initialPath)).toBe("initial-A");
    });

    it("detects conflict when host writes C after first save, and supports Reload Host Version / Confirm Overwrite / Save Recovery Copy", async () => {
        const { model, disk, initialPath } = createFakeHostAndPreviewModel(
            { "/Users/qa/notes.txt": "initial-A" },
            "QA-Mac"
        );

        await globalStore.get(model.fileContent);

        globalStore.set(model.newFileContent, "saved-B");
        await model.handleFileSave();
        expect(disk.get(initialPath)).toBe("saved-B");

        // Host writes C
        disk.set(initialPath, "external-C");

        globalStore.set(model.newFileContent, "draft-D");
        await model.handleFileSave();

        const conflictErr = globalStore.get(model.errorMsgAtom);
        expect(conflictErr).not.toBeNull();
        expect(conflictErr?.buttons).toHaveLength(3);
        expect(disk.get(initialPath)).toBe("external-C");

        // Test Reload Host Version -> loads external-C and allows a subsequent clean save!
        await model.handleFileRevert(true);
        globalStore.set(model.errorMsgAtom, null);
        expect(await globalStore.get(model.fileContent)).toBe("external-C");

        globalStore.set(model.newFileContent, "after-reload-E");
        await model.handleFileSave();
        expect(globalStore.get(model.errorMsgAtom)).toBeNull();
        expect(disk.get(initialPath)).toBe("after-reload-E");
    });

    it("recovers unsaved remote draft across renderer crash and allows continuing edits and saving", async () => {
        const { model, makeModel, rtInfoStore, disk, initialPath } = createFakeHostAndPreviewModel(
            { "/Users/qa/notes.txt": "host-v1" },
            "termove-session-relay1"
        );

        expect(await globalStore.get(model.fileContent)).toBe("host-v1");
        globalStore.set(model.newFileContent, "UNSAVED-DRAFT-1");

        // Simulate renderer crash: brand-new PreviewModel instance reading only from wavesrv RTInfo + remote FS
        const recovered = makeModel();
        expect(await globalStore.get(recovered.fileContent)).toBe("UNSAVED-DRAFT-1");
        expect(recovered.hasUnsavedEdits()).toBe(true);

        globalStore.set(recovered.newFileContent, "UNSAVED-DRAFT-1-CONTINUED");
        await recovered.handleFileSave();
        expect(globalStore.get(recovered.errorMsgAtom)).toBeNull();
        expect(disk.get(initialPath)).toBe("UNSAVED-DRAFT-1-CONTINUED");
        expect(recovered.hasUnsavedEdits()).toBe(false);
        expect(rtInfoStore.get("block:preview-block-1")?.["preview:drafthas"]).toBe(false);
    });

    it("preserves pre-crash baseline after renderer crash so external host modifications prompt conflict instead of silent overwrite", async () => {
        const { model, makeModel, disk, initialPath } = createFakeHostAndPreviewModel(
            { "/Users/qa/notes.txt": "host-v1" },
            "termove-session-relay1"
        );

        expect(await globalStore.get(model.fileContent)).toBe("host-v1");
        globalStore.set(model.newFileContent, "UNSAVED-BEFORE-CRASH");

        // External host edit happens while renderer crashes and recovers
        disk.set(initialPath, "HOST-MODIFIED-EXTERNALLY");

        const recovered = makeModel();
        expect(await globalStore.get(recovered.fileContent)).toBe("UNSAVED-BEFORE-CRASH");
        expect(recovered.hasUnsavedEdits()).toBe(true);

        await recovered.handleFileSave();
        const conflictErr = globalStore.get(recovered.errorMsgAtom);
        expect(conflictErr).not.toBeNull();
        expect(conflictErr?.buttons).toHaveLength(3);
        expect(disk.get(initialPath)).toBe("HOST-MODIFIED-EXTERNALLY");
    });
});
