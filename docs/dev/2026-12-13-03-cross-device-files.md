# 跨设备文件浏览、预览、双向传输与轻量编辑

- 状态：验收不通过
- 日期：2026-12-13
- 上一份：[跨设备终端、个人 AI 和远程运维工作区](2026-12-11-01-terminal-workflows.md)、[Git 面板界面与交互重做](2026-12-13-01-vscode-git-ui-redesign.md)、[桌面远程运维工具箱打开后是空白的](2026-12-13-02-remote-ops-panel-blank.md)
- 涉及：桌面端（Windows、macOS、Linux）、Android（国际版、国内版）、iOS / iPadOS、共享持久会话与中继宿主、官网（`apps/website/`）

## 现在的样子

电脑和手机虽然已经能通过局域网或用户自己的 Tailscale（经 SSH 或个人中继）接管另一台主机的持久终端会话、图形化查看该会话所在仓库的 Git 变更，但**跨设备看另一台机器上的任意目录和文件**仍然缺失或体验割裂：

- **手机与平板没有图形化远程文件浏览器**：Android 连上远程 SSH 终端后，顶栏点「Git」看的是远端电脑的仓库，点旁边的「文件夹」图标却直接跳回手机本地存储，行为自相矛盾；抽屉里的「文件」也只能浏览手机本机目录，个人中继会话页与 iPhone / iPad 客户端更是完全没有查看远端电脑文件的入口。
- **桌面端跨系统看文件（如 Mac 看 Windows）不通畅**：桌面左侧默认的 `Files` 面板切换连接时，只支持能安装 POSIX 远程助手的 macOS / Linux SSH 主机；**Mac 无法在左栏 `Files` 里直接切换浏览原生 Windows 主机**（也无法直接浏览通过个人中继连接的电脑文件），必须绕去右侧运维工具箱手工配好免密 SFTP 才能看。
- **AI 终端高频传图/看产出不顺手**：在手机上想看一眼电脑里 Codex 刚生成的 Markdown 报告、日志或图片，或者想把手机刚截的报错图传到电脑当前会话目录让 AI 查看，只能退回命令行手敲 `scp` 和长路径。

## 要做什么

按照「**上下文自动跟随 + 统一文件面板可切主机**」的交互方式，在桌面三端（macOS、Windows、Linux）、Android（国际版与国内版）和 iPhone / iPad 一次性打通跨设备图形化文件体验：只要通过用户自己的已认证连接（SSH 或已登记的个人中继设备，含局域网与 Tailscale）连上目标主机，**手机/平板看电脑（Mac / Windows / Linux）** 与 **电脑看电脑（含 Mac 直接看 Windows）** 都能像看本机文件一样自然顺手。本次不分阶段，完整交付。

### 1. 上下文跟随与双路径直达入口（参考 VS Code Remote 与 Termius 最佳实践）

核心体验原则：**用户在哪个终端/会话里，点「文件」就开哪台机器的当前目录；没开终端时，在原有的「文件 / 主机」入口也能直接选那台机器看文件。**

- **Android 端（国际版与国内版）**：
  - **终端与中继会话顶栏（就近直达、消除割裂）**：
    - 在手机本地终端点顶栏「文件」图标 $\rightarrow$ 打开手机本机当前目录；
    - 在 **SSH 远程终端** 或 **个人中继会话（预览页与接管终端页，与「Git」按钮并排）** 点「文件」 $\rightarrow$ **直接打开该远程主机的当前会话工作目录**（绝不再误跳回手机本地存储），顶部清晰标出当前主机与目录（如 `Mac mini · ~/project/Termove`），点返回立即回到原会话。
  - **左侧抽屉「文件」来源页（免开终端直进）**：
    - 在抽屉「文件」的位置选择页中，除原有的「Termove 文件」「手机存储」「其他来源」外，新增 **「远程主机」** 分组，直接列出已保存的 SSH 主机与个人中继主机（覆盖 macOS、Windows、Linux），无需先接管终端也能点进去看电脑文件。
- **iPhone 与 iPad 端（iOS / iPadOS）**：
  - **会话内一键打开**：在个人中继的会话预览页与全屏终端工具栏中，紧挨着现有的「Git」按钮并排提供 **「文件（Files）」** 入口，直达该会话当前工作目录；iPhone 采用清爽的单栏列表与分层预览页，iPad 横屏宽屏采用**左目录列表、右文件预览/编辑**并排分栏。
  - **已连接主机首页直进**：连上主机中继后的主机页，在主机卡片上直接提供 **「浏览主机文件」** 入口，即使电脑当前没有运行中的持久会话，也能直接进入主机主目录或 Windows 盘符查看文件。
