// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import type { Getter } from "jotai";
import { getSettingsKeyAtom, globalStore, useSettingsKeyAtom } from "./global";

const englishText = (english: string, _chinese: string) => english;
const chineseText = (_english: string, chinese: string) => chinese;

const isVitestEnv = Boolean((globalThis as any).process?.env?.VITEST);

export function isChineseSetting(setting: string | undefined): boolean {
    if (setting === "zh") {
        return true;
    }
    if (setting === "en") {
        return false;
    }
    if (isVitestEnv) {
        return false;
    }
    return (!setting || setting === "system") && Boolean(globalThis.navigator?.language?.toLowerCase().startsWith("zh"));
}

function textFor(setting: string | undefined) {
    return isChineseSetting(setting) ? chineseText : englishText;
}

export function useIsUiChinese(): boolean {
    return isChineseSetting(useSettingsKeyAtom("app:language"));
}

export function isUiChinese(): boolean {
    return isChineseSetting(globalStore.get(getSettingsKeyAtom("app:language")));
}

export function useUiText() {
    return textFor(useSettingsKeyAtom("app:language"));
}

export function uiText(english: string, zh: string) {
    return textFor(globalStore.get(getSettingsKeyAtom("app:language")))(english, zh);
}

export function uiTextForGetter(get: Getter, english: string, zh: string): string {
    return textFor(get(getSettingsKeyAtom("app:language")))(english, zh);
}
