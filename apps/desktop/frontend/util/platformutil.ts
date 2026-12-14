// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { uiText } from "@/app/store/ui-language";

export const PlatformMacOS = "darwin";
export const PlatformWindows = "win32";
export const PlatformLinux = "linux";
export let PLATFORM: NodeJS.Platform = PlatformMacOS;
export let MacOSVersion: string = null;

export function setPlatform(platform: NodeJS.Platform) {
    PLATFORM = platform;
}

export function setMacOSVersion(version: string) {
    MacOSVersion = version;
}

export function isMacOSTahoeOrLater(): boolean {
    if (!isMacOS() || MacOSVersion == null) {
        return false;
    }
    const major = parseInt(MacOSVersion.split(".")[0], 10);
    return major >= 16;
}

export function isMacOS(): boolean {
    return PLATFORM == PlatformMacOS;
}

export function isWindows(): boolean {
    return PLATFORM == PlatformWindows;
}

export function makeNativeLabel(isDirectory: boolean) {
    if (!isDirectory) {
        return uiText("Open File in Default Application", "使用默认应用打开文件");
    }
    if (PLATFORM === PlatformMacOS) {
        return uiText("Reveal in Finder", "在访达中显示");
    }
    if (PLATFORM == PlatformWindows) {
        return uiText("Reveal in Explorer", "在资源管理器中显示");
    }
    return uiText("Reveal in File Manager", "在文件管理器中显示");
}