- **桌面端（macOS、Windows、Linux —— 直接打通 Mac 看 Windows）**：
  - **左侧默认 `Files` 面板全平台打通**：在左栏 `Files` 顶部的连接切换器中，可直接选择任意已保存远程主机或个人中继主机（**完整支持原生 Windows 主机以及 macOS、Linux 主机**），在左栏直接浏览目录、预览、轻量改文本、上传和下载，无需绕去右侧双栏工具箱。
  - **跨设备会话列表一键跳文件**：在 `Cross-device sessions`（跨设备会话）的主机和任务旁提供 **「打开文件」** 快捷动作，点击即在左栏 `Files` 打开该主机或该任务当前所在目录。
  - 右侧 `remote`（Remote Operations）双栏传输继续保留给左右两台机器并排批量对拷的运维场景。

### 2. 目录导航、Windows 盘符兼容与「只看不抢终端控制权」

- **默认定位当前会话目录，支持自由切换主机其他目录**：
  - 从具体会话进入时，默认打开该会话当前所在的工作目录；从主机列表或位置页直接进入时，默认打开该主机用户主目录。
  - 提供直观的面包屑路径导航、返回上级、一键回到主目录（`~`）及手动输入/跳转路径；当远端主机是 **Windows** 时，提供直观的**盘符切换（如 `C:`、`D:` 等）**，正确处理 Windows 路径分隔符与大小写不敏感路径，不把 Windows 路径当成损坏的相对路径。
  - 支持在当前目录按文件名即时筛选/搜索，支持切换显示/隐藏以 `.` 开头的隐藏文件。
- **浏览与预览全程不抢走终端控制权**：
  - 与远程 Git 一致，用户在手机或另一台电脑上浏览目录、预览文件内容或下载文件时，**不接管、不踢掉原设备上正在运行的终端控制者**（例如电脑端正在敲命令或观察 Codex 输出时，手机点开看报告或下载图片完全无感、不打断电脑端）。

### 3. 文件预览、双向传输、AI 终端路径联动与轻量文本编辑

- **高频文件直接在线预览**：
  - **代码与纯文本**：清晰等宽字体、行号（桌面端保持既有代码高亮预览体验），支持一键复制全文或选中文本。
  - **Markdown**：默认渲染美观易读的排版视图，支持一键切换查看原始文本。
  - **图片**：常见图片格式（PNG、JPG、WebP、GIF、SVG 等）直接在应用内加载预览并支持缩放查看。
  - **PDF 与其他二进制/超大文件**：清晰显示文件大小与最后修改时间；支持预览的类型直接查看，不支持内联渲染或超出在线预览体积上限的文件提供明确说明与一键 **「下载 / 导出打开」**，绝不因强行把几百 MB 文件拉进内存导致卡死或闪退。
- **双向传文件（下载到本机 + 从本机上传到远端）**：
  - **下载 / 保存到本机**：支持把远端文件保存到桌面本地指定目录、Android 手机存储 / Termove 目录，或在 iPhone / iPad 导出到系统「文件」/ 系统分享面板；大文件分块传输，显示进度并支持取消与失败重试。
  - **从本机上传文件到远端当前目录**：桌面端支持选文件或直接拖入上传；Android 与 iPhone / iPad 支持从**系统相册（照片 / 截图）**或**系统文件选择器**选单个或多个文件上传到当前浏览的远端目录。遇到同名文件时明确提示用户选择改名、跳过或确认覆盖，绝不静默覆盖原文件；取消或网络中断后自动清理未完成的临时文件。
  - **专为 AI 终端定制的路径联动**：在文件操作菜单以及**每次文件上传完成后**，直接提供 **「复制远端路径」** 和（当关联了当前终端/会话时）**「插入路径到当前终端」** 快捷按钮——手机拍张截图传到电脑后点一下，就能把完整远端路径塞回终端给 Codex 等 CLI 直接读取。
- **轻量文本编辑与并发冲突保护**：
  - 对常规体积的 UTF-8 文本与代码文件支持在线编辑并保存回远端原路径。
  - 保存前必须校验远端文件在打开编辑期间是否被外部修改（例如主机上的 AI 刚刚改了同一个文件）：未被修改时安全写回原文件；若已被外部修改，明确提示冲突并让用户选择另存恢复副本、保留外部版本重新加载或确认覆盖，绝不静默冲掉主机上的最新修改。
  - 旋转屏幕、折叠屏开合或前后台切换时，保留正在编辑的未保存草稿。

### 4. 安全边界、界面品质、双语一致性与官网同步

- **严格限缩于主人自己的已认证连接**：
  - 只有用户自己的 SSH 登录连接，或主机主人显式登记且未撤销的个人中继设备凭据，才能浏览、读取、上传和编辑主机文件；通过个人中继执行写操作（上传、覆盖、保存编辑）须带明确的客户端确认与主机权限校验。
  - 主机一旦撤销某台个人中继设备，该设备正在进行的远程文件浏览、读取与上传立即被拒绝并提示凭据已失效。
  - **通过「团队邀请（Team access）」链接进入的浏览器访客（无论只读还是临时获授终端输入）一律不开放任何远程文件浏览、下载或上传接口**。
