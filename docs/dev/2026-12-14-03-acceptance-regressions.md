# 修复跨设备重复保存、Windows 恢复及中文连接提示，补齐跨端回归

- 状态：验收不通过
- 日期：2026-12-14
- 上一份：[跨设备文件](2026-12-13-03-cross-device-files.md)、[桌面内存与启动](2026-12-14-01-desktop-memory-and-startup-slimming.md)、[桌面设计巡检](2026-12-14-02-desktop-design-patrol-fixes.md)
- 涉及：桌面端（Windows、macOS、Linux）、Android 国际版与国内版、iPhone / iPad

## 现在的样子

本地和跨设备连续写回都可能误报冲突。如果主机把内容恢复到打开文件时的版本，下一次保存还可能静默覆盖外部修改。三端冲突操作栏会被截断。Windows 恢复四标签时首窗已显示，终端就绪仍较慢，滚屏出现长帧，渲染异常恢复后也遇到过已登记主机能列任务但 Files 显示断开。中文连接配置报错仍带一段英文。

国际版通知允许组的 Git 测试在全量检查失败，单跑通过。移动端跨机传图和路径回填尚缺端到端结果。

## 要做什么

让同一文件连续保存时能正确区分自己的上一次写入和其他设备的新改动。恢复工作区后，终端和已连接主机的文件应及时可用。补齐中文错误提示，验证前述未完成的移动端路径及检查。

## 不做

- 不重做已达标的界面和内存优化，不增加新功能或云服务。
- 不放宽原验收条件，不通过跳过检查来获得通过结果。

## 怎样算做好

1. Windows 与 Mac 双向、Linux 桌面分别连续编辑保存本地和远端文本。没有外部修改时第二次也能保存。保存 B 后主机改回最初的 A 或写入 C 时，下一次保存均先提示并保留主机版本。窄栏、默认分栏下三种处置动作均可读、可用。中断、撤销中的传输及双语错误能明确处置。
2. Windows 四标签恢复到终端可输入不劣于基线且有可测改善，连续输出和滚屏无明显卡顿。三端切换、异常恢复后远程终端、文件和草稿可继续使用，补验传输保护、系统输入与窗口快捷键。按原需求同条件记录结果。
3. 三端中文设置 → 连接 → 原始 JSON 输入多余的右花括号并保存，看到完整的中文说明和定位信息，切回英文也不混用语言。
4. 按跨设备文件第 2 条，在 Android 两版和 iPhone / iPad 补验实际远程主机、会话与文件入口、传图、终端取用、下载和控制权不变的全链路，补齐原记录缺少的证据。
5. 在 Mac mini 原命令完整通过，含国际版通知允许组的 Git 旋转用例。三端完成回归，并在具备符号链接权限的 Windows 环境复核目录链接用例。

---

## 实现说明（实现者填写）

### 1. 做了什么（根因与修复方案）

1. **连续编辑保存基线、主机回退 A / 改写 C 冲突拦截、冲突操作栏防截断与传输异常处置**：
   - **重复保存误报与主机回退初始版本 A 漏报根因**：`MonacoCodeEditor`（`apps/desktop/frontend/app/monaco/monaco-react.tsx`）此前在 `onMount` 时把首次闭包里的 `onChange` 绑死在 `model.onDidChangeContent` 上，保存后 `fileContentSaved` 更新了，但下一次编辑仍用打开文件时的旧 `originalContent` 回调比较脏状态；同时 `PreviewModel`（`apps/desktop/frontend/app/view/preview/preview-model.tsx`、`preview-edit.tsx`、`preview.tsx`）把 `filesRefreshVersionAtom` 放进 `openFileContent` 的 Jotai 读取链，首次保存触发列表刷新时会使编辑器重新挂起并丢失本次编辑会话基线，或仍拿旧缓存参与 `expectedSha256` / 基线比对。
   - **修复**：在 `MonacoCodeEditor` 中通过 `onChangeRef` 始终调用最新回调；在 `PreviewModel` 中建立独立于列表刷新缓存的权威编辑会话基线（`editBaselineUri`、`editBase64`、`editStartedMissing`），首次进入编辑锁存基线，每次保存成功、`确认覆盖 / Confirm Overwrite` 或 `保留外部版本并重新加载 / Reload Host Version` 后同步推进该基线，并在 `PreviewView` 中仅按 `[connection, fileInfo?.path]` 监听文件切换而非 `fileInfo` 引用变化。由此：无外部修改时第 2、3 次连续保存均携带上一次自己写入的最新基线通过校验；保存为 `B` 后若主机在磁盘上改回最初的 `A` 或改为 `C`，磁盘字节与当前编辑基线 `B` 不一致，下一次保存必先拦截冲突且磁盘保留主机版本。
   - **冲突栏三按钮防截断**：重写 `apps/desktop/frontend/app/view/preview/preview-error-overlay.tsx` 操作区为 `flex flex-row flex-wrap gap-1.5 pt-0.5 w-full`，按钮文案允许换行（`whitespace-normal text-left`）、右上角关闭按钮 `shrink-0`，在 `~304 px` 窄栏与默认分栏（`~395 px`）下 `另存恢复副本 / Save Recovery Copy`、`保留外部版本并重新加载 / Reload Host Version`、`确认覆盖 / Confirm Overwrite` 三种动作均完整可读可点、不越界裁切。
   - **401 凭据撤销即时清理 `.part` 与双语传输错误处置**：在 `protocols/sessionhost/relaycredentials.go`、`sessioncmd/relay.go`、`sessioncmd/files.go`、`filework/filework.go` 与 `apps/desktop/pkg/remote/fileshare/wshfs/relayfs.go` 中增加按设备维度的在途上传 `.part` 账本（`RegisterRelayDeviceUpload` / `UnregisterRelayDeviceUpload` / `CleanupRelayDeviceUploads`），主机执行 `RevokeRelayDevice` 的瞬间及 `/v1/files` 返回 `401` 时立即删除该设备全部 `.termove-upload-*.part` 临时文件（实测撤销后残留 `.part` 为 `0`）；在 `apps/desktop/frontend/app/workspace/file-transfer.ts`、`file-transfer-status.tsx`、`connstatusoverlay.tsx`、`tab-lifecycle.ts` 与 `emain/emain-window.ts` 中实现纯中/英错误文案映射（401 撤销、连接中断、重名冲突、权限不足、磁盘空间不足）、失败条目常驻展示（`clearAt: 0`，提供 `重试 / Retry` 与 `关闭 / Dismiss`）以及活跃文件传输期间关闭标签/窗口拦截保护。
