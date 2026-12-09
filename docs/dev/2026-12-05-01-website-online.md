# Waddle 官网上线：waddle.nanmingtech.com

- 状态：已实现
- 日期：2026-12-05
- 上一份：无（官网见 [2026-11-23-04-website-all-platforms](2026-11-23-04-website-all-platforms.md)，已验收通过）
- 涉及：官网（`apps/website`）

## 现在的样子

Waddle 全平台官网已经验收通过，但只能在 mac 本机预览，外面的人打不开。公司域名 `nanmingtech.com` 已在 Cloudflare 买好（2027-12-05 到期）。官网有国际版（默认）和国内版两个发行版。

## 要做什么

让任何人在手机或电脑浏览器里输入 **https://waddle.nanmingtech.com** 就能打开 Waddle 官网，看到的就是已经验收通过的**国际版**。

1. **网址**：`https://waddle.nanmingtech.com`，有 HTTPS，浏览器不报不安全。输 `http://` 也会自动到 HTTPS。
2. **上线国际版**：内容以 `main` 上已提交、已验收的官网为准。默认英文，顶部 English / 中文切换照常可用，中文页也能直接打开。
3. **页面和本地预览一样**：截图、图片完整，手机和电脑都排得整齐，下载区仍是「待发布」的状态文字。
4. **以后怎么更新**：在实现说明里写清，以后官网改了、验收通过后，怎么把新版本放上去，大约要几步。每次更新上线都要用户点头，所以不能是推到 GitHub 就自动发布。
5. **部署授权**：用户 2026-12-05 说：「我们把我们写好的waddle 和 youzai 上线。分别是waddle.nanming..... 和 youzai.namming....」，并让 Claude 在 Cloudflare 后台建好专用令牌。令牌放在 mac 的 `~/.config/nanming/cloudflare-sites-token`（文件里可能带换行），权限只有：Pages 编辑、Workers 部署、读取账号设置，以及只对 `nanmingtech.com` 的 DNS 编辑、Workers 路由编辑、读取域名。这次部署用这个令牌。令牌不打印、不复制到别处、不写进仓库、日志或工作流。

## 不做

- 不上线国内版，不做大陆备案。
- 不改官网的内容、样式和截图，不加新页面。
- 不加统计、追踪、广告，不从外部加载字体或脚本。
- 不发布安卓或桌面端版本，不打 tag，不放真实下载链接。
- 不动 `nanmingtech.com` 根域名和别的子域名；`youzai.nanmingtech.com` 由有崽项目自己做。不碰同一 Cloudflare 账号里其他项目的资源。
- 不加推到 GitHub 就自动部署的工作流。

## 怎样算做好

- 在别的电脑或手机上打开 `https://waddle.nanmingtech.com`，能看到 Waddle 官网（国际版），锁形图标正常；`http://` 会跳到 HTTPS。
- 点顶部「中文」到中文页，再点「English」回来，都正常；刷新、直接打开中文页的网址也正常。
- 首屏截图完整显示，手机宽度下没有横向滚动条。
- 打开页面时没有请求任何外部网站（除了 `waddle.nanmingtech.com` 自己）。
- 实现说明写清：用的是 Cloudflare 上的哪个资源（名字）、以后怎么更新上线、怎么确认更新成功。

---

## 实现说明（实现者填写）

### 已部署的内容与资源

