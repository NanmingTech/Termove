// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
    app: {
        getLocale: () => "zh-CN",
    },
    net: {},
}));

import { translateBackendConnError } from "@/app/block/connstatusoverlay";
import { bumpFilesRefreshVersion, filesRefreshVersionAtom } from "@/app/store/files-refresh";
import { globalStore } from "@/app/store/jotaiStore";
import { formatWorkspaceDisplayName } from "@/app/tab/workspaceswitcher";
import {
    emainText,
    formatEmainWorkspaceName,
    isEmainChinese,
    setEmainAppLanguage,
    setEmainAppLanguageFromConfig,
} from "../../../../emain/emain-i18n";
import { formatEndpointSummary, parseListInput, tryExtractUserHostPort } from "./connectionsvisual";
import { validateConnectionsJson } from "./waveconfig-model";

describe("2026-12-14-02 desktop patrol helpers", () => {
    it("validates connections.json entries and preserves schema constraints", () => {
        expect(
            validateConnectionsJson({
                "prod-web": {
                    "ssh:hostname": "10.0.1.25",
                    "ssh:user": "ubuntu",
                    "ssh:port": "2222",
                    "ssh:identityfile": ["~/.ssh/id_ed25519"],
                    "ssh:proxyjump": ["bastion@10.0.0.1"],
                    "conn:wshenabled": true,
                },
            })
        ).toEqual({ success: true });

        expect(validateConnectionsJson({ "   ": { "ssh:hostname": "10.0.0.1" } })).toHaveProperty("error");
        expect(validateConnectionsJson({ bad: ["not-an-object"] })).toHaveProperty("error");
        expect(validateConnectionsJson({ badPortType: { "ssh:port": 22 } })).toHaveProperty("error");
        expect(validateConnectionsJson({ badPortRange: { "ssh:port": "70000" } })).toHaveProperty("error");
        expect(
            validateConnectionsJson({
                badIdentity: { "ssh:identityfile": "~/.ssh/id_ed25519" },
            })
        ).toHaveProperty("error");
        expect(
            validateConnectionsJson({
                badProxyJump: { "ssh:proxyjump": [123] },
            })
        ).toHaveProperty("error");
    });

    it("parses and formats SSH visual connection helpers", () => {
        expect(parseListInput("~/.ssh/id_ed25519,\n ~/.ssh/work_key , ")).toEqual([
            "~/.ssh/id_ed25519",
            "~/.ssh/work_key",
        ]);
        expect(tryExtractUserHostPort("deploy@192.168.1.20:2222")).toEqual({
            user: "deploy",
            host: "192.168.1.20",
            port: "2222",
        });
        expect(tryExtractUserHostPort("ubuntu@[2001:db8::1]:2200")).toEqual({
            user: "ubuntu",
            host: "2001:db8::1",
            port: "2200",
        });
        expect(tryExtractUserHostPort("wsl://Ubuntu")).toEqual({});
        expect(
            formatEndpointSummary("prod-api", {
                "ssh:hostname": "10.0.2.8",
                "ssh:user": "root",
                "ssh:port": "2222",
            })
        ).toBe("root@10.0.2.8:2222");
    });

    it("formats workspace display names cleanly in Chinese and English", () => {
        expect(formatWorkspaceDisplayName("Starter workspace", true)).toBe("默认工作区");
        expect(formatWorkspaceDisplayName("Starter workspace", false)).toBe("Starter workspace");
        expect(formatWorkspaceDisplayName("New Workspace (a1b2c)", true)).toBe("新建工作区 (a1b2c)");
        expect(formatWorkspaceDisplayName("New Workspace (a1b2c)", false)).toBe("New Workspace (a1b2c)");
        expect(formatWorkspaceDisplayName("生产巡检", true)).toBe("生产巡检");
        expect(formatWorkspaceDisplayName("", true)).toBe("临时工作区");
        expect(formatWorkspaceDisplayName("", false)).toBe("Unsaved workspace");
    });

    it("translates Go backend SSH connection and validation errors in Chinese mode", () => {
        const rawErr =
            'Connecting to bad@example.invalid:22, Error: [dial-error:dns] dial tcp: lookup example.invalid: no such host';
        const zhErr = translateBackendConnError(rawErr, true);
        expect(zhErr).toContain("连接 bad@example.invalid:22 失败");
        expect(zhErr).toContain("【域名解析失败】");
        expect(zhErr).toContain("无法解析主机域名 example.invalid");
        expect(translateBackendConnError(rawErr, false)).toBe(rawErr);

        const formatErr = "error parsing connection name: invalid format of user@host argument";
        expect(translateBackendConnError(formatErr, true)).toContain("连接地址格式无效");
    });

    it("synchronizes Electron main process i18n language and workspace titles", () => {
        setEmainAppLanguage("zh");
        expect(isEmainChinese()).toBe(true);
        expect(emainText("Workspace", "工作区")).toBe("工作区");
        expect(formatEmainWorkspaceName("Starter workspace", true)).toBe("默认工作区");

        setEmainAppLanguageFromConfig({ settings: { "app:language": "en" } } as FullConfigType);
        expect(isEmainChinese()).toBe(false);
        expect(emainText("Workspace", "工作区")).toBe("Workspace");
    });

    it("increments filesRefreshVersionAtom immediately when files are saved", () => {
        const before = globalStore.get(filesRefreshVersionAtom);
        bumpFilesRefreshVersion();
        expect(globalStore.get(filesRefreshVersionAtom)).toBe(before + 1);
    });
});
