// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { SettingsKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type PreviewEnv = TermoveEnvSubset<{
    electron: {
        onQuicklook: TermoveEnv["electron"]["onQuicklook"];
        openNativePath: TermoveEnv["electron"]["openNativePath"];
        showSaveFileDialog: TermoveEnv["electron"]["showSaveFileDialog"];
        writeLocalFileChunk: TermoveEnv["electron"]["writeLocalFileChunk"];
        deleteLocalPath: TermoveEnv["electron"]["deleteLocalPath"];
    };
    rpc: {
        ConnEnsureCommand: TermoveEnv["rpc"]["ConnEnsureCommand"];
        FileInfoCommand: TermoveEnv["rpc"]["FileInfoCommand"];
        FileReadCommand: TermoveEnv["rpc"]["FileReadCommand"];
        FileListStreamCommand: TermoveEnv["rpc"]["FileListStreamCommand"];
        FileWriteCommand: TermoveEnv["rpc"]["FileWriteCommand"];
        FileAppendCommand: TermoveEnv["rpc"]["FileAppendCommand"];
        FileMoveCommand: TermoveEnv["rpc"]["FileMoveCommand"];
        FileDeleteCommand: TermoveEnv["rpc"]["FileDeleteCommand"];
        SetConfigCommand: TermoveEnv["rpc"]["SetConfigCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
        FetchSuggestionsCommand: TermoveEnv["rpc"]["FetchSuggestionsCommand"];
        DisposeSuggestionsCommand: TermoveEnv["rpc"]["DisposeSuggestionsCommand"];
        FileCopyCommand: TermoveEnv["rpc"]["FileCopyCommand"];
        FileCreateCommand: TermoveEnv["rpc"]["FileCreateCommand"];
        FileMkdirCommand: TermoveEnv["rpc"]["FileMkdirCommand"];
        GetRTInfoCommand: TermoveEnv["rpc"]["GetRTInfoCommand"];
        SetRTInfoCommand: TermoveEnv["rpc"]["SetRTInfoCommand"];
    };
    atoms: {
        fullConfigAtom: TermoveEnv["atoms"]["fullConfigAtom"];
    };
    services: {
        object: TermoveEnv["services"]["object"];
    };
    wos: TermoveEnv["wos"];
    getSettingsKeyAtom: SettingsKeyAtomFnType<
        "preview:showhiddenfiles" | "editor:fontsize" | "preview:defaultsort" | "preview:directoryviewmode"
    >;
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
}>;
