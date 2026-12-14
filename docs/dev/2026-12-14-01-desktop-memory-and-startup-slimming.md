# 桌面端内存占用与启动速度瘦身

- 状态：验收不通过
- 日期：2026-12-14
- 上一份：[跨设备终端、个人 AI 和远程运维工作区](2026-12-11-01-terminal-workflows.md)、[跨设备文件浏览、预览、双向传输与轻量编辑](2026-12-13-03-cross-device-files.md)
- 涉及：桌面端（Windows、macOS、Linux）

## 现在的样子

桌面端的 Go 后端本身非常轻量（空闲工作集仅约 38～41 MiB），但 Electron 界面层存在明显的多进程与全量包膨胀问题：

- **单标签就有额外热备进程，多开标签内存成倍暴涨**：在 Windows 实机隔离配置实测中，仅打开 **1 个空闲终端标签**就驻留了 3 个渲染进程（合计约 **590 MiB**，含后台常驻预热的隐形空标签进程）；打开 **4 个空闲终端标签**时裂变到 6 个渲染进程，渲染层工作集合计暴涨至约 **1,221 MiB（约 1.2 GB）**，最多还会同时在内存中保活多达 10 个标签的独立浏览器实例。
- **所有重型面板在启动时一次性全量加载**：即使当前标签只打开了一个纯命令行终端，前端也会在启动时把代码编辑器与差异对比内核、流程图引擎、远程桌面画布、数据绘图库和各类文档预览器全部解析加载进内存，每个新标签还会重复加载一份。
- **启动路径与后台不可见视图存在冗余开销**：窗口启动到终端可输入前存在不必要的同步本地存储初始化与调试状态读取；切到后台不可见的终端或监控视图仍占用图形加速上下文或后台采样资源。

## 要做什么

在不改变用户现有功能与工作流、不推翻 Go + Electron 架构的前提下，对桌面端（Windows、macOS、Linux）做一轮彻底的**内存与启动速度瘦身**，并用瘦身前后的同条件实测数据验收。本次不分阶段，一次性交付。

### 1. 消除多标签内存成倍膨胀与常驻隐形热备开销

- **去掉常驻空闲热备标签进程**：不再在后台长期挂着一个未使用的隐形浏览器渲染实例白占上百 MB 内存。
- **多开标签不再线性裂变多套重型渲染进程**：优化多标签页的渲染承载方式，使打开 4 个及更多标签页时不再为每个标签重复驻留一整套独立的重型浏览器进程与前端运行时；从 1 个空闲终端标签增加到 4 个空闲终端标签时，新增内存开销保持平缓（消除原本动辄暴涨 600+ MiB 的现象，4 标签空闲总渲染工作集较优化前下降 **40% 以上**）。
- **状态、任务与未保存草稿零丢失**：
  - 无论用户在多个标签页之间如何快速切换、新建、关闭或重排，后台标签中的本地/远程终端会话、滚动历史、正在执行的命令、SSH 隧道和正在进行的文件传输均**不中断、不重连、不丢输出**；
  - 用户在任一标签的文本/代码编辑器（本地、SSH、SFTP 或跨设备文件）、Git 提交框、个人 AI 对话框中尚未保存或发送的输入草稿，在切换标签再切回后**原样保留**；关闭含有未保存编辑或正在传输文件的标签时，原有的确认保护照常生效。

### 2. 纯终端轻装启动，非核心重型视图按需加载

- **首屏只加载核心工作区与终端所需的最小代码集**：代码编辑器与 `Git Diff` 高亮对比、远程桌面（VNC 等）、流程图与复杂图表渲染、重型文件预览与配置面板改为在用户首次打开对应功能或对应文件类型时按需加载。
- **无缝加载过渡**：首次点开按需加载的面板（如 `Files`、`Git`、`Git Diff`、右侧个人 AI、`Remote Operations`、`Web`、`Cross-device sessions`、`Settings`）时，加载迅速、界面撑满无闪烁白屏或布局塌缩，加载完成后二次切换即时响应。

### 3. 启动路径提速与后台不可见资源释放

- **清理启动阻塞项**：排查并移除窗口启动到终端可交互路径上的同步无用存储扫描、未启用模块的预初始化与冗余读取，缩短从启动应用到终端光标可输入的耗时（以及多标签工作区重启恢复到终端可交互的耗时）。
- **不可见视图降低图形与轮询开销**：处于后台非活动状态的终端与系统监控面板不持续空转后台采样，合理释放或复用图形渲染缓存，切回当前标签时画面立即完整呈现、不黑屏、不丢字，键盘快捷键（含 Windows / Linux / macOS 系统窗口快捷键、组合键模式、终端复制粘贴与中文输入法）焦点响应准确。

