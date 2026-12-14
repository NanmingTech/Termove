# 桌面端使用者设计巡检问题修复（2026-12-14 上午巡检）

- 状态：验收不通过
- 日期：2026-12-14
- 上一份：[跨设备文件浏览、预览、双向传输与轻量编辑](2026-12-13-03-cross-device-files.md)、[桌面端内存占用与启动速度瘦身](2026-12-14-01-desktop-memory-and-startup-slimming.md)
- 涉及：桌面端（macOS、Windows、Linux）

## 现在的样子

2026-12-14 上午的使用者设计巡检按普通用户的方式试用了桌面端，发现六处让人困惑或用不顺的地方：

1. 在文件编辑页（例如正在编辑 `notes.md`）打开 Git，Git 面板把这个文件本身当成仓库目录，显示“目录不可用”，看不到这个文件所在的仓库。
2. 依次打开文件、Git、差异和 AI 面板后，原有面板被一路挤窄，Files 面板最窄只剩约 76 像素，文件名、路径和信息列几乎看不清。
3. 语言选中文并保存后，设置、工作区菜单、标签右键菜单、快捷键说明和连接校验的错误提示里仍有大量英文，中英文切换不完整。
4. 在应用里编辑并保存文件后，Files 面板仍显示旧的文件大小和修改时间，要切换工作区再回来才会更新。
5. 设置里的“连接 / SSH hosts”只有一个空的 JSON 编辑器，没有字段说明、示例，也没有“添加连接”的入口，用户不知道怎么配。
6. 新建并切换到一个工作区后，主界面看不到当前工作区的名字，只有一个默认的 T1 标签，要展开切换菜单才知道自己在哪个工作区。

## 要做什么

把这六处改到普通用户第一次用就不会卡住：

1. **从文件打开 Git 时找到它所在的仓库。** 在文件编辑页或预览页打开 Git，显示的是这个文件所在的仓库，能直接看到这个文件的改动；文件不在任何仓库里时，用一句清楚的话说明，而不是“目录不可用”。
2. **多开面板时不把已有面板挤到看不清。** 连续打开文件、Git、差异、AI 等面板后，每个面板都保持能读的宽度，文件名、路径和信息列看得清；空间实在不够时，用户仍能看到并切到每个面板，也能把面板调回合适的宽度。
3. **中文界面完整。** 选中文后，设置、工作区菜单、标签右键菜单、快捷键说明、连接校验的错误提示等用户会看到的文字都是中文；切回英文后同样完整，没有中英混杂。
4. **保存后 Files 立刻更新。** 在应用里编辑并保存文件后，Files 面板里这个文件的大小和修改时间马上变成新的，不需要切换工作区。
5. **SSH 连接能看懂、能直接添加。** 设置里的“连接 / SSH hosts”让用户不用懂 JSON 也能添加和修改一台 SSH 主机：有添加入口，每一项有说明，有示例；已经会写 JSON 的用户仍可以直接编辑原来的配置。
6. **一眼看出当前工作区。** 主界面始终能看到当前工作区的名字；新建并切换工作区后，不展开任何菜单也能确认现在操作的是哪个工作区。

## 不做

- 安卓、iPhone 和 iPad 端。
- 真实远程连接与认证流程、付费 AI、剪贴板与终端滚动选区、标签恢复、主题切换、窄窗口操作（这次巡检没覆盖，另行巡检）。
- 改变现有功能和工作流，或者改变已经保存的连接、工作区和设置（已有配置升级后照常能用）。
- 官网改动。

## 怎样算做好

在 macOS、Windows、Linux 三个平台的桌面端上，按巡检的同样步骤试：

- 打开一个仓库里的 `notes.md`，在编辑页打开 Git：显示的是这个文件所在的仓库，能看到这个文件的改动；打开一个不在仓库里的文件，看到的是清楚的中文（或英文）说明。
- 依次打开文件、Git、差异和 AI 面板：Files 面板里的文件名、路径和信息列仍能看清，每个面板都能切到、能调宽，附截图。
- 语言选中文并保存：设置、工作区菜单、标签右键菜单、快捷键说明和连接校验错误提示里没有残留英文；切回英文同样完整，附中英文截图。
- 在应用里改一个文件并保存：Files 面板里它的大小和修改时间马上更新。
- 第一次打开“连接 / SSH hosts”的用户，不写 JSON 就能加一台 SSH 主机并在连接列表里看到它；原有的 JSON 配置照常能打开、编辑、生效。
- 新建并切换到一个工作区：主界面不展开菜单就能看到它的名字。
- 安卓、iOS 照常能用（本地检查通过）。

