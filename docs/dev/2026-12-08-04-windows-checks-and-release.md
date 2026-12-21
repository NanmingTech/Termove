# 测试和发布加上 Windows：Alienware 本地跑 Windows 检查，和 Mac mini 互相接管会话，发布同时覆盖 macOS 和 Windows

- 状态：已取消（被 [2026-12-09-01](2026-12-09-01-local-release-packaging.md) 本地发布流程取代）
- 日期：2026-12-08
- 上一份：无（在 [2026-12-08-03](2026-12-08-03-local-tests-only.md) 验收之后做，改的是同一批说明）
- 涉及：开发流程说明、需求模板、发布说明、桌面端（macOS、Windows）；不改安卓和官网

## 现在的样子

按 2026-12-08-03，测试只在 Mac mini 上本地跑，覆盖安卓两种发行版和 macOS 桌面端。Windows 和 Linux 没有本地检查：发布前在 GitHub 网页手动跑一次 Build Helper 打包演练（一次约占用 1 美元免费额度），再由用户在实机上试。

现在 Windows 电脑（Alienware）上也有了和 Mac mini 同样方式运行的 Codex：独立版 Codex 命令行加 app-server 后台服务，开的线程在 Codex App 里能完整打开。用户决定：以后测试和发布同时覆盖 Mac mini（macOS）和 Alienware（Windows），两台机器各用自己的 Codex；Linux 放到最后再做。2026-12-08 提需求时在 Alienware 上先试了一遍：仓库已放到 `D:\projects\NanmingTech\Termove`，`main` 和 GitHub 一致；Node 22、Go 1.25.6、Zig 用免安装版放在用户目录，`npm ci` 后桌面 Vitest（204 项）、TypeScript、开发构建都能通过。但这台 Windows 11 开着 **Smart App Control**：没有可信代码签名的程序一律不让运行。结果是 v0.14.17 的 Windows 安装包（文件名还叫 `TermBay-win32-x64-0.14.17.exe`，没有签名）装不上，共享会话的 Go 测试、Task 命令和本机编译出的 Termove 后端也都被拦下。发布流程里 Windows 签名所需的证书现在没有配置。开着 Smart App Control 的普通 Windows 用户同样装不上现在的安装包。

## 要做什么

1. **Alienware 上能本地检查 Windows 桌面端。** 仓库放在 Alienware 的 `D:\projects\NanmingTech\Termove`，和 Mac mini 的 `~/project/Termove` 是同一个仓库，通过 GitHub 的 `main` 保持一致。在 Alienware 上用一个简单、固定的命令一次跑完 Windows 桌面端的检查（和 Mac mini 桌面检查同等范围），最后列出每项过没过和耗时，有失败时返回非零。说明里写清 Windows 需要准备什么环境、大约多久。
2. **Alienware 上能本地打出 Windows 安装包并装上试用**，不用 GitHub 的免费额度。
3. **Mac mini 和 Windows 之间的跨设备会话有固定的试法。** Windows 上的 Termove 连 Mac mini，在 Mac 上新建持久会话、接管 Mac 本机会话、断开再接上，画面、目录和进程都在；需要时 Mac 端也能照常接回。试法写进说明，涉及跨设备的需求验收时照着试。
4. **开发和验收流程加上 Windows。** 实现者和验收者在 Mac mini 照常跑本地检查；改到桌面端的需求，还要在 Alienware 跑 Windows 检查，结果和耗时写进实现说明、验收记录。需求模板的实现说明和验收记录各加一行 Windows 的结果。说明里写清两台机器上的 Codex 怎么开（同样的 app-server 后台服务方式，开的线程在 Codex App 能完整打开），以及各自负责哪个平台。
5. **发布同时覆盖 macOS 和 Windows。** 发布前，macOS 安装包在 Mac mini、Windows 安装包在 Alienware 各装上试一次，都正常才发布；两个平台的安装包同一次发布。Linux 暂时照旧（Build Helper 演练加用户实机），在说明里写明「最后再做」。

## 不做

- 不做 Linux 的本地检查。
- 不重新打开 GitHub 上的测试，不新增自动任务，不加任何可能收费的服务或设置。
- 不改 App 的功能和界面，不改安卓和官网。
- 不建分支、不切分支，两台机器都在 `main` 上。
- 不改写以前需求文档里的历史记录。

## 怎样算做好

- 在 Alienware 上照说明一条命令跑完 Windows 桌面端检查，末尾能看到每项过没过和总耗时，有失败时返回非零。实现者跑一遍，把结果和耗时写进实现说明。
- 在 Alienware 上本地打出 Windows 安装包，装上后 Termove 能正常打开、开终端、关掉再开。
- Windows 上的 Termove 能连到 Mac mini：新建 Mac 上的持久会话、接管 Mac 本机会话、断开后重新接上，画面和正在跑的进程都还在；Mac 端照常能用。
- 新复制的需求模板里，实现说明和验收记录都有 Windows（Alienware）检查结果一行；开发流程、实现者说明、仓库说明里写清了两台机器各自的 Codex 怎么开、各负责哪个平台。
- 发布说明写清：发布前 macOS 在 Mac mini、Windows 在 Alienware 各试一次；Linux 照旧，最后再做。
- Mac mini 的 `python3 scripts/local-checks.py` 照常全部通过；GitHub 上没有多出测试或收费的任务。

---

## 实现说明（实现者填写）

<做了什么、怎么试用、在哪些平台上试过、还有什么需要知道的。>

- 本地检查：<Mac mini 运行 `python3 scripts/local-checks.py` 的结果及耗时；Alienware 上 Windows 检查的结果及耗时>

## 验收记录（验收者填写）

- <逐条写：做到 / 没做到 / 需要用户在手机或某台电脑上看，附看到的情况>
- 本地检查：<Mac mini 和 Alienware 各自独立重跑的结果及耗时>
- 结论：