### 4. 同条件前后实测对比与内置诊断核对

- 在桌面内置 **Diagnostics and local data（诊断与本地数据）** 指标仍准确反映当前窗口、标签与各进程（Go 后端、Electron 主进程、GPU/Utility 与渲染进程）真实内存的前提下，在实现说明中完整给出**同一台机器、同一隔离配置条件下优化前 vs 优化后的实测对比表**：
  1. 应用启动到首窗可见耗时、到终端可输入耗时；
  2. **1 个空闲终端标签**静置 30 秒的各进程内存与总内存；
  3. **4 个空闲终端标签**静置 30 秒的各进程内存与总内存（及“4 标签相比 1 标签的增量内存”）；
  4. **4 标签工作区重启恢复**到终端可交互的耗时，以及终端 60 帧滚屏帧时间（中位数与 P95）。

## 不做

- 不删减任何现有桌面功能（跨设备持久会话、跨设备文件浏览与编辑、图形化 Git 与 GitHub 同步、右侧个人 AI / Codex、Remote Operations 双栏传输 / SFTP / 隧道 / VNC / RDP / X11 / 串口、内置网页、命令历史与诊断导出全部保留）。
- 本次不更换 Electron / Go 基础技术栈，也不改动 Android 与 iOS 客户端源码。

## 怎样算做好

1. **多标签内存与启动耗时显著下降（Windows 与 macOS 实机同条件前后数据核验）**：在 Alienware（Windows 11）和 Mac mini（macOS）使用隔离配置实测对比：1 标签空闲渲染层内存较优化前明显下降，**4 个空闲终端标签静置 30 秒后的渲染层总内存较优化前下降 40% 以上，且从 1 标签增至 4 标签的内存增量控制在百兆以内**（不再每多开几个标签就暴涨几百 MB）；首窗与 4 标签工作区恢复耗时不劣化且有可测改善；内置诊断页展示的标签数、各进程内存与滚屏采样准确无误。
2. **所有按需加载面板与跨标签状态切换零回归**：在多标签工作区中依次打开并交叉切换终端、左侧 `Files`（含本地与跨设备远程文件预览/编辑）、`Git` 与 `Git Diff`、右侧个人 AI、`Web`、`Remote Operations`、`Cross-device sessions` 和设置页，各面板首次打开无白屏、无零宽空白、无报错；切换标签不丢终端输出、不丢未保存编辑草稿，未保存关闭保护与渲染异常恢复（进程重启后恢复原工作区和标签）照常有效。
3. **快捷键、输入法与高负载滚屏流畅**：Windows、macOS、Linux 下终端中英文输入、复制粘贴、分栏焦点切换、应用组合键与关闭窗口快捷键（如 Windows `Alt+F4`）均正常；连续输出大量文本与 60 帧滚屏不卡顿、切换标签回来不黑屏。
4. **全量本地检查通过**：在 Mac mini 仓库根目录运行 `python3 scripts/local-checks.py` 全部检查项通过（退出码 `0`），Windows、macOS 与 Linux `x86_64` 构建与回归测试全部通过，移动端功能不受影响。

---

## 实现说明（实现者填写）

### 1. 做了什么

围绕「多标签单渲染承载与去热备」「首屏纯终端最小包与重型面板按需加载」「启动关键路径去阻塞与后台不可见资源释放」三方面完成了桌面端（Windows / macOS / Linux）内存与启动瘦身，且零改动 Android / iOS 客户端源码、完整保留 `2026-12-13-02` 与 `2026-12-13-03` 既有功能与检查：

