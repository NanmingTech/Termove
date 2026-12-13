// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { MetaKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type GitDiffEnv = TermoveEnvSubset<{
    rpc: {
        GitWorkCommand: TermoveEnv["rpc"]["GitWorkCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
        GitFileDiffCommand: TermoveEnv["rpc"]["GitFileDiffCommand"];
    };
    getBlockMetaKeyAtom: MetaKeyAtomFnType<
        | "connection"
        | "cmd:cwd"
        | "git:path"
        | "git:origpath"
        | "git:staged"
        | "git:revision"
        | "git:pinned"
        | "git:conflict"
    >;
}>;
