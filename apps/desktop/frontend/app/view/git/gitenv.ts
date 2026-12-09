// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { MetaKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type GitEnv = TermoveEnvSubset<{
    rpc: {
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
        ConnConnectCommand: TermoveEnv["rpc"]["ConnConnectCommand"];
        ConnDisconnectCommand: TermoveEnv["rpc"]["ConnDisconnectCommand"];
        ConnReinstallWshCommand: TermoveEnv["rpc"]["ConnReinstallWshCommand"];
        WaitForRouteCommand: TermoveEnv["rpc"]["WaitForRouteCommand"];
        TermoveAIAddContextCommand: TermoveEnv["rpc"]["TermoveAIAddContextCommand"];
        GitStatusCommand: TermoveEnv["rpc"]["GitStatusCommand"];
        GitDiffCommand: TermoveEnv["rpc"]["GitDiffCommand"];
        GitReviewDiffCommand: TermoveEnv["rpc"]["GitReviewDiffCommand"];
        GitStageCommand: TermoveEnv["rpc"]["GitStageCommand"];
        GitUnstageCommand: TermoveEnv["rpc"]["GitUnstageCommand"];
        GitCommitCommand: TermoveEnv["rpc"]["GitCommitCommand"];
    };
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
    getBlockMetaKeyAtom: MetaKeyAtomFnType<"connection" | "cmd:cwd">;
}>;
