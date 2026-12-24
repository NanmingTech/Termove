// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { findNode, walkNodes } from "@/layout/lib/layoutNode";
import {
    FlexDirection,
    LayoutNode,
    LayoutTreeAction,
    LayoutTreeActionType,
    LayoutTreeInsertLeftSidebarAction,
    LayoutTreeRootRowRebalance,
    LayoutTreeSplitHorizontalAction,
    LayoutTreeSplitVerticalAction,
} from "@/layout/lib/types";

export type CreateBlockPlacement = "default" | "files" | "git" | "gitdiff" | "web" | "terminal" | "preview";

const FilesSidebarSize = 20;
const MainContentSize = 80;
const RootRowSize = 100;
const StackedBlockHeightFraction = 1 / 3;

type BlockMetaResolver = (blockId: string) => MetaType | null;
type BlockLocation = {
    connection?: string;
    path?: string;
};

function findLeafByMeta(
    rootNode: LayoutNode,
    getBlockMeta: BlockMetaResolver,
    predicate: (meta: MetaType) => boolean
): LayoutNode {
    let match: LayoutNode = null;
    walkNodes(rootNode, (node) => {
        if (match != null || node.data?.blockId == null) {
            return;
        }
        const meta = getBlockMeta(node.data.blockId);
        if (meta != null && predicate(meta)) {
            match = node;
        }
    });
    return match;
}

function findRightmostLeaf(rootNode: LayoutNode): LayoutNode {
    let match: LayoutNode = null;
    walkNodes(rootNode, (node) => {
        if (node.data?.blockId == null) {
            return;
        }
        match = node;
    });
    return match;
}

function findRootRowChildContaining(rootNode: LayoutNode, descendant: LayoutNode): LayoutNode {
    if (rootNode == null || descendant == null) {
        return null;
    }
    if (rootNode.id === descendant.id) {
        return rootNode;
    }
    if (rootNode.flexDirection !== FlexDirection.Row || rootNode.children == null) {
        return null;
    }
    return rootNode.children.find((child) => findNode(child, descendant.id) != null) ?? null;
}

function findRootRowRightmostChild(rootNode: LayoutNode): LayoutNode {
    if (rootNode?.flexDirection === FlexDirection.Row && rootNode.children?.length) {
        return rootNode.children[rootNode.children.length - 1];
    }
    return findRightmostLeaf(rootNode);
}

function findRightSidebarStackTarget(rootNode: LayoutNode, getBlockMeta: BlockMetaResolver): LayoutNode {
    if (rootNode?.flexDirection !== FlexDirection.Row || !rootNode.children?.length) {
        return null;
    }
    const rightmostRootChild = rootNode.children[rootNode.children.length - 1];
    return isRightSidebar(rightmostRootChild, getBlockMeta) ? rightmostRootChild : null;
}

function isRightSidebar(node: LayoutNode, getBlockMeta: BlockMetaResolver): boolean {
    if (node.children?.length) {
        return (
            node.flexDirection === FlexDirection.Column &&
            node.children.every((child) => isRightSidebar(child, getBlockMeta))
        );
    }
    const meta = getNodeMeta(node, getBlockMeta);
    return (
        meta?.view === "git" ||
        meta?.view === "web" ||
        meta?.view === "processviewer" ||
        meta?.view === "remotetools" ||
        meta?.view === "sessions" ||
        meta?.view === "sysinfo"
    );
}

function positiveSize(node: LayoutNode): number {
    return Number.isFinite(node.size) && node.size > 0 ? node.size : 10;
}

function getRightSidebarSize(placement: CreateBlockPlacement, layoutWidth: number): number {
    const width = Number.isFinite(layoutWidth) && layoutWidth > 0 ? layoutWidth : 1200;
    const preferred = placement === "web" ? Math.max(480, width * 0.4) : Math.max(320, width * 0.3);
    return Math.min(50, (preferred / width) * 100);
}

function makeRootRowRebalance(sidebarNode: LayoutNode): LayoutTreeRootRowRebalance {
    const fixedSize = sidebarNode?.size ?? FilesSidebarSize;
    return {
        fixedNodeId: sidebarNode.id,
        fixedSize,
        remainingSize: Math.max(0, RootRowSize - fixedSize),
    };
}

