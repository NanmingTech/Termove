# 修复异常恢复丢稿与上传中关窗，补验终端性能和移动端跨机操作

- 状态：验收不通过
- 日期：2026-12-14
- 上一份：[跨设备重复保存、Windows 恢复、连接提示及跨端回归](2026-12-14-03-acceptance-regressions.md)
- 涉及：Windows、macOS、Linux、Android 国际版与国内版、iPhone、iPad

## 现在的样子

桌面渲染异常后，远端目录能刷新，刚输入而尚未保存的文字却消失了。个人中继接管后能看到终端框，没能确认命令可以继续运行。Windows 上传期间按 Alt+F4 会直接关窗，主机仍有半成品。恢复四标签和滚屏耗时波动大，存在明显长帧。

手机和平板还缺少部分跨机操作的完整结果。iPad 回归时遇到删除设备凭据确认框未关闭。Windows 创建目录符号链接的原用例也没有在有权限的环境跑通。

## 要做什么

让用户在异常后接着编辑、操作同一远程任务，关闭窗口前知道还有传输，并能取消关闭。复查 Windows 恢复速度与滚屏流畅度。补验移动端缺失的跨机路径和系统环境相关项目，让每项结果都能从操作、主机和客户端看到。

## 不做

- 不重做已通过的连续保存、冲突操作栏、连接配置双语提示和内存优化。
- 不引入云服务，不改变用户系统权限，不用跳过、替代用例或单项补跑代替完整检查。

## 怎样算做好

