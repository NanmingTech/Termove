# 发布改成本地打包：安装包在我们自己的电脑上打，再传到 GitHub 的公开发布仓库，GitHub 上不再跑打包

- 状态：已实现
- 日期：2026-12-09
- 上一份：无（在 [2026-12-08-04](2026-12-08-04-windows-checks-and-release.md) 之后做：04 里 Alienware 本地打 Windows 安装包，是这份的一部分）
- 涉及：发布流程和说明；桌面端（macOS、Windows、Linux）和安卓的安装包；开发流程说明。不改 App 功能和官网

## 现在的样子

正式发布和发布演练都靠主仓库的 Build Helper，在 GitHub 上打出三个桌面平台和两个安卓 APK，再上传到公开的 Termove-Releases。主仓库 2026-12-08 改成私有后，Build Helper 打包时在 GitHub 上暂存的安装包开始占用账号的 Actions 存储额度。2026-12-08 那次发布演练之后，GitHub 来邮件说本月 0.5 GB 的 Actions 存储额度已经用完，到 2027-01-01 才重置。账号没绑卡、Actions 预算是 0 美元，所以不会扣钱。但本月再用 Build Helper 打包可能会被挡住，正式版本就发不出去。

安装包其实都能在我们自己的电脑上打出来：Mac mini 能打 macOS 和安卓，Alienware 能打 Windows（见 04）。往 GitHub Releases 上传安装包、让用户下载，不占 Actions 额度，也不收费。

## 要做什么

用户决定：**以后都在本地打包，GitHub 只负责存放安装包、提供下载。**

1. **所有安装包都在我们自己的电脑上打。** macOS 两种架构、Windows x64、Linux x86_64、安卓国内版和国际版 APK，以及每版附带的安卓对应源码包和桌面许可证文件，都在 Mac mini 或 Alienware 上打出来，不用 GitHub 的 Actions。签名不能比现在差：安卓继续用现在的固定签名密钥，已装的用户能直接覆盖升级；macOS 和 Windows 至少保持现在的签名状况。签名用的密钥和证书只放在本机，不进仓库，也不出现在日志和文档里。
2. **从本地把一个版本完整传到 Termove-Releases。** 一个固定、简单的做法：先放成草稿，核对附件清单齐全、每个文件和本地打出的一致，再公开。版本页、`releases/latest/download` 下的更新清单、官网下载链接，都和现在用 Build Helper 发出来的一样，已装的桌面端照常能检查到更新。中途失败能看出卡在哪一步，重来时不会留下半成品版本或重复附件。
3. **本地发布演练。** 和现在的 Build Helper 演练一样，能在本地做一次完整演练：打包、上传草稿、核对，最后删掉草稿和测试标签，正式版本不受影响。演练不花钱，也不占 GitHub 额度。
4. **GitHub 上不再跑打包。** 推版本标签、手动操作，都不会在 GitHub 上触发打包或任何占用 Actions 额度的任务。
5. **说明全部改成本地打包。** 发布说明、开发流程、实现者说明、仓库说明里：写清哪台电脑打哪些包、发布前要准备什么（包括签名密钥放在哪台电脑上）、一次正式发布和一次演练各怎么做、大约多久。去掉「在 GitHub 网页手动跑一次 Build Helper 打包演练」「约占用 1 美元免费额度」这类说法。Linux 照 04 的安排，实机试用放到最后，但 Linux 安装包这次也要在本地打出来，不能因此缺版本。

## 不做

- 不把安装包搬到 Cloudflare 或其他地方，下载照旧在 GitHub 的 Termove-Releases。
- 不改 App 的功能、界面和更新逻辑，不改官网（下载链接本来就指向 GitHub，应该不用动）。
- 不发正式版本、不打正式版本标签。演练用的草稿和测试标签做完要清掉。
- 不加任何可能收费的服务或设置；不重新打开 GitHub 上的测试。
- 不换安卓签名密钥。
- 不建分支、不切分支。

## 怎样算做好

