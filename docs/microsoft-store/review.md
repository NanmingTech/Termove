# Termove 0.5.0 · 审核材料 / Certification notes

[商店页与截图 / Listing and screenshots](README.md) · [微软商店政策 7.20 / Microsoft Store Policies](https://learn.microsoft.com/windows/apps/publish/store-policies) · 2026-12-24

0.5.0 更新送审草稿。商店版默认不启用统计，不生成首次打开计数。在通用设置中主动勾选并保存后才会发送每日汇总。升级保留旧设置。Web 引擎和[应用认证检查](wack.md)仍有风险。提交前按实际问卷、目标市场和当日政策复核。不要把测试签名副本提交到商店。

## 完全信任权限 / Restricted capability

**runFullTrust · 中文**

Termove 是在当前用户权限下运行的 Win32 终端。它用 Electron 显示窗口，由随包的 Go 后端创建伪终端并启动用户选择的 Shell 和命令。它需要读写用户选择的项目、调用本机 Git、通过 SSH 或用户配置的中继连接主机。用户创建的持久会话由 wsh 托管，以便关闭窗口后仍可接续。应用不请求管理员权限，不安装驱动或系统服务。商店版的应用更新由 Microsoft Store 提供。

**runFullTrust · English**

Termove is a Win32 terminal running with the signed-in user's permissions. Electron hosts the window. The bundled Go backend creates pseudoterminals and starts the user's chosen shells and commands. It reads and writes selected projects, runs local Git and connects to hosts over SSH or a user-configured relay. The bundled wsh helper keeps requested persistent shells available after the window closes. The app requests no elevation and installs no driver or system service. Microsoft Store manages app updates.

## 本次审核备注 / Notes for certification

**中文**

Termove 是个人开发者 Wanying Zhang 以个人账号发布的开源项目。源码见 [Termove](https://github.com/NanmingTech/Termove)。包名中的前缀沿用已分配的产品身份。首次打开时使用统计默认关闭，保持关闭即可完成以下检查。[隐私政策](https://termove.nanmingtech.com/zh#privacy)

1. Windows x64。直接打开 Termove，选择「打开终端」。无需注册、凭据、购买或远程服务器。运行 `echo Termove-Windows-OK` 和 `cmd /c ver`。
2. 在 PowerShell 中用 `$demo = New-Item -Type Directory (Join-Path $env:TEMP ([guid]::NewGuid()))` 新建空目录，运行 `Set-Location $demo`、`'# Demo' | Set-Content README.md` 和 `pwd`。在文件面板打开该目录，预览 README。装有 Git 时运行 `git init`，在 Git 面板打开该目录，暂存 README 并检查差异，无需推送。
3. 在「主机与持久会话」中选择本机，连接后新建测试会话。退出应用再打开，确认原标签仍在，预览并接管测试会话。输入 `exit` 结束测试会话。仅删除刚才创建的示例目录。
4. 「关于」显示 Wanying Zhang 和 Microsoft Store。版本为 0.5.0，商店身份版本 1.5.0.0。官网版使用独立的本机配置。包中异构 wsh 用于用户授权的远端主机。应用可启动命令处理器，这是终端的核心功能。S 模式下命令处理器可能受限。Web 面板使用 Electron 45.8.2（Chromium 156）。
5. 远端连接需要自有主机。可选实时生成式 AI 需要自行配置工具或服务，服务商可能收费。审核核心功能无需登录或调用 AI。请通过官网反馈表单报告不当生成内容，隐去个人资料。

**English**

Termove is an open-source project published by Wanying Zhang through an individual developer account. [Source code](https://github.com/NanmingTech/Termove). The package name retains its assigned identity prefix. Usage statistics are off by default and can stay off for all checks below. [Privacy policy](https://termove.nanmingtech.com/#privacy)

1. On a Windows x64 PC, launch Termove and select Open terminal. No account, credentials, purchase or remote server is needed. Run `echo Termove-Windows-OK` and `cmd /c ver`.
2. In PowerShell, create a fresh folder with `$demo = New-Item -Type Directory (Join-Path $env:TEMP ([guid]::NewGuid()))`. Run `Set-Location $demo`, `'# Demo' | Set-Content README.md` and `pwd`. Open that directory in Files and preview the README. With Git installed, run `git init`, open the directory in Git, stage the README and inspect its diff. No push is needed.
3. In Cross-device sessions, select This computer, connect and create a persistent test session. Quit and reopen Termove. Check the tabs, preview the test session and take control. Type `exit` to end it. Delete only the sample directory you created.
4. About shows Wanying Zhang and Microsoft Store. The app version is 0.5.0 and the package identity version is 1.5.0.0. The website edition has a separate profile. Other wsh architectures are for user-authorized remote hosts. Launching command interpreters is core terminal functionality and may be limited in S mode. The Web panel uses Electron 45.8.2 (Chromium 156).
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
| 10.2.1 | 商店版与独立版均保留按需打开的 Web 面板。[Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2) 内含 Chromium 156.0.8078.159。12 月 24 日核对 [Windows 稳定版](https://versionhistory.googleapis.com/v1/chrome/platforms/win/channels/stable/versions/all/releases?pageSize=1) 为 159.0.8154.113，相差三代。如适用两代限制，仍有拒审风险。/ The optional Web panel uses Chromium 156, three major versions behind Windows stable 159. |
| 10.2.2–10.2.9 | Shell、Git、SSH 辅助程序和用户脚本是明示功能。无挖矿、驱动、系统服务和应用自更新。可从 Windows 卸载，保留的数据及清理办法见共存说明。未采用外部安装程序 URL。/ Disclosed command execution and remote helpers. No mining, drivers, services or self-update. Windows uninstall and profile cleanup documented. No installer URL. |
| 10.3–10.4 | 0.4.1 曾在 Windows 11 x64 安装试用，以下认证报告仅适用于旧版本。未实测最低 Windows 10 19041。详见 [WACK 复测](wack.md)，尤其注意远端 ARM64 辅助程序。/ The linked WACK report covers 0.4.1 only. Minimum OS coverage and package architecture remain open. |
| 10.5 | [中文](https://termove.nanmingtech.com/zh#privacy)和[英文](https://termove.nanmingtech.com/#privacy)链接均可达。新版仅本地预览，说明账号目录、历史、[凭据保护及局限](https://www.electronjs.org/docs/latest/api/safe-storage)、AI、SSH、个人中继、访客授权和撤销、统计与反馈。商店版新配置默认关闭，不生成首次计数，主动开启后才发使用汇总。独立桌面版新配置默认开启。**送审前**在公开链接复核新版，按实际市场检查第三方信息授权、保留期限、删除渠道及敏感信息处理。/ New disclosures verified locally only. Confirm publication and review third-party consent, retention, deletion and sensitive data handling. New Store profiles require opt-in for daily statistics. Standalone editions default to on. |
| 10.6–10.7 | 仅申明 [runFullTrust](https://learn.microsoft.com/windows/apps/package-and-deploy/app-capability-declarations)，提供双语理由和 en-US、zh-CN 元数据。/ Single restricted capability with bilingual justification and localized listings. |
| 10.8–10.10 | 无商品交易、广告或营销推送。系统通知关闭后终端可用。/ No sales, ads or marketing pushes. Notifications are optional. |
| 10.11–10.13 | 10.11 已移除，当前目录无 10.12，非游戏或 Xbox 产品。/ Removed or absent sections. No Xbox or gaming distribution. |
| 10.14 | 个人开发者 Wanying Zhang。新包、应用和双语材料一致。按需求记录，显示名变更仍待复审。提交人须确认产品身份页逐字一致。包名、源码组织、域名及官网其他位置仍有既有品牌，若实际代表企业、从事职业活动或容易被视为企业，仍有账号类型风险。/ Wanying Zhang publishes as an individual. Confirm exact product identity after review. Existing branding and any business or professional activity may still trigger company-account requirements. |
| 11.1–11.9 | 核对品牌、开源许可与 NOTICE，示例自制。无内置成人、侵权、诽谤、仇恨、伤害、毒品、违法或粗俗宣传。/ First-party demo content, licensed components and bundled notices. No prohibited built-in content identified. |
| 11.10–11.12 | 提交人按市场复核当地限制和 IARC。Web 访问、授权协作和文件共享已披露。无公开托管社区。若按 UGC 适用，需复核内容规则、举报、屏蔽、移除及高龄内容控制后再选市场。/ Review market rules, ratings and any moderation or access controls applicable to sharing and web access. |
| 11.13–11.15 | 非第三方商店，无博彩，不面向儿童。/ No third-party storefront, gambling or child-directed content. |
| 11.16 | 文案披露实时生成式 AI。在提交表勾选相应项，保留「关于 → 反馈」及官网举报渠道，提交前由维护者核实服务商防护、受理和处置流程。/ Declare live AI on submission, verify safeguards and respond to reports via About → Feedback and the website. |

字段与素材依据 [Store listing](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info)、[Screenshots and images](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/screenshots-and-images) 和 [Windows App Certification Kit](https://learn.microsoft.com/windows/uwp/debug-test-perf/windows-app-certification-kit)。以上核对不能代替微软审核。
