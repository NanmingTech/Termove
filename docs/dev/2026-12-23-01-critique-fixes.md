# Termove 0.4.2 批评报告 39 项整改

- 状态：验收不通过
- 日期：2026-12-23
- 上一份：[全局体检与集中修复](2026-12-20-01-global-audit-fixes.md)
- 涉及：桌面端（Windows、macOS、Linux）、Android、iOS、官网、共享会话及本地发布流程

## 现在的样子

12 月 23 日的 Termove 批评报告列出 39 项问题。Windows 0.4.2 有操作记录，移动端和部分性能结论来自历史证据。以原报告第 1–39 条为追踪编号，复核意见只作补充。

## 要做什么

由 Antigravity 在当前工作区逐项修复，Codex 独立验收。覆盖所有编号和各自子问题。对历史现象、推断或产品判断，复测并解决实际使用困难，保留可核查证据。未验证及外部依赖未满足的项明确列为未完成。

## 不做

不发布、送审、购买证书、定价收费、开放公网或启用云端工作流。不替换现有签名身份，不清理用户数据，不修改历史验收结论，不覆盖工作区已有改动。

## 怎样算做好

- 1–5、11、34：误关有保护，连接弹窗不向终端漏输入，普通与可接续任务清晰，恢复不吞命令、不抢控制权，SSH 失败明确显示当前主机，剪贴板和 Shell 快捷键可控。
- 6–8、10、21：独立版安全更新有可信校验和失败保护，网页内核受支持，输出留存可控，Windows 长输出滚动及分场景内存经复测并改善。
- 9、12、20、24、25：手机配对和访客接入可按引导完成，明确权限、可用性和网络前提，横屏键盘下能编辑，会话操作有触摸入口。
- 13–19、22、23、29–33：修正工作区挤压、会话入口与标题、设置、错误反馈、目录联动、键盘读屏、主题、引导、帮助、监控和文件操作，覆盖中英文和窄屏。
- 26–28、35–39：官网图文、发布者、版本迁移、产品价值和费用边界清晰，保留上游归属，减轻截图负担并能追踪本地检查及未结缺陷。
- 按仓库规则检查改动端，逐项给出改动、试用方法、检查结论和遗留问题，附必要的脱敏证据。验收未通过在原会话返修。

---

## 实现说明（实现者填写）