function makeRightSidebarRebalance(
    rootNode: LayoutNode,
    newNode: LayoutNode,
    sidebarSize: number,
    getBlockMeta: BlockMetaResolver
): LayoutTreeRootRowRebalance | undefined {
    if (rootNode?.flexDirection !== FlexDirection.Row || !rootNode.children?.length) {
        return undefined;
    }
    const children = rootNode.children;
    const missing = children.filter((child) => child.size == null);
    const explicitTotal = children.reduce((sum, child) => sum + (child.size == null ? 0 : positiveSize(child)), 0);
    const missingSize = missing.length ? Math.max(10, (RootRowSize - explicitTotal) / missing.length) : 10;
    const weight = (child: LayoutNode) => (child.size == null ? missingSize : positiveSize(child));
    const total = children.reduce((sum, child) => sum + weight(child), 0);
    const left = children[0];
    const preserveFiles = children.length > 1 && findLeafByMeta(left, getBlockMeta, isFilesMeta) != null;
    const leftSize = preserveFiles ? Math.min((weight(left) / total) * 100, 25) : 0;
    const flexibleTotal = total - (preserveFiles ? weight(left) : 0);
    const available = RootRowSize - sidebarSize - leftSize;
    const fixedNodes = children.map((child) => ({
        nodeId: child.id,
        size: preserveFiles && child.id === left.id ? leftSize : (weight(child) / flexibleTotal) * available,
    }));
    fixedNodes.push({ nodeId: newNode.id, size: sidebarSize });
    return {
        fixedNodes,
        remainingSize: 0,
    };
}

function isFilesMeta(meta: MetaType): boolean {
    return meta.view === "preview";
}

function isTerminalMeta(meta: MetaType): boolean {
    return meta.view === "term" || meta.controller === "shell";
}

function isGitMeta(meta: MetaType): boolean {
    return meta.view === "git";
}

function isTerminalLikeMeta(meta: MetaType): boolean {
    if (meta == null) {
        return false;
    }
    return isTerminalMeta(meta) || meta.view === "sysinfo";
}

export function getPlacementForBlockDef(blockDef: BlockDef): CreateBlockPlacement {
    const meta = blockDef?.meta;
    if (meta?.view === "preview" && meta.file != null) {
        return "files";
    }
    if (isGitMeta(meta)) {
        return "git";
    }
    if (meta?.view === "gitdiff") return "gitdiff";
    if (meta?.view === "web") {
        return "web";
    }
    if (isTerminalLikeMeta(meta)) {
        return "terminal";
    }
    return "default";
}

function getNodeMeta(node: LayoutNode, getBlockMeta: BlockMetaResolver): MetaType | null {
    if (node?.data?.blockId == null) {
        return null;
    }
    return getBlockMeta(node.data.blockId);
}

function isUsableLocation(location: BlockLocation): boolean {
    return location?.connection != null || location?.path != null;
}

export function parentDirOfEditedFile(filePath: string): string {
    if (!filePath || filePath === "~" || filePath === "/") {
        return filePath;
    }
    const trimmed = filePath.replace(/[\\/]+$/, "");
    if (/^[A-Za-z]:$/.test(trimmed)) {
        return `${trimmed}/`;
    }
    const lastSep = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
    if (lastSep < 0) {
        return ".";
    }
    if (lastSep === 0) {
        return "/";
    }
    const prefix = trimmed.slice(0, lastSep);
    if (/^[A-Za-z]:$/.test(prefix)) {
        return `${prefix}/`;
    }
    return prefix;
}

function getBlockLocation(meta: MetaType): BlockLocation | null {
    if (meta == null) {
        return null;
    }
    if (isTerminalMeta(meta)) {
        return { connection: meta.connection, path: meta["cmd:cwd"] };
    }
    if (isFilesMeta(meta)) {
        const resolvedPath = meta.edit && meta.file ? parentDirOfEditedFile(meta.file) : meta.file;
        return { connection: meta.connection, path: resolvedPath };
    }
    if (isGitMeta(meta)) {
        return { connection: meta.connection, path: meta["cmd:cwd"] };
    }
    return null;
}

function getNodeLocation(node: LayoutNode, getBlockMeta: BlockMetaResolver): BlockLocation | null {
    const location = getBlockLocation(getNodeMeta(node, getBlockMeta));
    if (!isUsableLocation(location)) {
        return null;
    }
    return location;
}

