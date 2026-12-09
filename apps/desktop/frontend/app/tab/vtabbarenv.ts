// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { SettingsKeyAtomFnType, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";

export type VTabBarEnv = TermoveEnvSubset<{
    electron: {
        createTab: TermoveEnv["electron"]["createTab"];
        closeTab: TermoveEnv["electron"]["closeTab"];
        setActiveTab: TermoveEnv["electron"]["setActiveTab"];
        deleteWorkspace: TermoveEnv["electron"]["deleteWorkspace"];
        createWorkspace: TermoveEnv["electron"]["createWorkspace"];
        switchWorkspace: TermoveEnv["electron"]["switchWorkspace"];
        installAppUpdate: TermoveEnv["electron"]["installAppUpdate"];
    };
    rpc: {
        UpdateWorkspaceTabIdsCommand: TermoveEnv["rpc"]["UpdateWorkspaceTabIdsCommand"];
        UpdateTabNameCommand: TermoveEnv["rpc"]["UpdateTabNameCommand"];
        ActivityCommand: TermoveEnv["rpc"]["ActivityCommand"];
        SetConfigCommand: TermoveEnv["rpc"]["SetConfigCommand"];
        SetMetaCommand: TermoveEnv["rpc"]["SetMetaCommand"];
    };
    atoms: {
        staticTabId: TermoveEnv["atoms"]["staticTabId"];
        fullConfigAtom: TermoveEnv["atoms"]["fullConfigAtom"];
        reinitVersion: TermoveEnv["atoms"]["reinitVersion"];
        documentHasFocus: TermoveEnv["atoms"]["documentHasFocus"];
        workspace: TermoveEnv["atoms"]["workspace"];
        updaterStatusAtom: TermoveEnv["atoms"]["updaterStatusAtom"];
        isFullScreen: TermoveEnv["atoms"]["isFullScreen"];
    };
    services: {
        workspace: TermoveEnv["services"]["workspace"];
    };
    wos: TermoveEnv["wos"];
    showContextMenu: TermoveEnv["showContextMenu"];
    getSettingsKeyAtom: SettingsKeyAtomFnType<"tab:confirmclose" | "app:tabbar" | "app:hideaibutton">;
    mockSetTermoveObj: TermoveEnv["mockSetTermoveObj"];
    isWindows: TermoveEnv["isWindows"];
    isMacOS: TermoveEnv["isMacOS"];
}>;