1. **单窗口单 `WebContentsView` 多标签承载 + 移除 `HotSpareTab` 热备进程**：
   - 在 `emain/emain.ts`、`emain/emain-tabview.ts`、`emain/emain-window.ts` 中移除常驻后台预热的 `HotSpareTab` 及多 `WebContentsView` 实例缓存（原 `MaxCacheSize = 10`），改为每个 `TermoveBrowserWindow` 复用唯一一个 `TermoveTabView`；新建、切换、关闭顶栏/侧栏标签均在同一渲染进程内通过 `wave-init` / `wave-tab-closed` / `wave-clear-tab-cache` 完成切换与资源回收，开 4 个及更多标签始终只有 **1 个渲染进程（`Current renderer`）**。
   - 重构渲染层单实例全局状态以支持单渲染多标签并存且后台状态零丢失：
     - `frontend/wave.ts`、`app/store/wshrouter.ts`、`app/store/wshrpcutil.ts`、`app/store/tabrpcclient.ts`：引入窗口级路由 `window:<windowId>` 承载全局 WPS 事件订阅（避免关闭任一标签导致窗口订阅断流），并为每个已挂载标签动态注册/注销 `tab:<tabId>` RPC 路由。
     - `app/store/global-atoms.ts`、`app/store/tab-model.ts`、`app/tab/tab-lifecycle.ts`、`app/workspace/workspace.tsx`、`app/workspace/workspace-layout-model.ts`：`staticTabId` 与 `uiContext` 改为随当前活跃标签响应式更新；工作区移除顶层 `key={tabId}` 整树销毁重建，改为多标签保活容器（每个已打开标签拥有独立的 `TabModelContext`、`LayoutModel` 与 `ErrorBoundary`，含内嵌 `<webview>` 的后台标签采用离屏保活避免网页重载，未打开过右侧 AI 面板时不预挂载 `AIPanel`）。
     - **跨标签草稿隔离与关闭保护**：`window.__termoveHasUnsavedTabEdits(tabId?)` 与 `BlockComponentModel.tabId` 按标签精准归属未保存状态（本地 / SSH / SFTP / 跨设备文件 Monaco 编辑器、远程运维双栏传输中任务与 SFTP 内联编辑、Settings JSON、Git 提交草稿）；`TermoveAIModel.switchToTab` / `deleteTabState` 按标签保存与恢复右侧个人 AI / Codex 未发送输入草稿、已选模型与会话上下文。关闭单个干净标签不会误弹其他标签的未保存确认框；关闭含未保存修改或正在传输任务的标签时确认保护照常生效。
     - `emain/remote-tools.ts`、`emain/sftp-session.ts`、`emain/vnc-bridge.ts`、`emain/session-watches.ts`：同时记录 `owner`（`WebContents.id`）与 `ownerTabId`，在单渲染多标签下点击隧道归属跳转、跨设备会话通知定位及单标签关闭清理均精确到对应标签。
     - **异常恢复与快捷键**：`render-process-gone` 自动重置单视图已加载标签集并重载恢复原工作区及当前活跃标签；Windows `Alt+F4`、`Ctrl+Shift+N/R`、`F11`、组合键模式及终端输入焦点保持原样生效。

2. **首屏纯终端最小包与重型模块按需加载（首屏 JS 从 `30.5 MB` 降至 `3.24 MB`，削减 `89.4%`）**：
   - 在 `electron.vite.config.ts` 收敛 `vendor-core` 分包策略（仅包含核心运行时、`react`、`jotai`、`@xterm/*` 与 Vite 预加载辅助模块），消除构建产物的循环分包并彻底剥离 `dist/frontend/index.html` 对 `monaco`、`shiki`、`mermaid`、`cytoscape`、`katex` 的首屏 `modulepreload`。
   - 移除 `wave.ts` 启动路径上的 `loadMonaco()` 全量预加载与 `BuilderApp` 静态导入；将 `PreviewView`（及其 `CodeEditPreview` / Monaco、`MarkdownPreview`、`CSVView` / PapaParse、`StreamingPreview`）、`GitView`、`GitDiffView`、`AiFileDiff`、`TermoveConfigView`、`RemoteTools`（及内嵌 `@novnc/novnc` VNC 画布）、`SessionsView`、`SysinfoView`（`@observablehq/plot`）、`ProcessViewerView`、`VDomView`、全部弹窗（`ModalRegistry`）以及 `streamdown.tsx` 中的 `shiki` 代码高亮全部改为 `React.lazy` / 动态 `import()` 按需加载。
   - 在 `app/block/block.tsx`、`layout/lib/layoutModel.ts`、`app/tab/tabcontent.tsx`、`app/monaco/monaco-react.tsx` 中加入专用的内容区尺寸测量上限保护与隐藏标签 `0×0` 尺寸防抖，确保任何按需加载面板首次打开或跨标签切回时 `.block-content` 100% 撑满，零白屏、零宽度塌缩。

