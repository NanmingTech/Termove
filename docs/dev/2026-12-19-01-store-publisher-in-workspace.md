# Windows 商店版默认工作区的发布者署名与「关于」一致

- 状态：验收通过
- 日期：2026-12-19
- 上一份：[Windows 商店版送审前补齐](2026-12-18-05-store-submission-gaps.md)
- 涉及：Windows 商店版默认工作区及其中展示的中英文官网内容

## 现在的样子

首次打开商店版，欢迎页和「关于」都显示 Wanying Zhang。按默认选项打开终端后，工作区自动展示官网。英文常见问题写着「Each release from Nanming Tech」，没有区分商店版和官网下载的版本。用户能在[同一窗口](screenshots/2026-12-18-05-accept-windows-faq.png)看到两个发布者。中英文官网本地预览也保留了公司出品的说法。

## 要做什么

让用户在商店版首次进入工作区时能看清该版本由个人开发者 Wanying Zhang 发布。默认展示的内容提到其他发行渠道时，应让用户能区分各自的发布者。

## 不做

- 不要求更换项目名、域名、源码组织或上游署名，不改变官网版的下载渠道。
- 不处理浏览器引擎升级，不部署官网，不登录或提交 Partner Center，不购买证书或使用收费服务。

## 怎样算做好

- 在 Alienware 上用新配置打开 Windows 商店版，保留默认布局进入终端。欢迎页、工作区自动展示的内容和「关于」对商店版的发布者说法一致。
- 分别查看中英文。默认展示的简介、常见问题和页脚，不会让人误以为商店版由 Nanming Tech 发布。涉及官网内容时，在国际站和国内站本地预览核对。
- 官网备用下载和隐私说明照常可用，官网测试及 Mac mini 本地检查通过，安卓、macOS 和 Linux 照常。

---

## 实现说明（实现者填写）

### 改动与试用

商店版首次进入终端时，右下角仍是 Web 面板。默认首页改为随包提供的中英文说明，地址栏显示 `about:blank#termove`。无需联网或等待官网部署，就能看到个人开发者 Wanying Zhang 发布商店版、Microsoft Store 提供更新，南溟科技发布独立的官网版。欢迎页、首页和「关于」共用商店清单的 `PublisherDisplayName`。已有工作区保存的网址、面板固定网址和其他自定首页不做迁移。普通桌面发行版沿用原官网地址。