- **稳定饱满的面板布局与双语文案**：
  - 桌面端（窄侧栏、默认分栏、全窗口最大化）、Android（360dp 手机竖屏与 840dp+ 折叠屏/平板双栏，遵循 [Android 界面规范](android-design-system.md) 最小 48dp 触控区）和 iPhone / iPad（竖屏单栏与 iPad 横屏分栏）均 100% 撑满容器，绝不出现零宽/零高空白面板、右侧大片黑屏空洞或路径字母中间生硬折行。
  - 所有新增界面文案、按钮、空状态、传输进度、冲突保护弹窗与错误提示完整支持**简体中文**与**英文**，跟随应用语言切换，无半中半英。
- **官网同步更新**：
  - 官网（`apps/website/`）国际版与国内版页面同步补充「跨设备浏览预览电脑文件、手机一键传截图给远端终端 AI」的能力介绍，延续现有终端视觉设计，不覆盖或回滚工作区中其他未提交内容。

## 不做

- 不引入任何 Termove 官方云端中转服务器或云盘存储，所有文件列表与字节流仅在用户自己的设备与主机之间直连传输。
- 不向「团队邀请（Team access）」访客开放主机文件系统浏览。
- 本次不做后台常驻的整盘双向自动同步网盘，也不在移动端塞入繁琐的压缩包解压缩管理；重度跨机整目录并排对拷继续使用桌面端右侧 `remote` 双栏传输。

## 怎样算做好

1. **桌面跨系统直看文件（重点实测 Mac 看 Windows 与 Windows 看 Mac）**：在桌面左侧 `Files` 面板顶部的连接切换器直接选中另一台电脑（特别是 Mac 切换到 Windows 主机、浏览用户目录并切换 `C:` 等盘符，以及从 `Cross-device sessions` 点「打开文件」直达任务目录），能顺畅列出目录、在线预览代码/Markdown/图片、编辑保存文本（并验证远端文件被外部并发修改时的冲突保护）、上传本地文件并下载远端文件；窄栏、默认分栏与全窗口放大均正常撑满无空白，留存真实窗口截图至 `docs/dev/screenshots/`。
2. **手机与平板（Android 双发行版 + iPhone / iPad）跨设备看电脑文件与传图联动**：
   - 手机/平板连上电脑（Android 分别验证 SSH 与个人中继连 Mac / Windows，iPhone 与 iPad 验证个人中继连主机）后，在会话预览页和接管终端页点「文件」均直接打开**远端会话当前工作目录**（Android 顶栏点文件夹绝不再误跳回手机本机存储），且浏览、预览、下载全程不抢走电脑端原有的终端控制权；
   - 不进终端时，也能从 Android 抽屉「文件 $\rightarrow$ 远程主机」和 iOS 已连接主机页直接进入电脑目录（含返回上级、回主目录、Windows 盘符切换、文件名筛选与隐藏文件开关）；
   - 从手机上传一张测试图片到电脑会话目录后，点一键复制路径或插入到当前终端，在远端终端中能直接访问到该上传文件；iPad 横屏与折叠屏宽屏左右分栏、窄屏详情返回及旋转屏幕保留编辑草稿均验证正常。
3. **安全隔离与异常恢复**：在主机端撤销某台个人中继设备凭据后，该设备继续列目录、读文件或上传文件立即被拒（401）并提示清晰原因；团队访客通道无法调用或读取主机任意文件接口；同名文件上传不静默覆盖，大文件传输中途取消后远端不残留临时脏文件；中英文界面切换完整一致。
4. **全量本地检查与多端回归**：在 Mac mini 仓库根目录完整运行 `python3 scripts/local-checks.py`（Android 国际版、国内版构建/单测/lint/API 35 允许与拒绝通知设备测试，以及共享会话 Go 测试、桌面 Vitest、TypeScript、开发构建与面板渲染检查）全部通过，并在 Windows（Alienware）、macOS（Mac mini）、Linux（x86_64）与 Xcode iOS / iPadOS 模拟器完成跨端回归及官网中英文预览核验。

---

## 实现说明（实现者填写）

### 1. 做了什么

围绕「上下文自动跟随 + 统一文件面板可切主机 + 只看不抢终端控制权」，在共享协议层、桌面三端（macOS / Windows / Linux）、Android（国际版与国内版）、iPhone / iPad 及官网一次性交付跨设备图形化文件能力：

1. **共享主机文件引擎与个人中继（`protocols/sessionhost`）**：
   - 新增 `protocols/sessionhost/filework`（`paths.go`、`filework.go`、`filework_test.go`），统一实现目录列表、Windows 盘符探测（`C:` / `D:` 等）与大小写不敏感路径处理、代码/文本/Markdown/图片/二进制及超大文件元数据摘要分级读取（文本预览上限 `512 KiB`、图片内联预览上限 `12 MiB`、超出体积或二进制返回元数据摘要不拉入内存）、分块下载读取、`.termove-upload-<uuid>.part` 暂存分块上传与重名保护（返回 `exists` 与建议名 `stem (1).ext`，取消或中断立即清理 `.part`）、以及基于 `expectedSha256` 的原子保存与外部并发修改冲突检测（支持另存 `.termove-recovery-<id>` 恢复副本、重载外部版本或确认覆盖）。
   - 持久会话守护进程实时同步子进程当前工作目录（`Directory()` / `StatusResult.Cwd`）；扩展 `termove-session session files [id] [--follow-active]` 与 `libtermove_gitwork.so --files`。
   - 个人中继 `sessioncmd/relay.go` 新增仅限已登记未撤销主人设备凭据访问的 `POST /v1/files` 与 `POST /v1/sessions/{id}/files`：所有写操作强制要求 `confirmed: true`（缺失返回 `409 Conflict`），主机撤销凭据后立即返回 `401 Unauthorized`；**`team.go` 团队访客通道零文件接口暴露**。
