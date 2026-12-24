// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { CurrentOnboardingVersion } from "@/app/onboarding/onboarding-common";
import { Publisher } from "@/app/publisher";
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

type HelpTopic = {
    id: string;
    titleEn: string;
    titleZh: string;
    summaryEn: string;
    summaryZh: string;
    bulletsEn: string[];
    bulletsZh: string[];
};

const topics: HelpTopic[] = [
    {
        id: "start",
        titleEn: "Getting started",
        titleZh: "入门指南",
        summaryEn:
            "Termove starts cleanly with Files on the left and a focused local Terminal on the right. Open additional tools on demand from the sidebar without crowding your terminal.",
        summaryZh:
            "Termove 默认以左侧「文件」+ 右侧「终端」启动。需要时可从右侧边栏按需打开跨设备会话、Git、远程运维、进程或网页面板；再次点击侧栏图标会聚焦已有面板（Shift+点击或右键可新开第二个面板）。",
        bulletsEn: [
            "New tab '+' button opens an ordinary local terminal (ends when closed or on quit). Click the chevron next to '+' to create a Persistent Session or a No-History Sensitive Terminal.",
            "Click the terminal host button in any header to switch connections (local, WSL, or SSH). Connection failures stay visible in a persistent alert banner so you never mistype commands on the wrong host.",
            "Right-click files or folders to upload, download, rename, copy paths, or insert quoted paths into the active terminal. Toggle 'Follow terminal directory' in Files to track your shell's cd changes.",
            "Open Settings to customize interface language, light/dark/system theme, terminal theme & font, shortcut scheme, task close protection, clipboard OSC 52 policy, and local output history.",
        ],
        bulletsZh: [
            "标签栏「+」新建普通本地终端（关闭或退出时结束）；点击「+」右侧下拉箭头可新建「持久会话」（可在手机继续）或「无历史敏感终端」（不落盘输出）。",
            "点击面板标题栏的主机名可切换连接（本机、WSL 或 SSH）。连接失败会在终端顶部显示持久化错误提示条并标明当前仍在本机，避免误敲命令。",
            "在「文件」面板可右键上传/下载/重命名或将路径插入终端；开启「跟随终端目录」可随终端 cd 自动切换目录。",
            "打开「设置」可配置界面语言、深浅色/跟随系统主题、终端配色与字体、快捷键方案、任务防误关、OSC 52 剪贴板权限和本地输出历史。",
        ],
    },
    {
        id: "devices",
        titleEn: "Cross-device sessions",
        titleZh: "跨设备会话",
        summaryEn:
            "Persistent sessions run inside termove-session on the host computer, so they keep running after you close a panel, quit Termove, or switch networks.",
        summaryZh:
            "持久会话由主机上的 termove-session 托管，断开面板、退出应用或切换网络后任务仍会继续运行。普通本地终端不具备跨设备续接能力。",
        bulletsEn: [
            "Desktop and Android can connect directly over SSH (LAN, VPN, Tailscale, or SSH jump host).",
            "iPhone/iPad (currently a local Xcode build with no public download yet) and Android can preview and take control via your authenticated Personal HTTPS Relay.",
            "After restarting Termove, an existing persistent session panel displays a read-only snapshot banner instead of silently dropping your first command. Click Reconnect / Take Control when ready.",
            "Closing a persistent session panel only detaches you. Use End Task in Cross-device sessions or exit in the shell to terminate the host process.",
        ],
        bulletsZh: [
            "桌面端与 Android 可通过 SSH（局域网、VPN、Tailscale 或跳板机）直连主机并管理持久会话。",
            "iPhone / iPad（当前仅提供本地 Xcode 构建，尚无公开下载）与 Android 可通过已认证的个人 HTTPS 中继预览和接管持久会话。",
            "重启应用后，原有的持久会话面板会先显示只读快照提示条并拦截误输入，不会静默吞掉第一条命令；确认当前控制状态后再点击「重新接回 / 接管」。",
            "关闭持久会话面板仅断开当前设备；如需结束主机上的任务进程，请在「跨设备会话」中明确选择「结束任务」或在 Shell 中执行 exit。",
        ],
    },
    {
        id: "safety",
        titleEn: "Shortcuts, Safety & Privacy",
        titleZh: "快捷键、安全与隐私",
        summaryEn:
            "Termove protects long-running work, shell keyboard muscle memory, clipboard integrity, and local output privacy by default.",
        summaryZh:
            "Termove 默认提供任务防误关、Shell 优先快捷键、受控剪贴板写入以及透明的本地输出记录控制。",
        bulletsEn: [
            "Running task protection (default ON): Closing a tab, terminal panel, window, or quitting warns you with a breakdown of ordinary tasks that will be terminated vs persistent sessions that only detach.",
            "Shortcut scheme (Windows/Linux default: Terminal-first): Uses Ctrl+Shift+D/E/F/W/T/A and Ctrl+Tab so Alt+D, Alt+F, Alt+B, Alt+W stay free for Bash/Zsh/Readline. Switch back to Legacy Alt anytime in Settings.",
            "Clipboard OSC 52 (default: Focused window only): Remote programs can only write to your clipboard while the terminal block and app window are actively focused. Set to Off in Settings to block completely.",
            "Terminal output persistence: Saved in a local 2 MiB ring buffer on disk by default. Open a No-History Sensitive Terminal for secrets, toggle 'Save terminal output history locally' off, or clear saved history in Settings.",
        ],
        bulletsZh: [
            "运行任务防误关（默认开启）：关闭标签、面板、窗口或退出应用前会检查运行中的任务，明确区分「将被终止的普通任务」与「仅断开的持久会话」，且默认按钮为取消。",
            "快捷键方案（Windows/Linux 默认「终端优先」）：应用快捷键改用 Ctrl+Shift+D/E/F/W/T/A 与 Ctrl+Tab，将 Alt+D/F/B/W 等留给 Bash/Readline；如需旧方案可在设置切回「兼容 Alt」。",
            "OSC 52 剪贴板（默认「仅聚焦时允许」）：仅当窗口和当前终端面板均处于聚焦状态时才允许远端程序写入剪贴板；可在设置中改为「完全禁止」。",
            "终端输出本地记录：默认在本地数据库保存约 2 MiB 输出历史用于恢复画面。处理敏感信息时请使用「无历史敏感终端」，或在设置中关闭输出落盘并一键清除已保存历史。",
        ],
    },
    {
        id: "files",
        titleEn: "Files, SSH & Remote Ops",
        titleZh: "文件、SSH 与远程运维",
        summaryEn:
            "Use Files for fast directory browsing and editing on local or SSH hosts, and Remote Operations for dual-pane SFTP transfers, SSH tunnels, batch execution, RDP/VNC, and serial ports.",
        summaryZh:
            "左侧「文件」面板适合浏览与编辑本机或远端目录；「远程运维」提供双栏 SFTP 传输、SSH 端口转发、多机批量命令、远程桌面和串口工具。",
        bulletsEn: [
            "SSH troubleshooting: Verify host/port reachability first, confirm OpenSSH key permissions or agent availability, and check whether the remote server allows SFTP/shell subsystems. Failed ad-hoc connections stay out of your saved Remote Ops host list.",
            "File saves verify read-only status and content conflicts before writing. Drafts recover cleanly on reconnect.",
            "In Remote Operations dual-pane transfer, narrow panels stack vertically (Top/Bottom) and show the exact Source → Target path before copying.",
        ],
        bulletsZh: [
            "SSH 排错建议：先确认主机地址、端口可达性与 OpenSSH 密钥/代理状态，并检查远端是否允许 SFTP/Shell 子系统。失败的临时连接不会污染远程运维主机列表。",
            "文件保存前会自动校验只读状态与内容冲突，异常断开后可恢复未保存草稿。",
            "远程运维双栏传输与文件面板采用统一的图标、大小与本地化时间格式；窄屏上下堆叠时会自动切换为「上方/下方」并在传输前展示明确的「源主机:路径 → 目标主机:路径」。",
        ],
    },
    {
        id: "ai",
        titleEn: "Personal AI",
        titleZh: "个人 AI",
        summaryEn:
            "Open Termove AI on the right to use your own Codex CLI account, a personal provider API key, or a local model.",
        summaryZh:
            "打开右侧 Termove AI，可连接本机 Codex、配置自带 API Key 的模型服务商，或接入本地模型。",
        bulletsEn: [
            "Your own Codex plan, provider API account, or local runtime handles model usage.",
            "If Codex fails to connect, Termove distinguishes between missing CLI installation, sign-in/authentication issues, and workspace route errors so you get accurate guidance.",
            "Always inspect attached files and the selected model/provider before sending.",
        ],
        bulletsZh: [
            "AI 调用均使用您自己的 Codex 账号、模型服务商 API Key 或本地模型运行时。",
            "连接异常时，面板会明确区分「未安装 Codex CLI」「未登录/鉴权失败」与「工作区路由/服务连接失败」，不再把所有错误误报为未安装。",
            "发送前请留意当前选中的服务提供方以及附加的上下文内容。",
        ],
    },
    {
        id: "release",
        titleEn: "Release notes",
        titleZh: "发布说明",
        summaryEn: `Published by ${Publisher}. Based on Wave Terminal (Apache-2.0).`,
        summaryZh: `由 ${Publisher} 维护发布，桌面端基于 Wave Terminal（Apache-2.0 开源许可）构建。`,
        bulletsEn: [],
        bulletsZh: [],
    },
];

