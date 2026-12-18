# Windows 商店版送审前补齐：个人发布者署名、隐私说明，重新打包

- 状态：验收不通过
- 日期：2026-12-18
- 上一份：[Windows 版上架 Microsoft Store（阶段一）](2026-12-18-03-windows-microsoft-store.md)
- 涉及：Windows 商店版、双语提交材料、官网隐私说明、桌面端首次打开（三端）

## 现在的样子

商店版安装包、实机功能、两版共存和官网备用下载都通过了验收，但对照微软商店政策还有三处会被拒：

1. **发布者**：开发者账号是个人账号，商店包、商店材料和应用里却以 NanmingTech 公司名义出现，公司还没注册。
2. **隐私说明**：官网隐私页主要讲统计和反馈，没讲清本地终端记录、凭据怎么保存，以及用户用 AI、SSH、中继时会把什么发给谁；首次打开时使用统计默认已勾选，英文隐私页却写着 opt-in，说法和实际不一致。
3. **浏览器引擎**：Web 面板用的 Chromium 146，比当前稳定版落后太多。

2026-12-18 用户决定：用个人身份发布，发布者显示名改成 **Wanying Zhang**（已在 Partner Center 提交修改，微软会再审一次账号）；先补 1、2 尽快送审，被拒了再改再交。第 3 项另开需求。

## 要做什么

- 商店版安装包的发布者显示名改成 `Wanying Zhang`（其余身份信息不变：`NanmingTech.Termove`、`CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E`），重新打出送审用的安装包。改名要等微软审完才会出现在 Partner Center 的产品身份页（2026-12-18 晚上那里还显示 NanmingTech）；送审时包里的值必须和身份页一致，所以要能在身份页更新后很快重打一次。
- 商店版应用里和中英文商店材料里，发布者都是个人 Wanying Zhang，不以公司名义出现；应用名仍是 Termove。审核说明里写清这是个人开发者发布的开源项目。
- 补齐中英文隐私说明（官网隐私页，商店材料里的隐私链接指向它）：本地终端记录和凭据怎么保存、保护；用户主动使用 AI、SSH 主机、中继时会发送什么、发给谁、怎么保护；用户怎么查看、关闭、停止共享。
- 使用统计的默认选择和隐私说明一致：说是主动选择加入，就要真的默认不勾选（三端都一样）。
- 按新包和新材料对照商店政策再核一遍，复跑应用认证检查，写清剩下的风险（包括浏览器引擎）。

## 不做

- 不升级浏览器引擎（另开需求）。
- 不登录、不提交 Partner Center，不部署官网，不买证书，不用收费服务。
- 已经通过的两版共存、官网备用下载和网页安装器切换保持不变。

## 怎样算做好

- 新安装包里的发布者显示名是 Wanying Zhang，在 Alienware 上能装、能打开，开始菜单里有 Termove；商店版应用里看不到以公司名义发布的说法。
- 中英文商店材料和审核说明里的发布者、署名和账号类型一致。
- 官网本地预览的中英文隐私页讲清本地数据、凭据、AI、SSH、中继这几块；首次打开 Termove（macOS、Windows、Linux 各看一次）时使用统计默认不勾选，和隐私页说法一致。
- 新包的应用认证检查结果和剩余风险写清楚。
- 官网测试和 Mac mini 本地检查通过，安卓、macOS、Linux 照常。

---

## 实现说明（实现者填写）

### 送审原件与重打