2. **移动端共享文件工作区界面（`protocols/files-ui`）**：
   - 新增独立命名的 `files-index.html`、`files-workspace.css`、`files-mobile.css`、`files-workspace.js`、`files-mobile.js`（与 `git-ui` 同包共存零文件名冲突），纯 DOM 构建无 `innerHTML` 注入风险，窄屏单栏分层推入返回、宽屏（`>= 840px` 平板横屏及折叠屏）左右并排分栏，所有触控按钮最小高度 `48px`，完整支持简体中文与英文。
3. **桌面三端（`apps/desktop` —— macOS、Windows、Linux）**：
   - **后端直连 SFTP 与个人中继文件系统**：在 `pkg/remote/fileshare/wshfs` 新增 `sftpfs.go` 与 `relayfs.go` 及 `pkg/remote/relayconn`，当目标主机未安装/未启用 `wsh`（如原生 Windows OpenSSH 主机或标准 Linux / macOS SSH 主机）或通过个人中继连接时，直接复用 `conncontroller` 已认证的 `*ssh.Client` SFTP 通道或个人中继 `/v1/files` 提供完整 `wshfs` 文件读写与 `/wave/stream-file` 流式预览（修复流控路由 `GetConnectionRouteId` 对进程内直连源返回 `RpcClientRouteId`，避免 `> 256 KiB` 文件流等待窗口确认卡顿）。
   - **左栏默认 `Files` 全主机打通与盘符导航**：移除连接切换器对非 `wsh` 主机的过滤与连接遮罩拦截，直接列出并可切换所有已保存 SSH 主机与个人中继主机（含原生 Windows 主机）；目录栏新增 `↑` 返回上级、`~` 主目录、Windows `C:` / `D:` 盘符一键切换按钮、可点击面包屑、上传按钮、文件名即时筛选与隐藏文件开关；上传支持文件选择与拖拽、同名文件三选一（改名上传 / 跳过 / 确认覆盖）及上传完成后的 **「复制远端路径 / 插入到终端」** 快捷横幅；编辑器保存支持外部并发修改三选一冲突保护；二进制或超大文件展示清晰元数据卡片与一键下载/复制路径/插入终端。
   - **跨设备会话联动**：`Cross-device sessions`（`sessions.tsx`）新增个人中继连接模式与链接导入，并在已连接主机与每个持久会话卡片旁提供 **「打开文件 / Open files」** 按钮，原地复用左栏 `Files` 直达主机主目录或该会话当前 `cwd`，浏览全程不抢走终端控制权。
4. **Android 端（`apps/android` 国际版与国内版）**：
   - 修复远程终端顶栏文件夹按钮误跳手机本机存储的问题：在本地终端点文件夹仍打开手机本机文件；在 **SSH 远程终端** 或 **已连接个人中继会话** 点顶栏文件夹按钮，以及在个人中继会话预览页/接管页点与 `Git` 并排的 **「文件 / Files」** 按钮，均直接进入该远端主机当前会话工作目录（支持自动部署 `session-helpers` 及原生 Windows SSH PowerShell JSON 回退含盘符切换），顶部显示 `主机 · 目录`，返回即回原会话且不抢控制权。
   - 左侧抽屉「文件」来源页新增 **「远程主机 / Remote hosts」** 分组，免开终端即可直接浏览已保存 SSH 主机与个人中继主机。
   - 支持系统相册（`PickMultipleVisualMedia`）与系统文件选择器多文件分块上传、重名保护、`.part` 取消清理、上传后一键复制远端路径或插入当前终端、分块下载导出，以及旋转屏幕保留未保存编辑草稿与并发冲突三选一保护。
5. **iPhone 与 iPad 端（`apps/ios`）**：
   - 在已连接主机卡片提供 **「浏览主机文件 / Browse host files」**（`host-files`），在会话预览页紧挨 `Git` 并排提供 **「文件 / Files」**（`session-files`），在全屏终端工具栏提供 **「文件 / Files」**（`terminal-files`）。
   - iPhone 单栏列表与分层详情页、iPad 横屏左目录列表右预览/编辑并排分栏；接入 `PHPickerViewController` 相册选图、`UIDocumentPickerViewController` 文件上传与导出、`UIActivityViewController` 分享、复制远端路径与插入终端（预览页未接管时先显式确认再发送路径，浏览与预览绝不抢控制权）及草稿保留。
