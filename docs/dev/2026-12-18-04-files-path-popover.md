# Files 窄栏里展开的完整路径留在 Files 面板旁边，不盖住隔壁面板

- 状态：验收通过
- 日期：2026-12-18
- 上一份：[桌面端 Files 面板顶部改成一行](2026-12-18-02-files-toolbar-one-row.md)
- 涉及：桌面端（macOS、Windows、Linux）

## 现在的样子

Files 面板顶部已经收成一行，三端中英文都做到了，本地检查也通过。没做到的只有一处：把 Files 分栏拖到最窄，点缩略的路径展开完整路径时，弹出的路径框跑到了右边隔壁面板上（比如跨设备会话面板），离 Files 有一段距离，盖住了隔壁的内容，看起来不像是 Files 的东西。macOS、Windows、Linux 中英文 6 组都能复现，见[验收截图](screenshots/2026-12-18-02-accept-win-narrow-zh-path.png)。

## 要做什么

- 在最窄的 Files 分栏里点缩略路径，展开的完整路径紧挨着用户点的位置出现，一眼看得出是从 Files 的路径弹出来的。
- 路径框尽量不盖住隔壁面板的内容；分栏实在太窄放不下时，宁可让完整路径在框里换行或滚动，也不要跑远。
- 展开后照样能点路径里的某一级跳过去，点别处或按 Esc 能收起。
- 上一份已经做到的（单行布局、盘符切换、筛选、上传、中英文可读）保持不变。

## 不做

- 不改 Files 面板的其他功能和外观。
- 不改官网（这次只是弹层位置，主要界面样子不变）。
- 不处理验收记录「补充观察」里窗口标题分两排、控制台 `split` 提示这两件事。

## 怎样算做好

- macOS、Windows、Linux 上，中英文各一遍：左边 Files、右边另一个面板，把 Files 拖到最窄后展开路径，路径框紧挨着点的位置，不跑到隔壁面板中间，完整路径看得全。
- 同样条件下点路径里的某一级能跳过去，点别处或 Esc 能收起。
- 常规宽度下展开路径也正常。
- 上一份「怎样算做好」里已做到的各项不退步；安卓两种发行版照常（本地检查全部通过）。

---

## 实现说明（实现者填写）

2026-12-18。路径框原来只指定了在工具栏下方展开，水平方向仍按整窗居中。现在在 `directorypreview.scss` 中给 `.dir-path-popup` 明确指定 `position-area: bottom center`，让水平居中的范围跟随当前 Files 工具栏。保留原有的宽度限制、换行、滚动、空间不足时向上展开和原生弹层交互。未改动目录导航、其他控件、官网或移动端。

**试用方法**　左边打开 Files，右边打开跨设备会话。进入多层目录，把两栏之间的分隔条向左拖到底。点当前目录名旁的箭头，核对弹层里的完整路径和两栏边界。先按 Esc，再展开点筛选框，最后重新展开并点上级目录。把 Files 拉宽，进入足够长、仍会缩略的路径再试一次。可切换中英文，也可把 Files 放在右边复试。

**回归检查**　在 `apps/desktop` 运行 `node scripts/check-cross-device-files.mjs`。保留原 280 px 居中单栏用例，增加 940 px 双栏预览中左侧 320 px 的 Files 用例。检查弹层在栏内、横向覆盖触发按钮中心、紧贴工具栏下方、内容没有水平溢出。先用旧样式复现失败，工具栏右边界为 489 px，弹层从 558 px 才开始。修改后两种布局及脚本其余用例均通过。

**双栏试用**　用 Electron 41.1.0 运行临时预览，加载项目的 Files、跨设备会话和分栏组件。目录、连接与盘符使用测试数据，布局服务使用模拟调用。通过鼠标事件拖动实际分隔条，列宽从 640 px 缩至 320 px，工具栏实宽从 635 px 缩至 315 px。截图保留整窗。