- Mac mini 留存 **未签名** 原件 `artifacts/msstore-1218-wanying/Termove-0.4.1-x64.msix`，233,863,719 字节。Mac mini 与 Alienware 计算的 SHA-256 均为 `8e997b7b83335ee94f9ba4d5b75c7c562dd13b33862f228f7bf9739afd0e7efa`。它和同目录 `verification/` 中的三端欢迎页、官网中英文预览截图仅供本机核对，均由 Git 忽略。上轮原件未动。
- 在 Alienware 原生 Windows 11 x64（10.0.26300）的独立临时目录，用当前检出 `0dc42151` 加本次桌面改动和完整 protocols 打包。[重打步骤](../../apps/desktop/RELEASES.md#microsoft-store-单独打包)为在 `apps/desktop` 运行 `node scripts/package-store.cjs`，本次用时 **164.32 秒**。未读写 Alienware 的仓库工作区。桌面版 0.4.1，商店身份版本 1.4.1.0，包名 `NanmingTech.Termove`、Publisher `CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E`、权限和更新渠道均保留。
- 商店构建以清单中的 `PublisherDisplayName` 为准，将 Wanying Zhang 同步到欢迎页、关于、帮助、EXE 文件属性、应用元数据和组件清单。上游版权和 NOTICE 保留。官网发行包继续使用原署名。解包 759 项 CRC 均通过，清单与模板代入版本后相同，无测试签名或 `app-update.yml`。核对 EXE 发布者、版权和组件清单，检查 app.asar 中英文字串，未见公司署名。保留的组织路径用于项目链接。
- [双语商店页](../microsoft-store/README.md)和[审核说明](../microsoft-store/review.md)已按个人开发者 Wanying Zhang 发布的开源项目填写。核对了两种语言各 4 张截图、共用图标、链接和发布者。按需求记录，微软仍在审核改名。送审前核对产品身份页的显示名、包名及 CN，确认公开隐私链接已展示新版。需要重打时使用同一命令，重新核对哈希、试装和复测。

### 试用与专项结果

| 项目 | 试用方法与实测 |
|---|---|
| Windows 试装 | 先确认不存在同身份安装和商店目录，备份官网数据、设置、Electron 配置、会话、更新缓存及原升级备份。只签临时副本，私钥不可导出，签完即删。普通用户交互桌面安装用时 3.09 秒，状态 Ok，安装清单显示 Wanying Zhang。开始菜单找到 Termove，以 `NanmingTech.Termove_skz2qn3s6sq5e!Termove` 启动，WindowsApps 窗口响应正常。欢迎页显示 Wanying Zhang，UI Automation 读取使用统计为 Off。可在「关于」核对发布者和 Microsoft Store，帮助的「发布说明」也使用个人署名。 |
| Windows 还原 | 未启动或重装官网版。试装和认证结束后核对包、开始菜单、临时信任和私钥均无残留。清除本次桌面启动任务、商店测试配置、认证日志、备份及构建目录。原有 3,385 个普通文件按相对路径和 SHA-256 与备份两次比对一致，无需覆盖恢复，跳过 1 个特殊文件。 |
| macOS 与 Linux 首次打开 | 使用独立空配置。Mac mini ARM64 用本次开发前端及 `task build:server:quickdev`。本机 Ubuntu 22.04 x86_64 虚拟机复用相同前端，在虚拟机内以 `task build:server:linux` 构建后端（198 秒），用 Linux Electron 41.1.0 和 Xvfb 打开，复用 0.4.1 的 wsh。两个平台欢迎页均见空框和 Disabled，读取实际控件 `checked=false`。开发版初次冷启动曾超过 5 秒等待时间，换空配置复测成功。Linux 曾在脚本过早关闭虚拟显示时报告退出异常，复跑等待进程正常退出，退出码 0（84.51 秒，含启动、检查和退出）。临时文件已清理，虚拟机已关机。未制作 macOS 或 Linux 发行包。 |
| 统计同意 | 三端共享默认设置 `telemetry:enabled=false`，已有显式设置保留。首次打开不用勾选即可继续，之后可在 settings.json 查看和修改该项。Mac mini 在 `apps/desktop` 运行 `go test -count=1 -v ./pkg/telemetry`，包测试 0.586 秒通过。拦截请求验证发布模式新配置及拒绝时各 0 次，明确开启时首次计数和使用汇总各 1 次，开发模式开关两种状态均 0 次。 |
| 官网 | 在 `apps/website` 用 Node 22 运行 `npm test`，35/35 通过，2.63 秒（测试计时 1.70 秒）。运行 `npm run preview` 打开[中文](http://127.0.0.1:4173/zh#privacy)、[英文](http://127.0.0.1:4173/#privacy)。`npm run preview:domestic` 预览[国内站中文](http://127.0.0.1:4174/domestic/zh#privacy)及[英文](http://127.0.0.1:4174/domestic/#privacy)。两站两语言在 320、390、1024、1440 像素下共 16 组无头 Chrome 检查通过（8.49 秒），每页 8 段隐私说明，无横向溢出。涵盖本地历史与清理、凭据及保护局限、AI 接收方、SSH 与文件、中继和访客撤权、统计及反馈。公开链接均 HTTP 200 且有隐私锚点，新文案仅在本地。官网备用下载、校验值和安装器开关未变。 |

### 认证与剩余风险

[WACK 10.0.26100.9457 全部 24 项结果](../microsoft-store/wack.md)用时 **99.18 秒**。退出码 0，总评 **WARNING**。21 项通过、可选 88 和 63 失败、必检 92 警告。88 命中启动进程 API 和命令名称，S 模式可能受限。63、92 的日志出现 COM 未注册。包内 14 个 x64 文件和一个供远端使用的 Windows ARM64 wsh，架构有被拒风险。主程序声明按显示器感知，DPI 仍需完整认证环境复核。本次仅临时解包 SDK，未注册系统组件。

按[微软商店政策 7.20](https://learn.microsoft.com/windows/apps/publish/store-policies)复核，详见[逐项对照](../microsoft-store/review.md#政策核对--policy-review)。Web 面板保留 Chromium 146，检查时 Windows 稳定版已到 159，相差 13 个主版本，超出两代，按需求另行处理。个人账号适用性、官网其他位置的原有品牌、第三方授权与保留、实时 AI 举报处置、团队共享及市场分级仍需提交人核实。未登录或提交 Partner Center，未部署官网，未购买证书或使用收费服务。未复测真实商店分发、Windows 10、跨机接续或付费 AI。

### Mac mini 本地检查

2026-12-18 晚至 12-19 凌晨，在 Mac mini 仓库根目录独立运行 `python3 scripts/local-checks.py`，单套运行，**20 项均通过，退出码 0，总耗时 24 分 41 秒**。以下耗时按脚本取整，WACK 单独计时。

| 检查项 | 结果 | 耗时 |
|---|---|---|
| Android 运行时输入 | 9 项通过 | 1 秒 |
| 桌面共享会话 Go 测试 | 通过 | 10 秒 |
| Android API 35 临时模拟器 | 启动成功，脚本完成后清理 | 未单独计时 |
| 国际版运行时、构建、单测、lint | 均通过 | 依次 29、26、7、34 秒 |
| 国际版设备测试，允许、拒绝通知 | 各 91 项通过、14 项按条件跳过、0 失败 | 382、292 秒 |
| 国内版运行时、构建、单测、lint | 均通过 | 依次 12、17、5、20 秒 |
| 国内版设备测试，允许、拒绝通知 | 各 91 项通过、18 项按条件跳过、0 失败 | 243、225 秒 |
| 桌面 Vitest | 319 项通过，含商店专项 4 项，另有 3 项外部 SSH／SFTP 测试跳过 | 9 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 11、87 秒 |
| 远程运维面板、跨设备文件面板渲染 | 均通过 | 5、6 秒 |

## 验收记录（验收者填写）

### 2026-12-19 · 验收不通过

**第 1 条未全部做到。** 商店包和「关于」署名正确，但按默认选项进入工作区后，应用自动展示的官网仍把版本发布归于 Nanming Tech。[同屏证据](screenshots/2026-12-18-05-accept-windows-faq.png) · [后续需求](2026-12-19-01-store-publisher-in-workspace.md)

#### 1. 包身份、试装和应用内署名

- **做到，送审原件。** 验收 `artifacts/msstore-1218-wanying/Termove-0.4.1-x64.msix`，233,863,719 字节。Mac mini 与 Alienware 试装前后 SHA-256 均为 `8e997b7b83335ee94f9ba4d5b75c7c562dd13b33862f228f7bf9739afd0e7efa`，与实现说明一致。759 项 CRC 全过，原件未签名，无内置更新清单。与上轮留存包逐字比较清单，仅发布者显示名由 NanmingTech 改为 Wanying Zhang。应用名 Termove、包名 `NanmingTech.Termove`、发布者 `CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E`、x64、1.4.1.0、语言及唯一权限 `runFullTrust` 均保留。
- **做到，Windows 11 x64 10.0.26300。** Alienware 普通用户安装临时签名副本用时 3.28 秒，包状态 Ok。开始菜单有 Termove，以 `NanmingTech.Termove_skz2qn3s6sq5e!Termove` 启动，进程来自 WindowsApps，窗口响应正常。安装清单、EXE 的发布者和版权、组件清单、[欢迎页](screenshots/2026-12-18-05-accept-windows.png)和[关于](screenshots/2026-12-18-05-accept-windows-about.png)均为 Wanying Zhang。关于显示 0.4.1、Microsoft Store。检查 app.asar 内的欢迎、关于和帮助文案，未发现中英文公司署名。
- **没做到，默认工作区。** 保留默认布局、统计关闭，点「Open terminal」。右下 Web 面板自动打开官网，首屏显示「by Nanming Tech」，滚动到常见问题可见「Each release from Nanming Tech」。打开「关于」可同时看到「Published by Wanying Zhang」。用户无需另行输入网址。新版两站本地预览的英文常见问题仍有这句发布说明，中文页脚仍写「南溟科技（Nanming Tech）出品」。这项判定依据是应用默认展示、未区分发行渠道的发布文案。保留的包名、域名、源码组织和上游版权均不计作失败。
- **做到，现场还原。** 试装前未见同身份包或商店配置。备份官网数据、设置、Electron 配置、持久会话、更新缓存和升级备份。仅签副本，私钥不可导出，签完即删。试装及认证后多次按相对路径及 SHA-256 比对，3,385 个普通文件均一致，跳过 1 个运行时套接字，无需覆盖恢复。核对商店包和菜单项、测试证书及私钥、临时桌面任务、测试配置、认证日志和独立临时目录均无残留。未启动、重装或卸载官网版，未改 Alienware 仓库。

#### 2. 双语商店材料

**做到。** [商店页](../microsoft-store/README.md)的发布者、版权和两种语言的描述与[审核备注](../microsoft-store/review.md)一致，均指向个人开发者 Wanying Zhang 发布的开源 Termove。两种语言均说明统计默认关闭、Microsoft Store 更新和可选 AI。复核中英文各四张桌面截图、图注和共用图标，无公司发布署名。该项只核对拟交材料，未进入账号后台。

#### 3. 隐私与原有选择

- **做到，官网本地预览。** 在无头 Chrome 打开国际站[中文](screenshots/2026-12-18-05-accept-web-intl-zh.png)、[英文](screenshots/2026-12-18-05-accept-web-intl-en.png)和国内站[中文](screenshots/2026-12-18-05-accept-web-cn-zh.png)、[英文](screenshots/2026-12-18-05-accept-web-cn-en.png)。每页八段，同语言两站正文一致，320、390、1024、1440 像素下均无横向溢出。说明了本机历史、Shell 单独留存与清理、凭据存储和各系统保护局限、AI 接收方与撤销、SSH/SFTP 加密和断开后任务的处理、中继可见内容、设备与访客撤权，以及统计开关和反馈。两条公开链接返回 HTTP 200，仍是旧版三段，本次没有部署。
- **做到，首次打开。** Windows 商店版实际复选框为 Off，未勾选即可进入 PowerShell。[macOS ARM64](screenshots/2026-12-18-05-accept-macos.png) 使用独立空配置、本次开发前端和临时副本构建的后端，控件为 `checked=false`、Disabled，可以直接进入终端。首次手动启动开发版缺少端点环境变量，补上仅指向回环的开发参数后用新空配置验证。[Linux](screenshots/2026-12-18-05-accept-linux.png) 在本机 Ubuntu 22.04.5 x86_64 虚拟机内构建后端（97.37 秒），用本次前端、0.4.1 的 wsh、Electron 41.1.0 和 Xvfb 打开全新配置。复选框同为 `checked=false`、Disabled，进入终端并正常退出，试用 42.89 秒。两端验证的是开发版，未制作发行包。
- **做到，保留显式选择。** macOS 分别预置开启、关闭，各自退出并重开后均保留。另用默认开启的旧后端，在两份测试配置中实际操作复选框，分别明确开启和关闭，进入终端退出，再换当前后端重开，均保留原值。未触碰真实用户配置。没有显式选择的配置随默认值关闭。在 Mac mini 运行 `go test -count=1 -v ./pkg/telemetry`，0.915 秒通过。拦截的发布模式请求在默认和拒绝时均为 0，主动开启时首次计数和使用汇总各 1 次，开发模式均为 0。

#### 4. 认证及剩余风险

**做到，结果与风险披露属实。** 在 Alienware 临时解包 [SDK 10.0.26100.9457](https://learn.microsoft.com/windows/apps/windows-sdk/downloads)，以 x64 WACK 对签名副本按包路径复跑。首次 90.10 秒总评 FAIL，17 项因工具搜索路径遇到不受信任的挂载点（0x800701C0）未执行。仅为认证进程限定系统和 SDK 路径，再测同一副本 **109.53 秒，退出码 0，总评 WARNING**，`PARTIAL_RUN=FALSE`。24 项的编号、可选性、结果和消息数与[认证记录](../microsoft-store/wack.md)一致，21 项通过。最终 XML 摘要为 `d44dad61de7b02136bb29e44917892fd6b8576f35a7be6bd3811a8bf8bb2cfc0`，含设备信息的原报告未入库。

| 项目 | 实测与判断 |
|---|---|
| 88 可选失败 | 83 条消息。Termove.exe、watcher.node 引用 CreateProcessW，另命中 cmd、powershell、Bash 等名称。终端确需启动命令处理器，存在 S 模式限制。 |
| 63 可选失败 | 0 条文件消息。日志识别 x64 后出现 COM 未注册 0x80040154。独立读 PE 头得到 14 个 x64、1 个 ARM64，后者为远端用的 `wsh-0.4.1-windows.arm64.exe`。无法把本次失败归因于该文件，但[微软架构测试说明](https://learn.microsoft.com/windows/uwp/debug-test-perf/windows-desktop-bridge-app-tests)明列 x64 包含 Arm 文件的失败风险。 |
| 92 必检警告 | 2 条消息，含未感知 DPI 的提示。日志识别 SetProcessDpiAwarenessContext 后遇到相同 COM 异常。主程序内嵌清单为 true/pm，实际窗口 DPI 感知级别为 2。仍需完整环境复核。 |

按[微软商店政策 7.20](https://learn.microsoft.com/windows/apps/publish/store-policies)复核，10.2.1 浏览器风险仍在。[Electron 41.1.0](https://releases.electronjs.org/release/v41.1.0) 使用 Chromium 146，[Google 12 月 17 日 Windows 稳定版](https://chromereleases.googleblog.com/2026/12/stable-channel-update-for-desktop_01147941507.html)已到 159.0.8154.112/.113，差 13 个主版本，超过两代。本需求明确另行处理。10.14 个人账号的适用性仍受实际经营身份和用户认知影响。验收结论仅限本需求，微软仍需独立审核。

#### 5. 官网、Mac mini 本地检查及敏感信息

**做到。** 安卓两版和桌面检查均通过，macOS 和 Linux 进入终端及退出正常。

- **做到，官网。** 在 `apps/website` 使用 Node 22.23.0 运行 `npm test`，35/35 通过，测试计时 1.183 秒。
- **做到，Mac mini 独立检查。** 2026-12-19 在仓库根目录单套执行 `python3 scripts/local-checks.py`，20 项通过，退出码 0，合计 **23 分 36 秒**。耗时按脚本取整，官网、统计专项、Windows 和 Linux 试用另计。

| 检查项 | 独立结果 | 耗时 |
|---|---|---|
| Android 运行时输入、API 35 模拟器 | 9 项通过，临时模拟器启动并清理 | 输入 0 秒（取整），模拟器未单独计时 |
| 国际版运行时、构建、单测、lint | 均通过 | 依次 24、26、8、34 秒 |
| 国际版设备测试，允许、拒绝通知 | 每组 91 项通过、14 项跳过、0 失败 | 286、279 秒 |
| 国内版运行时、构建、单测、lint | 均通过 | 依次 11、13、5、25 秒 |
| 国内版设备测试，允许、拒绝通知 | 每组 91 项通过、18 项跳过、0 失败 | 271、242 秒 |
| 桌面共享会话 Go 测试 | 通过 | 6 秒 |
| 桌面 Vitest | 319 项通过，含 4 项商店专项，3 项外部 SSH/SFTP 测试跳过 | 9 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 15、117 秒 |
| 远程运维、跨设备文件面板渲染 | 3 个及 5 个场景通过 | 6、7 秒 |

- **做到，敏感信息。** 核对本次变更及新增文件的名称、文本、截图和包内条目，未发现证书、私钥、密码或访问令牌。截图只保留验收所需区域。未更改实现、测试、工作流或既有送审文件。

#### 送审前还要做的事

1. 解决默认工作区的署名冲突，重验中英文。经授权上线新版隐私说明，确认[中文](https://termove.nanmingtech.com/zh#privacy)和[英文](https://termove.nanmingtech.com/#privacy)均能看到八段新版内容。
2. **需要用户看。** 等改名审核完成，在产品身份页逐字核对 Wanying Zhang、包名及 CN，确认个人账号符合实际发布身份，并留意保留名期限。若身份或应用内容变化，重打并核验摘要、试装和认证。仅提交未加测试签名的最终原件。
3. 用完整安装的 WACK 复核 63、92，判断远端 ARM64 文件的处理方式，说明 S 模式限制。**需要用户看**最低 Windows 10 19041 和多显示器混合缩放表现。按已定范围另行处理浏览器版本风险。
4. 确认目标市场、IARC、团队共享与内容管理、第三方数据授权和保留、实时 AI 申报及举报处置。此次未登录或提交 Partner Center，未使用付费服务，未测试真实商店分发。
