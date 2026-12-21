# Termove 全平台官网

主站和 `/domestic/` 的中英文页面都只展示一个安卓下载按钮，提供同一份带 Codex 的 ARM64 APK。0.4.1 的统一入口仍指向已公开的 `Termove-international-debug.apk`，后续新版本使用 `Termove-Android-arm64.apk`。旧版本的历史下载链接继续有效。

独立静态官网。构建只需要 Node.js 20+，没有第三方依赖，不需要 `npm install`，不依赖安卓或桌面端工程。两个版本通过 Cloudflare Pages 手动上线。页面资源从本站加载，下载点击由服务器计数。访客可在页脚上方提交意见反馈，Worker 处理表单并发信。

## 官网上线与更新

本次迁移的目标为 `https://termove.nanmingtech.com`，中文页为 `/zh`。发布脚本使用 Cloudflare Pages 项目 `termove-website` 的 `main` 生产环境，通过 Direct Upload 部署。线上切换进度见[改名实现说明](../../docs/dev/2026-12-07-01-termove-rename.md)。

`cloudflare/_headers` 给本项目设置 `Cache-Control: public, max-age=0, must-revalidate, no-transform`，阻止 Cloudflare 自动注入统计脚本，保持已验收 HTML 原样。部署时国际版放在站点根目录，国内版放在 `/domestic/`，Pages Worker 处理下载跳转和来源传递。页面和下载响应使用 `private, no-store, no-transform`，避免复用其他访客的来源。

每次更新约三步，**先让用户明确批准本次上线**；不能因推送或验收完成就自行发布。以下命令从仓库根目录执行：

1. 确认待发布官网已经验收，运行 `cd apps/website && npm run preview` 看国际版的英文、中文和手机布局，然后退出预览并回到仓库根目录。构建产物不提交。
2. 在临时目录安装固定版本的官方部署工具，再执行手动部署：

   ```sh
   npm install --prefix /tmp/termove-cloudflare-tools --cache /tmp/termove-npm-cache --no-audit --no-fund wrangler@4.171.0
   python3 apps/website/scripts/deploy.py --approved --wrangler /tmp/termove-cloudflare-tools/node_modules/wrangler/bin/wrangler.js
   ```

   需要 Python 3 和满足 Wrangler 要求的 Node.js（本次使用 v25.9.0）。`--approved` 表示已经取得本次用户批准，不能代替批准。脚本先验证工具版本、跑 `npm test`、重新构建两种发行版，再从 `~/.config/nanming/cloudflare-sites-token` 读取令牌并去掉换行等空白。令牌文件必须仅用户可读；令牌只传给 Wrangler 部署子进程，不 export 到 shell，不放在参数、仓库或临时文件中。部署关闭 Wrangler 磁盘日志和遥测，输出再做令牌脱敏。工具安装与构建进程拿不到令牌。脚本把国际版放到站点根目录，把国内版放到 `/domestic/`，并打包 `_headers`、Worker 及其安装包清单，使用 `cloudflare/wrangler.toml` 声明共享数据集绑定。不要在 shell 中读取或打印令牌。
3. 执行线上比对，再用浏览器检查：

   ```sh
   python3 apps/website/scripts/verify-online.py
   ```

   此检查不需要令牌，使用默认 TLS 证书验证，确认英文及中文的 HTTP → HTTPS 跳转、`no-transform` 响应头，并逐字节比对两个渠道的线上文件与本地产物。脚本用 HEAD 检查每个下载按钮的 302 和精确的 GitHub 目标、未知安装包的 404、旧域名的 301，这些探测不会计入报表。上线后用浏览器实际点击一次「下载 APK」，确认收到文件，几分钟后查询下载点击。浏览器再打开正式域名，检查 English → 中文 → English、中文地址直接打开与刷新、两张首屏图片、下载区状态、手机宽度无横向滚动，以及 Network 中页面资源只来自本站。记下本次部署 URL 与检查结果。Pages 的 `/index.html` → `/`、`/zh.html` → `/zh` 是正常规范化跳转。

首次部署先在新项目恢复 `VISITS` 和反馈发信 Secret，部署并绑定新域名。先运行 `python3 apps/website/scripts/verify-online.py --new-domain-only` 核对四页、下载和反馈入口，再实际确认点击统计和两个渠道的反馈收件。通过后逐个转移两个旧域名的绑定和代理 CNAME，等证书 active 后检查带参数的旧书签和旧表单提交。全部通过后清理旧项目。后续更新只需部署与比对。

