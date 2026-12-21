# Windows 版上架 Microsoft Store，装的时候不再弹 SmartScreen 拦截

- 状态：已实现（阶段二）
- 日期：2026-12-18
- 上一份：[Termove 0.4.1 发行：macOS 包签名并通过 Apple 公证](2026-12-17-01-release-0-4-1.md)
- 涉及：桌面端 Windows、官网；macOS、Linux、安卓、iOS 照常能用

## 现在的样子

官网下载的 Windows EXE 和 MSI 没有签名。用户双击安装时，Windows 弹出蓝色的「Windows 已保护你的电脑」（Microsoft Defender SmartScreen），要点「更多信息」再点「仍要运行」才能装，很多人会在这里放弃。买代码签名证书要花钱，用户决定先走免费的路：Microsoft Store 对提交的 MSIX 包免费签名，从商店安装不会有这个拦截。

2026-12-18 已开好 Microsoft Store 开发者账号（个人账号，发布者显示名 NanmingTech），并保留了应用名 Termove。商店给的身份信息（不是密钥，可以写进仓库）：

| 项目 | 值 |
|---|---|
| Package/Identity/Name | `NanmingTech.Termove` |
| Package/Identity/Publisher | `CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E` |
| Package/Properties/PublisherDisplayName | `NanmingTech` |
| Store ID | `9NNKQWKQX5Z7` |
| 商店链接 | https://apps.microsoft.com/detail/9NNKQWKQX5Z7 |

应用名保留 3 个月，2027-03-18 前要提交，否则名字会被释放。

## 要做什么

让 Windows 用户能从 Microsoft Store 安装 Termove，装和打开都没有安全拦截，之后由商店自动更新。分两个阶段，做完一个阶段停下来等验收。

### 阶段一：商店版安装包和提交材料

- 做出商店用的 Windows 安装包，带上上面的身份信息，版本号和桌面端其他包一致。
- 商店版的功能和官网版一样：本机终端、各种 Shell、持久会话、跨设备接续、文件、Git、AI 会话都能用。
- 商店版由商店负责更新，不再弹 Termove 自己的更新提示，也不自己下载新版本。
- 同一台电脑上装过官网版的用户再装商店版，两个版本不会互相弄坏数据；用户清楚自己的工作区和设置在哪个版本里，需要时有说明告诉他怎么把原来的用起来。
- 准备好提交商店需要的材料（中英文）：简短介绍、详细描述、功能要点、截图、图标、分类、隐私政策链接、年龄分级问卷的答案、审核说明（比如为什么需要完整的电脑访问权限：它是终端，要运行用户自己的 Shell 和程序），以及这次商店审核要用的说明。凡是 Microsoft 的商店政策要求的，都对照检查一遍。
- 官网的 Windows 下载区：EXE、MSI 继续可以下载，旁边加上签名状态说明（这两个文件没有代码签名，安装时会弹 SmartScreen，以及怎么手动允许运行），并给出每个文件的校验信息（SHA-256），用户能照着核对下载的文件没有被改过。
- 商店审核通过前，官网上不出现打不开的商店链接；审核通过后，能很快把官网 Windows 的默认下载按钮换成商店的网页安装器（见阶段二），不用再改 App。

### 阶段二：提交商店

- 用户已经登录 Partner Center（账号 dev@nanmingtech.com），由验收或提交的人在用户的浏览器里填写商店页面并提交审核；登录、验证码、同意协议这类操作由用户本人完成。
- 审核通过后，官网 Windows 的默认下载按钮改成下载 Microsoft 为 Termove 生成的网页安装器（Microsoft Store Web Installer）：用户在官网点一下就下载，双击直接安装并打开 Termove，不用先进商店页面。旁边留一个打开商店页面的链接。EXE、MSI 留作备用下载，签名状态说明和校验信息照旧。

## 不做

