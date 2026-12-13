# 远程工具箱、SSH 连接、持久会话宿主与移动端远程连接的可靠性修复

- 状态：验收不通过
- 日期：2026-12-12
- 上一份：[Termove 0.2.0 统一发行](2026-12-11-04-release-0-2-0.md)、[产品体验改进](2026-12-11-03-product-feedback.md)
- 涉及：桌面三端（Windows、macOS、Linux）、共享持久会话与中继宿主、Android 两个发行版、iOS/iPadOS、团队访客网页

## 现在的样子

对桌面端 `remote`（Remote Operations 远程运维工具箱）、桌面 SSH 连接与跨设备会话、共享持久会话与中继宿主以及 Android / iOS 远程连接做全面审查后，确认存在一批影响日常连接、重试、文件保存、长文本粘贴和跨端接管的可靠性缺陷：

- 在应用内保存的远程主机无法出现在终端/文件/Git/进程连接切换器及端口转发、多机执行、SFTP、X11 中；顶栏切换自定义 SSH 配置时主机列表和 SSH 文件传输也未联动。
- SSH 连接失败一次后，双栏传输的「重试 SSH 连接」与跨设备会话的「连接并查看会话」直接吐回缓存旧错而不真正重连；连接卡顿横幅的 `Reconnect` 点击无效；未启用远程助手的纯 SSH 连接敲击后 1 秒即误报连接降级。
- SFTP 文本编辑器连接不支持原子覆盖扩展的服务端时，每次保存都不断追加 `.termove-recovery` 嵌套后缀且不更新原文件；同机文件带覆盖复制在指向自身或仅大小写不同时会误删原文件。
- 持久会话在粘贴多 KB 文本或高密画面缩放时，Windows 主机可能死锁卡死，macOS / Linux 主机可能触发 2 秒写超时直接踢掉连接；含特定中文字符的终端通知或超链接序列会把残缺文字画到屏幕上。
- Android 通过 SSH 连接全新安装桌面 Termove 的 Mac / Linux 本机时找不到会话组件（退出码 127），不填或填 `~/...` 密钥时因配置覆盖找不到默认密钥，旋转屏幕会断开个人中继并清空状态，中继终端中文输入法组合上屏可能丢字；iOS 中继草稿换行、后台重连、深链弹窗和空闲保活也存在断连问题。

## 要做什么

### 1. 桌面远程运维工具箱（`remote` / Remote Operations）

| 场景 | 要做到的具体行为 |
|---|---|
| 主机来源与自定义 SSH 配置 | 在 Termove 内保存的主机与 OpenSSH 配置中的主机在连接切换器、双栏传输（SSH 与 SFTP）、端口转发、多机执行和 X11 中都能一致发现并按实际连接参数（地址、用户、端口、密钥、跳板）工作；切换顶栏自定义 SSH 配置时候选主机同步更新，回退默认配置后恢复。展示主机时使用可读名称而非内部随机标识。 |
| 双栏传输与关闭保护 | SSH 目录连接失败后点「重试 SSH 连接」会真正重新发起连接；正在执行文件或目录传输时关闭面板或标签页，明确提示用户确认，避免静默中断传输。 |
| SFTP 浏览、传输与在线编辑 | SFTP 在不支持 `posix-rename` 扩展的服务端上，原文件未被外部修改时正常保存回原路径，只有真正发生外部并发修改或无法安全写回原路径时才生成单层恢复副本，连续多次保存不再嵌套叠加 `.termove-recovery` 后缀；`~//...` 等路径不越出用户主目录；指向目录的符号链接可正常识别并处理；上传目录保留合理的目录权限。 |
| 端口转发（SSH Tunnels） | 用户启用 OpenSSH `ControlMaster` 连接复用时，隧道打通后状态正常变为已开启而非永久卡在连接中；渲染进程异常崩溃或重载时自动清理关联子进程；已失败退出的隧道不再计入运行中，明确区分失败与连接中状态，允许清理已退出的失效记录。 |
| 远程桌面、X11 与串口 | 主机输入自动去除首尾空白；VNC 在进入画布前先校验主机与端口，连接状态与错误提示随界面语言显示中英文；查找本机 `ssh` 与 Linux 外置 RDP 客户端（兼容 `xfreerdp3` / `xfreerdp`）具备标准回退路径。 |

