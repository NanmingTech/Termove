// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Publisher } from "@/app/publisher";
import { CurrentOnboardingVersion } from "@/app/onboarding/onboarding-common";
import { getBlockMetaKeyAtom } from "@/app/store/global";
import { uiTextForGetter, useIsUiChinese } from "@/app/store/ui-language";
import { atom, useAtomValue } from "jotai";
import { useState } from "react";

export class HelpViewModel implements ViewModel {
    readonly viewType = "help";
    readonly viewIcon = atom("circle-question");
    readonly viewName = atom((get) => uiTextForGetter(get, "Termove Help", "Termove 帮助"));
    readonly viewComponent = HelpView;
    constructor(readonly init: ViewModelInitType) {}
    get blockId() {
        return this.init.blockId;
    }
}

const topics = [
    [
        "start",
        "Getting started",
        "入门",
        "Open a terminal tab to run a shell on this computer. Files opens on the left. Right-click a file or folder for its actions. Choose Settings from the launcher to change the tab bar or show hidden files.",
        "打开终端标签可以在本机运行 Shell。左侧「文件」面板可浏览目录，右击文件或文件夹可查看操作。打开「设置」可切换界面语言、调整标签栏位置或显示隐藏文件。",
    ],
    [
        "ai",
        "Personal AI",
        "个人 AI",
        "Open Termove AI on the right. Sign in to your own Codex on this computer, use your provider’s API key or configure a local model. Your Codex plan or provider account covers usage. Inspect attachments and the selected service before sending.",
        "打开右侧 Termove AI，可登录本机 Codex、使用自己的服务商 API Key，或配置本地模型。费用归所选 Codex 账号或服务商账号。发送前可检查附件和接收服务。",
    ],
    [
        "files",
        "Files and SSH",
        "文件和 SSH",
        "Choose the target host in Files, then Connect. Standard SFTP uses the SSH server’s file transfer subsystem. The Termove shell helper (wsh) adds remote terminal integration, process information and persistent session operations.",
        "在「文件」面板选择目标主机并连接。标准 SFTP 使用 SSH 主机的文件传输子系统。Termove 的远程增强助手（wsh）提供远端终端集成、进程信息和持久会话操作。",
    ],
    [
        "devices",
        "Devices and sessions",
        "跨设备与会话",
        "Desktop and Android can connect over SSH. Android and iPhone/iPad can preview and take control of persistent sessions through an authenticated personal relay. Open Sessions on the host, choose your device, and use its pairing instructions. A public link identifies the host. Each device authenticates separately.",
        "桌面和 Android 支持 SSH。Android、iPhone 和 iPad 还可以通过已认证的个人中继预览及接管持久会话。在主机打开「会话」面板，选择接收设备并按步骤配对。公开链接标识主机，每台设备独立认证。",
    ],
    [
        "release",
        "Release notes",
        "发布说明",
        `Published by ${Publisher}. Based on Wave Terminal. See the Termove release archive for changes published with each version.`,
        `此版本由 ${Publisher} 发布，基于 Wave Terminal 构建。各发布版本的变更可在 Termove 发布记录中查看。`,
    ],
] as const;

function HelpView({ model }: ViewComponentProps<HelpViewModel>) {
    const initial = useAtomValue(getBlockMetaKeyAtom(model.blockId, "file"));
    const zh = useIsUiChinese();
    const [page, setPage] = useState(initial || "start");
    const topic = topics.find(([id]) => id === page) || topics[0];
    return (
        <main className="w-full h-full overflow-auto p-4 select-text">
            <nav className="flex flex-wrap gap-2 mb-4" aria-label={zh ? "帮助主题" : "Help topics"}>
                {topics.map((t) => (
                    <button
                        key={t[0]}
                        aria-current={t === topic ? "page" : undefined}
                        className="cursor-pointer rounded border border-border px-2 py-1 aria-[current=page]:text-accent"
                        onClick={() => setPage(t[0])}
                    >
                        {t[zh ? 2 : 1]}
                    </button>
                ))}
            </nav>
            <h2 className="text-xl mb-2">
                {topic[zh ? 2 : 1]} {page === "release" && CurrentOnboardingVersion}
            </h2>
            <p>{topic[zh ? 4 : 3]}</p>
            {page === "devices" && (
                <div className="overflow-x-auto mt-3">
                    <table className="text-left">
                        <thead>
                            <tr>
                                {(zh ? ["设备", "SSH", "个人中继"] : ["Device", "SSH", "Personal relay"]).map((h) => (
                                    <th key={h} className="px-2">
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {[
                                [
                                    zh ? "桌面" : "Desktop",
                                    zh ? "连接目标主机" : "Connect to host",
                                    zh ? "登记、撤销设备" : "Enroll and revoke devices",
                                ],
                                [
                                    "Android",
                                    zh ? "直连或跳板" : "Direct or jump host",
                                    zh ? "预览与接管" : "Preview and take control",
                                ],
                                [
                                    "iPhone / iPad",
                                    zh ? "使用个人中继" : "Use personal relay",
                                    zh ? "预览与接管" : "Preview and take control",
                                ],
                            ].map((row) => (
                                <tr key={row[0]}>
                                    {row.map((cell, i) => (
                                        <td key={i} className="border-t border-border p-2">
                                            {cell}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {page === "release" && (
                <a
                    className="text-accent underline"
                    target="_blank"
                    rel="noopener"
                    href="https://github.com/NanmingTech/Termove-Releases/releases"
                >
                    {zh ? "查看发布记录" : "Open release archive"}
                </a>
            )}
        </main>
    );
}