3. **启动关键路径去阻塞与后台不可见资源释放**：
   - 新增 `frontend/util/dlog.ts` 替代渲染层启动路径上的 `debug` 包导入，消除首屏同步扫描 `localStorage` 的阻塞，并新增单元测试断言零 `localStorage` 访问。
   - 修复 `app/store/ws.ts` 中 `runMsgQueue()` 使用 `setTimeout(..., 100)` 逐条排空启动队列的问题（未显示窗口下 Chromium 会将定时器节流至 `1000 ms`/次），改为连接就绪后同步循环一次性排空队列；同时在 `wave.ts` 与 `util/fontutil.ts` 中将配置、窗口/标签对象读取与主字体加载改为 `Promise.all` 并行执行，次要字重后台异步加载。
   - 新增 `app/hook/useTabVisible.ts`（`useIsTabAndDocumentVisible`）：后台非活动标签或最小化/隐藏窗口下的终端自动释放 WebGL 上下文切换至轻量 DOM 状态（切回活跃标签下一帧立即重新 fit、恢复 WebGL 并全屏 refresh，不黑屏、不丢滚动历史）；`sysinfo`、`sysinfo-status`、`processviewer`、`sessions`、`tunnel-tool` 在标签或窗口不可见时自动暂停后台采样轮询。

### 2. 同条件优化前后实测对比表

测试口径：同一台机器、生产构建产物（`build:prod`）、每次均使用全新隔离的临时 `TERMOVE_DATA_HOME` / `TERMOVE_CONFIG_HOME`、统一 `1440×900` 窗口、纯终端标签（`pure-term`），静置满 **30 秒**后通过与内置 **Diagnostics and local data** 完全一致的 `app.getAppMetrics()` + Go 后端树采样进程工作集（`Working Set` / `RSS`），并在同一隔离工作区实测 4 标签重启恢复与 60 帧终端滚屏。

#### （1）首屏前端加载体积对比（`dist/frontend/index.html` 初始加载）

| 指标 | 优化前基线 | 优化后 | 变化 |
|---|---:|---:|---:|
| 首屏必载 JS 体积（minified） | `30,458.9 kB`（含 `index` + `shiki` + `monaco` + `mermaid` + `cytoscape` + `katex`） | **`3,236.2 kB`**（仅 `index` `1,916.4 kB` + `vendor-core` `1,319.8 kB`） | **`-27,222.7 kB`（`-89.4%`）** |
| 首屏必载 CSS 体积 | `478.6 kB`（含 `monaco.css`、`katex.css`） | **`236.4 kB`**（仅核心 `index.css`） | **`-242.2 kB`（`-50.6%`）** |

#### （2）Windows 11 实机（Alienware，`win32/x64`）同条件前后对比

| 实测项 | 优化前基线 | 优化后 | 改善幅度 |
|---|---:|---:|---:|
| 启动到首窗可见（`firstWindowMs`） | `1,685 ms` | **`1,486 ms`** | **`-199 ms`（`-11.8%`）** |
| 启动到终端可输入（`terminalInteractiveMs`） | `2,228 ms` | **`1,701 ms`** | **`-527 ms`（`-23.7%`）** |
| **1 空闲终端标签**（静置 30s）渲染进程数与渲染层内存 | `2` 个渲染进程（`237.4 + 201.6` = **`439.0 MiB`**） | **`1` 个渲染进程（`Current renderer` `147.8 ~ 149.2 MiB`）** | **渲染层 `-289.8 ~ -291.2 MiB`（`-66.0% ~ -66.3%`）** |
| **1 空闲终端标签**（静置 30s）各进程明细与总内存 | Browser `278.5` + GPU `108.5` + Utility `51.2` + Renderers `439.0` + Go `37.3` = **`914.5 MiB`** | Browser `157.9 ~ 221.6` + GPU `102.7 ~ 104.2` + Utility `50.6 ~ 50.9` + Renderer `147.8 ~ 149.2` + Go `37.4 ~ 37.6` = **`498.1 ~ 561.9 MiB`** | **总内存 `-352.6 ~ -416.4 MiB`（`-38.6% ~ -45.5%`）** |
| **4 空闲终端标签**（静置 30s）渲染进程数与渲染层内存 | `5` 个渲染进程（`233.4 + 239.9 + 251.2 + 251.7 + 221.0` = **`1,197.3 MiB`**） | **`1` 个渲染进程（`Current renderer` `157.5 ~ 172.2 MiB`）** | **渲染层 `-1,025.1 ~ -1,039.8 MiB`（`-85.6% ~ -86.8%`，远超 40% 目标）** |
| **4 空闲终端标签**（静置 30s）各进程明细与总内存 | Browser `160.6` + GPU `121.7` + Utility `51.9` + Renderers `1,197.3` + Go `40.8` = **`1,572.3 MiB`** | Browser `156.4 ~ 158.6` + GPU `113.8 ~ 115.0` + Utility `50.7 ~ 51.0` + Renderer `157.5 ~ 172.2` + Go `40.1 ~ 40.5` = **`518.8 ~ 536.9 MiB`** | **总内存 `-1,035.4 ~ -1,053.5 MiB`（`-65.9% ~ -67.0%`）** |
| **1 标签 → 4 标签增量内存** | 渲染进程 **`+3` 个**，渲染层 **`+758.3 MiB`**，总内存 **`+657.8 MiB`** | 渲染进程 **`+0` 个**，渲染层 **`+8.3 ~ +24.4 MiB`**（控制在百兆以内） | **多标签增量下降 `96.8% ~ 98.9%`** |
| **4 标签工作区重启恢复**耗时 | 首窗 `1,443 ms` / 终端可交互 `2,824 ms` | **首窗 `1,079 ~ 1,113 ms` / 终端可交互 `1,673 ~ 1,871 ms`** | **首窗 `-22.9% ~ -25.2%`，终端可交互 `-33.7% ~ -40.8%`** |
| 终端 60 帧滚屏帧时间（中位数 / P95） | `16.7 ms`（`17 ms`）/ `17.6 ms`（`18 ms`） | **`16.7 ms`（`17 ms`）/ `17.2 ms`（`17 ms`）** | 保持满帧 60 FPS 流畅无卡顿 |

