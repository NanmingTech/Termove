// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import * as electron from "electron";

let cachedAppLanguage: string | undefined;

export function setEmainAppLanguage(setting: string | undefined | null) {
    cachedAppLanguage = setting ?? undefined;
}

export function setEmainAppLanguageFromConfig(fullConfig: FullConfigType | undefined | null) {
    cachedAppLanguage = fullConfig?.settings?.["app:language"] ?? undefined;
}

export function isEmainChinese(fullConfig?: FullConfigType | null): boolean {
    const setting = fullConfig ? fullConfig?.settings?.["app:language"] : cachedAppLanguage;
    if (setting === "zh") {
        return true;
    }
    if (setting === "en") {
        return false;
    }
    if (process.env.VITEST) {
        return false;
    }
    try {
        const locale = electron.app?.getLocale?.() ?? "";
        return (!setting || setting === "system") && locale.toLowerCase().startsWith("zh");
    } catch {
        return false;
    }
}

export function emainText(english: string, chinese: string, fullConfig?: FullConfigType | null): string {
    return isEmainChinese(fullConfig) ? chinese : english;
}

export function formatEmainWorkspaceName(rawName: string | undefined | null, chinese: boolean): string {
    const trimmed = rawName?.trim() ?? "";
    if (!trimmed) {
        return chinese ? "临时工作区" : "Unsaved workspace";
    }
    if (!chinese) {
        return trimmed;
    }
    if (trimmed === "Starter workspace") {
        return "默认工作区";
    }
    const newWsMatch = /^New Workspace \(([0-9a-z]+)\)$/i.exec(trimmed);
    if (newWsMatch) {
        return `新建工作区 (${newWsMatch[1]})`;
    }
    return trimmed;
}
