// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atom } from "jotai";
import { expect, it, vi } from "vitest";
import { GitViewModel } from "./git-model";

const tab = vi.hoisted(() => ({
    blocks: new Map<string, MetaType>(),
    rootNode: { children: [] as { data: { blockId: string } }[] },
    focusNode: vi.fn(),
    refresh: vi.fn(),
}));
vi.mock("@/layout/index", () => ({
    getLayoutModelForStaticTab: () => ({
        treeState: tab,
        focusNode: tab.focusNode,
        getNodeByBlockId: (id: string) => ({ id }),
    }),
}));
vi.mock("@/app/store/global", () => ({
    getBlockComponentModel: () => ({ viewModel: { refresh: tab.refresh } }),
    getBlockMetaKeyAtom: (id: string, key: string) => atom(tab.blocks.get(id)?.[key]),
    createBlock: async ({ meta }: BlockDef) => {
        const blockId = String(tab.blocks.size);
        tab.blocks.set(blockId, meta);
        tab.rootNode.children.push({ data: { blockId } });
        return blockId;
    },
}));
vi.mock("./git", () => ({ GitView: vi.fn() }));
vi.mock("@/app/store/wos", () => ({ makeORef: (_type: string, id: string) => id }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/aipanel/draft-routing", () => ({}));
vi.mock("@/app/aipanel/waveai-model", () => ({}));
vi.mock("@/app/workspace/workspace-layout-model", () => ({}));

it("reuses one block across index, historical and working comparisons and skips the pinned block", async () => {
    const waveEnv = {
        getBlockMetaKeyAtom: () => atom("ssh:dev"),
        rpc: {
            SetMetaCommand: async (_client: unknown, { oref, meta }) =>
                tab.blocks.set(oref, { ...tab.blocks.get(oref), ...meta }),
        },
    } as unknown as ViewModelInitType["waveEnv"];
    const model = new GitViewModel({ blockId: "git", waveEnv } as ViewModelInitType);
    const file = { path: "src/index.ts", cwd: "/project", staged: true, origpath: "old.ts" };
    await model.compare(file);
    await model.compare(file);
    expect(tab.refresh).toHaveBeenCalledOnce();
    await model.compare({ ...file, path: "test.js", staged: false, hash: "a".repeat(40) });
    expect(tab.blocks.get("0")["git:revision"]).toBe("a".repeat(40));
    await model.compare({ path: "readme.md", cwd: "/project", staged: false });
    expect(tab.blocks.size).toBe(1);
    expect(tab.blocks.get("0")).toMatchObject({
        "git:path": "readme.md",
        "git:staged": false,
        "git:revision": "",
        "git:origpath": "",
        connection: "ssh:dev",
    });
    tab.blocks.get("0")["git:pinned"] = true;
    await model.compare(file);
    expect(tab.blocks.size).toBe(2);
    expect(tab.blocks.get("0")["git:path"]).toBe("readme.md");
    expect(tab.blocks.get("1")["git:path"]).toBe("src/index.ts");
});