### 2. 桌面 SSH 连接、文件操作与跨设备会话

| 场景 | 要做到的具体行为 |
|---|---|
| 文件安全复制与移动 | 同机复制文件开启覆盖时，若源路径与目标路径指向同一底层文件（含同路径、软链或 Windows / macOS 大小写不敏感路径），拒绝自我删除覆盖并保留原文件完好；同机移动文件正确处理目标为已存在目录及覆盖选项；相对路径与根目录单字符路径（如 `/a`）解析准确，`~/../../...` 越界检查真实生效。 |
| 连接健康监测与重连 | 卡顿横幅（`Stalled`）点击 `Reconnect` 能先断开失效会话再完成重连；未启用远程助手的纯 SSH 连接在正常输入输出时不误报 `Connection degraded`，且能正常发送保活并检测断线；自定义助手路径在安装、更新和重连时前后一致；底层管道、跳板中间 SSH 连接与 SSH Agent 句柄在断开或失败后完整释放，不随重连累积泄漏。 |
| Windows、IPv6 与 Shell 兼容 | Windows 未显式配置 SSH 用户时去掉 `机器名\` 或 `域名\` 前缀；显式带 `:22` 的连接与省略端口的连接状态一致，不残留假性断开遮罩；IPv6 地址（含 Tailscale IPv6）与带下划线的 SSH 别名可正常连接、测试、编辑、配对和归档；macOS / Linux 用户默认 Shell 为 `fish` 或 `~/.ssh/config` 含引号主机名、异常配置行及标准 `IdentityAgent` 配置时均不崩溃、不丢 Agent；远端主目录含空格或自定义 `~/...` Shell 路径时正常启动；`wsh ssh` 如实报告连接错误，`wsh ssh -n` 在远端终端内也能连向指定目标主机；WSL 连接可正常处理会话请求或给出明确结果；共享网络主目录多节点连接不互相覆盖客户端套接字。 |
| 跨设备会话管理页 | 连接报错后再次点击「连接并查看会话」能重新发起连接；编辑已连接主机保存并重连时连向新配置而非停留在旧连接；新建跳板不向主机列表暴露冗余的内部 `-jump` 条目，再次编辑时可修改跳板信息，删除主机时一并清理内部跳板且禁止选自身为跳板；选用已保存跳板时「测试 TCP 连接」测试实际可达的跳板端点；搜索过滤主机时所选目标与可见列表一致；标准 `user@host[:port]` 连接也能生成配对码和导出加密归档；加密归档确认口令输入框位置与样式正常，多次导出导入不重复拼接主机后缀；打开「管理中继设备」期间点击具体任务的「设备配对」能正常响应；被其他设备接管后的旧桌面终端块不再每 30 秒后台反复重连，关闭旧块后任务记录能正常清理；任务通知对象不被提前垃圾回收导致点击失效。 |

### 3. 共享持久会话宿主、中继与团队访问

| 场景 | 要做到的具体行为 |
|---|---|
| 持久会话输入、缩放与升级迁移 | Windows 与 macOS / Linux 持久会话粘贴多 KB 长文本（至协议上限）或在高密彩色画面下调整窗口大小时，不发生管道锁死或 2 秒超时踢下线；Windows 从含 `.lock` 文件的旧版数据目录升级启动时不因句柄占用报 `Access is denied`；Unix 主机残留旧版空锁文件时不阻塞 `wsh session` 命令运行。 |
| 独立会话启动、中文序列与退出码 | 新建的独立持久会话在首次接管前能正常响应 Shell 启动时的终端查询（不卡住主题/提示符初始化），无其他控制者时可直接连接；包含任意中文字符（含 UTF-8 `0x9c` 字节）的终端通知、超链接和工作目录序列不截断、不向屏幕输出乱码；会话正常退出或结束后能稳定记录并上报退出码，不因读写竞态丢失。 |
| 历史回看、中继与团队协作 | 手机窄屏接管后再查看历史或预览，早先宽屏输出不被按窄屏宽度截断；会话菜单结束正在高频输出的任务能可靠终止；中继服务支持 `localhost:<port>` 回环免证书监听；接管刚结束的会话或被同名设备接管时返回准确的关闭码与原因；团队邀请隧道映射本机 80 端口可正常访问，访客页切换语言保留真实撤销/过期状态，桌面生成的访客隧道命令正确拆分非默认 SSH 端口，命令行团队菜单补齐拒绝控制与停止新申请操作，CLI 接管先校验终端原始模式并在收到终止信号或退出时恢复光标与终端状态，Windows CLI 正常传递 `Ctrl+Space`。 |

### 4. Android 与 iOS 远程连接

| 场景 | 要做到的具体行为 |
|---|---|
| Android SSH 连接与主机接管 | Android 连接运行桌面 Termove 的全新 macOS 或 Linux 主机（包括「SSH 到 Mac，接管 Mac 本机任务」）能直接找到桌面已安装的会话助手，在缺少组件的目标主机上也能按支持架构自动部署会话组件；未填写自定义密钥路径或填写 `~/...` 路径时，正确使用 Termove 私有主目录下的 SSH 密钥而非旧 Termux 路径；远端主机账号默认登录 Shell 为 `fish` 等非 POSIX Shell 时，连接、测试连接和继续 Codex 对话均正常执行；在「关闭本机全部会话」后从远程连接发起会话或安装工具时重新确保前台服务运行。 |
| Android 个人中继与加密备份 | 个人中继连接中旋转屏幕或折叠屏展开/合上时保持连接、画面、草稿与待导入主机列表不丢失；中继终端支持中文拼音等组合输入法通过 `finishComposingText` 正常上屏且取消组合时不误删提示符字符；屏幕尺寸仅高度变化且非空内容未变时仍正确重绘缓冲区；重复打开同一条中继配对链接或带前缀粘贴多行文本时状态干净；中继地址兼容大小写协议头、国际化域名及首尾空白凭据；加密备份在删除已勾选主机后同步更新勾选状态，不生成空文件。 |
| iOS / iPadOS 个人中继与跨端按键 | 草稿编辑器发送文本时正确处理回车（在 Windows PowerShell 与 Unix Shell 中均能正常执行）并遵循远端 Bracketed Paste 模式、过滤隐藏控制转义序列；处于预览页或全屏终端页（含切后台再扫码）时打开 `termove://` 配对链接能正常弹出确认提示，妥善校验并提示主机级分享链接与大小写任务 ID；后台 `WKWebView` WebContent 进程被系统回收后，回到前台重连可自动恢复渲染而不陷入断连死循环；建立 WebSocket 心跳保活避免经反向代理或移动网络静置 60 秒掉线；切换已保存凭据前保留未保存草稿；Android 与 iOS 中继终端的方向键遵循远端 `DECCKM` 应用光标键模式，在 `vim`、`less` 等全屏程序中正常移动。 |

