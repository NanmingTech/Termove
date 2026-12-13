# 桌面远程运维工具箱打开后是空白的

- 状态：验收通过
- 日期：2026-12-13
- 上一份：[远程工具箱、SSH 连接、持久会话宿主与移动端远程连接的可靠性修复](2026-12-12-01-remote-reliability-fixes.md)
- 涉及：桌面端（Windows、macOS、Linux）

## 现在的样子

12-12-01 验收时，在 Windows 11 本机安装版里点右侧 `remote` 打开 Remote Operations（远程运维工具箱），面板整块空白，看不到标题、页签和任何按钮（[截图](screenshots/2026-12-12-01-win-remote-ops-blank.jpg)）；关掉重开、放大、重启应用都一样。用开发者工具临时把面板撑满后，双栏传输用已保存主机连 SSH、端口转发开关都正常（[截图](screenshots/2026-12-12-01-win-remote-ops-width-forced.jpg)），说明里面的功能在，只是用户看不见、用不了。这个问题在 0.2.0 就存在，桌面自动测试没发现。

## 要做什么

- 用户在任何一台桌面电脑上打开 Remote Operations，不管是放在右侧窄栏、拖成别的大小，还是放大到整个窗口，都能直接看到并使用它的全部内容：双栏传输、端口转发、多机执行、远程桌面 / 串口。
- 以后这个面板如果又出现打开后看不见的情况，发布前的本地检查要能发现，不用靠人肉点开才知道。
- 端口转发的「已知主机」快捷标签里也能找到应用内保存的主机（现在只列出前 8 个，不含刚保存的主机），或者用户能方便地选到它。

## 不做

- 不改 12-12-01 已经做到的 SSH、SFTP、隧道、持久会话等行为。
- 不重做远程运维工具箱的界面设计。

## 怎样算做好

- **Windows（Alienware 本机安装版）**：点右侧 `remote`，面板马上显示标题、四个页签和双栏传输内容；拖动改变宽度、放大到整个窗口、关掉重开、重启应用后都正常显示。
- **macOS（Mac mini 本机安装版）与 Linux**：同上，面板正常显示，不是空白。
- 在面板里选应用内保存的主机（例如 `zhonghua@macmini`），双栏传输能连上并列出远端目录；端口转发能选到或找到这台主机，开启后状态为已开启，关闭后清空。
- 发布前的本地检查里有一项会在这个面板打开后显示不出来时失败。
- 桌面端其余功能照常可用，安卓两种发行版本地检查照常通过。

---

## 实现说明（实现者填写）

### 做了什么

- **修复 Remote Operations 面板外层零宽空白问题**：`.block-content` 为横向 Flex 容器（`display: flex`），原先 `.remote-tools` 同时挂载了 Tailwind `@container`（`container-type: inline-size`，触发内联轴尺寸包含）且未声明 `flex: 1` / `width: 100%`，导致其 `flex-basis: auto` 在 Chromium 中被算为 `0px` 并被 `overflow: hidden` 裁切。现为 `.remote-tools` 明确补齐 `flex: 1 1 0%; width: 100%; height: 100%; min-width: 0; min-height: 0;`，并将 `@container` 下移至纵向 Flex 子容器 `.remote-tools-body`（内嵌 `p-4` 内容层），同时把端口转发、远程桌面 / 串口及 SFTP 连接表单中的视口断点 `sm:` 统一替换为面板容器查询 `@w450:` / `@w600:`，使面板在右侧窄栏、分栏拖动和全窗口放大下都能完整自适应显示。
- **应用内保存主机优先展示并支持展开全部快捷标签**：`savedSessionConnections` 在相同 `display:order` 下优先排列应用内保存的连接（`connections.json`）及当前活动远程 SSH 连接，使其排在外部 `~/.ssh/config` 别名之前；`HostField`（端口转发与 X11）、SFTP 连接表单与多机执行快捷选择在超出默认展示数量（8 / 12 个）时提供 `+N more` / `展开其余 N 个`（及 `Show less` / `收起`）切换按钮，不需手动输入即可点选任意主机。
- **发布前本地检查新增真实 Electron Chromium 面板可见性检查**：新增 `apps/desktop/frontend/preview/previews/remotetools.preview.tsx` 与 `apps/desktop/scripts/check-remote-ops-panel.mjs`（`npm run check:remote-ops`），并接入 `scripts/local-checks.py` 的「桌面远程运维面板渲染」检查项。脚本启动隐藏的真实 Electron `BrowserWindow`，在 `340px`（右侧窄栏）、`640px`（中等分栏）、`1160px`（宽屏 / 放大）三种宽度下实测 `.block-content` 与 `.remote-tools` 的真实几何尺寸、`elementFromPoint` 命中、标题与四个页签可见性、双栏传输分栏、端口转发已保存主机快捷按钮（含超过 8 台主机时的排序与展开）、多机执行和远程桌面 / 串口五种协议卡片布局。修复前运行该检查可在约 4 秒内以退出码 `1` 检出 `0x578` 零宽空白失败；修复后三种宽度全部通过。

