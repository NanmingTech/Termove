# 改名 Termove：TermBay 一个不留，仓库、官网、安卓、桌面、远程主机、文档和本机目录全部换成 Termove（2 个阶段）

- 状态：阶段 1 验收通过（已上线；反馈收件和实机 5 项待用户确认）
- 日期：2026-12-07
- 上一份：无（改名的前两轮见 [2026-12-06-07](2026-12-06-07-termbay-rebrand.md)、[2026-12-06-08](2026-12-06-08-remove-waddle-name.md)、[2026-12-06-09](2026-12-06-09-android-ci-green-after-rename.md)）
- 涉及：安卓、桌面端（macOS、Windows、Linux）、远程主机、官网、桌面文档站、GitHub 仓库、Mac mini 上的项目目录、本机安装和模拟器

## 现在的样子

2026-12-06 刚把 Waddle 改成 TermBay（07、08、09）。2026-12-07 发现 TermBay 这个名字已经有同类产品在用：GitHub 上的 `termbay/termbay` 是一个 AI 终端，`termbay.com` 是一个把 Claude Code、Codex 等工具排在一起的桌面应用。搜 TermBay 会和它们混在一起。

现在仓库、官网 `termbay.nanmingtech.com`、Cloudflare 上的官网项目 `termbay-website`、安卓应用标识 `dev.termbay.mobile`、桌面和远程主机上的数据目录和内部名称、终端命令（如 `termbay-open`、`termbay-pkg`、`codex --termbay-chat`）、环境变量、主标（按「港湾（Bay）」画的）、GitHub 仓库 `wu-zhonghua/TermBay`、Mac mini 上的项目目录 `~/project/TermBay`、模拟器 `TermBay_API_35`、本机装的 `/Applications/TermBay.app`，用的都是 TermBay。

另外几件要知道的事（Codex 2026-12-07 核对过）：

- 已经公开发布的 v0.14.17（GitHub Release）里，安卓包的标识还是 `dev.waddle.android`，桌面应用的标识也还是 Waddle 时期的，装上后显示 TermBay。官网的下载按钮、下载统计（10）指向这一版的附件，附件已经有人下载过。
- 工作区里有 09、10、12 已实现、还没验收和提交的改动。
- 有一个很小的同名项目：npm 上的 `termove` 包和 GitHub 上的 `anthonyshew/termove`（在终端里播放代码演示）。用户已经知道，决定照用 Termove。

## 要做什么

用户 2026-12-07 决定：产品改名 **Termove**（term + move：终端跟着人在设备之间走），主打「电脑上开的 AI 会话，换到手机、换到另一台电脑接着用」。跟 08 一样，旧名一个不留：用户在手机、电脑、远程主机上，翻源码、看文档、上官网、上 GitHub 时，都不应再看到 TermBay（「不做」里列出的除外）。

### 阶段 1：全部改名，主标出候选稿

1. **名字**：各处显示的名字是 Termove，写法统一（T 大写，其余小写）。
2. **主标候选稿**：现在的主标是按「港湾」画的，跟新名字对不上了。出 3 个候选，表达「在设备之间接着用」，尽量保留现在终端提示符的辨识度。每个候选都要能看出：16 px 和 32 px 的 favicon、手机桌面图标、Mac 程序坞图标、深色底和浅色底下的样子，并排放在一页里给用户选。这个阶段各处先用现在的图形（文件和名字换成 Termove 的），**用户选定之后再在阶段 2 铺开**。
3. **安卓**：应用标识换成 `dev.termove.mobile`（用户 2026-12-07 选定）。新版装上是一个新应用，不接旧应用的文件、登录和 Key，旧应用由用户自己卸载；从 `dev.waddle.android`（公开版）和 `dev.termbay.mobile` 装过的手机上，新旧应用都能同时装着、互不影响。终端、AI、文件、Python、pip、`pkg` 装的软件包、SSH、Codex、远程连接等现有功能都照常能用，两种发行版各自的 Codex 行为不变。以后新版覆盖安装 Termove，数据都在。
4. **桌面端**：本机的数据、设置、标签和会话、已保存的主机、AI 配置、加密保存的 Key，升级后全部还在，并且能真的用起来（比如用 Key 调一次模型）。要能接上三种旧数据：只用过 Waddle 版的；用的是公开版 v0.14.17（显示 TermBay、数据还是 Waddle 名）的；用过 08 迁移后的 TermBay 版的。迁移中途出问题（旧版还开着、钥匙串拒绝授权、迁移中断、新旧两边有同名的东西）时，原数据不丢，能重试，用户看得懂提示。存放位置和各种内部名称换成 Termove 的，升级完本机不再留下 TermBay（和 Waddle）名称的目录和文件。
5. **远程主机**：桌面端和安卓连上远程主机后，装到对方机器上的组件、目录和会话记录用 Termove 的名称。以前装过 TermBay 名组件的主机，再连接时把旧名的东西换掉；**还在运行的持久会话必须能接上**，接上的是原来那个进程（输出接着往下走），不是新开一个。旧桌面版还开着、两端同时连、装组件中断这类情况，有明确提示，重试不杀掉正在跑的会话。已经结束的会话、主机重启过的，不要求恢复。
6. **终端里的命令和参数**：termbay 开头的命令、参数、环境变量、配置文件名去掉，只留 Termove 的。
7. **源码和文档**：源码、测试、脚本、构建参数和开关、各处 README、`AGENTS.md`、`CLAUDE.md`、`.claude/skills/`、`protocols/`、`docs/`（含品牌目录）、桌面文档站及其域名设置、内嵌帮助、官网代码和说明、安装包和可执行文件的名字和图标、官网截图里看得见的名字，除「不做」列出的以外，不再出现 TermBay。还没实现的需求文档（状态是「待实现」的，比如 [11](2026-12-06-11-website-sync-takeover-downloads.md)、[2026-11-24-01](2026-11-24-01-android-ci-green-international.md)）里的名字和网址也跟着换。历史文档里指向会被改名、移走的文件（比如主标图片）的链接，不能悄悄变成死链。
   - 为了接上旧数据、旧组件，代码里必须认得旧名的地方可以保留，直接写清楚，不用拆字符串躲搜索；这些地方在实现说明里逐个列出用途。