## 不做

- 不修改与本次远程可靠性无关的官网未提交草稿文件，不改动个人 AI 计费边界与现有公开协议的主版本号。
- 不提交代码、不推送远端、不新建或切换 Git 分支与 worktree，不把测试密钥、证书或构建产物留在受跟踪目录中。

## 怎样算做好

- **桌面三端（Windows、macOS、Linux）**：在应用内新建并保存主机后，可在终端/文件/Git 连接切换器及 `Remote Operations` 各子工具中直接使用；连接报错后点重试可恢复连接；卡顿横幅点 `Reconnect` 可重连；无 `wsh` 连接输入不误报降级；SFTP 对有无 `posix-rename` 的服务端连续多次保存均不产生嵌套 `.termove-recovery` 文件，同机覆盖自复制不删源文件；开启 `ControlMaster` 时隧道状态正常变为已开启；IPv6、Windows 默认用户名、`:22` 端口、`fish` 登录 Shell、跳板编辑/测试/删除与被接管旧终端块的清理均通过验证。
- **持久会话宿主、中继与团队访问**：Windows 与 Unix 持久会话粘贴 12 KiB 以上文本及高密画面缩放不死锁、不超时掉线；Windows 含 `.lock` 旧目录迁移与 Unix 旧锁文件兼容回归通过；含 `果`、`东` 等 `0x9c` 字节汉字的 OSC 通知和超链接不污染屏幕；退出码、窄屏接管后宽行历史、`localhost` 中继监听、结束高频输出任务及团队访客语言切换/80 端口访问全部符合预期。
- **Android（国际版与国内版）及 iOS / iPadOS**：Android 对新装 macOS / Linux 桌面主机的 SSH 接管、默认 `~/.ssh` 密钥与 `~/...` 密钥认证、远端 `fish` 账号连接、中继旋转屏幕不断线、中文组合输入上屏全部通过；iOS 模拟器验证草稿换行执行与多行粘贴、全屏页打开配对深链、WebContent 进程终止后自动恢复重连、WebSocket 保活及 `DECCKM` 方向键模式全部通过。
- **全量本地检查**：在 Mac mini 仓库根目录完整运行 `python3 scripts/local-checks.py`（覆盖 Android 国际版、国内版构建/单测/lint/API 35 允许与拒绝通知设备测试，以及共享会话 Go 测试、桌面 Vitest、TypeScript 与开发构建），并在 Windows、Linux（WSL x86_64）和 Xcode iOS 模拟器完成对应平台回归，全部通过后填写实现说明并标记「已实现」。

