// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
    dialog: {},
    ipcMain: { handle: vi.fn() },
    shell: {},
}));
vi.mock("./emain-tabview", () => ({
    getTermoveTabViewByWebContentsId: vi.fn(),
}));
vi.mock("./emain-window", () => ({
    getTermoveWindowById: vi.fn(),
}));

import { buildCodexApprovalReply, codexPermissionConfig, shouldInterruptOnPermissionChange } from "./codex-panel";

describe("Codex permission modes and approval decisions", () => {
    const sampleDir = path.resolve("/tmp/termove-workspace");

    it("maps read-only, workspace-write, and full-access modes to Codex app-server policies", () => {
        expect(codexPermissionConfig("read-only", sampleDir)).toEqual({
            approvalPolicy: "untrusted",
            sandbox: "read-only",
            sandboxPolicy: {
                type: "readOnly",
                networkAccess: false,
            },
        });

        expect(codexPermissionConfig("workspace-write", sampleDir)).toEqual({
            approvalPolicy: "on-request",
            sandbox: "workspace-write",
            sandboxPolicy: {
                type: "workspaceWrite",
                writableRoots: [sampleDir],
                networkAccess: false,
                excludeTmpdirEnvVar: false,
                excludeSlashTmp: false,
            },
        });

        expect(codexPermissionConfig("full-access", sampleDir)).toEqual({
            approvalPolicy: "never",
            sandbox: "danger-full-access",
            sandboxPolicy: {
                type: "dangerFullAccess",
            },
        });
    });

    it("builds once, session, execpolicy always, and decline decisions for command approvals", () => {
        const withRule = {
            rpcId: 7,
            method: "item/commandExecution/requestApproval",
            amendment: ["npm", "test"],
        };
        expect(buildCodexApprovalReply(withRule, "once")).toEqual({ decision: "accept" });
        expect(buildCodexApprovalReply(withRule, "session")).toEqual({ decision: "acceptForSession" });
        expect(buildCodexApprovalReply(withRule, "always")).toEqual({
            decision: {
                acceptWithExecpolicyAmendment: {
                    execpolicy_amendment: ["npm", "test"],
                },
            },
        });
        expect(buildCodexApprovalReply(withRule, "decline")).toEqual({ decision: "decline" });

        const withoutRule = {
            rpcId: 8,
            method: "item/commandExecution/requestApproval",
        };
        expect(buildCodexApprovalReply(withoutRule, "always")).toEqual({ decision: "acceptForSession" });
    });

    it("builds fileChange and permissions approval responses with turn vs session scope", () => {
        const fileReview = {
            rpcId: 9,
            method: "item/fileChange/requestApproval",
        };
        expect(buildCodexApprovalReply(fileReview, "once")).toEqual({ decision: "accept" });
        expect(buildCodexApprovalReply(fileReview, "session")).toEqual({ decision: "acceptForSession" });
        expect(buildCodexApprovalReply(fileReview, "decline")).toEqual({ decision: "decline" });

        const permReview = {
            rpcId: 10,
            method: "item/permissions/requestApproval",
            permissions: {
                network: { enabled: true },
                fileSystem: null,
            },
        };
        expect(buildCodexApprovalReply(permReview, "once")).toEqual({
            permissions: { network: { enabled: true } },
            scope: "turn",
        });
        expect(buildCodexApprovalReply(permReview, "session")).toEqual({
            permissions: { network: { enabled: true } },
            scope: "session",
        });
        expect(buildCodexApprovalReply(permReview, "decline")).toEqual({
            permissions: {},
            scope: "turn",
        });
    });

    it("interrupts an active turn whenever permissions are tightened mid-run", () => {
        expect(shouldInterruptOnPermissionChange(true, "full-access", "full-access", "read-only")).toBe(true);
        expect(shouldInterruptOnPermissionChange(true, "full-access", "full-access", "workspace-write")).toBe(true);
        expect(shouldInterruptOnPermissionChange(true, "workspace-write", "workspace-write", "read-only")).toBe(true);
        expect(shouldInterruptOnPermissionChange(true, "read-only", "full-access", "read-only")).toBe(true);

        expect(shouldInterruptOnPermissionChange(false, "full-access", "full-access", "read-only")).toBe(false);
        expect(shouldInterruptOnPermissionChange(true, "read-only", "read-only", "workspace-write")).toBe(false);
        expect(shouldInterruptOnPermissionChange(true, "read-only", "read-only", "full-access")).toBe(false);
        expect(shouldInterruptOnPermissionChange(true, "full-access", "full-access", "full-access")).toBe(false);
    });
});