8. **GitHub 仓库**：`wu-zhonghua/TermBay` 改名为 `wu-zhonghua/Termove`，旧地址仍能跳到新仓库；仓库简介、主页链接（新官网）、话题填上；本机仓库的远程地址换成新地址，`.claude/skills/dev` 里写死的推送地址、CI 查询地址、工作目录跟着换。已经发布的 v0.14.17 附件照常能下载（旧的下载链接也能用）。
9. **官网**：新网址 `termove.nanmingtech.com`，国际版、国内版、中英文页面都能打开；Cloudflare 上的官网项目换成 Termove 名称。`termbay.nanmingtech.com` 和 `waddle.nanmingtech.com` 的所有页面（包括旧的 `.html` 地址、带推广参数的地址）一次 301 到新官网对应页面，保留查询参数；不存在的地址最后是 404。
   - 下载：按钮照常下载到 v0.14.17 的真实附件；在下载旁边如实写一句：当前下载的是南溟科技发布的 v0.14.17，装上后显示的名字是 TermBay（等 Termove 版发布了再改）。
   - 10 的下载统计在新网址上照常记，报表能把改名前（`termbay`）和改名后的数据一起看；以前发出去的推广标签照常归因。
   - 12 的意见反馈在新网址的国际版、国内版各发一次，邮箱能收到；还开着旧页面的人点发送，也有明确结果，不会悄悄丢掉。
   - 新站全部验过以后，再把旧域名转过去，再删旧项目。用户已同意这次部署（2026-12-07）。
10. **Mac mini 本机**：
    - 项目目录 `~/project/TermBay` 原地改名为 `~/project/Termove`。改名前先让用着这个目录的程序和会话停下或交接；改完以后，Codex 和 Claude 在新目录里能接着工作，以前的对话记录还能找到。
    - 模拟器 `TermBay_API_35` 改名为 `Termove_API_35`，里面原来装的应用、用户文件、装过的工具都还在；冷启动、重启都正常；`Youzai_API_35` 不受影响。
    - `/Applications/TermBay.app` 换成新构建的 Termove 桌面版，用户的数据按第 4 条迁过去。
11. **跟 09、10、12 的关系**：就在现在的工作区上做。09、10、12 已实现、未验收的改动保留，跟着一起改名，之后照常验收。11 在本需求之后做；搜索引擎和大模型优化按 [2026-12-07-02](2026-12-07-02-website-seo-geo-termove.md) 在本需求之后做。

### 阶段 2：铺开选定的主标

12. 用户从阶段 1 的候选里选一个（或提修改意见）后，官网、分享图、favicon、安卓（含自适应图标、单色通知图标）、桌面（macOS、Windows、Linux 的应用和安装包图标）、文档站全部换成这个主标，在各处一眼能认出是同一个产品。

## 不做

