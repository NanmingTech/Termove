// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { SettingsKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type TabBarEnv = TermoveEnvSubset<{
    electron: {
        createTab: TermoveEnv["electron"]["createTab"];
        closeTab: TermoveEnv["electron"]["closeTab"];
        setActiveTab: TermoveEnv["electron"]["setActiveTab"];
        showWorkspaceAppMenu: TermoveEnv["electron"]["showWorkspaceAppMenu"];
        installAppUpdate: TermoveEnv["electron"]["installAppUpdate"];
    };
    rpc: {
        ActivityCommand: TermoveEnv["rpc"]["ActivityCommand"];
        SetConfigCommand: TermoveEnv["rpc"]["SetConfigCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
        UpdateTabNameCommand: TermoveEnv["rpc"]["UpdateTabNameCommand"];
        UpdateWorkspaceTabIdsCommand: TermoveEnv["rpc"]["UpdateWorkspaceTabIdsCommand"];
    };
    atoms: {
        fullConfigAtom: TermoveEnv["atoms"]["fullConfigAtom"];
        hasConfigErrors: TermoveEnv["atoms"]["hasConfigErrors"];
        staticTabId: TermoveEnv["atoms"]["staticTabId"];
        isFullScreen: TermoveEnv["atoms"]["isFullScreen"];
        zoomFactorAtom: TermoveEnv["atoms"]["zoomFactorAtom"];
        reinitVersion: TermoveEnv["atoms"]["reinitVersion"];
        updaterStatusAtom: TermoveEnv["atoms"]["updaterStatusAtom"];
    };
    wos: TermoveEnv["wos"];
    getSettingsKeyAtom: SettingsKeyAtomFnType<
        "app:hideaibutton" | "app:tabbar" | "app:shortcutscheme" | "tab:confirmclose" | "window:showmenubar"
    >;
    showContextMenu: TermoveEnv["showContextMenu"];
    mockSetTermoveObj: TermoveEnv["mockSetTermoveObj"];
    isWindows: TermoveEnv["isWindows"];
    isMacOS: TermoveEnv["isMacOS"];
}>;
