// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { MetaKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type TermoveConfigEnv = TermoveEnvSubset<{
    electron: {
        getConfigDir: TermoveEnv["electron"]["getConfigDir"];
        getPlatform: TermoveEnv["electron"]["getPlatform"];
    };
    rpc: {
        FileInfoCommand: TermoveEnv["rpc"]["FileInfoCommand"];
        FileReadCommand: TermoveEnv["rpc"]["FileReadCommand"];
        FileWriteCommand: TermoveEnv["rpc"]["FileWriteCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
        GetSecretsLinuxStorageBackendCommand: TermoveEnv["rpc"]["GetSecretsLinuxStorageBackendCommand"];
        GetSecretsNamesCommand: TermoveEnv["rpc"]["GetSecretsNamesCommand"];
        GetSecretsCommand: TermoveEnv["rpc"]["GetSecretsCommand"];
        SetSecretsCommand: TermoveEnv["rpc"]["SetSecretsCommand"];
        RecordTEventCommand: TermoveEnv["rpc"]["RecordTEventCommand"];
    };
    atoms: {
        fullConfigAtom: TermoveEnv["atoms"]["fullConfigAtom"];
    };
    getBlockMetaKeyAtom: MetaKeyAtomFnType<"file">;
    isWindows: TermoveEnv["isWindows"];
}>;