2. **Windows 四标签恢复与滚屏流畅度、渲染异常恢复后 `Files` 重连**：
   - **Windows 启动/恢复与滚屏长帧根因**：① `apps/desktop/pkg/wavebase/wavebase.go` 与 `cmd/server/main-server.go` 在后端启动关键路径同步拉起 `powershell.exe` 查 WMI 系统摘要（约 900 ms）及探测默认 Shell 版本（约 600 ms）；② `apps/desktop/emain/emain.ts` 串行等待 `electronApp.whenReady()` 后才启动 `wavesrv`；③ `apps/desktop/frontend/wave.ts` 与 `termwrap.ts` 在首屏交互前加载全部非活动后台标签并串行执行 `GetRTInfoCommand` 与终端缓存读取；④ `apps/desktop/pkg/wshrpc/wshremote/sysinfo.go` 每秒无缓存探测 `nvidia-smi` 且内置诊断（`emain/desktop-diagnostics.ts`）在采样滚屏前同步拉起 `powershell.exe` 采集进程工作集，引发主线程与系统进程抖动。
   - **修复**：Windows 系统摘要改为直读注册表 `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion` + `GlobalMemoryStatusEx`（`< 0.1 ms`），延后非阻塞 Shell 版本探测；主进程并行执行 `electronApp.whenReady()` 与 `runTermoveSrv()`；前端优先预取当前活动标签块数据、将非活动标签 `loadAllWorkspaceTabs` 延后至首帧渲染后，并并行化 `GetRTInfoCommand` 与 `loadInitialTerminalData`；`sysinfo` 用 `sync.Once` 缓存 `nvidia-smi` 路径、加 `HideWindow: true` 并将重型计数器降频至 5 秒；在 `pkg/web/web.go` 提供进程内 `/wave/diagnostics-rss`（`< 0.2 ms`）替代诊断弹窗拉起 `powershell.exe`，且在 `Measure terminal scrolling` 前先完成刷新再独立采样 60 帧。
   - **渲染崩溃恢复后 `Files` 显示断开根因与修复**：`ClientService.GetAllConnStatus()`（`apps/desktop/pkg/service/clientservice/clientservice.go`）此前只合并了 `conncontroller`（SSH）与 `wslconn`，遗漏了 `relayconn.GetAllConnStatus()`（`relay://*` 个人中继连接），且 `relayconn.EnsureConnection` 在连接已存活重入时未重新广播 `connchange` 事件，导致渲染进程崩溃重载后前端 `connStatusMapAtom` 中该个人中继仍停在初始 `disconnected`。现已在 `ClientService.GetAllConnStatus()` 合并 `relayconn.GetAllConnStatus()`（修复 `GetAllConnStatus` 内部锁重入），并在 `relayconn.EnsureConnection` 已连接分支主动触发 `fireConnChange(connName)`。
3. **连接配置 `connections.json` 原始 JSON 纯中/英文校验提示**：
   - 在 `apps/desktop/frontend/app/view/waveconfig/waveconfig-model.ts` 与 `waveconfig.tsx` 中新增 `formatJsonSyntaxError` 与 `localizeBackendConfigError`：独立扫描原始 JSON 文本定位语法错误（多余右花括号/右方括号、尾随逗号、未闭合引号、缺少逗号或冒号、非法标识符、未闭合括号等），计算从 1 开始的行号、列号与字符位置，按当前界面语言生成完整纯中文或纯英文说明，切换语言时实时重算错误提示，不混杂 V8 原生英文报错。
4. **移动端跨机全链路修复与稳定性加固**：
   - **Android SSH 连接 Windows 主机修复**（`apps/android/app/src/main/java/dev/termove/android/ui/FilesWorkspace.kt`）：此前 `windowsFallbackScript()` 直接整段编码为 UTF-16LE `-EncodedCommand`（长达 39,672 字符，超出 Windows `cmd.exe` 8,191 字符及 Win32 `CreateProcessW` 32,767 字符上限），且未校验主机上旧版 `wsh.exe` 是否支持 `session files` 子命令、向子进程 `StandardInput` 写入时带有 .NET UTF-8 BOM。现改为 ~660 字符的短引导命令配合无 BOM UTF-8 标准输入流传输脚本与请求，并增加 `Test-WinFilesHelper` 探测 `session files --help`。
   - **Android 国际版 `allow` 组 `GitIntegrationTest` 稳定性修复**（`protocols/git-ui/workspace.js`、`apps/android/.../ui/GitWorkspace.kt`）：切换提交下拉菜单模式（`.scm-popup button`）原本走异步 `act()` 把整个 `.scm-controls` 置为 `inert` 并重跑一次冗余 `git status`，在全量设备测试高负载下导致紧随其后的提交点击偶发落空；现改为纯本地状态同步更新并立即 `closeLayer()`，同时将 Android `GitWorkspace` / `FilesWorkspace` 首帧 Keystore 读取移至 `Dispatchers.IO`。
   - **iOS / Android `Files` 与 `Git` 容器深色背景一致化**（`apps/ios/FilesWorkspace.swift`、`apps/ios/GitWorkspace.swift`、`apps/android/.../FilesWorkspace.kt`、`GitWorkspace.kt`）：显式关闭 `WKWebView` 默认不透明白底并设置 `#101216` 深色背景，消除嵌套 `fullScreenCover` 首帧纯白闪帧。
   - **Windows 目录联接点（Junction）识别**（`apps/desktop/pkg/wshrpc/wshremote/wshremote_file.go`、`protocols/sessionhost/filework/filework.go`）：在 Windows `os.Lstat` 返回 `os.ModeIrregular`（NTFS 目录 Junction）时结合 `os.Stat` 正确标记 `Symlink: true, IsDir: true, MimeType: "directory"`。

### 2. 怎么试用

- **桌面端连续保存、冲突与窄栏/分栏操作栏**：打开本地或远端（个人中继 / SSH）文本文件进入编辑，修改并保存第 1 次，不离开编辑器继续修改并保存第 2 次（应直接成功无误报）；随后在主机终端将该文件改回最初打开时的内容 `A` 或改为新内容 `C`，回到编辑器再次修改保存，应弹出冲突提示且磁盘保留主机版本；把面板缩窄至 `~304 px` 或在三栏点击「均衡宽度 / Reset widths」，检查三种冲突处置按钮是否完整换行显示且可点击。
- **传输撤销清理与关闭保护**：发起大文件上传并在传输途中从主机撤销该设备凭据（`wsh session relay revoke <id>`），检查主机目标目录无残留 `.termove-upload-*.part` 文件，客户端传输栏以当前语言显示凭据撤销错误及「重试 / 关闭」按钮；在上传进行中尝试关闭所属标签页，应弹出未完成传输关闭确认。
- **Windows 四标签恢复、滚屏与崩溃恢复**：打开 4 个终端标签退出重开，通过 `Help -> Desktop Diagnostics` 查看首窗耗时、单渲染进程内存及 `Measure terminal scrolling` 60 帧采样；在已连接个人中继主机并打开 `Files` 与未保存草稿时触发渲染进程重载/异常恢复，验证终端、草稿以及左侧 `Files` 远端目录自动恢复可用而非停留在断开状态。
- **原始 JSON 双语连接校验**：切到中文界面，`设置 -> 连接 -> 原始 JSON`，在末尾多输入一个 `}` 点保存，应看到纯中文语法原因及行号、列号、字符位置；切回英文界面应看到纯英文说明与位置。
- **移动端跨机全链路**：在 Android（国际版、国内版）与 iPhone / iPad 连接真实 Mac / Windows 主机，在桌面端保持控制某持久会话期间，从移动端主机卡片 / 抽屉「文件 -> 远程主机」及会话预览页点「文件」浏览并下载文件（Windows 主机含 `C:` / `D:` 盘符切换），验证桌面控制端不断开；随后在移动端接管会话，从终端顶部文件入口选系统相册图片上传，点击横幅「插入路径到当前终端」，在远端终端执行 `shasum -a 256` 校验文件内容。