function getFilesNodeLocation(node: LayoutNode, getBlockMeta: BlockMetaResolver): BlockLocation | null {
    const meta = getNodeMeta(node, getBlockMeta);
    if (meta == null || !isFilesMeta(meta)) {
        return null;
    }
    const location = getBlockLocation(meta);
    if (!isUsableLocation(location)) {
        return null;
    }
    return location;
}

function findPreferredGitLocation(
    rootNode: LayoutNode,
    focusedNodeIds: readonly string[],
    getBlockMeta: BlockMetaResolver
): BlockLocation | null {
    for (const nodeId of focusedNodeIds ?? []) {
        const location = getFilesNodeLocation(findNode(rootNode, nodeId), getBlockMeta);
        if (location != null) {
            return location;
        }
    }

    let match: BlockLocation = null;
    walkNodes(rootNode, (node) => {
        if (match != null) {
            return;
        }
        match = getFilesNodeLocation(node, getBlockMeta);
    });
    return match;
}

function findInheritedBlockLocation(
    rootNode: LayoutNode,
    focusedNodeId: string,
    getBlockMeta: BlockMetaResolver
): BlockLocation | null {
    const focusedLocation = getNodeLocation(findNode(rootNode, focusedNodeId), getBlockMeta);
    if (focusedLocation != null) {
        return focusedLocation;
    }

    let match: BlockLocation = null;
    walkNodes(rootNode, (node) => {
        if (match != null) {
            return;
        }
        match = getNodeLocation(node, getBlockMeta);
    });
    return match;
}

function shouldInheritFilesLocation(meta: MetaType, placement: CreateBlockPlacement): boolean {
    if (!isFilesMeta(meta)) {
        return false;
    }
    return placement === "files" || meta.file == null || meta.file === "~";
}

function shouldInheritGitLocation(meta: MetaType): boolean {
    if (!isGitMeta(meta)) {
        return false;
    }
    return meta["cmd:cwd"] == null || meta["cmd:cwd"] === "~";
}

export function applyInheritedBlockLocation(
    blockDef: BlockDef,
    rootNode: LayoutNode,
    focusedNodeId: string,
    placement: CreateBlockPlacement,
    getBlockMeta: BlockMetaResolver,
    focusedNodeIds: readonly string[] = []
): BlockDef {
    const meta = blockDef?.meta;
    if (meta == null || rootNode == null) {
        return blockDef;
    }

    const inheritsTerminalLocation = isTerminalMeta(meta);
    const inheritsFilesLocation = shouldInheritFilesLocation(meta, placement);
    const inheritsGitLocation = shouldInheritGitLocation(meta);
    if (!inheritsTerminalLocation && !inheritsFilesLocation && !inheritsGitLocation) {
        return blockDef;
    }

    const location = inheritsGitLocation
        ? (getNodeLocation(findNode(rootNode, focusedNodeId), getBlockMeta) ??
          findPreferredGitLocation(rootNode, focusedNodeIds, getBlockMeta) ??
          findInheritedBlockLocation(rootNode, focusedNodeId, getBlockMeta))
        : findInheritedBlockLocation(rootNode, focusedNodeId, getBlockMeta);
    if (location == null) {
        return blockDef;
    }

    const inheritedMeta: MetaType = { ...meta };
    if (inheritedMeta.connection == null && location.connection != null) {
        inheritedMeta.connection = location.connection;
    }

    if (inheritsTerminalLocation && inheritedMeta["cmd:cwd"] == null && location.path != null) {
        inheritedMeta["cmd:cwd"] = location.path;
    }
    if (inheritsFilesLocation && (inheritedMeta.file == null || inheritedMeta.file === "~") && location.path != null) {
        inheritedMeta.file = location.path;
    }
    if (
        inheritsGitLocation &&
        (inheritedMeta["cmd:cwd"] == null || inheritedMeta["cmd:cwd"] === "~") &&
        location.path != null
    ) {
        inheritedMeta["cmd:cwd"] = location.path;
    }

    return { ...blockDef, meta: inheritedMeta };
}

function makeSplitVerticalAction(targetNode: LayoutNode, newNode: LayoutNode): LayoutTreeSplitVerticalAction {
    newNode.size = targetNode.size * (StackedBlockHeightFraction / (1 - StackedBlockHeightFraction));
    return {
        type: LayoutTreeActionType.SplitVertical,
        targetNodeId: targetNode.id,
        newNode,
        position: "after",
        focused: true,
    };
}

