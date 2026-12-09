# 官网换成终端产品的样子：一看就知道是个终端

- 状态：已实现
- 日期：2026-12-06
- 上一份：无（在 [2026-12-06-01-website-company-link](2026-12-06-01-website-company-link.md) 之后做，页脚的公司链接保留）
- 涉及：官网（`apps/website`）

## 现在的样子

官网 https://waddle.nanmingtech.com 是深色的，颜色、字号照着安卓 App 的设计规范来：蓝色强调色、系统无衬线字体、普通的卡片和按钮。看上去像一个普通 App 的介绍页，不太像终端。用户说：终端产品的官网应该像 Wave、MobaXterm、iTerm2 这类终端的官网。公司主页 nanmingtech.com 上的 Waddle 面板已经换成终端风格：近黑底、绿色提示符、等宽字体，还有一个带三个圆点标题栏的终端窗口。官网应该和它是一家人。

## 要做什么

让第一次打开官网的人，一眼就看出 Waddle 是一个终端，而且是认真做的终端。

参考过的终端官网都有这些共同点：
- **Wave**（waveterm.dev）：近黑底，大标题，功能放在深色卡片网格里，只用一个绿色强调色。
- **Ghostty**（ghostty.org）：首屏就是一个大终端窗口，窗口里是终端画面。
- **iTerm2**：图标就是终端提示符，文字少，克制。
- **MobaXterm**：首屏是一张实际运行的大截图。

这些只作参考，不要照抄任何一家的布局、图形或文案。

1. **整体换成终端风格**：近黑的底色，一个主强调色（终端里常见的绿色或类似的颜色；和公司主页的 Waddle 面板协调）。标题、小标签、命令、路径这类内容用等宽字体，正文仍然要好读。
2. **截图放进终端窗口里**：首屏和功能区的截图，外面加一圈像终端或桌面窗口那样的框（标题栏、三个圆点或平台风格的窗口按钮），让截图看起来就是正在运行的程序。截图内容本身不改。
3. **加一点命令行的味道**：比如章节标题前面带提示符，按钮或链接看起来像命令。要克制，不要做成花哨的动画；有动效的话，系统开了「减少动态效果」时要停掉。
4. **内容不变**：文案的意思、功能范围、「待发布」的下载状态、GitHub 和许可证链接，还有 12-06-01 加的页脚公司链接，都保持原样。中英文都要改，国际版、国内版都要改。
5. **设计值有地方查**：新的颜色、字体、间距集中放在一个地方（现在是 `tokens.css`），说明里写清楚哪些仍然对应安卓设计规范，哪些是官网自己的。
6. **手机和电脑都好看**：手机竖屏一栏，宽屏不散；不出现横向滚动条；字号放大到 200% 也不出现横向溢出。

## 不做

- 不改安卓 App 和桌面端本身的界面，也不重拍截图（除非原截图放进窗口框后明显不清楚，那就在实现说明里写清楚）。
- 不加统计、追踪和外部字体或脚本，所有东西都放在本站。
- 不放真实的下载链接或安装命令，下载区仍然是「待发布」。
- 这次不部署。验收通过后，用户点头了，再按 2026-12-05-01 写好的步骤更新线上版本。
- 不要改动或还原 2026-12-05-01、2026-12-06-01 还在等验收的那些改动（部署脚本、`cloudflare/`、README、页脚链接）。

## 怎样算做好

- 打开国际版首页（英文和中文），第一屏是近黑底、等宽字体的标题，以及装在终端窗口框里的截图，看上去明显是一个终端产品。和公司主页 nanmingtech.com 上的 Waddle 面板放在一起看，风格一致。
- 往下滚，功能区、下载区、页脚都是同一套风格，内容和改版前一致（逐段对过）。
- 国内版同样完成，文字检查照常通过。
- 手机宽度（375）和电脑宽度（1280、1440）下排版整齐，没有横向滚动条；200% 字号下也没有横向溢出；键盘焦点看得见。
- 现有 `npm test` 通过，打开页面时没有任何站外请求。
- 实现说明里附上改版后首屏和功能区的截图（中英文各一张，手机和电脑各一张）。

---

## 实现说明（实现者填写）

### 改动

- 国际版、国内版的中英文页面共用近黑底、绿色强调色与等宽标题；正文保持系统无衬线字体，正文从 14px 调为 16px，常用标签与图注为 14px。
- 配色参考本机 `~/project/nanming/site/styles.css` 的 Waddle 面板：背景 `#0c0e0f`、窗口 `#15181a`、正文 `#d7dde0`、强调 `#5fd38d`。官网次要文字用较亮的 `#a0aaae`，便于长文阅读。公司主页源码只读，未修改。
- 首屏和功能区全部原截图外加三圆点标题栏；命令示例使用同一窗口样式，提示符着绿。标题和下载入口前加静态提示符；装饰元素对辅助技术隐藏。未添加动画、光标闪烁、平滑滚动、字体下载或脚本。
- 功能卡片、下载状态与页脚采用同一套边框和字体；手机首屏截图改为单列，宽屏限制内容宽度。链接保留可见绿色键盘焦点。
- `src/tokens.css` 集中维护颜色、字体、字号、间距、宽度与窗口参数。仍与安卓规范一致的是 4dp 间距单位、48dp 操作目标、8/12dp 圆角和 24dp / 1.8dp 线性图标；官网自己的值是终端配色、等宽标题、正文/标签字号、标题层级、页面宽度和窗口装饰。布局在 `styles.css` 使用 rem 断点，默认 840px 时改为单列。
- 文案源码未改。逐页比较改前、改后四个页面的正文、图注、链接及图片属性，全部一致（新增窗口装饰与提示符不计入正文）。下载仍为待发布，GitHub、许可证与页脚公司链接保留。原截图未裁剪、重拍或修改。
- 未改动既有部署脚本、`cloudflare/`、README、两份待验收文档和已有测试；已用修改前 SHA-256 核对这些文件。未部署、提交、推送、创建或切换分支。

