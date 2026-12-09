# 源码不再公开，发布照常：主仓库改成私有，安装包、更新和许可证要求的源码继续公开提供

- 状态：验收通过
- 日期：2026-12-08
- 上一份：无（改变了 [2026-12-07-02](2026-12-07-02-website-seo-geo-termove.md) 里「开源」的说法）
- 涉及：GitHub 仓库和发布流程、官网（`apps/website`，国际版和国内版）、安卓、桌面端（macOS、Windows、Linux）的下载和更新、README

## 现在的样子

`github.com/wu-zhonghua/Termove` 是公开仓库，所有源码都能看到。发布全靠这个仓库：

- 官网 26 个下载按钮跳到这个仓库的 GitHub Release 附件（现在是 v0.14.17）。
- 桌面端默认从这个仓库的 `releases/latest/download` 检查更新。
- 打 tag 后由仓库里的工作流打包、发布。
- 官网问答、`llms.txt`、结构化数据、README 都写着「开源，源码在 GitHub」。页面上有 GitHub 链接、许可证链接和 Issues 入口。
- 桌面文档站的发布工作流一直失败，因为仓库没开 GitHub Pages。

仓库一旦直接改成私有，上面这些都会坏：外面的人下载 404，已装的桌面端检查不到更新。

许可证上，桌面端是 Apache-2.0（来自 Wave Terminal），可以闭源，但要保留原作者的 NOTICE 和许可证。安卓端是 GPL-3.0-only（终端来自 Termux），APK 里还随附 Bash、Git 等 GPL 和其他许可证的组件。只要对外发 APK，就必须让拿到 APK 的人能拿到对应的完整源码。

## 要做什么

用户 2026-12-08 的决定：**源码不再公开，发布照常**。

1. **主仓库改私有之后，发布照常**：打版本 tag 以后，跟现在一样自动打包，各平台安装包发布到**公开**的地方，任何人不登录就能下载。
   - 有正式的版本页，列出版本说明和附件。
   - v0.14.17 的现有附件也搬过去，继续能下。
   - 发布流程写进 README 或 `docs/`，以后照着做。
2. **官网下载照常**：
   - 每个下载按钮都下到公开地址上的真实附件，下载统计照常记。
   - 旧下载地址（官网旧路径、两个旧域名）照常能下。
   - 不再依赖主仓库的公开访问。
3. **桌面端更新**：从下一版起，桌面端从公开的地方检查和下载更新。
   - 已经装着的旧版（v0.14.17 及以前）尽量也能发现新版本。
   - 做不到就在实现说明里写清原因、影响哪些版本，以及官网或版本说明里怎么告诉这些用户手动更新。
4. **许可证要求的源码**：
   - 每个对外发布的安卓 APK，旁边都能公开下载对应的完整源码，包括构建说明和随附组件的源码或获取方式，满足 GPL-3.0。版本页和官网许可证说明里有链接。
   - 桌面端的安装包和版本页附上第三方许可证和 NOTICE。
   - 除此以外的源码（桌面端、官网、文档、内部工具）不公开。
5. **对外说法跟着改**：
   - 官网（四个页面、问答和它的结构化数据、`llms.txt`）、README 第一段、公开发布处的简介，都不再说「开源」或「源码在 GitHub」。
   - 改成如实的说法：南溟科技出品；安卓端按 GPL-3.0 提供对应源码，附链接；桌面端附第三方许可证。
   - 页面上指向私有仓库的链接（GitHub 导航、许可证文件、Issues）换成公开地址，或者去掉。问题反馈走官网的意见反馈。
   - 结构化数据不再指向私有仓库。
6. **文档站**：桌面文档站要么不再发布，把失败的工作流关掉；要么换个公开的地方发布。实现者定，写进实现说明。
7. **CI**：改私有后 Android、Desktop checks 照常在主仓库跑。在实现说明里估一下 GitHub Actions 私有仓库的用量，包括每月正常提交和一次正式发布大约用多少分钟，以及可能超出免费额度的地方。
8. **最后才改私有**：上面都在公网验证通过以后，才把主仓库改成私有。改私有这一步由验收者确认后做，实现者不做。

## 不做

- 不改安卓和桌面端的功能和界面（只改更新地址这类发布相关的配置）。
- 不删 git 历史，不重写提交。
- 不改 Cloudflare 安全设置，不建新的付费服务。如果非要用付费服务才能做到，先停下来在实现说明里写清楚。
- 不改公司主页 `~/project/nanming` 和别的仓库。公司主页上关于 Termove 开源的说法另外处理，实现说明里列出来。
- 不 commit、不 push、不建分支、不切分支、不用 worktree。不改主仓库的可见性。

## 怎样算做好