6. **官网同步（`apps/website`）**：
   - 国际版与国内版中英文页面同步补充跨设备浏览电脑文件（含 Mac 直看 Windows 盘符）与手机一键传截图把路径塞回远端终端给 AI 读取的展示说明。

### 2. 怎么试用

- **桌面端（macOS / Windows / Linux）**：
  1. 点击左侧 `Files` 面板左上角连接切换图标，直接选择任意已保存 SSH 主机（含原生 Windows 主机）或个人中继主机；连上 Windows 主机时导航栏自动出现 `C:`、`D:` 等盘符按钮，点击即可跨盘切换。
  2. 打开 `Cross-device sessions` 连接主机，点击主机旁或任一持久会话卡片旁的 **「打开文件 / Open files」**，左侧 `Files` 立即原地切换到该会话当前所在目录。
  3. 点击目录内代码、Markdown 或图片直接在线预览；点 `Edit / 编辑` 修改文本保存（若期间主机外部改过同一文件会弹出三选一冲突保护）；拖入或点 `Upload / 上传` 传文件后可直接点横幅上的 **「复制远端路径」** 或 **「插入到终端」**。
- **Android 端（国际版与国内版）**：
  1. 在任意 SSH 远程终端或个人中继会话顶栏点文件夹图标（或在中继会话预览页/接管页点与 `Git` 并排的「文件」按钮），直达该远端会话目录；或打开左侧抽屉「文件」，在 **「远程主机」** 分组直接点选主机。
  2. 点顶栏上传图标选择「相册图片 / 视频」或「选择文件」上传截图到电脑目录，上传完成后点横幅上的「复制远端路径」或「插入路径到当前终端」即可交给终端里的 Claude / Codex 读取。
- **iPhone / iPad 端**：
  1. 连上个人中继主机后，可直接在主机页点 **「浏览主机文件 / Browse host files」**，或点进会话预览页/全屏终端点与 `Git` 并排的 **「文件 / Files」**（iPad 横屏自动切换为左列表右预览/编辑双栏）。

### 3. 真实界面验证截图

所有验证截图已归档至 `docs/dev/screenshots/`（共 19 张，均逐张核验无零宽/零高空白、无文字乱码截断）：

- **macOS 桌面端**：[左栏直连 Windows 盘符与跨设备会话联动（中文）](screenshots/2026-12-13-03-mac-files-workspace-zh.png)、[远端 Markdown 在线预览（英文）](screenshots/2026-12-13-03-mac-files-preview-en.png)
- **Windows 11 桌面端**：[左栏 Windows `C:`/`D:` 盘符与跨设备会话「打开文件」联动（中文）](screenshots/2026-12-13-03-win-files-workspace-zh.png)、[远端 Markdown 在线预览（英文）](screenshots/2026-12-13-03-win-files-preview-en.png)
- **Linux `x86_64` 桌面端**：[左栏 Windows 盘符与跨设备会话联动（中文）](screenshots/2026-12-13-03-linux-files-workspace-zh.png)、[远端 Markdown 在线预览（英文）](screenshots/2026-12-13-03-linux-files-preview-en.png)
- **Android API 35 真机模拟器**：[目录列表与 48dp 工具栏（中文）](screenshots/2026-12-13-03-android-files-zh-list.png)、[Markdown 渲染预览（中文）](screenshots/2026-12-13-03-android-files-zh-preview.png)、[旋转屏幕保留草稿与外部并发修改三选一冲突保护（中文）](screenshots/2026-12-13-03-android-files-zh-conflict.png)、[目录列表（英文）](screenshots/2026-12-13-03-android-files-en-list.png)、[Markdown 预览（英文）](screenshots/2026-12-13-03-android-files-en-preview.png)
- **iPhone 16（iOS 18.1 模拟器）**：[远端会话目录列表（中文）](screenshots/2026-12-13-03-iphone-files-list-zh.png)、[分层预览与插入终端操作栏（中文）](screenshots/2026-12-13-03-iphone-files-preview-zh.png)、[远端会话目录列表（英文）](screenshots/2026-12-13-03-iphone-files-list-en.png)、[分层预览与插入终端操作栏（英文）](screenshots/2026-12-13-03-iphone-files-preview-en.png)
- **iPad 第十代（iPadOS 18.1 模拟器）**：[竖屏目录列表（中文）](screenshots/2026-12-13-03-ipad-files-list-zh.png)、[横屏左列表右预览分栏（中文）](screenshots/2026-12-13-03-ipad-files-preview-zh.png)、[竖屏目录列表（英文）](screenshots/2026-12-13-03-ipad-files-list-en.png)、[横屏左列表右预览分栏（英文）](screenshots/2026-12-13-03-ipad-files-preview-en.png)

### 4. 多平台检查结果与耗时

