# Termove

Termove 是南溟科技（Nanming Tech）开发的跨设备 AI 终端，支持 macOS、Windows、Linux 和 Android。安卓上能直接在本机运行终端，也能连接同一台 macOS、Windows 或 Linux 主机，继续操作主机上仍在运行的会话。南溟科技在[公开版本页](https://github.com/NanmingTech/Termove-Releases/releases)提供各平台安装包、[安卓 GPL-3.0 对应源码](https://github.com/NanmingTech/Termove-Releases/releases/latest/download/Termove-Android-source.tar.gz)和[桌面端第三方许可证及 NOTICE](https://github.com/NanmingTech/Termove-Releases/releases/latest/download/Termove-desktop-notices.zip)。发布步骤见[发布说明](apps/desktop/RELEASES.md)。

<img src="docs/brand/termove/termove.svg" width="80" height="80" alt="Termove">

当前开发版也可将 Windows 作为持久会话主机。仓库中的 iPhone 和 iPad 客户端通过自托管中继预览和接管会话，断开后可从另一台设备接续。可在 Xcode 模拟器中试用。[iOS 构建与连接说明](apps/ios/README.md)

[官网](https://termove.nanmingtech.com/) · [中文官网](https://termove.nanmingtech.com/zh)

版本从 0.1.0 起在电脑和 Android 上统一；发布同时更新 GitHub 与官网。见[版本与发布约定](docs/versioning.md)。

## 产品定位、适用边界与费用说明

- **最适合谁与核心优势**：适合在自己的 Mac、Windows 或 Linux 主机上跑编译、训练、部署或终端 AI 任务，并希望不经第三方云中转、在手机（Android）或另一台电脑继续接管输出的开发者；同时在 Android 端提供离线可用的本地 PTY / Bash / Python / `pkg` 终端环境。
- **哪些任务可以跨设备继续**：只有通过「跨设备会话」在自有主机上创建的**持久会话**支持断线续跑与跨设备接管；普通本地标签页、本机文件与原生 AI 对话留在各自设备（桌面端关闭含运行中任务的标签或窗口时会先弹出保护确认）。
- **用户需要准备什么**：
  - 保持托管持久会话的主机开机不休眠；
  - 自行准备设备间网络（局域网、直连 SSH、自建 VPN/Tailscale，或自托管带受信任 TLS 证书的个人 HTTPS 中继）；
  - 如使用 AI 功能，自行准备模型 API Key、本地模型或已有 CLI 登录。
- **本机数据、导出与退出**：配置、凭据（`secrets.enc`）和主机列表全部保存在用户本机目录，无云端账号锁定。桌面端支持关闭终端输出落盘（无历史模式）及一键清空输出历史，桌面与安卓支持用口令导出/导入加密主机备份；停止使用 Termove 时原有项目文件、Shell 环境和服务器上的任务均不受绑定。
- **费用边界与维护范围**：Termove 桌面端（Apache-2.0）与安卓端（GPL-3.0-only）当前**免费开源分发**，没有云账号、没有订阅收费档、也不捆绑云端 AI 额度；模型 API 费用、服务器或第三方网络工具费用均由用户直接向所选服务商承担。目前不承诺未规划的商业付费版或 SLA。桌面端（macOS / Windows / Linux）与安卓端由本地发布流程持续维护；iPhone / iPad 客户端目前处于通过个人中继使用的内部预览阶段（暂未上架 App Store，文件与 Git 查看为只读）。

## 仓库结构

```text
apps/android/   安卓客户端、终端组件源码、Gradle 工程与设备测试
apps/desktop/   现有桌面应用、Go 后端与桌面文档站
apps/ios/       iPhone、iPad 中继客户端与 Xcode 模拟器测试
protocols/      桌面和移动客户端使用的版本化会话与中继协议
scripts/        Mac mini 本地检查、各平台打包、草稿核对和发布
docs/           产品调研、MVP 计划与验证记录
```

此公开源码仓库从 **Termove 0.1.0** 的首次提交开始。此前的开发历史不属于这个公开仓库，现有第三方许可证、署名和来源记录继续保留。

源码与安装包独立管理：[Termove](https://github.com/NanmingTech/Termove) 用于阅读源码、构建和提交问题；[Termove-Releases](https://github.com/NanmingTech/Termove-Releases/releases) 提供正式安装包和自动更新。此仓库不生成或托管发行附件，GitHub Actions 和 Dependabot 自动更新任务保持关闭，原配置仅归档保存。

## Mac mini 本地检查

平时只测改到的那一端，在仓库根目录运行：

```sh
python3 scripts/local-checks.py desktop          # 可写 android、desktop、website，能写多个
python3 scripts/local-checks.py                  # 整套，发布前跑一次
```

Mac mini 需要 Python 3、Go 1.25.6+、Homebrew 的 JDK 17 与 Node 22，以及 Android SDK（platform 36、build-tools 36.0.0、NDK 28.2.13676358、platform-tools、emulator 和 API 35 的 default ARM64 系统镜像）。脚本默认使用 Homebrew 安装位置，也可通过 `ANDROID_HOME` 和 `JAVA_HOME` 指定 SDK、JDK。首次检出或桌面锁文件更新后，用 Node 22 在 `apps/desktop` 运行 `npm ci`。首次准备 Go、Gradle 和 npm 依赖需要联网。

安卓检查校验运行时输入，分别为国际版、国内版准备 ARM64 运行时，构建调试 APK 与测试 APK，运行单元测试和 lint。它在端口 5580 启动临时 API 35 模拟器，每版各跑一次允许通知和拒绝通知的完整设备测试，结束时关闭并清理。桌面检查包括共享会话与桌面 Go 测试、Vitest、TypeScript、Electron/Vite 开发构建及远程运维与跨设备文件面板渲染检查，官网检查运行它的测试。安卓和桌面端都会带上共享会话测试。本机依赖已就绪时，整套约需 20～25 分钟，大部分是安卓设备测试。末尾逐项列出结果及总耗时，有失败或因前置失败而未运行的项目时返回非零。

改到的端没通过检查，不算做完。验收不重跑已通过的检查，规则见[开发流程](docs/dev/README.md)。

Mac mini 打 macOS 双架构、一份内置 Codex 的安卓 ARM64 APK 和对应源码。Alienware 原生 Windows 打 Windows x64。Linux x86_64 在这两台机器之一的本地 Linux 环境打包。发布前在 Mac mini 和 Alienware 各安装试用一次，Linux 实机试用最后做。Mac mini 汇总附件，上传公开发行仓库的草稿，核对文件及 SHA-256 后再公开。开发和发布均在本地执行，恢复云端任务或调整可能产生费用的设置须先征得用户同意。[本地发布与演练](apps/desktop/RELEASES.md)

## 跨设备继续终端任务

桌面设置菜单的 **Cross-device sessions** 和安卓抽屉的 **远程连接** 支持直连 SSH 主机、经 Mac 跳板连接主机、以及接管 Mac 本机的持久会话。任务和授权保留在用户自己的 macOS / Linux 主机，Windows 和安卓可作为客户端，不需要 Termove 云服务。网络可以使用直连、局域网或用户自己的 Tailscale。见[使用说明](docs/cross-device-sessions.md)及[共享协议](protocols/session-v1.md)。

## 安卓第一版

- 真正的本地 PTY 和内置 Bash，支持交互程序、ANSI 颜色与屏幕 resize。
- 多终端会话（界面最多 8 个）、切换、关闭、退出码与滚动历史；左侧抽屉统一访问文件与终端。
- 提示符显示当前路径；终端底部可向 AI 描述任务，结合当前会话生成可编辑的 Bash 命令，回车后在原会话运行。
- 标题左侧文件入口：先选手机存储、Termove 文件或其他来源，再浏览文件夹；底部打开终端，目录卡片菜单也可新建独立会话。Android 11+ 由用户开启所有文件访问权限后，普通手机目录直接操作原文件；云盘等文档来源可明确复制到 Termove，完成后进入副本。
- 软键盘、中文组合输入、Ctrl / Esc / Tab / 方向键、Ctrl-C。
- 长按选择复制、带预览的粘贴、双指调整字号。
- 会话由前台服务持有，Activity 重建和短暂后台切换不会主动重建 Shell；通知可关闭全部会话。

要求 Android 8+，默认打包 ARM64；x86_64 可用于 x86_64 模拟器。本地终端使用 Termove 私有目录、内置工具和 Android 系统命令，不依赖 Termux App；不支持任意 apt 源；可用内置 pkg 安装下列工具。系统终止进程或重启设备后，Shell 不会恢复；保留在私有 home 中的文件仍然存在。

## 安卓 AI 终端（Codex + Python + 软件包）

公开 APK 内置 Bash、Git、ripgrep、curl、Python 3.14.10、pip、Codex 0.170.0 及依赖。在任意终端目录敲 `codex`，首次选择「对话界面（推荐）」或原版「终端界面」，可记住选择。`codex --termove-chat`、`codex --termove-terminal` 临时切换；普通 CLI 参数仍传给原程序。对话可返回原终端，抽屉只列进行中的对话。对话页的「历史对话」可选择本机保存的 session，恢复消息并在原工作目录继续。

「设置与运行环境 → 账号」汇总 Codex 和内置模型状态。Codex 支持 ChatGPT 设备登录、API Key 和退出；终端与对话共享原有私有 `.codex` 登录。内置 AI 保留 DeepSeek、通义千问、Kimi、智谱和自定义 OpenAI 兼容配置，Key 用 Android Keystore 加密保存。「问 AI，写命令」「让 AI 看看」可选内置模型或 Codex，生成的命令可编辑，确认后才在原终端执行一次。

对外只发布带 Codex 的 Android 包，应用内显示 Termove 和版本号。开发和回归检查保留两种 `termoveDistribution` 配置，默认的 `international` 内置 Codex，本地可选的 `domestic` 不打包海外工具，账号页也不显示它们。阶段 1 只带 Codex，Claude Code、Antigravity 留给后续阶段。两种配置均内置 Python 和 pip，支持 requests、openpyxl 等纯 Python wheel；不支持源码编译和 pandas/Pillow；numpy 通过 pkg 安装。`python`、`python3`、`pip` 可在任意终端目录使用，用户安装的库在私有 home 中持久保存。两种配置覆盖安装均保留用户文件，`domestic` 也不删除旧 Codex 登录。

```sh
(cd protocols/sessionhost && go mod download)  # Go 1.25.6+，准备远端会话组件依赖
cd apps/android
python3 tools/prepare-runtime.py --distribution international --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug
# 仅本地回归用的无 Codex 配置，单独生成运行时
python3 tools/prepare-runtime.py --distribution domestic --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug -PtermoveDistribution=domestic
```

两种配置均可在终端一条命令安装常用工具，默认使用清华/中科大国内镜像：

```sh
pkg install nodejs              # 含 npm；npm 默认使用国内镜像
pkg install ffmpeg ssh zip unzip numpy
python -c 'import numpy as np; print(np.arange(5).sum())'
pkg search ssh                  # 搜索支持的工具
pkg list                        # 查看已装包及依赖
pkg uninstall nodejs
pkg update                      # 更新到当前 App 固定的适配版本
pkg reset --yes                 # 全部清掉下载包，保留文件、登录、设置和自带工具
```

包独立保存，强停和覆盖安装后仍可用；下载有进度、校验、镜像回退，安装失败保留原环境。Codex 和「问 AI，写命令」知道可以装包，执行前仍需允许。当前保证 Node/npm、ffmpeg、SSH/SCP、zip/unzip、NumPy 及其依赖，不保证任意 Termux 包；只支持标准应用 ID 的 Android 用户 0。版本和 SHA-256 随 App 固定，新版本目录随 App 更新。详见[软件包说明](apps/android/README.md#software-packages--软件包)。

原始第三方包作为固定构建输入保存在 `apps/android/third-party/runtime-packages`，包括两个 Codex 包；准备运行时离线校验，不依赖滚动下载地址。首次安装 Gradle/SDK 依赖仍需联网。详细环境、使用与测试见[安卓说明](apps/android/README.md)，来源和许可证见[运行时记录](apps/android/runtime/PROVENANCE.md)。

## 桌面端

```sh
cd apps/desktop
npm ci
npm test -- --run
npx tsc --noEmit
# 安装 Go、Task 等依赖后启动完整桌面应用
task dev
```

也可在仓库根目录运行 `task desktop -- dev`。完整说明见 [桌面构建文档](apps/desktop/BUILD.md)。桌面 npm 和 Go 的依赖及相对路径仍由 `apps/desktop` 管理。

桌面文档站默认不启用外部搜索。需要 Algolia DocSearch 时，在构建环境设置 `DOCSEARCH_APP_ID`、`DOCSEARCH_SEARCH_API_KEY` 和 `DOCSEARCH_INDEX_NAME`；只使用允许公开的 Search API key，不使用管理密钥，也不把凭据写入源码。

## 后续方向

当前已交付桌面端、安卓端内置 Codex/Python/`pkg` 软件包、跨设备 SSH 与自托管个人中继持久会话、跨设备文件面板及图形化 Git 面板；iPhone / iPad 中继客户端已完成首版只读预览与终端接管。后续按需求推进 Windows 商店与 iOS 上架准备、Windows 长输出滚动优化，以及 Claude Code、Antigravity 等扩展工具。

- [技术调研](docs/research.md)
- [安卓 MVP 计划](docs/mvp-plan.md)
- [仓库迁移说明](docs/workspace-migration.md)

## 许可

桌面端继续使用根目录的 [Apache-2.0 许可](LICENSE)。安卓端使用 [GPL-3.0-only](apps/android/LICENSE)，包含 Termux 终端组件及其上游 Apache-2.0 部分，来源和本地调整见 [组件记录](apps/android/third-party/termux/PROVENANCE.md)。安卓侧的许可不替换桌面项目原有许可。
