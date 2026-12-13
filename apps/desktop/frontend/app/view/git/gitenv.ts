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
        GitWorkCommand: TermoveEnv["rpc"]["GitWorkCommand"];
        GitReviewDiffCommand: TermoveEnv["rpc"]["GitReviewDiffCommand"];
    };
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
    getBlockMetaKeyAtom: MetaKeyAtomFnType<"connection" | "cmd:cwd">;
}>;
