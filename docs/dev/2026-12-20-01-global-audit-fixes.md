# 全局体检与安全、发布、体验与工程卫生集中修复

- 状态：验收通过
- 日期：2026-12-20
- 上一份：[安卓只发布带 Codex 的安装包](2026-12-19-04-android-single-apk.md)
- 涉及：桌面端（macOS、Windows、Linux）、安卓、iOS、官网、共享会话协议、本地检查与发布脚本

## 现在的样子

0.4.1 发行后对全仓进行全局排查并结合 Mac mini 实测复核，确认存在一批安全隔离、发布产物、文件安全、对外隐私与功能文案、跨端体验及工程维护问题，包括：桌面 Web 面板共用默认 Session 与主应用鉴权头、Electron IPC 缺少来源校验、Android 正式发行仍构建 Debug APK、PowerShell 路径引用及特殊文件/非原子保存风险、安全联系邮箱与官网 iOS/Windows 能力说明不准确、SSH 管道与退出码、终端初始输出及尺寸同步、Android 英文排序/Git SSH 兼容/Keystore 异常/开源声明遗漏、iOS 配对链接校验、桌面 Go 后端未纳入本地检查与测试数据竞争等。

## 要做什么

先同步 Mac mini 未提交工作区（2026-12-19-02～04）与 Alienware 工作区，再按四批一次性完成全部已确认问题的修复，并在 Alienware（Windows）与 Mac mini（macOS / Android / iOS / Website）两端完成完整验证：

1. **第一批（安全与用户数据）**：桌面 `<webview>` 独立 partition 与 `X-AuthKey`/Origin 隔离、Electron IPC 发送方与路径白名单校验；Android 切换 `assembleRelease` 且保持原签名证书兼容与 `aapt2` 无 debuggable/`PreviewActivity` 断言；PowerShell 单引号路径转义、中继 401 上传清理保护与服务端心跳、文件层特殊文件/路径穿越/并发追加防护、桌面条件保存原子替换。
2. **第二批（对外发布与隐私）**：修正 `SECURITY.md`/`CODE_OF_CONDUCT.md`/遥测文档联系邮箱与隐私链接；官网补齐 Windows 宿主说明、区分 iPhone/iPad 只读能力、完善隐私采集字段披露；修复官网反馈 429/预投递失败回滚、IPv6 `/64` 聚合及 `/api/first-open` 与 `/api/usage` 限流；MSIX 打包压除异构 ARM64 `wsh.exe` 并支持 `.gz` 回退；Windows 签名主体可配置化。
3. **第三批（核心使用体验）**：修复 SSH 管道 FD 泄漏、退出码恒为 `-1`、终端 `heldData` 早期输出与初始尺寸竞态、窄栏顶栏裁切、空引用保护；修复 Android 英文排序、隐私页语言链接、国内版 Codex 入口守卫、中继双语状态、Git SSH 兼容、Keystore 读取容错、备份密码不落盘状态、Windows 回退校验与开源声明补全；强化 iOS 配对链接 host 校验、纯文本错误显示、配对弹窗地址提示及 Xcode 资源检查构建阶段。
4. **第四批（工程维护）**：桌面 Go vet 与单元测试纳入 `scripts/local-checks.py`；修复 `iochan_test.go` 数据竞争与 Windows 符号链接测试跳过；加固更新器与前端 WebSocket 心跳清理；清理旧品牌文案、失效链接、`.gitignore` 冲突及 `docs/dev/` 过时待实现索引。

## 不做

- 不改动已实测正常的 iOS `TerminalScreen.onDisappear` 与 SwiftUI `forgetHost` 弹窗重置逻辑。
- 不将 `scripts/local-checks.py` 改造成跨平台脚本（维持 Mac mini 本地检查约定）。
- 不改动 Android 首次打开独立计数设计（遵循 `2026-12-10-01-first-open.md`）。
- 不更改 Cloudflare Analytics Engine 固定索引 `termove-usage`，不未经出口合规评估擅自填写 iOS `ITSAppUsesNonExemptEncryption`，不升级 Electron 主版本。
- 不提交、不推送、不打 tag、不新建分支。

## 怎样算做好

- Alienware 上 `protocols/sessionhost`、`apps/desktop` Go 后端、桌面 TypeScript / Vitest / 面板渲染检查与官网测试全部通过；`git ls-files -i -c --exclude-standard` 输出为空。
- Mac mini 上 `protocols/sessionhost` 与桌面关键 Go 包 `-race` 全部通过（`iochan_test.go` 零 DATA RACE）。
- Mac mini 上 `assembleRelease` 产出的 Android APK 证书 SHA-256 与既有发行签名一致（`4de420490f49cd660a52fe7373c918d0b4ac0fe7dea21c9628d8ef30b1f2e27f`），且 `aapt2` 确认无 `application-debuggable`、无 `PreviewActivity`。
- Mac mini 上 iOS 单元测试与模拟器回归通过，`python3 scripts/local-checks.py android desktop website` 全部通过。