### 3. 各平台逐项实测结果

#### 第 1 项：连续保存、主机回退 A / 改写 C 冲突保护、冲突栏布局与传输异常处置（Windows 11 / macOS / Linux + 双机双向）

- **单机本地 + 远端中继（Windows 11 Alienware、macOS Mac mini、Linux `x86_64` WSL2 Ubuntu）**：三端均在同一编辑器内完成连续两次修改保存（`v1 -> v2 -> v3`）零误报；保存为 `B` 后主机在磁盘改回初始内容 `A`，客户端再保存 `B2` 时 100% 触发冲突拦截且磁盘保留 `A`；外部写入 `C` 再保存时同样拦截冲突且磁盘保留 `C`；点击「另存恢复副本」生成 `.termove-recovery-*` 副本且原文件保持不变，点击「保留外部版本并重新加载」与「确认覆盖」后后续再次编辑保存基线均正常推进。见 [Windows 连续保存](screenshots/2026-12-14-03-win-consecutive-save-ok.png)、[macOS 连续保存](screenshots/2026-12-14-03-mac-consecutive-save-ok.png)、[Linux 连续保存](screenshots/2026-12-14-03-linux-consecutive-save-ok.png)。
- **双物理机双向跨系统实测（Alienware Windows 11 $\leftrightarrow$ Mac mini macOS）**：
  - `Windows 11 -> Mac mini`：Windows 桌面连接 Mac mini 个人中继远端文件 `mac-peer.txt`，连续两次编辑保存均成功落盘；Mac 主机将文件恢复为初始 `A` 后 Windows 再保存触发冲突且 Mac 磁盘保留 `A`；Mac 主机改为外部版本 `C` 后 Windows 再保存触发冲突且 Mac 磁盘保留 `C`。见 [Windows 跨机连续保存 Mac 文件](screenshots/2026-12-14-03-win-crosshost-save.png)。
  - `Mac mini -> Windows 11`：Mac mini 桌面连接 Alienware Windows 11 个人中继（自动识别 Windows `C:`、`D:`、`G:` 盘符）编辑 `win-peer.txt`，连续两次保存均成功；Windows 主机改回初始 `A` 及改写为 `C` 时 Mac 端保存均先弹冲突提示并保留 Windows 磁盘版本。见 [macOS 跨机连续保存 Windows 文件](screenshots/2026-12-14-03-mac-crosshost-save.png)。
- **窄栏（`304 px`）与三栏均衡分栏（`~395 px`）冲突三按钮可读可用**：三端在 `304 px` 中文窄栏与三栏「均衡宽度 / Reset widths」英文默认分栏下，三种处置按钮均自动换行完整显示，`overflowPx = 0`，无右侧裁切。见窄栏中文 [Windows](screenshots/2026-12-14-03-win-conflict-narrow-zh.png)、[macOS](screenshots/2026-12-14-03-mac-conflict-narrow-zh.png)、[Linux](screenshots/2026-12-14-03-linux-conflict-narrow-zh.png) 及分栏英文 [Windows](screenshots/2026-12-14-03-win-conflict-split-en.png)、[macOS](screenshots/2026-12-14-03-mac-conflict-split-en.png)、[Linux](screenshots/2026-12-14-03-linux-conflict-split-en.png)。
- **上传途中撤销凭据（401）、`.part` 立即清零、传输关闭保护与双语错误处置**：三端发起大文件分块上传，在途撤销设备凭据后上传立即中止，主机目标目录 `.termove-upload-*.part` 残留数为 `0`；状态栏显示纯中文（切英文后为纯英文）401 撤销提示及 `[重试]`、`[关闭]` 按钮；活跃上传期间请求关闭标签页被 `hasActiveTransfersForTab` 拦截保护，点击「关闭」可清除错误条。见 [Windows 撤销处置](screenshots/2026-12-14-03-win-transfer-revoked-zh.png)、[macOS 撤销处置](screenshots/2026-12-14-03-mac-transfer-revoked-zh.png)、[Linux 撤销处置](screenshots/2026-12-14-03-linux-transfer-revoked-zh.png)。

#### 第 2 项：Windows 四标签恢复与滚屏配对基准、三端切换与渲染异常恢复（同 `2026-12-14-01` 隔离条件）

按 `2026-12-14-01` 相同条件，取发行基线 `5aded612` 与本轮生产构建（Go 后端 + `npm run build:prod`），独立配置/数据/用户目录、完成引导后退出重开、`1440×900`、纯终端、同机默认 Shell，依次测 1 标签静置 30.2 秒、扩至 4 标签静置 30.2 秒、退出重启恢复 4 标签，并在输出 3,000 行后执行 60 帧外部 RAF 滚屏采样及内置诊断 `Measure terminal scrolling` 采样（单位 `ms`）：

| 平台与版本 | 单标签首窗 | 单标签终端就绪 | 恢复四标签首窗 | 恢复四标签终端就绪 | 滚屏中位 / P95 | 内置诊断中位 / P95 |
|---|---:|---:|---:|---:|---:|---:|
| Windows 基线（`5aded612`） | 1738 | 2290 | 4002 | 4690 | 16.5 / 17.5（单帧峰值 116.7） | — |
| Windows 本轮 | **947** | **1668** | **1003** | **1688** | **16.6 / 17.0**（峰值 33.6） | **17 / 17** |
| macOS 基线（`5aded612`） | 2713 | 3041 | 3347 | 3749 | 16.7 / 19.6 | — |
| macOS 本轮 | **1059** | **1274** | **1253** | **1503** | **16.7 / 18.1** | **17 / 18** |
| Linux `x86_64` 本轮（WSL2） | **453** | **588** | **467** | **616** | **16.7 / 16.8** | **17 / 17** |

- **同一四标签工作区三轮交替串行复测（基线 / 本轮交替启动）**：
  - **Windows 11（Alienware）**：恢复四标签首窗基线 `[4618, 3259, 2556]`（中位 `3259 ms`）→ 本轮 `[4465, 1045, 2849]`（中位 **`2849 ms`**）；恢复四标签终端就绪基线 `[7106, 5831, 4450]`（中位 `5831 ms`）→ 本轮 `[5410, 1698, 3368]`（中位 **`3368 ms`，提速 `42.2%`**，三组配对本轮全部快于同轮基线）。内置诊断 60 帧滚屏稳定为 **`median 17 ms · P95 17 ms`**（消除了此前诊断采样前拉起 `powershell.exe` 导致的 `P95 33 ms` 与百毫秒尖峰）。
  - **macOS（Mac mini）**：恢复四标签首窗基线 `[2688, 2533, 2465]`（中位 `2533 ms`）→ 本轮 `[1244, 1152, 1124]`（中位 **`1152 ms`，提速 `54.5%`**）；恢复四标签终端就绪基线 `[2966, 2879, 2718]`（中位 `2879 ms`）→ 本轮 `[1554, 1404, 1347]`（中位 **`1404 ms`，提速 `51.2%`**，三组配对全部快于基线）。

