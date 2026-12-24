# 历史「验收不通过」与未决问题台账

本台账用于追踪 [docs/dev/README.md](README.md) 中历史标记为「验收不通过」的 15 份文档及 1 份「待实现」遗留项（共 16 项），**不改动任何历史文档或其原始验收状态**。

## 汇总表

| 编号 | 历史文档 | 原状态 | 后续去向 / 当前状态 | 说明 |
|---|---|---|---|---|
| 1 | [2026-12-18-05-store-submission-gaps](2026-12-18-05-store-submission-gaps.md) | 验收不通过 | 已由 [2026-12-19-01-store-publisher-in-workspace](2026-12-19-01-store-publisher-in-workspace.md) 补齐工作区署名；商店送审与 Electron/WebView 风险由 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 7、27 项）继续收口 | 升级至 Electron 45.8.2（Chromium 156）并移除默认布局中的 Web 面板；商店实际提审属外部操作。 |
| 2 | [2026-12-18-02-files-toolbar-one-row](2026-12-18-02-files-toolbar-one-row.md) | 验收不通过 | 已由 [2026-12-18-04](2026-12-18-04-files-path-popover.md) 修复路径浮层，并由 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 19、33 项）收口 | 去掉头部重复眼睛图标、修正列分隔符重叠与 `77 B` 单位、保持文件列表工具栏单行。 |
| 3 | [2026-12-15-02-windows-scrolling-pauses](2026-12-15-02-windows-scrolling-pauses.md) | 待实现 | 纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 8 项） | 桌面终端增加滚动期间写缓冲合并、CSS containment 与缓存静默窗口，并在 Windows 上重测 3,000 行滚动指标。 |
| 4 | [2026-12-15-01-android-drafts-and-windows-recovery](2026-12-15-01-android-drafts-and-windows-recovery.md) | 验收不通过 | 安卓草稿恢复已由 [2026-12-20-01](2026-12-20-01-global-audit-fixes.md) 验收通过；Windows 滚动与恢复由 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 4、8、24 项）收口 | 历史截图反映的安卓横屏编辑区过小已在第 24 项优化。 |
| 5 | [2026-12-14-04-recovery-and-mobile-gaps](2026-12-14-04-recovery-and-mobile-gaps.md) | 验收不通过 | 续接至 [2026-12-15-01](2026-12-15-01-android-drafts-and-windows-recovery.md) 及 [2026-12-20-01](2026-12-20-01-global-audit-fixes.md)，剩余性能与移动交互纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md) | 不通过原因集中于草稿恢复边界与终端性能复验。 |
| 6 | [2026-12-14-03-acceptance-regressions](2026-12-14-03-acceptance-regressions.md) | 验收不通过 | 续接至 [2026-12-14-04](2026-12-14-04-recovery-and-mobile-gaps.md) 与 [2026-12-20-01](2026-12-20-01-global-audit-fixes.md)，连接失败反馈纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 5 项） | 历史连接提示缺口已补齐显式错误横幅与操作按钮。 |
| 7 | [2026-12-14-02-desktop-design-patrol-fixes](2026-12-14-02-desktop-design-patrol-fixes.md) | 验收不通过 | 设计巡检遗留纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 13–17、22、23、29–33 项） | 统一文件面板视觉、单栏/宽屏布局、浅色主题、可访问性与工具栏。 |
| 8 | [2026-12-14-01-desktop-memory-and-startup-slimming](2026-12-14-01-desktop-memory-and-startup-slimming.md) | 验收不通过 | 纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 21、29 项） | 默认布局移除重型 Web/Sysinfo 面板，卸载 WebView 时主动释放资源，诊断面板同时区分私有内存与工作集并附三场景实测。 |
| 9 | [2026-12-13-03-cross-device-files](2026-12-13-03-cross-device-files.md) | 验收不通过 | 续接至 12-14-03、12-15-01、[2026-12-20-01](2026-12-20-01-global-audit-fixes.md) 及 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 19、24、32、33 项） | 桌面文件联动终端目录、横屏编辑与双栏传输体验均已补强。 |
| 10 | [2026-12-12-02-git-and-github-sync](2026-12-12-02-git-and-github-sync.md) | 验收不通过 | 桌面端已由 [2026-12-13-01-vscode-git-ui-redesign](2026-12-13-01-vscode-git-ui-redesign.md) 验收通过；iOS 只读边界在第 12 项与官网明确说明 | 桌面与安卓图形化 Git 已可用，iOS 明确标注只读范围。 |
| 11 | [2026-12-12-01-remote-reliability-fixes](2026-12-12-01-remote-reliability-fixes.md) | 验收不通过 | 远程工具箱空白已由 [2026-12-13-02](2026-12-13-02-remote-ops-panel-blank.md) 验收通过；SSH 失败提示、持久会话首条命令与中继自检纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 4、5、9、20 项） | 补齐连接失败显式反馈、会话重启先接续防吞输入、中继 TLS 自检与环回邀请说明。 |
| 12 | [2026-12-06-08-remove-waddle-name](2026-12-06-08-remove-waddle-name.md) | 验收不通过 | 后续已统一更名为 Termove（[2026-12-07-01](2026-12-07-01-termove-rename.md) 阶段 1 验收通过）；上游包署名与 `appId` 评估由 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 38 项）收口 | `author`/`NOTICE` 已更正，`appId` 迁移风险见 [appid-migration-assessment.md](../appid-migration-assessment.md)。 |
| 13 | [2026-11-23-02-product-ui-redesign](2026-11-23-02-product-ui-redesign.md) | 验收不通过（阶段 1、2） | 移动端视觉强调色对齐与触控会话操作纳入 [2026-12-23-01](2026-12-23-01-critique-fixes.md)（第 23、24、25 项） | 历史 CI 用例已转本地 Mac mini 验收，安卓强调色已对齐 Termove Green 并补齐触控会话栏。 |
| 14 | [2026-11-23-01-android-ci-green](2026-11-23-01-android-ci-green.md) | 验收不通过 | 已被 [2026-12-08-03-local-tests-only](2026-12-08-03-local-tests-only.md)（改用 Mac mini 本地检查）取代 | GitHub Actions 依仓库约束保持停用，本地检查脚本提供可追溯汇总。 |
| 15 | [2026-11-22-04-bundled-agents-and-accounts](2026-11-22-04-bundled-agents-and-accounts.md) | 验收不通过（阶段 1） | 阶段 1 Codex 集成已随后续 [2026-11-22-05](2026-11-22-05-codex-session-history.md) 与 0.1.0–0.4.2 交付；阶段 2/3（Claude Code、Antigravity）未实施 | 官网与 README 均已如实声明 Claude Code 与 Antigravity 尚未包含。 |
| 16 | [2026-11-22-01-ai-terminal](2026-11-22-01-ai-terminal.md) | 验收不通过（阶段 1） | 阶段 1 已由 2026-11-22-04 方向取代并演进为现行内置 AI + Codex 方案 | 历史早期方案记录保留原样。 |

## 发布阻断规则

自本台账建立起，任何公开发行前均需执行 [本地发布手册](../../apps/desktop/RELEASES.md#发布硬门禁) 中规定的阻断门禁：凡存在未修复的 P0/P1 安全或数据保护缺陷（终端误执行、首条命令静默丢失、无确认终止运行中任务、未签名安装包静默自动更新）或对应端本地检查未通过，一律暂停发布。
