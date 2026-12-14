// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { ObjectService } from "@/app/store/services";
import { uiText } from "@/app/store/ui-language";
import { redactExcerpt } from "@/app/view/term/command-journal";
import type { LayoutNode } from "@/layout/lib/types";

const exportedSettings: (keyof SettingsType)[] = [
    "term:fontsize",
    "term:scrollback",
    "term:copyonselect",
    "term:cursorblink",
    "term:trimtrailingwhitespace",
    "editor:fontsize",
    "editor:minimapenabled",
    "editor:wordwrap",
    "app:ctrlvpaste",
    "app:confirmquit",
];

function layoutShape(node: LayoutNode, widgets: Map<string, string>, depth = 0): unknown {
    if (!node || depth > 64) return null;
    const size = Number.isFinite(node.size) ? node.size : undefined;
    if (node.data?.blockId) return { widget: widgets.get(node.data.blockId) ?? "unknown", size };
    return {
        direction: node.flexDirection === "column" ? "column" : "row",
        size,
        children: (node.children ?? []).map((child) => layoutShape(child, widgets, depth + 1)),
    };
}

export async function exportWorkspace(workspace: Workspace, settings: SettingsType) {
    const tabs = (await ObjectService.GetObjects(workspace.tabids.map((id) => "tab:" + id))) as Tab[];
    const tabById = new Map(tabs.filter(Boolean).map((t) => [t.oid, t]));
    const refs = tabs
        .filter(Boolean)
        .flatMap((tab) => ["layout:" + tab.layoutstate, ...(tab.blockids ?? []).map((id) => "block:" + id)]);
    const objects = refs.length ? await ObjectService.GetObjects(refs) : [];
    const widgets = new Map(
        objects.filter((o) => o?.otype === "block").map((o) => [o.oid, redactExcerpt(o.meta?.view || "unknown")])
    );
    const layouts = new Map(
        objects.filter((o) => o?.otype === "layout").map((o) => [o.oid, (o as LayoutState).rootnode])
    );
    const preferences = Object.fromEntries(
        exportedSettings.flatMap((key) => {
            const value = settings?.[key];
            return typeof value === "number" || typeof value === "boolean" ? [[key, value]] : [];
        })
    );
    return {
        version: 1,
        workspace: redactExcerpt(workspace.name || "Workspace"),
        tabs: workspace.tabids.flatMap((id) => {
            const t = tabById.get(id);
            if (!t) return [];
            return [
                {
                    name: redactExcerpt(t.name || "Tab"),
                    active: id === workspace.activetabid,
                    widgets: (t.blockids ?? []).map((blockId) => widgets.get(blockId) ?? "unknown"),
                    layout: layoutShape(layouts.get(t.layoutstate), widgets),
                },
            ];
        }),
        preferences,
    };
}

export function readDisplayPreferences(text: string): SettingsType {
    const doc = JSON.parse(text);
    if (doc?.version !== 1 || !Array.isArray(doc.tabs) || !doc.preferences || typeof doc.preferences !== "object") {
        throw new Error(uiText("Choose a Termove workspace export.", "请选择有效的 Termove 工作区导出文件。"));
    }
    const result: SettingsType = {};
    for (const key of exportedSettings) {
        const value = doc.preferences[key];
        if (value === undefined) continue;
        const valid = key.endsWith(":fontsize")
            ? Number.isFinite(value) && value >= 6 && value <= 64
            : key === "term:scrollback"
              ? Number.isInteger(value) && value >= 0 && value <= 1000000
              : typeof value === "boolean";
        if (!valid) throw new Error(uiText("Invalid preference: " + key, "无效的偏好设置项：" + key));
        Object.assign(result, { [key]: value });
    }
    if (!Object.keys(result).length)
        throw new Error(uiText("No supported preferences in this export.", "此导出文件中没有可导入的偏好设置。"));
    return result;
}