- 改了什么（按原报告 1–39 逐条结论）：
  1. **误关活动任务保护**：进程树/前台子进程检测解耦「是否存在非忽略子进程」与「安全可执行名提取」（中文进程名或取名失败均触发保护且仅显示泛称，拦截 `$` 变量/参数/赋值避免泄露）；`collectTargetBlockIds` / `InspectRunningTasks` 在 DB 查询失败时传播错误触发状态未知确认，未启用 shell 集成且无本地 PID 的非持久远端终端同样保守提示（`runningtasks.go`、`runningtasks_test.go`）；标签/区块/窗口/退出全链路默认保护且安全失败默认「取消」（`emain-taskguard.ts`、`emain-window.ts`、`emain.ts`、`tabbar.tsx`）。
  2. **连接弹窗不向终端漏输入**：打开切换连接弹窗时锁定区块终端输入并接管焦点（`apps/desktop/frontend/app/block/block-model.ts`、`modals/typeaheadmodal.tsx`、`conntypeahead.tsx`、`view/term/termwrap.ts`）。
  3. **普通终端与跨设备持久会话边界**：退出/关闭确认明确区分「将被终止的本机任务」与「仅断开、留在主机继续运行的持久会话」（`emain-taskguard.ts`、`emain.ts`），并在引导、会话面板、官网与 `README.md` 明确说明边界。
  4. **持久会话重启快照锁与首条命令不丢失**：重启后进入「历史快照 · 未连接（已锁定键盘输入）」横幅，拦截按键直到用户显式点击「接管并继续」并确认，接管后首条命令准确执行一次（`frontend/app/view/term/shared-session-state.ts`、`term-model.ts`、`term.tsx`）。
  5. **SSH 连接失败明确反馈**：捕获连接异常并以 `role="alert"` 横幅展示目标主机、当前仍停留的主机（如 `Still on: Local (...)`）、具体错误及重试/切换入口，避免静默留在本机误执行命令（`block-model.ts`、`connstatusoverlay.tsx`、`conntypeahead.tsx`）。
  6. **未签名独立包自动更新安全失败与 SHA-256 闭环**：Windows 独立构建缺少 `publisherName` 签名校验时禁止自动下载/安装并提示手动核对 SHA-256（`emain/updater.ts`、`tab/updatebanner.tsx`）；官网 `#downloads` 直接展示 `Termove-win32-x64-0.4.2.exe` SHA-256，`docs/releases/v0.4.2.md` 补齐 EXE/MSI 校验值并如实区分已发布未签名 0.4.2 与后续开发分支保护。
  7. **升级内置浏览器内核并加固 WebView**：Electron 由 `41.1.0` 升级至 `45.8.2`（实测 Chromium `156.0.8078.159`），`postinstall.cjs` 确保干净安装；默认首屏移除网页面板（`pkg/wcore/layout.go`）；WebView 启用 `sandbox` / `webSecurity`、默认拒绝敏感权限并限制仅 `http/https/about:blank` 导航（`frontend/app/view/webview/webview.tsx`）。
  8. **Windows 长输出滚动优化与并发防重**：`TermWrap` 增加 `contain: layout paint style`、RAF 写入合并、`liveWriteInFlightOffset` 防重叠、`truncateEpoch` 过期回调拦截、后台标签定时器排空及缓存静默窗口（`termwrap.ts`、`term.scss`、`termwrap-privacy.test.ts`）。
  9. **手机配对与个人中继自检引导**：配对面板前置展示 Android/iPhone/桌面网络与权限前提并声明二维码不含凭据（`pairdevice.tsx`）；个人中继面板内置三步指引、可一键复制的回环+TLS反代与直连TLS启动命令，以及主进程严格 TLS 校验的 `probe-relay` 连通性自检（`relaydevices.tsx`、`emain/remote-tools.ts`、`remote-tools.test.ts`、`docs/cross-device-sessions.md`）。
  10. **终端输出落盘隐私可控**：新增 `term:persistoutput` 无历史模式（面板标题显示 `无历史`/`No Disk Log`、跳过磁盘写入与重开缓存）及带 SQLite `wal_checkpoint(TRUNCATE)` + `VACUUM` 的一键清空输出历史 RPC，并在首次引导明确披露本机 2 MiB 记录策略（`settingsconfig.go`、`shellcontroller.go`、`blockstore.go`、`termwrap.ts`、`onboarding.tsx`）。
  11. **OSC 52 剪贴板默认改 `focus`**：默认配置由 `always` 改为 `focus`（仅窗口+标签+区块同时聚焦放行），并支持 `off` 完全禁用、继续拒绝剪贴板读取查询（`defaultconfig/settings.json`、`osc-handlers.ts`）。
  12. **iOS 预览可用性、双语与范围明示**：`Relay.swift` 消除 `"Unknown"` 控制者显示；`TermoveApp.swift` 显示友好主机名并统一 Termove 绿（`#58C142`）；`FilesWorkspace.swift` 提取局部 `FileDetailView` 持状态并新增原生 Markdown 渲染/源码双按钮切换（稳定标识 `markdown-mode-rendered`/`markdown-mode-source`、点击热区与滚动裁剪）及只读说明；`GitWorkspace.swift` 合并只读说明至顶部 Section；`Localizable.xcstrings` 补齐全部新增中文词条；`TakeoverUITests.swift` 补齐模态页关闭与下一控件可操作等待；各端界面、官网与 `README.md` 均准确写明 iPhone/iPad 当前为本地 Xcode 构建（尚无公开下载、未宣称提供 TestFlight），文件与 Git 为只读。
  13. **侧栏防挤压与工作区布局收敛**：侧栏默认复用已有单例面板焦点（Shift+点击或右键可新开），右侧工具面板堆叠排列不把终端劈成窄条，AI 面板限制最大宽度保护 1280×720 终端可用列宽（`widgets.tsx`、`block-placement.ts`、`workspace-layout-model.ts`）。
  14. **跨设备会话入口提升与命名统一**：在右侧栏加入「跨设备会话 / Sessions」一级图标（`defaultconfig/widgets.json`、`widgets.tsx`），统一菜单、侧栏、面板、帮助与引导中的中英文名称。
  15. **跨设备会话面板响应式重排**：改用 `@container w-full min-w-0 flex-1` 响应式双栏布局，右侧结果与新建入口首屏可见，修复窄栏挤压与会话卡片标题被按钮压窄问题，修正全角中文括号 `任务通知（N）` 并区分 `打开文件（主机）` / `打开文件（会话目录）`（`sessions.tsx`）。
  16. **持久会话标题清洁化**：以 `<主机> · <会话名> · <状态>` 替代内部 `wsh.exe --protocol ...` 启动命令展示（`shared-session-state.ts`、`term-model.ts`、`blockframe.tsx`）。
  17. **图形化设置扩展与双语检索**：扩展 18+ 分组可视化控件（外观、主题、字体、终端、安全、隐私、快捷键），支持中英文关键词搜索（如 `theme`/`font`/`主题`），折叠已弃用项，为 JSON 编辑页提供模板并同步语言切换（`generalsettings.tsx`、`waveconfig.tsx`、`waveconfig-model.ts`）。
  18. **Codex 连接错误准确分类**：`classifyCodexConnectionError` 仅当错误明确指向 `codex` 可执行文件缺失或后端原文（`emain/codex-panel.ts`）时才提示「未检测到 Codex CLI」，空错误归类为状态未知、目录 `ENOENT` 归类为工作区错误而非误报未安装，提供中文化排障提示并折叠英文技术细节（`codexpanel.tsx`、`batch1-safety.test.ts`）。
  19. **文件面板跟随终端目录与自动刷新**：记住最近聚焦的同主机终端（点击文件面板等非终端焦点保留原目标不跳回 T1），归一化空/`local` 主机且不跨 SSH/WSL 跟随；4 秒自动刷新与 `FileListStream` 增加请求序号、当前目录键与在途防重守卫，避免慢请求覆盖新目录或请求堆积（`preview-model.tsx`、`preview-directory.tsx`、`batch1-safety.test.ts`）。
  20. **团队邀请回环安全提示与访客隧道引导**：明确标注「仅本机或已有隧道可用（127.0.0.1）」，默认展开 SSH 端口转发助手并说明已有 SSH/隧道通道无需新建系统账号，提供经实测有效的 GET 可达性核验命令（`curl -fsS -o /dev/null -w "%{http_code}\n"`）及一键复制完整访客指引，保留只读审批与随时撤销（`teamaccess.tsx`、`docs/cross-device-sessions.md`）。
  21. **分场景内存监测与 WebView 资源回收**：诊断面板同时展示进程私有内存（Private）与工作集（Working Set）；卸载 WebView 时主动销毁释放 guest `webContents`，默认首屏不再预载网页和监控面板（`desktop-diagnostics.ts`、`desktop-diagnostics.tsx`、`webview.tsx`）。
  22. **可访问性与键盘导航**：新增 `aria-live="polite"` 播报区（`a11y-announce.ts`）、动态 `<html lang="zh-CN|en">`（`app.tsx`）、标签栏 `role="tablist"`/`role="tab"`/`aria-selected` 键盘导航、语义化连接 `<button>`、纯装饰 `IconButton` 改 `<span aria-hidden="true">` 使未命名可见按钮降为 0、文件树 `role="tree"`/`treeitem` 并减少过小字号。
  23. **主题选择与三端视觉统一**：解除桌面端深色硬编码，新增 `app:theme`（深色/浅色/跟随系统，`emain.ts`、`theme.scss`、`generalsettings.tsx`）；三端品牌强调色统一为 Termove 绿（桌面、Android `TermoveDesign.kt` / `files-workspace.css`、iOS `TermoveApp.swift`）。
  24. **Android 横屏文件编辑空间优化**：编辑态 `.is-editing` 折叠冗余路径/筛选区为单行紧凑 `.xfb-detailbar` 并保证 ≥48px 触控热区，显著增大横屏输入法弹出时的可编辑高度（`protocols/files-ui/files-workspace.js`、`files-mobile.css`）。
  25. **Android 触摸会话管理与协议化结束**：新增 `session --protocol 1 end <id>`（`protocols/sessionhost/sessioncmd/session.go`、`session_end_test.go`）；彻底移除 `TerminalScreen.kt` 对 PTY 盲注 `exit\r`/`\u001dd`；新增基于 UUID 校验的 `SshSessionManager.kt` 与 `RemoteConnection.kt` 协议脚本及原生 Material 3 触摸会话卡片（历史弹窗、二次确认接管/结束、新建与可选交互终端入口，`RemoteConnectionsPage.kt`、`TerminalScreen.kt`、`RemoteConnectionTest.kt`）。
  26. **官网双语 0.4.2 截图与文案对齐**：彻底移除所有 `v0.14.17` 截图，使用固定脱敏目录 `D:\demo`（无用户名、无随机临时路径）实拍英文 4 张与中文 4 张桌面 0.4.2 开发预览截图及 `share.png`；`/` 展示英文桌面截图，`/zh` 与 `/domestic/zh` 展示中文桌面截图并严格保持国内版 9 文件清单与零海外词；三步教程对齐实机中文按钮名，去除内部「开发版」口吻，如实标注开发预览与已发布 0.4.2 的差异（`apps/website/scripts/build.mjs`、`src/*`、`assets/*`）。
  27. **双发布者与版本通道对比说明**：在官网 `#downloads` 增加微软商店版（个人开发者发布、独立签名更新与配置目录）与官网独立版对比卡片，保持所有隐私与发布者校验断言（`apps/website/src/render.mjs`、`content.mjs`）。
  28. **Windows 中文字体回退修复**：在等宽字体栈补齐中文字体回退并为 `:lang(zh-CN)` 标题/导航/按钮/卡片使用现代无衬线字体，消除 Windows Edge 掉回宋体问题（`apps/website/src/tokens.css`、`styles.css`）。
  29. **新手首屏精简与统计开关语义修正**：首屏仅保留文件与终端；修正遥测复选框消除歧义 `Disabled` 标签、修正许可链接多余空格、披露本机终端记录策略，并将 Quick tour 升级为 3 步导览卡片（`layout.go`、`onboarding.tsx`）。
  30. **帮助页与内置发布说明补强**：在应用内提供中英文分主题操作指南；发布说明使用 `CurrentOnboardingVersion` 明确分开标注「当前构建的本地预览修复」与「0.4.2 已发布基线要点」，不将未发修复归入历史 0.4.2（`helpview.tsx`）。
  31. **去除默认重复监控与 Windows Load 1m 修复**：首屏不再默认叠放重复 Dashboard；Windows 被监控端省略无意义的 `load:1/5/15` 采样避免虚假 `0.00`（`pkg/wshrpc/wshremote/sysinfo.go`、`sysinfo_test.go`），前端 `isWindowsLocalLoadMetric` 仅限定本机 Windows 连接不误标 SSH 查看的 Linux 主机，缺样显示 `--` 不等同于 0（`sysinfo.tsx`、`sysinfo.test.ts`）。
  32. **统一远程运维文件传输体验**：统一蓝色文件夹图标、中文本地化日期格式（不再出现美式 AM/PM），窄屏上下叠放时自动切换「上方目录 / 下方目录」文案，传输方向改用自动换行与完整 `title` 提示不再 `truncate` 隐藏目的地（`transfers.tsx`、`batch1-safety.test.ts`）。
  33. **Files 面板单行工具栏落地**：合并顶部导航与工具栏为紧凑单行，移除重复路径与重复眼睛图标，修正文件大小格式（`77 B`）与列分隔线压字问题（`preview-directory.tsx`、`directorypreview.scss`、`preview-directory-utils.tsx`）。
  34. **Windows/Linux Shell 友好快捷键方案**：新增 `app:shortcutscheme`（默认 `terminal-first` 将应用操作改至 `Ctrl+Shift+...`，把 `Alt+D`/`Alt+F`/`Alt+B`/`Alt+W` 归还给 Shell；`keyutil.ts`、`keymodel.ts`、`settingsconfig.go`）。
  35. **版本号变更历史与 0.14.x 迁移指引**：在 `docs/versioning.md` 与官网 FAQ 明确记录 `0.14.19 → 0.1.0` 改号历史及 `0.14.x` 用户一次性手动覆盖升级步骤。
  36. **历史未决缺陷台账与硬发布门禁**：新增 `docs/dev/open-defects.md` 逐条追踪全部历史「验收不通过」/「待实现」项去向（不改写原文档历史状态），并在 `apps/desktop/RELEASES.md` 建立硬发布门禁。
  37. **轻量证据规范与结构化本地检查摘要**：在 `docs/dev/README.md` 规定新证据以文本/JSON/精简图为主（保留既有历史截图不删），`scripts/local-checks.py` 新增 commit/平台汇总与 `--summary-json` 输出并补齐 `Android API 35 模拟器` 的 JSON 项记录（含启动成功/失败路径），保持 GitHub Actions 关闭。
  38. **桌面包作者与归属清理**：`apps/desktop/package.json` 作者更新为 `Nanming Tech <hello@nanmingtech.com>`、`electron-builder.config.cjs` 增加 `linux.maintainer` 并保留微软商店 `RENDERER_VITE_STORE_PUBLISHER` 覆盖；`contributors` 与 `apps/desktop/NOTICE` 完整保留上游 Command Line Inc 署名；新增 `docs/appid-migration-assessment.md` 评估保留 `dev.commandline.termove` 的升级兼容风险。
  39. **产品定位、边界与费用透明**：在官网首页新增 `#scope` 区块并在 `README.md` 明确说明最适合谁、哪些任务可接续、用户需自行准备的网络/密钥、本机数据导出与零锁定退出方式，以及免费开源 BYOK 费用与各端维护边界（不虚构付费方案或承诺）。