| 平台 | 最窄栏展开原示例 | 最窄栏展开更长路径 | 常规宽度展开长路径 | Files 在右侧 |
|---|---|---|---|---|
| Mac mini，macOS arm64 | [中文](screenshots/2026-12-18-04-mac-narrow-zh.png) · [英文](screenshots/2026-12-18-04-mac-narrow-en.png) | [中文](screenshots/2026-12-18-04-mac-long-zh.png) · [英文](screenshots/2026-12-18-04-mac-long-en.png) | [中文](screenshots/2026-12-18-04-mac-wide-zh-path.png) · [英文](screenshots/2026-12-18-04-mac-wide-en-path.png) | [英文](screenshots/2026-12-18-04-mac-right-en.png) |
| Alienware，Windows 11 x64 | [中文](screenshots/2026-12-18-04-win-narrow-zh.png) · [英文](screenshots/2026-12-18-04-win-narrow-en.png) | [中文](screenshots/2026-12-18-04-win-long-zh.png) · [英文](screenshots/2026-12-18-04-win-long-en.png) | [中文](screenshots/2026-12-18-04-win-wide-zh-path.png) · [英文](screenshots/2026-12-18-04-win-wide-en-path.png) | [英文](screenshots/2026-12-18-04-win-right-en.png) |
| Mac mini 本地 Ubuntu 22.04.5 x86_64 虚拟机，Xvfb | [中文](screenshots/2026-12-18-04-linux-narrow-zh.png) · [英文](screenshots/2026-12-18-04-linux-narrow-en.png) | [中文](screenshots/2026-12-18-04-linux-long-zh.png) · [英文](screenshots/2026-12-18-04-linux-long-en.png) | [中文](screenshots/2026-12-18-04-linux-wide-zh-path.png) · [英文](screenshots/2026-12-18-04-linux-wide-en-path.png) | [英文](screenshots/2026-12-18-04-linux-right-en.png) |

**逐项结果**

1. 三端中英文共六组最窄栏均通过。弹层上沿距工具栏下沿 3 px。以左栏为例，Windows 工具栏横向范围 34.5–349.5 px，原示例弹层约 110–274 px。macOS、Linux 工具栏为 52.5–367.5 px，弹层约 60–360 px。更长的路径在框内换行，完整文字与路径按钮的提示一致，没有横向溢出。右栏英文补测也通过。
2. 六组窄栏均能按 Esc 收起，再次展开后点筛选框也能收起。点击 Windows 的 `projects`、macOS 和 Linux 的 `releases` 均跳到相应目录。更长路径可跳到 `resources`，右栏可跳到 `translations`。
3. 常规宽度六组均通过。路径放得下时保留逐级按钮。进入更深目录后弹层宽 420 px，仍在 Files 栏内，按 Esc 可收起。
4. 宽窄两种布局的工具栏均高 33 px，控件保持一行，无重叠或越界。输入 `README` 可筛选，Esc 清空，眼睛按钮能隐藏再显示 `.env.example`，点击上传触发文件选择请求。Windows 窄栏中英文依次切到 G、C、D 盘，D 盘能看到 `ai-datasets`。上传请求被拦截，未传真实文件。

三端最终一轮试用和截图分别耗时约 25 秒（macOS）、33 秒（Windows）、2 分 59 秒（Linux）。Linux 首轮读上传事件过早，等待事件后通过。首次通过的交互检查有几张截图仍停留在展开前，改用 Xvfb 中可见的窗口并等待绘制后重跑，已逐张核对。Alienware 未使用仓库工作区，Windows 和 Ubuntu 的临时目录均已清理，虚拟机已恢复停止状态。

**范围与遗留**　Windows 窄栏上方标题分两排和预览控制台的 `split` 提示仍可见，按需求未处理。未进行真实远程传输。iOS 不在本地脚本范围内，本次未另跑 iOS 测试。

**Mac mini 本地检查**　在另一套检查释放锁后，从仓库根目录独立执行 `python3 scripts/local-checks.py`。全部通过，退出码 0，总耗时 **20 分 11 秒**，不含等锁和三端截图。各项按脚本输出记录。

| 检查项 | 结果 | 耗时 |
|---|---|---|
| Android 运行时输入、API 35 ARM64 模拟器 | 输入 9 项通过，模拟器启动成功 | 输入检查四舍五入为 0 秒，模拟器未单列耗时 |
| 国际版运行时、构建、单元测试、lint | 均通过 | 依次 23、21、5、20 秒 |
| 国际版允许、拒绝通知设备测试 | 均通过，每组 91 项通过、14 项跳过、0 失败 | 依次 248、229 秒 |
| 国内版运行时、构建、单元测试、lint | 均通过 | 依次 11、10、5、21 秒 |
| 国内版允许、拒绝通知设备测试 | 均通过，每组 91 项通过、18 项跳过、0 失败 | 依次 226、217 秒 |
| 桌面共享会话 Go 测试 | 通过 | 5 秒 |
| 桌面 Vitest | 319 项通过、3 项跳过 | 9 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 依次 11、110 秒 |
| 桌面远程运维、跨设备文件面板渲染 | 均通过 | 依次 5、6 秒 |

## 验收记录（验收者填写）

2026-12-18，**验收通过**。macOS、Windows、Linux 中英文共 6 组均未再出现[上次弹框盖住隔壁面板](screenshots/2026-12-18-02-accept-win-narrow-zh-path.png)的情况。[本次相同场景](screenshots/2026-12-18-04-accept-win-narrow-path-zh.png)中，弹框就在路径按钮下方。独立本地检查全部通过。