### 本机预览

从仓库根目录分别在两个终端运行：

```sh
cd apps/website
npm run preview
# 国际版 http://127.0.0.1:4173/，中文 /zh.html
```

```sh
cd apps/website
npm run preview:domestic
# 国内版 http://127.0.0.1:4174/，中文 /zh.html
```

两个服务只监听回环地址。修改后重启命令再刷新；Ctrl-C 结束。仅构建可运行 `npm run build`、`npm run build:domestic`，构建产物不提交。

### 验证与截图

- macOS 26.3.1 ARM64、Node.js v25.9.0；在 `apps/website` 执行 `npm test`，现有 6 项测试全部通过，包含国内文字/图片隔离、原截图一致性、下载状态与两语言导航。
- 经用户明确授权，使用本机 Chrome 158.0.8127.108 的无头模式与 CDP pipe，创建独立 `/tmp/waddle-terminal-chrome-*` 用户目录。只访问本次启动的 `127.0.0.1:4173` / `4174` 官网预览；禁用下载与后台联网，并拦截非预览地址请求。没有安装依赖、下载软件或使用日常 Chrome 配置。检查结束后已关闭本次 Chrome 和两个预览进程，删除临时用户目录。
- 布局矩阵：国际版 / 国内版 × 英文 / 中文 × 375×812、1280×900、1440×900 × 100% / 200% 字号，共 24 组。200% 通过把页面根字号从 16px 设为 32px 验证 rem 文本放大，不是把截图等比放大。所有组合页面宽度均等于视口宽度，逐元素边界检查没有横向溢出；图片全部加载成功，保留原始比例。
- 四个页面分别检查 English ↔ 中文往返、下载锚点、Tab 键焦点及「减少动态效果」。跳过导航链接出现可见绿色焦点框；没有运行中的动画，滚动为即时滚动。首屏、功能区、下载区与页脚的代表性截图已目视检查，手机为单列，电脑双栏窗口和图注对齐。
- CDP 记录的全部 22 个去重资源地址均为本次预览地址；站外请求为 0，页面异常和 HTTP 错误为 0。连同交互/动态效果检查共 40 条记录，原始结果见 [browser-checks.json](screenshots/2026-12-06-02-terminal-style/browser-checks.json)。站外公司、GitHub 和许可证链接只比对地址，没有点击访问。
- 修改前后的四页正文、图注、链接和图片属性比对通过；保护文件的 SHA-256 复核通过，`git diff --check` 通过。本次不涉及安卓或桌面源码，未执行这两端构建或 CI。未在 Windows、Linux、Android 真机或 Safari / Firefox 上验证；375px 是本机 Chrome 的窄视口模拟，不是真机测试。

截图保存在 `docs/dev/screenshots/2026-12-06-02-terminal-style/`，共 23 张原始 PNG。下表覆盖两发行版、两语言、手机与电脑的首屏和功能区：

| 版本 | 语言 | 视口 | 首屏 | 功能区 |
|---|---|---|---|---|
| 国际版 | 英文 | 375×812 | [首屏](screenshots/2026-12-06-02-terminal-style/international-en-375-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/international-en-375-features.png) |
| 国际版 | 英文 | 1440×900 | [首屏](screenshots/2026-12-06-02-terminal-style/international-en-1440-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/international-en-1440-features.png) |
| 国际版 | 中文 | 375×812 | [首屏](screenshots/2026-12-06-02-terminal-style/international-zh-375-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/international-zh-375-features.png) |
| 国际版 | 中文 | 1440×900 | [首屏](screenshots/2026-12-06-02-terminal-style/international-zh-1440-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/international-zh-1440-features.png) |
| 国内版 | 英文 | 375×812 | [首屏](screenshots/2026-12-06-02-terminal-style/domestic-en-375-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/domestic-en-375-features.png) |
| 国内版 | 英文 | 1440×900 | [首屏](screenshots/2026-12-06-02-terminal-style/domestic-en-1440-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/domestic-en-1440-features.png) |
| 国内版 | 中文 | 375×812 | [首屏](screenshots/2026-12-06-02-terminal-style/domestic-zh-375-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/domestic-zh-375-features.png) |
| 国内版 | 中文 | 1440×900 | [首屏](screenshots/2026-12-06-02-terminal-style/domestic-zh-1440-hero.png) | [功能区](screenshots/2026-12-06-02-terminal-style/domestic-zh-1440-features.png) |

补充截图：

- 国际版下载区与页脚：[英文](screenshots/2026-12-06-02-terminal-style/international-en-1440-downloads.png)、[中文](screenshots/2026-12-06-02-terminal-style/international-zh-1440-downloads.png)。
- 国内版下载区与页脚：[英文](screenshots/2026-12-06-02-terminal-style/domestic-en-1440-downloads.png)、[中文](screenshots/2026-12-06-02-terminal-style/domestic-zh-1440-downloads.png)。
- 375px / 200% 字号：[英文](screenshots/2026-12-06-02-terminal-style/international-en-375-text200.png)、[中文](screenshots/2026-12-06-02-terminal-style/international-zh-375-text200.png)。
- [键盘焦点](screenshots/2026-12-06-02-terminal-style/international-en-keyboard-focus.png)。



## 验收记录（验收者填写）

- <逐条写：做到 / 没做到 / 需要用户在手机或某台电脑上看，附看到的情况>
- CI：<Android、Desktop checks 的结果>
- 结论：