#### （3）macOS 实机（Mac mini，`darwin/arm64`）同条件前后对比

| 实测项 | 优化前基线 | 优化后 | 改善幅度 |
|---|---:|---:|---:|
| 启动到首窗可见（`firstWindowMs`） | `3,045 ms` | **`1,201 ms`** | **`-1,844 ms`（`-60.6%`）** |
| 启动到首帧绘制（`rendererFirstPaintMs`） | `2,804 ms` | **`960 ms`** | **`-1,844 ms`（`-65.8%`）** |
| 启动到终端可输入（`terminalInteractiveMs`） | `3,377 ms` | **`1,505 ms`** | **`-1,872 ms`（`-55.4%`）** |
| **1 空闲终端标签**（静置 30s）渲染进程数与渲染层内存 | `2` 个渲染进程（`343.8 + 290.0` = **`633.8 MiB`**） | **`1` 个渲染进程（`Current renderer` `191.4 MiB`）** | **渲染层 `-442.4 MiB`（`-69.8%`）** |
| **1 空闲终端标签**（静置 30s）各进程明细与总内存 | Browser `176.0` + GPU `102.9` + Utility `51.1` + Renderers `633.8` + Go `31.8` = **`995.6 MiB`** | Browser `174.8` + GPU `104.1` + Utility `51.1` + Renderer `191.4` + Go `31.5` = **`552.9 MiB`** | **总内存 `-442.7 MiB`（`-44.5%`）** |
| **4 空闲终端标签**（静置 30s）渲染进程数与渲染层内存 | `5` 个渲染进程（`122.9 + 128.0 + 174.2 + 228.3 + 167.5` = **`820.9 MiB`**） | **`1` 个渲染进程（`Current renderer` `220.4 MiB`）** | **渲染层 `-600.5 MiB`（`-73.2%`，远超 40% 目标）** |
| **4 空闲终端标签**（静置 30s）各进程明细与总内存 | Browser `140.8` + GPU `83.5` + Utility `45.7` + Renderers `820.9` + Go `32.2` = **`1,123.0 MiB`** | Browser `177.1` + GPU `111.0` + Utility `51.5` + Renderer `220.4` + Go `34.1` = **`594.0 MiB`** | **总内存 `-529.0 MiB`（`-47.1%`）** |
| **1 标签 → 4 标签增量内存** | 渲染进程 **`+3` 个**，渲染层 **`+187.1 MiB`**，总内存 **`+127.4 MiB`** | 渲染进程 **`+0` 个**，渲染层 **`+29.0 MiB`**，总内存 **`+41.1 MiB`** | **多标签渲染增量下降 `84.5%`（仅 `+29.0 MiB`）** |
| **4 标签工作区重启恢复**耗时 | 首窗 `3,824 ms` / 终端可交互 `4,268 ms` | **首窗 `1,092 ms` / 终端可交互 `1,435 ms`** | **首窗 `-71.4%`，终端可交互 `-66.4%`** |
| 终端 60 帧滚屏帧时间（中位数 / P95） | `16.7 ms`（`17 ms`）/ `17.8 ms`（`18 ms`） | **`16.7 ms`（`17 ms`）/ `17.4 ms`（`17 ms`）** | 保持满帧 60 FPS 流畅无卡顿 |

### 3. 怎么试用

