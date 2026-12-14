// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { base64ToString } from "@/util/util";
import { describe, expect, it, vi } from "vitest";
import {
    findTargetTerminalBlockId,
    quotePathForTerminal,
    sendPathToTerminalBlock,
    SuggestNonCollidingFileName,
    toNativeRemotePath,
} from "./preview-path-utils";

describe("preview cross-device path utilities", () => {
    it("formats remote Windows and POSIX paths cleanly without wsh:// prefixes", () => {
        expect(toNativeRemotePath("C:/Users/Alienware/photo.png", "windows", "C:/Users/Alienware")).toBe(
            "C:\\Users\\Alienware\\photo.png"
        );
        expect(toNativeRemotePath("/D:/Builds/out.zip", "windows")).toBe("D:\\Builds\\out.zip");
        expect(toNativeRemotePath("~/Desktop/screen.png", "windows", "C:/Users/Alienware")).toBe(
            "C:\\Users\\Alienware\\Desktop\\screen.png"
        );
        expect(toNativeRemotePath("C:/", "windows")).toBe("C:\\");
        expect(toNativeRemotePath("~/repo/README.md", "posix", "/Users/zhonghua")).toBe(
            "/Users/zhonghua/repo/README.md"
        );
    });

    it("quotes paths safely for Windows and POSIX terminals without adding a newline", () => {
        expect(quotePathForTerminal("C:\\Users\\Alienware\\photo.png", "windows")).toBe(
            "C:\\Users\\Alienware\\photo.png "
        );
        expect(quotePathForTerminal("C:\\Users\\My Name\\screen'1.png", "windows")).toBe(
            "'C:\\Users\\My Name\\screen''1.png' "
        );
        expect(quotePathForTerminal("/Users/zhonghua/my screen's.png", "posix")).toBe(
            "'/Users/zhonghua/my screen'\\''s.png' "
        );
    });

    it("suggests non-colliding upload file names", () => {
        const existing = new Set(["shot.png", "shot (1).png"]);
        expect(SuggestNonCollidingFileName("shot.png", existing)).toBe("shot (2).png");
        expect(SuggestNonCollidingFileName("fresh.png", existing)).toBe("fresh.png");
    });

    it("prefers terminal blocks matching the active remote connection and sends quoted input", async () => {
        const blocks: Record<string, Block> = {
            b1: { otype: "block", oid: "b1", version: 1, meta: { view: "preview", connection: "macmini" } },
            b2: { otype: "block", oid: "b2", version: 1, meta: { view: "term", connection: "" } },
            b3: { otype: "block", oid: "b3", version: 1, meta: { view: "term", connection: "macmini" } },
        };
        expect(findTargetTerminalBlockId(["b1", "b2", "b3"], (id) => blocks[id], "macmini", "b2")).toBe("b3");
        expect(findTargetTerminalBlockId(["b1", "b2"], (id) => blocks[id], "macmini", "b2")).toBe("b2");

        const ControllerInputCommand = vi.fn().mockResolvedValue(undefined);
        const native = await sendPathToTerminalBlock(
            { ControllerInputCommand },
            null,
            "b3",
            "~/uploads/bug shot.png",
            "posix",
            "/Users/zhonghua"
        );
        expect(native).toBe("/Users/zhonghua/uploads/bug shot.png");
        expect(ControllerInputCommand).toHaveBeenCalledTimes(1);
        expect(base64ToString(ControllerInputCommand.mock.calls[0][1].inputdata64)).toBe(
            "'/Users/zhonghua/uploads/bug shot.png' "
        );
    });
});