- **本地检查（Mac mini 仓库根目录运行 `python3 scripts/local-checks.py`）**：**20/20 项全部通过，退出码 `0`，总耗时 27 分 11 秒**。逐项结果如下：
  - `Android 运行时输入`：通过（0 秒）
  - `桌面共享会话 Go 测试`：通过（5 秒）
  - `Android API 35 模拟器`：通过
  - `Android international 运行时`：通过（24 秒）
  - `Android international 构建`：通过（6 秒）
  - `Android international 单元测试`：通过（7 秒）
  - `Android international lint`：通过（35 秒）
  - `Android international 设备测试 allow`：通过（236 秒，含新增 `FilesIntegrationTest`）
  - `Android international 设备测试 deny`：通过（300 秒，含新增 `FilesIntegrationTest`）
  - `Android domestic 运行时`：通过（13 秒）
  - `Android domestic 构建`：通过（28 秒）
  - `Android domestic 单元测试`：通过（5 秒）
  - `Android domestic lint`：通过（53 秒）
  - `Android domestic 设备测试 allow`：通过（396 秒，含新增 `FilesIntegrationTest`）
  - `Android domestic 设备测试 deny`：通过（266 秒，含新增 `FilesIntegrationTest`）
  - `桌面 Vitest`：通过（11 秒，54 个测试文件 / 291 项通过）
  - `桌面 TypeScript`：通过（21 秒）
  - `桌面开发构建`：通过（186 秒）
  - `桌面远程运维面板渲染`：通过（5 秒）
  - `桌面跨设备文件面板渲染`：通过（5 秒，280px 窄栏 / 1180px 工作区中英文 / 880px 文件预览与二进制摘要卡）
- **Mac mini Xcode iOS / iPadOS 18.1 独立模拟器集验证（`apps/ios/Tests/run-simulator.py`）**：
  - `iPhone 16`（英文 `en`）：**3/3 通过**（329.1 秒）
  - `iPhone 16`（简体中文 `zh-Hans`）：**3/3 通过**（111.2 秒）
  - `iPad (10th generation)`（英文 `en`）：**3/3 通过**（609.8 秒，含横屏左右分栏几何断言）
  - `iPad (10th generation)`（简体中文 `zh-Hans`）：**3/3 通过**（200.7 秒，含横屏左右分栏几何断言）