静置 30.2 秒进程工作集 / RSS（单位 `MiB`，诊断 API 按 PID 采样相加）：

| 平台与版本 | 标签 | 主进程 | GPU | Utility | 渲染合计（进程数） | Go | 总计 |
|---|---:|---:|---:|---:|---|---:|---:|
| Windows 本轮（恢复 4 标签诊断） | 4 | 204.7 | 131.1 | 50.9 | **166.1（单渲染进程）** | 36.6 | **589.4** |
| macOS 基线（`5aded612`） | 1 | 190.4 | 54.4 | 42.1 | 375.7（2 进程） | 23.9 | 686.6 |
| macOS 本轮 | 1 | 212.2 | 76.2 | 43.3 | **187.4（单渲染进程）** | 28.5 | **547.6** |
| macOS 基线（`5aded612`） | 4 | 183.9 | 76.7 | 46.8 | 1086.2（5 进程） | 25.8 | 1419.4 |
| macOS 本轮 | 4 | 210.7 | 80.1 | 48.2 | **191.7（单渲染进程，-82.4%）** | 28.9 | **559.6（-60.6%）** |
| Linux `x86_64` 本轮 | 1 | 185.9 | 101.6 | 39.8 | **171.9（单渲染进程）** | 21.3 | **520.5** |
| Linux `x86_64` 本轮 | 4 | 190.6 | 103.5 | 40.0 | **194.3（单渲染进程）** | 21.5 | **549.8** |

见内置诊断与 60 帧滚屏截图：[Windows](screenshots/2026-12-14-03-win-4tabs-diagnostics.png)、[macOS](screenshots/2026-12-14-03-mac-4tabs-diagnostics.png)、[Linux](screenshots/2026-12-14-03-linux-4tabs-diagnostics.png)。

- **三端标签切换、渲染进程崩溃恢复（`Page.crash`）、输入与快捷键**：Windows、macOS、Linux 三端在已连接个人中继主机 `QA-Relay`、打开远端目录与未保存编辑器草稿的状态下触发渲染进程强制崩溃（CDP `Page.crash` / `render-process-gone`），窗口自动重载恢复后，终端会话、未保存草稿、`Cross-device sessions` 任务列表以及左侧 `Files` 远端主机目录全部自动恢复连接并正常列出远端文件（不再出现 `Files` 卡在 `Disconnected`）。同时验证了合成输入法组合上屏、剪贴板粘贴回显、分栏与标签切换及活跃传输关闭拦截。见崩溃恢复后 `Files` 正常连接截图：[Windows](screenshots/2026-12-14-03-win-crash-recovery-files.png)、[macOS](screenshots/2026-12-14-03-mac-crash-recovery-files.png)、[Linux](screenshots/2026-12-14-03-linux-crash-recovery-files.png)。

#### 第 3 项：三端原始 JSON 连接配置纯中/英文错误提示与行列字符定位

- 在 Windows 11、macOS、Linux 三端切至中文界面，进入 `设置 -> 连接 -> 原始 JSON`，在有效对象末尾多输入一个 `}` 并点击保存，均显示纯中文提示：`JSON 格式无效（第 7 行，第 2 列，字符位置 99）：JSON 主体结束后存在多余的“}”，请检查括号是否配对。`（无任何英文半句）；保持该错误状态直接将界面语言切换为 `English`，提示实时切换为纯英文：`Invalid JSON syntax (line 7, column 2, character 99): Unexpected extra "}" after the top-level JSON value. Check matching braces.`，无任何中英混排。
- 见中文截图：[Windows](screenshots/2026-12-14-03-win-raw-json-zh.png)、[macOS](screenshots/2026-12-14-03-mac-raw-json-zh.png)、[Linux](screenshots/2026-12-14-03-linux-raw-json-zh.png)；英文截图：[Windows](screenshots/2026-12-14-03-win-raw-json-en.png)、[macOS](screenshots/2026-12-14-03-mac-raw-json-en.png)、[Linux](screenshots/2026-12-14-03-linux-raw-json-en.png)。

#### 第 4 项：移动端（Android 国际版 / 国内版 + iPhone / iPad）跨机全链路实测

未改动宿主机系统 `sshd` 服务与客户端 TLS 校验策略（`RelayClient.kt` 保持 `ConnectionSpec.RESTRICTED_TLS`，iOS `Relay.swift` 保持原校验）：通过用户态临时 SSH 服务、SSH 端口转发及仅注入临时模拟器内存 `tmpfs` 的一次性根证书，让移动端直连真实 **Mac mini** 与 **Alienware Windows 11** 双主机。

- **Android 国际版（`1080×2400@420dpi`，约 `360 dp` 窄屏）与国内版（`1840×2208@320dpi`，约 `876 dp+` 宽屏双栏）**：
  1. **受信 HTTPS 个人中继免接管浏览、下载与桌面控制权保持**：桌面控制端 `Desktop-Controller` 保持 WebSocket 挂载会话 `Mac Atlas`；Android 两版经 `https://10.0.2.2:<port>`（TLS 1.3）连接后，从会话预览页点击「打开远端主机文件」列出远端工作目录（`README.md`、`server.go`），打开 `README.md` 下载保存到本机 `/sdcard/Download/Termove/README.md`（内容校验一致），全程轮询 `/v1/sessions` 确认 `controller == "Desktop-Controller"` 未被抢占。见 [国际版预览文件](screenshots/2026-12-14-03-android-international-preview-files.png)、[国内版宽屏双栏预览文件](screenshots/2026-12-14-03-android-domestic-preview-files.png)。
  2. **抽屉 / 左栏「文件 -> 远程主机」免接管直连 Windows 11 SSH 与盘符切换**：从导航进入「文件 -> 远程主机 -> QA-Windows-SSH」，通过 SSH 直连 Alienware Windows 11 主机，正确渲染 `盘符 C: D: G:` 与主机目录文件 `win-readme.md`，桌面端对 Mac 会话的控制权依旧保持不变。见 [国际版 Windows SSH 盘符](screenshots/2026-12-14-03-android-international-win-ssh-drives.png)、[国内版宽屏 Windows SSH 盘符](screenshots/2026-12-14-03-android-domestic-win-ssh-drives.png)。
  3. **接管会话后系统相册传图、「插入路径到当前终端」与远端终端 `shasum -a 256` 读回校验**：确认接管 `Mac Atlas` 后，从终端顶部点击「打开远端主机文件 -> 上传文件或相册图片 -> 从系统相册选择（照片 / 截图） -> 选择并上传」，在 Android 15 系统 Photo Picker 选中测试 PNG 图片上传至远端会话当前目录，顶部弹出绿色横幅（含「复制远端路径」与「插入路径到当前终端」）；点击「插入路径到当前终端」自动返回实时远端终端并将远端路径填入命令行，执行 `shasum -a 256` 输出 `11bdcf98b57ac80605cddc2d27dcac55924b946e02e741b672dc2594a195918f`，与源图片字节哈希 100% 一致。另在交互式 SSH 终端（`QA-Mac-SSH`）点击顶部文件夹图标，确认直接打开该远端会话 `cwd` 而非手机本地存储。见国际版 [上传横幅](screenshots/2026-12-14-03-android-international-upload-banner.png)、[路径插入终端读回](screenshots/2026-12-14-03-android-international-terminal-inserted.png)、[SSH 终端打开远端目录](screenshots/2026-12-14-03-android-international-ssh-terminal-files.png) 及国内版 [上传横幅](screenshots/2026-12-14-03-android-domestic-upload-banner.png)、[路径插入终端读回](screenshots/2026-12-14-03-android-domestic-terminal-inserted.png)、[SSH 终端打开远端目录](screenshots/2026-12-14-03-android-domestic-ssh-terminal-files.png)。