---

## 实现说明（实现者填写）

- 改了什么：完成全部四批修复并同步 Alienware 与 Mac mini 双向工作区（保留 Mac mini 原有 2026-12-19-02～04 改动）。具体覆盖桌面端 `emain/`、`pkg/web/`、`pkg/shellexec/`、`pkg/wshrpc/wshremote/`、`pkg/remote/`、`pkg/blockcontroller/`、`pkg/jobcontroller/`、`pkg/filestore/`、`pkg/wps/`、`pkg/util/iochan/`、`frontend/`、`scripts/package-store.cjs`、`electron-builder.config.cjs`；协议层 `protocols/sessionhost/`、`protocols/files-ui/`、`protocols/git-ui/`；移动端 `apps/android/`、`apps/ios/`；官网 `apps/website/`；以及 `scripts/local-checks.py`、`scripts/local-release.py`、根目录安全/行为准则/说明/忽略规则与 `docs/dev/` 索引。
  - 验收不通过 4 项回修：
    1. **Android / `files-ui` 草稿恢复**：[files-workspace.js](../../protocols/files-ui/files-workspace.js) 首次读取返回 `notfound`（或读错）不再清空未保存草稿，保留编辑器内容并展示刷新重试 / 另存为 / 另存恢复副本 / 放弃草稿入口，仅保存成功或用户确认放弃才清除；同步补齐 [FilesWorkspace.kt](../../apps/android/app/src/main/java/dev/termove/android/ui/FilesWorkspace.kt) Windows 回退 `newName` 支持，并新增 [files-workspace-draft.test.ts](../../apps/desktop/frontend/app/view/preview/files-workspace-draft.test.ts) 与 [FilesIntegrationTest.kt](../../apps/android/app/src/androidTest/java/dev/termove/android/FilesIntegrationTest.kt) 回归用例。
    2. **桌面及宿主只读文件条件保存**：[wshremote_file.go](../../apps/desktop/pkg/wshrpc/wshremote/wshremote_file.go) 与 [filework.go](../../protocols/sessionhost/filework/filework.go) 在条件保存写入前复核目标常规文件与可写权限（拒绝可写目录下 `0444` 只读文件替换并返回权限错误，保留原件；同时保留可写文件原子替换与摘要冲突保护），新增 [wshremote_file_test.go](../../apps/desktop/pkg/wshrpc/wshremote/wshremote_file_test.go) 与 [security_test.go](../../protocols/sessionhost/filework/security_test.go) 回归单测。
    3. **官网部署暂存目录依赖**：[deploy.py](../../apps/website/scripts/deploy.py) `stage_site` 补齐 `client-source.js`，[build.test.mjs](../../apps/website/tests/build.test.mjs) 增加 `stage_site` 传递相对导入核验，并在 Mac mini 真实暂存目录离线通过 `esbuild` Worker 打包验证（未部署）。
    4. **桌面终端初始化快照与增量衔接**：[blockstore.go](../../apps/desktop/pkg/filestore/blockstore.go)、[wpstypes.go](../../apps/desktop/pkg/wps/wpstypes.go)、[blockcontroller.go](../../apps/desktop/pkg/blockcontroller/blockcontroller.go)、[jobcontroller.go](../../apps/desktop/pkg/jobcontroller/jobcontroller.go) 与 [gotypes.d.ts](../../apps/desktop/frontend/types/gotypes.d.ts) 为 `FileOp_Append` 附带精确字节偏移；[termwrap.ts](../../apps/desktop/frontend/app/view/term/termwrap.ts) 移除过早清空 `heldData`，按快照结束偏移衔接并兼容无 `offset` 事件的重叠前缀去重；新增 [termwrap.test.ts](../../apps/desktop/frontend/app/view/term/termwrap.test.ts) 覆盖快照含/不含 7 字节事件及后续输出两类时序。