### 怎么试用与三端实机验证

1. **Windows 11（Alienware 本机安装版）**：重新执行生产构建与 NSIS 打包签名（`apps/desktop/make/Termove-win32-x64-0.2.0.exe`），静默覆盖安装至 `C:\Users\Alienware\AppData\Local\Programs\termove\Termove.exe`（核对安装包与本机 `resources\app.asar` SHA-256 一致：`82c0313dfed94ab79294fb033db35aef44bb06d547d3b5f8547e1c5b9e2ff60a`）。
   - 点右侧 `remote` 打开面板：分栏下立即渲染为 `822x935`，标题、四个页签与双栏传输完整可见（[分栏截图](screenshots/2026-12-13-02-win-split-transfers.png)）；点击放大至全窗口渲染为 `1750x886`（[全窗口放大截图](screenshots/2026-12-13-02-win-magnified-transfers.png)）。
   - 双栏传输右侧选择已保存的 `zhonghua@macmini` 连接 SSH，成功列出 Mac mini 上的目录内容。
   - 切到 `SSH Tunnels`（端口转发）：在共 18 个已知主机的环境下，`zhonghua@macmini` 直接排在 `Known:` 第 1 位，末尾带 `+10 more` 展开按钮；点击 `zhonghua@macmini` 开启 `127.0.0.1:18022 -> localhost:22`，状态变为 `Open`（绿点），本机 `127.0.0.1:18022` 实测收到 `SSH-2.0-OpenSSH_10.2` 应答（[端口转发截图](screenshots/2026-12-13-02-win-magnified-tunnels.png)）；点击 `Stop and remove` 后列表清空，`18022` 端口关闭。
   - 关掉面板重开（`822x935`）、完全退出并重启安装版 `Termove.exe` 后（`822x935`），面板均正常显示无空白。
2. **macOS（Mac mini 本机安装版）**：在 Mac mini（arm64）完整打包 `Termove-darwin-arm64-0.2.0.dmg` 并覆盖安装至 `/Applications/Termove.app`（核对 `Contents/Resources/app.asar` SHA-256 一致：`48632555d55c92bf4ca4ef5e468fe3c028dc548868d90c5e1b3c92df31b34c4a`）。启动 `/Applications/Termove.app` 点击右侧 `remote`，右侧窄栏（`399x789`）立即正常显示标题、四个页签及自动单列堆叠的双栏传输（[macOS 截图](screenshots/2026-12-13-02-mac-remote-ops.png)）；全窗口放大（`1294px`）、端口转发已保存主机快捷按钮、关掉重开均验证正常。
3. **Linux（Alienware 本机 Ubuntu 26.04.1 LTS x86_64）**：在 x86_64 Linux 环境运行 `node scripts/check-remote-ops-panel.mjs`（`340px` / `640px` / `1160px` 全部通过），并编译 Linux `wavesrv.x64`、打包 `make/linux-unpacked/termove` 实机启动：点击右侧 `remote` 在右侧窄栏（`399x789`）完整显示全部内容，`zhonghua@macmini` 排在端口转发 `Known:` 首位（[Linux 截图](screenshots/2026-12-13-02-linux-remote-ops.png)）。

- 本地检查：在 Mac mini 仓库根目录运行 `python3 scripts/local-checks.py`，**19/19 项全部通过（退出码 `0`，总耗时 18 分 52 秒）**：
  - `Android 运行时输入`：通过（0 秒）
  - `桌面共享会话 Go 测试`：通过（5 秒）
  - `Android API 35 模拟器`：通过
  - `Android international`：运行时通过（23 秒）、构建通过（18 秒）、单元测试通过（5 秒）、lint 通过（19 秒）、设备测试 `allow` 通过（188 秒）、设备测试 `deny` 通过（205 秒）
  - `Android domestic`：运行时通过（17 秒）、构建通过（22 秒）、单元测试通过（10 秒）、lint 通过（64 秒）、设备测试 `allow` 通过（198 秒）、设备测试 `deny` 通过（168 秒）
  - `桌面 Vitest`：通过（6 秒，53 个测试文件 / 285 项通过、3 项跳过）
  - `桌面 TypeScript`：通过（10 秒）
  - `桌面开发构建`：通过（138 秒）
  - `桌面远程运维面板渲染`：通过（7 秒，`340px` / `640px` / `1160px` 三种宽度及四页签真机 Chromium 布局校验通过）
- 遗留问题：无。

## 验收记录（验收者填写）

2026-12-13，Codex 独立验收。以下截图均为本轮实测。

