// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { getOrefMetaKeyAtom, globalStore, recordTEvent } from "@/app/store/global";
import { uiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { makeORef } from "../store/wos";
import type { TabEnv } from "./tab";

const BuiltinBackgroundNamesZh: Record<string, string> = {
    Blue: "蓝色",
    Green: "绿色",
    Red: "红色",
    Rainbow: "彩虹渐变",
    "Ocean Depths": "深海流光",
    "Aqua Horizon": "水色天际",
    Sunset: "落日余晖",
    "Enchanted Forest": "幽林秘境",
    "Twilight Mist": "暮霭轻雾",
    "Dusk Horizon": "黄昏天际",
    "Tropical Radiance": "热带霓彩",
    "Twilight Ember": "暮色余烬",
    "Cosmic Tide": "星河潮汐",
};

const FlagColors: { labelEn: string; labelZh: string; value: string }[] = [
    { labelEn: "Green", labelZh: "绿色", value: "#58C142" },
    { labelEn: "Teal", labelZh: "青色", value: "#00FFDB" },
    { labelEn: "Blue", labelZh: "蓝色", value: "#429DFF" },
    { labelEn: "Purple", labelZh: "紫色", value: "#BF55EC" },
    { labelEn: "Red", labelZh: "红色", value: "#FF453A" },
    { labelEn: "Orange", labelZh: "橙色", value: "#FF9500" },
    { labelEn: "Yellow", labelZh: "黄色", value: "#FFE900" },
];

export function buildTabBarContextMenu(env: TabEnv): ContextMenuItem[] {
    const currentTabBar = globalStore.get(env.getSettingsKeyAtom("app:tabbar")) ?? "top";
    const tabBarSubmenu: ContextMenuItem[] = [
        {
            label: uiText("Top", "顶部"),
            type: "checkbox",
            checked: currentTabBar === "top",
            click: () => fireAndForget(() => env.rpc.SetConfigCommand(TabRpcClient, { "app:tabbar": "top" })),
        },
        {
            label: uiText("Left", "左侧"),
            type: "checkbox",
            checked: currentTabBar === "left",
            click: () => fireAndForget(() => env.rpc.SetConfigCommand(TabRpcClient, { "app:tabbar": "left" })),
        },
    ];
    return [{ label: uiText("Tab Bar Position", "标签栏位置"), type: "submenu", submenu: tabBarSubmenu }];
}

export function buildTabContextMenu(
    id: string,
    renameRef: React.RefObject<(() => void) | null>,
    onClose: (event: React.MouseEvent<HTMLButtonElement, MouseEvent> | null) => void,
    env: TabEnv
): ContextMenuItem[] {
    const menu: ContextMenuItem[] = [];
    menu.push(
        { label: uiText("Rename Tab", "重命名标签页"), click: () => renameRef.current?.() },
        {
            label: uiText("Copy Tab ID", "复制标签页 ID"),
            click: () => fireAndForget(() => navigator.clipboard.writeText(id)),
        },
        { type: "separator" }
    );
    const tabORef = makeORef("tab", id);
    const currentFlagColor = globalStore.get(getOrefMetaKeyAtom(tabORef, "tab:flagcolor")) ?? null;
    const flagSubmenu: ContextMenuItem[] = [
        {
            label: uiText("None", "无标记"),
            type: "checkbox",
            checked: currentFlagColor == null,
            click: () =>
                fireAndForget(() =>
                    env.rpc.SetMetaCommand(TabRpcClient, { oref: tabORef, meta: { "tab:flagcolor": null } })
                ),
        },
        ...FlagColors.map((fc) => ({
            label: uiText(fc.labelEn, fc.labelZh),
            type: "checkbox" as const,
            checked: currentFlagColor === fc.value,
            click: () =>
                fireAndForget(() =>
                    env.rpc.SetMetaCommand(TabRpcClient, { oref: tabORef, meta: { "tab:flagcolor": fc.value } })
                ),
        })),
    ];
    menu.push({ label: uiText("Flag Tab", "标记标签页"), type: "submenu", submenu: flagSubmenu }, { type: "separator" });
    const fullConfig = globalStore.get(env.atoms.fullConfigAtom);
    const backgrounds = fullConfig?.backgrounds ?? {};
    const bgKeys = Object.keys(backgrounds).filter((k) => backgrounds[k] != null);
    bgKeys.sort((a, b) => {
        const aOrder = backgrounds[a]["display:order"] ?? 0;
        const bOrder = backgrounds[b]["display:order"] ?? 0;
        return aOrder - bOrder;
    });
    if (bgKeys.length > 0) {
        const submenu: ContextMenuItem[] = [];
        const oref = makeORef("tab", id);
        submenu.push({
            label: uiText("Default", "默认背景"),
            click: () =>
                fireAndForget(async () => {
                    await env.rpc.SetMetaCommand(TabRpcClient, {
                        oref,
                        meta: { "bg:*": true, "tab:background": null },
                    });
                    env.rpc.ActivityCommand(TabRpcClient, { settabtheme: 1 }, { noresponse: true });
                    recordTEvent("action:settabtheme");
                }),
        });
        for (const bgKey of bgKeys) {
            const bg = backgrounds[bgKey];
            const rawLabel = bg["display:name"] ?? bgKey;
            submenu.push({
                label: uiText(rawLabel, BuiltinBackgroundNamesZh[rawLabel] ?? rawLabel),
                click: () =>
                    fireAndForget(async () => {
                        await env.rpc.SetMetaCommand(TabRpcClient, {
                            oref,
                            meta: { "bg:*": true, "tab:background": bgKey },
                        });
                        env.rpc.ActivityCommand(TabRpcClient, { settabtheme: 1 }, { noresponse: true });
                        recordTEvent("action:settabtheme");
                    }),
            });
        }
        menu.push({ label: uiText("Backgrounds", "标签页背景"), type: "submenu", submenu }, { type: "separator" });
    }
    menu.push(...buildTabBarContextMenu(env), { type: "separator" });
    menu.push({ label: uiText("Close Tab", "关闭标签页"), click: () => onClose(null) });
    return menu;
}