---

## 实现说明（实现者填写）

### 做了什么

1. **桌面远程运维工具箱（`Remote Operations`）与 SFTP 桥接**
   - 联通应用内保存主机（`connections.json`）与 `ConnListCommand`、块连接切换器（`conntypeahead`）、`ConnectionButton`、`ConnStatusOverlay` 以及 `Remote Operations` 各子工具（双栏传输 SSH/SFTP、端口转发、多机执行、X11/VNC/RDP）；统一展示可读名称与地址而非内部 `termove-session-<uuid>` 标识。
   - 顶栏切换自定义 OpenSSH 配置文件时自动解析并同步候选主机列表，双栏传输在自定义 SSH 配置下自动通过带 `--config` 的 SFTP 建立连接，切回默认配置后恢复默认主机列表；`emain/remote-tools.ts` 与 `wsh sftp-bridge`（新增 `--identity`、`--jump`）完整解析已保存主机的用户名、端口、密钥与跳板。
   - `RemoteToolsModel` 跟踪双栏传输 `transferBusy` 状态，正在传输文件/目录或有未保存 SFTP 编辑时关闭面板弹出确认提示。
   - 修复 `wshcmd-sftp.go` 在不支持 `posix-rename@openssh.com` 的服务端上保存文件时无限叠加 `.termove-recovery-<uuid>` 的问题：原文件未被外部修改时安全覆盖原路径，并发冲突或替换失败时仅生成单层恢复副本且不嵌套后缀；修复 `resolve("~//...")` 越出主目录、目录符号链接无法进入（补充 `Stat` 判定 `IsDir`）及上传目录权限被固定为 `0700`（恢复 `0755`/传入权限）的问题。
   - 修复 SSH 端口转发在启用 `ControlMaster` 复用时永久卡在 `Connecting` 的问题，补充 `render-process-gone` 子进程清理，区分已退出/失败隧道与运行中计数，并允许任意标签移除已退出失效记录。
   - `ConnectTool` 自动去除输入首尾空白，VNC 进入画布前先校验主机与端口，`VncScreen` 状态与重连提示支持中英文切换；补充本机 `ssh` 标准路径回退及 Linux 外置 RDP 客户端（`xfreerdp3` / `xfreerdp` / `remmina`）兼容。