- 怎么试用：
  - 桌面端（Windows / macOS / Linux）：在 `apps/desktop` 构建并启动隔离配置实例；在普通标签运行长任务（如 `ping -t`）点击 `×` 验保护确认；终端未聚焦时点击标题输入 `demo@127.0.0.1:9` 回车验焦点隔离与错误横幅；从右侧栏「跨设备会话」新建持久会话，重启后验快照锁定与显式接管；在设置中验分组控件、中英文搜 `theme`、主题切换、无历史模式、OSC 52 默认 `focus` 及 `Ctrl+Shift` 快捷键；在配对/中继/团队访问面板按分步引导与自检测试连通性。
  - 官网：在 `apps/website` 运行 `npm test` 并用 `node scripts/build.mjs` / `--distribution domestic` 生成静态页，在 Windows Edge 打开 `/zh` 验证中文字体（无宋体回退）、中文桌面截图、SHA-256 与 `#scope` 定位/费用边界区块。
  - Android：在抽屉「远程连接」中选中已保存主机，点击刷新会话验原生触摸会话卡片（历史/接管/结束确认）与横屏文件编辑区。
  - iOS：按 `apps/ios/README.md` 在 macOS 一次性模拟器运行 `Tests/run-simulator.py --language en` 与 `--language zh-Hans` 及 iPad 模拟器。