1. 按[商店单独打包和试装步骤](../../apps/desktop/RELEASES.md#microsoft-store-单独打包)仅签名副本。在没有商店配置的 Windows 用户下，从开始菜单打开 Termove。核对欢迎页署名，保留默认布局和统计关闭，点「打开终端」。查看右下角两种发行渠道的说明，打开应用菜单 → Termove → 关于 Termove，核对发布者和更新渠道。换中文或英文新配置复试。
2. 在地址栏输入网址并回车，可继续使用 Web 面板。首页保留「官网下载」和「隐私政策」链接。点击后访问线上网站。此次没有部署，线上内容仍可能与本地预览不同。
3. 在 `apps/website` 用 Node 22 分别运行 `npm run preview` 和 `npm run preview:domestic`。检查国际站[英文](http://127.0.0.1:4173/)和[中文](http://127.0.0.1:4173/zh)、国内站[英文](http://127.0.0.1:4174/domestic/)和[中文](http://127.0.0.1:4174/domestic/zh)的简介、常见问题、页脚、`#downloads` 和 `#privacy`。两站复用分渠道的署名，来源与许可说明明确指官网版发布页，结构化数据把公司发布者限定于官网版。未改安装器开关、下载渠道、校验值或隐私正文。

### 送审原件

- Mac mini 未签名原件为 `artifacts/msstore-1219/Termove-0.4.1-x64.msix`，**233,857,631 字节**。Alienware 构建后、试装后和 Mac mini 收到的 SHA-256 均为 `20425e14c8ef94981853cbe542a7d19ba7b3375157a5393d2a8f20005056db50`。可在仓库根目录运行 `shasum -a 256 artifacts/msstore-1219/*.msix` 复核。原件和同目录 `verification/` 下的署名局部截图、双站预览截图均由 Git 忽略，未改动此前留存的包。
- Alienware 原生 Windows 11 x64 10.0.26300，在独立临时目录解包 Mac mini 的 `5e20e1fd` 加本次桌面源码和完整 `protocols`，运行 `node scripts/package-store.cjs`，**153.10 秒**。之后仅补正 SVG 的 TypeScript 声明以匹配现有 SVGR 组件加载方式，声明不产生运行代码。未动 Alienware 的仓库工作区。
- Mac mini 核对包内 759 项 CRC、清单模板、组件清单及应用内双语文案。无测试签名、内置更新清单或证书文件。版本 0.4.1，身份 `NanmingTech.Termove`、`CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E`、x64、1.4.1.0、唯一权限 `runFullTrust` 均保留。EXE 与清单显示 Wanying Zhang。

### 逐项验证

| 项目 | 平台、方法与结果 |
|---|---|
| 商店版首次进入 | Alienware 确认没有同身份包和商店配置。仅签名临时副本，私钥不可导出，签完即删。普通用户安装 **2.97 秒**，状态 Ok，开始菜单以 `NanmingTech.Termove_skz2qn3s6sq5e!Termove` 打开 WindowsApps 中的程序。英文空配置和仅设 `app:language=zh` 的新配置均通过。UI Automation 读到两项复选框均为 Off，直接进入终端。欢迎页、右下角首页及「关于」均见 Wanying Zhang，「关于」渠道为 Microsoft Store。两种语言均把公司署名限定于官网版。 |
| Web 面板 | 英文配置退出再开仍显示本地首页。用地址栏打开只监听本机的临时 HTTP 测试页，读到测试正文，返回本地首页后重新读到商店发布者。 |
| 官网版保护与现场还原 | 备份官网版数据、设置、Electron 配置、持久会话、更新缓存和升级备份，用时 **26.80 秒**。跳过 1 个运行时套接字。试装及认证后两次比对相对路径和 SHA-256，分别 **4.55、4.38 秒**。3,385 个普通文件全部一致，无新增、缺失或改动，无需覆盖。未启动或重装官网版。已核对试装包、菜单项、临时信任及私钥、手动启动的交互桌面任务、商店配置、认证日志、临时备份、SDK 和构建目录无残留。 |
| 官网 | Mac mini，`npm test` **36/36 通过**，墙钟 **0.80 秒**。在临时副本运行两站预览脚本，无头 Chrome 对四页分别检查 320、390、1024、1440 像素，**16 组通过，12.99 秒**。简介、FAQ 和页脚均区分发布者。每页有八段隐私说明、Windows EXE 和 MSI 链接及两个校验值，无横向溢出。 |
| 桌面专项 | Mac mini，在 `apps/desktop` 运行 `go test -count=1 ./pkg/wcore`，包测试 **0.803 秒**通过。运行 `npm test -- --run frontend/app/view/webview/webview.test.tsx microsoft-store.test.ts`，**11 项通过，1.94 秒**。覆盖初始 Web 面板、默认与自定首页、双语发布者、下载和隐私链接、商店配置隔离及更新渠道。 |

### macOS 与 Linux 试用

两端用本轮开发构建的前端、Electron 41.1.0、各自本机构建的后端、已有 0.4.1 对应平台 wsh 和独立空配置。检查实际界面控件和 Web 面板地址。均看到普通版欢迎页 Nanming Tech、两项复选框未选中。点击打开终端后出现终端组件，Web 面板仍为 `https://termove.nanmingtech.com/`，未显示商店版文案，退出码均为 0。未制作这两端的发行包。

- Mac mini ARM64 临时源码副本运行 `task build:server:quickdev`，**11.33 秒**。第一次试用脚本在 Electron 就绪前等待窗口导致超时。修正临时脚本的等待顺序后，用另一份空配置复试，启动、检查和退出共 **4.36 秒**。
- Mac mini 本机 Ubuntu 22.04.5 x86_64 虚拟机运行 `task build:server:linux`，**81.18 秒**。用 Xvfb 启动、检查和退出共 **28.01 秒**。

### Mac mini 本地检查

2026-12-19 在仓库根目录单套运行 `python3 scripts/local-checks.py`，**20 项全部通过，退出码 0，总耗时 20 分 24 秒**。以下为脚本取整耗时。安卓测试期间修正了上文所述的 SVG 类型声明，随后本轮桌面测试、类型检查及构建均使用最终源码。官网、桌面专项、试装和认证另计。

| 检查项 | 结果 | 耗时 |
|---|---|---|
| Android 运行时输入 | 9 项通过 | 0 秒（取整） |
| 桌面共享会话 Go 测试 | 通过 | 6 秒 |
| Android API 35 临时模拟器 | 启动成功，结束后清理 | 未单独计时 |
| 国际版运行时、构建、单测、lint | 均通过 | 依次 24、23、5、21 秒 |
| 国际版设备测试，允许、拒绝通知 | 每组 91 项通过、14 项按条件跳过、0 失败 | 252、243 秒 |
| 国内版运行时、构建、单测、lint | 均通过 | 依次 11、12、7、22 秒 |
| 国内版设备测试，允许、拒绝通知 | 每组 91 项通过、18 项按条件跳过、0 失败 | 228、224 秒 |
| 桌面 Vitest | 322 项通过，3 项外部 SSH/SFTP 测试跳过 | 9 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 11、84 秒 |
| 远程运维、跨设备文件面板渲染 | 3 个、5 个场景均通过 | 6、6 秒 |

### 认证结果和遗留问题

Alienware 从[微软 SDK](https://learn.microsoft.com/windows/apps/windows-sdk/downloads) 临时解包 x64 WACK 10.0.26100.9457。首次启动缺少 AppxPackaging，补解包同一镜像的 x64 OneCoreUAP 组件后，在仅含系统和 SDK 目录的进程搜索路径下对签名副本复测。未安装或注册系统组件。[24 项明细及摘要](../microsoft-store/wack.md)与上轮测试结果一致。用时 **107.76 秒**，退出码 0，`PARTIAL_RUN=FALSE`，**总评 WARNING**。

- 21 项通过。可选 88 失败，83 条启动进程 API 和命令名称消息，S 模式仍有风险。可选 63 失败，无具体文件消息。必检 92 为 DPI 警告，2 条消息。63 和 92 日志均有 COM 未注册 `0x80040154`。独立核对 PE 头为 14 个 x64 和 1 个供远端使用的 Windows ARM64 wsh。仍需完整 WACK 环境复核架构和 DPI。
- 未登录或提交 Partner Center，未部署官网，未购买证书或使用收费服务。提交前需确认产品身份页的显示名、包名和 CN，并在获准部署后核对公开隐私说明。既有浏览器引擎风险、Windows 10、混合缩放和真实商店分发未在本次解决或验证。

## 验收记录（验收者填写）

### 2026-12-19 · 验收通过

三条均做到。商店版在中英文默认工作区均明确署名 Wanying Zhang，官网版的发布者另行标明。

**做到，第 1 条。** 在 Alienware 的 Windows 11 x64 10.0.26300 上，以普通用户安装临时签名副本，耗时 3.04 秒，状态 Ok。从开始菜单 `NanmingTech.Termove_skz2qn3s6sq5e!Termove` 启动，核实进程来自 WindowsApps。英文使用空配置，中文另起新配置，只设 `app:language=zh`。两次均以 UI Automation 读到简化布局、使用统计两个复选框为 Off，直接点「打开终端」，未输入网址。

| 语言 | 欢迎页 | 默认工作区右下角 Web 面板 | 应用菜单 → Termove → 关于 |
|---|---|---|---|
| 英文 | [商店版由 Wanying Zhang 发布，统计 Disabled](screenshots/2026-12-19-01-accept-windows-en-start.png) | [个人开发者 Wanying Zhang 发布此版，Nanming Tech 发布单独的官网版](screenshots/2026-12-19-01-accept-windows-en-home.png) | [Published by Wanying Zhang，0.4.1，Microsoft Store](screenshots/2026-12-19-01-accept-windows-en-about.png) |
| 中文 | [商店版由 Wanying Zhang 发布，统计已关闭](screenshots/2026-12-19-01-accept-windows-zh-start.png) | [个人开发者 Wanying Zhang 发布此版，南溟科技发布官网版](screenshots/2026-12-19-01-accept-windows-zh-home.png) | [发布者为 Wanying Zhang，0.4.1，Microsoft Store](screenshots/2026-12-19-01-accept-windows-zh-about.png) |

两种语言都自动打开 `about:blank#termove`，显示 Microsoft Store 提供更新。中文退出再开仍显示同样的说明，读到两个链接的目标分别为官网中文页的 `#downloads` 和 `#privacy`。上次默认打开官网后出现的未区分渠道的公司署名未再出现。

**做到，第 2 条。** 在临时副本运行国际站和国内站预览，用无头 Chrome 逐页核对。简介、常见问题第一问和页脚均把商店版归于个人开发者 Wanying Zhang，把官网版归于南溟科技（Nanming Tech）。源码与许可一问明确指官网版发布页。四页在 320、390、1024、1440 像素下共 16 组通过，无横向溢出，耗时 6.10 秒。两个站同语言的简介截图逐字节一致，下表共用该截图。

| 本地预览 | 简介 | 常见问题 | 页脚 | 隐私说明 |
|---|---|---|---|---|
| 国际站 · 英文 | [简介](screenshots/2026-12-19-01-accept-web-intl-en-intro.png) | [问答](screenshots/2026-12-19-01-accept-web-intl-en-faq.png) | [页脚](screenshots/2026-12-19-01-accept-web-intl-en-footer.png) | [隐私](screenshots/2026-12-19-01-accept-web-intl-en-privacy.png) |
| 国际站 · 中文 | [简介](screenshots/2026-12-19-01-accept-web-intl-zh-intro.png) | [问答](screenshots/2026-12-19-01-accept-web-intl-zh-faq.png) | [页脚](screenshots/2026-12-19-01-accept-web-intl-zh-footer.png) | [隐私](screenshots/2026-12-19-01-accept-web-intl-zh-privacy.png) |
| 国内站 · 英文 | [简介](screenshots/2026-12-19-01-accept-web-intl-en-intro.png) | [问答](screenshots/2026-12-19-01-accept-web-cn-en-faq.png) | [页脚](screenshots/2026-12-19-01-accept-web-cn-en-footer.png) | [隐私](screenshots/2026-12-19-01-accept-web-cn-en-privacy.png) |
| 国内站 · 中文 | [简介](screenshots/2026-12-19-01-accept-web-intl-zh-intro.png) | [问答](screenshots/2026-12-19-01-accept-web-cn-zh-faq.png) | [页脚](screenshots/2026-12-19-01-accept-web-cn-zh-footer.png) | [隐私](screenshots/2026-12-19-01-accept-web-cn-zh-privacy.png) |

**做到，第 3 条及上一份回归项。**

- **送审原件与显示名。** `artifacts/msstore-1219/Termove-0.4.1-x64.msix` 为 233,857,631 字节。Mac mini 试装前后、Alienware 收到和卸载后原件的 SHA-256 均为 `20425e14c8ef94981853cbe542a7d19ba7b3375157a5393d2a8f20005056db50`，与实现说明一致。759 项 CRC 全部通过，无签名、证书或内置更新清单。清单与上一份留存原件逐字节一致，保留 `NanmingTech.Termove`、`CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E`、x64、1.4.1.0、英中两种语言和唯一权限 `runFullTrust`。安装清单、EXE 公司名与版权、[双语商店材料](../microsoft-store/README.md)和[审核备注](../microsoft-store/review.md)均署名 Wanying Zhang。
- **官网版数据与现场。** 试装前未见同身份包或商店配置。首次备份遇到长路径，改用 Node 跳过已确认的运行时套接字 `termove.sock`，完整备份并核对官网版数据、设置、Electron 配置、会话、更新缓存和升级备份，耗时 25.61 秒。首次签名工具报缺少函数，换用系统组件后在新副本签名成功。两次临时私钥均已删除。卸载后按相对路径和 SHA-256 复核 3,385 个普通文件，耗时 4.65 秒，全部一致，无需覆盖恢复。已核对试装包、菜单项、临时证书、交互任务、测试配置和临时目录无残留。未操作官网版或 Alienware 仓库。
- **官网备用下载与隐私。** 在 `apps/website` 用 Node 22.23.0 跑 `npm test`，36/36 通过，计时 0.981 秒。四页均有 EXE、MSI 和对应的两个 SHA-256，向本地预览发送的 8 个 HEAD 请求均返回 302，指向 GitHub 公开发行页对应的 0.4.1 文件。隐私锚点正常，八段正文同语言跨站一致，覆盖历史与清理、凭据、AI、SSH/SFTP、中继及撤权、首次打开、自愿统计和反馈。只核对本地预览和跳转目标，未部署或重新下载安装包。
- **统计与普通版。** Mac mini 在临时源码副本运行 `go test -count=1 -v ./pkg/telemetry ./pkg/wcore`，分别 1.144、1.300 秒通过。拦截请求的测试确认发布模式默认和拒绝均为 0 次，主动同意为 2 次，开发模式均为 0 次。普通版使用与本轮本地检查构建逐文件一致的开发前端、独立配置、Electron 41.1.0 和各自平台的后端，未制作发行包。
- **[macOS ARM64](screenshots/2026-12-19-01-accept-macos.png)。** 初次临时副本漏拷 db，补齐后后端构建 12.34 秒。首次试用完成后停在退出确认框，已结束该临时进程。用新空配置和免退出确认参数从命令行复试，5.67 秒正常退出。Electron 截图和控件显示 Nanming Tech、两项未勾选。打开终端后有终端组件，Web 面板仍指向 `https://termove.nanmingtech.com/`，无商店署名。
- **[Linux x86_64](screenshots/2026-12-19-01-accept-linux.png)。** Mac mini 本地 Ubuntu 22.04.5 虚拟机中构建后端 111.36 秒。用 Xvfb 和 Electron 从命令行试用 41.55 秒，退出码 0。空配置欢迎页显示 Nanming Tech，两个复选框均未勾选，统计为 Disabled。点击打开终端后检测到终端组件，Web 面板仍为 `https://termove.nanmingtech.com/`，无商店署名。

#### Mac mini 独立本地检查

**做到。** 2026-12-19 在仓库根目录单套运行 `python3 scripts/local-checks.py`，20 项通过，退出码 0，总耗时 **21 分 43 秒**。下表为脚本取整耗时。官网、专项和各平台试用另计。

| 检查项 | 独立结果 | 耗时 |
|---|---|---|
| Android 运行时输入、API 35 ARM64 临时模拟器 | 9 项通过，模拟器启动并清理 | 输入 0 秒，模拟器未单独计时 |
| 国际版运行时、构建、单测、lint | 均通过 | 依次 24、20、5、20 秒 |
| 国际版设备测试，允许、拒绝通知 | 每组 91 项通过、14 项跳过、0 失败 | 249、238 秒 |
| 国内版运行时、构建、单测、lint | 均通过 | 依次 13、17、7、26 秒 |
| 国内版设备测试，允许、拒绝通知 | 每组 91 项通过、18 项跳过、0 失败 | 280、239 秒 |
| 桌面共享会话 Go 测试 | 通过 | 6 秒 |
| 桌面 Vitest | 322 项通过、3 项跳过 | 9 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 11、98 秒 |
| 桌面远程运维、跨设备文件面板渲染 | 3 个、5 个场景通过 | 5、6 秒 |

#### 送审前还要做的事

1. **需要用户看。** 待改名审核完成，在 Partner Center 产品身份页核准 Wanying Zhang、包名和 CN，确认个人账号与实际发布身份相符。获准部署后，复核公开中英文官网的署名和八段隐私说明。
2. 按[既有 WACK 记录](../microsoft-store/wack.md)另行处理 88 的 S 模式限制、63 的架构检查和 92 的 DPI 警告，并复核浏览器引擎版本。**需要用户看** Windows 10 最低版本及多屏混合缩放。按约定，这些风险不参与本次署名判定，未复跑 WACK。
3. 送审前确认市场、分级、共享内容管理、第三方数据及实时 AI 申报和举报安排。若更换原件，重新核验摘要、试装和认证。本次未登录或提交 Partner Center，未部署官网、购买证书或使用收费服务，未验证真实商店分发。
