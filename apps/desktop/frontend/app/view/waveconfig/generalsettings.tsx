// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { useUiText } from "@/app/store/ui-language";
import { useAtomValue } from "jotai";
import type { TermoveConfigViewModel } from "./waveconfig-model";

export function GeneralSettings({ model }: { model: TermoveConfigViewModel }) {
    const t = useUiText();
    const raw = useAtomValue(model.fileContentAtom);
    const changed = useAtomValue(model.hasEditedAtom);
    const defaults = useAtomValue(model.env.atoms.fullConfigAtom)?.settings ?? {};
    let settings: SettingsType;
    try {
        settings = JSON.parse(raw?.trim() || "{}");
        if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw Error();
    } catch {
        return <p className="p-4">{t("Open Raw JSON to correct the settings file.", "请先切换到「原始 JSON」修正设置文件。")}</p>;
    }
    const current: SettingsType = {...defaults, ...settings};
    const language = current["app:language"] || "system";
    const zh = language === "zh" || (language === "system" && navigator.language.startsWith("zh"));
    function update(key: keyof SettingsType, value: boolean | string | number) {
        globalStore.set(model.fileContentAtom, JSON.stringify({...settings, [key]: value}, null, 2));
        model.markAsEdited();
    }
    return <section className="flex flex-col gap-4 overflow-auto p-4">
        <label>{zh ? "界面语言" : "Interface language"} <select value={language} onChange={e => update("app:language", e.target.value)}>
            <option value="system">{zh ? "跟随系统" : "System"}</option><option value="en">English</option><option value="zh">中文</option>
        </select></label>
        <label>{zh ? "标签栏" : "Tab bar"} <select value={current["app:tabbar"] || "top"} onChange={e => update("app:tabbar", e.target.value)}>
            <option value="top">{zh ? "顶部" : "Top"}</option><option value="left">{zh ? "左侧" : "Left"}</option>
        </select></label>
        <label>{zh ? "终端字号" : "Terminal font size"} <input type="number" min={6} max={64} value={current["term:fontsize"] ?? 12}
            onChange={e => { if (e.currentTarget.validity.valid && e.currentTarget.value) update("term:fontsize", e.currentTarget.valueAsNumber); }} /></label>
        {([
            ["preview:showhiddenfiles", zh ? "显示隐藏文件" : "Show hidden files"],
            ["tab:confirmclose", zh ? "关闭标签前询问" : "Ask before closing a tab"],
            ["app:hidestatusbar", zh ? "隐藏资源状态栏" : "Hide resource status bar"],
        ] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={!!current[key]} onChange={e => update(key, e.target.checked)} /> {label}</label>)}
        <p role="status">{changed
            ? (zh ? "有未保存的更改" : "Unsaved changes") : (zh ? "已保存" : "Saved")}</p>
    </section>;
}