- 不改 git 提交历史。
- 不改已经实现的需求文档（状态不是「待实现」的）和它们的验收记录、历史截图、CI 链接，它们是当时的记录；原始许可证和上游出处不动。
- 不迁移安卓旧应用的数据；不替用户卸载旧应用。
- 不去掉旧域名的跳转。
- 官网上不写「以前叫 TermBay」，也不把 TermBay、Termova、TermRover、npm 的 `termove` 写进任何别名或关联里：别人也叫这些名字，写了反而让搜索引擎和大模型把我们和他们混在一起。下载旁边那句如实的版本说明除外。
- 不发布新版本、不打 tag；不 commit、不 push（推送由验收者做）。
- 搜索引擎和大模型优化不在这份里做，见 [2026-12-07-02](2026-12-07-02-website-seo-geo-termove.md)。
- 不改别的仓库：公司主页 `~/project/nanming`（官网文案、`llms.txt`、访问统计脚本）和 `~/project/site-dashboard`（数据面板）里的 TermBay，在实现说明里列出来，由验收者另外处理。
- 小红书、X 上的帖子和草稿不在这份里改。
- 不读、不搬用户的个人文件、对话原文和密钥内容。

## 怎样算做好

阶段 1：

- **搜旧名**：在仓库里不分大小写搜 termbay，文件名、文件内容、隐藏配置都搜，只剩「不做」里那些历史文档、旧域名跳转、下载旁边的版本说明，以及实现说明里逐个列出用途的旧名识别处。再抽查安卓和桌面的安装包、官网截图、运行起来的界面，也看不到 TermBay。
- **主标候选**：一页里并排看到 3 个候选在各种尺寸和深浅底下的样子，用户能选。
- **安卓**（模拟器，两种发行版）：新包装上后显示 Termove，标识是 `dev.termove.mobile`；终端、AI 入口、文件、Python 子进程、pip、`pkg` 装软件包（Node、FFmpeg、SSH、NumPy、zip）、Codex、远程连接照常能用；新应用的目录、文件名、终端命令、设置和通知里找不到 termbay；`dev.waddle.android`、`dev.termbay.mobile` 如果还装着，互不影响；新版覆盖装一次 Termove，数据都在。Fold7 上由用户确认。
- **macOS**：三种旧数据各拿一份副本（只用过 Waddle 的、公开版 v0.14.17 的、08 迁移过的 TermBay 的）升级：正式版和开发版各启动两次，数据库完好、各表行数和迁移前一样，标签、会话、已保存主机、设置、AI 配置都在，用保存的 Key 调一次模型能成功；四种出问题的情况（旧版还开着、钥匙串拒绝、迁移中断、同名冲突）原数据都在、能重试。用户目录、应用数据、临时目录里不再出现 termbay、waddle 名称的目录和文件；终端里打 termbay 开头的命令提示找不到。在 Finder 里打开打包好的 Termove 应用，权限提示正常。Windows、Linux 看 CI，另由用户在对应系统上看。
- **远程主机**：在一台隔离的测试主机上，用 TermBay 版的组件启动一个一直在输出的任务，记下会话、进程和输出；用新版桌面和安卓分别连上去，再互相接管，直连、经 Mac 跳板、Mac 本机三条路都走一遍：还是原来那个进程在接着输出，只有一个控制者能输入，会话记录只有一条，主机指纹校验照常；连完后对方主目录和临时目录下没有旧名目录。用户的真实主机由用户选一台再看。
- **官网**：`termove.nanmingtech.com` 两个渠道的中英文页面返回 200，页面里没有 termbay（下载旁的版本说明除外）；两个旧域名的首页、中文页、国内页、旧 `.html` 地址、带推广参数的地址都一次 301 到新官网对应页面并保留参数，不存在的地址最后是 404；Cloudflare 上官网项目是 Termove 名称，旧项目已删除；新网址上每个下载按钮都下到 v0.14.17 的真实附件，点一次统计里只多一条，报表里改名前后的数据都在；国际版、国内版各发一次反馈，用户确认邮箱收到。
- **GitHub**：`https://github.com/wu-zhonghua/Termove` 能打开，旧地址跳过去，仓库还是同一个（编号、提交、tag、Release 都在）；本机用新地址能推；v0.14.17 的附件和旧下载链接照常能下。
- **Mac mini 本机**：项目在 `~/project/Termove`。改名目录这一步前后，提交位置、暂存和未暂存的改动、未跟踪的文件一个不差（改名前后各记一份清单对比）；Codex 和 Claude 在新目录里能接着工作，以前的对话记录能找到。模拟器叫 `Termove_API_35`，原来的应用、文件、工具都在，冷启动、重启正常，`Youzai_API_35` 照常。`/Applications` 里是 Termove。
- **09、10、12**：改名之后，这三份「怎样算做好」里的结果照常能做到（在实现说明里逐份写一句）。
- **CI**：验收者推送之后，GitHub 上 Android 两种构建、国内版和国际版的允许、拒绝四组设备测试、Desktop checks 都通过（结果和链接记在验收记录里，跳过的写原因）。

阶段 2：