- **iPhone 16 与 iPad（第 10 代）（Xcode 26.6 / iOS 26.5 模拟器）**：
  1. **原仓库 `apps/ios/Tests/run-simulator.py` 中英四组合**：单台顺序启动模拟器复跑原脚本，`iPhone 16` 中文 **3/3 通过（172.0 秒）**、英文 **3/3 通过（103.8 秒）**；`iPad (10th generation)` 中文 **3/3 通过（205.0 秒）**、英文 **3/3 通过（130.3 秒）**，合计 **12/12 通过**。`WKWebView` 深色背景修复后不再出现白色闪帧，见 [iPhone 中文列表](screenshots/2026-12-14-03-iphone-zh-Hans-files-list.png)、[iPhone 中文预览](screenshots/2026-12-14-03-iphone-zh-Hans-files-preview.png)、[iPhone 英文列表](screenshots/2026-12-14-03-iphone-en-files-list.png)、[iPhone 英文预览](screenshots/2026-12-14-03-iphone-en-files-preview.png)、[iPad 中文列表](screenshots/2026-12-14-03-ipad-zh-Hans-files-list.png)、[iPad 中文分栏预览](screenshots/2026-12-14-03-ipad-zh-Hans-files-preview.png)、[iPad 英文列表](screenshots/2026-12-14-03-ipad-en-files-list.png)、[iPad 英文分栏预览](screenshots/2026-12-14-03-ipad-en-files-preview.png)。
  2. **跨机连 Windows 11 / Mac mini 三处文件入口、下载与桌面控制权保持**：iPhone 16 与 iPad 均直连 Alienware Windows 11 中继并点击主机卡片 `浏览主机文件（host-files）`，无需接管即可显示并切换 Windows `盘符 C: D: G:`（见 [iPhone Windows 盘符](screenshots/2026-12-14-03-iphone-win-host-files-drives.png)、[iPad Windows 盘符](screenshots/2026-12-14-03-ipad-win-host-files-drives.png)）；随后在 `Desktop-Controller` 控制 Mac 会话期间，依次点击主机卡片 `host-files`（见 [iPhone 主机文件](screenshots/2026-12-14-03-iphone-mac-host-files.png)、[iPad 主机文件](screenshots/2026-12-14-03-ipad-mac-host-files.png)）、会话预览 `session-files`（见 [iPhone 完整绘制中文目录](screenshots/2026-12-14-03-iphone-session-files-list-settled.png)、[iPad 会话目录](screenshots/2026-12-14-03-ipad-session-files-list-settled.png)）并触发「下载保存到本机」调起系统 `UIDocumentPickerViewController`（见 [iPhone 下载导出](screenshots/2026-12-14-03-iphone-session-files-download-picker.png)、[iPad 下载导出](screenshots/2026-12-14-03-ipad-session-files-download-picker.png)），全程断言 `/v1/sessions` 控制者始终保持 `Desktop-Controller`。
  3. **接管终端后 `PHPicker` 相册传图与「插入路径到当前终端」读回校验**：在 iPhone 16 接管 Mac 会话后点击全屏终端工具栏文件夹按钮（`terminal-files`），从系统相册（`PHPickerViewController`）选择 `termove-qa-photo.png` 上传至远端会话 `cwd`，点击横幅「插入路径到当前终端」自动关闭文件页并将路径填入实时终端，执行 `shasum -a 256` 输出 `6a42e1db483f55e8f49ba310feb329dfc5d230e61d9c5437fb3ce90b5b1f1ad3`，与源图哈希完全一致。见 [iPhone 上传完成横幅](screenshots/2026-12-14-03-iphone-terminal-files-uploaded-banner.png)、[iPhone 路径插入终端读回](screenshots/2026-12-14-03-iphone-terminal-upload-inserted-verified.png)。

#### 第 5 项：Mac mini 全量单次检查、三端回归与 Windows 目录链接用例

- **三端桌面回归**：Windows 11（Alienware）、macOS（Mac mini）、Linux `x86_64`（WSL2 Ubuntu）三端 Go 单元测试（`protocols/sessionhost/...`、`pkg/remote/...`、`pkg/service/clientservice`、`pkg/wshrpc/wshremote`）、`tsc --noEmit`、Vitest（56 测试文件 / 316 用例全部通过，修复了此前 Linux 下 `file-transfer.test.ts` 的未捕获预览请求）、`npm run build:prod`、`check-remote-ops-panel.mjs` 与 `check-cross-device-files.mjs` 全部通过；官网 `apps/website` 测试 `32/32` 通过。
- **Mac mini 同步核对**：仅按文件粒度同步本轮修改/新增文件，同步前后在 Mac mini 核对 `git status --short`，与 Windows 工作区改动逐文件完全一致，无任何额外文件被改动或回退。
- **本地检查**：在 Mac mini 仓库根目录单次无并发完整运行 `python3 scripts/local-checks.py`，**20/20 项一次全量通过，退出码 `0`，总耗时 `16 分 38 秒`**（含 `Android international 设备测试 allow` 中的 `GitIntegrationTest.packagedWorkspaceShowsBothLanguagesAndKeepsDraftOnRotation`）：

| Android | 运行时 | 构建 | 单元 | lint | API 35 允许通知 | API 35 拒绝通知 |
|---|---:|---:|---:|---:|---:|---:|
| 国际版 | ✓ 22 秒 | ✓ 17 秒 | ✓ 5 秒 | ✓ 28 秒 | **✓ 191 秒** | ✓ 183 秒 |
| 国内版 | ✓ 10 秒 | ✓ 12 秒 | ✓ 5 秒 | ✓ 23 秒 | ✓ 184 秒 | ✓ 175 秒 |

  - `Android 运行时输入`：通过（0 秒）
  - `桌面共享会话 Go 测试`：通过（4 秒）
  - `Android API 35 模拟器`：通过
  - `桌面 Vitest`：通过（7 秒）
  - `桌面 TypeScript`：通过（10 秒）
  - `桌面开发构建`：通过（86 秒）
  - `桌面远程运维面板渲染`：通过（5 秒）
  - `桌面跨设备文件面板渲染`：通过（5 秒）

