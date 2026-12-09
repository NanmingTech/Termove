// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useTermoveEnv } from "@/app/waveenv/waveenv";
import * as React from "react";
import { MockTermoveEnv, RpcHandlerType, RpcOverrides, RpcStreamHandlerType, RpcStreamOverrides } from "./mockwaveenv";

export function useRpcOverride<K extends keyof RpcOverrides>(command: K, handler: RpcHandlerType): void {
    const mockEnv = useTermoveEnv() as MockTermoveEnv;
    const registeredRef = React.useRef(false);
    if (!registeredRef.current) {
        registeredRef.current = true;
        mockEnv.addRpcOverride(command, handler);
    }
}

export function useRpcStreamOverride<K extends keyof RpcStreamOverrides>(command: K, handler: RpcStreamHandlerType): void {
    const mockEnv = useTermoveEnv() as MockTermoveEnv;
    const registeredRef = React.useRef(false);
    if (!registeredRef.current) {
        registeredRef.current = true;
        mockEnv.addRpcStreamOverride(command, handler);
    }
}
