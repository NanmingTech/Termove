// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ContextMenuModel } from "@/app/store/contextmenu";
import {
    atoms,
    createBlock,
    createBlockAtLayoutPosition,
    getBlockMetaKeyAtom,
    getConfigBackgroundAtom,
    getConnConfigKeyAtom,
    getConnStatusAtom,
    getLocalHostDisplayNameAtom,
    getSettingsKeyAtom,
    getTabMetaKeyAtom,
    isDev,
    WOS,
} from "@/app/store/global";
import { AllServiceImpls } from "@/app/store/services";
import { RpcApi } from "@/app/store/wshclientapi";
import { TermoveEnv } from "@/app/waveenv/waveenv";
import { isMacOS, isWindows, PLATFORM } from "@/util/platformutil";

export function makeTermoveEnvImpl(): TermoveEnv {
    return {
        isMock: false,
        electron: (window as any).api,
        rpc: RpcApi,
        getSettingsKeyAtom,
        platform: PLATFORM,
        isDev,
        isWindows,
        isMacOS,
        atoms,
        createBlock,
        createBlockAtLayoutPosition,
        services: AllServiceImpls,
        callBackendService: WOS.callBackendService,
        showContextMenu: (menu: ContextMenuItem[], e: React.MouseEvent) => {
            ContextMenuModel.getInstance().showContextMenu(menu, e);
        },
        getConnStatusAtom,
        getLocalHostDisplayNameAtom,
        wos: {
            getTermoveObjectAtom: WOS.getTermoveObjectAtom,
            getTermoveObjectLoadingAtom: WOS.getTermoveObjectLoadingAtom,
            isTermoveObjectNullAtom: WOS.isTermoveObjectNullAtom,
            useTermoveObjectValue: WOS.useTermoveObjectValue,
        },
        getBlockMetaKeyAtom,
        getTabMetaKeyAtom,
        getConfigBackgroundAtom,
        getConnConfigKeyAtom,

        mockSetTermoveObj: <T extends TermoveObj>(_oref: string, _obj: T) => {
            throw new Error("mockSetTermoveObj is only available in the preview server");
        },
        mockModels: new Map<any, any>(),
    };
}