function makeSplitHorizontalAction(
    targetNode: LayoutNode,
    newNode: LayoutNode,
    targetNodeSize?: number,
    rebalanceRootRow?: LayoutTreeRootRowRebalance
): LayoutTreeSplitHorizontalAction {
    return {
        type: LayoutTreeActionType.SplitHorizontal,
        targetNodeId: targetNode.id,
        newNode,
        position: "after",
        focused: true,
        targetNodeSize,
        rebalanceRootRow,
    };
}

function makeRightSidebarAction(
    rootNode: LayoutNode,
    targetNode: LayoutNode,
    newNode: LayoutNode,
    sidebarSize: number,
    getBlockMeta: BlockMetaResolver
): LayoutTreeSplitHorizontalAction {
    newNode.size = sidebarSize;
    const rebalance = makeRightSidebarRebalance(rootNode, newNode, sidebarSize, getBlockMeta);
    const targetSize =
        rebalance?.fixedNodes.find((node) => node.nodeId === targetNode.id)?.size ?? RootRowSize - sidebarSize;
    return makeSplitHorizontalAction(targetNode, newNode, targetSize, rebalance);
}

function makeMainPanePlacementAction(
    rootNode: LayoutNode,
    newNode: LayoutNode,
    getBlockMeta: BlockMetaResolver,
    splitColumnRoot = false
): LayoutTreeAction {
    if (rootNode == null) {
        return null;
    }
    const existingFiles = findLeafByMeta(rootNode, getBlockMeta, isFilesMeta);
    if (existingFiles != null) {
        const sidebarNode = findRootRowChildContaining(rootNode, existingFiles);
        const targetNode = findRootRowRightmostChild(rootNode);
        const sidebarIsRootLeftChild =
            rootNode.children == null ||
            rootNode.children.length === 0 ||
            rootNode.children[0].id === sidebarNode?.id;
        if (sidebarNode != null && targetNode != null && sidebarIsRootLeftChild) {
            if (sidebarNode.id === targetNode.id) {
                newNode.size = MainContentSize;
            }
            return makeSplitHorizontalAction(targetNode, newNode, undefined, makeRootRowRebalance(sidebarNode));
        }
    }
    if (splitColumnRoot && rootNode.flexDirection === FlexDirection.Column && rootNode.children?.length) {
        const splitSize = RootRowSize / 2;
        newNode.size = splitSize;
        return makeSplitHorizontalAction(rootNode, newNode, splitSize);
    }
    const rightmostLeaf = findRightmostLeaf(rootNode);
    if (rightmostLeaf == null) {
        return null;
    }
    const splitSize = positiveSize(rightmostLeaf) / 2;
    newNode.size = splitSize;
    return makeSplitHorizontalAction(rightmostLeaf, newNode, splitSize);
}