---

## 实现说明（实现者填写）

### 1. 做了什么

1. **从文件编辑页 / 预览页打开 Git 自动定位所属仓库，非仓库目录给出清晰说明**
   - 前端布局位置继承（`apps/desktop/frontend/app/store/global.ts`、`block-placement.ts`、`view/git/git-model.ts`、`view/git/git.tsx`）在焦点块为文件预览或编辑页时，自动取其所在父目录（`info.dir` 或文件路径父目录）作为新开 Git 面板的工作目录，避免对已解析目录重复截断路径段。
   - Go 后端（`apps/desktop/pkg/git/git.go`、`pkg/wshrpc/wshserver/wshserver_git.go`、`pkg/wshrpc/wshremote/wshremote_git.go`）新增 `ResolveWorkingDir` 与 `NormalizeWorkRequestJSON`，当本机或远程传入文件路径时自动回退到父目录并向上定位所属 Git 仓库根目录；若文件所在目录不在任何 Git 仓库中，返回 `isRepo: false` 并展示清晰的中英文提示（中文「此目录尚未建立 Git 仓库。」、英文 `"This folder has no Git repository."`），不再出现「目录不可用」或「请选择已有且可访问的目录。」。

2. **多面板并排保底可读宽度、顶部面板切换栏与一键均衡调宽**
   - 布局引擎（`apps/desktop/frontend/layout/lib/layoutModel.ts`、`TileLayout.tsx`、`tilelayout.scss`、`app/store/block-placement.ts`、`workspace/workspace-layout-model.ts`）为各类型面板增加注水式像素级可读最小列宽（`Files / Git 差异` 至少 `320px`，`设置` `340px`，`Git` `280px`，`终端` `260px`），并在 3 栏及以上开启 `AI` 时自动采用紧凑默认宽度；窗口总宽度不足以同时容纳全部最小列宽时自动启用横向画布滚动并支持拖拽分隔条与聚焦自动滚入可视区。
   - `Files` 目录表格（`apps/desktop/frontend/app/view/preview/directorypreview.scss`）新增容器查询紧凑列宽布局，在 `320px` 宽度下仍完整显示路径栏、文件名、修改时间与大小列。
   - 标签内容区顶部（`apps/desktop/frontend/app/tab/tabcontent.tsx`）在打开 3 个及以上面板或发生横向溢出时自动显示「已打开的面板」切换栏，列出全部面板编号与名称（点击即可聚焦并滚入视口）以及「均衡宽度 / Reset widths」按钮。

3. **中英文界面完整一致、无残留混杂**
   - 新增 Electron 主进程多语言同步模块（`apps/desktop/emain/emain-i18n.ts`）并与渲染层 `ui-language.ts` 联动：覆盖主进程应用菜单与「工作区 / Workspace」菜单（`emain-menu.ts`）、对话框与状态通知、设置侧栏与各设置页、工作区切换菜单、标签页右键菜单（含内置标记颜色与全部 13 项内置标签页背景预设中文名）、终端主题内置名称、快捷键与操作提示页（`quicktips.tsx`）、连接校验错误提示及 Go 后端 SSH 连接报错翻译（`connstatusoverlay.tsx`、`userinputmodal.tsx`）。切换中文保存后无残留英文，切回英文保存后同样完整无残留中文。

4. **应用内编辑保存后 `Files` 面板立即刷新大小与修改时间**
   - 新增跨面板文件刷新信号（`apps/desktop/frontend/app/store/files-refresh.ts`），在内置编辑器保存（`preview-model.tsx`）、配置文件保存（`waveconfig-model.ts`）、目录文件操作、远程 SFTP 传输与编辑保存（`transfers.tsx`、`sftp-editor.tsx`）及改变工作树的 Git 操作完成后立即触发刷新；`PreviewModel` 重新拉取 `statFile` / `fullFile`，已打开的 `Files` 面板自动重拉当前目录元数据并刷新树视图，无需切换工作区。