## 本地预览

在仓库根目录执行：

```sh
cd apps/website
npm run preview
```

打开 `http://127.0.0.1:4173`。启动时自动构建国际版，默认英文；顶部 English / 中文在同渠道的最终地址间切换，不需要 JavaScript。修改源码后重启预览命令、刷新页面。Ctrl-C 停止预览。

国内版在另一个终端运行：

```sh
cd apps/website
npm run preview:domestic
```

打开 `http://127.0.0.1:4174/domestic/`。两个预览都只监听本机回环地址，不对外开放。

仅生成静态产物、执行检查：

```sh
npm run build             # dist/international，默认发行版
npm run build:domestic    # dist/domestic
npm test
```

可用上述预览命令试用完整导航和表单。两个发行版互不覆盖，生成的 `dist/` 已忽略，不提交。构建只复制该版本实际使用的图片，不携带文案源码或另一版本的页面。

## 意见反馈

### 本地试用

用上面的预览命令打开国际版 `http://127.0.0.1:4173/zh#feedback` 或国内版 `http://127.0.0.1:4174/domestic/zh#feedback`。切换 English 可以检查英文表单。在网址加上 `?utm_source=x#feedback` 可以检查邮件的推广来源。

1. 写一条反馈，可选平台和联系邮箱，再点发送。浏览器显示本页语言的确认页，可刷新或返回同版本、同语言首页。关掉 JavaScript 也可以完成整个流程。
2. 在启动预览的终端查看模拟邮件的标题、回复地址和正文。本地预览只输出到此终端，即使 shell 有生产变量也不会发信。预览没有 Cloudflare 国家信息，该栏显示「—」。直接双击静态 HTML 可以浏览表单，提交需要预览服务。
3. 把反馈内容留空，或填写格式不对的邮箱，可以检查对应的提示。要试投递失败，先停止对应预览，再用 `PREVIEW_MAIL_FAILURE=1 npm run preview` 或 `PREVIEW_MAIL_FAILURE=1 npm run preview:domestic` 启动。失败页保留草稿供重试。连续提交会看到稍后再试的提示，下一分钟可以再试。

### 上线时的邮件配置

两种渠道和语言共用 Lark 公共邮箱。Worker 通过 TLS 连接 `smtp.larksuite.com:465`，以 `hello@nanmingtech.com` 登录并发信，显示名为 **Nanming Technology**。所有反馈投递至 `zhonghuawu@nanmingtech.com`。访客可选的邮箱只进入正文和 Reply-To。Lark 接受完整邮件后，浏览器才会转到确认页。

