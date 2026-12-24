# Termove · Microsoft Store

Windows PC x64 · 0.5.0 · [构建与本机验证](../../apps/desktop/RELEASES.md#microsoft-store-单独打包) · [审核说明、分级与政策核对](review.md)

仅供准备提交。商店保留名为 Termove，需要在 2027-03-18 前提交。以下是商店元数据草稿，不表示已经上架。

| 字段 / Field | 值 / Value |
|---|---|
| Name · Publisher display name | Termove · Wanying Zhang |
| 账号类型 / Account type | 个人开发者 / Individual developer |
| Package identity | `NanmingTech.Termove` · `CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E` |
| Store ID | [9NNKQWKQX5Z7](https://apps.microsoft.com/detail/9NNKQWKQX5Z7)（获批后验证 / verify after publication） |
| 类型与分类 / Type and category | 应用 → 开发人员工具 / App → Developer tools |
| 设备与语言 / Devices and languages | Windows 10 2004 (19041)+ 或 Windows 11，x64，键盘和鼠标 / Windows 10 build 19041 or later, including Windows 11, x64 PC with keyboard and mouse · en-US, zh-CN |
| 价格 / Price | 免费，无广告、应用内购买或订阅 / Free, no ads, in-app purchases or subscriptions |
| 产品主页 / Website | [简体中文](https://termove.nanmingtech.com/zh) · [English](https://termove.nanmingtech.com/) |
| 隐私 / Privacy | [简体中文](https://termove.nanmingtech.com/zh#privacy) · [English](https://termove.nanmingtech.com/#privacy) |
| 支持与举报 / Support and reports | [官网反馈](https://termove.nanmingtech.com/zh#feedback) · [Website feedback](https://termove.nanmingtech.com/#feedback) |
| 版权与许可 / Copyright and license | © 2026 Wanying Zhang. Based on Wave Terminal © Command Line Inc. [Apache-2.0](../../apps/desktop/LICENSE) · [NOTICE](../../apps/desktop/NOTICE) · [Acknowledgements](../../apps/desktop/ACKNOWLEDGEMENTS.md) |
| 商店图标 / Store tile | [300 × 300 PNG](termove-300.png)，两种语言共用 / both languages |

**送审前 / Before submission**　等待产品身份页的显示名与包内 Wanying Zhang 完全一致，核对包名和 CN，确认两条公开隐私链接已展示新版内容。请使用[未签名原件及其校验值](wack.md)，重打后重新核对并复测。Wait for the product identity page to match Wanying Zhang exactly. Verify the package name and CN, both live privacy pages and the unsigned package hash. Recheck any rebuild. [Open certification risks](review.md#政策核对--policy-review)

## 官网切换清单 / Website activation checklist

商店审核通过并实际可下载前，官网沿用当前默认下载，不渲染安装器或商店详情链接。切换只涉及官网，不更改桌面应用。以下为发布者操作说明，不属于商店描述。

1. 按[微软网页安装器指南](https://learn.microsoft.com/windows/apps/distribute-through-store/how-to-use-store-web-installer-for-distribution)，对已公开的免费 MSIX 在[微软徽章生成器](https://apps.microsoft.com/badge)选择 **Direct**，核对产品 ID 为 `9NNKQWKQX5Z7`。用微软实际生成的直接下载目标，预期路径为 `get.microsoft.com/installer/download/9NNKQWKQX5Z7`。不镜像、不重新打包微软的安装器。
2. 只把 [render.mjs](../../apps/website/src/render.mjs) 的 `storeInstallerUrl` 从 `null` 改为已核实的 HTTPS 直链字符串。不要填商店详情页地址。在 `apps/website` 运行 `npm test`、`npm run preview` 和 `npm run preview:domestic`，检查中英文的主按钮及旁边的「查看商店页面 / View in Store」，核对产品与发布者。EXE、MSI 应列在备用下载下，未签名提示和各自的 SHA-256 只适用于这两个文件。
3. 在未装过 Termove 的 Windows PC 上确认单击主按钮即下载微软的小型安装器，核对签名、双击安装、自动启动和 SmartScreen 表现，再按[官网流程](../../apps/website/README.md#官网上线与更新)申请上线。设备、账号或市场条件不满足时，微软可能转到商店查看详情。若下载或签名异常，恢复 `null`。

Keep `storeInstallerUrl` at `null` until the free package is approved and available. Set it to Microsoft's verified **Direct** installer URL for preview. Check the download, signature and launch on a clean Windows PC before publishing. Verify the separate Store listing link and both unsigned website packages with their individual checksums.

## 简体中文 · zh-CN

### 简短介绍

在一个工作区里打开 PowerShell、浏览文件、查看 Git 差异。让任务在主机上继续运行，换一台设备也能接手。可选接入自己的 AI 服务。

### 详细描述

Termove 是由个人开发者 Wanying Zhang 发布的开源终端。本机终端可离线使用，无需注册。Git 面板需要安装 Git，远程连接需要你有权访问的主机和网络。可选的 AI 会话使用实时生成式 AI，需要自行配置服务或工具，第三方可能收费。

在同一窗口里，你可以一边运行命令，一边查看项目目录、预览 Markdown、暂存文件并检查差异。为不同项目保存工作区，重开应用后继续使用原来的标签和布局。

需要离开电脑时，先创建持久会话。只要主机与会话仍在运行，就可以在另一台已授权设备上通过 SSH 或自托管中继查看输出、确认接管。普通终端不会自动变成持久会话。

选择 AI 服务前，请核对会发送给服务商的内容。生成的建议可能出错，运行命令前请检查。发现不当输出时，请用官网反馈表单举报，隐去密钥和私人内容。

商店版由 Microsoft Store 更新，有独立的工作区和设置。已安装官网版的用户仍可在原版打开原工作区。两个版本都能访问本机原始项目文件。

### 功能要点

- 在多个标签和分栏里使用本机 Shell
- 浏览目录、预览和编辑文件
- 检查 Git 状态、暂存更改和对比差异
- 通过 SSH 连接主机，使用 SFTP 传输文件
- 创建持久会话，跨设备查看或接管
- 可选接入个人 AI 服务，讨论命令、文件和代码

**搜索词**　终端、命令行、持久会话、跨设备、SSH、文件传输、版本控制

**此版本的新功能**　关闭终端前检查运行中的任务，重新接管持久会话前提示确认。新增无历史终端和本地输出清理选项，改进 SSH 搜索和连接失败提示。商店版使用统计默认关闭，可在通用设置中开启。

## English · en-US

### Short description

Run PowerShell, browse files and review Git changes in one workspace. Leave a task running on your host and pick it up on another device. Connect your own AI service if you choose.

### Description

Termove is an open-source terminal published by individual developer Wanying Zhang. Local shells work offline without an account. The Git panel requires Git. Remote access needs a network and a host you can use. Optional live generative AI uses a provider or tool you configure. Third-party charges may apply.

Run a command beside your project files, preview a README, stage changes and read the diff in the same window. Save separate workspaces for your projects and reopen their tabs and layouts.

Before leaving your desk, start a persistent session. While the host and session keep running, you can preview output and confirm takeover from another authorized device over SSH or a self-hosted relay. Ordinary shells do not automatically become persistent.

Check what you share with an AI provider. Generated suggestions can be wrong. Review commands before running them. Report inappropriate output through the feedback form on our website. Omit secrets and private content.

Microsoft Store manages updates. The Store edition keeps separate workspaces and settings. Open the website edition to return to its workspaces. Both editions work with the same project files on disk.

### Features

- Run local shells in tabs and split panes
- Browse folders, preview files and edit text
- Check Git status, stage files and inspect diffs
- Connect to SSH hosts and transfer files over SFTP
- Start persistent sessions and reconnect from another device
- Ask your own AI service about commands, files and code

**Search terms**　terminal, command line, persistent sessions, cross-device, SSH, file transfer, version control

**What's new**　Review running tasks before closing a terminal and confirm before taking over a persistent session. Open a terminal without saved output or clear local output history. SSH search and connection errors are clearer. Store usage statistics remain off by default and can be enabled in General settings.

## 桌面截图与图注 / Desktop screenshots and captions

各语言按下表顺序上传对应列的原图。截图来自 Windows 11 上实际安装的测试包，项目和天气数据为本地演示样例。Use the original PNGs from the corresponding column. The sample project and weather data are local fixtures.

| 顺序 | zh-CN | en-US |
|---|---|---|
| 1 | [在项目目录运行脚本，同时查看文件和 Git 状态。](workspace-zh.png) | [Run a script alongside your project files and Git status.](workspace-en.png) |
| 2 | [打开 README，在终端旁预览 Markdown。](files-zh.png) | [Preview a Markdown README next to your shell.](files-en.png) |
| 3 | [查看已经暂存的 README 和逐行差异。](diff-zh.png) | [Review the staged README line by line.](diff-en.png) |
| 4 | [选择主机，查看跨设备会话入口。](sessions-zh.png) | [Select a host in the cross-device sessions panel.](sessions-en.png) |

## 两版共存 / Using both editions

从「关于」核对更新渠道。显示 Microsoft Store 的版本在 `%USERPROFILE%\.termove-store` 下使用 `data`、`config`、`electron`。默认官网版的工作区在 `%LOCALAPPDATA%\termove\Data`，设置在 `%USERPROFILE%\.config\termove`，Electron 配置在 `%APPDATA%\Termove`。旧版或自定义位置以「诊断与本地数据」为准。

原来的标签和布局请从官网安装目录的 Termove.exe 打开。想在商店版继续做同一项目，可以直接打开原目录，在「主机与持久会话」选择这台电脑并连接，先预览再确认接管。两版共用本机用户的持久会话，接管会断开原控制端。要沿用偏好，先退出两版并备份，按需把原 settings.json 中的字体、主题等单项合并到商店版配置，再重新授权连接。不要覆盖数据库或复制锁、套接字、加密凭据，也不要并发编辑同一文件。

在 Windows 设置的「已安装的应用」中按发布者核对后卸载。若要清除保留的商店版用户文件，先结束不再需要的任务、导出需要的资料，然后只清理自己的 `.termove-store`。不要删除共享的 `.termove\sessions-v1`。

Check the update channel in About. Microsoft Store keeps the workspace database, settings and Electron profile under `%USERPROFILE%\.termove-store` in `data`, `config` and `electron`. Website defaults are `%LOCALAPPDATA%\termove\Data`, `%USERPROFILE%\.config\termove` and `%APPDATA%\Termove`. Check Diagnostics and local data for older or customized paths.

Open Termove.exe in the website installation to use its saved tabs and layouts. To continue in the Store edition, open the original project folder or choose This computer in Cross-device sessions. Connect, preview, then confirm takeover. Both editions see the Windows user's persistent sessions. Taking control disconnects the previous controller. To reuse preferences, quit both apps, back up both profiles and merge individual settings such as fonts or themes into the Store settings.json. Authorize connections again. Avoid copying databases, locks, sockets or encrypted credentials or editing the same file concurrently.

To uninstall, check the publisher under Installed apps in Windows Settings. To remove retained Store data, end unneeded tasks and export anything you want to keep before removing only your own `.termove-store` folder. Keep the shared `.termove\sessions-v1` directory.