- **不登录也能下**：浏览器在没登录 GitHub 的情况下，能打开公开版本页，下到 v0.14.17 的所有附件；官网四个页面的每个下载按钮都下到真实文件，每点一次统计只多一条；旧下载地址照常。
- **发布流程能跑**：用一个测试版本（不发给用户，或者发完删掉）走一遍打 tag、打包、发到公开地方，在公开版本页能看到附件和 GPL 源码包；或者在实现说明里写清哪一步需要用户在网页上点、怎么点。
- **GPL 源码**：对应 v0.14.17 安卓 APK 的源码包能公开下载，按里面的说明能构建，至少说明完整、能对得上那个版本。
- **桌面端更新**：新版的更新地址指向公开发布处，本机模拟一次检查更新能找到版本信息；旧版的情况写清楚。
- **对外说法**：用 curl 看官网四个页面、`llms.txt`、结构化数据，找不到「开源」「open source」和私有仓库的链接，安卓源码链接能打开；Schema.org 校验没有错误。`npm test` 通过。
- **验收者改私有之后**：没登录时主仓库打不开，以上下载、版本页、源码包、更新信息全部照常；Android、Desktop checks 照常跑通。

---

## 实现说明（实现者填写）

### 公开发布处与生产官网

- 已建立公开发行仓库。其默认分支由 GitHub 初始化，版本页提供双语说明、安卓对应源码、桌面第三方声明和反馈入口。v0.14.17 原有 30 个附件共 2,628,038,037 字节，文件名和 SHA-256 全部保留。另附两个许可归档，合计 32 个可下载附件。[v0.14.17 正式版本](https://github.com/wu-zhonghua/Termove-Releases/releases/tag/v0.14.17)
- 四页官网、可见问答、FAQ 结构化数据、`llms.txt`、导航、许可证链接和 README 已更新。反馈继续使用官网表单。官网仍先经过原统计入口，再转向公开发行仓库。v0.14.17 的 TermBay 文件名和历史路径已保留。Cloudflare 生产项目为 `termove-website`，最终部署 `1b05551f`。[官网](https://termove.nanmingtech.com/) · [国内版](https://termove.nanmingtech.com/domestic/zh) · [生产部署](https://1b05551f.termove-website.pages.dev)
- 主仓库的标签构建三种桌面平台、两种安卓 ARM64 APK，发布同一提交的安卓源码、桌面声明、更新元数据和 blockmap。打包、发布权限、网页按钮和失败重试见[发布手册](../../apps/desktop/RELEASES.md)。已移除桌面文档站的自动部署工作流，验收者推送后生效。Android 和 Desktop checks 继续在主仓库运行。
- 新版桌面客户端默认使用公开仓库的 `releases/latest/download`。旧版 v0.14.17 的实际安装包写死了原 TermBay 仓库路径，仓库改名后的跳转也依赖主仓库的访问权限。主仓库私有后，v0.14.17 及更早使用旧地址的用户须从版本页手动安装下一版一次。四页下载区和公开版本说明都已有提示。
- 历史安装包按原样迁移，桌面许可证和 NOTICE 另附 ZIP。抽查旧 macOS ARM64 包，应用归档内已有 17 个包含源文本的 source map。保留原始附件意味着这些已发布内容仍可取得。新版打包排除应用 source map，Tailwind 脚手架只附扫描所需的候选类名。新安装包的资源目录中附 Wave Terminal 的 Apache 许可证与 NOTICE、Electron/Chromium、Go、npm 组件和字体声明。[桌面声明 ZIP](https://github.com/wu-zhonghua/Termove-Releases/releases/download/v0.14.17/Termove-desktop-notices.zip)

### 试用与验证（2026-12-08，macOS ARM64）

| 项目 | 实测与复核方式 |
|---|---|
| 公开附件 | 全新 Chrome 配置、未登录 GitHub 打开版本页成功。匿名下载全部 32 个附件并核对 SHA-256，原 30 个与旧版本清单逐项相同。测试草稿已删除，复查远端只有 v0.14.17，测试 tag 不存在。 |
| 官网和统计 | 四页共 26 个链接各发一次 GET，跟随跳转实际读取目标文件的前 64 字节并与原件比对。独立活动参数的 Analytics Engine 基线为 0，之后 26 个不同路径各有 1 条记录、1 次点击。两个旧域名的 52 个旧文件名入口均保留查询参数跳转，26 个历史路径均到达正确附件。GitHub 自有下载计数在新仓库重新累计，官网历史统计仍可查询。 |
| 页面与 Schema | `npm --prefix apps/website test` 30 项通过。四页和发现文件均通过生产逐字节比对，国际版 19 个、国内版 16 个文件一致。四页经 validator.schema.org 的 URL 模式检查均为 0 错误、0 警告。四份 HTML（含 JSON-LD）与 llms.txt 均已排查旧开源说法及主仓库链接。可在仓库根目录运行 `python3 apps/website/scripts/verify-online.py` 复核。 |
| 安卓对应源码 | 下载对应源码附件 `Termove-Android-source.tar.gz`，解包阅读 `BUILD-AND-SOURCES.md` 和 `apps/android/README.md`。v0.14.17 对应提交 `c1b4d2d3880bf1c21c7cd7ed6a505912f614fb24`，含 Android 0.8.0 两种发行版、Gradle wrapper、Termux 源码、60 个固定构建输入、配方和补丁取得方式。逐个读到 31 个 ARM64 组件对应的固定上游配方。用 JDK 17 和 NDK 28.2.13676358 从解包目录分别离线运行 Gradle wrapper，两包均构建成功。与原版比较，国际版 351 项、国内版 345 项，均只有 `libtermux.so` 字节有异，该库的机器码段与只读数据段摘要一致。源码包 SHA-256 为 `b7d395ca6acee731da68ab1d32fd2f34a955f3f9997bdc0b797eb3e07818e1d7`。[对应源码](https://github.com/wu-zhonghua/Termove-Releases/releases/download/v0.14.17/Termove-Android-source.tar.gz) |
| 桌面更新 | 在本机用项目的 electron-updater、模拟当前版本 0.14.16 和三种平台，三次真实公网检查均发现 0.14.17，且由解析出的新地址读到了安装文件。另实际打出本机 ARM64 ZIP 和 blockmap，检查包内 `app-update.yml` 指向公开源，含声明 ZIP，应用归档中 source map 数为 0。桌面 204 项测试、TypeScript 和 release workflow 的 actionlint 通过。Windows、Linux 没有在实机安装。 |
| 测试发布 | 在本机用变更后的发布脚本走过真实 GitHub 草稿上传。演练组合使用历史桌面构建产物、现有 Termove APK 和从当前提交打出的对应源码，校验三个平台的更新清单和草稿内全部 31 项的 SHA-256。草稿始终仅维护者可见。实测发现 GitHub 通常在草稿阶段尚未创建标签，清理逻辑已修正，并在真实草稿上复测成功。此次没有推送主仓库的 workflow 或 tag，完整 Actions 构建矩阵由验收者在网页演练。 |

### 私有仓库 Actions 用量估算

最近成功的 Android 六个 Ubuntu job 合计 35 分钟，Desktop checks 约 3 分钟。原正式发布实测 macOS 18、Windows 20、Linux 10、汇总 1 分钟。新流程另预算 Ubuntu 6–12 分钟打两种 APK、归档源码和传输，本次估计一次发布共 55–61 个 runner 分钟。并行作业分别计时。私有 runner 的 CPU、缓存、签名重试都会影响实耗。[Android 样本](https://github.com/wu-zhonghua/Termove/actions/runs/47987824048) · [Desktop 样本](https://github.com/wu-zhonghua/Termove/actions/runs/47971284846) · [发布样本](https://github.com/wu-zhonghua/Termove/actions/runs/47642175065)

按两套检查都触发的 20 次提交/月估算，普通检查约 760 个 Linux 分钟。按标准私有 runner 单价 Linux $0.006、Windows $0.010、macOS $0.062/分钟，20 次提交加一次发布约占 $5.98–6.01 的月度计算额度。以个人 Free 的 $12/月、500 MB 制品存储为例，每月约 47 次这样的提交加一次发布即可能用完计算额度。PR 与 push 重复触发、重跑、其他仓库或工作流会更早耗尽额度。发布中间制品达数 GB，已设为保留 1 天，普通 Android CI 制品仍按现有设置累计。账号实际套餐和剩余额度由所有者查看 Billing。本次没有启用付费服务。[GitHub 额度与存储](https://docs.github.com/en/billing/concepts/product-billing/github-actions) · [runner 单价](https://docs.github.com/en/billing/reference/actions-runner-pricing)

现有额外工作流会显著改变预算。一次桌面代码 push 实测 CodeQL 两项合计 10 个 Linux 分钟，TestDriver 构建 16 个 Windows 分钟，其后续 run 约 1 个 Linux 加 1 个 Windows 分钟。每日定时 TestDriver 构建样本为 18 个 Windows 分钟，每周定时 CodeQL 样本为 11 个 Linux 分钟。若 20 次提交全部触发这些检查，再按 30 次每日任务、4 次每周任务和一次正式 tag 估算，合计约 **2,040 个 runner 分钟、$17 的计算用量**，会超过个人 Free 的 $12。这里按现有公开作业时长推算，私有仓库实际可用的扫描功能、预算和重跑次数以所有者设置为准。[CodeQL 样本](https://github.com/wu-zhonghua/Termove/actions/runs/47970569986) · [TestDriver 提交样本](https://github.com/wu-zhonghua/Termove/actions/runs/47970570010) · [定时构建样本](https://github.com/wu-zhonghua/Termove/actions/runs/47733882546)

### 需要用户或验收者操作

1. 所有者在个人设置创建仅限 `wu-zhonghua/Termove-Releases` 的 fine-grained token，给 Contents 读写权限。到主仓库 Settings → Secrets and variables → Actions 保存为 `PUBLIC_RELEASE_TOKEN`。正式发布还需在同处保存 `ANDROID_DEBUG_KEYSTORE_BASE64`，使用固定的发行调试签名库，保证同一安卓应用可以覆盖升级。详细操作见[发布手册](../../apps/desktop/RELEASES.md)。
2. 验收者将本地改动提交、推送后，在 Actions → Build Helper → Run workflow 选默认分支，`release_tag` 留空。确认四个平台构建成功、源码与许可证在草稿校验中通过、末步清理成功。再检查公开版本和官网。这次没有在主仓库提交、推送、创建分支或打 tag。
3. 所有公网检查通过后，**仅由验收者**更改主仓库可见性。改完用未登录窗口确认主仓库不可读，重新核对公开版本、源码、更新清单、官网下载，再在私有仓库运行 Android 和 Desktop checks。
4. 公司站另行处理。只读核对发现 `~/project/nanming/tools/build.mjs` 的 FAQ 及生成的 `site/llms.txt` 仍有 TermBay 源码在 GitHub、尚无公开版本等旧说法和链接。本次没有改动公司站。

## 验收记录（验收者填写）

2026-12-08 验收（Claude）：

- 做到：主仓库已改为私有。可见性在 Chrome 里由验收者更改，所有者完成了 GitHub 身份确认。未登录访问 `github.com/wu-zhonghua/Termove` 和 `api.github.com/repos/wu-zhonghua/Termove` 都返回 404。改之前确认过没有 fork。
- 做到：未登录时公开发行仓库照常可用。版本页返回 200；`releases/latest/download/latest-mac.yml` 返回 200，新的更新源可读，下一版起的桌面版从这里拿更新。
- 做到：官网八个下载链接（两个 dmg、两个 APK、exe、deb、AppImage）请求首字节都返回 206，旧域名 termbay. 也返回 206。安卓对应源码 `Termove-Android-source.tar.gz` 和 `Termove-desktop-notices.zip` 也返回 206。
- 做到：用户在主仓库 Actions secrets 存了 `PUBLIC_RELEASE_TOKEN`（只能写 Termove-Releases）和 `ANDROID_DEBUG_KEYSTORE_BASE64`，验收者在页面上确认两个名字都在。
- 做到：Build Helper 手动演练 [#15](https://github.com/wu-zhonghua/Termove/actions/runs/48003699816)，main @ d6559312，`release_tag` 留空，在私有仓库跑完全部成功，耗时 21 分 10 秒。macOS、Linux、Windows 三个桌面构建和 build-android 都成功，两个 APK 的 Gradle `assembleDebug` 都通过。create-release 的"Verify and publish release assets"在 Termove-Releases 建了草稿 `untagged-cbe22c7ed207aa76da10` 并通过校验，"Remove verification draft"成功。之后登录访问这个草稿地址返回 404，发行仓库里只剩正式版 v0.14.17，没有残留草稿。这次演练是在存签名库之前开始的，所以没用上固定签名；正式 tag 发布时 workflow 会强制要求这个 secret。
- 做到：演练后未登录复查，官网 9 个下载链接（含安卓源码和桌面许可证包）和 `latest-mac.yml`、`latest.yml` 都返回 206，公开版本没有被改动。
- 需要用户：0.14.17 及更早的桌面版仍指向旧仓库地址，现在拿不到更新，要从官网手动装一次新版。
- 需要用户：PUBLIC_RELEASE_TOKEN 第一次的值被贴进过聊天，建议重新生成并更新这个 secret。
- CI：用户决定不再用 GitHub 跑测试，测试只在 Mac mini 上本地跑。主仓库的 Android、Desktop checks、CodeQL、TestDriver.ai Build、TestDriver.ai Run、Merge Gatekeeper 已在 GitHub 上停用（只是停用，没删文件）。Build Helper、Publish Release、Bump Version 保留；Copilot Setup Steps 没停用，它只在自身文件改动时运行。
- 结论：验收通过。源码私有，发布、下载、更新和 GPL 源码照常公开。
