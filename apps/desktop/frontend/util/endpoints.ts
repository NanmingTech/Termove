// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { isPreviewWindow } from "@/app/store/windowtype";
import { getEnv } from "./getenv";

export const WebServerEndpointVarName = "WAVE_SERVER_WEB_ENDPOINT";
export const WSServerEndpointVarName = "WAVE_SERVER_WS_ENDPOINT";

let cachedWebEndpoint: string = null;
let cachedWSEndpoint: string = null;

export function getWebServerEndpoint(): string {
    if (isPreviewWindow()) return null;
    if (cachedWebEndpoint != null) return cachedWebEndpoint;
    const raw = getEnv(WebServerEndpointVarName);
    if (!raw) return null;
    cachedWebEndpoint = `http://${raw}`;
    return cachedWebEndpoint;
}

export function getWSServerEndpoint(): string {
    if (isPreviewWindow()) return null;
    if (cachedWSEndpoint != null) return cachedWSEndpoint;
    const raw = getEnv(WSServerEndpointVarName);
    if (!raw) return null;
    cachedWSEndpoint = `ws://${raw}`;
    return cachedWSEndpoint;
}