2. **桌面 SSH 连接、文件操作与跨设备会话（`Sessions`）**
   - 修复同机覆盖复制（`RemoteFileCopyCommand`）在源与目标指向同一文件（同路径、软链或 Windows/macOS 大小写不敏感别名）时先 `os.Remove` 导致原文件丢失的问题（先 `os.SameFile` 判定再准备目标，并使用 `O_EXCL`）；完善同机 `RemoteFileMoveCommand` 对已存在目录目标与 `Overwrite` 的处理；修复单字符根路径（如 `/a`）、相对路径 `wsh://` 往返解析及 `wavebase.ExpandHomeDir` 越界拼接检查。
   - 修复 `EnsureConnection` 永久缓存 `Status_Error` 导致双栏传输「重试 SSH 连接」和会话页「连接并查看会话」无法重连的问题；修复 `StalledOverlay` 点击 `Reconnect` 未先断开旧会话导致重连失败的问题；初始化 `ConnMonitor.LastActivityTime` 并在 PTY 收到输出时刷新活跃时间，消除纯 SSH（无 `wsh`）连接敲击 1 秒后误报 `Connection degraded` 的问题；完善 `StartConnServer`、多级 `ProxyJump`、`IdentityAgent` / `fish` 登录 Shell 与共享 `$HOME` 远端套接字（按 `(clientId, connName)` 隔离）的资源生命周期与兼容性。
   - 补齐 IPv6（`net.JoinHostPort`、方括号格式化与校验）、下划线主机别名、`:22` 默认端口状态归一、Windows 默认 SSH 用户名去除 `机器名\`/`域名\` 前缀、远端空格路径引用、`wsh ssh -n` 目标保留及 WSL 连接会话命令路由。
   - 修复跨设备会话页编辑已连接主机时未断开旧连接、内部 `-jump` 跳板暴露在列表中、再次编辑无法修改内联跳板、跳板自环选择、删除主机残留 `-jump`、选用已保存跳板时「测试 TCP 连接」测错端点、搜索过滤与选中项脱节、标准 `user@host[:port]` 连接无法生成配对码/归档、`HostArchiveView` 确认口令框错位及导出重复追加后缀、打开「管理中继设备」时点「设备配对」无响应、团队访客隧道命令未拆分非 22 端口、被接管旧桌面终端块每 30 秒后台重连刷日志及任务通知对象被提前 GC 回收等问题。

3. **共享持久会话宿主、中继与团队访问（`protocols/sessionhost`）**
   - 将阻塞式 PTY 写入与窗口缩放（`ioLock` + 1024 字节分块写入）同屏幕/所有权锁（`s.lock`）解耦，彻底消除 Windows ConPTY 同步管道在大文本粘贴/高密画面缩放时的死锁以及 Unix 宿主未及时排空回显导致的 2 秒写超时断连。
   - 修复 Windows 从含 `.lock` 文件的旧版数据目录迁移时因句柄未释放触发 `Access is denied` 的问题，并兼容清理 Unix 空置历史锁文件。
   - 独立持久会话（`RunStandalone`）启动即标记 `Claimed: true`，正常应答 Shell 启动期终端查询并支持无 `--takeover` 直接 `attach`；扩展 `titleFilter` 对非标题 OSC 序列（`OSC 7/8/9/777` 等）中含 `0x9c` 延续字节的 UTF-8 字符（如 `果`、`东`）做安全转义，避免 `charmbracelet/x/ansi` 提前截断把残缺文字画到屏幕；修复 Windows `ProcessWaiter` 与 `photostorm/pty` 的 `Wait` 竞态及 `EndAfterEOF` 退出码上报竞态。
   - 修复窄屏接管后宽行历史回看被按当前窄屏宽度截断、会话菜单 `k` 结束高频输出任务竞态、`relay serve --listen localhost:<port>` 免证书回环支持、接管已结束会话/同名设备接管的 WebSocket 关闭码、团队邀请 80 端口 `Host` 校验、访客页切换语言覆盖已撤销状态、CLI `team` 菜单缺少拒绝控制/停止新申请、CLI `attach` 原始终端校验与信号退出光标恢复及 Windows `Ctrl+Space` 输入等问题。

4. **Android 与 iOS / iPadOS 远程连接**
   - Android `RemoteConnection.kt` 新增探测 macOS（`~/Library/Application Support/termove(-dev)/bin/wsh`）与 Linux（`${XDG_DATA_HOME:-~/.local/share}/termove(-dev)/bin/wsh`）桌面本地助手并校验 `session` 子命令，移除 `.termbay`/`.waddle` 历史目录限制以在任意干净 macOS/Linux 主机自动部署 `session-helpers`；在 `config(home)` 中展开 `~/...` 密钥并在未指定密钥时写入应用私有目录默认 `~/.ssh/id_{ed25519,ecdsa,rsa}`；所有远端 POSIX 脚本统一经 `/bin/sh -c` 执行以兼容 `fish` 等非 POSIX 登录 Shell；确保「关闭本机全部会话」后从远程连接发起 SSH 或安装工具时重新拉起 `TerminalService` 前台服务。
   - Android 新增驻留于 `TerminalWorkspace` 的 `RelaySessionController`，旋转屏幕或折叠屏展开/合上时保持个人中继 WebSocket 连接、画面与输入草稿不断线；重写 `RelayTerminal.onCreateInputConnection`（启用 `Editable` 并实现 `finishComposingText`/`commitText`/`deleteSurroundingText`）修复中文拼音组合上屏丢字与取消组合误删提示符；支持 `DECCKM` 应用光标键方向序列、仅高度变化后的帧重绘、重复打开同一配对链接、大小写 `HTTPS://` 与国际化域名（IDN）中继地址、首尾空白凭据裁剪及加密备份删除已勾选主机后的状态同步。
   - iOS / iPadOS 过滤草稿与粘贴中的隐藏 ESC/C1 控制序列，按远端 `xterm.js` `bracketedPasteMode`（DECSET 2004）与回车统一转换 `\r`（兼容 Windows ConPTY PowerShell 回车执行与 Unix 多行粘贴），工具栏方向键遵循 `applicationCursorKeysMode`（`DECCKM`）；支持在 `PreviewScreen` 与全屏 `TerminalScreen` 顶层直接弹出 `termove://` 配对确认提示，妥善提示纯主机级 `termove://session/v1` 链接与跨主机任务链接并兼容大小写 UUID；实现 `webViewWebContentProcessDidTerminate` 自动重载与最新帧回放，修复后台 `WKWebView` 进程回收后重连死循环；新增 15 秒 WebSocket `sendPing` 保活、会话路径 UUID 校验，以及点击 `Use saved credential` 前保留原地址未保存草稿。

