// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { Publisher, StorePublisher } from "@/app/publisher";
import { globalStore } from "@/app/store/jotaiStore";
import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useAtomValue } from "jotai";
import { useState } from "react";
import type { TermoveConfigViewModel } from "./waveconfig-model";

export function GeneralSettings({ model }: { model: TermoveConfigViewModel }) {
    // Use the active saved UI language consistently across sidebar and form so
    // changing the language dropdown before saving never mixes English and Chinese.
    const t = useUiText();
    const zh = useIsUiChinese();
    const raw = useAtomValue(model.fileContentAtom);
    const changed = useAtomValue(model.hasEditedAtom);
    const fullConfig = useAtomValue(model.env.atoms.fullConfigAtom);
    const defaults = fullConfig?.settings ?? {};
    const termThemes = fullConfig?.termthemes ?? {};
    const [historyStatus, setHistoryStatus] = useState<string>("");
    const [clearingHistory, setClearingHistory] = useState(false);

    let settings: SettingsType;
    try {
        settings = JSON.parse(raw?.trim() || "{}");
        if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw Error();
    } catch {
        return (
            <p className="p-4">
                {t("Open Raw JSON to correct the settings file.", "请先切换到「原始 JSON」修正设置文件。")}
            </p>
        );
    }

    const current: SettingsType = { ...defaults, ...settings };
    const savedLanguage = defaults["app:language"] || "system";
    const draftLanguage = current["app:language"] || "system";
    const languagePendingSave = draftLanguage !== savedLanguage;

    const termThemeEntries = Object.entries(termThemes).sort(
        ([, a], [, b]) => (a?.["display:order"] ?? 0) - (b?.["display:order"] ?? 0)
    );

    function update(key: keyof SettingsType, value: boolean | string | number) {
        globalStore.set(model.fileContentAtom, JSON.stringify({ ...settings, [key]: value }, null, 2));
        model.markAsEdited();
    }

    async function handleClearAllHistory() {
        const confirmed = window.confirm(
            t(
                "Clear saved terminal output history across all local blocks? This clears Termove's local output database and runs SQLite checkpoint/vacuum, but cannot erase shell history files (e.g. ~/.bash_history) or OS swap.",
                "确定清除所有本地终端已保存的输出历史吗？这会清空 Termove 本地输出数据库并执行 SQLite checkpoint/vacuum，但不会清除 Shell 自带历史文件（如 ~/.bash_history）或系统页面文件。"
            )
        );
        if (!confirmed) {
            return;
        }
        setClearingHistory(true);
        setHistoryStatus("");
        try {
            await RpcApi.ClearTerminalOutputHistoryCommand(TabRpcClient, { all: true });
            setHistoryStatus(
                t(
                    "Saved terminal output history cleared from Termove's local database.",
                    "已从 Termove 本地数据库中清除保存的终端输出历史。"
                )
            );
        } catch (err) {
            setHistoryStatus(t(`Failed to clear history: ${err}`, `清除历史失败：${err}`));
        } finally {
            setClearingHistory(false);
        }
    }

    const selectClass =
        "rounded border border-border bg-panel px-2.5 py-1.5 text-sm text-primary focus:border-accent focus:outline-none";
    const inputClass =
        "rounded border border-border bg-panel px-2.5 py-1.5 text-sm text-primary focus:border-accent focus:outline-none";
    const sectionClass = "flex flex-col gap-3 rounded-lg border border-border bg-black/10 p-4";
    const rowClass = "flex flex-wrap items-center justify-between gap-2 text-sm";

    return (
        <section className="flex h-full flex-col gap-4 overflow-auto p-4 text-primary">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-black/10 px-3 py-2 text-xs text-secondary">
                <span role="status">
                    {changed
                        ? t("Unsaved changes — click Save (or Ctrl/Cmd+S) to apply.", "有未保存的更改 — 请点击右上角「保存」或按 Ctrl/Cmd+S 生效。")
                        : t("All settings saved.", "所有设置已保存。")}
                </span>
                {languagePendingSave && (
                    <span className="text-amber-300">
                        {t(
                            "Interface language will update across all panels after clicking Save.",
                            "点击「保存」后，全界面语言将同步切换。"
                        )}
                    </span>
                )}
            </div>

            {/* Appearance & Workspace */}
            <div className={sectionClass}>
                <h3 className="text-sm font-semibold">{t("Appearance & Workspace", "外观与工作区")}</h3>
                <label className={rowClass}>
                    <span>{t("Interface language", "界面语言")}</span>
                    <select
                        className={selectClass}
                        value={draftLanguage}
                        onChange={(e) => update("app:language", e.target.value)}
                    >
                        <option value="system">{t("Follow System", "跟随系统")}</option>
                        <option value="en">English</option>
                        <option value="zh">中文</option>
                    </select>
                </label>
                <label className={rowClass}>
                    <span>{t("Window theme", "窗口主题")}</span>
                    <select
                        className={selectClass}
                        value={current["window:theme"] || "dark"}
                        onChange={(e) => update("window:theme", e.target.value)}
                    >
                        <option value="system">{t("Follow System", "跟随系统")}</option>
                        <option value="dark">{t("Dark", "深色")}</option>
                        <option value="light">{t("Light", "浅色")}</option>
                    </select>
                </label>
                <label className={rowClass}>
                    <span>{t("Tab bar position", "标签栏位置")}</span>
                    <select
                        className={selectClass}
                        value={current["app:tabbar"] || "top"}
                        onChange={(e) => update("app:tabbar", e.target.value)}
                    >
                        <option value="top">{t("Top", "顶部")}</option>
                        <option value="left">{t("Left", "左侧")}</option>
                    </select>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={!!current["app:hidestatusbar"]}
                        onChange={(e) => update("app:hidestatusbar", e.target.checked)}
                    />
                    <span>{t("Hide bottom resource status bar", "隐藏底部资源状态栏")}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={current["preview:showhiddenfiles"] ?? true}
                        onChange={(e) => update("preview:showhiddenfiles", e.target.checked)}
                    />
                    <span>{t("Show hidden files (dotfiles) in Files", "在文件面板中显示隐藏文件")}</span>
                </label>
            </div>

            {/* Terminal Appearance & Behavior */}
            <div className={sectionClass}>
                <h3 className="text-sm font-semibold">{t("Terminal Appearance", "终端外观与字体")}</h3>
                <label className={rowClass}>
                    <span>{t("Terminal color theme", "终端配色主题")}</span>
                    <select
                        className={selectClass}
                        value={current["term:theme"] || "default-dark"}
                        onChange={(e) => update("term:theme", e.target.value)}
                    >
                        <option value="default-dark">{t("Default Dark", "默认深色")}</option>
                        {termThemeEntries.map(([key, theme]) => (
                            <option key={key} value={key}>
                                {theme?.["display:name"] || key}
                            </option>
                        ))}
                    </select>
                </label>
                <label className={rowClass}>
                    <span>{t("Terminal font family", "终端字体")}</span>
                    <input
                        type="text"
                        className={`${inputClass} w-56`}
                        placeholder="Hack, Cascadia Mono, monospace"
                        value={current["term:fontfamily"] ?? ""}
                        onChange={(e) => update("term:fontfamily", e.target.value)}
                    />
                </label>
                <label className={rowClass}>
                    <span>{t("Terminal font size", "终端字号")}</span>
                    <input
                        type="number"
                        className={`${inputClass} w-24`}
                        min={6}
                        max={64}
                        value={current["term:fontsize"] ?? 12}
                        onChange={(e) => {
                            if (e.currentTarget.validity.valid && e.currentTarget.value) {
                                update("term:fontsize", e.currentTarget.valueAsNumber);
                            }
                        }}
                    />
                </label>
                <label className={rowClass}>
                    <span>{t("Cursor style", "光标样式")}</span>
                    <select
                        className={selectClass}
                        value={current["term:cursor"] || "block"}
                        onChange={(e) => update("term:cursor", e.target.value)}
                    >
                        <option value="block">{t("Block", "方块")}</option>
                        <option value="underline">{t("Underline", "下划线")}</option>
                        <option value="bar">{t("Bar", "竖线")}</option>
                    </select>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={current["term:cursorblink"] ?? false}
                        onChange={(e) => update("term:cursorblink", e.target.checked)}
                    />
                    <span>{t("Blink terminal cursor", "终端光标闪烁")}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={!!current["term:copyonselect"]}
                        onChange={(e) => update("term:copyonselect", e.target.checked)}
                    />
                    <span>{t("Copy selected terminal text automatically", "选中终端文本时自动复制")}</span>
                </label>
            </div>

            {/* Shortcuts & Task Protection */}
            <div className={sectionClass}>
                <h3 className="text-sm font-semibold">{t("Shortcuts & Task Protection", "快捷键与任务保护")}</h3>
                <label className={rowClass}>
                    <div className="flex flex-col">
                        <span>{t("Shortcut scheme (Windows / Linux)", "快捷键方案（Windows / Linux）")}</span>
                        <span className="text-xs text-secondary">
                            {t(
                                "Terminal-first moves app shortcuts to Ctrl+Shift so Alt+D/F/B/W stay free for your shell.",
                                "「终端优先」将应用快捷键移至 Ctrl+Shift，保留 Alt+D/F/B/W 给 Shell 与 Readline。"
                            )}
                        </span>
                    </div>
                    <select
                        className={selectClass}
                        value={current["app:shortcutscheme"] || "terminal-first"}
                        onChange={(e) => update("app:shortcutscheme", e.target.value)}
                    >
                        <option value="terminal-first">{t("Terminal-first (Ctrl+Shift, Recommended)", "终端优先（Ctrl+Shift，推荐）")}</option>
                        <option value="legacy-alt">{t("Legacy Alt shortcuts", "旧版 Alt 快捷键")}</option>
                    </select>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={current["tab:protectrunningtasks"] ?? true}
                        onChange={(e) => update("tab:protectrunningtasks", e.target.checked)}
                    />
                    <span>
                        {t(
                            "Warn before closing tabs, panels, windows, or quitting with running tasks (Recommended)",
                            "关闭标签、面板、窗口或退出时如检测到运行中任务则提醒（推荐开启）"
                        )}
                    </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={!!current["tab:confirmclose"]}
                        onChange={(e) => update("tab:confirmclose", e.target.checked)}
                    />
                    <span>{t("Always ask before closing any tab (even when idle)", "每次关闭标签页前都询问（即使无运行任务）")}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={current["app:confirmquit"] ?? true}
                        onChange={(e) => update("app:confirmquit", e.target.checked)}
                    />
                    <span>{t("Ask before quitting Termove", "退出 Termove 前询问")}</span>
                </label>
            </div>

            {/* Security, Clipboard & Local Output Privacy */}
            <div className={sectionClass}>
                <h3 className="text-sm font-semibold">{t("Security, Privacy & Updates", "安全、隐私与更新")}</h3>
                <div className="flex flex-col gap-1 text-sm">
                    <label className="flex cursor-pointer items-center gap-2">
                        <input
                            type="checkbox"
                            checked={current["telemetry:enabled"] ?? false}
                            onChange={(e) => update("telemetry:enabled", e.target.checked)}
                        />
                        {t("Share usage statistics", "发送使用统计")}
                    </label>
                    <p className="pl-5 text-xs leading-5 text-secondary">
                        {StorePublisher
                            ? t("Statistics are off by default in the Microsoft Store edition. ", "微软商店版默认关闭使用统计。")
                            : t("New profiles send a first-open count by default. ", "新配置默认发送首次打开计数。")}
                        {t(
                            `When enabled, ${Publisher} uses Cloudflare Analytics Engine to measure feature use. Daily reports include a random installation ID, foreground, active and AI time, feature and command counts, platform and version. Reports exclude command text and file contents. Uncheck and save to stop reporting and clear pending totals and the local ID.`,
                            `开启后，${Publisher} 通过 Cloudflare Analytics Engine 了解功能使用情况。每日汇总包含随机安装编号、前台时长、活跃时长、AI 使用时长、功能和命令次数、平台及版本，不含命令正文和文件内容。取消勾选并保存后停止发送，清除待发送的汇总和本地统计编号。`
                        )}{" "}
                        <a
                            className="cursor-pointer text-accent hover:underline"
                            href={t("https://termove.nanmingtech.com/#privacy", "https://termove.nanmingtech.com/zh#privacy")}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {t("Privacy policy", "隐私政策")}
                        </a>
                    </p>
                </div>
                <label className={rowClass}>
                    <div className="flex flex-col">
                        <span>{t("Remote clipboard write (OSC 52)", "远端程序写入剪贴板（OSC 52）")}</span>
                        <span className="text-xs text-secondary">
                            {t(
                                "Focus-only blocks background tabs or unfocused windows from overwriting your clipboard.",
                                "「仅聚焦时允许」可阻止后台标签或未聚焦窗口静默改写剪贴板。"
                            )}
                        </span>
                    </div>
                    <select
                        className={selectClass}
                        value={current["term:osc52"] || "focus"}
                        onChange={(e) => update("term:osc52", e.target.value)}
                    >
                        <option value="off">{t("Off (Block all)", "禁止（全部拦截）")}</option>
                        <option value="focus">{t("Focused window & terminal only (Recommended)", "仅当前聚焦窗口与终端（推荐）")}</option>
                        <option value="always">{t("Always allow", "总是允许")}</option>
                    </select>
                </label>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input
                        type="checkbox"
                        className="mt-1"
                        checked={current["term:persistoutput"] ?? true}
                        onChange={(e) => update("term:persistoutput", e.target.checked)}
                    />
                    <div className="flex flex-col">
                        <span>{t("Save terminal output history locally (2 MiB ring buffer)", "将终端输出历史保存到本机数据库（2 MiB 环形缓冲）")}</span>
                        <span className="text-xs text-secondary">
                            {t(
                                "Turn off to keep new terminal output in memory only. Pre-existing saved history stays until you clear it below.",
                                "关闭后新的终端输出仅保留在内存中；已有历史需点击下方按钮手动清除。"
                            )}
                        </span>
                    </div>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        disabled={clearingHistory}
                        onClick={() => void handleClearAllHistory()}
                        className="cursor-pointer rounded border border-red-400/50 bg-red-500/10 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                        {clearingHistory
                            ? t("Clearing…", "正在清除…")
                            : t("Clear saved terminal output history…", "立即清除本地已保存的终端输出历史…")}
                    </button>
                    {historyStatus && (
                        <span role="status" className="text-xs text-secondary">
                            {historyStatus}
                        </span>
                    )}
                </div>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input
                        type="checkbox"
                        className="mt-1"
                        checked={!!current["autoupdate:installonquit"]}
                        onChange={(e) => update("autoupdate:installonquit", e.target.checked)}
                    />
                    <div className="flex flex-col">
                        <span>{t("Install verified updates automatically on quit", "退出时自动安装已验签更新")}</span>
                        <span className="text-xs text-secondary">
                            {zh
                                ? "仅当当前独立安装包具备有效数字签名校验时生效；未签名构建会自动降级为仅通知并提供 SHA-256 核对指引。"
                                : "Only active on builds with verified code-signature validation. Unsigned standalone builds notify only and direct you to SHA-256 checksums."}
                        </span>
                    </div>
                </label>
            </div>
        </section>
    );
}