- 官网、分享图、favicon、安卓桌面图标和通知图标、macOS 程序坞、Windows 和 Linux 的应用和安装包图标、文档站，都是用户选定的主标；16 px、32 px 和深浅底下都清楚；放在一起看是同一个产品。

---

## 实现说明（实现者填写）

### 阶段 1 实现和试用

- 安卓的应用标识为 `dev.termove.mobile`。在 `apps/android` 运行 `./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug` 构建国际版，国内版追加 `-PtermoveDistribution=domestic`。可在仓库根目录用 `adb install -r artifacts/termove/Termove-international-debug.apk` 或对应的 `Termove-domestic-debug.apk` 安装。两种渠道共用新标识，两个历史标识都可并存。国际版带 Codex，国内版保留模型配置入口。终端命令、环境变量、运行时、通知、设置、脚本、CI 和本地修改的 vendored 代码出处说明已更新。
- 桌面程序、终端集成、持久会话组件、应用包和文档站已改名。旧数据库、配置、锁和 Unix socket 迁到新位置；活动会话保留原 socket 和 PTY。数据库第 13 次迁移更新应用生成的主机引用和图标。桌面正式版和开发版分别迁移；加密配置先用旧产品的系统钥匙串身份打开，再用新身份加密，验证可解密后原子替换。重试时先检查锁、冲突和迁移标记。macOS 首启有时会先写入新偏好文件，只在两份偏好相同或仅 StoreKit 轮询时间不同的情况下自动清理重复文件。
- 官网、下载与反馈 Worker、两版桌面帮助、各端构建和仓库协作说明均已更新。官网重拍九张截图（桌面工作区和 AI、手机两个渠道的终端与 AI 等），来源、尺寸、SHA-256 在 `apps/website/assets/screenshots.json`。从 `apps/website` 运行 `npm run preview` 看国际版，`npm run preview:domestic` 看国内版。两套站点能独立构建，公开和内嵌桌面文档站也已构建通过。
- 主标在[候选对照页](../brand/termove/candidates/index.html)并排展示，另有[整页预览图](../brand/termove/candidates/comparison.png)。A「接力」、B「换屏」、C「续行」各有深浅底、16/32 px、手机和 Dock 示意。产品继续使用原图形和新的 Termove 字标，等用户选稿、阶段 1 验收后再应用候选。
- GitHub 实际改名为 [wu-zhonghua/Termove](https://github.com/wu-zhonghua/Termove)，仓库 ID 为 `1273013761`。简介、主页、话题和本机 origin 已更新；新旧 HTTPS 地址、SSH 地址读到同一 main 和 v0.14.17，七个历史安装包各从新旧地址都取得 HTTP 200。Git 索引保留原有暂存内容，工作区在原 main 上继续修改。

### 本机验证

| 项目 | 实际结果 |
| --- | --- |
| Android | API 35 模拟器。两版 Gradle 构建、单测和 lint 均通过。两版各跑通知允许和拒绝，两种渠道共四组设备测试均报告 80 项通过（含按参数跳过的用例），两版另跑联网装包，验证 Node/npm、FFmpeg、SSH、NumPy、pip、zip 等。国内版另验覆盖安装后的包与用户数据保留及重置。两个旧包均保留；APK 压缩包未发现旧名条目。 |
| AVD | 原模拟器磁盘先离线克隆，再原地改名为 `Termove_API_35`。冷启动和重启前后，原有三个第三方应用清单及两个旧应用的 home 文件和工具计数相符；`Youzai_API_35` 保留。 |
| macOS | ARM64 签名构建。Waddle、公开版 v0.14.17、08 后的 TermBay 三组测试配置分别按正式和开发目录重复迁移两次，11 张表、对象 ID、主机引用、用户写入的文字和 SQLite 完整性均已核对；另用公开版的演示数据库核对 12 张表，并从打包应用打开原工作区。开发版用两代身份的测试密文实际请求带鉴权的本机模型接口，各两次。桌面 Go 测试、TypeScript 检查、204 项前端单测、共享 Go 模块测试通过。 |
| SSH | 在隔离的 SSH 主机安装旧组件、启动带标记的 shell。桌面和安卓分别实测直连、经 Mac 跳板、Mac 本机；安卓设备用例接回旧会话，桌面测试核对 shell 状态、断开接回、主机指纹和跳板独立认证。另以三份独立的旧组件主机分别验证桌面 → 安卓 → 桌面双向接管，三条路径的 PID、环境变量和唯一会话记录均一致。 |
| 官网 | 四份页面本地构建、25 项自动化测试通过。覆盖两个旧域名的单跳 301、保留查询、国内路径、旧下载路径、两个站点标识合并统计和旧页面反馈 POST。线上事项见下。 |

本机已通过 LaunchServices 实际打开签名的 `/Applications/Termove.app`。真实旧数据库由 schema 11 升到 13，完整性检查返回 `ok`，原工作区、标签、区块和任务的 ID 均保留。已将旧程序包归档至忽略提交的 `artifacts/termove/previous-macos/`，并用程序迁移了最后一处旧开发版缓存。可在 Finder 的「应用程序」打开 Termove 查看原工作区。正式版用另一签名身份生成的临时旧密文复测时，系统钥匙串返回 `errSecInteractionNotAllowed (-25308)`；此项仍需用户在可交互的图形会话里允许访问，并实际请求一次模型。开发版的成功记录不能代替这项确认。

### 搜旧名时保留的识别处

| 位置 | 用途 |
| --- | --- |
| `apps/android/…/remote/RemoteConnection.kt` | 识别远程主机上两代旧组件目录，触发更新。 |
| `protocols/sessionhost/migration/{migration,desktop,config}.go` | 识别旧目录、数据库、锁、日志、socket、系统偏好、保存的主机别名和跳板；只迁移应用拥有的名称。对应 `desktop_test.go` 检验原数据保留及冲突重试。 |
| `apps/desktop/emain/keyringmigration.ts` | 保存两个旧产品身份，供 Electron 查找旧钥匙串；`emain-platform.ts` 复用这份列表定位各平台旧数据。 |
| `apps/desktop/db/migrations-wstore/000012_product_names.up.sql`、`000013_termove_names.up.sql` | 保留已经执行过的第 12 次迁移；第 13 次只改持久化对象中应用生成的名称。 |
| `apps/desktop/scripts/session-ssh-smoke.py` | 用真正的旧组件路径搭建隔离测试主机。 |
| `apps/website/cloudflare/_worker.js`、`scripts/verify-online.py` | 路由两个旧域名，接受旧推广标签和已打开旧网页的反馈；验证原下载文件与重定向。 |
| `apps/website/src/{downloads,content}.mjs`、`scripts/downloads.mjs` | 映射 v0.14.17 不可变的真实附件、兼容旧下载 URL，在按钮旁写明安装显示名，并合并新旧站点与文件名的统计。 |
| `apps/website/tests/{build,downloads,feedback}.test.mjs` | 回归验证发布附件名、历史下载和旧域名反馈表单。 |
| `docs/brand/termbay/termbay.svg` | 历史需求 07 的相对链接，指向新品牌目录的原图形。已实现需求、原许可证、历史截图和验收记录保留。待实现的 SEO 需求中的同名项目说明是需求约束。 |

### 与 09、10、12 的交接

- **09 Android CI**：工作流、Gradle 参数、测试类和包名已同步；已完成本机构建与允许、拒绝四组设备回归。四组 GitHub 设备矩阵及 Desktop checks 等验收者推送后记录链接。
- **10 下载统计**：读同一个分析数据集，国际、国内的历史站点标识都纳入报表，同一已发布附件的新旧点击合并。实际 Release 链接已验证，新域名的逐按钮点击增量尚待验证，基线见下。
- **12 意见反馈**：新站两种语言与渠道保留独立入口；旧页面 POST 先提交并给出明确结果。用户已确认配置三个发信 Secret，生产试投结果见下。
- 公司主页 `~/project/nanming` 的产品文案、`llms.txt`、访问统计脚本，以及 `~/project/site-dashboard` 的站点标识和面板显示名，交验收者单独处理。Fold7、Windows/Linux 实机、用户选定的 SSH 主机及个人模型服务也由验收者或用户确认。运行过的本机模型测试只使用临时测试凭据。

### Mac mini 项目交接

项目已原地改名为 `~/project/Termove`。改名前后两份清单在 `artifacts/codex/2026-12-07-01-termove-rename/{before-directory-move,after-directory-move}.json`；目录 inode、main/HEAD、暂存和未暂存的二进制差异、工作区清单及未跟踪文件哈希逐项相同。模拟器从临时目录重新启动，项目工具进程随原目录 inode 交接。新目录已实际运行 Codex 和 Claude 的版本命令。`cd ~/project/Termove` 后，`codex resume --all -C "$PWD"` 可跨旧目录查找记录；Claude 的新项目索引链接到原项目记录，可用 `claude --resume` 选择。只核对了索引条数和目录项，没有打开对话原文。

### 公开部署和交接状态

以下时间均为新加坡时间（UTC+8）。用户于 2026-12-07 授权 Cloudflare 生产上线，随后确认已在新项目 Production 配置三个发信 Secret。

| 步骤 | 生产实测结果 |
| --- | --- |
| 1. 新项目、数据集、发信配置与域名 | Cloudflare Pages API 创建 `termove-website` 返回 HTTP 200，回读项目也返回 200。生产分支为 `main`，生产绑定 `VISITS` 指向原项目使用的 `nanming_site_visits`。用户确认配置后，重新构建两个渠道，25 项测试通过。Wrangler 4.171.0 已将 24 个文件和 Worker 发布到生产，部署地址为 <https://a941ca5b.termove-website.pages.dev>。创建新域名绑定和代理 CNAME 均返回 HTTP 200，CNAME 指向 `termove-website.pages.dev`。23:40:42 回读域名状态为 `active`，正式域名的 TLS 校验通过。 |
| 2. 新域名页面 | 正式站 <https://termove.nanmingtech.com/> 的 `/`、`/zh`、`/domestic/`、`/domestic/zh` 四页直接 GET 均为 HTTP 200。四份 HTML 分别只在下载旁的 v0.14.17 版本说明出现一次 TermBay。两渠道的公网文件与本地构建逐字节相同，两个渠道的不存在页面均返回 404。 |
| 2. 下载与报表 | 四页共 26 个按钮（国际版每页 7 个，国内版每页 6 个）。各按钮 HEAD 均返回 302，Location 对应 GitHub v0.14.17 的真实附件名。以 `utm_source=x&utm_medium=social&utm_campaign=termbay` 打开四页，26 个下载链接均保留这三个参数。按报表相同口径查询近 7 天非爬虫下载，基线为 `termbay` 72、`termbay-cn` 8、`termove` 2、`termove-cn` 无记录。新站这组推广参数的下载基线为 0。本轮仅作 HEAD 探测，实际 GET 下载 0 次，逐按钮 +1 和点击后的合并报表待验。 |
| 2. 意见反馈（阻塞） | 2026-12-07 23:41:21 向国际版英文表单 `https://termove.nanmingtech.com/feedback/en` 提交一次，23:41:23 返回 HTTP 503。未取得表示邮件已被接受的 303，发出时间和收件均无法确认。国内版未提交，无发出时间。 |
| 3. 旧域名跳转 | 第 2 步未通过，本轮未切换。23:07 交接时，`termbay.nanmingtech.com`、`waddle.nanmingtech.com` 均绑定旧项目，代理 CNAME 均指向 `termbay-website.pages.dev`。迁往新站后的单跳 301、查询参数保留和最终 404 待验。 |
| 4. 旧项目清理 | 23:07 交接时查询 `termbay-website` 返回 HTTP 200。本轮保留旧项目。 |

**2026-12-07 反馈 503 复查**

| 步骤 | 本轮生产结果（新加坡时间） |
| --- | --- |
| 1. 部署诊断 | 25 项官网测试通过，国际版和国内版均重新构建。Wrangler 4.171.0 发布到 [生产部署 5cc16ced](https://5cc16ced.termove-website.pages.dev)。API 回读确认正式域名指向该部署，三个发信绑定的类型均为 `secret_text`。反馈失败时，Worker 记录固定的失败环节、原因类别及可用的数字协议码。日志排除表单内容、邮箱、密码、密钥及 SMTP 回复原文。 |
| 2. 国际版英文反馈 | 23:51:03 提交，23:51:05 收到 HTTP 503，首条日志连接未捕获对应事件。确认实时日志已收到正式域名的只读请求后，23:53:46 再次提交，23:53:48 收到 HTTP 503 和表单重试页。同次 POST 的日志为 `feedback_failure`，`stage=smtp_auth`、`reason=rejected`、`code=535`、`enhancedCode=5.7.8`。Worker 已通过 TLS 连接 Gmail 并完成 EHLO，Gmail 拒绝了 AUTH PLAIN 登录。邮件正文尚未发送。23:41:21 的原请求没有分步日志，以上原因由本轮复现确认。 |
| 2. 两渠道收件、下载和报表 | 国际版没有成功发出时间，国内版尚未提交。逐按钮实际 GET、每点一次只增加一条及点击后的新旧站合并报表均待验。上表中的 HEAD 检查和基线仍为最近一次下载验证。 |
| 3–4. 旧域名和旧项目 | 本轮未切换两个旧域名，未进行切换后的跳转验证，保留 `termbay-website`。 |

本次 503 为 12 月 7 日的历史记录。当前凭据配置和收件复测请按[南溟公共邮箱实现说明](2026-12-08-01-website-feedback-nanming-mail.md#实现说明实现者填写)操作。

### 2026-12-08 名称复查

- 桌面新手引导里的 shell 别名示例、`wsh` 命令帮助、诊断信息、SSH 和组件配置文档中的产品称呼已统一为 Termove。三种语言 README 的贡献指南链接和 ARM64 提示中的 FAQ 链接都已修正。可在桌面文档站打开 Connections、Configuration 和 FAQ 核对，实测 `wsh file --help` 的 info 子命令说明已显示 Termove。
- macOS 本地构建了公开文档站和桌面内嵌帮助，并核对生成页面中的 FAQ 锚点、客户端链接和 `wsh` 源码地址。官网 25 项测试、桌面 TypeScript 检查、Go 命令行测试与服务端编译通过。桌面前端 204 项最终全过，期间预览菜单用例两次触及 5 秒超时，按默认配置重跑通过。
- 线上只读复核了三个域名的首页。新官网返回 200，TermBay 旧域名返回 200，Waddle 旧域名仍 301 到 TermBay。生产反馈凭据更新和两渠道收件待确认，阶段 1 状态沿用上次记录。

### 2026-12-08 新域名逐按钮下载与合并报表

以下为新加坡时间。在生产部署 `c1ae8e73` 上，09:56:34 至 09:58:25 用独立的 macOS Chrome 会话打开正式域名的四页并逐一点击。26 次下载均完整读到文件，浏览器给出的文件名、字节数和 SHA-256 与 GitHub v0.14.17 对应附件全部相符。

| 实际页面 | 点击并校验通过 | Analytics Engine 新增记录 |
| --- | ---: | ---: |
| 国际英文 `/` | 7 | 7 |
| 国际中文 `/zh` | 7 | 7 |
| 国内英文 `/domestic/` | 6 | 6 |
| 国内中文 `/domestic/zh` | 6 | 6 |

四页均从 `?utm_source=x&utm_medium=social&utm_campaign=termbay` 进入。09:55:51 查询新站近 7 天该组标签的非爬虫下载，基线为零。09:59:34 按相同条件分组，26 条下载路径逐一与按钮清单匹配，每条的 `COUNT() = 1` 且 `SUM(_sample_interval) = 1`。按实际点击时间再核对，26 条均保留了三个标签。

从根目录运行 `node apps/website/scripts/downloads.mjs --days 7` 可复查滚动报表。本次四个站点标识的加权点击为旧国际版 `termbay` 76、旧国内版 `termbay-cn` 8、新国际版 `termove` 86、新国内版 `termove-cn` 26，共 **196**。正式报表按 UTC 日汇总为 12 月 6 日 34、7 日 120、8 日 42。按真实发行附件合并后，两个 macOS DMG 各 40、Linux AppImage 29、DEB 28、国内 APK 22、Windows EXE 21、国际 APK 16，同样合计 196。其中本次受控点击贡献 26。

阶段 1 第 2 步余下两渠道真实反馈和用户收件确认，凭据步骤见[邮件实现说明](2026-12-08-01-website-feedback-nanming-mail.md#实现说明实现者填写)。确认收件后从第 3 步迁移两个旧域名，验证单跳 301、查询参数及最终 404，再执行第 4 步清理旧项目。

### 2026-12-08 官网旧域名切换与旧项目删除

用户决定先上线官网，Lark 凭据和收件另行确认。以下为新加坡时间（UTC+8），沿用已上线的生产部署 `c1ae8e73`。

| 时间 | 生产操作与回读 |
| --- | --- |
| 10:15:43–10:15:48 | Pages API 回读新项目和部署。新官网四页直接 GET 均为 200，响应正文与本地两套构建逐字节相同。两个旧域名当时均绑定旧项目。 |
| 10:16:04–10:18:39 | 将 `termbay.nanmingtech.com` 从旧项目解绑、绑定到 `termove-website`，更新代理 CNAME 为 `termove-website.pages.dev`。三次写操作均返回 200，10:18:33 回读绑定为 `active`，随即通过下表全部 15 项。 |
| 10:18:55–10:21:28 | 对 `waddle.nanmingtech.com` 执行相同迁移。三次写操作均返回 200，10:21:23 回读为 `active`，随后 15 项全部通过。 |
| 10:21:44–10:21:51 | 回读旧项目已无自定义域名，新项目三个域名均为 `active`。10:21:49 对旧项目执行 Pages API `DELETE` 返回 200；10:21:50 按名称 `GET` 返回 404（Cloudflare 错误码 `8000007`）。10:21:51 再列出项目，确认 `termbay-website` 已消失，`termove-website` 仍在。 |
| 10:21:51–10:22:01 | 删除后再次 GET 新站四页，均为 200 且与构建一致。两个旧域名各重跑相同 15 项，30 项全部通过。 |

公网实测使用临时 Python 脚本。删除前分别运行 `python3 routes.py termbay` 和 `python3 routes.py waddle`，删除后运行 `python3 routes.py termove termbay waddle`。脚本逐次请求，先断言旧域名的状态为 301 且完整 `Location` 等于预期，再请求该地址并核对状态。下表列出每个旧域名的 15 项结果。

| 旧入口 | 每域名项数 | 新官网落点和结果 |
| --- | ---: | --- |
| `/`、`/zh`、`/domestic/`、`/domestic/zh`、`/domestic` | 5 | GET 一次 301 后为 200；最后一项直接到 `/domestic/`。 |
| `/index.html`、`/zh.html`、`/domestic/index.html`、`/domestic/zh.html` | 4 | 分别直接到 `/`、`/zh`、`/domestic/`、`/domestic/zh`，均为 200。 |
| 国际、国内的 `zh.html` 加推广参数 | 2 | 一次 301 后为 200，`?utm_source=x&utm_medium=social&utm_campaign=termbay` 逐字保留。 |
| 国际、国内各一个不存在的地址，加同一组推广参数 | 2 | 一次 301 到新域名相同路径，参数保留，最终为 404。 |
| `/download/en/v0.14.17/TermBay-international-debug.apk`、`/domestic/download/zh/v0.14.17/TermBay-domestic-debug.apk` 加同一组推广参数 | 2 | HEAD 一次 301 到新站相同下载路径并保留参数，再由下载入口 302 到 GitHub v0.14.17 对应的同名附件。HEAD 不计点击；实际文件校验见上一节。 |

可用以下命令复查旧中文页的一次跳转、落点和参数。将主机名替换为 `waddle.nanmingtech.com` 可复查另一个旧域名。

```sh
curl -sSL --max-redirs 1 -o /dev/null -w '%{num_redirects} %{http_code} %{url_effective}\n' \
  'https://termbay.nanmingtech.com/domestic/zh.html?utm_source=x&utm_medium=social&utm_campaign=termbay'
```

**待用户确认**

- 按[公共邮箱配置说明](2026-12-08-01-website-feedback-nanming-mail.md#实现说明实现者填写)在新项目 Production 配置 `FEEDBACK_LARK_APP_PASSWORD`。配置后由实现者重新部署，在国际英文和国内中文各发送一封，再由用户确认两封均进入 `hello@nanmingtech.com` 收件箱，并核对发件人及 Reply-To。
- 在 Fold7 验证新旧应用并存、Termove 的终端及覆盖安装后数据保留。在 Windows 和 Linux 实机确认升级后工作区、配置和已保存主机可用。
- 选一台自己的 SSH 主机，用新版接回原持久会话，确认原进程继续输出。在 macOS 图形会话允许正式版访问旧钥匙串，用迁移的 Key 实际调用一次模型。

## 验收记录（验收者填写）

验收者：Claude，2026-12-08（新加坡时间）。用户决定先上线，意见反馈的发信改 Lark 后稍后配置（见 [2026-12-08-01](2026-12-08-01-website-feedback-nanming-mail.md)）。

- **搜旧名**：做到。仓库内（不含历史需求文档）含 termbay 的 18 个文件与实现说明「搜旧名时保留的识别处」逐一对应；文件名只剩历史需求 07 引用的 `docs/brand/termbay/termbay.svg`。安装包抽查见实现说明。
- **主标候选**：做到。`docs/brand/termove/candidates/index.html` 并排 3 个候选，等用户选，阶段 2 的前提。
- **安卓**：模拟器两种发行版做到（实现说明）；Fold7 需要用户确认。
- **macOS**：迁移、开发版钥匙串、目录清理做到；正式版钥匙串返回 `-25308`，需要用户在 Mac mini 图形界面允许访问并调一次模型。Windows、Linux 看 CI，另需用户实机看。
- **远程主机**：隔离主机三条路径做到；用户真实主机需要用户选一台再看。
- **官网**：做到（除反馈收件）。2026-12-08 复测：`termove.nanmingtech.com` 四页 200；`termbay.`、`waddle.` 首页、中文、国内、旧路径一次 301 到新站对应页并保留参数，不存在的地址最后 404；`termbay-website` 已删除；26 个下载按钮逐个实测，每点一次统计只多一条。官网 `npm test` 0 失败。反馈收件等 Lark 凭据，见 2026-12-08-01。
- **GitHub**：做到。`github.com/wu-zhonghua/TermBay` 301 到 `wu-zhonghua/Termove`，本机用新地址推送。
- **Mac mini 本机**：做到（实现说明里的前后清单、`/Applications/Termove.app`、`Termove_API_35`）。
- **09、10、12**：09、10 做到；12 的收件等 2026-12-08-01。
- CI：见下方推送后的结果。
- 结论：阶段 1 官网、仓库、本机部分验收通过并已上线；反馈收件、Fold7、Windows/Linux 实机、用户 SSH 主机、正式版钥匙串 5 项待用户确认。阶段 2 等用户选主标。