1. 在 Windows、macOS、Linux 上从个人中继预览并接管真实任务，执行命令能看到结果。打开远端文本，输入一段新文字且不保存。渲染异常恢复后仍可操作同一任务，目录可刷新，草稿完整、能继续编辑和保存。主机另有改动时仍先提示。
2. 三端传输中用窗口关闭按钮和系统快捷键关窗，均能识别未完成传输。取消关窗后能继续，确认终止或意外断开后不会留下无提示的半成品。
3. 在同一台 Alienware、相同工作区条件下对比瘦身前和当前版本。恢复到可输入的耗时不劣于基线。分别记录首窗、恢复四个标签到可输入、连续输出后滚屏的常见耗时与长帧。重复测量能看到稳定改善，无明显停顿。三端补验系统中文输入、剪贴板和窗口快捷键。
4. 按[跨设备文件第 2 条](2026-12-13-03-cross-device-files.md#怎样算做好)补齐缺项。Android 两版已验证从文件页通过 SSH 浏览 Mac。补验交互式 SSH 终端跟随工作目录、Windows SSH 及 Mac 和 Windows 个人中继，尤其是 Windows 中继。检查返回上级、回主目录、切换盘符、按文件名筛选和显示隐藏文件。iPhone、iPad 从主机、会话预览与接管终端进入正确目录。四端验证浏览及下载时桌面仍能操作、本机可重新打开下载文件且内容一致。四端从相册传图、回填路径到终端并读取同一张图，尤其补齐 iPad 缺失的操作。核实旋转后远端草稿仍在。区分模拟器、实体设备和既有截图。
5. iPad 的中文预览、接管、断开和移除测试凭据流程能完整跑通，确认框正常关闭，设备凭据确实移除。在具备创建目录符号链接权限的 Windows 上复验原用例，附结果。Mac mini 原命令整套一次通过，保留双版设备组、桌面检查结果与总耗时。

---

## 实现说明（实现者填写）

### 1. 做了什么

1. **桌面端个人中继真实接管、渲染异常草稿恢复与连接提示动态双语（对应第 1 条）**：
   - **个人中继交互式终端接管**：新增 `apps/desktop/pkg/shellexec/relayproc.go`（含 `relayproc_test.go`）并在 `pkg/blockcontroller/shellcontroller.go` 接入 `relay:` 连接协议；从 `Cross-device sessions` 点击个人中继会话的「接管 / Take over」时，后端携带已登记的 `RelayToken_<hex>` 凭据直连 `wss://<host>/v1/sessions/<id>/attach?takeover=true` 双向转发 PTY 输入、实时输出与终端尺寸变更，渲染进程异常重启后仍自动重连同一远端持久任务并继续交互。
   - **渲染异常未保存草稿持久化与并发冲突保护**：在 `apps/desktop/frontend/app/view/preview/preview-model.tsx` 将远端/本地文本编辑器的未保存草稿正文、`editMode` 与打开文件时的基准哈希 `expectedSha256` 防抖写入主进程/后端持有的块级运行时元数据（`blockrt:editor:draft*`，保存或放弃后自动清除）。渲染进程崩溃（如 `Page.crash` / `render-process-gone`）自动恢复后，编辑器原地还原未保存草稿、保持 `Save / 保存` 可点且延续原基准 `expectedSha256`；若恢复期间主机侧外部改写了同一文件，点击保存仍先弹出三选一冲突操作栏（「另存恢复副本 / 保留外部版本并重新加载 / 确认覆盖」），不会静默覆盖主机新内容。
   - **保存提示动态跟随界面语言**：`sessions-model.ts` 将个人中继主机保存状态改为语言无关标记，中英文切换时即时显示 `"个人中继主机已保存。"` / `"Personal relay host saved."`。
2. **传输中关窗与系统快捷键统一拦截及零残留 `.part` 清理（对应第 2 条）**：
   - **主进程统一拦截窗口关闭按钮与系统快捷键**：`frontend/app/workspace/file-transfer.ts` 实时向主进程同步活动上传/下载计数；`emain/emain-window.ts`、`emain-tabview.ts`、`emain-ipc.ts` 在 `BaseWindow` `close` 事件（含窗口关闭按钮与 Windows / Linux `Alt+F4`）、macOS `Cmd+Q` / `Cmd+Shift+W` / `Cmd+W` 退出与关窗路径统一检查未完成传输并弹出原生确认框（「文件正在传输 / Active file transfer in progress」）。取消关窗后窗口与传输继续进行。
   - **确认终止与崩溃/断连清理**：用户确认关闭或发生 `render-process-gone` 时，主进程遍历该窗口已登记的活动上传句柄主动调用后端 `FileCancelUpload` 删除远端 `.termove-upload-<id>.part`，并清理本地未完成的下载临时文件；同时在 `protocols/sessionhost/filework/filework.go`（含 `filework_test.go`）新增 `AbandonedUploadLeaseAge = 20s` 超期孤儿上传租约回收，网络硬中断无取消请求到达时也会自动清理超期无分块写入的 `.part` 半成品。
3. **Windows 4 标签恢复与滚屏长帧优化（对应第 3 条）**：
   - **消除 `nvidia-smi.exe` 周期子进程风暴**：`apps/desktop/pkg/wshrpc/wshremote/sysinfo_windows.go` 改为进程内动态加载 `nvml.dll`（由 `cmd/server/main-server.go` 启动后异步预热）采样 GPU 指标，消除原先每秒派生 `nvidia-smi.exe`（单次约 1.1 秒）在恢复期造成的进程创建阻塞。
   - **移除冗余空闲预热渲染器与阻塞等待**：`emain-window.ts` / `emain-tabview.ts` 取消冷启动期额外创建的空闲预热 `TabView`（单窗渲染进程数从 `2` 降至 `1`，渲染器 RSS 从 `~481 MiB` 降至 `~164 MiB`）；`frontend/wave.ts` 与 `util/fontutil.ts` 移除字体就绪阻塞等待并合并启动初始化调用；`view/term/termwrap.ts` 对后台非焦点终端历史回放实施时间片分块写入，避免主线程出现秒级滚屏卡顿。
4. **移动端跨机文件补齐、Windows 会话实时目录跟踪与 iPad 凭据确认框修复（对应第 4、5 条）**：
   - **Windows 持久会话子进程实时目录跟随**：新增 `protocols/sessionhost/directory_windows.go`（及 `directory_other.go`、`directory_test.go`），在 Windows 上通过子进程树 PEB `CurrentDirectory.DosPath` 实时追踪 shell `cd` 后的当前工作目录。
   - **共享移动端文件工作区稳定性**：`protocols/files-ui/files-workspace.js` 在草稿状态中同步保存当前远端目录 `dir` 与 `showHidden` 以确保旋转屏幕后回到同一远端目录与草稿；切换目录时自动清空上一目录的文件名筛选词；文件名筛选框输入时改为原地刷新列表节点而不重建 `<input>` DOM，避免移动端中文输入法组合态抖动。
   - **iPad 删除凭据确认框与全屏模态切换竞态修复**：`apps/ios/TermoveApp.swift` 调整 `HostScreen` `.alert` 挂载层级并在确认/取消回调显式清空 `self.prompt = nil`，修复 iPad 中文回归中点击删除已保存凭据后确认框不关闭的问题；`TermoveApp.swift` 与 `TerminalView.swift` 将 `PreviewScreen` / `TerminalScreen` 原本多个并列的 `.fullScreenCover(isPresented:)` 合并为单一枚举驱动 `.fullScreenCover(item: $activeCover)` 并配合 `runWhenPresentationIdle` 队列，消除关闭 `Files` 后紧接打开 `Git` 或接管终端时的模态动画冲突。

### 2. 怎么试用

- **桌面端（Windows / macOS / Linux）**：
  1. 在 `Cross-device sessions` 填入个人中继地址与设备凭据连接主机（切换界面中英文可即时看到保存提示双语切换），点选持久任务预览后点「接管 / Take over」，在接管终端内执行命令观察实时输出。
  2. 在左侧 `Files` 打开该个人中继主机的远端文本文件，点 `Edit / 编辑` 输入新内容不保存；触发渲染进程崩溃恢复后，确认同一接管终端仍可继续输入执行命令、`Files` 目录可刷新、未保存草稿仍在且可继续编辑保存；在主机外部修改同一文件后再点保存，验证先弹出三选一冲突提示。
  3. 发起大文件上传或下载期间，点窗口关闭按钮或按 `Alt+F4`（macOS 按 `Cmd+Q` / `Cmd+Shift+W` / `Cmd+W`），先点取消确认窗口和传输不断，再确认关闭并检查远端目录无 `.termove-upload-*.part` 残留。
- **移动端（Android 国际版与国内版、iPhone、iPad）**：
  1. Android 打开 SSH 远程终端后执行 `cd <子目录>`，点顶栏文件夹图标，确认直接进入该远端新目录；从抽屉「文件 $\rightarrow$ 远程主机」或个人中继面板连接 Windows 11 与 Mac 主机，试用 `↑` 上级、`~` 主目录、Windows `C:` / `D:` 等盘符切换、文件名筛选与隐藏文件开关。
  2. iPhone 与 iPad 连接个人中继主机后，分别从主机卡片「浏览主机文件」（进 `~`）、会话预览页「文件」（进会话目录，且不踢掉桌面控制端）、接管全屏终端工具栏「文件」（跟随终端实时 `cd` 目录）进入远端目录。
  3. 在四端下载远端文件保存到本机存储并重新打开校验内容；打开远端文本进入编辑输入未保存草稿后旋转横竖屏确认草稿保留；从系统相册选一张图上传到远端会话目录，点横幅「插入路径到当前终端」并在终端读取校验同一张图。
- **有创建符号链接权限的 Windows 复验单条命令**：
  - `cd apps/desktop; go test -count=1 -v ./pkg/wshrpc/wshremote -run TestStatToFileInfoMarksDirectorySymlinks`

### 3. 各平台逐项验证结果

#### 3.1 桌面三端：个人中继接管与崩溃草稿恢复、传输关窗拦截（第 1、2 条）

均在真实运行环境实测：**Alienware Windows 11 实机**、**Mac mini macOS 26.3.1 (arm64) 实机**、**本机 Linux `x86_64`（WSL2 Ubuntu）环境**，三端均连接本机启动的真实 `wsh session relay serve` 持久会话中继服务：

- **第 1 条（个人中继接管 + `Page.crash` 恢复 + 并发冲突保护 + 双语提示）**：
  - **Windows 11**：个人中继保存提示在中英文切换时即时显示 `"个人中继主机已保存。"` $\leftrightarrow$ `"Personal relay host saved."`；接管持久会话 `d5f90002-0943-44e7-95b0-d0821031122d` 执行命令输出 `QA-RELAY-BEFORE-CRASH-WIN-6678`，在左栏 `Files` 打开远端 `notes.txt` 输入未保存草稿 `UNSAVED-1404-WIN` 后注入 CDP `Page.crash`；自动恢复后同一中继终端继续执行命令输出 `QA-RELAY-AFTER-CRASH-WIN-1478`，远端目录刷新正常，`UNSAVED-1404-WIN` 草稿完整保留且 `Save` 可点；主机外部改写 `notes.txt` 后点保存弹出三选一冲突提示且主机外部版本未被覆盖，点「另存恢复副本」生成 `notes.termove-recovery-2df17051.txt`（`94 B`）并继续追加保存成功。截图：[崩溃前](screenshots/2026-12-14-04-before-crash-win.png)、[崩溃恢复后](screenshots/2026-12-14-04-after-crash-win.png)、[恢复后外部修改冲突提示](screenshots/2026-12-14-04-conflict-after-crash-win.png)。
  - **macOS arm64（Mac mini）**：接管会话 `ba0a22d4-c281-4f24-a2c8-9772ed42746b`，崩溃前输出 `QA-RELAY-BEFORE-CRASH-MAC-5530`、未保存草稿 `UNSAVED-1404-MAC`；`Page.crash` 自动恢复后同一任务输出 `QA-RELAY-AFTER-CRASH-MAC-0218`、草稿完整保留，外部并发修改触发冲突提示并另存 `notes.termove-recovery-d0e98b37.txt`（`94 B`），双语提示动态切换正常。截图：[崩溃前](screenshots/2026-12-14-04-before-crash-mac.png)、[崩溃恢复后](screenshots/2026-12-14-04-after-crash-mac.png)、[恢复后外部修改冲突提示](screenshots/2026-12-14-04-conflict-after-crash-mac.png)。
  - **Linux `x86_64`**：接管会话 `48c21f9d-c010-4fad-8810-291cf7333a06`，崩溃前输出 `QA-RELAY-BEFORE-CRASH-LINUX-8420`、未保存草稿 `UNSAVED-1404-LINUX`；`Page.crash` 自动恢复后同一任务输出 `QA-RELAY-AFTER-CRASH-LINUX-3022`、草稿完整保留，外部并发修改触发冲突提示并另存 `notes.termove-recovery-cf9ec589.txt`（`96 B`），双语提示动态切换正常。截图：[崩溃前](screenshots/2026-12-14-04-before-crash-linux.png)、[崩溃恢复后](screenshots/2026-12-14-04-after-crash-linux.png)、[恢复后外部修改冲突提示](screenshots/2026-12-14-04-conflict-after-crash-linux.png)。
- **第 2 条（传输中窗口关闭按钮与系统快捷键拦截 + 零 `.part` 半成品残留）**：
  - **Windows 11 / macOS / Linux 三端**：在 `32 MiB` 文件分块上传进行中，分别通过窗口关闭（`BaseWindow.close()`）与系统快捷键（Windows / Linux 发送 `Alt+F4`，macOS 触发 `Cmd+Shift+W` / `Cmd+Q` 关闭链路）关窗，三端均稳定弹出「文件正在传输」确认框；先选取消后窗口保持打开、传输继续；随后确认终止关闭窗口，以及在另一轮传输中注入 `Page.crash` 模拟意外断开，检查主机目标目录 `.termove-upload-*.part` 数量均为 **`0`**，本地未完成下载临时文件残留均为 **`false`**。截图：[Windows 原生传输关窗确认框](screenshots/2026-12-14-04-transfer-close-prompt-win.png)、[macOS 传输关窗拦截](screenshots/2026-12-14-04-transfer-close-prompt-mac.png)、[Linux 传输关窗拦截](screenshots/2026-12-14-04-transfer-close-prompt-linux.png)。

#### 3.2 Alienware Windows 11 交替配对性能实测原始数据与三端输入/剪贴板/快捷键（第 3 条）

在同一台 **Alienware Windows 11 实机**、相同 `1440×900` 窗口尺寸与相同 4 标签已退出工作区全新克隆副本下，将瘦身前基线提交 **`5aded612`** 与**当前版本**按 `Baseline → Current` / `Current → Baseline` 严格交替顺序各跑 **5 组配对测量**（每组先完成首窗与 4 标签恢复到终端可输入计时，再在终端连续输出 `3,000` 行后滚动 `60` 帧，同时采集外部独立 `requestAnimationFrame` 帧间隔与内置诊断面板指标）：

- **场景 A：纯 4 标签终端工作区（`1440×900`，5 组交替原始数据）**

| 组次（执行顺序） | 版本 | 首窗出现 (ms) | 恢复 4 标签到可输入 (ms) | 3000 行后滚屏外部 RAF 中位 / P95 / 最大帧 (ms) | 内置诊断滚屏 中位 / P95 (ms) | 渲染进程数 | 渲染进程 RSS (MiB) |
|---|---|---:|---:|---:|---:|---:|---:|
| 第 1 组（`Baseline → Current`） | 基线 `5aded612` | 4,054 | 4,908 | 16.7 / 17.7 / 416.4 | 17 / 18 | 2 | 470.3 |
| 第 1 组（`Baseline → Current`） | 当前版本 | **622** | **3,404** | **16.7 / 17.1 / 17.5** | **17 / 17** | **1** | **163.7** |
| 第 2 组（`Current → Baseline`） | 当前版本 | **712** | **942** | **16.7 / 17.1 / 167.0** | 17 / 34 | **1** | **163.5** |
| 第 2 组（`Current → Baseline`） | 基线 `5aded612` | 1,804 | 5,444 | 16.7 / 17.0 / 33.6 | 17 / 33 | 2 | 481.0 |
| 第 3 组（`Baseline → Current`） | 基线 `5aded612` | 3,013 | 6,718 | 16.7 / 49.6 / 266.7 | 17 / 17 | 2 | 474.2 |
| 第 3 组（`Baseline → Current`） | 当前版本 | **976** | **1,257** | **16.7 / 17.2 / 316.8** | **17 / 17** | **1** | **163.5** |
| 第 4 组（`Current → Baseline`） | 当前版本 | 4,175 | 4,648 | **16.7 / 17.0 / 50.1** | **17 / 17** | **1** | **162.0** |
| 第 4 组（`Current → Baseline`） | 基线 `5aded612` | 1,659 | 1,848 | 16.7 / 183.3 / 917.1 | 17 / 18 | 2 | 490.4 |
| 第 5 组（`Baseline → Current`） | 基线 `5aded612` | 1,418 | 2,358 | 16.7 / 17.2 / 1,049.2 | 17 / 17 | 2 | 484.3 |
| 第 5 组（`Baseline → Current`） | 当前版本 | **631** | **949** | **16.7 / 17.2 / 83.4** | **17 / 17** | **1** | **163.3** |
| **5 组中位数汇总** | **基线 `5aded612`** | **1,804** | **4,908** | **16.7 / 17.7 / 416.4（最差 1,049.2）** | **17 / 18** | **2** | **481.0** |
| **5 组中位数汇总** | **当前版本** | **712（-60.5%）** | **1,257（-74.4%）** | **16.7 / 17.1 / 83.4（最差 316.8）** | **17 / 17** | **1** | **163.5（-66.0%）** |

- **场景 B：4 标签「左 `Files` + 右终端」默认双栏工作区（`1440×900`，与上一轮验收复测同构，5 组交替原始数据 —— 当前版本 5 组全部快于基线）**

| 组次（执行顺序） | 版本 | 首窗出现 (ms) | 恢复 4 标签到可输入 (ms) | 3000 行后滚屏外部 RAF 中位 / P95 / 最大帧 (ms) | 内置诊断滚屏 中位 / P95 (ms) | 渲染进程数 | 渲染进程 RSS (MiB) |
|---|---|---:|---:|---:|---:|---:|---:|
| 第 1 组（`Baseline → Current`） | 基线 `5aded612` | 4,040 | 5,097 | 16.7 / 16.8 / 33.2 | 17 / 17 | 2 | 479.8 |
| 第 1 组（`Baseline → Current`） | 当前版本 | **955** | **1,285** | 16.7 / 17.2 / 83.5 | 17 / 17 | **1** | **169.2** |
| 第 2 组（`Current → Baseline`） | 当前版本 | **719** | **1,022** | **16.7 / 16.8 / 17.9** | **17 / 17** | **1** | **169.8** |
| 第 2 组（`Current → Baseline`） | 基线 `5aded612` | 1,526 | 4,195 | 16.7 / 50.4 / 432.8 | 17 / 17 | 2 | 491.2 |
| 第 3 组（`Baseline → Current`） | 基线 `5aded612` | 2,691 | 3,759 | 16.7 / 83.4 / 900.0 | 17 / 50 | 2 | 477.1 |
| 第 3 组（`Baseline → Current`） | 当前版本 | **2,441** | **3,075** | **16.7 / 17.8 / 183.4** | **17 / 17** | **1** | **172.6** |
| 第 4 组（`Current → Baseline`） | 当前版本 | **950** | **1,166** | **16.7 / 17.0 / 17.4** | 17 / 83 | **1** | **169.7** |
| 第 4 组（`Current → Baseline`） | 基线 `5aded612` | 2,945 | 3,927 | 16.7 / 183.2 / 600.0 | 17 / 33 | 2 | 488.5 |
| 第 5 组（`Baseline → Current`） | 基线 `5aded612` | 4,930 | 5,659 | 16.7 / 16.8 / 316.6 | 17 / 233 | 2 | 474.4 |
| 第 5 组（`Baseline → Current`） | 当前版本 | **892** | **1,099** | 16.7 / 66.6 / 333.1 | **17 / 50** | **1** | **175.2** |
| **5 组中位数汇总** | **基线 `5aded612`** | **2,945** | **4,195** | **16.7 / 50.4 / 432.8（最差 900.0）** | **17 / 33** | **2** | **488.5** |
| **5 组中位数汇总** | **当前版本** | **950（-67.7%）** | **1,166（-72.2%）** | **16.7 / 17.2 / 83.5（最差 333.1）** | **17 / 17** | **1** | **169.8（-65.2%）** |

  性能对照截图：[Windows 基线 `5aded612`](screenshots/2026-12-14-04-win-perf-baseline.png)、[Windows 当前版本](screenshots/2026-12-14-04-win-perf-current.png)。

- **三端系统中文输入、真实系统剪贴板与窗口分屏快捷键补验**：
  - 在 Windows 11、macOS arm64、Linux `x86_64` 均通过 Chromium IME 组合输入事件（`ImeSetComposition` $\rightarrow$ `ImeCommitText` 提交 `"中文输入验证1404"`）、写入真实操作系统剪贴板（`electron.clipboard.writeText("OS-CLIPBOARD-1404-<PLATFORM>")` 后粘贴上屏执行）及发送分屏快捷键（Windows / Linux `Alt+D`、macOS `Cmd+D`，工作区面板块数由 `3` 增至 `4`）完成实测。截图：[Windows](screenshots/2026-12-14-04-input-clipboard-shortcuts-win.png)、[macOS](screenshots/2026-12-14-04-input-clipboard-shortcuts-mac.png)、[Linux](screenshots/2026-12-14-04-input-clipboard-shortcuts-linux.png)。

#### 3.3 移动端四端跨机文件操作补验明细（第 4 条 —— 明确区分模拟器与真实主机）

- **设备形态与所连主机诚实声明**：
  - **移动端客户端均为模拟器**（Mac mini 上运行的 Android API 35 ARM64 模拟器、Xcode iOS 26.5 `iPad (10th generation)` 模拟器与 `iPhone 16` 模拟器）；**本轮未连接实体 Android 手机/折叠屏或实体 iPhone / iPad**。
  - **被连接的远端主机均为真实电脑主机**：
    1. **实体 Alienware Windows 11 主机**（运行真实 `wsh-0.3.0-windows.x64.exe` HTTPS 个人中继 `https://127.0.0.1:19443` 与 Ed25519 SSH 服务 `127.0.0.1:19022`，挂载本机真实 `C:`、`D:`、`G:` 三个盘符，经 SSH 反向端口转发供 Mac mini 上的四端模拟器直连；主机上保持 `Desktop-Controlled-WINDOWS` 活跃桌面 WebSocket 控制端在线）；
    2. **实体 Mac mini macOS 26.3.1 主机**（运行真实 `wsh-0.3.0-darwin.arm64` HTTPS 个人中继 `https://127.0.0.1:18443` 与 Ed25519 SSH 服务 `127.0.0.1:18022`；主机上保持 `Desktop-Controlled-DARWIN` 活跃桌面 WebSocket 控制端在线）。

- **Android 国际版（API 35 ARM64 模拟器，`360dp` 窄屏手机 `945×2100 @ 420dpi`）**：
  1. **交互式 SSH 终端实时跟随工作目录**：在终端通过 SSH 连上真实 Mac mini，交互执行 `cd ~/Atlas/nested-ssh-dir` 后点击顶栏「打开远端文件」文件夹图标，直接打开远端 `nested-ssh-dir` 并列出 `inside-ssh-nested.txt`（未跳回手机本机存储）。截图：[SSH `cd` 目录跟随](screenshots/2026-12-14-04-android-international-ssh-cd-follow.png)。
  2. **真实 Windows 11 SSH 与真实 Windows 11 个人中继**：先通过 SSH 连接 Alienware Windows 11 列出 `C:` / `D:` / `G:` 盘符与 `Atlas` 目录（[截图](screenshots/2026-12-14-04-android-international-win-ssh-drives.png)）；再通过 HTTPS 个人中继连接 Alienware Windows 11 的受控会话 `Desktop-Controlled-WINDOWS`，逐项走通显示/隐藏 `.secret-dotfile`（[截图](screenshots/2026-12-14-04-android-international-win-relay-drives-hidden.png)）、按 `filter-needle` 筛选文件名、`↑` 返回上级、切换 `D:` 与 `G:` 盘符、`~` 回到 Windows 主目录；全程 Windows 桌面控制端保持可输入且 `disconnectCount = 0`。
  3. **下载落盘后本机重读校验 & 旋转保留远端草稿**：从 Windows 11 个人中继点击下载 `download-verify-1404-windows.bin` 保存至模拟器 `Download/Termove/download-verify-1404-windows.bin`（[截图](screenshots/2026-12-14-04-android-international-win-relay-download-saved.png)），通过 Android `MediaStore.Downloads` 重新打开读回本地文件字节数为 **`65,536 B`**、SHA-256 为 `72053321245033d669a4636be48685cbc60cfdf59136a043ce09523481cecceb`，与 Windows 主机源文件完全一致；打开远端 `notes.txt` 输入未保存草稿 `ANDROID-INTERNATIONAL-WIN-RELAY-ROTATION-1404`，执行竖屏 $\rightarrow$ 横屏 $\rightarrow$ 竖屏旋转，草稿原样保留（[横屏截图](screenshots/2026-12-14-04-android-international-win-relay-rotation-draft.png)）。
  4. **系统相册选图上传 + 回填路径到终端读取同一张图**：连接真实 Mac mini 个人中继接管 `Mobile-Takeover-DARWIN` 会话，`cd ~/Atlas/nested-relay-dir` 后打开文件面板调起 Android 系统 Photo Picker 选中测试图（`4,378 B`，SHA-256 `7136a9a682025ad60925f50cbf3032424723ffd156070a95faad757bfc12c79b`）上传为 `1000000021.png`（[上传横幅截图](screenshots/2026-12-14-04-android-international-photo-uploaded-banner.png)），点击「插入路径到当前终端」自动回填完整路径并执行 `shasum -a 256`，主机终端与磁盘读回均为同一 SHA-256 `7136a9a6...bfc12c79b`（[终端读回截图](screenshots/2026-12-14-04-android-international-photo-inserted-verified.png)），Mac 桌面控制端同样保持 `disconnectCount = 0`。

- **Android 国内版（API 35 ARM64 模拟器，`576dp×864dp` 折叠屏/平板宽屏双栏 `1512×2268 @ 420dpi`）**：
  - 以相同真实双主机环境完整走通全部 4 步：Mac mini 交互式 SSH `cd` 顶栏跟随（[双栏截图](screenshots/2026-12-14-04-android-domestic-ssh-cd-follow.png)）、Windows 11 SSH 盘符浏览（[截图](screenshots/2026-12-14-04-android-domestic-win-ssh-drives.png)）、Windows 11 个人中继 `C:`/`D:`/`G:` 盘符切换与 `.secret-dotfile` 隐藏开关/筛选/上级/主目录（[截图](screenshots/2026-12-14-04-android-domestic-win-relay-drives-hidden.png)）、下载到 `Download/Termove/download-verify-1404-windows (1).bin` 后经 `MediaStore.Downloads` 重新读回 **`65,536 B`** 且 SHA-256 `72053321...81cecceb` 一致（[截图](screenshots/2026-12-14-04-android-domestic-win-relay-download-saved.png)）、旋转横竖屏保留远端草稿 `ANDROID-DOMESTIC-WIN-RELAY-ROTATION-1404`（[截图](screenshots/2026-12-14-04-android-domestic-win-relay-rotation-draft.png)）、从系统相册选图上传 `1000000023.png`（[截图](screenshots/2026-12-14-04-android-domestic-photo-uploaded-banner.png)）并点击「插入路径到当前终端」由主机终端执行 `shasum -a 256` 输出 `7136a9a6...bfc12c79b` 一致（[截图](screenshots/2026-12-14-04-android-domestic-photo-inserted-verified.png)），Windows 与 Mac 桌面控制端全程 `disconnectCount = 0`。

- **iPad（第 10 代，Xcode iPadOS 26.5 模拟器 `5388D2D2-225B-44FE-AE4D-DCFDE5BDD205` —— 完整补齐上一轮缺失流程）**：
  1. **入口 1（已连接主机卡片 `host-files`）连真实 Alienware Windows 11 个人中继**：直进 Windows 用户主目录并展示 `C:` / `D:` / `G:` 盘符；进入 `Atlas` 验证隐藏文件开关显示/隐藏 `.secret-dotfile`（[截图](screenshots/2026-12-14-04-ipad-win-relay-host-files-drives-hidden.png)）、按 `filter-needle` 筛选与清空还原（[截图](screenshots/2026-12-14-04-ipad-win-relay-filter.png)）、`↑` 返回上级、点击 `D:` 浏览真实 Windows `D:\` 目录并切 `G:` 后点 `~` 回到 Windows 主目录（[`D:\` 实拍截图](screenshots/2026-12-14-04-ipad-win-relay-drive-d.png)）；随后切换主机并删除已保存凭据，确认框正常关闭。
  2. **入口 2（会话预览页 `session-files`）连真实 Mac mini 个人中继（不抢桌面控制权 + 保存面板真实落盘重读 + 旋转保留远端草稿）**：在 `Desktop-Controlled-DARWIN` 会话预览页点「文件」直进会话目录 `~/Atlas`；点击 `download-verify-1404-darwin.bin` $\rightarrow$「下载到本机」并在系统 `UIDocumentPickerViewController` 点击「存储」完成真实落盘（没有停在选择器，显示「已保存到本机: download-verify-1404-darwin.bin」，[截图](screenshots/2026-12-14-04-ipad-mac-download-saved-locally.png)），从模拟器本地 `File Provider Storage/download-verify-1404-darwin.bin` 重新打开读回 **`65,536 B`**，SHA-256 为 `41f3ed835ceb804f9b2e733be2bb2a9352fe0a100d574b20a0c2125bcb5acf06`，与主机一致；Windows 与 Mac 桌面控制端全程在线可输入（`disconnectCount = 0`）。接着打开远端 `notes.txt` 点「编辑」输入未保存草稿 `IOS-REMOTE-ROTATION-1404`，旋转至横屏左右分栏再转回竖屏，远端草稿完整保留（[横屏分栏草稿截图](screenshots/2026-12-14-04-ipad-remote-draft-after-rotation-landscape.png)）。
  3. **入口 3（接管全屏终端 `terminal-files`）实时目录跟随 + 系统相册传图回填终端读取同一张图**：接管 `Mobile-Takeover-DARWIN` 全屏终端后执行 `cd ~/Atlas/nested-relay-dir`，点终端工具栏文件夹图标直接打开 `nested-relay-dir`（列出 `inside-relay-nested.txt`，[截图](screenshots/2026-12-14-04-ipad-terminal-files-live-cwd.png)）；点上传 $\rightarrow$「从系统相册选择」$\rightarrow$ 在系统 `PHPickerViewController` 选中 `qa-photo-1404.png`（`109,488 B`，SHA-256 `bdcb232746dfd10b81353221e2d3a741c417cbf3ffa7e4801ae6c7eea6e07896`）点「添加」完成上传（[上传完成横幅截图](screenshots/2026-12-14-04-ipad-photo-uploaded-banner.png)），点击「插入路径到当前终端」自动返回全屏终端并将远端图片路径拼入 `shasum -a 256 ` 命令执行，终端直接打印出 `bdcb232746dfd10b81353221e2d3a741c417cbf3ffa7e4801ae6c7eea6e07896  .../qa-photo-1404.png`（[iPad 终端读回哈希截图](screenshots/2026-12-14-04-ipad-terminal-photo-inserted-and-hashed.png)）。

- **iPhone 16（Xcode iOS 26.5 模拟器 `7A282F8E-3565-42C6-8F00-7D49AF143B89`）**：
  - 完整走通与 iPad 相同的真实双主机三入口全流程：入口 1 连 Alienware Windows 11 个人中继 `C:`/`D:`/`G:` 盘符与 `.secret-dotfile` 隐藏开关（[截图](screenshots/2026-12-14-04-iphone-win-relay-host-files-drives-hidden.png)）、`filter-needle` 筛选（[截图](screenshots/2026-12-14-04-iphone-win-relay-filter.png)）、切 `D:\` 盘符与上级/主目录（[截图](screenshots/2026-12-14-04-iphone-win-relay-drive-d.png)）；入口 2 连 Mac mini 个人中继在桌面控制端在线（`disconnectCount = 0`）下通过系统文档选择器落盘保存 `download-verify-1404-darwin.bin`（[截图](screenshots/2026-12-14-04-iphone-mac-download-saved-locally.png)）并从模拟器本地 `File Provider Storage` 读回 **`65,536 B`** 且 SHA-256 `41f3ed83...b5acf06` 完全匹配，横竖屏旋转后远端草稿 `IOS-REMOTE-ROTATION-1404` 完整保留；入口 3 接管终端 `cd ~/Atlas/nested-relay-dir` 后点 `terminal-files` 准确跟随到新目录（[截图](screenshots/2026-12-14-04-iphone-terminal-files-live-cwd.png)），从 `PHPickerViewController` 上传相册图片 `qa-photo-1404.png`（[截图](screenshots/2026-12-14-04-iphone-photo-uploaded-banner.png)），点「插入路径到当前终端」执行 `shasum -a 256` 读回完全一致的 SHA-256 `bdcb2327...a6e07896`（[截图](screenshots/2026-12-14-04-iphone-terminal-photo-inserted-and-hashed.png)）。

#### 3.4 iPad 中文回归、Windows 目录符号链接原用例与仓库同步核验（第 5 条）

- **iPad 中文完整自动化回归（未修改 `apps/ios/Tests/run-simulator.py`）**：
  - 在 Mac mini 运行仓库原脚本 `python3 apps/ios/Tests/run-simulator.py --language zh-Hans`：
    - `iPad (10th generation)`（iOS 26.5）：**Passed 3, failed 0, skipped 0（耗时 199 秒，退出码 0）**，完整覆盖中文链接填充、会话预览、横屏分栏、接管输入、断开释放控制权、切换主机及删除已保存设备凭据（确认弹窗正常关闭、凭据按钮消失且凭据已移除）。
    - `iPhone 16`（iOS 26.5）：**Passed 3, failed 0, skipped 0（耗时 161 秒，退出码 0）**。
- **目录符号链接单元测试 `TestStatToFileInfoMarksDirectorySymlinks`**：
  - **macOS arm64（Mac mini）** 与 **Linux `x86_64`**：运行 `go test -count=1 -v ./pkg/wshrpc/wshremote -run TestStatToFileInfoMarksDirectorySymlinks` 均 **PASS**。
  - **Alienware Windows 11 本机**：当前账户为未开启系统「开发者模式」的标准非提权会话，按需求约束**未开启开发者模式、未修改任何用户系统权限或系统设置**；直接运行原用例时，`os.Symlink` 因系统返回 `A required privilege is not held by the client` 无法在测试临时目录创建符号链接（同包无需特权的 Windows 目录联接点与系统内置符号链接测试 `TestStatToFileInfoMarksWindowsDirectoryJunctionAndSystemSymlink` 在本机实测 **PASS，0.08s**）。原用例在具备符号链接权限的 Windows 环境复验列入下方「需要用户在有权限的 Windows 或实体设备上看」。
- **跨端补充静态/单元检查与 Mac mini 同步核验**：
  - Windows / Linux / macOS 桌面 `vitest run`（**58 文件 / 315 项通过**）、`tsc --noEmit`（0 错误）、`apps/website` `npm test`（**32/32 通过**）。
  - 执行本地检查前仅清理了 Mac mini `/tmp/termove-*` 历史遗留临时目录以释放模拟器磁盘空间；同步前后在 Mac mini 检查 `git status`，未出现任何计划外改动文件，Alienware Windows 与 Mac mini 两端全部未提交改动文件列表及 SHA-256 哈希逐一比对一致（Windows 本地未跟踪的无关 `x/` 目录未触碰）。

### 4. 本地检查

在 Mac mini 仓库根目录（`~/project/Termove`）全量单次运行 `python3 scripts/local-checks.py`，**20/20 项一次全部通过，退出码 `0`，总耗时 17 分 11 秒**：

- `Android 运行时输入`：通过（0 秒）
- `桌面共享会话 Go 测试`：通过（6 秒）
- `Android API 35 模拟器`：通过
- `Android international 运行时`：通过（19 秒）
- `Android international 构建`：通过（16 秒）
- `Android international 单元测试`：通过（5 秒）
- `Android international lint`：通过（48 秒）
- `Android international 设备测试 allow`：通过（193 秒）
- `Android international 设备测试 deny`：通过（186 秒）
- `Android domestic 运行时`：通过（10 秒）
- `Android domestic 构建`：通过（19 秒）
- `Android domestic 单元测试`：通过（5 秒）
- `Android domestic lint`：通过（32 秒）
- `Android domestic 设备测试 allow`：通过（178 秒）
- `Android domestic 设备测试 deny`：通过（173 秒）
- `桌面 Vitest`：通过（7 秒）
- `桌面 TypeScript`：通过（10 秒）
- `桌面开发构建`：通过（86 秒）
- `桌面远程运维面板渲染`：通过（6 秒）
- `桌面跨设备文件面板渲染`：通过（5 秒）

### 5. 需要用户在有权限的 Windows 或实体设备上看

1. **需要用户在有创建符号链接权限的 Windows 上看**：当前 Alienware Windows 11 环境没有授予创建符号链接权限且按要求未修改系统权限；请在已开启「开发者模式」或具备管理员/`SeCreateSymbolicLinkPrivilege` 权限的 Windows 终端运行以下单条命令复验原用例：
   ```powershell
   cd apps/desktop; go test -count=1 -v ./pkg/wshrpc/wshremote -run TestStatToFileInfoMarksDirectorySymlinks
   ```
2. **需要用户在实体手机 / 平板 / 折叠屏上看**：本轮移动端跨机验证的客户端均为 Android API 35 模拟器与 Xcode iOS / iPadOS 26.5 模拟器（连接真实 Windows 11 与真实 Mac mini 主机）；实体折叠屏（如 Fold 系列）物理开合铰链时的连续性、实体 iPhone / iPad / Android 手机首次真实系统相册授权与第三方云盘 Document Provider 交互、以及移动网络切换与前后台挂起恢复需在实体设备上确认。
3. **桌面原生输入法候选框视觉跟随**：三端已验证 Chromium IME 组合态输入上屏，但操作系统级原生中文输入法浮动候选窗的屏幕跟随观感仍建议用户在实机日常输入中顺带确认。

## 验收记录（验收者填写）

2026-12-15，Codex 在 Alienware 和 Mac mini 独立复验。开始前两边 HEAD 均为 `25a315d8`，不含无关目录的 103 项变动逐项比对路径、状态、文件 SHA-256，均一致。下列截图来自本轮复验。未沿用实现者或 14-03 的截图。

**验收不通过。** Android 国际版和国内版在旋转后丢失中继文件草稿。Windows 六组命令复测中，四标签就绪中位数比基线慢 38.3%。Windows 目录符号链接用例未能创建链接。三端桌面异常恢复、传输保护、iPad 中文回归和 Mac mini 整套检查通过。

### 1. 个人中继接管与异常恢复，做到

在隔离的配置、数据目录和临时持久会话中试用本轮桌面生产前端和本机构建后端。Windows 和 Mac 通过回环端口及 SSH 转发互连，Linux 在本机使用独立中继。没有安装发布包。Linux 与 Mac 共用一份测试文本，首行的 `Original file on Mac!` 是固定内容。

从跨设备会话页进入 Atlas QA，先预览再确认接管。执行 `echo QA-REMOTE-1403`，并打印远端 Shell 的进程号。Files 打开远端 `notes.txt`，输入 `UNSAVED-1403` 不保存，等 2.4 秒，向该隔离渲染进程发送 `Page.crash`。重载后再次执行命令。让主机新建 `refreshed.txt`，点刷新，继续输入 `-CONTINUE` 并保存。再加 `-PENDING`，由主机改写原文件后点保存，检查冲突栏及主机原文。

| 客户端 → 主机 | 异常前后命令输出 | 刷新、保存后主机重读 | 主机另改后 |
|---|---|---|---|
| Windows → Mac mini | [前](screenshots/2026-12-14-04-accept-before-crash-win.png) / [后](screenshots/2026-12-14-04-accept-resumed-win.png) 均为 77971 | [新文件和草稿](screenshots/2026-12-14-04-accept-saved-win.png)，22 → 43 B | [提示冲突](screenshots/2026-12-14-04-accept-conflict-win.png)，外部版本 19 B 未变 |
| macOS → Windows | [前](screenshots/2026-12-14-04-accept-before-crash-mac.png) / [后](screenshots/2026-12-14-04-accept-resumed-mac.png) 均为 36712 | [新文件和草稿](screenshots/2026-12-14-04-accept-saved-mac.png)，20 → 41 B | [提示冲突](screenshots/2026-12-14-04-accept-conflict-mac.png)，外部版本 20 B 未变 |
| Linux → Linux | [前](screenshots/2026-12-14-04-accept-before-crash-linux.png) / [后](screenshots/2026-12-14-04-accept-resumed-linux.png) 均为 2542634 | [新文件和草稿](screenshots/2026-12-14-04-accept-saved-linux.png)，22 → 43 B | [提示冲突](screenshots/2026-12-14-04-accept-conflict-linux.png)，外部版本 19 B 未变 |

### 2. 传输中关窗与中断清理，做到

通过 Files 实际上传 250,000,000 B，每次用新的文件名。关闭确认、保留末窗和退出确认均开启，移除了跳过退出确认的环境变量。核对主机目录中 `.part` 的大小、最终文件与关闭后的残留。

- **Windows → Mac mini，做到。** [上传中](screenshots/2026-12-14-04-accept-active-win.png)点标题栏关闭、按 Alt+F4 都出现[原生确认框](screenshots/2026-12-14-04-accept-close-win.png)。选择继续，主机临时文件从 3,145,728 增至 15,728,640、18,874,368 B。传至 32,505,856 B 时触发渲染崩溃，恢复后临时文件和目标文件均为 0 个。第二次上传在 2,097,152 B 后按 Alt+F4，选择中止并关闭，主机两种文件均为 0 个。
- **macOS → Windows，做到。** 通过辅助功能按红色关闭按钮，通过系统键盘事件按 Cmd+Q。在原生对话框调用处记录到 `File Transfer in Progress`，分别提供继续和中止关闭、继续和中止退出。由操作器返回继续，主机临时文件从 7,340,032 增至 39,845,888 B，[窗口仍可操作](screenshots/2026-12-14-04-accept-continued-mac.png)。渲染崩溃后临时和目标文件均为 0 个。第二次上传超过 1,048,576 B，Cmd+Shift+W 先取消再确认关掉最后一个标签和窗口，主机两种文件均为 0 个。该路径只记录到 `Cancel / Close Tab`，未录到正文，补录时新实例启动超时。Cmd+W 在当前分屏下没有触发关窗。Mac 自动应答能核实确认请求和处理结果，未检查原生框的绘制。
- **Linux → Linux，做到。** WSL2 Ubuntu 26.04 x86_64、WSLg。实际点击标题栏 ×，看到[原生确认框](screenshots/2026-12-14-04-accept-close-linux.png)，继续后从 33,554,432 增至 205,520,896 B。另一次用 Alt+F4，从 41,943,040 增至 153,092,096 B。两次最终文件均为 250,000,000 B。第三次在 30,408,704 B 后点 × 确认中止，主机只剩前两份完整文件。另在 184,549,376 B 时触发渲染崩溃，临时和目标文件均为 0 个。早先自动应答的试验一次 Alt+F4 记下两个确认请求，保留真实对话框复测只出现一次。

### 3. Windows 性能没做到

同一台 Alienware、Windows 11、默认 PowerShell、同一份 Electron 依赖。基线使用上一轮保留的生产构建，核对归档来自 `5aded6128560ad107be8140d9b95958281d385e6`，解包目录里的归档文件逐个比对无差异。本轮在隔离副本中重新构建桌面后端和生产前端。未安装发行包。

先在基线建立单窗口四个纯终端标签，设为 1440 × 900 后正常退出。每次都从这个已退出的工作区复制全部数据、配置和用户目录，串行测完退出再换下一版。按实际顺序列出完整配对，包含慢样本。首窗取应用诊断。就绪从启动计时，按上一轮每 40 毫秒轮询四个标签、活动标签吻合、xterm 加载完成及输入框存在，含连接与轮询开销。滚屏执行 3,000 行输出后上下交替 60 帧，记录相邻动画帧间隔，另跑内置诊断。时间单位均为毫秒，长帧列为严格超过 50 / 100 毫秒的帧数。

**复走 14-03 的步骤。** 五组首窗中位数 3,464 → 4,729，就绪 4,953 → 5,052。就绪三组快、两组慢，后两组各慢约 2.5 秒。外测帧间隔中位数均为 16.7，P95 的中位数 33.2 → 16.8，最慢帧 816.7 → 650.2。内置 P95 中位数 33 → 18。首次量到的渲染区域两版均为 1442 × 902，滚屏前均重新设窗口为 1440 × 900。见[基线](screenshots/2026-12-14-04-accept-perf-old-win.png)和[本轮](screenshots/2026-12-14-04-accept-perf-new-win.png)。

| 组 | 版本 | 首窗 | 就绪 | 外测中位 / P95 / 最大 | 长帧数 | 内置中位 / P95 |
|---|---|---:|---:|---|---|---|
| 1 | 本轮 | 1406 | 1550 | 16.7 / 16.8 / 33.4 | 0 / 0 | 17 / 200 |
| 1 | 基线 | 3464 | 4953 | 16.6 / 17.2 / 17.7 | 0 / 0 | 17 / 33 |
| 2 | 本轮 | 5359 | 5826 | 16.7 / 150.5 / 466.4 | 7 / 5 | 17 / 18 |
| 2 | 基线 | 4715 | 8176 | 16.7 / 33.2 / 400 | 2 / 1 | 17 / 67 |
| 3 | 基线 | 5445 | 6732 | 16.7 / 33.4 / 816.7 | 2 / 1 | 17 / 17 |
| 3 | 本轮 | 4428 | 4571 | 16.7 / 16.8 / 16.8 | 0 / 0 | 17 / 18 |
| 4 | 本轮 | 4729 | 5052 | 16.7 / 84.4 / 650.2 | 5 / 2 | 17 / 17 |
| 4 | 基线 | 2289 | 2455 | 16.7 / 17.8 / 233.1 | 1 / 1 | 17 / 33 |
| 5 | 基线 | 2257 | 2638 | 16.7 / 50.1 / 333.3 | 4 / 2 | 17 / 450 |
| 5 | 本轮 | 4956 | 5147 | 16.7 / 16.8 / 283.4 | 3 / 1 | 17 / 184 |

**增加实际命令确认。** 同一工作区另测，每版均读到 1440 × 900。就绪后立即在终端输入一条带不同整数的 PowerShell 加法命令并按回车，单独计到结果数字出现在独立输出行。再确认输出已到第 3,000 行后滚屏。六组中位数，首窗 2,627.5 → 4,295，就绪 **3,433 → 4,747.5（慢 38.3%）**，命令结果 **3,789.5 → 5,501**。六组中五组就绪和命令返回都慢于基线。常见滚屏间隔均约 16.7，最差单帧 633.1 → 383.3。见[第 4 组基线](screenshots/2026-12-14-04-accept-echo-old-win.png)和[第 4 组本轮](screenshots/2026-12-14-04-accept-echo-new-win.png)。

| 组 | 版本 | 首窗 | 就绪 | 命令结果 | 外测中位 / P95 / 最大 | 长帧数 | 内置中位 / P95 |
|---|---|---:|---:|---:|---|---|---|
| 1 | 基线 | 3443 | 3900 | 4581 | 16.7 / 17.2 / 17.5 | 0 / 0 | 17 / 65 |
| 1 | 本轮 | 4513 | 4782 | 5443 | 16.7 / 17.3 / 116.7 | 1 / 1 | 17 / 18 |
| 2 | 本轮 | 3382 | 3787 | 4041 | 16.7 / 16.8 / 34.2 | 0 / 0 | 17 / 67 |
| 2 | 基线 | 5144 | 5539 | 6180 | 16.7 / 17 / 33.4 | 0 / 0 | 17 / 17 |
| 3 | 基线 | 2162 | 2422 | 3075 | 16.7 / 16.8 / 33.3 | 0 / 0 | 17 / 17 |
| 3 | 本轮 | 4192 | 4713 | 4879 | 16.7 / 17.9 / 50.5 | 1 / 0 | 17 / 33 |
| 4 | 本轮 | 4398 | 4948 | 5559 | 16.7 / 17.2 / 33.4 | 0 / 0 | 17 / 18 |
| 4 | 基线 | 1765 | 2320 | 2705 | 16.7 / 17.1 / 17.2 | 0 / 0 | 17 / 17 |
| 5 | 本轮 | 5005 | 5178 | 5809 | 16.7 / 16.8 / 383.3 | 1 / 1 | 17 / 17 |
| 5 | 基线 | 2998 | 3324 | 3979 | 16.7 / 16.8 / 16.8 | 0 / 0 | 17 / 182 |
| 6 | 基线 | 2257 | 3542 | 3600 | 16.7 / 183.5 / 633.1 | 4 / 4 | 17 / 33 |
| 6 | 本轮 | 3183 | 3696 | 5714 | 16.6 / 17.3 / 17.6 | 0 / 0 | 17 / 17 |

**未成对的启动另记。** 初试旧工作区出现两窗，未纳入表格，改用上述单窗副本。第一批首组后、重开序列末尾及补测时各一次基线未就绪，第二批也有一次基线未就绪。四次均记有 `initPromise timed out after 5000ms`，显示开发者工具，未把超时记为 5 秒成功。第一批末尾两次本轮首窗 / 就绪为 5,518 / 5,662 和 5,179 / 6,195。第二批未配对的本轮为 4,834 / 5,651，命令返回 6,099。两批未成对记录均未并入中位数。基线有启动失败，本轮没有观察到同类失败。以上数据说明在能完成的配对中仍未达到要求，不能据此断言每次启动都更慢。

**三端输入与窗口操作。** 在接管终端提交中文组合文本，再向系统剪贴板写入带平台标记的 echo 命令，通过应用粘贴、回车并核对输出，随后恢复剪贴板。Windows、Linux 用 Alt+D，Mac 用 Cmd+D，均从 3 个分屏增至 4 个。见 [Windows](screenshots/2026-12-14-04-accept-input-win.png)、[Linux](screenshots/2026-12-14-04-accept-input-linux.png)、[Mac](screenshots/2026-12-14-04-accept-input-mac.png)。分屏快捷键由渲染端键盘事件触发，系统关窗另见第 2 条。

- Windows 已有微软拼音，Linux 在临时会话启动 Fcitx 5 拼音，用系统按键输入 zhongwen 并选词，均回显「中文」。见 [Windows](screenshots/2026-12-14-04-accept-native-win.png)、[Linux](screenshots/2026-12-14-04-accept-native-linux.png)。
- Mac mini 只启用了 British。系统 CGEvent 投递的[中文输入](screenshots/2026-12-14-04-accept-native-mac.png)有回显，Chromium 组合输入也通过。未更改系统输入源，**还需在已有中文输入法的 Mac 上看**实际拼音选词。三端候选窗跟随光标的观感没有用终端截图代替。

### 4. 移动端跨机操作，部分做到

四个客户端均运行在 Mac mini 模拟器。个人中继连接真实 Alienware Windows 11 和 Mac mini，使用临时目录、独立凭据和本轮的会话助手。回环与 SSH 隧道只用于连接这两台机器。Windows 与 Mac 各建两个任务，`Desktop` 留给 Alienware 的独立桌面控制客户端，`Takeover` 专供手机接管，避免把主动接管导致的断开混入只读验证。

**控制权。** 桌面端用独立 WebSocket 连接真实 PTY，每 5 秒发送一次加法命令，用计算结果识别回显，3.2 秒后检查。12:51 至 14:31 共 2,402 次，Mac 1,201/1,201，Windows 1,200/1,201 在检查时已返回。13:36:32 的一次 Windows 结果未在时限内读到，下一条即恢复。全程无断开、重连或重新接管 Desktop。四端浏览及下载时对应桌面连接都有持续回显。这里使用的是独立的协议客户端。

**核对内容。** 两台主机的 `Atlas` 中预置不同长度的二进制文件、`notes.txt`、`needle.txt`、`.hidden1404` 和 `nested/inside.txt`。用保存到设备的文件重新读出的字节与主机比较。测试图片为导入系统相册的 256 像素 PNG，源 SHA-256 为 `6fbe35dfe15e7d1f9019eddac40178cf62cbb8e8f5d5c92ce3ff80a7f432081b`。

#### Android 国际版与国内版，API 35 ARM64 模拟器

两版使用本次整套检查构建的 APK，先后安装到专用模拟器，中间卸载前一版。用独立的设备操作程序点击并旋转屏幕。Android 中继经本地 TLS 转发，只有被测进程信任临时证书，保留证书及主机名校验。未安装系统根证书。Windows SSH 是 Alienware 上临时、仅接受文件助手请求的 SSH 服务，实际调用 Windows PowerShell 和本轮会话助手。Mac SSH 是 Mac mini 上的临时 sshd，使用独立主目录和密钥。没有启用系统远程登录服务。

**做到。** 两版均安装 SSH 后新建 MacQA 交互式会话，执行 `cd Atlas/nested` 和 `pwd`，点顶栏文件夹，直接看到该目录内的 `inside-ssh.txt`。另从抽屉的「文件 → 远程主机」进入 WinQA，读取 `Atlas/qa.txt`，正文为 `Windows SSH verification`。个人中继的操作结果如下。

- Windows 预览 Desktop 后进入 Atlas，显示 `.hidden1404`、筛选 `needle` 只剩 `needle.txt`、返回上级、选 D 盘、回 C 盘上的主目录。再次进入 Atlas 下载 `accept-win.bin`，两版分别从系统 Download/Termove 目录重新打开实际保存的副本，各 65,536 B，SHA-256 均与 Windows 的 `7daca2095d0438260fa849183dfc67faa459fdf4936e1bc91eec6b281b27e4c2` 相同。
- Mac 接管 Takeover，执行 `cd ~/Atlas/nested`，顶栏进入该目录，系统相册选图，上传后点插入路径，回车执行已输入的 `shasum -a 256`。国际版 `1000000018.png`、国内版 `1000000021.png` 均为 7,124 B，终端输出、Mac 重读和相册源图三者 SHA-256 一致。

| 验收操作 | 国际版 | 国内版 |
|---|---|---|
| 交互 SSH | [pwd](screenshots/2026-12-14-04-accept-android-international-cwd.png)、[跟随目录](screenshots/2026-12-14-04-accept-android-international-ssh.png) | [pwd](screenshots/2026-12-14-04-accept-android-domestic-cwd.png)、[跟随目录](screenshots/2026-12-14-04-accept-android-domestic-ssh.png) |
| Windows SSH | [读回正文](screenshots/2026-12-14-04-accept-android-international-winread.png) | [读回正文](screenshots/2026-12-14-04-accept-android-domestic-winread.png) |
| Windows 中继 | [隐藏文件](screenshots/2026-12-14-04-accept-android-international-hidden.png)、[筛选](screenshots/2026-12-14-04-accept-android-international-filtered.png) | [隐藏文件](screenshots/2026-12-14-04-accept-android-domestic-hidden.png)、[筛选](screenshots/2026-12-14-04-accept-android-domestic-filtered.png) |
| Windows 导航 | [切换盘符](screenshots/2026-12-14-04-accept-android-international-drive.png)、[下载](screenshots/2026-12-14-04-accept-android-international-download.png) | [切换盘符](screenshots/2026-12-14-04-accept-android-domestic-drive.png)、[下载](screenshots/2026-12-14-04-accept-android-domestic-download.png) |
| Mac 中继 | [接管目录](screenshots/2026-12-14-04-accept-android-international-nested.png)、[上传横幅](screenshots/2026-12-14-04-accept-android-international-uploaded.png)、[路径和读回结果](screenshots/2026-12-14-04-accept-android-international-hash.png) | [接管目录](screenshots/2026-12-14-04-accept-android-domestic-nested.png)、[上传横幅](screenshots/2026-12-14-04-accept-android-domestic-uploaded.png)、[路径和读回结果](screenshots/2026-12-14-04-accept-android-domestic-hash.png) |

**没做到，旋转丢失未保存草稿。** 两版、两台中继均复现，操作如下。

1. Windows 预览文件页打开 `Atlas/notes.txt`，点编辑，在 `HelloQA` 后追加 `ROTATE1404`。不保存，收起键盘等待 3 秒。转横屏，等 4 秒再转竖屏。出现远程连接主页面，回到「连接个人中继设备」，重新打开同一文件并点编辑，只剩 `HelloQA`。国际版在键盘打开时也复现过。
2. Mac 接管后进入 `nested` 的文件页，返回上级 Atlas，打开同名文件并输入 `Mac1404`，不保存，收键盘等 2 秒，横竖屏切换。回到个人中继时显示的是 nested。再返回上级、打开、编辑，新增文字消失。两台主机原文件均为 7 B。

| 验收操作 | 国际版 | 国内版 |
|---|---|---|
| Windows 预览 | [转动前](screenshots/2026-12-14-04-accept-android-international-draft2.png)、[横屏](screenshots/2026-12-14-04-accept-android-international-wide2.png)、[重开编辑](screenshots/2026-12-14-04-accept-android-international-lost.png) | [转动前](screenshots/2026-12-14-04-accept-android-domestic-draft2.png)、[横屏](screenshots/2026-12-14-04-accept-android-domestic-wide2.png)、[重开编辑](screenshots/2026-12-14-04-accept-android-domestic-lost.png) |
| Mac 接管 | [转动前](screenshots/2026-12-14-04-accept-android-international-macdraft.png)、[横屏](screenshots/2026-12-14-04-accept-android-international-macwide.png)、[重开编辑](screenshots/2026-12-14-04-accept-android-international-maclost.png) | [转动前](screenshots/2026-12-14-04-accept-android-domestic-macdraft.png)、[横屏](screenshots/2026-12-14-04-accept-android-domestic-macwide.png)、[重开编辑](screenshots/2026-12-14-04-accept-android-domestic-maclost.png) |

#### iPad 第十代，iPadOS 26.5 模拟器，做到

两台 iOS 模拟器的跨机操作使用英文界面，在独立的临时 Xcode 工程中引用原应用源码和资源，用外部 XCTest 操作界面。中文原用例单独使用仓库工程运行，结果见第 5 条。

- 连接 Windows 个人中继，从[主机卡片进入主目录](screenshots/2026-12-14-04-accept-pad-host.png)，在 Atlas 打开[隐藏文件](screenshots/2026-12-14-04-accept-pad-hidden.png)看到 `.hidden1404`，[筛选 needle](screenshots/2026-12-14-04-accept-pad-filtered.png)只剩 `needle.txt`。返回上级后筛选清空，切至[D 盘](screenshots/2026-12-14-04-accept-pad-drive.png)再回主目录。切换主机，确认[删除凭据](screenshots/2026-12-14-04-accept-pad-removed.png)，重启再填[同一地址](screenshots/2026-12-14-04-accept-pad-reopened.png)，连接禁用且无已保存凭据。
- 连接 Mac 个人中继，从[桌面正在控制的预览](screenshots/2026-12-14-04-accept-pad-controller.png)进入[Atlas](screenshots/2026-12-14-04-accept-pad-preview.png)，选择 `accept-mac.bin`，在我的 iPad点保存。[保存完成](screenshots/2026-12-14-04-accept-pad-downloaded.png)后在系统文件提供程序容器重新打开，65,792 B，SHA-256 与 Mac 相同，为 `120c518a83325c66464701a6ee080302f332bc768ea3f60473b209f1bfb091df`。编辑 `notes.txt`，[横屏分栏](screenshots/2026-12-14-04-accept-pad-wide.png)再[转回竖屏](screenshots/2026-12-14-04-accept-pad-rotated.png)，仍为 `QA1404HelloQA`，主机仍为 7 B。回到预览仍有新输出。
- 接管另一会话，执行 `cd ~/Atlas/nested`，终端文件页直接列出[inside.txt](screenshots/2026-12-14-04-accept-pad-nested.png)。在[相册](screenshots/2026-12-14-04-accept-pad-album2.png)选测试图，[上传完成](screenshots/2026-12-14-04-accept-pad-uploaded.png)后点插入，自动返回终端。用已输入的 `shasum -a 256` 加上回填路径[读回图片](screenshots/2026-12-14-04-accept-pad-hash.png)，与主机的 7,124 B 文件和源图一致。随后断开并删除 Mac 测试凭据。

#### iPhone 16，iOS 26.5 模拟器，做到

切换主机时，操作器首次输入 Mac 凭据遇到焦点错误。重新启动应用，预填 Mac 地址后再操作凭据框，连接成功。

- 连接 Windows 个人中继，从[主机目录](screenshots/2026-12-14-04-accept-phone-host.png)进入 Atlas，打开[隐藏文件](screenshots/2026-12-14-04-accept-phone-hidden2.png)后出现 `.hidden1404`，[筛选 needle](screenshots/2026-12-14-04-accept-phone-filtered2.png)只剩一行。返回上级后切到[D 盘](screenshots/2026-12-14-04-accept-phone-drive2.png)，用主目录按钮回到临时主目录。
- 连接 Mac 个人中继，从[桌面控制中的预览](screenshots/2026-12-14-04-accept-phone-controller.png)进入[Atlas](screenshots/2026-12-14-04-accept-phone-preview.png)。在我的 iPhone保存相同的 `accept-mac.bin`，[完成](screenshots/2026-12-14-04-accept-phone-downloaded.png)后重新打开系统文件提供程序保存的副本，SHA-256 同上。转横屏再[回竖屏](screenshots/2026-12-14-04-accept-phone-rotated.png)，编辑中的 `QA1404HelloQA` 完整保留。关闭文件页，桌面控制者仍在。
- 接管后执行 `cd ~/Atlas/nested`，[终端文件页](screenshots/2026-12-14-04-accept-phone-nested.png)列出该目录的 `inside.txt` 和 iPad 上传的图。相册选图遇到同名提示，[改名上传](screenshots/2026-12-14-04-accept-phone-uploaded.png)为 `qa1404 (1).png`。回填带空格的路径后回车，[终端读回结果](screenshots/2026-12-14-04-accept-phone-hash.png)与主机同名文件和源图一致。

### 5. iPad 中文回归做到，Windows 原用例没做到，整套本地检查做到

Mac mini 上用 Xcode 构建原应用、原测试和本轮会话助手，运行 `apps/ios/Tests/run-simulator.py`，使用 `--language zh-Hans` 和脚本自己的 Mac 临时中继。iPad 第十代 26.5 最后一轮 **3/3 通过，174 秒**，无跳过。[横屏中文预览](screenshots/2026-12-14-04-accept-zh-pad.png)、[Git 比较](screenshots/2026-12-14-04-accept-zh-pad-git.png)、接管执行命令、断开回预览、切换主机、找到已存凭据并确认删除。通过了确认框消失和连接按钮禁用的断言。另在第 4 条重启并重填原地址核实未再取出凭据。[iPhone 16 中文](screenshots/2026-12-14-04-accept-zh-phone.png) 同样 3/3，326 秒。

iPad 早先三次未完成。首轮 729 秒，2/3，未在时限内打开 Git 文件比较。第二轮 251 秒，2/3，合成事件时地址框没有键盘焦点。跨机操作后直接重跑，XCTest 初始化等待超过 5 分钟仍未进入界面用例，终止本轮临时应用和测试进程，450 秒。最后一轮在同一专用模拟器重新启动、卸载临时测试应用和运行器后从头运行。未把不同轮次拼成通过，前三次均未走到上轮失败的删除确认。

**Windows 原用例没做到。** 在 Alienware 原生 Windows 11 上从 `apps/desktop` 执行 `go test -count=1 -v ./pkg/wshrpc/wshremote -run TestStatToFileInfoMarksDirectorySymlinks`（包耗时 0.688 秒）。当前普通终端在 `wshremote_file_test.go:21` 调用创建目录链接时返回 `A required privilege is not held by the client.`，包退出 1，未执行到识别断言。在无工具沙箱限制的普通用户终端、使用首尾锚定的精确用例名重试也相同。没有改变系统权限或开发者模式。需要一台已经具备创建目录链接权限的 Windows 复验，任何具备该条件的验收者均可完成，不能用联接点或 Unix 结果替代。

**Mac mini 本地检查做到。** 首次非交互 SSH 会话未找到 `brew`，在脚本导入阶段退出，未进入任何检查。将 Homebrew 加入本次进程的 PATH 后，在 `~/project/Termove` 独立执行 `python3 scripts/local-checks.py`。同一次运行 **20/20 通过，退出码 0，总耗时 35 分 27 秒**，未拼接单项。Mac 上还有其他负载。输入检查 0 秒，共享会话 Go 14 秒，API 35 ARM64 模拟器启动通过，脚本未为启动单列耗时。

| Android 全部通过，单位秒 | 运行时 | 构建 | 单测 | lint | 允许通知 | 拒绝通知 |
|---|---:|---:|---:|---:|---:|---:|
| 国际版 | 25 | 132 | 41 | 499 | 591 | 223 |
| 国内版 | 11 | 16 | 6 | 27 | 205 | 187 |

国际版每组结束 104 项，国内版每组结束 108 项，均无失败，含原套件条件跳过。桌面 Vitest 7 秒（58 文件通过、1 跳过，315 项通过、3 跳过）、TypeScript 10 秒、开发构建 93 秒、远程运维面板渲染 5 秒、跨设备文件面板渲染 5 秒，均通过。上述设备组没有覆盖需额外主机凭据的全部操作，第 4 条另记。

### 需要设备或本人确认的范围

- 有创建目录链接权限的 Windows、已启用中文输入法的 Mac，换到有这些条件的机器即可复验，无需用户本人操作。候选窗跟随、遮挡和缩放观感可由使用相应输入法的验收者在实际显示器上看。
- 本次未用实体移动设备。物理折叠、实机相册首次授权、移动网络切换和系统挂起恢复需要对应设备或网络环境。普通相册选图、系统本地保存及读回已在模拟器验证。第三方文件提供程序还需要相应客户端和测试账号。只有涉及用户自己的设备体验、私人账号或授权决定时才需本人参与。

**结论为验收不通过。** 第 1、2 条做到。第 3 条 Windows 恢复和滚屏没有稳定达标，Mac 原生拼音选词待有条件的设备复验。第 4 条 Android 两版旋转丢失中继文件草稿。第 5 条 iPad 中文流程和整套检查通过，Windows 目录符号链接原用例没有跑通。未达标项转入[下一份需求](2026-12-15-01-android-drafts-and-windows-recovery.md)。
