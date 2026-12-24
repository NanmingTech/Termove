# 开发流程与需求文档

改动按大小分两档。小改动不写文档，大改动的需求放在这个目录。

| | 小改动（默认） | 大改动 |
|---|---|---|
| 适用 | 界面、文案、小 bug | 新功能、发布、数据和密钥、商店送审 |
| 需求 | 一句话，几项攒一起做 | 一页以内，写在本目录 |
| 检查 | 只测改到的那一端 | 只测改到的那一端 |
| 验收 | 用户看截图或试用，点头就提交 | 另开 Codex，只验关键几条，不重跑已通过的检查 |
| 没通过 | 原线程接着改 | 原线程接着改，不写新文档 |

- **检查**：在 Mac mini 的仓库根目录运行 `python3 scripts/local-checks.py <端>`，端可写 `android`、`desktop`、`website`，可以写多个（可加 `--summary-json <路径>` 导出结构化结果摘要）。整套检查只在发布前跑一次。环境和耗时见[本地检查说明](../../README.md#mac-mini-本地检查)，发布步骤与硬门禁见[本地发布手册](../../apps/desktop/RELEASES.md#发布硬门禁)。
- **未决缺陷台账**：历史「验收不通过」文档保持原始状态不改写，统一在 [open-defects.md](open-defects.md) 追踪去向与阻塞项。
- **轻量证据约束**：新增验收与回归证据优先使用文本断言、结构化 JSON 日志或单张裁切/压缩图（WebP/精简 PNG），避免将整套未压缩全屏截图批量提交进 Git；既有历史 `docs/dev/screenshots/` 资产保持原样不删。
- **记录**：只写结论，不贴过程和逐项耗时。
- **分阶段**：大改动可以分几个阶段，每做完一个停下来验收。状态写成「已实现（阶段 N）」，通过后改成「待实现（阶段 N+1）」，全部通过才是「验收通过」。

Claude 侧用 `/dev` skill（[.claude/skills/dev/SKILL.md](../../.claude/skills/dev/SKILL.md)），实现者的规则在 [AGENTS.md](../../AGENTS.md)。2026-12-20 以前的文档按旧流程写，保留原样。

## 文件命名

`YYYY-MM-DD-NN-简短英文名.md`，NN 是当天的序号，从 01 开始。例：`2026-11-20-01-codex-approvals.md`。

新文档从 [_template.md](_template.md) 复制。

## 状态

| 状态 | 含义 | 谁改 |
|---|---|---|
| 待实现 | 需求写好，等实现。这个阶段需求还能改 | 提需求的人 |
| 已实现 | 实现完成，改到的端检查通过，实现说明已写 | 实现者 |
| 验收通过 | 「怎样算做好」都做到了 | 验收者 |
| 验收不通过 | 有没做到的，原实现线程接着改，改完回到「已实现」 | 验收者 |
| 已取消 | 方向改了，不再做；写明被哪份取代 | 提需求的人 |

进入「已实现」后，需求部分不再改。

## 索引

| 文档 | 标题 | 状态 | 上一份 |
|---|---|---|---|
| [2026-12-24-02-desktop-statistics](2026-12-24-02-desktop-statistics.md) | 桌面端使用统计移入设置 | 已实现 | [商店版隐私说明](2026-12-18-05-store-submission-gaps.md) |
| [2026-12-24-01-release-050](2026-12-24-01-release-050.md) | Termove 0.5.0 全网发布 | 待实现 | [39 项整改](2026-12-23-01-critique-fixes.md) |
| [2026-12-23-01-critique-fixes](2026-12-23-01-critique-fixes.md) | Termove 0.4.2 批评报告 39 项整改 | 验收不通过 | [全局体检与集中修复](2026-12-20-01-global-audit-fixes.md) |
| [2026-12-20-01-global-audit-fixes](2026-12-20-01-global-audit-fixes.md) | 全局体检与安全、发布、体验与工程卫生集中修复 | 验收通过 | [安卓只发布带 Codex 的安装包](2026-12-19-04-android-single-apk.md) |
| [2026-12-19-04-android-single-apk](2026-12-19-04-android-single-apk.md) | 安卓只发布带 Codex 的安装包 | 已实现 | [安卓版本显示](2026-12-19-03-android-version-label.md) |
| [2026-12-19-03-android-version-label](2026-12-19-03-android-version-label.md) | 安卓「关于」统一显示 Termove 和版本号 | 已实现 | [安卓关于与抽屉](2026-12-19-02-android-about-and-drawer.md) |
| [2026-12-19-02-android-about-and-drawer](2026-12-19-02-android-about-and-drawer.md) | 安卓设置收起「关于」详情，终端主界面右滑打开导航抽屉 | 已实现 | 无 |
| [2026-12-19-01-store-publisher-in-workspace](2026-12-19-01-store-publisher-in-workspace.md) | Windows 商店版默认工作区的发布者署名与「关于」一致 | 验收通过 | [Windows 商店版送审前补齐](2026-12-18-05-store-submission-gaps.md) |
| [2026-12-18-05-store-submission-gaps](2026-12-18-05-store-submission-gaps.md) | Windows 商店版送审前补齐：个人发布者署名、隐私说明，重新打包 | 验收不通过 | [Windows 版上架 Microsoft Store（阶段一）](2026-12-18-03-windows-microsoft-store.md) |
| [2026-12-18-04-files-path-popover](2026-12-18-04-files-path-popover.md) | Files 窄栏里展开的完整路径留在 Files 面板旁边，不盖住隔壁面板 | 验收通过 | [桌面端 Files 面板顶部改成一行](2026-12-18-02-files-toolbar-one-row.md) |
| [2026-12-18-03-windows-microsoft-store](2026-12-18-03-windows-microsoft-store.md) | Windows 版上架 Microsoft Store，装的时候不再弹 SmartScreen 拦截 | 已实现（阶段二） | [Termove 0.4.1 发行](2026-12-17-01-release-0-4-1.md) |
| [2026-12-18-02-files-toolbar-one-row](2026-12-18-02-files-toolbar-one-row.md) | 桌面端 Files 面板顶部改成一行 | 验收不通过 | 无 |
| [2026-12-18-01-ios-first-release](2026-12-18-01-ios-first-release.md) | Termove iOS 首版：可装到 iPhone、iPad 上的远程客户端，走到内部 TestFlight | 验收通过（阶段一） | 无 |
| [2026-12-17-01-release-0-4-1](2026-12-17-01-release-0-4-1.md) | Termove 0.4.1 发行：macOS 包签名并通过 Apple 公证 | 验收通过 | [Termove 0.4.0 统一发行](2026-12-16-01-release-0-4-0.md) |
| [2026-12-16-01-release-0-4-0](2026-12-16-01-release-0-4-0.md) | Termove 0.4.0 统一发行 | 已实现 | [Termove 0.3.0 统一发行](2026-12-13-04-release-0-3-0.md) |
| [2026-12-15-02-windows-scrolling-pauses](2026-12-15-02-windows-scrolling-pauses.md) | Windows 四标签恢复后翻阅长输出时减少明显停顿 | 待实现 | [保留 Android 旋转前的中继文件草稿，复验 Windows 恢复性能和目录链接](2026-12-15-01-android-drafts-and-windows-recovery.md) |
| [2026-12-15-01-android-drafts-and-windows-recovery](2026-12-15-01-android-drafts-and-windows-recovery.md) | 保留 Android 旋转前的中继文件草稿，复验 Windows 恢复性能和目录链接 | 验收不通过 | [修复异常恢复丢稿与上传中关窗，补验终端性能和移动端跨机操作](2026-12-14-04-recovery-and-mobile-gaps.md) |
| [2026-12-14-04-recovery-and-mobile-gaps](2026-12-14-04-recovery-and-mobile-gaps.md) | 修复异常恢复丢稿与上传中关窗，补验终端性能和移动端跨机操作 | 验收不通过 | [跨设备重复保存、Windows 恢复、连接提示及跨端回归](2026-12-14-03-acceptance-regressions.md) |
| [2026-12-14-03-acceptance-regressions](2026-12-14-03-acceptance-regressions.md) | 跨设备重复保存、Windows 恢复、连接提示及跨端回归 | 验收不通过 | [跨设备文件](2026-12-13-03-cross-device-files.md)、[桌面内存与启动](2026-12-14-01-desktop-memory-and-startup-slimming.md)、[桌面设计巡检](2026-12-14-02-desktop-design-patrol-fixes.md) |
| [2026-12-14-02-desktop-design-patrol-fixes](2026-12-14-02-desktop-design-patrol-fixes.md) | 桌面端使用者设计巡检问题修复 | 验收不通过 | [跨设备文件浏览与传输](2026-12-13-03-cross-device-files.md)、[桌面端内存与启动瘦身](2026-12-14-01-desktop-memory-and-startup-slimming.md) |
| [2026-12-14-01-desktop-memory-and-startup-slimming](2026-12-14-01-desktop-memory-and-startup-slimming.md) | 桌面端内存占用与启动速度瘦身 | 验收不通过 | [跨设备终端与远程运维](2026-12-11-01-terminal-workflows.md)、[跨设备文件浏览与传输](2026-12-13-03-cross-device-files.md) |
| [2026-12-13-03-cross-device-files](2026-12-13-03-cross-device-files.md) | 跨设备文件浏览、预览、双向传输与轻量编辑 | 验收不通过 | [跨设备终端与远程运维](2026-12-11-01-terminal-workflows.md)、[Git 面板重做](2026-12-13-01-vscode-git-ui-redesign.md)、[远程工具箱空白修复](2026-12-13-02-remote-ops-panel-blank.md) |
| [2026-12-13-04-release-0-3-0](2026-12-13-04-release-0-3-0.md) | Termove 0.3.0 统一发行 | 已实现 | [Termove 0.2.0 统一发行](2026-12-11-04-release-0-2-0.md) |
| [2026-12-13-02-remote-ops-panel-blank](2026-12-13-02-remote-ops-panel-blank.md) | 桌面远程运维工具箱打开后是空白的（12-12-01 没做到的部分） | 验收通过 | [远程可靠性修复](2026-12-12-01-remote-reliability-fixes.md) |
| [2026-12-13-01-vscode-git-ui-redesign](2026-12-13-01-vscode-git-ui-redesign.md) | Git 面板界面与交互重做：真正对齐 VS Code 源代码管理体验 | 验收通过 | [图形化 Git 与 GitHub 同步](2026-12-12-02-git-and-github-sync.md) |
| [2026-12-12-02-git-and-github-sync](2026-12-12-02-git-and-github-sync.md) | 桌面与手机端图形化 Git 源代码管理及 GitHub 同步 | 验收不通过 | [桌面右侧面板布局](2026-12-09-03-desktop-right-panel-layout.md)、[产品体验改进](2026-12-11-03-product-feedback.md) |
| [2026-12-12-01-remote-reliability-fixes](2026-12-12-01-remote-reliability-fixes.md) | 远程工具箱、SSH 连接、持久会话宿主与移动端远程连接的可靠性修复 | 验收不通过 | [Termove 0.2.0 统一发行](2026-12-11-04-release-0-2-0.md)、[产品体验改进](2026-12-11-03-product-feedback.md) |
| [2026-12-11-04-release-0-2-0](2026-12-11-04-release-0-2-0.md) | Termove 0.2.0 统一发行 | 已实现 | [产品体验改进](2026-12-11-03-product-feedback.md) |
| [2026-12-11-03-product-feedback](2026-12-11-03-product-feedback.md) | 桌面、移动端和团队协作的使用体验改进 | 验收通过 | [跨设备终端与个人 AI](2026-12-11-01-terminal-workflows.md)、[右侧 AI](2026-12-11-02-desktop-ai-right.md) |
| [2026-12-11-02-desktop-ai-right](2026-12-11-02-desktop-ai-right.md) | 桌面 AI 默认从右侧打开 | 验收通过 | [桌面个人 AI 入口](2026-12-11-01-terminal-workflows.md) |
| [2026-12-11-01-terminal-workflows](2026-12-11-01-terminal-workflows.md) | 跨设备终端、个人 AI 和远程运维工作区 | 验收通过 | [跨设备会话](2026-12-06-04-cross-device-sessions.md)、[移动端账号](2026-11-22-04-bundled-agents-and-accounts.md) |
| [2026-12-10-03-feedback-recipient](2026-12-10-03-feedback-recipient.md) | 官网反馈投递至指定公司邮箱 | 已实现 | [2026-12-08-01](2026-12-08-01-website-feedback-nanming-mail.md) |
| [2026-12-10-02-usage](2026-12-10-02-usage.md) | 按安装查看使用时长与功能 | 验收通过 | [2026-12-10-01](2026-12-10-01-first-open.md) |
| [2026-12-10-01-first-open](2026-12-10-01-first-open.md) | Termove 0.1.1 首次打开计数与发布 | 验收通过 | [2026-12-09-07](2026-12-09-07-unified-version-0-1-0.md) |
| [2026-12-09-09-nanming-github-migration](2026-12-09-09-nanming-github-migration.md) | GitHub 迁到 NanmingTech，官网与应用链接同步更新 | 已实现 | [2026-12-09-08](2026-12-09-08-public-source-first-commit.md) |
| [2026-12-09-08-public-source-first-commit](2026-12-09-08-public-source-first-commit.md) | 公开 0.1.0 源码，并从首次提交重新开始 | 已实现 | [2026-12-09-07](2026-12-09-07-unified-version-0-1-0.md) |
| [2026-12-09-07-unified-version-0-1-0](2026-12-09-07-unified-version-0-1-0.md) | 今天的版本统一为 0.1.0，并同步 GitHub 和官网 | 已实现 | [2026-12-09-06](2026-12-09-06-web-homepage.md) |
| [2026-12-09-06-web-homepage](2026-12-09-06-web-homepage.md) | 网页默认打开 Termove 官网 | 已实现 | [2026-12-09-04](2026-12-09-04-default-files-and-panel-close.md) |
| [2026-12-09-05-files-reopen-layout-and-local-path](2026-12-09-05-files-reopen-layout-and-local-path.md) | Files 重开保留原有布局，正确读取 Mac 本地路径 | 已实现 | [2026-12-09-04](2026-12-09-04-default-files-and-panel-close.md) |
| [2026-12-09-04-default-files-and-panel-close](2026-12-09-04-default-files-and-panel-close.md) | 默认左侧打开 Files，关闭 Web 后保持 Git 右栏位置 | 已实现 | [2026-12-09-03](2026-12-09-03-desktop-right-panel-layout.md) |
| [2026-12-09-03-desktop-right-panel-layout](2026-12-09-03-desktop-right-panel-layout.md) | 修复 Git、网页右侧面板尺寸与连续打开布局，并合并现有修复发布安装 | 已实现 | 无 |
| [2026-12-08-05-session-helper-takeover](2026-12-08-05-session-helper-takeover.md) | 修复 Windows 接管 Mac 持久会话时的 helper 路径和命令参数 | 已实现 | [2026-12-06-04](2026-12-06-04-cross-device-sessions.md) |
| [2026-12-09-02-shared-session-tui-display](2026-12-09-02-shared-session-tui-display.md) | 跨设备会话里跑 Codex 这类程序，画面要和本地终端一样干净：现在会重复、叠行 | 已实现 | 无（问题出在 [2026-12-06-04](2026-12-06-04-cross-device-sessions.md)） |
| [2026-12-09-01-local-release-packaging](2026-12-09-01-local-release-packaging.md) | 发布改成本地打包：安装包在我们自己的电脑上打，再传到 GitHub 的公开发布仓库，GitHub 上不再跑打包 | 已实现 | 无（在 [2026-12-08-04](2026-12-08-04-windows-checks-and-release.md) 之后做） |
| [2026-12-08-04-windows-checks-and-release](2026-12-08-04-windows-checks-and-release.md) | 测试和发布加上 Windows：Alienware 本地跑 Windows 检查，和 Mac mini 互相接管会话，发布同时覆盖 macOS 和 Windows（Linux 最后做） | 已取消（被 [2026-12-09-01](2026-12-09-01-local-release-packaging.md) 取代） | 无（在 [2026-12-08-03](2026-12-08-03-local-tests-only.md) 验收之后做） |
| [2026-12-08-03-local-tests-only](2026-12-08-03-local-tests-only.md) | 测试只在 Mac mini 本地跑：开发和验收流程不再等 GitHub 上的自动检查 | 已实现 | [2026-12-08-02](2026-12-08-02-private-source-public-releases.md) |
| [2026-12-08-02-private-source-public-releases](2026-12-08-02-private-source-public-releases.md) | 源码不再公开，发布照常：主仓库改私有，安装包、更新和许可证要求的源码继续公开提供 | 验收通过 | 无 |
| [2026-12-08-01-website-feedback-nanming-mail](2026-12-08-01-website-feedback-nanming-mail.md) | 官网意见反馈改用南溟科技的公司邮箱收发，不再经过个人 Gmail | 已实现 | [2026-12-06-12](2026-12-06-12-website-feedback.md) |
| [2026-12-07-02-website-seo-geo-termove](2026-12-07-02-website-seo-geo-termove.md) | 官网让搜索引擎和大模型找得到、说得对：Termove 是南溟科技的跨设备 AI 终端，不和同名、近名的产品混在一起（2 个阶段） | 验收通过 | [2026-12-06-03](2026-12-06-03-website-seo-geo.md)（取代它；在 2026-12-07-01 阶段 1 之后做） |
| [2026-12-07-01-termove-rename](2026-12-07-01-termove-rename.md) | 改名 Termove：TermBay 一个不留，仓库、官网、安卓、桌面、远程主机、文档和本机目录全部换成 Termove（2 个阶段） | 阶段 1 验收通过（已上线；反馈收件和实机 5 项待用户确认） | 无 |
| [2026-12-06-12-website-feedback](2026-12-06-12-website-feedback.md) | 官网底部加「意见反馈」：访客写几句话点发送，直接发到我们的邮箱（国际版和国内版） | 已实现 | 无 |
| [2026-12-06-11-website-sync-takeover-downloads](2026-12-06-11-website-sync-takeover-downloads.md) | 官网改版：先讲清会话跨设备接着用、安卓手机接管电脑上的会话两个卖点，下载区按访客设备推荐、重做得好看 | 已取消（被 [2026-12-07-02](2026-12-07-02-website-seo-geo-termove.md) 与 [2026-12-11-01](2026-12-11-01-terminal-workflows.md) 取代） | 无（在 [2026-12-06-10](2026-12-06-10-website-download-count.md) 之后做） |
| [2026-12-06-10-website-download-count](2026-12-06-10-website-download-count.md) | 官网下载按钮先经过官网再到 GitHub，记下每次点击，按天、按安装包能看到官网带来的下载 | 已实现 | 无 |
| [2026-12-06-09-android-ci-green-after-rename](2026-12-06-09-android-ci-green-after-rename.md) | 改名之后 GitHub 上安卓检查全部通过：国际版构建、国际版 allow 组的文件查看测试 | 已实现 | [2026-12-06-08](2026-12-06-08-remove-waddle-name.md) |
| [2026-12-06-08-remove-waddle-name](2026-12-06-08-remove-waddle-name.md) | 旧名称 Waddle 一个不留：安卓应用标识、桌面和远程主机的数据与命令、源码文档、官网托管全部换成 TermBay | 验收不通过 | [2026-12-06-07](2026-12-06-07-termbay-rebrand.md) |
| [2026-12-06-07-termbay-rebrand](2026-12-06-07-termbay-rebrand.md) | TermBay 全平台更名与主标 | 已实现 | [品牌提案](2026-12-06-05-brand-name-and-logo.md) |
| [2026-12-06-06-remote-connection-picker](2026-12-06-06-remote-connection-picker.md) | 远程连接优先选择已保存主机 | 已实现 | [2026-12-06-04](2026-12-06-04-cross-device-sessions.md) |
| [2026-12-06-05-brand-name-and-logo](2026-12-06-05-brand-name-and-logo.md) | 新品牌名称与主 Logo：面向跨设备 AI 终端工作区 | 已实现 | 无 |
| [2026-12-06-04-cross-device-sessions](2026-12-06-04-cross-device-sessions.md) | SSH 持久会话跨设备接管：直连、经 Mac 跳板、Mac 本机，以及 Tailscale 引导 | 已实现 | 无 |
| [2026-12-06-03-website-seo-geo](2026-12-06-03-website-seo-geo.md) | 官网让搜索引擎和大模型找得到：网址声明、robots、sitemap、llms.txt、404、结构化数据、分享卡片、常见问答，再接上访问统计（2 个阶段） | 已取消（被 [2026-12-07-02](2026-12-07-02-website-seo-geo-termove.md) 取代） | 无（在 2026-12-06-02 验收通过之后做） |
| [2026-12-06-02-website-terminal-style](2026-12-06-02-website-terminal-style.md) | 官网换成终端产品的样子：近黑底、等宽字体、截图装进终端窗口 | 已实现 | 无（在 2026-12-06-01 之后做） |
| [2026-12-06-01-website-company-link](2026-12-06-01-website-company-link.md) | 官网页脚的「南溟科技」能点到公司主页 nanmingtech.com | 已实现 | 无 |
| [2026-12-05-01-website-online](2026-12-05-01-website-online.md) | TermBay 官网上线：termbay.nanmingtech.com（国际版） | 已实现 | 无 |
| [2026-11-29-04-android-ci-python-draft](2026-11-29-04-android-ci-python-draft.md) | GitHub 上国际版设备测试里的「Python 命令确认」用例要稳定通过（29-01、29-03 没做到的部分） | 验收通过 | [2026-11-29-03](2026-11-29-03-android-packages-fixes.md)、[2026-11-29-01](2026-11-29-01-android-python.md) |
| [2026-11-29-03-android-packages-fixes](2026-11-29-03-android-packages-fixes.md) | 软件包收尾：pkg 装过 numpy 后 pip 提示一致、设备测试照样通过，卸载和全部清掉的提示说清楚（29-01、29-02 没做到的部分） | 验收通过 | [2026-11-29-02](2026-11-29-02-android-packages.md)、[2026-11-29-01](2026-11-29-01-android-python.md) |
| [2026-11-29-02-android-packages](2026-11-29-02-android-packages.md) | 安卓版能装软件包：一条命令装 Node、ffmpeg、SSH 等工具，Codex 也能自己装 | 验收通过 | 无（在 2026-11-29-01 之后做） |
| [2026-11-29-01-android-python](2026-11-29-01-android-python.md) | 安卓版装上就能用 Python：终端里直接敲 python，pip 能装常用的纯 Python 库 | 验收通过 | 无 |
| [2026-11-24-01-android-ci-green-international](2026-11-24-01-android-ci-green-international.md) | GitHub 上国际版设备测试也要全部通过（23-01、23-02 没做到的部分） | 已取消（被 [2026-12-08-03](2026-12-08-03-local-tests-only.md) 取代） | [2026-11-23-01](2026-11-23-01-android-ci-green.md)、[2026-11-23-02](2026-11-23-02-product-ui-redesign.md) |
| [2026-11-23-04-website-all-platforms](2026-11-23-04-website-all-platforms.md) | 官网改成全平台：macOS、Windows、Linux 和安卓手机都能用的 AI 终端 | 验收通过 | 无（扩展 2026-11-23-03） |
| [2026-11-23-03-website-framework](2026-11-23-03-website-framework.md) | TermBay 官网首页框架：默认英文、可切中文，样子跟 App 设计规范走 | 验收通过 | 无（在 2026-11-23-02 之后做） |
| [2026-11-23-02-product-ui-redesign](2026-11-23-02-product-ui-redesign.md) | 安卓界面整体重做：看起来像一个专业的终端产品，不像 AI 拼出来的（2 个阶段） | 验收不通过（阶段 1、2） | 无（在 2026-11-23-01 之后、04 阶段 2 之前做） |
| [2026-11-23-01-android-ci-green](2026-11-23-01-android-ci-green.md) | GitHub 上的安卓设备测试四种组合全部通过 | 验收不通过 | [2026-11-22-04](2026-11-22-04-bundled-agents-and-accounts.md)（阶段 1） |
| [2026-11-22-05-codex-session-history](2026-11-22-05-codex-session-history.md) | Codex 对话页选择历史 session，恢复消息并在原目录继续聊 | 验收通过 | 2026-11-22-04（阶段 1 补充） |
| [2026-11-22-04-bundled-agents-and-accounts](2026-11-22-04-bundled-agents-and-accounts.md) | 安装包里带上 Codex、Claude Code、Antigravity，在终端里敲命令打开，设置里统一登录账号；国内版能一键去掉（3 个阶段） | 验收不通过（阶段 1） | 2026-11-22-01；取代 02、03 |
| [2026-11-22-03-repo-without-codex-packages](2026-11-22-03-repo-without-codex-packages.md) | 仓库里不放 Codex 安装包，GitHub 上的安卓检查全部通过 | 已取消（被 04 取代） | [2026-11-22-01](2026-11-22-01-ai-terminal.md) |
| [2026-11-22-02-extensions](2026-11-22-02-extensions.md) | 扩展：Codex、Claude Code 等工具按需下载安装（2 个阶段） | 已取消（被 04 取代） | 无（在 2026-11-22-01 阶段 1 之后做） |
| [2026-11-22-01-ai-terminal](2026-11-22-01-ai-terminal.md) | TermBay 改成 AI 终端：安装包不带 Codex，内置 AI 可选 DeepSeek 等国内模型（2 个阶段） | 验收不通过（阶段 1） | 无 |

当前进度（2026-11-23）：方向定为 **AI 终端，能用的 AI 都带上**。国际版安装包里直接带 Codex、Claude Code、Antigravity，加上 01 做好的内置 AI（DeepSeek、通义千问、Kimi、智谱、OpenAI 兼容），设置里有统一的「账号」页；以后出国内版，同一份代码一键去掉海外工具。01 阶段 1（去掉 Codex、加内置 AI）已推到 main，验收不通过；02（扩展下载）、03（仓库不放 Codex 包）已取消，由 04 取代。04 阶段 1 验收不通过（2026-11-23）：功能在模拟器上都做到了，真机和真实账号的项沿用实现者在 Fold7 上的记录，代码已推到 main（5859731d）；GitHub 上 Desktop checks 和安卓两种构建通过，安卓设备测试失败（国内版允许组 2 个导航用例，其余三组被取消），另提 2026-11-23-01 让设备测试稳定通过；2026-11-23-02 安卓界面整体重做（同事反馈"太 AI 了"）排在 23-01 之后；04 阶段 2（Claude Code）在界面重做之后做，直接用新的设计规范。05 补充的 Codex 历史 session 入口已实现并在 Fold7 验证，待验收。阶段 2、3 未实施，01 阶段 2 等 04 做完再说。之前的需求文档（2026-11-19-01 到 2026-11-21-07）已删除，需要时在 git 历史里找。

本轮实现补充（2026-11-23）：23-01 已实现产品 cwd / 导航修复与不取消其余组合的 CI 矩阵；23-02 阶段 1、2 已一次完成，设计规范与改前/改后截图已归档。本地 API 35 ARM64 四组合各 61 测试、0 失败，两种发行版的 ARM64 / x86_64 构建、lint 与宿主单测通过；桌面既有检查通过，未改桌面源码。仅使用 Youzai_API_35，以 wm size/density 模拟 Fold7 展开/合上；未使用真机或真实账号/Key。未提交、推送或切换分支，GitHub 连续两次全绿仍待提交后验收；04 阶段 2、3 未实施。

验收（2026-11-24）：23-01、23-02（阶段 1、2）、05 的代码已提交并推到 main（`d86eb49a`）。**05 验收通过**；真实登录下的恢复沿用实现者的 Fold7 记录，待用户在手机上确认。**23-01、23-02 验收不通过**：本地四组设备测试、构建、桌面都通过，界面重做在模拟器上逐项看过，功能都在。但 GitHub 上国际版两组设备测试失败：新账号页在小屏上要往下滑，测试没跟上；另有一个看图片用例超时。国内版两组、两种构建、Desktop checks 通过。没做到的部分另提 2026-11-24-01，界面小问题另提打磨需求。Fold7 锁屏，真机布局待用户看。

验收（2026-11-29）：29-01（安卓带 Python）、29-02（`pkg` 装软件包）一起实现、一起验收，只用 TermBay_API_35，Fold7 没连。**29-01 功能都做到**（看到 CI 后改为验收不通过，见下一段）：任意目录 python、交互模式、pip 装 requests / openpyxl、numpy 走 pip 时的提示、强停和覆盖安装后还在、Codex 用 Python 生成命令和解释报错都做到；内置模型的两项没有 Key，需用户验。**29-02 验收不通过**：装 Node、ffmpeg、SSH、zip / unzip、NumPy，程序再启动程序，Codex 自己装包，持久化和 `pkg reset` 都在模拟器上做到了；但设备上用 pkg 装过 numpy 后，`pip install numpy` 提示自相矛盾且退出码 0，两个 Python 设备测试失败；另有卸载后旧终端的提示、`pkg reset` 的文案两个小问题，见 29-02 的验收记录。没做到的部分另提 [2026-11-29-03](2026-11-29-03-android-packages-fixes.md)。

CI（2026-11-29，`2a25b287`）：Android 两种构建、国内版两组设备测试通过；国际版两组失败。账号页两条是 24-01 的老问题；新增失败是 29-01 的 Python 命令确认用例（国际版 allow 组），所以 **29-01 也改为验收不通过**，这一条并入 29-03。Desktop checks 这次没触发。29-03 已交给 Codex 实现。

验收（2026-11-29，29-03）：Codex 修完 29-03（pkg 装过 numpy 后 pip 提示一致、旧终端也提示找不到命令、reset 说清清掉和保留了什么、CI 上的 Python 命令确认用例），验收通过；29-01、29-02 没做到的项一起复验，推送前三份都写成了验收通过。两种发行版按 5 步顺序跑的设备测试全部通过（完整套各 74 项）。只用 TermBay_API_35，Fold7 没连；内置模型的项没有 Key，需用户验。CI 结果见 29-03 的记录。

CI（`2277b349`）：国际版 allow 组的 `pythonDraftRunsOnlyAfterConfirmation` 又失败了（国际版 deny 组、国内版两组通过；账号页两条老问题归 24-01）。所以 **29-02 验收通过**，**29-01、29-03 验收不通过**，这一条另提 [2026-11-29-04](2026-11-29-04-android-ci-python-draft.md)。Python、pip、pkg 的功能本身在 App 里都做到了。

验收（2026-11-29，29-04）：Codex 查到 CI 上那条 Python 命令确认用例失败的原因是命令编辑框在小屏上会被面板的滚动区域裁掉，App 没把它滚回来；改成获得焦点、键盘或编辑框高度变化后把编辑框滚进可见区域，加了三条回归。本地两种发行版原尺寸完整套各 77 项 0 失败，小屏（320x640、160dpi）复现用例 10 遍里新回归失败 1 遍，记在 29-04。国际版「问 AI」手动验过：命令可编辑，回车、点「运行命令」都只运行一次；国内版没 Key，需用户验。CI（`cea76154`）：Python 命令确认用例和新回归在四组都通过，失败的只有归 24-01 的账号页两条。所以 **29-01、29-03、29-04 都验收通过**。

状态整理（2026-12-20）：当前对外版本为 **0.4.1**，桌面（macOS 已签名公证、Windows、Linux）、安卓、官网与 iOS 首版（阶段一验收通过）均已对齐；测试与发布全部在 Mac mini 和 Alienware 本地执行，GitHub Actions 保持停用。2026-12-19-02～04 已实现安卓关于页收起、右滑抽屉、版本文案统一与单 APK 发布准备；[2026-12-20-01](2026-12-20-01-global-audit-fixes.md) 的安卓草稿恢复、桌面只读文件保存、终端初始输出和官网部署四项回修于 2026-12-21 复验通过。早先已被取代的 `2026-11-24-01`、`2026-12-06-11`、`2026-12-08-04` 已改标「已取消」，目前未决「待实现」需求为 [2026-12-15-02](2026-12-15-02-windows-scrolling-pauses.md)（Windows 长输出滚动停顿）。
