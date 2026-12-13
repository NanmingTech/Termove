// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import {
    formatGitRpcError,
    isMissingGitRpcCommand,
    makeGitReviewPrompt,
    makeGitRpcRoute,
    normalizeGitProjectCwd,
} from "./git-model";

const settings = vi.hoisted(() => ({ chinese: false }));
vi.mock("@/app/store/ui-language", () => ({
    uiText: (english: string, chinese: string) => (settings.chinese ? chinese : english),
}));

describe("makeGitRpcRoute", () => {
    it("uses an empty route for local and a connection route for remote hosts", () => {
        expect(makeGitRpcRoute("local")).toBe("");
        expect(makeGitRpcRoute("")).toBe("");
        expect(makeGitRpcRoute("ssh:prod")).toBe("conn:ssh:prod");
    });
});

describe("normalizeGitProjectCwd", () => {
    it("keeps explicit paths and falls back to home for blank input", () => {
        expect(normalizeGitProjectCwd(" /repo/app ")).toBe("/repo/app");
        expect(normalizeGitProjectCwd(" ")).toBe("~");
        expect(normalizeGitProjectCwd(null)).toBe("~");
    });
});

describe("formatGitRpcError", () => {
    it("turns missing git rpc commands into a remote helper hint", () => {
        const message = 'Error: command "gitreviewdiff" not found';

        expect(isMissingGitRpcCommand(message)).toBe(true);
        expect(formatGitRpcError(message, "ssh:prod")).toContain("Remote helper on ssh:prod needs to be updated");
    });
});

describe("makeGitReviewPrompt", () => {
    it("includes the target base and project", () => {
        const prompt = makeGitReviewPrompt("origin/main", "/repo/app");

        expect(prompt).toContain("origin/main");
        expect(prompt).toContain("/repo/app");
        expect(prompt).toContain("correctness bugs");
        settings.chinese = true;
        try {
            expect(makeGitReviewPrompt("main", "/repo")).toContain("请审阅");
            expect(formatGitRpcError("error", "local")).toContain("请检查目录");
        } finally {
            settings.chinese = false;
        }
    });
});