- 怎么试用：在 Alienware 检查桌面 Go/前端与官网测试；在 Mac mini 运行 `python3 scripts/local-checks.py android desktop website`、Go `-race`、离线 `stage_site` 打包、Android `assembleRelease` 与 iOS 模拟器测试；桌面端打开 Web 面板可确认独立 `persist:webview` 分区，Android 英文模式可验证 Files 按修改时间排序及远端文件缺失时草稿保留/刷新恢复/另存/放弃，iOS 打开配对链接弹窗可见完整目标链接。
- 检查：
  - Alienware（Windows）：`protocols/sessionhost` Go vet/test、桌面端 Go vet/test（CGO，含 `0444` 只读条件保存）、TypeScript、Vitest（61 文件 330 项，含 `termwrap.test.ts` 与 `files-workspace-draft.test.ts`）、远程运维与跨设备文件面板渲染、官网测试（39 项，含 `stage_site` 传递导入检查）全部通过；`git ls-files -i -c --exclude-standard` 零冲突。
  - Mac mini：真实暂存目录 `deploy.stage_site` 离线 `esbuild` 打包 `_worker.js` 通过（37.2 KB，未部署）；Go `-race`（`filework`/`wshremote`/`filestore`/`blockcontroller` 及此前全套）零 DATA RACE 通过；`python3 scripts/local-checks.py android desktop website` 全套 24/24 通过（含新增安卓缺失文件草稿恢复设备测试、桌面 Go vet/单测、官网 39 项）；基于最新安卓源码重打 `assembleRelease` 通过，证书 SHA-256 保持 `4de420490f49cd660a52fe7373c918d0b4ac0fe7dea21c9628d8ef30b1f2e27f`，`aapt2` 确认无 `application-debuggable`、无 `PreviewActivity`；iOS 单元测试（`ViewerTests` 6/6）与模拟器回归（`Tests/run-simulator.py` 8/8）已通过且未动 iOS 源码。
- 遗留问题：Windows 四标签长输出滚动停顿（[2026-12-15-02](2026-12-15-02-windows-scrolling-pauses.md)）仍保持「待实现」；Electron 41（Chromium 146）针对 Microsoft Store 政策 10.2.1 的内核版本升级留待送审前单独评估；iOS `ITSAppUsesNonExemptEncryption` 需结合实际出口合规评估确定。

## 验收记录（验收者填写）

- **未通过，安卓草稿恢复。** [文件面板](../../protocols/files-ui/files-workspace.js#L624)恢复未保存的草稿时，远端首次读取返回 `notfound` 就会下发空草稿，[安卓端](../../apps/android/app/src/main/java/dev/termove/android/ui/FilesWorkspace.kt#L946)随即清除本地副本。用模拟文件服务复测，文件恢复后刷新，原版能恢复编辑内容，本次版本丢失。应保留草稿供重试或另存，直到用户确认丢弃或保存成功。
- **未通过，桌面只读文件。** 在 Mac mini 的可写临时目录中，权限为 `0444` 的文件被识别为只读，系统拒绝以读写模式打开。[条件保存](../../apps/desktop/pkg/wshrpc/wshremote/wshremote_file.go#L610)在摘要匹配时仍返回成功并替换文件。保存前需复核目标可写性，拒绝时应保留原件。
- **未通过，官网部署。** 在 Mac mini 调用 [stage_site](../../apps/website/scripts/deploy.py#L24) 后离线打包，`_worker.js` 和 `feedback.js` 均无法解析 `./client-source.js`。需补齐部署目录依赖，并从该目录验证 Worker 能打包。
- **未通过，桌面终端初始化。** 模拟同一段 7 字节的输出同时进入[首次读取的快照](../../apps/desktop/frontend/app/view/term/termwrap.ts#L646)和[待写队列](../../apps/desktop/frontend/app/view/term/termwrap.ts#L510)，实际显示两次，`ptyOffset` 为 14。仅进入队列时显示一次。需按快照结束位置衔接增量，复验两种顺序都只写一次。
- **已核对，安卓产物。** 现有 0.4.1 Release APK 的签名摘要、ARM64 和 Codex 符合要求，未发现调试标志或 PreviewActivity。产物早于最后两处安卓源码变动，不能作为最终发行包。
- 结论：验收不通过。原实现线程修复后再验收，本次未发布。

## 独立复验（2026-12-21）

- 安卓草稿恢复和桌面终端共 8 项前端回归测试通过。原文件暂时缺失时，草稿可保留、刷新恢复、另存或确认放弃。终端从快照和队列恢复时，7 字节只显示一次，追加 5 字节后偏移为 12。
- Mac mini 上 3 项文件保存测试通过。只读原件保留，可写文件的原子保存、冲突检测和恢复副本均通过。
- 从官网实际部署暂存目录离线打包 Worker 成功，包含 `client-source.js`。
- 最新 Android Release APK 签名与既有证书一致，未见调试标志或 PreviewActivity，包内文件面板脚本与当前源码摘要一致。安卓设备测试采用原实现线程的检查结果。
- 结论：本次四项回修验收通过。未提交、推送或发布，未改动商店送审。