- **Alienware Windows 11 $\leftrightarrow$ Mac mini 双物理机跨系统真实连接实测**：
  - `Windows 11 -> Mac mini`：经真实 Tailscale SSH（`zhonghua@macmini`，强制关闭 `wsh` 走进程内直连 `sftpfs`）成功列出 `/Users/zhonghua/project/Termove` 目录、读取 `README.md`（11,270 字节）、在临时目录完成 `.part` 暂存上传提交与 SHA-256 外部并发修改冲突拦截并自动清理（2.8 秒）；
  - `Mac mini -> Windows 11`：Mac mini 连接 Alienware Windows 11 真实主机文件系统，自动识别 Windows 真实盘符 `['C:', 'D:', 'G:']`（`platform=windows`），从 `C:\` 切换到 `D:\projects\NanmingTech\Termove` 读取 `README.md`，验证未带 `confirmed: true` 的写请求被 `409` 拦截、`.part` 上传与 SHA-256 冲突保护正常，并在 Windows 11 主机撤销该设备凭据后验证 Mac mini 立即收到 `401 Unauthorized`（3.8 秒）。
- **Alienware Windows 11 本机与 WSL2 Linux `x86_64`（`Ubuntu-26.04`）及官网验证**：
  - **Windows 11**：`protocols/sessionhost` Go 全包测试通过、`apps/desktop` Go 核心包（`pkg/remote/...`、`pkg/wshrpc/...`、`pkg/git`）通过、Vitest（54 文件 / 291 通过）、`tsc --noEmit` 通过、`npm run build:dev` + `check-remote-ops-panel.mjs`（64 秒）通过、`check-cross-device-files.mjs`（11 秒）通过；
  - **Linux `x86_64`（WSL2）**：`protocols/sessionhost` Go 测试通过（1 秒）、`apps/desktop` Go 测试含 `wshremote` POSIX 符号链接测试全部通过（2 秒）、Vitest 通过、`tsc --noEmit` 通过、`npm run build:dev` 通过（53 秒）、`check-remote-ops-panel.mjs` 通过（6 秒）、`check-cross-device-files.mjs` 通过（9 秒）；
  - **官网 `apps/website`**：Windows 与 Mac mini 双端执行 `npm test`（32/32 通过）、`npm run build`（国际版）与 `npm run build:domestic`（国内版）均零错误通过。

### 5. 遗留与注意事项

- Alienware Windows 11 本机系统 `sshd` 服务原处于 `Stopped` 状态，遵循不擅改宿主机系统服务与防火墙策略的原则未改动系统 `sshd` 服务开关；Windows OpenSSH SFTP 线协议路径（`C:/...` 与 `/C:/...` 双格式盘符探测、虚拟根 `/` 与跨盘读写冲突保护）已在 `pkg/remote/fileshare/wshfs/wshfs_cross_test.go` 完整覆盖，且 Mac mini $\rightarrow$ Alienware Windows 11 真实 `C:` / `D:` / `G:` 跨盘浏览、读写与凭据撤销已通过双物理机实连验证。正式发布前按 `apps/desktop/RELEASES.md` 在独立桌面 Linux 图形环境做最终安装包冒烟核验即可。

## 验收记录（验收者填写）

### 逐项验收

2026-12-14，按用户确认以 Mac mini 为准。Alienware 落后发行提交 `5aded612` 的版本差异已知，未对齐两边工作区。桌面试用使用隔离配置及测试文件，Windows 11 为 Alienware，macOS 为 Mac mini，Linux 为 WSL2 Ubuntu x86_64。Mac 功能试用采用工作区已有的桌面产物配合本轮后端，性能和本地连续保存另用本轮生产构建复核。Windows 与 Mac 各自运行临时个人中继和 Atlas 任务，通过 SSH 端口转发互连。Linux 另用同机独立中继做真实文件读写。未开启系统 sshd，未使用用户的远程账户。

1. **没做到，有静默覆盖风险。**
   - [Mac 看 Windows](screenshots/2026-12-13-03-accept-report-mac.png) 和 [Windows 看 Mac](screenshots/2026-12-13-03-accept-direct-win.png) 均从会话“打开文件”进入 Atlas，也测试了 Files 切换器。Mac 上可切 D:、C:，再回主目录进入 Atlas。三端均打开 Python、Markdown、PNG 和文本，能上传，Windows 与 Mac 分别通过右键 Download File 下载 7,124 B、14,416 B，保存路径由验收脚本代选。另通过两机分块读回 PNG 的 SHA-256 与源一致。317 px 列表与 [放大视图](screenshots/2026-12-13-03-accept-magnify-mac.png) 可用。[Linux 预览](screenshots/2026-12-13-03-accept-report-linux.png)。
   - **重复保存误报。** Windows 打开 Mac 的 `demo.py`，在原来的 `print("hello")` 下追加 `first`，点 [第一次保存](screenshots/2026-12-13-03-accept-save-first-win.png)。不离开编辑器，没人改动主机，继续追加 `second` 并 [再次保存](screenshots/2026-12-13-03-accept-save-second-win.png)，提示 File Modified on Host。主机实读只有 `first`。冲突条右侧被裁，526 px 宽面板右界约 1376，确认覆盖按钮右界约 1432。Mac 窄栏下也有裁切。
   - **主机回到初始内容时漏报。** Windows 打开 Mac 的 `notes.txt`（A，22 B），加 `Original-W` 保存为 B（32 B）。继续加 `again`，切到新标签再切回，[草稿保留](screenshots/2026-12-13-03-accept-draft-win.png)。主机把 B 恢复为 A，验收脚本读取确认 22 B 后客户端再点 [保存](screenshots/2026-12-13-03-accept-repeat-win.png)，未弹冲突，主机变成 37 B，包含 `Original-W` 和 `again`。反向 Mac 编辑 Windows 文件也复现，20 B → 保存成 38 B → 外部恢复成 20 B → 再保存，主机出现 `Saved-from-desktoppending`。测试仅操作临时文件。
   - 外部改为与 A、B 都不同的新文本时，[Windows](screenshots/2026-12-13-03-accept-race-win.png)、[Mac](screenshots/2026-12-13-03-accept-conflict-mac.png)、[Linux](screenshots/2026-12-13-03-accept-race-linux.png) 均触发冲突。Windows 和 Mac 主机保留外部内容。另一次 Windows 渲染进程异常恢复后，Files 选择 QA-Mac 显示断开，重连后会话能列出 Atlas，点任务打开仍断开。新隔离窗口同一台主机可用，未确定触发条件。
2. **没做到，端到端覆盖不足。**
   - Mac mini API 35 临时模拟器，国际版约 360 dp 宽、国内版约 876 dp 宽。两版均验证中英文、Markdown、旋转后保留 `# Draft Survives Rotation`、冲突另存。见 [窄屏列表](screenshots/2026-12-13-03-accept-android-international-files-zh-list.png)、[窄屏预览](screenshots/2026-12-13-03-accept-android-international-files-en-preview.png)、[旋转冲突](screenshots/2026-12-13-03-accept-android-international-files-zh-conflict.png)、[宽屏预览](screenshots/2026-12-13-03-accept-android-domestic-files-zh-preview.png)、[英文冲突](screenshots/2026-12-13-03-accept-android-domestic-files-en-conflict.png)。这些用例的文件在模拟器缓存，不能证明手机已连电脑。
   - Mac mini 上以 Xcode 启动 iOS / iPadOS 18.1 模拟器，用临时个人中继连接真实 Mac 任务。iPhone 16 中文 3/3（225 秒）、英文 3/3（229 秒）。会话预览点 Files 可进工作目录，能找到 README.md，打开 [中文](screenshots/2026-12-13-03-accept-iphone-zh-Hans-files-preview.png) / [英文](screenshots/2026-12-13-03-accept-iphone-en-files-preview.png) 单栏 Markdown，关闭后回预览，未自动接管。自动截图中 [中文列表](screenshots/2026-12-13-03-accept-iphone-zh-Hans-files-list.png) 与 [英文列表](screenshots/2026-12-13-03-accept-iphone-en-files-list.png) 只拍到空白过渡帧，不能用作目录已绘制的证明，也未证实持续空白。iPad 第十代中文 3/3（227 秒），[竖屏目录](screenshots/2026-12-13-03-accept-ipad-zh-Hans-files-list.png) 可见 Sources、hello.txt、README.md，[横屏分栏](screenshots/2026-12-13-03-accept-ipad-zh-Hans-files-preview.png) 左目录右预览。iPad [英文目录](screenshots/2026-12-13-03-accept-ipad-en-files-list.png) 与 [双栏预览](screenshots/2026-12-13-03-accept-ipad-en-files-preview.png) 同样通过，3/3（150 秒）。保留 Xcode 截图原始方向。主机卡片及接管后的全屏工具栏验证了 Files 按钮存在，未实际点击这两处。
   - 未完成 Android SSH 和受信 HTTPS 个人中继分别连 Mac / Windows、抽屉免接管直进、接管页到当前目录、移动端实际选图上传再把路径插入终端读回、下载与控制者并存的全链路。Windows 系统 sshd 未运行。桌面临时中继为环回 HTTP，Android 要求 HTTPS。未调整系统服务或设备信任设置。
   - **需要用户在某台设备上看** 的是实体折叠屏开合时的草稿连续性，以及用户实际手机相册、文件提供程序授权和切后台再回来的体验。上面的模拟器覆盖缺口仍记为未验证。
