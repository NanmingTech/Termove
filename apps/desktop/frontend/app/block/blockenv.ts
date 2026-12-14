// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    ConnConfigKeyAtomFnType,
    MetaKeyAtomFnType,
    SettingsKeyAtomFnType,
    TermoveEnv,
    TermoveEnvSubset,
} from "@/app/waveenv/waveenv";

export type BlockEnv = TermoveEnvSubset<{
    getSettingsKeyAtom: SettingsKeyAtomFnType<
        | "app:focusfollowscursor"
        | "app:showoverlayblocknums"
        | "term:showsplitbuttons"
        | "window:magnifiedblockblurprimarypx"
        | "window:magnifiedblockopacity"
    >;
    showContextMenu: TermoveEnv["showContextMenu"];
    atoms: {
        modalOpen: TermoveEnv["atoms"]["modalOpen"];
        controlShiftDelayAtom: TermoveEnv["atoms"]["controlShiftDelayAtom"];
    };
    electron: {
        openExternal: TermoveEnv["electron"]["openExternal"];
    };
    rpc: {
        ActivityCommand: TermoveEnv["rpc"]["ActivityCommand"];
        ConnEnsureCommand: TermoveEnv["rpc"]["ConnEnsureCommand"];
        ConnDisconnectCommand: TermoveEnv["rpc"]["ConnDisconnectCommand"];
        ConnConnectCommand: TermoveEnv["rpc"]["ConnConnectCommand"];
        ConnReinstallWshCommand: TermoveEnv["rpc"]["ConnReinstallWshCommand"];
        DismissWshFailCommand: TermoveEnv["rpc"]["DismissWshFailCommand"];
    };
    wos: TermoveEnv["wos"];
    getConnStatusAtom: TermoveEnv["getConnStatusAtom"];
    getLocalHostDisplayNameAtom: TermoveEnv["getLocalHostDisplayNameAtom"];
    getConnConfigKeyAtom: ConnConfigKeyAtomFnType<
        "conn:wshenabled" | "display:name" | "relay:endpoint" | "ssh:hostname" | "ssh:user"
    >;
    getBlockMetaKeyAtom: MetaKeyAtomFnType<
        | "frame:text"
        | "frame:activebordercolor"
        | "frame:bordercolor"
        | "view"
        | "connection"
        | "icon:color"
        | "frame:title"
        | "frame:icon"
    >;
    getTabMetaKeyAtom: MetaKeyAtomFnType<"bg:activebordercolor" | "bg:bordercolor" | "tab:background">;
    getConfigBackgroundAtom: TermoveEnv["getConfigBackgroundAtom"];
}>;