在 Cloudflare Pages 项目 `termove-website` 的 Production 添加一个加密 Secret，名称为 `FEEDBACK_LARK_APP_PASSWORD`，值为上述公共邮箱的 IMAP/SMTP 专用密码。保存后重新部署。测试和构建使用模拟凭据。完整的后台菜单和试投步骤见[本次实现说明](../../docs/dev/2026-12-08-01-website-feedback-nanming-mail.md#实现说明实现者填写)。

缺凭据、SMTP 拒绝或投递超时（20 秒）会保留草稿并提示稍后再试。Worker 日志仅含失败环节和原因类别。表单保留同源检查、隐藏字段和 64 KiB 上限。每来源每自然分钟限一次，实例内限流和当前边缘节点的一分钟缓存都使用带密钥的摘要。缓存不提供跨节点原子锁。

`npm test` 使用模拟投递测试成功、重复提交、字段错误、投递失败和超时。`scripts/verify-online.py` 逐字节比对两版静态页，针对每个反馈地址只用 HEAD 核对提交端点和确认页。真实收件、到达时间和邮箱里的「回复」由获准上线后人工试投确认。

## 页面、发现文件与下载报表

运行 `node apps/website/scripts/downloads.mjs --visits --days 7` 可查看页面和发现文件按路径、来源域名、推广来源和可识别爬虫汇总的读取数。类型 `page` 是四个首页，`discovery` 是 robots.txt、llms.txt、sitemap.xml。无已知爬虫名称显示「—」，不代表已确认是真人。下载报表单列如下。


从仓库根目录运行，只需要 Node.js 20+。命令沿用 nanming 仓库 `tools/visits.py` 的 Account Analytics Read 令牌，从 `~/.config/nanming/cloudflare-analytics-token` 读取（文件权限 `600`）。只有只读 Cloudflare 查询会收到令牌。GitHub 走公开 Releases API。

```sh
node apps/website/scripts/downloads.mjs                 # 最近 7 天，默认看人
node apps/website/scripts/downloads.mjs --days 30       # 支持 1–92 天
node apps/website/scripts/downloads.mjs --days 7 --bots # 只看识别出的爬虫
node apps/website/scripts/downloads.mjs --days 7 --first-opens # 已上报的首次打开次数
node apps/website/scripts/downloads.mjs --days 7 --usage # 按随机安装号、UTC 日、版本、平台和指标查看累计值
```

- **官网点击数**统计这段时间内到达有效下载地址的 GET 请求。一个人点两次就计两次，取消下载也会留下点击记录。报表按 UTC 日期、安装包（发行标签和文件名）、来源网站和国家汇总两版点击，按 Analytics Engine 的采样权重计数。
- **GitHub 累计下载数**来自公开发布仓库当前发行标签下每个安装包的 `download_count`，包括官网、GitHub、其他来源和机器人。迁移之前的 GitHub 计数保留在原仓库，官网点击历史仍在同一数据集。它不受报表天数或爬虫开关影响。两组数字都不能证明安装成功。
- **首次打开次数**使用独立的 `termove-first-open` 索引，按收到请求的 UTC 日期、平台、版本及发行版汇总。重装、清除数据或新建桌面配置可能再次计数。桌面尊重现有统计开关。网络中断且结果不明时宁可漏计，避免重复计数。公开接口没有设备身份验证，因此不能用来核实独立人数。
- **使用统计**使用 `termove-usage`，每个安装、日期、平台、版本、发行版和指标取累计最大值，重传相同快照只计一次。时长单位为秒，桌面按已有的活跃/前台分钟估算；安卓按前台时间和最近一分钟的交互估算。桌面计终端/文件块创建、SSH 连接、AI 面板打开和命令次数；安卓计进入终端、远程、文件、AI 页及其活跃时长。安卓设置主动开启，桌面沿用使用统计开关。编号仅用于此报表，重装、换配置或关闭后重开可能生成新编号。
- 记录使用 `nanming_site_visits`。国际版的网站名是 `termove`，国内版是 `termove-cn`。`blob2` 里的下载路径带有页面语言、发行标签和文件名。例如 `/domestic/download/zh/v0.14.17/Termove-domestic-debug.apk` 来自国内中文页。标签 v0.14.17 中两个 APK 的应用版本都是 v0.8.0。
- 从外站进入官网时，服务器只把来源主机名和认可的公开推广标签带到语言切换和下载链接。小红书和 X 的推广链接可分别加 `?utm_source=xiaohongshu` 和 `?utm_source=x`。可用标签在 `cloudflare/_worker.js` 的 `campaigns` 中维护。浏览器未提供来源且没有有效标签时显示 `direct`。服务器不保存 IP、完整 User-Agent、Cookie、来源页面的完整 URL 或点击者标识。
- 本地运行预览后可打开 `http://127.0.0.1:4173/zh?utm_source=x` 检查下载按钮，或用 `curl -I http://127.0.0.1:4173/download/zh/v0.14.17/Termove-international-debug.apk` 查看 302 和目标地址。本地预览不会写入线上数据集。

## 改文案、设计与截图

- `src/content.mjs`：每个文案键下并排维护 `en`、`zh`；页面标题、描述、图片替代文字与说明也在这里。国际版专有段落和图片在构建时选择，国内版不靠 CSS 隐藏内容。
- `src/render.mjs`：顶部、双端首屏、按电脑/手机分组的功能、下载和底部；语义结构、线性 SVG 图标、GitHub/许可证地址。安装包、发行标签和下载路由在 `src/downloads.mjs` 中维护，构建、跳转和报表共用这份清单。
- `src/tokens.css`：颜色、系统字体、20/16/14/12 字号、4dp 间距单位、48dp 操作目标、8/12dp 圆角、24dp/1.8dp 图标参数的唯一入口。每组注释标明对应 [Android 设计规范](../../docs/dev/android-design-system.md) 的章节。网页用 `rem` 对应规范数值并尊重浏览器文字缩放。
- `src/styles.css`：布局使用这些变量。840px 对应 App 宽屏导航断点，窄屏按正文、图片的阅读顺序堆叠；479px 以下收紧外边距。规范更新时先改 tokens；若规范改变布局规则，再调整本文件。
- `assets/screenshots/`：Android 图片来自 Termove 的两个 ARM64 发行版，在独立的 API 35 模拟器中使用演示文件拍摄。桌面图片取自本机 Electron 客户端。官网使用原始截图，历次验收原图另存在 `docs/dev/screenshots/`。`assets/screenshots.json` 逐张记录来源和尺寸，新图还固定 SHA-256、捕获方式与审查记录。点击图片查看原图。中英文页面共用桌面英文/安卓中文截图，图注已说明。

更换截图时，把新的真实截图复制到官网目录，更新 `assets/screenshots.json` 的来源与尺寸，以及 `src/content.mjs` 的 `editions` 映射和对应说明。不要改动需求 02 的截图。图片中不要带真实账号、Key 或私人文件。国内版要逐张目视检查：现有国内账号截图中仍写有海外兼容协议名，因此官网改用国内设置页的「账号」入口截图；展开终端截图两版共用，里面没有海外服务内容。

终端示例展示命令，不是在线终端；SSH 示例中的 `demo-host` 是虚构主机。后续工具明确标为未包含；文案按已存在的两端能力组织。国内版更新图片名单时也要更新 `tests/build.test.mjs` 的已审查名单。

## 验证

`npm test` 校验双语页面、站内链接/锚点、图片尺寸和原图一致性、下载按钮的站内跳转、匿名点击字段、统计故障和报表、国内产物无海外服务文字及图片隔离、重建清理与版本互不覆盖。

浏览器验收：在 375px 和 1280px 以上宽度分别检查两版，English → 中文 → English，检查整页文案和图注、下载锚点、无横向溢出、图片原比例、键盘焦点与原图链接。放大文字时也应完整可读。自动构建检查不能代替这一步。

2026-11-23 验收记录：macOS 26.3.1 ARM64 / Node.js v25.9.0，`npm test` 6 项通过，两版构建通过。经用户明确授权，以本机隔离 Chrome + CDP 检查两版 × 两语言 × 375×667、390×844、1280×800、1440×900，共 16 组：两张首屏图片完整可见、无横向溢出、图片比例正确、语言往返和下载锚点正常，国内文字检查通过。1440px 下 200% 字号无横向溢出；另逐张目视审查国内图片。原生界面工具和侧边浏览器不可用，已通过本机 CDP 完成浏览器验证。未部署或发布。

## 产品页参考与这次排法

按用户补充要求，于 2026-11-23 搜索并阅读官方产品页：

| 参考 | 本页采用的思路 |
|---|---|
| [Warp Terminal](https://www.warp.dev/terminal) | 产品定位、平台与主要操作集中在首屏；先解释任务，再展开功能。 |
| [Wave Terminal](https://www.waveterm.dev/) | 用真实工作区说明终端、文件、AI 和布局之间的关系，按具体工作任务展开。 |
| [Termius](https://termius.com/) | 把跨平台支持放在首屏明显位置，电脑与手机都是产品主体。 |

这是信息组织参考，不是功能来源。没有借用竞品图片、下载链接、用户数字、服务承诺或上游免费额度。首屏改为简短居中文案与较大的双端截图，长图注合并；功能明确分为电脑和手机，并增加页内跳转。颜色、字号体系、线性图标、间距和圆角沿用 03；只新增一个基于 4dp 单位的首屏媒体宽度变量，不添加渐变或发光。

## 桌面截图来源与重拍

官网使用 2026-12-07 从 Termove 0.14.17 的 macOS ARM64 应用截取的两张 1280×760 原图。截图来自隔离的演示配置，使用 Electron 真实渲染页面和回环 CDP。

- `desktop-workspace.png` 展示本地 Bash 与旁边的 Markdown 预览。文件来自 `desktop-demo.mjs prepare` 创建的临时演示项目。
- `desktop-ai.png` 展示同一工作区与 Termove AI 面板。选中的 Local model 连接本机确定性测试服务，响应已在图中标明。演示不使用真实账户或 API Key。
- 国内版与国际版共用这两张桌面图。Android 终端、命令助手与账号/设置分别从各自版本拍摄。展开布局取自国内版，可供两版共用。截图来源、尺寸与哈希见 `assets/screenshots.json`。

重拍步骤（截图辅助脚本要求 Node.js 22+；官网构建仍只需 Node.js 20+；不修改桌面跟踪文件）：

1. 在官网目录执行 `node scripts/desktop-demo.mjs prepare`，记下打印的临时目录。下面把该目录记为 `DEMO_DIR`，不要用个人配置或个人文件。
2. 桌面端已有 Node 依赖，且 `dist/bin/` 中有对应版本的 `wavesrv.arm64`、`wsh-0.14.17-darwin.arm64` 时，可直接启动。缺少二进制时按桌面 BUILD 说明准备运行产物，检查生成命令不要改动任何被跟踪文件；本次只生成了运行所需的忽略产物，没有执行生成绑定、安装依赖或格式化。
3. 从 `apps/desktop` 运行（把 `DEMO_DIR` 设为步骤 1 的输出）：

   ```sh
   TERMOVE_HOME="$DEMO_DIR/legacy" \
   TERMOVE_CONFIG_HOME="$DEMO_DIR/config" \
   TERMOVE_DATA_HOME="$DEMO_DIR/data" \
   TERMOVE_NOCONFIRMQUIT=1 \
   WCLOUD_ENDPOINT=https://127.0.0.1:9 \
   WCLOUD_PING_ENDPOINT=https://127.0.0.1:9 \
   WCLOUD_WS_ENDPOINT=wss://127.0.0.1:9 \
   npm run dev -- -- --user-data-dir="$DEMO_DIR/electron" --remote-debugging-port=9225 --remote-debugging-address=127.0.0.1
   ```

4. 保持遥测关闭，跳过欢迎引导。新建标签，关闭默认首页中的私人 home 文件浏览器及在线浏览器区块。只保留一个应用窗口。**进入新终端后显式 `cd` 到步骤 1 的 `demo` 子目录**，设置 `export PS1='demo $ '`，清屏，只运行该目录的 `ls`、`cat notes.txt`。用 `wsh view` 打开该目录中生成的 `README.md`，排成左右区块。截图前检查实际工作目录、标题、终端回显，不能依赖默认 cwd。
5. 调整窗口内容区至 1280×760（导出尺寸以系统缩放为准）。从官网目录执行 `node scripts/capture-desktop.mjs /tmp/desktop-workspace-new.png`。脚本只连本机 9225 端口，输出原始 PNG，不覆盖已有文件。
6. 要拍 AI 图，在另一个终端从官网目录运行 `node scripts/desktop-demo.mjs serve`，在 App 中按 `Cmd+Shift+A` 打开面板，确认选中 `Local model`，输入 `Check the demo workspace using the local test connection.`。看到完整演示响应后，用捕获脚本另存 PNG。不要把模型设置页里的兼容协议名拍入国内截图。
7. 逐张目视审查后复制原图到 `assets/screenshots/`，更新 `assets/screenshots.json` 的日期、版本、来源、尺寸和 SHA-256。桌面外观变更时两张图一起重拍，再构建两版、跑 `npm test` 并检查两版网页。退出临时桌面、模型服务，关闭调试端口；保留原有应用与已有预览进程不动。

## 功能核对的边界

本次真实桌面运行确认了 Bash 命令、AI 自定义本地地址的流式响应、`term_get_scrollback` 返回演示终端输出、Markdown 预览、编辑并保存演示文件、区块由左右拖为上下排列。现有 `go test ./pkg/jobmanager ./pkg/remote/... ./pkg/wshrpc/wshremote` 最终通过，覆盖持久会话断连/重连流管理和远程文件相关逻辑；没有连接真实外部 SSH 服务器，也没有测试真实付费模型、本地模型推理、Windows 或 Linux 桌面运行。SSH 文案保留辅助程序与持久会话前提，不承诺远端重启后恢复。

早期官网（2026-11-23）沿用需求 02 已运行的截图、61 项设备测试和折叠布局记录作为各功能的运行证据；本轮还在 `API 35 / emulator-5554` 打开既有安装，确认本地 Bash、文件入口、快捷键和 AI 命令入口，未替换 APK、未使用真机或真实凭据。具体账号登录、模型生成和折叠布局结果以 02 的记录为准，不把既有模拟器安装冒充最新源码验收。