export function makeCreateBlockPlacementAction(
    rootNode: LayoutNode,
    newNode: LayoutNode,
    placement: CreateBlockPlacement,
    getBlockMeta: BlockMetaResolver,
    layoutWidth = 1200
): LayoutTreeAction {
    if (placement === "gitdiff") {
        const pinned = findLeafByMeta(rootNode, getBlockMeta, (meta) => meta.view === "gitdiff");
        if (pinned) return makeSplitVerticalAction(pinned, newNode);
        const git = findLeafByMeta(rootNode, getBlockMeta, isGitMeta);
        if (!git) return makeMainPanePlacementAction(rootNode, newNode, getBlockMeta, true);
        // Splitting only the right sidebar would halve an already narrow source control pane.
        const column = findRootRowChildContaining(rootNode, git);
        const gitSize = Math.min(45, Math.max(25, 30000 / (layoutWidth || 1200)));
        if (!column || column === rootNode) {
            newNode.size = RootRowSize - gitSize;
            return makeSplitHorizontalAction(rootNode, newNode, gitSize);
        }
        const others = rootNode.children.filter((child) => child !== column);
        const total = others.reduce((sum, child) => sum + positiveSize(child), 0);
        const available = RootRowSize - gitSize;
        if (others.length >= 2 && findLeafByMeta(others[0], getBlockMeta, isFilesMeta) != null) {
            const left = others[0];
            const minFilesPct = Math.min(28, Math.max(20, (300 / (layoutWidth || 1200)) * 100));
            const leftSize = Math.min(30, Math.max(minFilesPct, (positiveSize(left) / (total + positiveSize(column))) * 100));
            const remainingForCenterAndDiff = Math.max(20, available - leftSize);
            newNode.size = remainingForCenterAndDiff * 0.52;
            const centerAvailable = remainingForCenterAndDiff - newNode.size;
            const centerOthers = others.slice(1);
            const centerTotal = centerOthers.reduce((sum, child) => sum + positiveSize(child), 0);
            const fixedNodes = [
                { nodeId: left.id, size: leftSize },
                ...centerOthers.map((child) => ({
                    nodeId: child.id,
                    size: centerTotal > 0 ? (centerAvailable * positiveSize(child)) / centerTotal : centerAvailable / centerOthers.length,
                })),
                { nodeId: column.id, size: gitSize },
                { nodeId: newNode.id, size: newNode.size },
            ];
            return makeSplitHorizontalAction(column, newNode, gitSize, { fixedNodes, remainingSize: 0 });
        }
        newNode.size = available * (others.length === 1 ? 0.68 : 0.54);
        const fixedNodes = others.map((child) => ({
            nodeId: child.id,
            size: (available - newNode.size) * positiveSize(child) / total,
        }));
        fixedNodes.push({ nodeId: column.id, size: gitSize }, { nodeId: newNode.id, size: newNode.size });
        return makeSplitHorizontalAction(column, newNode, gitSize, { fixedNodes, remainingSize: 0 });
    }
    if (placement === "files") {
        const existingFiles = findLeafByMeta(rootNode, getBlockMeta, isFilesMeta);
        if (existingFiles != null) {
            return makeSplitVerticalAction(existingFiles, newNode);
        }
        return {
            type: LayoutTreeActionType.InsertLeftSidebar,
            node: newNode,
            magnified: false,
            focused: true,
            sidebarSize: FilesSidebarSize,
            mainSize: MainContentSize,
        } as LayoutTreeInsertLeftSidebarAction;
    }
    if (placement === "git" || placement === "web") {
        const stackTarget = findRightSidebarStackTarget(rootNode, getBlockMeta);
        if (stackTarget != null) {
            const action = makeSplitVerticalAction(stackTarget, newNode);
            action.insertIntoGroup = true;
            newNode.size = stackTarget.children?.length
                ? stackTarget.children.reduce((sum, child) => sum + positiveSize(child), 0) /
                  stackTarget.children.length
                : positiveSize(stackTarget);
            return action;
        }
        const targetNode =
            rootNode?.flexDirection === FlexDirection.Row ? findRootRowRightmostChild(rootNode) : rootNode;
        if (targetNode == null) {
            return null;
        }
        return makeRightSidebarAction(
            rootNode,
            targetNode,
            newNode,
            getRightSidebarSize(placement, layoutWidth),
            getBlockMeta
        );
    }
    if (placement === "terminal") {
        const existingTerminal = findLeafByMeta(rootNode, getBlockMeta, isTerminalMeta);
        if (existingTerminal != null) {
            return makeSplitVerticalAction(existingTerminal, newNode);
        }
        const existingFiles = findLeafByMeta(rootNode, getBlockMeta, isFilesMeta);
        if (existingFiles != null && rootNode?.children == null) {
            newNode.size = MainContentSize;
            return makeSplitHorizontalAction(existingFiles, newNode, FilesSidebarSize);
        }
        return makeMainPanePlacementAction(rootNode, newNode, getBlockMeta, true);
    }
    if (placement === "preview") {
        return makeMainPanePlacementAction(rootNode, newNode, getBlockMeta, false);
    }
    if (placement === "default") {
        // When opening auxiliary tool panels and the root row already has multiple columns
        // or narrow width, stack vertically into the right-side auxiliary column so the
        // terminal keeps readable columns instead of getting sliced thinner on every click.
        const stackTarget = findRightSidebarStackTarget(rootNode, getBlockMeta);
        const rootCols = rootNode?.flexDirection === FlexDirection.Row ? (rootNode.children?.length ?? 1) : 1;
        if (stackTarget != null && (rootCols >= 3 || layoutWidth < 1280)) {
            const action = makeSplitVerticalAction(stackTarget, newNode);
            action.insertIntoGroup = true;
            newNode.size = stackTarget.children?.length
                ? stackTarget.children.reduce((sum, child) => sum + positiveSize(child), 0) /
                  stackTarget.children.length
                : positiveSize(stackTarget);
            return action;
        }
        return makeMainPanePlacementAction(rootNode, newNode, getBlockMeta, true);
    }
    return null;
}
