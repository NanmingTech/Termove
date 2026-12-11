// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { getSettingsKeyAtom, globalStore, useSettingsKeyAtom } from "./global";

const englishText = (english: string, _chinese: string) => english;
const chineseText = (_english: string, chinese: string) => chinese;

function textFor(setting: string | undefined) {
    const chinese = setting === "zh" || ((!setting || setting === "system") && globalThis.navigator?.language?.toLowerCase().startsWith("zh"));
    return chinese ? chineseText : englishText;
}

export function useUiText() {
    return textFor(useSettingsKeyAtom("app:language"));
}

export function uiText(english: string, zh: string) {
    return textFor(globalStore.get(getSettingsKeyAtom("app:language")))(english, zh);
}