- 不买代码签名证书，不给官网的 EXE、MSI 签名。
- 不改 Termove 的功能，不改 macOS、Linux、安卓、iOS。
- 不做商店内购或付费。
- 不开通任何收费服务；凡可能收费的地方，先停下来问用户。

## 怎样算做好

### 阶段一

- 在 Alienware（Windows）上装商店版安装包（提交前用本地测试方式安装）：开始菜单里有 Termove，打开不弹任何安全拦截以外的错误；本机 Shell、持久会话、文件、Git 正常；退出重开数据还在。
- 商店版不弹 Termove 自己的更新提示；官网版的自动更新照常。
- 同一台电脑上官网版和商店版先后安装、来回打开，两个版本的数据都完好。
- Microsoft 的应用认证检查工具对商店版安装包检查通过（或列出不通过的项和原因）。
- 提交材料齐全，中英文都有，逐项对照商店政策；隐私政策链接能打开。
- 官网 Windows 下载区：EXE、MSI 可下载，旁边有签名状态说明和手动允许运行的步骤，以及每个文件的 SHA-256，和实际发布的文件一致；商店上线前页面上没有打不开的商店链接；官网测试全部通过。
- macOS、Linux、安卓照常能用（本地检查全部通过）。

### 阶段二

- 商店审核通过，用户在 Windows 上从商店安装 Termove，打开时没有 SmartScreen 拦截（需要用户在电脑上看）。
- 在一台没装过 Termove 的 Windows 上，从官网点默认下载按钮，拿到 Microsoft 的网页安装器，双击能装好并打开 Termove，整个过程没有 SmartScreen 拦截（需要用户在电脑上看）。
- 官网的商店页面链接能打开；EXE、MSI 备用下载、签名状态说明和校验信息仍在。
- 仓库、日志和提交里没有账号密码、令牌或任何密钥。

---

## 实现说明（实现者填写）

### 阶段二 · 2026-12-21