### 怎么试用

- **桌面端**：打开 `Hosts & Sessions` 新建保存主机（含自定义端口、密钥或跳板），再到终端/文件连接切换器及 `Remote Operations` 的双栏传输、端口转发、多机执行、X11 中直接选用该主机；顶栏切换/清除自定义 `SSH Config` 观察主机列表与传输联动；在 SFTP 文本编辑器连续多次保存验证不产生嵌套 `.termove-recovery`；在持久会话中粘贴 >12 KiB 文本、输出含 `果`/`东` 的 OSC 8/9 序列及缩放窗口验证无卡死、无乱码。
- **Android 与 iOS**：Android 在「远程连接」中不填密钥或填 `~/.ssh/...` 连接默认 Shell 为 `fish` 或新装桌面 Termove 的 Mac/Linux 主机，以及在个人中继接管后旋转屏幕、用中文拼音输入法输入并按方向键操作 `vim`/`less`；iPhone / iPad 通过个人中继接管会话，在草稿编辑器输入多行命令回车发送、全屏终端下打开 `termove://` 配对链接，以及切后台返回重连。

### 验证平台与结果

- **Windows 11（Alienware `x86_64`）**：`protocols/sessionhost` Go 测试全部通过（2.6 秒）；`apps/desktop` 远程、SFTP、连接管理、文件共享与持久会话 Go 测试全部通过（13.0 秒）；桌面 Vitest 51 个测试文件 / 271 项测试全部通过（2.2 秒）；TypeScript `tsc --noEmit` 通过；`npm run build:dev` 开发构建通过（51.8 秒）。*说明：Windows 普通用户账号未开启 `SeCreateSymbolicLinkPrivilege` 时既有符号链接创建用例按环境限制在 Linux/macOS 验证通过。*
- **Linux `x86_64`（WSL2 `Ubuntu-26.04`，Kernel 6.18）**：交叉编译并在原生 Linux `x86_64` 环境运行 `sessionhost`、`migration`、`sessioncmd`、`cmd/wsh/cmd`、`pkg/remote`、`pkg/remote/connparse`、`pkg/wshrpc/wshremote`（含同机覆盖自复制保护与目录符号链接识别）、`pkg/jobmanager`（含阻塞输入超时不锁死会话回归）全部通过。
- **macOS `arm64`（Mac mini）与 Xcode iOS / iPadOS 模拟器**：86 个候选文件与 Windows 工作区逐文件 SHA-256 校验 100% 一致；`apps/desktop` Go 相关包测试在 macOS 全部通过；`apps/ios/Tests/run-simulator.py` 四组模拟器 UI 接管测试全部 `rc=0` 通过（iPhone `en` 289 秒、iPhone `zh-Hans` 94 秒、iPad `en` 180 秒、iPad `zh-Hans` 122 秒）。
- **本地检查**：Mac mini 完整运行 `python3 scripts/local-checks.py`（18 项全部通过，退出码 `0`，总耗时 **17 分 59 秒**）：
  - `Android 运行时输入`：通过（0 秒）
  - `桌面共享会话 Go 测试`：通过（3 秒）
  - `Android API 35 模拟器`：通过
  - `Android international 运行时`：通过（18 秒）
  - `Android international 构建`：通过（21 秒）
  - `Android international 单元测试`：通过（5 秒）
  - `Android international lint`：通过（22 秒）
  - `Android international 设备测试 allow`：通过（180 秒）
  - `Android international 设备测试 deny`：通过（185 秒）
  - `Android domestic 运行时`：通过（8 秒）
  - `Android domestic 构建`：通过（14 秒）
  - `Android domestic 单元测试`：通过（5 秒）
  - `Android domestic lint`：通过（19 秒）
  - `Android domestic 设备测试 allow`：通过（290 秒）
  - `Android domestic 设备测试 deny`：通过（159 秒）
  - `桌面 Vitest`：通过（6 秒）
  - `桌面 TypeScript`：通过（10 秒）
  - `桌面开发构建`：通过（106 秒）