- 在 Mac mini 和 Alienware 上照说明打出全部安装包：macOS 两种架构、Windows x64、Linux x86_64、安卓两个 APK，外加安卓源码包和桌面许可证文件，和现在公开版本页上的附件种类一一对得上。
- 在本地做一次完整发布演练：Termove-Releases 上出现草稿，附件齐全、和本地文件一致，然后草稿和测试标签被删掉；匿名打开 Termove-Releases，最新正式版本没变，原来的下载链接照常能下。实现者做一遍，把过程和耗时写进实现说明。
- 演练前后 GitHub 账号的 Actions 用量没有增加，Termove 主仓库的 Actions 里没有新的打包运行。
- 演练打出的安装包：macOS 版在 Mac mini、Windows 版在 Alienware 能装上、打开、开终端；安卓 APK 能覆盖安装在已装旧版的模拟器上。Linux 版的实机试用可以留给用户，写明。
- 发布说明、开发流程、实现者说明、仓库说明里已经没有靠 GitHub 打包、发布前在 GitHub 跑演练的说法；按新说明，不看别的资料也能完成一次正式发布。
- Mac mini 的 `python3 scripts/local-checks.py` 照常全部通过。

---

## 实现说明（实现者填写）

构建、传输和草稿命令见[本地发布手册](../../apps/desktop/RELEASES.md)。从仓库根目录执行 `python3 scripts/local-release.py build mac|android|windows|linux`（每次选一个平台）。按版本和源码提交归集四个目录，在 Mac mini 执行 `verify`、`rehearse`。正式版本另用 `publish`。每台机器记录 SHA-256；发布机检查附件全集、各更新渠道引用和 SHA-512，草稿再次核对 GitHub 的 SHA-256。上传失败保留可续传的正式草稿，演练有独立清理命令。

原有发布入口从工作流目录移除，历史测试定义移至 `.github/disabled-workflows/`。根 README、开发流程、实现者说明、发布手册及桌面发布专项测试已改用本地流程。12-08-03 的工作区改动保留，12-08-04 仍待实现。

### 分平台试用（Mac mini，macOS 26.3.1，arm64）

| 项目 | 实测结果 |
|---|---|
| macOS | 以 `7002c095`、版本 0.14.17 在本机打出 arm64/x64 的 DMG、ZIP 和四个 blockmap，三个渠道的 macOS 更新清单与桌面许可证 ZIP（2,205 项）均已归集。lipo 确认两套应用和各自后端均为目标架构，两套 .app 均通过深度签名校验。双架构采用 ad-hoc 签名。打包 11 分 32 秒，三份清单的大小和 SHA-512 均通过。ARM64 DMG 只读挂载后安装到临时目录，深度签名校验通过，独立配置启动后端并打开数据库，耗时 10 秒。通过该安装包中的 wsh 创建并接入真实 PTY，执行 `echo Termove-Mac-OK` 并读回结果，耗时 2 秒。图形窗口中手动新建终端、Intel 实机运行尚未验证。 |
| Android | 两种 ARM64 APK 和 GPL 对应源码包用时 57 秒。两份 APK 的签名都与从公开版本 SHA-256 确认过的 v0.14.17 原包一致。API 35 临时模拟器分别先装上一份同 ID 的国际版、国内版 Termove APK，写入私有标记文件，再分别 `adb install -r` 覆盖并读回标记，两项均通过，共 55 秒。公开版 TermBay 的 ID 是 `dev.waddle.android`，当前 Termove 的 ID 是 `dev.termove.mobile`，Android 对这两个 ID 分别安装；沿用签名不能跨 ID 原位升级。 |
| Windows x64（Alienware 会话回报） | 原生 Windows `main @ 7cfc0487` 的试验包打包 185.15 秒，核对附件、更新清单、后端 2.51 秒。两个 EXE 的 Authenticode 均为 NotSigned，检查 1.05 秒。覆盖安装退出码 0，10.34 秒。启动终端输出 `Termove-Windows-OK`，含取证 55.01 秒。打包相关回归 8 项通过，1.44 秒。六次尝试合计 12 分 23 秒。全程保留 Smart App Control。此包带当时工作区改动，不能作为统一快照的草稿附件。Windows 已验证可主动 SCP 到 Mac mini，无需 Windows 入站端口。 |
| 公开版本基线 | 匿名读取 Termove-Releases 的 Latest 为 v0.14.17，共 32 个附件。其中包含历史构建诊断文件 `builder-debug.yml`。本地正式流程与上一版发布脚本一样，只公开安装包、更新清单、blockmap 和两种许可归档，稳定版共 31 项。 |

