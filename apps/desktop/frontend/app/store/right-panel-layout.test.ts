// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { balanceNode, newLayoutNode } from "@/layout/lib/layoutNode";
import { splitHorizontal, splitVertical } from "@/layout/lib/layoutTree";
import {
    FlexDirection,
    LayoutTreeActionType,
    type LayoutTreeSplitHorizontalAction,
    type LayoutTreeSplitVerticalAction,
} from "@/layout/lib/types";
import { describe, expect, it } from "vitest";
import { makeCreateBlockPlacementAction } from "./block-placement";

const meta = (id: string): MetaType => ({ view: id.startsWith("web") ? "web" : id.startsWith("git") ? "git" : "term" });
const leaf = (id: string, size = 10) => newLayoutNode(undefined, size, undefined, { blockId: id });

describe("right panel layout regressions", () => {
    it.each([500, 900, 1200, 2000])("sizes Git and Web for a %s pixel workspace", (width) => {
        for (const placement of ["git", "web"] as const) {
            const next = leaf(placement);
            const action = makeCreateBlockPlacementAction(
                leaf("term"),
                next,
                placement,
                meta,
                width
            ) as LayoutTreeSplitHorizontalAction;
            const pixels = (next.size / 100) * width;
            expect(pixels).toBeGreaterThanOrEqual(Math.min(width / 2, placement === "git" ? 320 : 480));
            expect(next.size).toBeLessThanOrEqual(50);
            expect(next.size + action.targetNodeSize).toBeCloseTo(100);
        }
    });

    it.each([1, 10, 100])("normalizes proportional weights at scale %s", (scale) => {
        const root = newLayoutNode(FlexDirection.Row, 10, [leaf("term-a", scale), leaf("term-b", scale * 2)]);
        const state = { rootNode: root, pendingBackendActions: [] };
        splitHorizontal(
            state,
            makeCreateBlockPlacementAction(root, leaf("web"), "web", meta) as LayoutTreeSplitHorizontalAction
        );
        const sizes = state.rootNode.children.map((node) => node.size);
        expect(sizes).toEqual([20, 40, 40]);
    });

    it.each([12, 33, 52])("reuses a resized right column of weight %s", (width) => {
        const right = leaf("git", width);
        const root = newLayoutNode(FlexDirection.Row, 100, [leaf("term", 100 - width), right]);
        const next = leaf("web");
        const action = makeCreateBlockPlacementAction(root, next, "web", meta);
        expect(action.type).toBe(LayoutTreeActionType.SplitVertical);
        expect((action as LayoutTreeSplitVerticalAction).targetNodeId).toBe(right.id);
        expect(next.size).toBe(right.size);
    });

    it("keeps every existing column visible when its weights are not percentages", () => {
        const root = newLayoutNode(FlexDirection.Row, 10, [leaf("term-a", 10), leaf("term-b", 10)]);
        const state = { rootNode: root, pendingBackendActions: [] };
        const action = makeCreateBlockPlacementAction(root, leaf("web"), "web", meta);
        splitHorizontal(state, action as LayoutTreeSplitHorizontalAction);
        const sizes = state.rootNode.children.map((node) => node.size);
        expect(sizes.every((size) => size > 0)).toBe(true);
        expect(sizes[0]).toBeCloseTo(sizes[1]);
        expect(sizes.reduce((a, b) => a + b)).toBeCloseTo(100);
    });

    it("adds a third panel alongside the whole right stack", () => {
        const right = newLayoutNode(FlexDirection.Column, 35, [leaf("git", 35), leaf("web", 35)]);
        const root = newLayoutNode(FlexDirection.Row, 100, [leaf("term", 65), right]);
        const next = leaf("web-2");
        const action = makeCreateBlockPlacementAction(root, next, "web", meta) as LayoutTreeSplitVerticalAction;
        expect(action.type).toBe(LayoutTreeActionType.SplitVertical);
        expect(action.targetNodeId).toBe(right.id);
        expect(next.size).toBeCloseTo(35);
        const state = { rootNode: root, pendingBackendActions: [] };
        splitVertical(state, action);
        balanceNode(state.rootNode);
        expect(state.rootNode.children).toHaveLength(2);
        expect(state.rootNode.children[1].size).toBe(35);
        expect(state.rootNode.children[1].children).toHaveLength(3);
        expect(state.rootNode.children[1].children.every((child) => child.data != null)).toBe(true);
    });

    it("does not stack into a mixed terminal and web column", () => {
        const right = newLayoutNode(FlexDirection.Column, 20, [leaf("term"), leaf("web")]);
        const root = newLayoutNode(FlexDirection.Row, 100, [leaf("term-left", 80), right]);
        expect(makeCreateBlockPlacementAction(root, leaf("git"), "git", meta).type).toBe(
            LayoutTreeActionType.SplitHorizontal
        );
    });
});