## 验收记录（验收者填写）

验收日期 2026-12-13。Mac mini 与 Alienware 两份工作区逐文件 SHA-256 一致（Alienware 多一个与本需求无关的 `x/` 社媒草稿目录，不在本次范围）。

- **桌面三端：保存主机在各处可用、重试、Reconnect、降级误报、SFTP 保存、自复制、ControlMaster、IPv6 等**：**没做到**。
  - 没做到：Alienware 上本机安装版（12-13-01 验收时用同一工作区构建，内含本次服务端改动）打开右侧 `remote`（Remote Operations）面板，**面板整块空白**（[截图](screenshots/2026-12-12-01-win-remote-ops-blank.jpg)）；关掉重开、放大、重启应用都一样。开发者工具里看到面板内容其实已经生成，但面板根元素宽度被算成 0（0×873），所以什么都看不到。这部分样式 0.2.0 起就没变过，不是这次改出来的，但结果是用户在 Windows 上没法用远程运维工具箱，这一条「在 Remote Operations 各子工具中直接使用」做不到。macOS / Linux 用的是同一套界面样式，预计一样，没有实机看。
  - 做到（只在开发者工具里给这个元素临时加 `width: 100%` 后看到的，[截图](screenshots/2026-12-12-01-win-remote-ops-width-forced.jpg)）：双栏传输的主机下拉里有应用内保存的 `zhonghua@macmini`，选中后「Connect SSH」连上 Mac，右栏列出 Mac 主目录；端口转发填 `zhonghua@macmini`、本机 18022 → 远端 22，状态变为 Open，本机 18022 端口读到 Mac 的 `SSH-2.0-OpenSSH_10.2`，「Stop and remove」后清空。端口转发的「已知主机」快捷标签只列出前 8 个，没有 `zhonghua@macmini`，要手动输入。
  - 自动测试（Alienware 独立重跑）：`apps/desktop` 的 `pkg/remote`（含下划线别名、IPv6、`:22` 归一、Windows `域名\用户` 去前缀、`IdentityAgent`）、`pkg/remote/conncontroller`、`connparse`、`fspath`、`cmd/wsh/cmd`（含 SFTP 无 `posix-rename` 时连续 6 次保存不叠加 `.termove-recovery`、`~//` 不越出主目录）、`pkg/jobmanager` 全部通过；`pkg/wshrpc/wshremote` 里同路径、硬链接覆盖自复制不删源文件、同机移动覆盖都通过，只有原有的「目录符号链接」用例因本机普通账号没有创建符号链接权限失败（与实现说明一致）。
  - 需要用户在电脑上看：卡顿横幅点 `Reconnect`、纯 SSH 连接不误报 `Connection degraded`、跳板编辑/测试/删除、被接管旧终端块不再每 30 秒重连、`fish` 登录 Shell、IPv6 真实主机、macOS 上 `ControlMaster` 隧道变为已开启（Windows 的 OpenSSH 不支持 `ControlMaster`），以及 macOS、Linux 上 Remote Operations 是否同样空白。
