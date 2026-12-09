// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { MetaKeyAtomFnType, SettingsKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type WebViewEnv = TermoveEnvSubset<{
    electron: {
        openExternal: TermoveEnv["electron"]["openExternal"];
        getWebviewPreload: TermoveEnv["electron"]["getWebviewPreload"];
        clearWebviewStorage: TermoveEnv["electron"]["clearWebviewStorage"];
        getConfigDir: TermoveEnv["electron"]["getConfigDir"];
        setWebviewFocus: TermoveEnv["electron"]["setWebviewFocus"];
    };
    rpc: {
        FetchSuggestionsCommand: TermoveEnv["rpc"]["FetchSuggestionsCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
        SetConfigCommand: TermoveEnv["rpc"]["SetConfigCommand"];
    };
    wos: TermoveEnv["wos"];
    createBlock: TermoveEnv["createBlock"];
    getSettingsKeyAtom: SettingsKeyAtomFnType<"web:defaulturl" | "web:defaultsearch">;
    getBlockMetaKeyAtom: MetaKeyAtomFnType<
        "web:hidenav" | "web:useragenttype" | "web:zoom" | "web:partition"
    >;
}>;
