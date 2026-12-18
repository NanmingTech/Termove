# Termove 0.4.1 · 审核材料 / Certification notes

[商店页与截图 / Listing and screenshots](README.md) · [微软商店政策 7.20 / Microsoft Store Policies](https://learn.microsoft.com/windows/apps/publish/store-policies) · 2026-12-18

仅为阶段一草稿。第 10.14、10.2.1、10.5 和 11.16 条的待核事项见下表。提交前按实际问卷、目标市场和当日政策复核。不要把测试签名副本提交到商店。

## 完全信任权限 / Restricted capability

**runFullTrust · 中文**

Termove 是在当前用户权限下运行的 Win32 终端。它用 Electron 显示窗口，由随包的 Go 后端创建伪终端并启动用户选择的 Shell 和命令。它需要读写用户选择的项目、调用本机 Git、通过 SSH 或用户配置的中继连接主机。用户创建的持久会话由 wsh 托管，以便关闭窗口后仍可接续。应用不请求管理员权限，不安装驱动或系统服务。商店版的应用更新由 Microsoft Store 提供。

**runFullTrust · English**

Termove is a Win32 terminal running with the signed-in user's permissions. Electron hosts the window. The bundled Go backend creates pseudoterminals and starts the user's chosen shells and commands. It reads and writes selected projects, runs local Git and connects to hosts over SSH or a user-configured relay. The bundled wsh helper keeps requested persistent shells available after the window closes. The app requests no elevation and installs no driver or system service. Microsoft Store manages app updates.

## 本次审核备注 / Notes for certification

**中文**

1. Windows x64。直接打开 Termove，选择「打开终端」。无需注册、凭据、购买或远程服务器。运行 `echo Termove-Windows-OK` 和 `cmd /c ver`。
2. 在 PowerShell 中用 `$demo = New-Item -Type Directory (Join-Path $env:TEMP ([guid]::NewGuid()))` 新建空目录，运行 `Set-Location $demo`、`'# Demo' | Set-Content README.md` 和 `pwd`。在文件面板打开该目录，预览 README。装有 Git 时运行 `git init`，在 Git 面板打开该目录，暂存 README 并检查差异，无需推送。
3. 在「主机与持久会话」中选择本机，连接后新建测试会话。退出应用再打开，确认原标签仍在，预览并接管测试会话。输入 `exit` 结束测试会话。仅删除刚才创建的示例目录。
4. 「关于」显示 Microsoft Store。版本为 0.4.1，商店身份版本 1.4.1.0。官网版使用独立的本机配置。包中异构 wsh 用于用户授权的远端主机。应用可启动命令处理器，这是终端的核心功能。
5. 远端连接需要自有主机。可选实时生成式 AI 需要自行配置工具或服务，服务商可能收费。审核核心功能无需登录或调用 AI。请通过官网反馈表单报告不当生成内容，隐去个人资料。

**English**

1. On a Windows x64 PC, launch Termove and select Open terminal. No account, credentials, purchase or remote server is needed. Run `echo Termove-Windows-OK` and `cmd /c ver`.
2. In PowerShell, create a fresh folder with `$demo = New-Item -Type Directory (Join-Path $env:TEMP ([guid]::NewGuid()))`. Run `Set-Location $demo`, `'# Demo' | Set-Content README.md` and `pwd`. Open that directory in Files and preview the README. With Git installed, run `git init`, open the directory in Git, stage the README and inspect its diff. No push is needed.
3. In Cross-device sessions, select This computer, connect and create a persistent test session. Quit and reopen Termove. Check the tabs, preview the test session and take control. Type `exit` to end it. Delete only the sample directory you created.
4. About displays Microsoft Store. The app version is 0.4.1 and the package identity version is 1.4.1.0. The website edition has a separate profile. Other wsh architectures are for user-authorized remote hosts. Launching command interpreters is core terminal functionality.
5. Remote connections need your own host. Optional live generative AI requires a configured tool or provider. Provider fees may apply. Core testing requires no AI requests or sign-in. Report inappropriate generated content via our website's feedback form without personal data.

## 年龄分级答案草案 / IARC answer sheet

按实际功能回答，不预填年龄等级。仅在提交时由 IARC 计算。Use the live questionnaire and retain the rating it assigns.

| 问项 / Question | 答案 / Answer |
|---|---|
| 类型与受众 / Type and audience | 应用、开发工具，非游戏，不专为儿童设计 / Non-game developer tool, not directed at children |
| 内置暴力、血腥、恐怖、性或裸露、粗俗语言、歧视、犯罪描写 / Built-in violence, blood, fear, sex, nudity, profanity, discrimination or depictions of crime | 各项否 / No to each |
| 酒精、烟草、毒品、赌博或模拟赌博 / Alcohol, tobacco, drugs, gambling or simulated gambling | 各项否 / No to each |
| 广告、数字商品、应用内购买、随机付费物品 / Ads, digital goods, in-app purchases or paid random items | 各项否。可选外部服务可能收费 / No to each. Optional external services may charge |
| 共享实际位置 / Sharing physical location | 否 / No |
| 无限制网页访问 / Unrestricted web access | 是，可打开用户指定的网址 / Yes, the web panel accepts user-entered URLs |
| 用户互动、共享内容 / User interaction and content sharing | 如问能否向他人共享内容，答是。可授权团队访问会话、传输文件。无公开社区、公开内容流或随机匹配 / Yes for sharing with others via authorized sessions or transfers. No public community, feed or random matching |
| 生成式 AI / Generative AI | 是，按输入实时生成文本和代码。可向开发者反馈 / Yes, optional live text and code generation with a reporting channel |

## 政策核对 / Policy review

| 条款 | 阶段一依据和提交前核对项 / Evidence and open checks |
|---|---|
| 10.1 | 名称、开发工具分类、每语言七个搜索词、真实 PC 截图和依赖说明已备。无其他产品商店。/ Accurate product scope, seven search terms per language, actual PC captures and dependency disclosures. No storefront. |
| 10.2.1 | **待处理**。有 Web 面板，锁定的 [Electron 41.1.0](https://releases.electronjs.org/release/v41.1.0) 使用 Chromium 146，落后于 [Chrome 稳定版](https://chromereleases.googleblog.com/) 159 超过两代。提交前须按当时政策核实适用性并使用合规且有安全修补的引擎，重打重测。本阶段未替换全平台运行时。/ Web panel present. Chromium 146 falls outside the two-major window against stable 159. Resolve applicability and engine updates before submission, then rebuild and retest. |
| 10.2.2–10.2.9 | Shell、Git、SSH 辅助程序和用户脚本是明示功能。无挖矿、驱动、系统服务和应用自更新。可从 Windows 卸载，保留的数据及清理办法见共存说明。未采用外部安装程序 URL。/ Disclosed command execution and remote helpers. No mining, drivers, services or self-update. Windows uninstall and profile cleanup documented. No installer URL. |
| 10.3–10.4 | 本机可独立测试，Windows 11 x64 已试装并重开。目标最低 Windows 10 19041 未实测。/ Account-free test steps above. Tested on Windows 11 x64. Minimum OS still needs device coverage. |
| 10.5 | [中文](https://termove.nanmingtech.com/zh#privacy)和[英文](https://termove.nanmingtech.com/#privacy)隐私页可达，说明首次计数、统计开关、Cloudflare 及反馈。**提交前复核**本地终端记录、连接凭据、主动发送给 AI、SSH 主机和中继的数据、保护方式、删除及撤回授权说明是否完整。核对统计默认值及同意时点。/ Live pages cover analytics and feedback. Review local history, credentials, provider and host disclosures, protection, deletion and consent timing before filing. |
| 10.6–10.7 | 仅申明 [runFullTrust](https://learn.microsoft.com/windows/apps/package-and-deploy/app-capability-declarations)，提供双语理由和 en-US、zh-CN 元数据。/ Single restricted capability with bilingual justification and localized listings. |
| 10.8–10.10 | 无商品交易、广告或营销推送。系统通知关闭后终端可用。/ No sales, ads or marketing pushes. Notifications are optional. |
| 10.11–10.13 | 10.11 已移除，当前目录无 10.12，非游戏或 Xbox 产品。/ Removed or absent sections. No Xbox or gaming distribution. |
| 10.14 | **需账号持有人核实**。需求给出个人账号。若代表企业、从事职业活动或 NanmingTech 会被合理理解为企业，微软要求公司账号。未经确认不得以个人账号提交。/ Confirm the account type. Business representation, professional activity or business-like branding can require a company account. No account changes made. |
| 11.1–11.9 | 核对品牌、开源许可与 NOTICE，示例自制。无内置成人、侵权、诽谤、仇恨、伤害、毒品、违法或粗俗宣传。/ First-party demo content, licensed components and bundled notices. No prohibited built-in content identified. |
| 11.10–11.12 | 提交人按市场复核当地限制和 IARC。Web 访问、授权协作和文件共享已披露。无公开托管社区。若按 UGC 适用，需复核内容规则、举报、屏蔽、移除及高龄内容控制后再选市场。/ Review market rules, ratings and any moderation or access controls applicable to sharing and web access. |
| 11.13–11.15 | 非第三方商店，无博彩，不面向儿童。/ No third-party storefront, gambling or child-directed content. |
| 11.16 | 文案披露实时生成式 AI。在提交表勾选相应项，保留「关于 → 反馈」及官网举报渠道，提交前由维护者核实服务商防护、受理和处置流程。/ Declare live AI on submission, verify safeguards and respond to reports via About → Feedback and the website. |

字段与素材依据 [Store listing](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info)、[Screenshots and images](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/screenshots-and-images) 和 [Windows App Certification Kit](https://learn.microsoft.com/windows/uwp/debug-test-perf/windows-app-certification-kit)。以上核对不能代替微软审核。
