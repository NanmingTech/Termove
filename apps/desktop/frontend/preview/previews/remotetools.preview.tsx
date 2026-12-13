// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { Block } from "@/app/block/block";
import { globalStore } from "@/app/store/jotaiStore";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { PrimitiveAtom } from "jotai";
import * as React from "react";
import { makeMockNodeModel } from "../mock/mock-node-model";
import { RemoteToolsBlockId } from "../mock/mockwaveenv";
import { useRpcOverride, useRpcStreamOverride } from "../mock/use-rpc-override";

const PreviewNodeId = "preview-remotetools-node";

const MockSshHosts = [
    "local",
    "aliyun-01",
    "aws-02",
    "bastion-03",
    "build-04",
    "cache-05",
    "db-06",
    "edge-07",
    "gateway-08",
    "infra-09",
    "jump-10",
    "k8s-11",
    "staging-12",
    "zhonghua@macmini",
];

const MockDirectoryEntries: FileInfo[] = [
    { name: ".ssh", path: "~/.ssh", dir: "~", isdir: true, size: 0, modtime: 1765500000000 },
    { name: "projects", path: "~/projects", dir: "~", isdir: true, size: 0, modtime: 1765500060000 },
    { name: "deploy.sh", path: "~/deploy.sh", dir: "~", isdir: false, size: 2048, modtime: 1765500120000 },
];

function readClampedDimension(param: string, fallback: number, min: number, max: number): number {
    const raw = Number(new URLSearchParams(window.location.search).get(param));
    if (!Number.isFinite(raw) || raw <= 0) {
        return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(raw)));
}

export function RemoteToolsPreview() {
    const env = useTermoveEnv();
    const width = readClampedDimension("width", 920, 280, 1800);
    const height = readClampedDimension("height", 620, 360, 1200);

    React.useState(() => {
        const configAtom = env.atoms.fullConfigAtom as PrimitiveAtom<FullConfigType>;
        const current = globalStore.get(configAtom) ?? ({} as FullConfigType);
        globalStore.set(configAtom, {
            ...current,
            connections: {
                ...(current.connections ?? {}),
                "zhonghua@macmini": { "conn:wshenabled": true },
                "termove-session-macmini01": {
                    "display:name": "Mac mini",
                    "ssh:hostname": "macmini.local",
                    "ssh:user": "zhonghua",
                    "ssh:port": "22",
                },
            },
        });
        return true;
    });

    const nodeModel = React.useMemo(
        () =>
            makeMockNodeModel({
                nodeId: PreviewNodeId,
                blockId: RemoteToolsBlockId,
                innerRect: { width: `${width}px`, height: `${height}px` },
                numLeafs: 1,
            }),
        [width, height]
    );

    useRpcOverride("ConnListCommand", async () => MockSshHosts);
    useRpcOverride("ConnEnsureCommand", async () => null);
    useRpcOverride("FileInfoCommand", async (_client, data: FileData) => ({
        path: data?.info?.path ?? "~",
        dir: "~",
        name: "~",
        isdir: true,
        size: 0,
    }));
    useRpcStreamOverride("FileListStreamCommand", async function* () {
        yield { fileinfo: MockDirectoryEntries };
    });

    return (
        <div className="flex flex-col gap-2 px-4 py-4">
            <div className="text-xs text-muted font-mono">
                remotetools block ({width}x{height})
            </div>
            <div data-testid="remotetools-preview-frame" style={{ width: `${width}px`, height: `${height}px` }}>
                <Block preview={false} nodeModel={nodeModel} />
            </div>
        </div>
    );
}