用本地模拟的 GitHub 接口另测了 4 个发布分支：完整草稿核对后删除、错摘要中止并清理、中断后跳过已传文件并续传、拒绝碰其他来源草稿，均通过。模拟测试没有向 GitHub 上传文件。真实匿名抽查共 12 个下载入口，涵盖官网使用的两份 DMG、EXE、DEB、AppImage、两份 APK、源码、许可证和三个 latest 清单，均返回 HTTP 206，共 3.1 秒。

首轮 Mac mini 全套检查耗时 22 分 6 秒。国际版通知拒绝组的 `pythonDraftCanBeConfirmedAfterEditorScrollsOffscreen` 断言失败，其余项目通过。第二轮全套 33 分 43 秒，国际版两组均过，国内版拒绝通知组的 `interactiveMultilineHistoryExitAndCtrlDReturnToBash` 等待 Ctrl+D 返回 Bash 超时，其他项目通过。两轮均使用原测试。



### Windows / Alienware（2026-12-09）

已完成本机 Windows 打包入口修正和两轮安装包试装。`Taskfile.yml` 先清理再构建，避免并行依赖误用已删除的后端；Windows scaffold 使用 `npm.cmd` 并传播失败退出码；许可证步骤在 Windows 使用 `python`。`BUILD.md` 补充 Python 和 electron-builder Windows 工具缓存准备说明。使用 Node 22.23.5、Go 1.25.6、Zig 0.17.1、Task 3.55.0 和本机已有 Python 3.12.14。

在 `apps/desktop` 执行 `task package` 两次成功，分别耗时 184.769 秒和 185.153 秒。当前 `make/` 包含 x64 EXE、MSI、ZIP、EXE.blockmap、latest.yml、beta.yml、alpha.yml；更新清单的版本、EXE 大小和 SHA-512 均核对通过。安装 EXE 和应用 EXE 的 Authenticode 均为 `NotSigned`。EXE 首次当前用户安装 7.994 秒，覆盖安装 10.338 秒，均退出 0；已安装程序的 EXE、ASAR、后端和 helper 与 make 产物哈希一致。真实 GUI 的 PowerShell 终端执行 `echo Termove-Windows-OK`，看到正确输出并返回提示符。MSI 和 ZIP 未另行安装。

本机 HEAD 为 `7cfc04871ad00ddc0e3dc6ad9997d43ea684bc10`，分支 `main`；与 Mac 指定提交 `7002c095c71d0d1dfaead95419756eb7edbf2d3c` 的提交差异只涉及本需求及索引。用户已授权纳入工作区原有会话接管修复及另一任务的右侧面板修复。然而在打包和验收期间另一任务仍持续写入，构建前后源码快照不同，**当前附件保留为试验包，不能作为已统一最新源码的最终交付**。等待其他任务停止写入后，应固定源码再重打、复核并试装；因此本需求暂不标为全部已实现。

没有原生 Windows sshd 或 Codex app-server TCP 入口；Windows 到 Mac 的现有 SSH 已验证，可用 SCP 主动传输，未开放新端口，也未实际传输附件。本轮没有 Smart App Control 拦截；早期失败分别是 npm.ps1 执行策略、Python Store 占位入口和 winCodeSign 内 macOS 符号链接权限。通过正确命令、已有解释器和仅解压 Windows 工具文件解决，没有修改安全设置。未提交、推送、发布、打 tag 或切换分支。

完整结果、失败尝试、耗时、附件哈希、试用和传输命令见 [Windows 打包报告](../../artifacts/codex/windows-package-2026-12-09-01/report.md)。其他平台打包、统一发布流程、演练及 GitHub 工作流调整不属于本次 Windows 协作轮次，未在这里标为完成。

- 本地检查：Alienware 打包/发布配置及更新提示测试 3 文件、8 项通过，1.436 秒；当前附件核对 2.513 秒，签名核对 1.050 秒；当前 GUI 启动到取证 55.01 秒（含工具往返），命令输入到观察 6.816 秒。未代跑 Mac mini 的检查，未重跑完整 Windows 测试套件。