- **持久会话宿主、中继与团队访问**：**做到**。用本次代码编出的 `termove-session`，在 Windows（PowerShell / ConPTY）和 macOS（zsh）上各起一个独立持久会话，用 `relay serve --listen localhost:19443` 免证书监听（这一项本身也验证了），写了个小客户端按手机的方式接管，数据目录放在临时目录、不碰用户自己的会话：
  - 一次粘贴 16 KiB 的命令：Windows 5/5、macOS 4/4 在 1–6 秒内执行完、字符数 16384 正确，连接不断、不超时。
  - 输出 4000 行彩色长行的同时 50 毫秒一次在 220×70 与 40×12 之间来回缩放 60 次：Windows 10/10、macOS 10 次里 9 次输出完整；连接一次都没断，会话一直有响应。macOS 有 1 次尾部约 57 行和结束标记没出现在屏幕和历史里（提示符正常回来），之后 9 次都没再出现，记为偶发、未复现。
  - OSC 7 / 8 / 9 / 777 里带「果」「东」（含 `0x9c` 字节）的序列：两端屏幕上都没有残缺文字，超链接地址按百分号编码完整保留。
  - 会话里 `exit 7`：两端会话列表都记下退出码 7；再接管已结束会话返回关闭码 1008「session unavailable」；同名设备再接管时，前一个连接收到 4002「Another controller took over this session」。
  - 自动测试（Alienware 独立重跑）：`protocols/sessionhost` 全部包通过，含同步回显不死锁、OSC 分块与窄屏后宽行历史、进程退出码、旧版 `.lock` 目录迁移。团队访客页语言切换、80 端口访问、CLI 团队菜单、Windows CLI `Ctrl+Space` 没有单独实机试，**需要用户在电脑上看**。
- **Android（国际版与国内版）及 iOS / iPadOS**：**需要用户在手机上看**。本地检查里两种发行版的构建、单测、lint 和允许 / 拒绝通知四组设备测试都通过（国际版各 102 项、国内版各 106 项，0 失败）。SSH 接管全新安装桌面 Termove 的 Mac / Linux、默认 `~/.ssh` 与 `~/...` 密钥、远端 `fish` 账号、个人中继中旋转屏幕或折叠屏开合不断线、中文拼音组合输入上屏、`vim` / `less` 里方向键，需要用户用真机试。iOS 模拟器那套 UI 测试只有 3 个用例，不覆盖草稿换行、全屏页打开配对链接、WebContent 进程被回收后恢复、15 秒保活和 `DECCKM`，今天 12-13-01 验收已对同一份代码重跑过 4 组，这次没有再跑；这些需要用户在 iPhone / iPad 上看。
- **本地检查**：Mac mini 仓库根目录独立重跑 `python3 scripts/local-checks.py`，**18 项全部通过，总耗时 17 分 42 秒**：Android 运行时输入 0 秒、桌面共享会话 Go 测试 5 秒、API 35 模拟器通过；国际版运行时 22 秒、构建 22 秒、单元测试 5 秒、lint 26 秒、设备测试 allow 210 秒（102 项）、deny 214 秒（102 项）；国内版运行时 12 秒、构建 15 秒、单元测试 5 秒、lint 22 秒、设备测试 allow 180 秒（106 项）、deny 179 秒（106 项）；桌面 Vitest 6 秒（283 通过、3 跳过）、TypeScript 10 秒、开发构建 99 秒。Windows 本机 Go 测试见上。
- 验收中遇到的环境问题（不算产品问题）：从验收用的命令行（沙箱里）重新启动 Termove 时，后端删不掉上次留下的本地套接字文件而退出；从桌面正常启动则一切正常。
- **结论**：**验收不通过**。桌面 Remote Operations 面板在 Windows 实机上是空白的，「保存的主机在 Remote Operations 各子工具中直接使用」做不到；其余能在本机试的都做到了。没做到的部分另提 [2026-12-13-02](2026-12-13-02-remote-ops-panel-blank.md)。