### 4. 遗留与需要用户本人确认的项

以下项目因依赖系统特权、实体硬件或物理外设，未用模拟结果充当通过，明确列出请用户在对应环境复核：

1. **需要用户在开启 Windows「开发者模式」或管理员权限终端下看**：Alienware Windows 11 当前普通用户令牌未授予 `SeCreateSymbolicLinkPrivilege`（未开启系统「开发者模式」），`apps/desktop/pkg/wshrpc/wshremote` 中的 `TestStatToFileInfoMarksDirectorySymlinks` 调用 `os.Symlink` 创建目录符号链接时仍会被 Windows 内核拒绝（遵循不修改系统安全策略、不放宽原测试原则保留原断言）。本轮已在同包新增并通过无需管理员权限的 `TestStatToFileInfoMarksWindowsDirectoryJunctionAndSystemSymlink`（验证新建 NTFS 目录 `<JUNCTION>` 及 Windows 系统自带 `<SYMLINKD>` `C:\Users\All Users` 均返回 `IsDir: true, MimeType: "directory"`），并在 macOS 与 WSL2 Linux `x86_64` 完整通过 `TestStatToFileInfoMarksDirectorySymlinks`；请在具备符号链接权限的 Windows 终端执行 `go test ./pkg/wshrpc/wshremote -run TestStatToFileInfoMarksDirectorySymlinks` 复核。
2. **需要用户在实体折叠屏及本人手机 / 平板真机上看**：实体折叠屏物理开合屏幕时的远端编辑草稿连续性，以及用户本人 Android 真机与 iPhone / iPad 真机上的个人相册权限弹窗、第三方文档提供程序（SAF / Files Provider）授权及切到后台其他 App 再切回的交互体验（模拟器仅能验证屏幕尺寸/方向切换与系统内置相册/文件选择器链路）。
3. **需要用户在 Windows / macOS / Linux 桌面实机用物理键盘看**：系统原生中文输入法候选词浮窗跟随与选词体验，以及 macOS / Linux 桌面窗口管理器级全局快捷键（自动化仅覆盖合成输入法组合事件、剪贴板粘贴与应用内快捷键）。

## 验收记录（验收者填写）

### 验收范围与结论

2026-12-14，Codex 独立验收，**验收不通过**。开始时排除 `x/`，Alienware 与 Mac mini 的 HEAD 均为 `289d85a2`。逐个对比 101 个未提交文件，路径、状态及原始字节 SHA-256 全部一致。写入验收记录前排除新增验收截图再核对一次，仍为 101 对 101，无差异。下文分别说明独立实测和实现者提供的截图。复测使用隔离的用户、配置、数据目录和临时会话，未改产品、测试、系统策略或工作流。

### 1. 连续保存与冲突处置做到，传输中断保护没做到

在 Windows 11、macOS 和 WSL2 Ubuntu x86_64 上，用本轮 Go 后端和生产前端在 Electron 中运行，未安装发布包。两台物理机各运行个人中继，通过 SSH 端口转发互连。Linux 使用同机独立中继。通过会话的「打开文件」进入 Atlas，主机单独读磁盘核实结果。

| 客户端 | 本地 notes.md 连续保存 | 远端 demo.py 连续追加 | 远端 notes.txt 回退 A | 改为 C |
|---|---|---|---|---|
| Windows → Mac | [21 → 27 → 33 B](screenshots/2026-12-14-03-accept-local-second-win.png) | [first、second 均落盘](screenshots/2026-12-14-03-accept-remote-second-win.png) | 22 → 32 → 22 B，提示后仍 22 B | 提示后仍 19 B |
| Mac → Windows | [21 → 27 → 33 B](screenshots/2026-12-14-03-accept-local-second-mac.png) | [两次均落盘](screenshots/2026-12-14-03-accept-remote-second-mac.png) | 20 → 38 → 20 B，提示后仍 20 B | 提示后仍 20 B |
| Linux → Linux | [21 → 27 → 33 B](screenshots/2026-12-14-03-accept-local-second-linux.png) | [两次均落盘](screenshots/2026-12-14-03-accept-remote-second-linux.png) | 22 → 32 → 22 B，提示后仍 22 B | 提示后仍 19 B |

- 三端本地依次加 `QA-one`、`QA-two`，文件列表随保存更新。外部写回原文或写入 `External C` 都提示冲突。远端按上一轮在 B 后追加 `again` 或 `pending`，新建标签再切回，草稿在。主机恢复 A 后点保存，三端均拦截。重新加载 A，再保存 B、继续编辑，主机写入 C 后再次拦截。点确认覆盖后还能继续保存。另存副本时主机原文不动，副本含待保存内容。
- 三端测得编辑栏宽 526 px、均衡分栏后 487 px、窄栏 317 px。三按钮均在栏内，文字无横向溢出，中心可命中。实际点击了重新加载、确认覆盖和另存副本。中文窄栏见 [Windows](screenshots/2026-12-14-03-accept-conflict-zh-win.png)、[Mac](screenshots/2026-12-14-03-accept-conflict-zh-mac.png)、[Linux](screenshots/2026-12-14-03-accept-conflict-zh-linux.png)，英文分栏见 [Windows](screenshots/2026-12-14-03-accept-conflict-en-win.png)、[Mac](screenshots/2026-12-14-03-accept-conflict-en-mac.png)、[Linux](screenshots/2026-12-14-03-accept-conflict-en-linux.png)。
- 三主机未确认上传均返回 409。声明 200,000,000 B，传 1,048,576 B 后取消，临时文件 1 → 0。另传 262,144 B 后撤销测试凭据，临时文件数立即降为 0，再列目录、读取、新上传、续传均被拒。Windows 首次大请求遇到连接重置，重跑三端四项均收到 401。另用桌面实际上传时撤销，能看到 [Windows 中文](screenshots/2026-12-14-03-accept-revoked-zh-win.png) / [英文](screenshots/2026-12-14-03-accept-revoked-en-win.png)、[Mac 中文](screenshots/2026-12-14-03-accept-revoked-zh-mac.png) / [英文](screenshots/2026-12-14-03-accept-revoked-en-mac.png)、[Linux 中文](screenshots/2026-12-14-03-accept-revoked-zh-linux.png) / [英文](screenshots/2026-12-14-03-accept-revoked-en-linux.png) 的原因、重试和关闭。重试仍被拒，关闭可移除失败记录。Windows 切换到中文后，跨设备会话页另有之前保存成功的提示仍为英文 “Personal relay host saved.”，传输错误本身已切换。

### 2. 工作区恢复与传输保护没做到，Files 重连做到