### 逐项结果

1. **最窄栏的位置和完整路径 · 做到**。左侧 Files、右侧跨设备会话，从 640 px 拖到最窄 320 px，工具栏实宽从 635 px 缩到 315 px。六组弹框上沿均距工具栏下沿 3 px，横向覆盖路径按钮中心，未越过分栏边界。Windows 工具栏横向范围为 34.5–349.5 px，原示例弹框约为 110–274 px。macOS 和 Linux 工具栏为 72.5–387.5 px，弹框约为 80–380 px。再试更深目录，三端弹框均宽约 299 px，完整路径和逐级按钮在框内换行，文字与目录路径一致，无横向或纵向溢出。
2. **跳转和收起 · 做到**。六组分别展开原示例和长路径，按 Esc 收起，重新展开后点筛选框也能收起。再展开点 Windows 的 `projects` 或 macOS、Linux 的 `releases`，弹框关闭，地址切到所选目录，列表出现 `Termove`。长路径点 `resources` 后能看到 `translations`。
3. **常规宽度 · 做到**。六组放得下时直接显示逐级按钮，点上级可跳转。路径长到需要缩略时，展开的框宽 420 px，仍在 Files 内。Esc 和点筛选框均可收起，点 `translations` 后看到 `production`。
4. **上一份已做到的项目和安卓两版 · 做到**。逐项复查如下，安卓两版及桌面端的独立检查结果见末表。

### 上一份回归复查

1. **Windows 单行和盘符 · 做到**。对照[原两行截图](screenshots/2026-12-13-03-win-files-workspace-zh.png)，路径和筛选已与导航、盘符、上传、眼睛按钮同排。中英文宽窄栏均依次切换 G、C、D 盘，分别看到空盘、`projects` 和 `Users`、[D 盘的两个目录](screenshots/2026-12-18-04-accept-win-drive-d-zh.png)。七盘符最窄栏聚焦下拉框后按 [D 可切盘](screenshots/2026-12-18-04-accept-win-many-en.png)。
2. **macOS、Linux 单行 · 做到**。两端都没有盘符，导航、路径、筛选和操作同排。三端工具栏均高 33 px。
3. **最窄栏控件和操作 · 做到**。宽窄栏都试了上一级、主目录、按名称排序、输入 `README` 筛选和 Esc 清空。筛选后除 `..` 外仅剩 `README.md`。眼睛按钮可隐藏再显示 `.env.example`。每次点上传都触发一次文件选择请求，拦截后未传真实文件。右键菜单请求含复制、下载、预览，单独打开 README 可读到 Markdown 正文。上次未通过的弹框位置见本次第 1 项。
4. **中英文可读性 · 做到**。宽窄共 12 组，工具栏控件未重叠或越界，中心点均可命中。筛选框实宽分别为 112、63 px。Windows 窄栏缩略目录名，箭头仍可见，展开后能读全路径。
5. **官网一致性 · 做到**。用当前官网内容在临时目录生成并打开国际版、国内版的中英文本地预览。两版桌面截图和分享图相同，展示 Markdown 预览、AI、会话和接管，没有旧目录工具栏。
6. **移动端 · 安卓做到**。国际版、国内版四组设备测试通过。上一份的 iOS 项仍为**需要用户在 iPhone 或 iPad 上看**，固定脚本不覆盖 iOS，本次仅复查上一份已做到的项目。

### 试用范围和整窗截图

本轮独立构建临时预览，在 Mac mini、Alienware 和 Mac mini 本地 Ubuntu 虚拟机（Xvfb）分别运行 Electron 41.1.0。使用项目的 Files、跨设备会话和分栏组件，通过鼠标事件拖动实际分隔条。连接、目录、盘符和布局服务用预览数据。三端另将 Files 放到右侧，用英文拖到最窄，展开长路径并点 `translations`，弹框和跳转均正常。