- Microsoft Store 首次提交已上架，应用版本为 0.4.1，包版本为 1.4.1.0。按用户最终确认的方案，两个站点的中英文 Windows 下载区只显示微软安装器和当前商店版本。独立 EXE 和 MSI 可通过「版本发布说明」获取，原下载地址仍然有效。
- 打开[官网下载区](https://termove.nanmingtech.com/zh#downloads)，点击「下载 Windows 安装包」即可下载微软签名的 `Termove Installer.exe`。运行时需要联网。商店版与独立版使用不同的工作区和设置。
- Mac mini 官网检查 40 项通过。Alienware 已核对安装器的 Microsoft Corporation 签名。尚未在未装过 Termove 的 Windows 电脑上验证完整安装和 SmartScreen 提示。商店更新上架后单独更新 `apps/website/src/downloads.mjs` 中的 `windowsStore.version`。

### 阶段一 · 2026-12-18

**构建与试用**

- 在 Alienware 原生 Windows 11 x64（10.0.26300）上，将 `dbc8901b` 的桌面端和协议源码加本次运行时及打包改动放进独立临时目录。未混入验收中的 iOS 和文件工具栏改动。按[打包说明](../../apps/desktop/RELEASES.md#microsoft-store-单独打包)从 `apps/desktop` 执行 `node scripts/package-store.cjs`，复用生产前端、Go 后端、各架构 wsh 和第三方声明，用 MakeAppx 生成独立 x64 MSIX。官网发行清单不变。
- Mac mini 留存未签名原件 `artifacts/msstore-1218/Termove-0.4.1-x64.msix`，232,910,054 字节，未进 Git。两端 SHA-256 均为 `ac0238813389c12ea3364fd3be1e29fbb7d298ebd6307981576646f44b69851b`。解包核对 759 个条目 CRC、身份、图标、语言、权限和随包程序，无测试签名或 `app-update.yml`。
- 应用、后端和文件名保留 0.4.1。[微软规则](https://learn.microsoft.com/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix)不允许包版本首段为 0，第四段留给商店。仅 Identity.Version 对主版本加一，故为 1.4.1.0。后续 1.0.0 将映射为 2.0.0.0，保持升级顺序。
- 安装测试签名副本后，从开始菜单启动 Termove，选择「打开终端」。试 `echo Termove-Windows-OK`，打开项目目录，在文件面板预览 README，Git 面板暂存并查看差异。通过「主机与持久会话」在本机创建会话，退出再打开后预览和接管。点击「关于」查看更新渠道和数据位置。详见[共存与沿用原配置](../microsoft-store/README.md#两版共存--using-both-editions)。
- 商店版依据 Electron 的 MSIX 身份跳过旧版迁移和内置更新，隐藏检查更新入口。在 `%USERPROFILE%\.termove-store` 分开保存工作区、配置、Electron 状态及后端缓存。两版共享用户指定的原始文件和同一 Windows 账号的持久会话。

**Windows 实测**

| 项目 | 结果 |
|---|---|
| 打包与试装 | 首次传输漏了共享 Git 样式，116 秒后构建失败，补齐 protocols 后完整重打 98 秒成功。仅给副本临时本机签名，私钥不可导出且签后立即删除。SSH 非交互安装被拒，转到用户桌面以普通权限安装 3 秒成功。开始菜单有 Termove，包状态 Ok，按应用 ID 启动，窗口响应正常。正式商店下载和 SmartScreen 体验属于阶段二。 |
| Shell、文件、Git | PowerShell 写入回执，运行 Node 示例。Files 切盘、打开项目和 Markdown 成功。Git 识别 6 个未跟踪文件，暂存 README 后面板和命令行均显示新增 15 行，差异可读。未提交示例。 |
| 持久会话 | 从已安装的商店版用 wsh 创建独立会话，商店版退出再启动期间保持运行，接管后写出的回执在主机历史中可见，随后正常结束。会话面板可列出该任务。未使用外部主机、手机或付费 AI 账号做端到端试用。 |
| 更新及共存 | 官网 0.4.1 → 商店 → 官网 → 商店，在桌面会话 1 各开两次，约 8 分钟，含示例操作和截图。两边数据库完整，客户端、工作区和标签 ID 分别保留。商店版返回 Microsoft Store，更新器未启动，官网版检查 latest 并返回 up-to-date。未发现默认安装程序、开始菜单项或卸载记录，使用已核对摘要的官网发行 ZIP 及独立测试配置，未验证 EXE 安装登记共存。 |
| 还原 | 先备份官网数据、Electron 配置、设置、会话和更新缓存。结束测试会话后，两次比对原有 342 个普通文件，数量与 SHA-256 全部一致，无需覆盖恢复。运行时套接字未复制或改动。已移除本次 MSIX、测试信任、临时启动任务、演示目录、测试配置和构建目录，未修改 Alienware 仓库、原安装或其数据。 |
| WACK | 10.0.26100.9457 通过包路径完成检查，用时 101 秒，总评 WARNING。21 项通过。可选项 88 因启动进程 API 和命令名命中而失败。可选项 63 失败及必检项 92 警告都出现临时 SDK 的 COM 类未注册异常。另核对到一个远端 ARM64 wsh 和主程序 DPI 声明。未在系统注册组件。[24 项结果和原因](../microsoft-store/wack.md) |
| 提交材料 | [中英文商店页](../microsoft-store/README.md)、每语言 4 张实机截图、300 × 300 图标、[IARC 答案、审核说明和逐项政策核对](../microsoft-store/review.md)已备。中英文隐私链接均 HTTP 200 且含隐私正文。提交前需复核个人账号与企业名称、Web 面板 Chromium 版本、隐私披露及实时 AI 举报处置。未登录或提交 Partner Center，未购买证书或使用收费服务。 |

**官网准备**

在 iOS 改动 `a214a190` 提交且确认官网工作区干净后，给国际站、国内站的中英文 Windows 卡片补了 MSI 和对应的下载跳转。主按钮仍是 EXE。两个文件都标明无代码签名，提示 SmartScreen 的「更多信息 → 仍要运行」和允许前的核对条件。按完整文件名匹配摘要，换版缺少任一摘要时构建报错。没有部署官网。

试用时在 `apps/website` 运行 `npm run preview`，打开 [中文预览](http://127.0.0.1:4173/zh#downloads) 或 [英文预览](http://127.0.0.1:4173/#downloads)。国内站用 `npm run preview:domestic`，打开 [国内站中文预览](http://127.0.0.1:4174/domestic/zh#downloads)。在 Windows 卡片下载所选文件，展开「用 SHA-256 校验下载的文件」，在下载目录的 PowerShell 中复制运行对应命令。Hash 与所列值逐位一致且来源可信才继续安装。

按 `5e46ace9` 的阶段一要求核对了 [v0.4.1 实际发行文件](https://github.com/NanmingTech/Termove-Releases/releases/tag/v0.4.1)。分别匿名下载并计算 SHA-256，与 GitHub API、Mac mini 的本地发行包和 bundle.json 四方一致。校验值仅适用于对应文件。审核前不显示商店入口，审核通过后主按钮下载微软生成的网页安装器，旁边另放商店详情链接。[切换核对清单](../microsoft-store/README.md#官网切换清单--website-activation-checklist)

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| Termove-win32-x64-0.4.1.exe | 162339754 | `c8abe61bc6cd6843d81d76692c85e912203608b151c5f19c63ffe76b36cab2a9` |
| Termove-win32-x64-0.4.1.msi | 179239782 | `7398d39195361687e3b54db1992c663a5426686136f48083d77168be7ced1c76` |

**Mac mini 本地检查**

- 商店专项 Vitest 4 项通过，1.25 秒。另运行 `go test -count=1 ./pkg/wavebase` 可编译，该包没有单元测试。
- 官网 Node 22.23.0，`npm test` 34/34 通过，1.43 秒（含两站构建、下载 GET 跳转与计数、启用前后模拟及误填详情页拒绝）。另对带来源参数的预览页验证 16 次 HEAD 跳转，目标均正确。`apps/website/src/render.mjs` 的 `storeInstallerUrl` 保持 `null`，真实直链须在获批后按清单验证。
- 本地无头 Chrome 首轮发现模拟启用后英文商店按钮在 1024 像素下溢出，缩短文案后复测 4.61 秒通过。两站 × 中英文 × 审核前与模拟启用 × 320、390、768、1024、1440 像素 × 校验区收起与展开，共 80 种组合。主按钮、宽度及两条完整摘要均符合预期。
- 等待其他检查释放锁后，在 Mac mini 仓库根目录独立运行 `python3 scripts/local-checks.py`。20 项全部通过，退出码 0，总耗时 **28 分 17 秒**，不含排队时间。桌面端检查使用当时的共享检出，Windows 打包源码范围见上。脚本未覆盖 Linux、iOS 实机。

| 检查 | 结果 | 耗时 |
|---|---|---|
| Android 运行时输入 | 通过，9 项 | 0 秒（脚本取整） |
| 桌面共享会话 Go 测试 | 通过 | 5 秒 |
| Android API 35 临时模拟器 | 通过 | 未单独计时 |
| 国际版运行时、构建、单元测试、lint | 均通过 | 依次 24、19、6、24 秒 |
| 国际版设备测试，允许、拒绝通知 | 均通过，每组 91 项通过、14 项按条件跳过 | 248、259 秒 |
| 国内版运行时、构建、单元测试、lint | 均通过 | 依次 28、49、14、71 秒 |
| 国内版设备测试，允许、拒绝通知 | 均通过，每组 91 项通过、18 项按条件跳过 | 537、264 秒 |
| 桌面 Vitest | 通过，319 项通过，3 项外部 SSH／SFTP 测试跳过 | 10 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 11、87 秒 |
| 桌面远程运维面板、跨设备文件面板渲染 | 均通过，分别 3、5 个场景 | 5、6 秒 |

## 验收记录（验收者填写）

### 阶段一 · 2026-12-18 · 验收不通过

**未通过的是提交材料的政策核对。** 个人账号与当前企业署名冲突，Windows Web 面板的浏览器引擎超出政策版本范围，隐私页缺少面向桌面端的数据披露。中英文素材和完整信任权限说明已备齐。WACK 异常已复现并单独判断，不把工具警告等同于微软拒审。[后续需求](2026-12-18-05-store-submission-gaps.md)

#### Windows 实机

在 Alienware（Windows 11 x64，10.0.26300）验收留存的未签名 `Termove-0.4.1-x64.msix`。Mac mini 和 Windows 上的 SHA-256 均为 `ac0238813389c12ea3364fd3be1e29fbb7d298ebd6307981576646f44b69851b`。759 个条目通过 CRC 校验。清单与模板代入版本后的内容一致，名称、发布者、显示名和语言与需求相符。应用显示 0.4.1，商店身份为 1.4.1.0，符合[包版本首段非零、末段保留给商店的规定](https://learn.microsoft.com/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix)。仅给副本临时签名。

| 验收项 | 结果和证据 |
|---|---|
| 安装、开始菜单和启动 | **做到**。普通用户安装后包状态为 Ok。开始菜单同时列出官网版和商店版两个 Termove，通过后者的应用 ID 打开，进程来自 WindowsApps，窗口响应正常，未见报错。[首次打开](screenshots/2026-12-18-03-accept-first.png) |
| 本机 Shell、Files、Git | **做到**。在商店版 PowerShell 创建独立示例目录和 Git 仓库，运行 `cmd /c ver`、写文件并从系统读回 `Store-Shell-OK`。在 Files 打开目录、双击 README 预览，在 Git 面板暂存两个文件并点看新增行。系统 Git 的暂存区与面板一致，未提交示例。[文件与暂存](screenshots/2026-12-18-03-accept-files.png) · [差异和回执](screenshots/2026-12-18-03-accept-verify.png) |
| 持久会话、退出重开 | **做到**。在「主机与持久会话」连接本机并新建会话，设置变量为 7123。退出商店版，宿主仍在，官网版能看到该会话。重开商店版后七个原面板、README 和暂存区仍在，预览历史、确认接管，用原变量加一写出 7124，宿主进程未换。最后输入 `exit`。[重开](screenshots/2026-12-18-03-accept-reopen.png) · [预览](screenshots/2026-12-18-03-accept-preview.png) |
| 更新 | **做到**。商店版三次启动均记录由 Microsoft Store 管理更新，内置更新状态为空，无更新提示或检查记录，包中也无 `app-update.yml`。[关于](screenshots/2026-12-18-03-accept-about.png)显示渠道和独立数据位置。官网版两次均自动检查 latest，返回已是最新版。公开 latest.yml 指向 0.4.1 EXE，发行页有对应 blockmap。没有新版本可做升级实装。 |
| 官网版与商店版共存 | **做到**。试装前找到官网版数据，未找到已登记的安装、开始菜单入口或默认安装目录。先备份，再将正式 0.4.1 EXE 安装到临时目录，核实卸载登记，随后安装 MSIX。按官网 → 商店 → 官网 → 商店轮流打开。官网版用独立测试配置，原用户库不直接打开。两版各自前后两份数据库的完整性检查均为 ok，客户端、工作区、窗口、标签及原面板 ID 均保留，两版 ID 无交集。[官网版两个标签和同一会话](screenshots/2026-12-18-03-accept-webreopen.png) |
| Microsoft 应用认证检查 | **做到（按列出异常和原因这一验收条件）**。独立复跑结果为 WARNING，详见下文。 |

**还原做到**。备份官网版数据、Electron 配置、偏好、持久会话目录及更新缓存，跳过一个运行时套接字。测试私钥不可导出，签名后即删除。等测试宿主自然退出，卸载临时安装的两个版本，核对开始菜单、安装登记、证书信任和私钥均无残留。清理本次配置和空锁文件后，三次核对原有 342 个普通文件，文件名、数量、SHA-256 均一致，无需覆盖恢复。已清理临时目录、备份、日志和桌面启动任务，未动 Alienware 仓库。

#### WACK 复核

使用微软 [Windows SDK 10.0.26100.9457](https://learn.microsoft.com/windows/apps/windows-sdk/downloads) 的 x64 WACK，按签名副本路径跑全套。前三次分别耗时 82.88、103.22、97.94 秒，因混用工具架构、搜索路径和 SDK 引用文件缺失报 FAIL。改用独立的 x64 工具和短路径完整解包 SDK 元数据，未修改被测包或注册系统组件。最终 **108.67 秒，24 项中 21 项通过、2 项可选失败、1 项必检警告**，非部分运行。逐项与[实现者清单](../microsoft-store/wack.md)核对。验收 XML 的 SHA-256 为 `52d68400797c3db0a335867bcd84f6a03bd1eda67310020e62cd34b8d3464219`，完整报告含机器信息，不入库。

| 项目 | 独立核对及审核影响 |
|---|---|
| 88 Blocked executables | **属实**。可选失败，83 条。Termove.exe、watcher.node 引用了 CreateProcessW，另有命令名字符串命中。启动用户指定的 Shell 是真实功能，字符串命中不能证明每个程序都被执行。微软将此检查用于 Windows S 模式兼容性，可选结果本身不决定准入。需说明命令处理器依赖及使用限制。 |
| 63 Platform appropriate files | **异常属实，有实质风险**。本机 XML 标记可选失败、0 条文件消息，日志识别 x64 后出现 COM 类未注册 0x80040154。独立读取 PE 头，14 个 x64，另有一个供远端使用的 `wsh-0.4.1-windows.arm64.exe`。无法据此认定它触发本次异常，但[微软 Desktop Bridge 测试说明](https://learn.microsoft.com/windows/uwp/debug-test-perf/windows-desktop-bridge-app-tests)将架构检查列入必检，并明确 x64 包含 Arm 二进制会失败。不能仅凭本地「可选」排除阻断。 |
| 92 DPIAwarenessValidation | **警告属实，未证实窗口缺少 DPI 感知**。必检警告 2 条。日志记录 Termove.exe 调用 SetProcessDpiAwarenessContext，随后同类 COM 异常。主程序清单为 `true/pm`，实际窗口查询返回 2（按显示器感知）。此轮没有必检 FAIL，仍需完整安装的认证环境复核 63、92，混合缩放显示器表现需要用户在电脑上看。 |

#### 提交材料和政策

**没做到**。按 [Microsoft Store 政策 7.20](https://learn.microsoft.com/windows/apps/publish/store-policies)、[商店字段](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info)和[图片规格](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/screenshots-and-images)核对[双语商店页](../microsoft-store/README.md)及[审核备注](../microsoft-store/review.md)。以下为送审准备判断，未进入 Partner Center。

| 条款 | 核对结果 |
|---|---|
| 10.1、10.7 准确性和本地化 | **做到**。中英各有简介、详述、6 项功能、7 组搜索词、更新说明、4 张实机截图和图注。分类开发人员工具，写明 x64、输入设备、Git、远程与可选 AI 依赖。逐图核对为 1600 × 900 或 2240 × 1260 PNG，另有共用 300 × 300 图标。 |
| 10.2.1 网页浏览 | **没做到**。实机 Web 面板能打开网页，商店包运行时为 Chromium 146.0.7680.166，与 [Electron 41.1.0 记录](https://releases.electronjs.org/release/v41.1.0)一致。按[Google 官方 Windows 稳定版投放记录](https://versionhistory.googleapis.com/v1/chrome/platforms/win/channels/stable/versions/all/releases?pageSize=100)，验收日已到 159，落后 13 个主版本，超出微软允许的两代。没有依据认定终端内的网页浏览可豁免。 |
| 10.2.2–10.2.9 安全、安装和卸载 | Shell、脚本和远端辅助程序符合已描述功能。未见暗装其他软件、驱动、服务、挖矿或强改系统设置。两版共存说明含卸载和保留数据处理。提交对象是 MSIX，官网未签名 EXE/MSI 不作为 10.2.9 的送审安装器。 |
| 10.3、10.4 可测试性和可用性 | 双语审核步骤可在本机无账号完成，实测覆盖 Windows 11。最低 Windows 10 19041 需要用户在相应电脑上看。 |
| 10.5 个人信息 | **链接做到，披露没做到**。[中文](https://termove.nanmingtech.com/zh#privacy)和[英文](https://termove.nanmingtech.com/#privacy)均为 HTTP 200，有正确隐私锚点和正文。覆盖首次计数、使用统计、Cloudflare、网站访问及反馈。没有讲清本地命令记录和凭据如何存储、保护，用户主动发给 AI、SSH 主机或中继的数据、接收方和访问控制。首次打开时可选统计已勾选，英文页称 opt-in，需使披露与实际选择一致，并复核涉及个人信息对外共享时的明确授权。 |
| 10.6 权限 | **做到**。唯一声明的权限为 [runFullTrust](https://learn.microsoft.com/windows/apps/package-and-deploy/app-capability-declarations)。中英都说明按当前用户权限创建伪终端、运行用户选择的 Shell 和命令、访问项目、调用 Git、连接 SSH 和中继、保持会话。明确不提权、不装驱动或系统服务，足以解释用途和边界。 |
| 10.8–10.10、10.13 交易、通知、广告和游戏 | 免费、无内购和广告，第三方可能收费已披露。任务通知与功能相关。非游戏、非 Xbox。现行目录无 10.11、10.12 的独立验收项。 |
| 10.14 账号类型 | **没做到**。按需求所述为个人账号。微软要求代表企业、从事职业活动或消费者会合理认为应用名或发布者代表企业时使用公司账号。官网和「关于」均署名 Nanming Tech，商店拟显示 NanmingTech，有充分的企业指向。以目前身份不宜用个人账号提交，已保留名称不代表满足账号要求。 |
| 11.1–11.9 内容和权利 | 已核对截图、样例、版权、上游署名、许可和 NOTICE。未见内置侵权、危害、诽谤、仇恨、烟酒武器毒品、成人、违法或粗俗宣传内容。 |
| 11.10–11.12 市场、年龄分级和用户内容 | 有双语 IARC 草案，已披露不限网址、授权协作、文件共享及 AI。未预设最终评级。应按实际市场答卷，确认在线团队共享是否适用用户生成内容条款及其规则、举报和移除要求。 |
| 11.13–11.15 商店、赌博、儿童 | 产品无第三方商店、赌博功能，不以儿童为目标受众。 |
| 11.16 实时生成式 AI | 元数据已说明实时生成。双语官网有反馈表单，「关于 → 反馈」实际指向 GitHub Issues，匿名访问可打开。未发送举报，尚无依据确认不当输出防护和举报处置闭环。正式提交时须如实声明。 |

#### 官网、其他平台和敏感信息

- **做到，官网**。在 Mac mini 用 Node 22.23.0 跑 `apps/website` 的 `npm test`，34/34 通过，测试计时 0.764 秒。以 Windows 浏览器标识在无头 Chrome 打开[国际站中文](screenshots/2026-12-18-03-accept-web-global-zh.png)、[英文](screenshots/2026-12-18-03-accept-web-global-en.png)、[国内站中文](screenshots/2026-12-18-03-accept-web-cn-zh.png)、[英文](screenshots/2026-12-18-03-accept-web-cn-en.png)本地预览。390、1024、1440 像素下校验区展开无横向溢出。EXE 主按钮、MSI、未签名提示、核对来源和摘要后「更多信息 → 仍要运行」、两条 PowerShell 命令及摘要均在。8 个下载 GET 均返回 302，目标正确。无商店入口，开关保持 `null`。另在拦截外部请求的 Chrome 中，按两站、两种语言和 320、390、768、1024、1440 像素共 20 种组合模拟[网页安装器 Direct 模式](https://learn.microsoft.com/windows/apps/distribute-through-store/how-to-use-store-web-installer-for-distribution)后主次按钮、详情链接和备用下载正确，未启用真实链接。
- **做到，下载核验**。匿名下载 [0.4.1 正式文件](https://github.com/NanmingTech/Termove-Releases/releases/tag/v0.4.1)并计算 SHA-256，与发行 API、Mac 本地发行包和预览页面完全一致。

| 文件 | 实测 SHA-256 |
|---|---|
| Termove-win32-x64-0.4.1.exe | `c8abe61bc6cd6843d81d76692c85e912203608b151c5f19c63ffe76b36cab2a9` |
| Termove-win32-x64-0.4.1.msi | `7398d39195361687e3b54db1992c663a5426686136f48083d77168be7ced1c76` |

- **做到，敏感信息**。检查本需求新增和变动的文件名、文本、截图和 MSIX 条目，未发现证书、私钥、密码或访问令牌。公开商店身份和文件摘要不属于凭据。未将设备日志、签名副本或验收脚本加入仓库。

#### Mac mini 独立本地检查

**做到（按阶段一规定的本地检查范围）**。等待前一套检查释放锁，在仓库根目录独立运行 `python3 scripts/local-checks.py`，20 项均通过，退出码 0，**29 分 36 秒**，不含排队。桌面检查使用同一检出当时的内容。没有使用其他会话的结果。Linux 仅覆盖共享代码检查，未在 Linux 实机启动应用。未进行跨设备实机接续、外部 SSH 或付费 AI 调用。

| 检查项 | 实测结果 | 耗时 |
|---|---|---|
| Android 运行时输入、API 35 模拟器 | 9 项测试通过，临时模拟器启动成功 | 输入 0 秒（取整），模拟器未单独计时 |
| 国际版运行时、构建、单测、lint | 均通过 | 依次 30、36、7、32 秒 |
| 国际版设备测试，允许、拒绝通知 | 两组各 91 项通过、14 项跳过、0 失败 | 325、288 秒 |
| 国内版运行时、构建、单测、lint | 均通过 | 依次 12、14、5、19 秒 |
| 国内版设备测试，允许、拒绝通知 | 两组各 91 项通过、18 项跳过、0 失败 | 308、412 秒 |
| 桌面共享会话 Go 测试 | 通过 | 6 秒 |
| 桌面 Vitest | 319 项通过（含商店专项 4 项），3 项外部 SSH/SFTP 测试跳过 | 15 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 25、185 秒 |
| 桌面远程运维、跨设备文件面板渲染 | 3 个及 5 个场景均通过 | 7、6 秒 |

#### 提交商店前用户要准备或决定的事

1. **先确认发布主体**。沿用 NanmingTech 企业署名时准备公司账号验证资料和支持联系方式。先向微软确认 Termove 保留名、Store ID、包身份能否沿用及处理方式，留意需求记录的 2027-03-18 期限。若有费用，先决定是否继续。
2. **确定市场和数据处理方式**。确认投放地区、是否涉及团队内容管理、统计同意方式、数据保留与授权撤回，以及谁负责处理 AI 举报。对照实际功能核准双语隐私政策及分级答案。
3. **提交前复核最终包**。解决浏览器引擎和架构风险后，按最终账号身份重包，在完整 WACK 环境及目标电脑上复测。仅使用未加测试签名的原件。登录、验证、协议和正式申报留到阶段二。

本轮未登录或提交 Partner Center，未部署官网、购买证书、使用收费服务或更改 CI。未测试真实商店安装、网页安装器和 SmartScreen 放行。
