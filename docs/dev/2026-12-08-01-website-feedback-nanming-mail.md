# 官网意见反馈改用南溟科技的公司邮箱收发，不再经过个人 Gmail

- 状态：已实现
- 日期：2026-12-08
- 上一份：[2026-12-06-12](2026-12-06-12-website-feedback.md)（意见反馈）；同时解开 [2026-12-07-01](2026-12-07-01-termove-rename.md) 阶段 1 第 2 步的阻塞
- 涉及：官网（`apps/website`，国际版和国内版）

## 现在的样子

新官网 `termove.nanmingtech.com` 已上线，但「意见反馈」发不出去：表单经个人 Gmail 发信，Gmail 拒绝了登录（见 2026-12-07-01 实现说明里的 503 复查），访客点发送只看到「稍后再试」。

2026-12-07 用户开好了南溟科技的公司邮箱，在 Lark（飞书国际版）邮箱上，`nanmingtech.com` 的 MX、SPF、DKIM 都已验证：

- `hello@nanmingtech.com`：公共邮箱，发件人名「Nanming Technology」，成员是用户本人；它的 IMAP/SMTP 目前是关着的。
- `zhonghuawu@nanmingtech.com`：用户本人的邮箱。

域名的 SPF 只允许 Lark 发信，所以从官网发出的信也要经 Lark 发出，否则会进垃圾箱或被拒。

## 要做什么

用户的要求：反馈相关的邮箱都换成南溟科技的邮箱。

1. 官网的意见反馈（国际版、国内版，中英文）都从 `hello@nanmingtech.com` 发出，发件人显示「Nanming Technology」，收件人是 `hello@nanmingtech.com`。访客留的邮箱照旧只作联系方式和回复地址。
2. 不再经过个人 Gmail：线上配置、官网 README 的部署说明、测试里不再要求或提到个人 Gmail 账号和它的应用密码。
3. 部署者只需要在 Cloudflare 后台填**一个**发信凭据（Lark 给 `hello@` 生成的第三方客户端密码），其余地址写在配置里也可以。实现说明里写一份给用户照着做的步骤：在 Lark 管理后台哪里打开 `hello@` 的 IMAP/SMTP、哪里生成密码、在 Cloudflare `termove-website` 的 Production 填到哪个名字下、填完告诉谁。
4. 失败时的表现不变：发不出去就保留草稿、提示稍后再试；日志照旧只记失败环节和原因类别，不记表单内容、邮箱、密码和服务器回复原文。
5. 用户填好凭据后，重新部署到生产，两个渠道各发一封真实反馈，记下成功时间，由用户确认 `hello@nanmingtech.com` 收到、没进垃圾箱。然后接着做 2026-12-07-01 阶段 1 剩下的步骤（下载逐按钮验证、两个旧域名 301 到新站、删旧项目），结果写进那份文档的实现说明。用户已同意这次生产部署和旧项目清理（2026-12-07 授权，2026-12-08 再次确认「把剩下的都做完」）。

## 不做

- 不改 Lark 后台和 Cloudflare 的安全设置，不替用户生成、查看或填写密码。
- 不改 DNS 里的邮件记录（MX、SPF、DKIM）。
- 不改反馈表单的外观、文案和字段。
- 不改公司主页 `~/project/nanming` 和其他仓库。
- 不 commit、不 push、不建分支、不切分支、不用 worktree。

## 怎样算做好

- `npm test` 通过（国际版、国内版都构建）；线上代码和文档里找不到个人 Gmail 发信的要求。
- 用户只填一个凭据、重新部署后：国际版和国内版各提交一次反馈，页面显示发送成功；`hello@nanmingtech.com` 收到两封，发件人是 Nanming Technology，不在垃圾箱，Reply-To 是访客留的邮箱。
- 故意填错凭据（或缺凭据）时，页面保留草稿并提示稍后再试，日志只有失败环节和原因类别。
- 实现说明里有给用户的 Lark 和 Cloudflare 操作步骤，照着能做完。