| 平台 | 常规单行 | 最窄单行 | 最窄展开原路径 | 最窄展开长路径 | 点上级后 | 常规展开长路径 | 右栏补测 |
|---|---|---|---|---|---|---|---|
| macOS arm64 | [中文](screenshots/2026-12-18-04-accept-mac-wide-zh.png) · [英文](screenshots/2026-12-18-04-accept-mac-wide-en.png) | [中文](screenshots/2026-12-18-04-accept-mac-narrow-zh.png) · [英文](screenshots/2026-12-18-04-accept-mac-narrow-en.png) | [中文](screenshots/2026-12-18-04-accept-mac-narrow-path-zh.png) · [英文](screenshots/2026-12-18-04-accept-mac-narrow-path-en.png) | [中文](screenshots/2026-12-18-04-accept-mac-long-zh.png) · [英文](screenshots/2026-12-18-04-accept-mac-long-en.png) | [中文](screenshots/2026-12-18-04-accept-mac-jump-zh.png) · [英文](screenshots/2026-12-18-04-accept-mac-jump-en.png) | [中文](screenshots/2026-12-18-04-accept-mac-wide-path-zh.png) · [英文](screenshots/2026-12-18-04-accept-mac-wide-path-en.png) | [英文](screenshots/2026-12-18-04-accept-mac-right-en.png) |
| Windows 11 Pro x64 | [中文](screenshots/2026-12-18-04-accept-win-wide-zh.png) · [英文](screenshots/2026-12-18-04-accept-win-wide-en.png) | [中文](screenshots/2026-12-18-04-accept-win-narrow-zh.png) · [英文](screenshots/2026-12-18-04-accept-win-narrow-en.png) | [中文](screenshots/2026-12-18-04-accept-win-narrow-path-zh.png) · [英文](screenshots/2026-12-18-04-accept-win-narrow-path-en.png) | [中文](screenshots/2026-12-18-04-accept-win-long-zh.png) · [英文](screenshots/2026-12-18-04-accept-win-long-en.png) | [中文](screenshots/2026-12-18-04-accept-win-jump-zh.png) · [英文](screenshots/2026-12-18-04-accept-win-jump-en.png) | [中文](screenshots/2026-12-18-04-accept-win-wide-path-zh.png) · [英文](screenshots/2026-12-18-04-accept-win-wide-path-en.png) | [英文](screenshots/2026-12-18-04-accept-win-right-en.png) |
| Ubuntu 22.04.5 x86_64 | [中文](screenshots/2026-12-18-04-accept-linux-wide-zh.png) · [英文](screenshots/2026-12-18-04-accept-linux-wide-en.png) | [中文](screenshots/2026-12-18-04-accept-linux-narrow-zh.png) · [英文](screenshots/2026-12-18-04-accept-linux-narrow-en.png) | [中文](screenshots/2026-12-18-04-accept-linux-narrow-path-zh.png) · [英文](screenshots/2026-12-18-04-accept-linux-narrow-path-en.png) | [中文](screenshots/2026-12-18-04-accept-linux-long-zh.png) · [英文](screenshots/2026-12-18-04-accept-linux-long-en.png) | [中文](screenshots/2026-12-18-04-accept-linux-jump-zh.png) · [英文](screenshots/2026-12-18-04-accept-linux-jump-en.png) | [中文](screenshots/2026-12-18-04-accept-linux-wide-path-zh.png) · [英文](screenshots/2026-12-18-04-accept-linux-wide-path-en.png) | [英文](screenshots/2026-12-18-04-accept-linux-right-en.png) |

最终一轮交互和截图用时分别为 macOS 37 秒、Windows 44 秒、Linux 2 分 54 秒。Alienware 仅使用独立临时目录，Linux 中文字体仅在临时目录加载。两端临时目录已清理，虚拟机已恢复停止状态。

**范围外观察**。Windows 窄栏上方主机标题和窗口操作仍分两排，三端预览控制台仍有空值调用 `split` 的提示。两项均在本需求「不做」中，未影响上述操作。

### Mac mini 独立本地检查

等另一套检查释放锁后，在仓库根目录运行 `python3 scripts/local-checks.py`，**全部通过，退出码 0，总耗时 21 分 24 秒**。不含等锁及三端交互试用时间。下表按本轮脚本输出记录，设备测试的跳过数取自各组日志。

| 检查项 | 结果 | 耗时 |
|---|---|---|
| Android 运行时输入、API 35 ARM64 模拟器 | 9 项通过，模拟器启动成功 | 输入检查四舍五入为 0 秒，模拟器未单列 |
| 国际版运行时、构建、单元测试、lint | 均通过 | 依次 23、23、5、20 秒 |
| 国际版允许、拒绝通知设备测试 | 均通过，每组 91 项通过、14 项跳过、0 失败 | 依次 286、272 秒 |
| 国内版运行时、构建、单元测试、lint | 均通过 | 依次 12、11、5、22 秒 |
| 国内版允许、拒绝通知设备测试 | 均通过，每组 91 项通过、18 项跳过、0 失败 | 依次 240、212 秒 |
| 桌面共享会话 Go 测试 | 通过 | 5 秒 |
| 桌面 Vitest | 319 项通过、3 项跳过 | 12 秒 |
| 桌面 TypeScript、开发构建 | 均通过 | 依次 12、82 秒 |
| 桌面远程运维、跨设备文件面板渲染 | 均通过，文件检查含 280 px 单栏、320 px 双栏 | 依次 6、6 秒 |