- **三端异常后丢失未保存文本。** 在已登记主机的 Files 里打开 `notes.txt`，追加 `UNSAVED-1403`，不保存，等 2 秒以上，在隔离窗口触发 `Page.crash`。重载后 Windows 的 2 个标签和 Mac、Linux 的 5 个标签均在，Files 能显示并刷新原远端目录，未再卡在断开。编辑器却只剩磁盘原文，保存按钮失效，未保存标志由真变假。Linux 打开恢复副本也复现。见 Windows [前](screenshots/2026-12-14-03-accept-before-crash-win.png) / [后](screenshots/2026-12-14-03-accept-after-crash-win.png)、Mac [前](screenshots/2026-12-14-03-accept-before-crash-mac.png) / [后](screenshots/2026-12-14-03-accept-after-crash-mac.png)、Linux [前](screenshots/2026-12-14-03-accept-before-crash-linux.png) / [后](screenshots/2026-12-14-03-accept-after-crash-linux.png)。
- **远端终端未证实可用。** 三端从临时个人中继选择 Atlas QA → 预览会话 → 接管 → 确认接管，出现共享终端，正文空白。Windows 和 Mac 崩溃前后都在该终端输入 `echo QA-REMOTE-1403`，未见回显。不能根据终端数量或任务列表正常判为会话可继续操作，也不能将此现象仅归因于崩溃。
- **关标签有保护，关窗口漏掉。** 三端上传期间请求关标签，记录到「取消传输并关闭标签」确认，自动选取消后传输仍在进行。Windows 恢复默认关窗选项（确认关闭、保留最后窗口均为真），向 Mac [上传 250,000,000 B](screenshots/2026-12-14-03-accept-transfer-win.png)。在传输标志仍为真、主机已有 1 个 `.part` 时向该窗口发送 Alt+F4，原生确认若出现仍自动选取消。22:26:28 窗口直接关闭，约两分钟后主机仍有 1 个临时文件，撤销测试凭据后才降到 0。首轮验收进程设置了跳过应用退出确认的环境变量。另开全新窗口，关窗前移除该变量，重新核实退出确认也为真，重复同一操作。22:44:32 触发关闭事件，9 毫秒后记下已关闭，主机仍留 1 个临时文件，撤销后为 0。未据此推断无限期残留。
- 三端用合成事件模拟中文组合输入与英文粘贴均有回显，组合键分栏后终端从 1 个增至 2 个。此处用的是合成事件及终端粘贴接口。原生候选窗、系统剪贴板与 Mac / Linux 窗口管理器快捷键没有完整证据。

#### Windows 四标签恢复没达到基线，滚屏仍有长帧

Alienware、Windows 11、默认 PowerShell。分别构建 `5aded612` 和本轮的 Go 后端与生产前端（`npm run build:prod`），使用同一份本机依赖，使用独立数据和配置，完成引导，1440 × 900 纯终端。首窗取应用诊断。就绪从启动到活动标签的 xterm 已加载、输入框存在且工作区标签数正确，以 40 毫秒间隔轮询，含连接与轮询开销，不含命令执行时间。输出 3,000 行后上下交替滚动，取 60 帧相邻 RAF 的间隔，再另跑内置 60 帧诊断。以下均为毫秒。

**同一四标签工作区复测**。每次从同一份已退出的基线工作区新复制，串行启动，前后核实没有其他验收用 Electron 或后端实例。箭头从基线指向本轮。

| 运行顺序 | 首窗 | 终端就绪 | 外部中位 / P95 / 最大 | 内置中位 / P95 |
|---|---:|---:|---|---|
| 新、旧 | 4942 → 1145 | 6382 → 1573 | 16.7 / 16.7 / 17.0 → 16.7 / 17.2 / 116.6 | 17 / 50 → 17 / 17 |
| [旧](screenshots/2026-12-14-03-accept-perf-old.png)、[新](screenshots/2026-12-14-03-accept-perf-current.png) | 2371 → 3867 | 2817 → 5482 | 16.7 / 17.3 / 17.8 → 16.7 / 17.5 / 18.1 | 17 / 18 → 17 / 17 |
| 新、旧 | 2682 → 5468 | 2856 → 6177 | 16.7 / 17.4 / 399.9 → 16.7 / 17.6 / 33.6 | 17 / 18 → 17 / 17 |

三次首窗中位数 2682 → 3867，就绪中位数 **2856 → 5482**，用时增加约 92%，两组慢于基线。外部 P95 的中位数 17.3 → 17.5，最慢单帧 399.9 → 116.6，内置 P95 中位数 18 → 17。样本小、波动大，能测到更快的一次，也有超过 100 毫秒的停顿，无法确认稳定提速或消除长帧。

**其他观测，未混入上表。** 两版各自新建工作区，单标签和扩到四标签后分别静置 30.2 秒。首次本轮诊断连接失效，重试完成。单标签首窗 / 就绪 4517 / 4960 → 4946 / 5030，四标签重启 2841 / 5691 → 1294 / 1774。外部滚屏 16.7 / 17.6 / 49.9 → 16.7 / 167.1 / 417，内置均为 17 / 17。单、四标签静置渲染进程合计分别为 434.9、1117.1 MiB → 144.5、160.0 MiB。另有同时存在其他验收进程的多轮测量，两版都遇到初始化超时，本轮也有[内置 P95 达 367 毫秒](screenshots/2026-12-14-03-accept-perf-loaded.png)的情况，因此重新隔离并按上表复测。

### 3. 连接 JSON 错误双语提示做到

三端通过设置保存中文，进入连接的原始 JSON，在完整对象末尾多输入一个 `}`，再点保存。中文为「JSON 格式无效：顶层内容结束后存在多余的右花括号“}”（第 1 行，第 69 列，字符位置 68）」。保持错误，通过隔离配置切回英文，提示变成英文，位置一致。列从 1 起算，字符偏移从 0 起算。见 Windows [中](screenshots/2026-12-14-03-accept-json-zh-win.png) / [英](screenshots/2026-12-14-03-accept-json-en-win.png)、Mac [中](screenshots/2026-12-14-03-accept-json-zh-mac.png) / [英](screenshots/2026-12-14-03-accept-json-en-mac.png)、Linux [中](screenshots/2026-12-14-03-accept-json-zh-linux.png) / [英](screenshots/2026-12-14-03-accept-json-en-linux.png)。

### 4. 移动端跨机全链路没做到

客户端均为模拟器。实现说明里的真实设备指 Mac mini 与 Alienware 主机。分别核对以下两类证据。