- 检查：
  - **Alienware Windows x64（已通过）**：
    - `protocols/sessionhost` Go vet / test 全部通过；`apps/desktop` Go vet / test 全部通过（含 `blockcontroller` 与 `wshremote` 新增回归）；`tsc --noEmit` 0 错误；Vitest 63 文件 350 项通过（3 跳过）；`build:prod`（Electron 45.8.2 / Chromium 156.0.8078.159）、`check-remote-ops-panel.mjs`、`check-cross-device-files.mjs` 全部通过；`apps/website` 40/40 通过。
    - 隔离运行实测证据（位于本会话 scratch 目录 `win-verify/`）：
      - `windows-item1-item4-report.json`：#1 真实 `ping.exe` 取消保留存活、确认后终止；#4 持久会话重启存活、快照锁定不漏输入、显式接管后首条命令执行次数为 1。
      - `windows-runtime-report.json`：#2/#5 未聚焦终端 3/3 试验零漏输且稳定展示错误横幅与当前主机；#22 未命名可见按钮 0/105、`tablist=1`、`aria-live=1`；#29 首屏无默认网页/监控且统计开关无歧义 `Disabled`。
      - `windows-watertight-report.json`：#8 真实 3,000 行长输出 10 轮滚轮翻阅（每轮真实滚 71 行）`0/10` 超过 100 ms（最差 17.7 ms、中位 16.7 ms）；#10 中文界面 `html lang="zh-CN"`、`无历史` 标识且数据库与 WAL 中未检出敏感哨兵；#21 严格三分场景内存（冷启 1 标签 5 进程 Working Set 619.8 / Private 636.6 MiB；2 纯终端标签 634.5 / 676.3 MiB；开 WebView 7 进程 1047.6 / 982.3 MiB；关 WebView 10 秒后 5 进程回落至 691.5 / 793.5 MiB，2 个 guest 进程全部回收）。
      - `windows-item9-item20-report.json`：#9 非回环缺 TLS 拒绝启动、设备登记/未鉴权 401/鉴权 200/撤销后 401 端到端通过；#20 团队邀请严格绑定 `127.0.0.1`、GET 可达性 200（HEAD 405）、非回环 Host 403、访客申请/批准只读/只读输入拦截 403/撤销后 410 端到端通过；#25 `wsh session --protocol 1 end` 在 Windows 正常结束会话。
  - **Linux x86_64（WSL Ubuntu-26.04，已通过）**：`protocols/sessionhost` 与 `apps/desktop` 核心 Go 包（`blockcontroller`、`filestore`、`wcore`、`shellexec`、`wconfig`、`wshremote`）`go vet` 与 `go test -count=1` 全部通过。
  - **Mac mini（Android，已通过）**：独立运行 `python3 scripts/local-checks.py android --summary-json /tmp/termove-accept-39-android.json` **16/16 全部通过**（共享会话 Go vet/测试、国际/国内运行时/构建/单元测试/lint，及 API 35 国际/国内 allow & deny 四组完整设备测试）；另以 Python stub 验证修补后的 `scripts/local-checks.py` 在模拟器启动成功/失败双路径下均稳定输出完整 16 项 JSON 记录且保留原始实测 JSON。
  - **Mac mini（Desktop / Website，已通过）**：独立运行 `python3 scripts/local-checks.py desktop website --summary-json /tmp/termove-accept-39-dw.json` **10/10 全部通过**（含共享会话 Go、桌面 Go vet/测试、Vitest、TypeScript、Electron 45.8.2 开发构建、远程运维与跨设备文件渲染检查、官网 40/40）；定向抽检同步通过 #18（`.codex/config.toml` 与工作区 `ENOENT` 不误判未安装）、#19（多终端切焦点跟随与 4 秒防并发覆盖）与 #24（横屏窄视口 `820×220` 编辑区由 `466×54` 增至 `820×167`）。
  - **Mac mini（iOS 模拟器 `en` / `zh-Hans` / iPad）**：
    - `iPhone 16 Pro / iOS 26.5 --language zh-Hans`：**9/9 通过（0 失败，0 跳过）**（`/tmp/termove-check-ios.json`）。
    - `iPhone 16 Pro / iOS 26.5 --language en`：Codex 以独立临时模拟器重建并运行 `Tests/run-simulator.py --language en` **9/9 通过（0 失败，0 跳过）**，导出确认 `files-list`、`files-preview`、`git-list`、`git-diff` 四份附件后清理临时模拟器。
    - `iPad Pro 13-inch (M5) / iOS 26.5 --language en`：同套应用代码已 **9/9 通过（0 失败，0 跳过）**（`/tmp/termove-check-ios-prev.json`）；补齐键盘焦点等待后，Codex 在独立模拟器上复跑最新测试，9 项通过、0 失败、0 跳过。