---

## 实现说明（实现者填写）

两个渠道的中英文表单都经 Lark SMTP 发送纯文本邮件，信封发件人和收件人固定为 `hello@nanmingtech.com`，显示名为 Nanming Technology。访客邮箱只作联系信息和 Reply-To。Worker 只读取一个发信 Secret，收到 Lark 对完整邮件的接受响应后才显示成功。缺凭据、服务拒绝或超时会保留草稿，生产日志只记录失败环节和原因类别。

**本机试用**　在 `apps/website` 运行 `npm test`。运行 `npm run preview` 后打开 <http://127.0.0.1:4173/zh#feedback>，或运行 `npm run preview:domestic` 打开 <http://127.0.0.1:4174/domestic/zh#feedback>。填写测试文字和回复邮箱，发送后在终端检查模拟邮件。用 `PREVIEW_MAIL_FAILURE=1` 启动同一预览命令，可以检查失败提示和保留的草稿。

**用户填写凭据**

1. 在 Lark 管理后台进入「产品设置 → 邮箱 → 地址管理 → 公共邮箱」，找到 `hello@nanmingtech.com`，点「编辑」，开启「IMAP/SMTP 服务」并保存。
2. 再次编辑同一公共邮箱，在 IMAP/SMTP 参数里复制 Lark 为它生成的「IMAP/SMTP 密码」。需要重新生成时，在该密码旁点「重置」。[Lark 公共邮箱操作说明](https://www.larksuite.com/hc/en-US/articles/360048487998-admin-create-a-public-mailbox)
3. 在 Cloudflare 进入「Workers & Pages → termove-website → Settings」，选择 **Production**，在「Variables and Secrets」点「Add」。名称填 `FEEDBACK_LARK_APP_PASSWORD`，值粘贴上一步的密码，选 **Secret / Encrypt** 并保存。[Cloudflare Pages Secret 说明](https://developers.cloudflare.com/pages/functions/bindings/#secrets)
4. 回到本对话告诉 Codex「已填好」，密码只留在后台。Codex 将重新部署，并在不同限流分钟从国际版英文和国内版中文各提交一封真实反馈，记录成功时间。请在 Lark 切换到 `hello@nanmingtech.com` 的收件箱，核对两封都在收件箱、发件人显示 Nanming Technology，并用「回复」核对 Reply-To。收件确认后继续改名需求的旧域名跳转验证和旧项目清理。

**生产验证（2026-12-08，新加坡时间）**

- macOS 上 `npm test` 共 25 项通过。发布脚本再次测试、构建两个渠道并上传 Worker。Cloudflare 确认 `termove-website` 的生产部署成功，正式域名为 `termove.nanmingtech.com`。`verify-online.py --new-domain-only` 已比对两套静态产物，并检查四页的反馈入口、确认页和下载跳转。[本次部署](https://c1ae8e73.termove-website.pages.dev)
- Production 尚缺 `FEEDBACK_LARK_APP_PASSWORD`。09:55:57 国际英文表单和 09:59:11 国内中文表单分别返回 HTTP 503，都保留测试草稿并显示对应语言的重试提示。国内这次 POST 的 Worker 日志为 `{"event":"feedback_failure","stage":"mail_credentials","reason":"missing"}`。本机另做了 Lark SMTP 的 TLS 握手，EHLO 返回 250 并声明支持 PLAIN。
- 两渠道成功投递时间、回复地址和收件箱归类待用户填好凭据后验证。新域名的 26 个下载按钮、逐路径计数与新旧站合并报表已另记入[改名需求](2026-12-07-01-termove-rename.md#2026-12-08-新域名逐按钮下载与合并报表)。

## 验收记录（验收者填写）

- <逐条写：做到 / 没做到 / 需要用户在手机或某台电脑上看，附看到的情况>
- CI：<Android、Desktop checks 的结果>
- 结论：
