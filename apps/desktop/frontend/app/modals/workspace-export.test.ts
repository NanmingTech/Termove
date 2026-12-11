// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { ObjectService } from "@/app/store/services";
import { describe, expect, it, vi } from "vitest";
import { exportWorkspace, readDisplayPreferences } from "./workspace-export";

vi.mock("@/app/store/services", () => ({ ObjectService: { GetObjects: vi.fn() } }));

describe("workspace export", () => {
    it("keeps tab layout and display preferences without block commands, URLs or credentials", async () => {
        const getObjects = vi.mocked(ObjectService.GetObjects);
        getObjects.mockResolvedValueOnce([
            { otype: "tab", oid: "t1", name: "Build", layoutstate: "l1", blockids: ["b1", "b2"] } as Tab,
        ]);
        getObjects.mockResolvedValueOnce([
            {
                otype: "layout",
                oid: "l1",
                rootnode: {
                    flexDirection: "row",
                    children: [
                        { size: 4, data: { blockId: "b1", privateNote: "fixture-sensitive" } },
                        { size: 2, data: { blockId: "b2" } },
                    ],
                },
            } as LayoutState,
            { otype: "block", oid: "b1", meta: { view: "term", cmd: "fixture-sensitive" } } as Block,
            {
                otype: "block",
                oid: "b2",
                meta: { view: "web", url: "https://example.invalid/?key=fixture-sensitive" },
            } as Block,
        ]);
        const result = await exportWorkspace({ name: "Work", tabids: ["t1"], activetabid: "t1" } as Workspace, {
            "term:fontsize": 15,
            "ai:apitoken": "fixture-sensitive",
        });
        expect(result.tabs[0]).toMatchObject({
            name: "Build",
            active: true,
            widgets: ["term", "web"],
            layout: {
                direction: "row",
                children: [
                    { widget: "term", size: 4 },
                    { widget: "web", size: 2 },
                ],
            },
        });
        expect(result.preferences).toEqual({ "term:fontsize": 15 });
        expect(JSON.stringify(result)).not.toContain("fixture-sensitive");
    });
});

it("imports only previewed display preferences and rejects invalid values", () => {
    const doc = (preferences: object) => JSON.stringify({ version: 1, tabs: [], preferences });
    expect(readDisplayPreferences(doc({ "term:fontsize": 14, "ai:apitoken": "fixture" }))).toEqual({ "term:fontsize": 14 });
    expect(() => readDisplayPreferences(doc({ "term:fontsize": 0 }))).toThrow();
    expect(() => readDisplayPreferences(doc({ "app:confirmquit": "true" }))).toThrow();
    expect(() => readDisplayPreferences(doc({ "ai:apitoken": "fixture" }))).toThrow();
});