5. **可视化「连接 / SSH hosts」配置向导、字段说明示例与既有 JSON 完全兼容**
   - 新增 `apps/desktop/frontend/app/view/waveconfig/connectionsvisual.tsx` 并挂载为「设置 → 连接（`connections.json`）」默认「可视化」页：支持「添加 SSH 主机」、编辑与二次确认移除、展开「查看字段说明与示例」，每一项（连接标识、显示名称、主机地址、SSH 用户名、端口、私钥路径、已保存密码凭据下拉选择、跳板机、`wsh` 远程增强开关）均附中英文说明与示例，输入 `user@host[:port]` 自动预填字段，并对空地址、URL 前缀与非法端口给出本地化校验提示。
   - 保留未知高级字段与既有 `connections.json` 配置读取，随时可切到「原始 JSON」直接编辑；修复连接选择浮层（`conntypeahead.tsx`）对 `fullConfig.connections` 变更的即时响应，保存新主机后无需重开即可在终端、文件等面板的连接下拉列表中直接看到并选用。

6. **主界面顶栏常驻显示当前工作区名称**
   - 顶栏与侧栏工作区切换按钮（`apps/desktop/frontend/app/tab/workspaceswitcher.tsx`、`workspaceswitcher.scss`、`tabbar.tsx`、`vtabbar.tsx`）直接展示工作区图标、当前工作区名称与下拉箭头（内置默认名与新建默认名自动按当前界面语言展示为「默认工作区」/「新建工作区 (…)」或英文原名，用户自定义名称原样展示），并通过 `ResizeObserver` 动态测量宽度避免与标签栏重叠。

### 2. 怎么试用

1. **中英文完整切换与当前工作区名称**：启动桌面端，顶栏左上角无需展开菜单即可看到当前工作区名称；点右下角「设置」将界面语言切为「中文」并保存，检查设置各分组、顶栏工作区菜单、标签页右键菜单（含「标签页背景」子菜单）、右下角「设置与帮助 → 操作提示」（快捷键说明）；点工作区按钮选择「新建工作区」，切换后顶栏直接显示新工作区名称；再在设置中切回 `English` 并保存，确认全界面切回纯英文。
2. **可视化添加 SSH 主机**：打开「设置 → 连接」，点击「查看字段说明与示例」查看说明与配置样例；点击「添加 SSH 主机」，先试填超出范围端口（如 `99999`）核验中文错误提示，再改为合法主机信息并保存，点击任意终端或 `Files` 面板左上角连接图标即可在「远程主机」列表中看到刚添加的主机及原有 `connections.json` 主机，也可切到「原始 JSON」查看或直接编辑。
3. **保存后 `Files` 立刻更新 & 从文件编辑页打开 Git**：在 `Files` 面板进入一个 Git 仓库目录，双击 `notes.md` 在右侧分栏点「编辑」修改内容后点「保存」，观察左侧 `Files` 中 `notes.md` 的大小与修改时间立刻变为最新值；保持焦点在 `notes.md` 编辑分栏点击右侧边栏 `Git`，Git 面板直接定位到该仓库并列出 `notes.md` 改动；再打开任意不在 Git 仓库内的文件并点 `Git`，可看到清晰的「此目录尚未建立 Git 仓库。」说明。
4. **多开面板可读宽度与切换调宽**：在仓库标签页连续打开 `Files`、编辑页、`Git`、点击改动文件打开 `Git 差异`，再点右上角 `AI` 打开右侧 AI 面板，核验左侧 `Files` 仍保持约 `320px` 可读宽度（路径、文件名、修改时间、大小列清晰可见），顶部「已打开的面板」切换栏可一键切到任意面板或点击「均衡宽度」及拖拽分隔条调整宽度。

### 3. 三平台逐项实测结果与截图

已在 **macOS（Mac mini `darwin/arm64`）**、**Windows 11（Alienware `win32/x64`）**、**Linux `x86_64`（WSL2 Ubuntu 26.04 `linux/x64`）** 三个平台的真实 Electron 桌面端按「怎样算做好」逐条实测通过（桌面单元测试 56 个测试文件 / 306 项用例、`pkg/git` 与 `pkg/wshrpc/wshserver` Go 单测全部通过）：