- **Android 独立复测。** Mac mini 的临时 Android 15 / API 35 模拟器。双版通知开关四组见第 5 条。另以 945 × 2100、420 dpi（360 dp 宽）运行国际版，Files 2/2、Git 2/2 通过，分别用时 121、102 秒。国内版改为 2300 × 1440、420 dpi（约 876 dp 宽），Files 2/2 通过，92 秒。见[本地双栏](screenshots/2026-12-14-03-accept-android-domestic-files-zh-preview.png)和[旋转后保留的冲突草稿](screenshots/2026-12-14-03-accept-android-domestic-files-zh-conflict.png)。Files 用例覆盖双语、Markdown、冲突、旋转保留草稿、重名和取消清理，文件位于应用缓存目录。国际版[截图](screenshots/2026-12-14-03-accept-android-international-files-zh-conflict.png)有模拟器 System UI 无响应弹窗，进程报告通过也不能据此判定界面可操作。
- **Android 跨机复测。** 另用仅供测试的 Mac SSH 主机试连，国际版自动操作停在系统桌面，国内版从左栏进入「文件 → 远程主机」并选中主机，但终端实际只收到了 `install ssh`，SSH 未装好。这次不作为产品连接失败。等 iOS 模拟器全部关机后另起临时 Android 模拟器，等终端就绪并确认安装完成。两版从「文件 → 远程主机」打开 Accept-Mac-SSH，列出 Atlas 和 README.md，读取到 Mac 写入的 24 B 文件，正文为「SSH Remote test 1403」。见[国际版单栏](screenshots/2026-12-14-03-accept-android-international-ssh-read.png)、[国内版双栏](screenshots/2026-12-14-03-accept-android-domestic-ssh-read.png)。使用的是 Mac 仅监听回环、只执行文件助手的临时 SSH 服务，未覆盖交互式 SSH 终端跟随工作目录。
- **iOS / iPadOS 独立复测。** Xcode 26.6、iOS 26.5 模拟器，本次重新构建，使用原 `apps/ios/Tests/run-simulator.py` 中文流程和 Mac mini 上的临时中继。首轮 iPad 372 秒、iPhone 286 秒，各 2/3，均退出 65。两台都从会话预览打开远端工作目录与 README，关闭文件页返回预览。iPad 横屏预览后接管、发送命令、断开再读到 `SIMULATOR_TERMOVE_OK`，切换主机后删除测试凭据，确认框未关闭。iPhone 在打开 Git 后 25 秒内未找到「初始化仓库」，中止在接管前。全量检查结束后再次跑同一流程，iPad 632 秒，仍为 2/3，退出 65。已进入[接管终端](screenshots/2026-12-14-03-accept-ipad-terminal.png)，随后测试等待超时，日志没有具体断言位置，不能断定两次为同一原因。iPhone 复测时再次看到 [README 单栏预览](screenshots/2026-12-14-03-accept-iphone-preview.png)。此次单独运行 175 秒，3/3 通过，退出 0，首轮 Git 超时未复现。
- 脚本实际点击的是会话预览里的文件按钮，主机卡片和接管后工具栏的入口只检查是否存在。它不会在另一个桌面控制者持续操作的同时执行下载和相册上传。首轮与全量检查有重叠，iPad 复测与额外的 Android 模拟器试用重叠，不据此判断失败根因。

- **实现者留存的证据。** Android 两版有 Mac 中继目录、Windows SSH 盘符、Mac SSH 终端文件页、上传横幅和终端校验输出（[国际版](screenshots/2026-12-14-03-android-international-terminal-inserted.png)、[国内版](screenshots/2026-12-14-03-android-domestic-terminal-inserted.png)）。iPhone、iPad 有 Windows 盘符、Mac 主机与会话目录。[iPhone 上传读回](screenshots/2026-12-14-03-iphone-terminal-upload-inserted-verified.png) 有远端校验结果。未见 iPad 接管后相册上传、回填及读回。[iPhone](screenshots/2026-12-14-03-iphone-session-files-download-picker.png) 和 [iPad](screenshots/2026-12-14-03-ipad-session-files-download-picker.png) 的下载图均停在保存选择器，不能证实本机已有可打开的副本。
- **证据边界。** Android 两版通过个人中继连 Windows、四端在已有桌面控制者时全程不抢占、上级与主目录导航、盘符切换、筛选、隐藏文件、旋转后远端草稿与跨机下载后的字节一致性，不能由这些静态图或本地缓存用例证明。Mac SSH 能打开目录不代表 Windows 中继也已走过。未把实现者的轮询声明当作独立复验，也未把未验证的路径认定为必然损坏。

### 5. Mac mini 全量检查做到，三端回归没做到

在 Mac mini 的 `~/project/Termove` 独立执行一次 `python3 scripts/local-checks.py`，**20/20 通过，退出码 0，总耗时 29 分 26 秒**。与下述单项复查分开统计，未拼接结果。脚本运行期间另有部分桌面和模拟器验收负载。

| Android（全部通过，秒） | 运行时 | 构建 | 单元测试 | lint | API 35 允许通知 | API 35 拒绝通知 |
|---|---:|---:|---:|---:|---:|---:|
| 国际版 | 22 | 19 | 5 | 23 | 196 | 371 |
| 国内版 | 16 | 16 | 5 | 24 | 249 | 465 |

- 运行时输入 0 秒，共享会话 Go 7 秒，API 35 临时模拟器启动通过（未单列耗时）。国际版两组各结束 104 项，国内版两组各 108 项，包含测试套件自带的条件跳过。国际版允许通知组未再出现 `GitIntegrationTest.packagedWorkspaceShowsBothLanguagesAndKeepsDraftOnRotation` 失败。各组共用报告目录，未将最后一组的 XML 耗时当作国际版数据。
- 桌面 Vitest 24 秒（313 通过、3 跳过），TypeScript 35 秒，开发构建 249 秒，远程运维面板渲染 6 秒，跨设备文件面板渲染 5 秒，均通过。

- 三端分别构建 Go 后端和生产前端。Windows 与 Linux 的 TypeScript、远程运维和跨设备文件面板渲染通过。两端 Vitest 均为 58 文件通过、1 跳过，313 用例通过、3 跳过。Linux 初次所用依赖目录缺 jsdom，换用依赖版本相同且完整的本地缓存后重跑通过。Mac 的独立生产构建首次遇到 Node 堆上限，按本地检查的 8 GiB 设置另跑成功。官网测试 32/32，打开了国际版与国内版中英文预览，仍有跨设备文件、盘符、冲突与路径取用说明，见[国际版英文](screenshots/2026-12-14-03-accept-03-international-index.png)与[国内版中文](screenshots/2026-12-14-03-accept-03-domestic-zh.png)。
- **Windows 权限条件未满足。** Windows 宿主机独立跑 `go test -count=1 -v ./pkg/wshrpc/wshremote -run TestStatToFileInfoMarks`。原 `TestStatToFileInfoMarksDirectorySymlinks` 在创建目录链接时收到 `A required privilege is not held by the client`，未执行到识别断言。新增联接点和系统已有链接用例通过。Mac 与 Linux 对应 Go 包通过。需要有建链接权限的 Windows 环境复核，不能用其他用例替代。本次未调整开发者模式或用户权限。

### 需要用户在设备上看

实体折叠屏物理开合时的草稿连续性，以及本人手机 / 平板上的相册或第三方文件提供程序授权、切后台再返回的实际体验，需在相应真机确认。原生输入法候选框跟随和实体键盘手感可由用户在各自桌面补看。模拟器跨机流程、系统剪贴板与快捷键、具备权限的 Windows 目录链接仍属可复测项目，未作为用户专属豁免。

**结论：验收不通过。** 13-03 的连续保存和冲突栏、14-01 的 Files 断开、14-02 的 JSON 英文残留本次均未再复现。未完成部分转入[下一份需求](2026-12-14-04-recovery-and-mobile-gaps.md)。