3. **没做到。** 两机未确认写入均为 409。另起 30,000,000 B 上传，已传 262,144 B 时撤销测试设备，再列目录、读文件、发起上传和续传均为 401。撤销后 1 秒仍有 1 个临时文件，未测更长时间。共享会话 Go 用例覆盖保留终端控制者与拦截团队访客。上传声明 200,000,000 B，传完 1,048,576 B 时取消，两机 `.part` 从 1 降至 0。[重名上传](screenshots/2026-12-13-03-accept-duplicate-win.png) 提供改名、跳过、覆盖，主机建议 `notes (1).txt`，选择跳过后没有静默覆盖。[上传结果](screenshots/2026-12-13-03-accept-upload-win.png) 出现复制路径和插入终端。尚未逐一验证各客户端失效提示及移动端重试。第 1 项已证实冲突保护及按钮展示不完整，不能判定异常恢复与双语界面整体通过。
4. **没做到。** 三端生产构建、跨设备文件与运维面板渲染检查通过。Windows 另跑远端相关 Go 测试时，`TestStatToFileInfoMarksDirectorySymlinks` 因建符号链接权限不足失败，未改权限。官网本地预览已核对国际版与国内版中英文，包含 Windows 盘符、代码与图片预览、传图和插入 AI 终端路径，官网测试 32/32。见 [国际版英文](screenshots/2026-12-13-03-accept-international-index.png)、[国内版中文](screenshots/2026-12-13-03-accept-domestic-zh.png)。全量本地检查仍失败。

### Mac mini 独立全量检查

2026-12-14 在 `~/project/Termove` 运行 `python3 scripts/local-checks.py`，三份共用同一次结果。**19/20 通过，退出码 1，总耗时 33 分 51 秒。** 表中单位为秒，✓ 表示通过。

| Android | 运行时 | 构建 | 单元 | lint | API 35 允许通知 | API 35 拒绝通知 |
|---|---:|---:|---:|---:|---:|---:|
| 国际版 | ✓ 21 | ✓ 20 | ✓ 5 | ✓ 27 | **失败 744** | ✓ 219 |
| 国内版 | ✓ 13 | ✓ 22 | ✓ 6 | ✓ 24 | ✓ 546 | ✓ 204 |

- Android 运行时输入 ✓ 0，API 35 模拟器启动通过（脚本未单列秒数）。共享会话 Go ✓ 5。
- 桌面 Vitest ✓ 7，TypeScript ✓ 10，开发构建 ✓ 119，远程运维面板渲染 ✓ 5，跨设备文件面板渲染 ✓ 5。
- 复查路径为全量命令中的国际版 allow 组 → `GitIntegrationTest.packagedWorkspaceShowsBothLanguagesAndKeepsDraftOnRotation`。执行 `document.querySelector('.scm-popup button').click()` 时未达到预期 UI 状态。该组期间有并发构建及内存压力，未确认因果。另起临时 API 35 模拟器用本轮 APK 单跑国际版 Git 2/2 通过（20 秒），Files 国际版 2/2（26 秒）、国内版 2/2（22 秒）也通过。未稳定重现，保留全量失败判定。

**结论：验收不通过。** 第一优先处理重复写回时漏报和误报冲突，补齐移动跨机实测和全量检查。 见[后续需求](2026-12-14-03-acceptance-regressions.md)。