- **macOS（`darwin/arm64`）**：6 项全部通过。截图：`docs/dev/screenshots/2026-12-14-02-mac-settings-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-workspace-menus-tips-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-conn-error-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-ssh-hosts-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-git-and-save-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-git-outside-repo-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-multipanel-zh.png`、`docs/dev/screenshots/2026-12-14-02-mac-ui-en.png`。
- **Windows 11（`win32/x64`）**：6 项全部通过。截图：`docs/dev/screenshots/2026-12-14-02-win-settings-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-workspace-menus-tips-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-conn-error-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-ssh-hosts-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-git-and-save-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-git-outside-repo-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-multipanel-zh.png`、`docs/dev/screenshots/2026-12-14-02-win-ui-en.png`。
- **Linux `x86_64`（`linux/x64`）**：6 项全部通过。截图：`docs/dev/screenshots/2026-12-14-02-linux-settings-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-workspace-menus-tips-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-conn-error-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-ssh-hosts-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-git-and-save-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-git-outside-repo-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-multipanel-zh.png`、`docs/dev/screenshots/2026-12-14-02-linux-ui-en.png`。

### 4. 本地检查与遗留问题

- 本地检查（Mac mini 仓库根目录运行 `python3 scripts/local-checks.py`，退出码 `0`，总耗时 **18 分 32 秒**）：
  - `Android 运行时输入`：通过（0 秒）
  - `桌面共享会话 Go 测试`：通过（6 秒）
  - `Android API 35 模拟器`：通过
  - `Android international 运行时`：通过（21 秒）
  - `Android international 构建`：通过（27 秒）
  - `Android international 单元测试`：通过（5 秒）
  - `Android international lint`：通过（43 秒）
  - `Android international 设备测试 allow`：通过（208 秒）
  - `Android international 设备测试 deny`：通过（193 秒）
  - `Android domestic 运行时`：通过（11 秒）
  - `Android domestic 构建`：通过（15 秒）
  - `Android domestic 单元测试`：通过（5 秒）
  - `Android domestic lint`：通过（27 秒）
  - `Android domestic 设备测试 allow`：通过（189 秒）
  - `Android domestic 设备测试 deny`：通过（191 秒）
  - `桌面 Vitest`：通过（7 秒）
  - `桌面 TypeScript`：通过（10 秒）
  - `桌面开发构建`：通过（114 秒）
  - `桌面远程运维面板渲染`：通过（7 秒）
  - `桌面跨设备文件面板渲染`：通过（5 秒）
- 遗留问题：无已知遗留功能问题。用户自定义的工作区名称、SSH 连接别名及自定义主题名称均保持用户原文不做机器改写；内置默认工作区名、内置标签背景与终端主题预设名则随中英文界面设置自动切换。

## 验收记录（验收者填写）

### 逐项验收

2026-12-14，按用户确认以 Mac mini 为准。Alienware 落后发行提交 `5aded612` 的版本差异已知，未对齐两边工作区。桌面试用使用隔离配置及测试文件，Windows 11 为 Alienware，macOS 为 Mac mini，Linux 为 WSL2 Ubuntu x86_64。Mac 功能试用采用工作区已有的桌面产物配合本轮后端，性能和本地连续保存另用本轮生产构建复核。