- 本次在当前 `main`、当前目录实施，起点 `310e788b`；官网内容仍是已验收提交 `7066d00364225a6726bae573536c0aaab548d3cf`，未修改 `src/`、截图或页面内容。
- 仅构建并上传 `apps/website/dist/international` 的 11 个文件（约 856 KiB），附加一份 Pages `_headers` 部署元数据。国内版未上传；下载区继续显示四个平台的「Coming soon / 即将推出」。
- Cloudflare Pages 新建项目：`waddle-website`；Direct Upload 手动部署，production branch 标签为 `main`，`source: null`，没有 GitHub 集成或自动部署工作流。
- 最终生产部署 ID：`f0e45f54-d153-48d3-9a8d-19bbb9353afb`；部署地址：<https://f0e45f54.waddle-website.pages.dev>；项目地址：<https://waddle-website.pages.dev>。2026-12-05 23:51（新加坡时间）部署成功，域名、证书校验状态均为 `active`。
- 正式域名：<https://waddle.nanmingtech.com>。仅新增该域名的 Pages 绑定与一条代理 CNAME：`waddle.nanmingtech.com` → `waddle-website.pages.dev`（自动 TTL；记录 ID `ae91baa073a7513478bad4454ebe5e0f`）。没有修改根域名、`youzai`、其他子域名、其他项目或域名级配置。
- Pages 的 Web Analytics tag/token 均为 `null`。首次浏览器验证仍发现 Cloudflare 自动注入 `static.cloudflareinsights.com` 统计脚本，故在 `apps/website/cloudflare/_headers` 中为本项目设置 `Cache-Control: public, max-age=0, must-revalidate, no-transform`，重新部署后不再注入，线上 HTML 与本地原文完全一致。这使用 [Cloudflare 官方说明](https://developers.cloudflare.com/web-analytics/get-started/) 的响应头方式，只影响 Waddle Pages；未改全域统计或安全配置。没有加入外部字体、脚本或真实下载链接。HTTP → HTTPS 由 Pages 提供，未改全域重定向设置。

### 以后更新上线（三步）

1. 官网新内容验收通过后，**再次取得用户对本次上线的明确批准**，在本机运行国际版预览检查英文、中文、图片和手机布局。
2. 从仓库根目录运行以下命令，安装固定版本工具并手动上传：

   ```sh
   npm install --prefix /tmp/waddle-cloudflare-tools --cache /tmp/waddle-npm-cache --no-audit --no-fund wrangler@4.171.0
   python3 apps/website/scripts/deploy.py --approved --wrangler /tmp/waddle-cloudflare-tools/node_modules/wrangler/bin/wrangler.js
   ```

   新增脚本 `deploy.py` 会先检查 Wrangler 版本，运行现有 `npm test` 并重新构建国际版，在临时目录复制国际版产物、附加上述 `_headers`，只向固定账号的 `waddle-website` 上传。临时目录在结束后清理。`--approved` 只记录操作者已取得批准，不是自动授权。令牌只从既有私有文件读取并去掉换行等空白，放入部署子进程的环境；不 export 到 shell、不放在命令参数、不复制到其他文件。工具安装、测试和构建不接收令牌；Wrangler 磁盘日志和遥测关闭，输出另做令牌脱敏。后续更新不需重新创建项目或 DNS。
3. 运行 `python3 apps/website/scripts/verify-online.py`（不需要令牌）。它使用正常 DNS 和默认 TLS 校验，验证两种语言的 HTTP → HTTPS、`no-transform` 响应头，并逐字节比对所有线上文件与本地国际版；再用浏览器检查双语往返、中文直达及刷新、图片、手机宽度与 Network。记录部署地址及检查结果。详细命令与注意事项同步写在 `apps/website/README.md`。

### 本次验证

- 环境：本机 macOS 26.3.1 ARM64，Node.js v25.9.0、Python 3.9、Wrangler 4.171.0。
- 现有 `npm test` 6 项全部通过，国际版构建通过；测试临时构建国内版用于既有隔离校验，不上传该产物。
- 两个新增 Python 脚本语法检查通过；部署脚本未传 `--approved` 时在读取令牌和执行部署前退出。
- 域名刚创建时，公共 DNS 已更新而 Mac 所用递归 DNS 仍有 NXDOMAIN 负缓存。等待期间用公共 DNS 返回的 IP 做过诊断，HTTPS 返回 200、HTTP 返回 301，TLS 校验未绕过；该诊断不作为普通域名访问的最终结果。
- 最终在 **2026-12-05 23:52–23:54（新加坡时间）从这台 Mac 实际访问正式域名**：DNS 已自然刷新，未改系统、Tailscale 或路由器设置；`verify-online.py` 使用普通域名通过全部 11 个文件的字节/SHA-256 一致性及响应头校验，不使用指定 IP 或跳过证书验证。
- `http://waddle.nanmingtech.com/` 返回 301 到 HTTPS；中文 HTTP 地址也先跳 HTTPS，再由 Pages 将 `/zh.html` 以 308 规范化到 `/zh`。英文 `/index.html` 规范化到 `/`。校验器兼容 Mac 自带 Python 3.9 的 308 处理，并使用明确的 `WaddleWebsiteVerification/1.0` User-Agent，避免 Pages 对通用 Python UA 的 1010 拒绝；没有降低 Cloudflare 安全设置。
- Mac 原生 Chrome 隐身窗口实际打开 `https://waddle.nanmingtech.com`，默认英文；站点信息显示 **Connection is secure**，没有证书警告。点击「中文」→「English」成功；地址栏直接输入 `/zh.html`、刷新 `/zh` 均正常。
- 在 Chrome 的 **375×812、1280×812** 视口查看中英文：两张首屏截图完整、比例正常；手机页面向下滚动到页尾，未见横向滚动条或内容裁切，四个平台仍显示待发布状态。实际手机、另一台电脑尚未人工验收。
- 最终硬刷新并滚动整页后，Chrome Network 显示英文页共 10 个资源请求，全部来自 `waddle.nanmingtech.com`；中文页连同规范化跳转共 11 个请求，也全部本站。没有 `static.cloudflareinsights.com`、统计脚本或 `/cdn-cgi/rum` 请求；图片、样式成功加载。原始页面保留的 GitHub/许可证链接只有主动点击才导航，本次未点击。
- 最终 `git diff --check` 通过，官网 `src/`、图片、`.github/` 无改动。浏览器检查面板已关闭，保留正式英文首页便于查看。

未构建、发布安卓或桌面端，未触发 GitHub CI；没有 commit、push、tag、切换/新建分支或 worktree。独立手机/另一台电脑的人工验收由验收者补充，本次不把 Mac 的手机尺寸模拟当作真机检查。

## 验收记录（验收者填写）

- <逐条写：做到 / 没做到 / 需要用户在手机或某台电脑上看，附看到的情况>
- CI：<Android、Desktop checks 的结果>
- 结论：