- 遗留问题、模拟器偶发风险与外部范围边界：
  - **模拟器稳定性**　多项目并发期间出现过测试运行器启动、页面呈现、键盘焦点及内容加载超时。三组分别复测通过，仍需关注重复运行的稳定性。
  - **外部发布与证据限制（非本仓库本地代码可单方完成）**：
    - #6：本地无 Windows EV/代码签名证书，未验证真实签名 Windows 安装包与商店外自动更新签名核验（独立未签名构建按安全失败策略已禁止自动下载安装）。
    - #8：Windows 10 轮长输出单标签翻阅未复现 >100 ms 停顿，但多标签冷恢复时 Windows DWM 桌面合成偶发停顿原因尚未确认，需在后续真实硬件持续监测。
    - #12/#27/#35：iOS App Store 送审上架、Microsoft Store 发布者账号变更与商店评价、以及对已公开的 GitHub `Termove-Releases` 历史页面（`v0.14.x` 归档与 `v0.4.2` 发布正文）编辑均属外部发布操作，未执行。
    - #22：已完成运行时 DOM/键盘/焦点/ARIA 自动化验证，尚未用真实读屏软件（NVDA/VoiceOver）做人工全流程听觉走查。
    - #37：按仓库约束保持 GitHub Actions 关闭与历史 907 张截图原样，不启用云端收费/自动化工作流。

## 验收记录（验收者填写）

- 结论：2026-12-24，Codex 独立验收不通过。39 项均已处理，17 项有运行或测试证据，13 项以实现核对为主，以下 9 项仍未完成全部验证。暂不放行。
- 已核查：关闭任务默认取消、连接搜索隔离、重启接管首条命令只执行一次、SSH 失败反馈、无历史模式、剪贴板限制及横屏编辑。Android 16 项、桌面与官网 10 项本地检查通过。Windows 桌面 350 项通过、3 项跳过，官网 40 项通过，Linux x86_64 核心 Go 测试通过。iPhone 中英文及 iPad 英文各有 9 项通过，均无跳过，来自不同轮次。
- 尚缺发行证据：#6 缺真实签名安装包的更新验证，#26 截图含开发预览，#35 缺旧包升级与数据沿用验证，#38 缺各平台正式安装包属性核验。
- 尚缺实测证据：#8 缺同机新旧正式包滚动与多标签冷恢复对照，#21 缺内存长期回落和基线对比，#9、#20 缺真实跨网手机配对及访客隧道联调，#22 缺实际读屏全流程验证。
- 范围：未修改已发布安装包、历史线上发布页或商店信息，未启用云端任务。