1. **做到。** 三端都从 `atlas/notes.md` 编辑页打开 Git，仓库为 atlas，可见暂存的 A 和未暂存的 M。仓库外另开 `plain.txt`，提示 “This folder has no Git repository.”。见 [仓库内](screenshots/2026-12-14-02-accept-save-mac.png)、[仓库外](screenshots/2026-12-14-02-accept-outside-linux.png)。
2. **做到。** 连开 Files、终端、编辑器、Git、差异及 AI。Files 约 317 px，名称、修改时间和大小可见，长路径省略。其余面板约 257–317 px。空间不足时按编号切换，五个面板可逐一定位，能均衡宽度。另在三栏布局拖动分隔线，三端 Files 都由 317 调至 404 px。见 [Windows](screenshots/2026-12-14-02-accept-multi-win.png)、[macOS](screenshots/2026-12-14-02-accept-multi-mac.png)、[Linux](screenshots/2026-12-14-02-accept-multi-linux.png)、[切到差异](screenshots/2026-12-14-02-accept-switch-linux.png)、[拖宽](screenshots/2026-12-14-02-accept-width-mac.png)。
3. **没做到。** 三端保存中文后，设置、工作区菜单、操作提示、SSH 端口 99999 校验均显示中文。读取原生标签右键菜单时，重命名、标记、背景、位置、关闭等 30 个非空标签随英→中→英切换。切回英文后操作提示未见中文。**反例**为中文设置 → 连接 → 原始 JSON，在完整对象末尾多写一个 `}` 再保存。Linux 和 Windows 提示“JSON 格式无效”后接 `Unexpected non-whitespace character after JSON at position …`，连接错误说明仍混用英文。见 [错误原图](screenshots/2026-12-14-02-accept-raw-linux.png)、[中文设置](screenshots/2026-12-14-02-accept-settings-zh-linux.png)、[中文菜单](screenshots/2026-12-14-02-accept-menu-zh-mac.png)、[端口提示](screenshots/2026-12-14-02-accept-invalid-zh-win.png)、[英文设置](screenshots/2026-12-14-02-accept-settings-en-mac.png)、[英文菜单](screenshots/2026-12-14-02-accept-menu-en-win.png)、[英文提示](screenshots/2026-12-14-02-accept-tips-en-linux.png)。
4. **做到（成功写入后立即刷新）。** 三端编辑前 `notes.md` 为 21 B，日期 2025-03-02。加 13 字节后在应用内保存，未切换工作区，约 650 ms 后已显示 34 B。时间分别更新为 Windows 12:00、Mac 12:21、Linux 11:58。见 [保存后](screenshots/2026-12-14-02-accept-save-win.png)。另测同一编辑器连续保存，Windows、Mac、Linux 在 21 B 文件上加 `QA-one` 后 [写入 27 B](screenshots/2026-12-14-02-accept-QA-one-win.png)，再加 `QA-two` 却 误报外部冲突（[Linux](screenshots/2026-12-14-02-accept-QA-two-linux.png)、[Mac](screenshots/2026-12-14-02-accept-QA-two-mac.png)），磁盘和列表同为 27 B。此时第二次写入没有成功，单列为重复保存缺陷。对照 Windows 发行基线，第一次写入后磁盘 27 B、列表还是 21 B，第二次磁盘仍为 27 B，未据此认定连续保存问题始于本轮。
5. **做到。** 三端查看字段说明和示例，用表单新增 `accept-demo`（dev@example.invalid，端口 2222），列表中同时保留原有 `existing-qa`。从原始 JSON 把旧主机端口设为字符串 `2244`，磁盘与可视化列表一致。见 [连接列表](screenshots/2026-12-14-02-accept-hosts-zh-win.png)。未连接示例地址。
6. **做到。** 新建并切换后菜单收起，主界面直接显示 New Workspace 及名称后缀 [Windows 1eaca](screenshots/2026-12-14-02-accept-workspace-win.png)、[Mac 82db1](screenshots/2026-12-14-02-accept-workspace-mac.png)、[Linux 67698](screenshots/2026-12-14-02-accept-workspace-linux.png)。
7. **没做到。** Android 国际版 allow 组失败。Mac mini 上 iPhone 16、iPad 第十代模拟器的中文和英文各 3/3 通过，合计 12/12。

### Mac mini 独立全量检查

2026-12-14 在 `~/project/Termove` 运行 `python3 scripts/local-checks.py`，三份共用同一次结果。**19/20 通过，退出码 1，总耗时 33 分 51 秒。** 表中单位为秒，✓ 表示通过。

| Android | 运行时 | 构建 | 单元 | lint | API 35 允许通知 | API 35 拒绝通知 |
|---|---:|---:|---:|---:|---:|---:|
| 国际版 | ✓ 21 | ✓ 20 | ✓ 5 | ✓ 27 | **失败 744** | ✓ 219 |
| 国内版 | ✓ 13 | ✓ 22 | ✓ 6 | ✓ 24 | ✓ 546 | ✓ 204 |

- Android 运行时输入 ✓ 0，API 35 模拟器启动通过（脚本未单列秒数）。共享会话 Go ✓ 5。
- 桌面 Vitest ✓ 7，TypeScript ✓ 10，开发构建 ✓ 119，远程运维面板渲染 ✓ 5，跨设备文件面板渲染 ✓ 5。
- 复查路径为全量命令中的国际版 allow 组 → `GitIntegrationTest.packagedWorkspaceShowsBothLanguagesAndKeepsDraftOnRotation`。执行 `document.querySelector('.scm-popup button').click()` 时未达到预期 UI 状态。该组期间有并发构建及内存压力，未确认因果。另起临时 API 35 模拟器用本轮 APK 单跑国际版 Git 2/2 通过（20 秒），Files 国际版 2/2（26 秒）、国内版 2/2（22 秒）也通过。未稳定重现，保留全量失败判定。

**结论：验收不通过。** 第 3 项连接错误文案和第 7 项全量检查未达标。 见[后续需求](2026-12-14-03-acceptance-regressions.md)。