function HelpView({ model }: ViewComponentProps<HelpViewModel>) {
    const initial = useAtomValue(getBlockMetaKeyAtom(model.blockId, "file"));
    const zh = useIsUiChinese();
    const [page, setPage] = useState(initial || "start");
    const topic = topics.find((item) => item.id === page) || topics[0];
    const bullets = zh ? topic.bulletsZh : topic.bulletsEn;

    return (
        <main className="w-full h-full overflow-auto p-5 select-text text-primary">
            <div className="mx-auto max-w-4xl">
                <nav className="flex flex-wrap gap-2 mb-5 border-b border-border pb-3" aria-label={zh ? "帮助主题" : "Help topics"}>
                    {topics.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            aria-current={item.id === topic.id ? "page" : undefined}
                            className="cursor-pointer rounded border border-border px-3 py-1.5 text-sm text-secondary hover:text-primary hover:bg-hover aria-[current=page]:border-accent aria-[current=page]:bg-accent/15 aria-[current=page]:text-primary"
                            onClick={() => setPage(item.id)}
                        >
                            {zh ? item.titleZh : item.titleEn}
                        </button>
                    ))}
                </nav>

                <h2 className="text-xl font-semibold mb-2">
                    {zh ? topic.titleZh : topic.titleEn}{" "}
                    {topic.id === "release" && <span className="text-base font-normal text-secondary">{CurrentOnboardingVersion}</span>}
                </h2>
                <p className="text-sm text-secondary leading-6 mb-4">{zh ? topic.summaryZh : topic.summaryEn}</p>

                {bullets.length > 0 && (
                    <ul className="list-disc pl-5 space-y-2.5 text-sm leading-6 text-primary/90 mb-5">
                        {bullets.map((line, idx) => (
                            <li key={idx}>{line}</li>
                        ))}
                    </ul>
                )}

                {topic.id === "devices" && (
                    <div className="overflow-x-auto mt-4 rounded-lg border border-border">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-white/5 text-secondary">
                                <tr>
                                    {(zh
                                        ? ["平台", "分发状态", "SSH 连接", "个人 HTTPS 中继"]
                                        : ["Platform", "Availability", "SSH", "Personal HTTPS Relay"]
                                    ).map((h) => (
                                        <th key={h} className="px-3 py-2 font-medium">
                                            {h}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {[
                                    [
                                        zh ? "桌面端（Win / Mac / Linux）" : "Desktop (Win / Mac / Linux)",
                                        zh ? "官网 / Microsoft Store" : "Website / Microsoft Store",
                                        zh ? "直连 / 跳板 / Tailscale" : "Direct / Jump / Tailscale",
                                        zh ? "托管、登记与撤销设备" : "Host, enroll & revoke devices",
                                    ],
                                    [
                                        "Android",
                                        zh ? "ARM64 APK（官网下载）" : "ARM64 APK (Website)",
                                        zh ? "直连 / 跳板 / 触控会话管理" : "Direct / Jump / Touch session controls",
                                        zh ? "预览与接管" : "Preview & take control",
                                    ],
                                    [
                                        "iPhone / iPad",
                                        zh ? "本地 Xcode 构建（尚无公开下载）" : "Local Xcode build (no public download yet)",
                                        zh ? "使用个人中继" : "Uses Personal Relay",
                                        zh ? "预览、接管终端，只读浏览文件与 Git" : "Preview/takeover terminal; read-only Files & Git",
                                    ],
                                ].map((row) => (
                                    <tr key={row[0]} className="border-t border-border">
                                        {row.map((cell, i) => (
                                            <td key={i} className="px-3 py-2 align-top">
                                                {cell}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {topic.id === "release" && (
                    <div className="space-y-4">
                        <section className="rounded-lg border border-border bg-black/10 p-4 space-y-3">
                            <div>
                                <h3 className="text-base font-semibold mb-1.5">
                                    {zh
                                        ? `当前构建：Termove ${CurrentOnboardingVersion}`
                                        : `Current Build: Termove ${CurrentOnboardingVersion}`}
                                </h3>
                                <p className="text-xs text-secondary mb-2">
                                    {zh
                                        ? "0.5.0 新增任务保护和输出隐私选项。使用旧版的用户需升级才能使用这些功能。"
                                        : "Version 0.5.0 adds running task protection and output privacy controls. Upgrade to use these features."}
                                </p>
                                <ul className="list-disc pl-5 space-y-1.5 text-sm leading-6 text-primary/90">
                                    {(zh
                                        ? [
                                              "安全与防误操作：默认开启关闭标签/面板/窗口/退出前的运行任务保护；切换连接搜索框严格隔离终端键盘输入；持久会话重启后先展示只读快照并拦截误输入；SSH 连接失败在界面持久化提示。",
                                              "隐私与安全策略：OSC 52 剪贴板默认改为仅聚焦窗口允许；新增「无历史敏感终端」与一键清除本地终端输出历史；未签名独立包禁止静默自动安装更新，改为提示核对 SHA-256 手动更新。",
                                              "交互与跨端体验：Windows/Linux 默认启用 Ctrl+Shift 终端优先快捷键（释放 Alt 给 Shell）；侧边栏默认提供「跨设备会话」并复用已有面板；支持浅色/深色/跟随系统主题；文件面板支持跟随终端目录与单行工具栏。",
                                          ]
                                        : [
                                              "Safety & task protection: Running-task protection is enabled by default on tab, panel, window close, and quit; connection typeahead strictly isolates terminal input; persistent sessions show a reconnect banner after restart instead of dropping your first command; SSH failures stay visible in a persistent alert banner.",
                                              "Privacy & security policy: OSC 52 clipboard defaults to focused-window only; added No-History Sensitive Terminals and one-click local terminal history clearing; unsigned standalone builds fail closed on silent auto-install updates and guide users to SHA-256 verification.",
                                              "UX & cross-platform improvements: Windows/Linux default to Terminal-first (Ctrl+Shift) shortcuts keeping Alt free for shells; Cross-device sessions promoted to sidebar with single-instance focus reuse; added System/Dark/Light window theme; Files supports Follow Terminal Directory and a streamlined single-row toolbar.",
                                          ]
                                    ).map((item, i) => (
                                        <li key={i}>{item}</li>
                                    ))}
                                </ul>
                            </div>
                            <div className="border-t border-border pt-3">
                                <h4 className="text-sm font-semibold mb-1.5 text-primary">
                                    {zh ? "0.4.2 已发布基线要点" : "0.4.2 Published Baseline Highlights"}
                                </h4>
                                <ul className="list-disc pl-5 space-y-1.5 text-sm leading-6 text-secondary">
                                    {(zh
                                        ? [
                                              "改进终端启动输出与尺寸同步，修复 SSH 命令退出码。",
                                              "Web 面板使用独立浏览数据分区；文件保存前检查只读与内容冲突。",
                                              "Android 提供内置 Codex 的 ARM64 安装包。",
                                          ]
                                        : [
                                              "Improved terminal startup output & sizing sync and SSH exit status reporting.",
                                              "Isolated Web panel storage partition and read-only / conflict checks before saving files.",
                                              "ARM64 Android APK with built-in Codex.",
                                          ]
                                    ).map((item, i) => (
                                        <li key={i}>{item}</li>
                                    ))}
                                </ul>
                            </div>
                        </section>

                        <section className="rounded-lg border border-border bg-black/10 p-4 text-sm text-secondary space-y-1.5">
                            <h3 className="text-sm font-semibold text-primary">
                                {zh ? "升级与校验说明" : "Upgrade & Verification Notes"}
                            </h3>
                            <p>
                                {zh
                                    ? "历史版本说明：2026-12-09 起版本号由 0.14.19 切换为 0.1.0+ 独立序列。若仍在使用 0.14.x 旧版，请直接从发布页下载最新 0.5.x 安装包手动覆盖安装并核对 SHA-256。"
                                    : "Version history note: On 2026-12-09, numbering transitioned from 0.14.19 to the independent 0.1.0+ series. If you are still on 0.14.x, download the latest 0.5.x installer manually and verify its SHA-256 hash."}
                            </p>
                            <p>
                                {zh
                                    ? "校验方式：GitHub Releases 页面随每个安装包提供官方 SHA256SUMS 校验文件；Microsoft Store 版由 Microsoft 签名并通过商店更新。"
                                    : "Verification: Official SHA-256 checksums are published alongside release assets on GitHub Releases. The Microsoft Store edition is signed and updated by Microsoft."}
                            </p>
                            <div className="pt-1 flex flex-wrap gap-4">
                                <a
                                    className="text-accent underline"
                                    target="_blank"
                                    rel="noopener"
                                    href="https://github.com/NanmingTech/Termove-Releases/releases"
                                >
                                    {zh ? "打开 GitHub 发布页与 SHA-256 校验" : "Open GitHub Releases & SHA-256 checksums"}
                                </a>
                                <a
                                    className="text-accent underline"
                                    target="_blank"
                                    rel="noopener"
                                    href={zh ? "https://termove.nanmingtech.com/zh#downloads" : "https://termove.nanmingtech.com/#downloads"}
                                >
                                    {zh ? "打开官网下载页" : "Open website download page"}
                                </a>
                            </div>
                        </section>
                    </div>
                )}
            </div>
        </main>
    );
}