1. 启动桌面端，新建 4 个或更多标签页，点击右下角 `Settings & Help`（齿轮）→ `Diagnostics and local data`：可看到 `4 open tabs`，且进程列表中始终只有 **1 个 `Current renderer`**（无任何后台冗余 `Tab` 热备进程），点击 `Measure terminal scrolling` 可核验 60 帧滚屏中位数与 P95 帧耗时。
2. 在标签 1 的终端中运行命令产生输出，打开本地或远程文本文件进入编辑模式输入未保存草稿，再点开右侧 `AI` 输入一段未发送提示词；随后切换到标签 2 / 标签 3 依次打开 `Files`、`Remote Operations`、`Cross-device sessions`、`Git`、`Settings`、`Sysinfo`、`Processes`、`Web`，关闭其他干净标签后再切回标签 1：终端输出与滚动历史、编辑器未保存内容及右侧 AI 输入框草稿全部原样保留，各面板均完整撑满无空白；尝试关闭含未保存修改的标签 1 时会正常触发未保存保护提示。

### 4. 验证平台与截图

已在 **Windows 11（Alienware `win32/x64`）**、**macOS（Mac mini `darwin/arm64`）**、**Linux（WSL2 Ubuntu 26.04 `linux/x64`）** 三平台完成构建、单元测试（55 个测试文件 / 295 项用例）、TypeScript 类型检查、`check-remote-ops-panel.mjs`、`check-cross-device-files.mjs`、多标签草稿隔离与保留、渲染进程崩溃自动恢复（`Page.crash` 后自动重载恢复工作区全部标签与活跃标签）及 Windows `Alt+F4` 关闭窗口实测，截图归档如下：

- Windows 11：`docs/dev/screenshots/2026-12-14-01-win-4tabs-diagnostics.png`、`docs/dev/screenshots/2026-12-14-01-win-multitab-views.png`、`docs/dev/screenshots/2026-12-14-01-win-tab1-drafts-preserved.png`
- macOS（Mac mini）：`docs/dev/screenshots/2026-12-14-01-mac-4tabs-diagnostics.png`、`docs/dev/screenshots/2026-12-14-01-mac-multitab-views.png`、`docs/dev/screenshots/2026-12-14-01-mac-tab1-drafts-preserved.png`
- Linux `x86_64`：`docs/dev/screenshots/2026-12-14-01-linux-4tabs-diagnostics.png`、`docs/dev/screenshots/2026-12-14-01-linux-multitab-views.png`、`docs/dev/screenshots/2026-12-14-01-linux-tab1-drafts-preserved.png`

### 5. 本地检查与遗留说明

- 本地检查（Mac mini 仓库根目录运行 `python3 scripts/local-checks.py`，退出码 `0`，总耗时 **17 分 3 秒**）：
  - `Android 运行时输入`：通过（0 秒）
  - `桌面共享会话 Go 测试`：通过（5 秒）
  - `Android API 35 模拟器`：通过
  - `Android international 运行时`：通过（21 秒）
  - `Android international 构建`：通过（20 秒）
  - `Android international 单元测试`：通过（5 秒）
  - `Android international lint`：通过（26 秒）
  - `Android international 设备测试 allow`：通过（206 秒）
  - `Android international 设备测试 deny`：通过（190 秒）
  - `Android domestic 运行时`：通过（11 秒）
  - `Android domestic 构建`：通过（14 秒）
  - `Android domestic 单元测试`：通过（6 秒）
  - `Android domestic lint`：通过（23 秒）
  - `Android domestic 设备测试 allow`：通过（188 秒）
  - `Android domestic 设备测试 deny`：通过（172 秒）
  - `桌面 Vitest`：通过（6 秒）
  - `桌面 TypeScript`：通过（10 秒）
  - `桌面开发构建`：通过（85 秒）
  - `桌面远程运维面板渲染`：通过（6 秒）
  - `桌面跨设备文件面板渲染`：通过（5 秒）
- 遗留说明：无已知功能缺陷。内置 `<webview>` 网页块为避免 Chromium 在 `display: none` 下卸载 guest 网页状态，仅在后台标签实际含有 `<webview>` 块时对该标签容器使用离屏不可见保活（`invisible pointer-events-none`），普通纯终端或编辑器标签在后台均直接 `hidden` 并释放 WebGL 上下文与后台监控轮询。

## 验收记录（验收者填写）

### 逐项验收

2026-12-14，按用户确认以 Mac mini 为准。Alienware 落后发行提交 `5aded612` 的版本差异已知，未对齐两边工作区。桌面试用使用隔离配置及测试文件，Windows 11 为 Alienware，macOS 为 Mac mini，Linux 为 WSL2 Ubuntu x86_64。Mac 功能试用采用工作区已有的桌面产物配合本轮后端，性能和本地连续保存另用本轮生产构建复核。

