// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atoms, globalStore, initGlobal } from "@/app/store/global";
import { stringToBase64 } from "@/util/util";
import { atom } from "jotai";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
    formatJsonSyntaxError,
    localizeBackendConfigError,
    TermoveConfigViewModel,
} from "./waveconfig-model";

function setTestUiLanguage(lang: "en" | "zh") {
    const prev = globalStore.get(atoms.fullConfigAtom) ?? ({ settings: {} } as FullConfigType);
    globalStore.set(atoms.fullConfigAtom, {
        ...prev,
        settings: {
            ...(prev.settings ?? {}),
            "app:language": lang,
        },
    });
}

describe("waveconfig bilingual raw JSON syntax validation", () => {
    beforeAll(() => {
        if (!atoms) {
            initGlobal({
                clientId: "test-client",
                windowId: "test-window",
                platform: "win32",
                environment: "renderer",
            });
        }
    });

    afterEach(() => {
        setTestUiLanguage("en");
    });

    it("formats extra trailing closing brace in connections.json with pure Chinese and pure English without mixing", () => {
        const rawJsonWithExtraBrace = [
            "{",
            '  "QA-Mac": {',
            '    "ssh:hostname": "192.168.1.10",',
            '    "ssh:user": "qa"',
            "  }",
            "}",
            "}",
        ].join("\n");

        let caught: unknown;
        try {
            JSON.parse(rawJsonWithExtraBrace);
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeDefined();

        const formatted = formatJsonSyntaxError(rawJsonWithExtraBrace, caught);
        expect(formatted.zh).toContain("JSON 格式无效");
        expect(formatted.zh).toContain("右花括号“}”");
        expect(formatted.zh).toContain("第 7 行");
        expect(formatted.zh).toContain("第 1 列");
        // Zero English prose words (like Unexpected, character, position, line, column) in Chinese message
        expect(formatted.zh.replace(/JSON/g, "")).not.toMatch(/[A-Za-z]/);

        expect(formatted.en).toContain("Invalid JSON:");
        expect(formatted.en).toContain('closing brace "}"');
        expect(formatted.en).toContain("line 7, column 1");
        // Zero Chinese characters in English message
        expect(formatted.en).not.toMatch(/[\u4e00-\u9fff]/);
    });

    it("reactively switches TermoveConfigViewModel validationErrorAtom between Chinese and English without mixed language", async () => {
        const invalidConnectionsJson = '{\n  "host1": {\n    "ssh:hostname": "10.0.0.2"\n  }\n}\n}';
        const fullConfigAtom = atom<FullConfigType>({ settings: {} } as FullConfigType);
        const waveEnv: any = {
            atoms: { fullConfigAtom },
            electron: {
                getConfigDir: () => "/tmp/termove-config",
                getPlatform: () => "win32",
            },
            isWindows: () => true,
            getBlockMetaKeyAtom: () => atom("connections.json"),
            wos: {
                setObjectValue: () => {},
            },
            rpc: {
                FileInfoCommand: async () => ({ path: "/tmp/termove-config/presets.json", notfound: true }),
                FileReadCommand: async () => ({
                    info: { path: "/tmp/termove-config/connections.json", notfound: false },
                    data64: stringToBase64('{\n  "host1": {\n    "ssh:hostname": "10.0.0.2"\n  }\n}'),
                }),
                FileWriteCommand: async () => {},
                SetMetaCommand: async () => {},
            },
        };
        const model = new TermoveConfigViewModel({
            blockId: "cfg-block",
            nodeModel: { blockId: "cfg-block", isFocused: atom(true) } as any,
            tabModel: { tabId: "tab-1" } as any,
            waveEnv,
        });

        const connectionsFile = model.getConfigFiles().find((f) => f.path === "connections.json")!;
        await model.loadFile(connectionsFile);
        globalStore.set(model.fileContentAtom, invalidConnectionsJson);
        model.markAsEdited();

        setTestUiLanguage("zh");
        await model.saveFile();
        const zhErr = globalStore.get(model.validationErrorAtom)!;
        expect(zhErr).toContain("右花括号“}”");
        expect(zhErr).toContain("第 6 行，第 1 列");
        expect(zhErr.replace(/JSON/g, "")).not.toMatch(/[A-Za-z]/);

        // Switch UI back to English: error banner immediately switches to pure English!
        setTestUiLanguage("en");
        const enErr = globalStore.get(model.validationErrorAtom)!;
        expect(enErr).toContain("Invalid JSON:");
        expect(enErr).toContain("line 6, column 1");
        expect(enErr).not.toMatch(/[\u4e00-\u9fff]/);
    });

    it("formats other JSON syntax errors and Go backend config errors without leaking English into Chinese", () => {
        for (const sample of [
            '{\n  "a": 1,\n}',
            '{\n  "a" 1\n}',
            '{\n  "a": "unterminated\n}',
            '{\n  "a": 1',
        ]) {
            let err: unknown;
            try {
                JSON.parse(sample);
            } catch (e) {
                err = e;
            }
            const res = formatJsonSyntaxError(sample, err);
            expect(res.zh.replace(/JSON/g, "")).not.toMatch(/[A-Za-z]/);
            expect(res.en).not.toMatch(/[\u4e00-\u9fff]/);
        }

        const goErrZh = localizeBackendConfigError("invalid character '}' after top-level value", true);
        expect(goErrZh).toContain("右花括号“}”");
        expect(goErrZh).not.toMatch(/[A-Za-z]/);
    });
});
