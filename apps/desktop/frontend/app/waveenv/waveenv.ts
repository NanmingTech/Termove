// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { AllServiceImpls } from "@/app/store/services";
import type { CreateBlockPlacement } from "@/app/store/block-placement";
import { RpcApiType } from "@/app/store/wshclientapi";
import type { DropDirection } from "@/layout/lib/types";
import { Atom, PrimitiveAtom } from "jotai";
import React from "react";

export type MetaKeyAtomFnType<Keys extends keyof MetaType = keyof MetaType> = <T extends Keys>(
    id: string,
    key: T
) => Atom<MetaType[T]>;

export type ConnConfigKeyAtomFnType<Keys extends keyof ConnKeywords = keyof ConnKeywords> = <T extends Keys>(
    connName: string,
    key: T
) => Atom<ConnKeywords[T]>;

export type SettingsKeyAtomFnType<Keys extends keyof SettingsType = keyof SettingsType> = <T extends Keys>(
    key: T
) => Atom<SettingsType[T]>;

type OmitNever<T> = {
    [K in keyof T as [T[K]] extends [never] ? never : K]: T[K];
};

type Subset<T, U> = OmitNever<{
    [K in keyof T]: K extends keyof U ? T[K] : never;
}>;

type ComplexTermoveEnvKeys = {
    rpc: TermoveEnv["rpc"];
    electron: TermoveEnv["electron"];
    atoms: TermoveEnv["atoms"];
    wos: TermoveEnv["wos"];
    services: TermoveEnv["services"];
};

type TermoveEnvMockFields = {
    isMock: TermoveEnv["isMock"];
    mockSetTermoveObj: TermoveEnv["mockSetTermoveObj"];
    mockModels: TermoveEnv["mockModels"];
};

export type TermoveEnvSubset<T> = TermoveEnvMockFields &
    OmitNever<{
        [K in keyof T]: K extends keyof ComplexTermoveEnvKeys
            ? Subset<T[K], ComplexTermoveEnvKeys[K]>
            : K extends keyof TermoveEnv
              ? T[K]
              : never;
    }>;

// default implementation for production is in ./waveenvimpl.ts
export type TermoveEnv = {
    isMock: boolean;
    electron: ElectronApi;
    rpc: RpcApiType;
    platform: NodeJS.Platform;
    isDev: () => boolean;
    isWindows: () => boolean;
    isMacOS: () => boolean;
    atoms: GlobalAtomsType;
    createBlock: (blockDef: BlockDef, magnified?: boolean, ephemeral?: boolean, placement?: CreateBlockPlacement) => Promise<string>;
    createBlockAtLayoutPosition: (
        blockDef: BlockDef,
        targetNodeId?: string,
        direction?: DropDirection,
        placement?: CreateBlockPlacement
    ) => Promise<string>;
    services: typeof AllServiceImpls;
    callBackendService: (service: string, method: string, args: any[], noUIContext?: boolean) => Promise<any>;
    showContextMenu: (menu: ContextMenuItem[], e: React.MouseEvent) => void;
    getConnStatusAtom: (conn: string) => PrimitiveAtom<ConnStatus>;
    getLocalHostDisplayNameAtom: () => Atom<string>;
    wos: {
        getTermoveObjectAtom: <T extends TermoveObj>(oref: string) => Atom<T>;
        getTermoveObjectLoadingAtom: (oref: string) => Atom<boolean>;
        isTermoveObjectNullAtom: (oref: string) => Atom<boolean>;
        useTermoveObjectValue: <T extends TermoveObj>(oref: string) => [T, boolean];
    };
    getSettingsKeyAtom: SettingsKeyAtomFnType;
    getBlockMetaKeyAtom: MetaKeyAtomFnType;
    getTabMetaKeyAtom: MetaKeyAtomFnType;
    getConnConfigKeyAtom: ConnConfigKeyAtomFnType;
    getConfigBackgroundAtom: (bgKey: string | null) => Atom<BackgroundConfigType>;

    // the mock fields are only usable in the preview server (may be be null or throw errors in production)
    mockSetTermoveObj: <T extends TermoveObj>(oref: string, obj: T) => void;
    mockModels: Map<any, any>;
};

export const TermoveEnvContext = React.createContext<TermoveEnv>(null);

type EnvContract<T> = {
    [K in keyof T]?: T[K] extends (...args: any[]) => any ? T[K] : T[K] extends object ? EnvContract<T[K]> : T[K];
};

export function useTermoveEnv<T extends EnvContract<TermoveEnv> = TermoveEnv>(): T {
    return React.useContext(TermoveEnvContext) as T;
}