**1. 没做到。内存达标，Windows 四标签恢复到可输入未达标。**

取发行提交 `5aded612` 基线和本轮实现分别构建 Go 与 `build:prod`，用同一平台的 Electron 启动。每版独立配置、数据和用户目录，完成引导后退出重开，1440×900、纯终端、同一台机器和默认 shell。依次测 1 标签静置 30.2 秒、逐个新建至 4 标签再静置 30.2 秒、退出重启恢复 4 标签。用内置诊断的首窗值，终端就绪取启动进程到活动标签匹配、xterm 已加载且有输入区的首次观测，含自动化轮询开销，不等同于 shell 首条命令执行完毕。输出 3,000 行后滚动 60 帧，另点一次内置采样。下表是独立实测的完整配对，单位 ms。

| 平台与版本 | 单标签首窗 | 单标签终端就绪 | 恢复四标签首窗 | 恢复四标签终端就绪 | 滚屏中位 / P95 | 内置中位 / P95 |
|---|---:|---:|---:|---:|---:|---:|
| Windows 前 | 2940 | 5375 | 1971 | 4373 | 16.7 / 16.8 | 17 / 17 |
| Windows 后 | 2181 | 3045 | 1719 | 5161 | 16.7 / 17.4 | 17 / 33 |
| Mac 前 | 2961 | 3351 | 3025 | 3464 | 16.6 / 18.5 | 17 / 18 |
| Mac 后 | 1271 | 1660 | 1015 | 1453 | 16.7 / 18.3 | 17 / 18 |

工作集 / RSS，单位 MiB。使用诊断 API 按 PID 取样，渲染列括号内是各个进程。总计按进程值相加，不去重共享页。

| 平台与版本 | 标签 | 主进程 | GPU | Utility | 渲染合计（明细） | Go | 总计 |
|---|---:|---:|---:|---:|---|---:|---:|
| Windows 前 | 1 | 251.2 | 162.5 | 107.1 | 485.3（254.4 + 230.9） | 39.0 | 1045.1 |
| Windows 后 | 1 | 253.0 | 161.6 | 107.4 | 154.2 | 39.3 | 715.5 |
| Windows 前 | 4 | 205.7 | 178.9 | 107.8 | 1192.1（214.0 + 229.5 + 255.9 + 258.9 + 233.8） | 43.2 | 1727.7 |
| Windows 后 | 4 | 200.4 | 171.3 | 107.5 | 167.7 | 41.4 | 688.3 |
| Mac 前 | 1 | 137.0 | 70.5 | 38.8 | 284.5（161.7 + 122.8） | 23.9 | 554.7 |
| Mac 后 | 1 | 139.9 | 76.1 | 42.2 | 125.5 | 28.7 | 412.4 |
| Mac 前 | 4 | 84.5 | 61.7 | 30.3 | 503.8（88.3 + 87.7 + 87.2 + 136.8 + 103.8） | 26.9 | 707.2 |
| Mac 后 | 4 | 149.7 | 92.1 | 44.2 | 177.9 | 32.4 | 496.3 |

- Windows 四标签渲染减少 **85.9%**，1→4 渲染增量 +706.8 → +13.5，总增量 +682.6 → −27.2（主进程工作集回落）。Mac 减少 **64.7%**，渲染增量 +219.3 → +52.4，总增量 +152.5 → +83.9。新版均为单渲染进程。用 Get-Process / ps 对照 PID，工作集与诊断相近，标签数正确。截图为重启后滚屏时刻，内存与静置表不同。[Windows 前](screenshots/2026-12-14-01-accept-wa-win.png) / [后](screenshots/2026-12-14-01-accept-wb-win.png)，[Mac 前](screenshots/2026-12-14-01-accept-m3-mac.png) / [后](screenshots/2026-12-14-01-accept-m2-mac.png)。
- Windows 恢复首窗虽快了 252 ms，终端反而慢 788 ms（18.0%）。较早一轮 2369 → 7174 ms（当时有其他进程并发启动），也出现回退。另有轮次新旧版均遇到开发启动器 5 秒初始化超时，未当作有效耗时。负载与缓存影响较大，不能据此推断所有安装环境都变慢。按上述四标签退出、重开即可复查，需分别计首窗与终端就绪。
- 保留同一四标签工作区再串行复测，按新版 / 旧版、旧版 / 新版、新版 / 旧版顺序交替。首窗中位 2016 → 1613 ms，终端就绪中位 2595 → 2675 ms（旧版 2397、4160、2595，新版 2025、2675、4939）。另取光标横坐标首次大于零，代表提示符已出现，中位 3258 → 2964 ms。首窗、输入区就绪、提示符出现是三个时点，结果不支持稳定提速。