1. **Windows 安装版 — 做到（用户在 Alienware 上亲自确认）。** Codex 从 Mac mini 执行 `ssh alienware-termove` 连接 22 端口超时（Alienware 的 sshd 服务当时是停止状态），没能远程打开。Claude 在 Alienware 本机核对，已装的 `C:\Users\Alienware\AppData\Local\Programs\termove\resources\app.asar` SHA-256 为 `82c0313d…ff60a`，和实现说明一致。2026-12-13 用户在 Alienware 上打开安装版亲自看过，确认面板正常显示。
2. **macOS、Linux — 做到。**
   - **macOS**。Mac mini（macOS 26.3.1，arm64）安装版 `/Applications/Termove.app` 内的 `app.asar` 与实现说明的 SHA-256 一致。用独立资料目录从右侧点 `remote`，[初开](screenshots/2026-12-13-02-accept-mac-open.png)即看到标题、四个页签和上下两个目录。拖动分隔条将面板从 513 像素缩到 [371 像素](screenshots/2026-12-13-02-accept-mac-narrow.png)，可切换多机执行和[远程桌面 / 串口](screenshots/2026-12-13-02-accept-mac-serial.png)。放大到 1655 像素时两个目录左右并排。缩回、关闭重开后恢复到 513 × 774，与初开时的截图相同。一次结束进程再启动时未出现窗口，再次启动后恢复。随后从菜单选 Quit and Keep Windows 并确认退出，[正常重启](screenshots/2026-12-13-02-accept-mac-normal.png)后自动恢复 513 × 774 的面板。
   - **Linux**。Mac mini 本地 Ubuntu 22.04.5 x86_64 虚拟机（Xvfb）使用临时运行目录，载入与 Mac 安装版校验值相同的 `app.asar`，配合 Linux Electron 41.1.0 和现有 0.2.0 Linux 后端。点右侧 `remote`，[587 像素分栏](screenshots/2026-12-13-02-accept-linux-open.png)直接看到标题、四个页签和两侧目录。拖到 [360 像素](screenshots/2026-12-13-02-accept-linux-narrow.png)后目录上下排列，[放大到 1256 像素](screenshots/2026-12-13-02-accept-linux-full.png)后左右并排。关闭重开、确认退出再[重启](screenshots/2026-12-13-02-accept-linux-restored.png)均恢复到 587 × 739，两栏均显示 Ready。
3. **保存主机、双栏传输、端口转发 — 做到。** 在 Mac 安装版「Hosts & Sessions」里新保存本地 Ubuntu 虚拟机（Local Ubuntu），双栏传输从右侧下拉框选它，点 Connect SSH 后两边均显示 Ready，右侧列出远端的 [go、termove-dec9、termove-tools 等目录](screenshots/2026-12-13-02-accept-mac-transfer.png)。端口转发的 Known 首项就是这台主机。点选后开启 `127.0.0.1:28132 → localhost:22`，显示 [Open](screenshots/2026-12-13-02-accept-mac-active.png)，本机连接收到 Ubuntu 的 OpenSSH 8.9p1 应答。点 Stop and remove 后[列表清零](screenshots/2026-12-13-02-accept-mac-stopped.png)，同一端口拒绝连接。
4. **空白回归检查 — 做到。** 在仓库外的临时目录，用本次原样的预览和检查脚本加载改动前（`ad6e8b09`）的桌面界面。340 像素宽时，检查报面板在 328 × 578 的可用区域内缩成了 0 × 578，退出码 1。同一检查在本轮工作区的完整检查中通过，340、640、1160 像素下分别显示为 328 × 578、628 × 578、1148 × 578。
5. **桌面其余功能与两种安卓发行版 — 做到（完整复跑通过）。** Mac 本地终端执行 `printf` 收到验收标记，文件栏能列出目录，系统面板显示实时数据，桌面五项检查通过。安卓首轮国内版设备检查未通过，未改代码、测试或配置，再次运行完整命令后两版均通过。

### Mac mini 本地检查

在仓库根目录独立运行 `python3 scripts/local-checks.py`。下表各分项按脚本输出计秒，运行总耗时含模拟器启动和清理。

| 检查 | 首轮 | 完整复跑 |
|---|---|---|
| 安卓运行时输入、API 35 模拟器启动 | 通过（0 秒）、通过 | 通过（1 秒）、通过 |
| 国际版运行时、构建、单测、lint | 均通过（20、19、5、24 秒） | 均通过（24、25、6、27 秒） |
| 国际版设备测试（允许、拒绝通知） | 均通过（198、277 秒） | 均通过（195、191 秒） |
| 国内版运行时、构建、单测、lint | 均通过（12、16、5、30 秒） | 均通过（11、13、4、19 秒） |
| 国内版设备测试（允许、拒绝通知） | 均失败（270、9 秒） | 均通过（171、172 秒） |
| 桌面 Go、Vitest、TypeScript、开发构建、远程运维面板渲染 | 均通过（5、22、52、451、9 秒） | 均通过（6、7、10、105、5 秒） |
| 合计 | 17/19 通过，24 分 10 秒，退出码 1 | 19/19 通过，16 分 59 秒，退出码 0 |

首轮国内版允许通知组报告完成 106 项，收尾时报 `device 'emulator-5580' not found`。拒绝通知组启动时同样找不到该设备。完整复跑时国际版两组各 102 项、国内版两组各 106 项，均正常结束。两轮 Vitest 均通过 285 项、跳过 3 项。

**结论：验收通过。** 第 1 条由用户在 Alienware 上确认，第 2 至 5 条由 Codex 实测通过，Mac mini 本地检查完整复跑 19/19 通过。