### Mac mini 汇总（在上面两轮试验之后）

在仓库根目录第三次运行 `python3 scripts/local-checks.py` 时，先关闭了用于打包的 x86_64 虚拟机。退出码 0，全部通过，耗时 **16 分 15 秒**。前两轮的不稳定项沿用原测试。

| 检查项 | 通过结果与耗时 |
|---|---|
| 安卓运行时输入、共享会话 Go、API 35 模拟器 | 运行时输入 9 项（不足 1 秒），Go 2 秒，独立模拟器启动成功（脚本未单列耗时） |
| 国际版 | 运行时 21 秒、构建 30 秒、单测 5 秒、lint 25 秒、设备通知允许 179 秒、拒绝 176 秒 |
| 国内版 | 运行时 8 秒、构建 17 秒、单测 5 秒、lint 25 秒、设备通知允许 162 秒、拒绝 158 秒 |
| 桌面端 | Vitest 39 个文件、215 项通过（5 秒），TypeScript 9 秒，开发构建 120 秒 |

主仓库 Actions 总开关已由维护者明确授权关闭，GitHub API 读回 `enabled: false`；主仓库既有 983 次运行，最近一次 ID 为 `48003699816`，公开发布仓库为 0 次。该设置覆盖手动工作流和旧标签中的历史工作流，同时停止 Copilot 的自定义环境准备。发布者的 GitHub CLI 已验证可写 Termove-Releases。账号账单明细与汇总 API 都因当前凭据没有所需权限返回 404，无法据此给出账号级 Actions 用量读数。

另下载公开 v0.14.17 的 ARM64 ZIP 和 Windows 安装 EXE，均与 GitHub 公布的 SHA-256 一致。旧版 ARM64 主程序为 ad-hoc 签名，Windows EXE 的 PE 证书表为空，与新试装包相符。

Linux 打包使用 Mac mini 上的本地 Ubuntu 22.04 x86_64 虚拟机。锁定的 npm 依赖安装约 18 分钟。Mac 从固定快照交叉编译 Linux x64 后端，沿用同次生产构建的平台无关前端产物和 wsh，Ubuntu 生成本平台 scaffold、许可证及安装格式。Linux 用户实机试装按需求留到最后。

统一快照的 Windows 附件待 Alienware 回传。完整远端草稿演练需先收齐四个平台的本地附件，尚未上传草稿或发布正式版本。

### 合并后的正式发布（2026-12-09）

以上 0.14.17 和临时工作区记录是早期试验历史。最终用户授权合并所有现有修复，固定 `main @ 80c1a4c7`、版本 0.14.18 重新构建，不混用早期附件。Mac 完整检查最终全部通过（16 分 15 秒），包括此前失败的两项安卓交互测试。Mac 上准备过的 x86_64 Linux 虚拟机未作为最终附件来源；最终 Linux 包由 Alienware 的原生 x86_64 WSL Ubuntu 构建。

Windows、Mac 双架构、Linux、Android 的干净提交构建分别用时 583、391、676、69 秒，共 31 个发布附件。全部传到 Mac mini，经本地校验、真实草稿上传、远端 31 项摘要核对、草稿及测试标签清理，确认 Latest 仍为 v0.14.17，再正式发布 v0.14.18。匿名读回发布附件与本地摘要一致。真实草稿演练 1834 秒，正式上传及发布 460 秒。GitHub Actions 仍关闭，提交无新增运行；没有使用云端构建。

Windows 固定应用目录和 Mac `/Applications/Termove.app` 均装入正式包，实际打开终端、执行命令并完成布局复查；Windows 到 Mac 的持久会话接管/分离/恢复也通过。最终两份 APK 在 API 35 模拟器覆盖安装成功，国内版升级后私有数据标记保留。Linux 实机试用按需求留给用户，Intel Mac 实机未验证。未修改系统安全设置、签名密钥或创建分支。详细最终结果见 [右侧布局与合并发布记录](2026-12-09-03-desktop-right-panel-layout.md)。

## 验收记录（验收者填写）

- <逐条写：做到 / 没做到 / 需要用户在手机或某台电脑上看，附看到的情况>
- 本地检查：<Mac mini 和 Alienware 各自独立重跑的结果及耗时>
- 结论：