**2. 没做到。** 三端首次打开本地 Files、编辑器、Git、差异、AI、运维、Web、设置与会话时均见非零容器。首轮 Web 使用 about:blank。又用本地 HTTP 页面复测，[Windows](screenshots/2026-12-14-01-accept-web-win.png)、[Mac](screenshots/2026-12-14-01-accept-web-mac.png) 和 [Linux](screenshots/2026-12-14-01-accept-web-linux.png) 的 Web 视图 449×745，标题和页面均正常。切换后终端 TEST-A / TEST-B、未保存文件和 Git 输入仍在，[Windows](screenshots/2026-12-14-01-accept-back-win.png)、[Mac](screenshots/2026-12-14-01-accept-back-mac.png)、[Linux](screenshots/2026-12-14-01-accept-back-linux.png) 均有记录。Windows、Mac 的 AI 未发送草稿能切回，未调用付费服务。Linux 触发关闭脏标签确认，自动选择取消，3 个标签和草稿保留。Windows、Linux 触发渲染崩溃后恢复 T2 和 2 个终端。Windows 恢复后左栏重选 Mac、重连并由任务打开文件，仍显示断开，另开隔离窗口可用。另有跨机连续保存误报及漏报冲突，见[跨设备文件验收](2026-12-13-03-cross-device-files.md#验收记录验收者填写)。未证明 SSH 隧道、传输中关闭保护或每个面板首帧均无闪烁。

**3. 没做到。** 三端通过合成输入法组合、中文与英文回显、xterm 粘贴、分栏组合键，切回能看到输出。Windows 通过 Electron 向测试窗口注入 Alt+F4 后该实例退出（未用物理键盘）。两组 Windows 内置 60 帧 P95 均从 17 升至 33 ms，主测独立采样中出现 167.2 ms 的单帧，负载较高的另两轮 P95 达 133.9 和 283.4 ms。不能确认高负载无卡顿。系统中文候选窗、原生剪贴板和 Mac / Linux 窗口管理器快捷键没有完整实测，需在对应桌面环境补验。

**4. 没做到。** 三端生产构建完成，Windows、Linux 的 Vitest（306 通过、3 跳过）、TypeScript 和两项面板渲染通过。Windows 首次在隔离副本运行 Vitest 时缺少仓库校验脚本，补齐原脚本后通过。另跑 Windows Go 的 `TestStatToFileInfoMarksDirectorySymlinks` 时，创建符号链接被系统拒绝，未更改权限。Mac 全量检查失败。

### Mac mini 独立全量检查

2026-12-14 在 `~/project/Termove` 运行 `python3 scripts/local-checks.py`，三份共用同一次结果。**19/20 通过，退出码 1，总耗时 33 分 51 秒。** 表中单位为秒，✓ 表示通过。

| Android | 运行时 | 构建 | 单元 | lint | API 35 允许通知 | API 35 拒绝通知 |
|---|---:|---:|---:|---:|---:|---:|
| 国际版 | ✓ 21 | ✓ 20 | ✓ 5 | ✓ 27 | **失败 744** | ✓ 219 |
| 国内版 | ✓ 13 | ✓ 22 | ✓ 6 | ✓ 24 | ✓ 546 | ✓ 204 |

- Android 运行时输入 ✓ 0，API 35 模拟器启动通过（脚本未单列秒数）。共享会话 Go ✓ 5。
- 桌面 Vitest ✓ 7，TypeScript ✓ 10，开发构建 ✓ 119，远程运维面板渲染 ✓ 5，跨设备文件面板渲染 ✓ 5。
- 复查路径为全量命令中的国际版 allow 组 → `GitIntegrationTest.packagedWorkspaceShowsBothLanguagesAndKeepsDraftOnRotation`。执行 `document.querySelector('.scm-popup button').click()` 时未达到预期 UI 状态。该组期间有并发构建及内存压力，未确认因果。另起临时 API 35 模拟器用本轮 APK 单跑国际版 Git 2/2 通过（20 秒），Files 国际版 2/2（26 秒）、国内版 2/2（22 秒）也通过。未稳定重现，保留全量失败判定。

**结论：验收不通过。** 内存目标满足。Windows 工作区恢复、跨设备文件与滚屏回归及全量检查仍有缺口。 见[后续需求](2026-12-14-03-acceptance-regressions.md)。
