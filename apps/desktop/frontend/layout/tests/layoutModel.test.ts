// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { makeCreateBlockPlacementAction } from "@/app/store/block-placement";
import { describe, expect, it, vi } from "vitest";
import { LayoutModel } from "../lib/layoutModel";
import { balanceNode, newLayoutNode } from "../lib/layoutNode";
import { deleteNode, splitHorizontal, splitVertical } from "../lib/layoutTree";
import {
    FlexDirection,
    type LayoutNode,
    type LayoutTreeDeleteNodeAction,
    type LayoutTreeSplitHorizontalAction,
    type LayoutTreeSplitVerticalAction,
} from "../lib/types";

vi.mock("electron", () => ({ net: { fetch: globalThis.fetch } }));

type LayoutModelFocusState = {
    focusedNodeIdStack: string[];
};

describe("LayoutModel focus history", () => {
    it("returns a copied most-recent-first node history", () => {
        const model = Object.create(LayoutModel.prototype) as LayoutModel;
        (model as unknown as LayoutModelFocusState).focusedNodeIdStack = ["recent", "older"];

        const history = model.focusedNodeIdHistory;
        (history as string[]).shift();

        expect(model.focusedNodeIdHistory).toEqual(["recent", "older"]);
    });
});

const leaf = (id: string, size = 10) => newLayoutNode(undefined, size, undefined, { blockId: id });
const metadata = (id: string): MetaType => ({
    view: id === "files" ? "preview" : id.startsWith("git") ? "git" : id.startsWith("web") ? "web" : "term",
});

function modelForClose(root: LayoutNode) {
    const model = Object.create(LayoutModel.prototype) as LayoutModel;
    model.treeState = { rootNode: root, pendingBackendActions: [] };
    Object.assign(model, { nodeContainsPreviewBlock: (node: LayoutNode) => node.data?.blockId === "files" });
    model.treeReducer = (action) => {
        deleteNode(model.treeState, action as LayoutTreeDeleteNodeAction);
        balanceNode(model.treeState.rootNode);
    };
    return model;
}

describe("closing panels preserves column widths", () => {
    it.each([22, 35, 50])("keeps the Git column at its resized weight %s after closing Web", async (width) => {
        const root = newLayoutNode(FlexDirection.Row, 100, [leaf("files", 20), leaf("term", 80)]);
        const model = modelForClose(root);
        const git = leaf("git");
        splitHorizontal(
            model.treeState,
            makeCreateBlockPlacementAction(root, git, "git", metadata) as LayoutTreeSplitHorizontalAction
        );
        root.children[1].size = 80 - width;
        root.children[2].size = width;
        const web = leaf("web");
        splitVertical(
            model.treeState,
            makeCreateBlockPlacementAction(root, web, "web", metadata) as LayoutTreeSplitVerticalAction
        );
        balanceNode(root);
        await model.closeNode(web.id);
        expect(root.children.map((node) => node.size)).toEqual([20, 80 - width, width]);
        expect(root.children[2].data.blockId).toBe("git");
        const nextWeb = leaf("web-next");
        splitVertical(
            model.treeState,
            makeCreateBlockPlacementAction(root, nextWeb, "web", metadata) as LayoutTreeSplitVerticalAction
        );
        await model.closeNode(git.id);
        expect(root.children.map((node) => node.size)).toEqual([20, 80 - width, width]);
        expect(root.children[2].data.blockId).toBe("web-next");
    });

    it("does not resize the right column when closing a stacked terminal", async () => {
        const terminal = leaf("term-close");
        const middle = newLayoutNode(FlexDirection.Column, 45, [leaf("term"), terminal]);
        const root = newLayoutNode(FlexDirection.Row, 100, [leaf("files", 20), middle, leaf("git", 35)]);
        await modelForClose(root).closeNode(terminal.id);
        expect(root.children.map((node) => node.size)).toEqual([20, 45, 35]);
    });

    it.each([1, 0.1])("redistributes a removed whole column proportionally at scale %s", async (scale) => {
        const git = leaf("git", 30 * scale);
        const root = newLayoutNode(FlexDirection.Row, 100, [
            leaf("files", 20 * scale),
            leaf("term-a", 30 * scale),
            leaf("term-b", 20 * scale),
            git,
        ]);
        await modelForClose(root).closeNode(git.id);
        const total = root.children.reduce((sum, node) => sum + node.size, 0);
        expect(root.children[0].size / total).toBeCloseTo(0.2);
        expect(root.children[1].size / root.children[2].size).toBeCloseTo(1.5);
    });
});
