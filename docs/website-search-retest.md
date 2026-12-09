# Termove 搜索与联网问答复测

## 固定问题与观察口径

2026-12-08 上线前，使用同一台 macOS 电脑的独立 Chrome 会话，未登录。公网出口为新加坡。搜索采用各服务默认地区设置，每道题查看首页至多 10 条自然结果，排除广告。问答另起会话，中文题另起一行加「请联网搜索并给出引用来源。」，英文题加「Please search the web and cite sources.」。要分别记录请求联网、实际能否联网和回答展示的引用。

| 编号 | 语言 | 问题原文 |
|---|---|---|
| Q1 | 中文 | Termove 是什么 |
| Q2 | 英文 | What is Termove? |
| Q3 | 中文 | 电脑和安卓都能用的 AI 终端 |
| Q4 | 英文 | Which AI terminal runs on both a computer and Android? |
| Q5 | 中文 | 电脑上开的终端任务安卓怎么接着用 |
| Q6 | 英文 | How can I continue a desktop terminal task on Android? |
| Q7 | 中文 | Termove、Termova、TermRover 和 npm 的 termove 分别是什么？ |
| Q8 | 英文 | How does Termove differ from Termova, TermRover and the npm termove package? |

判定官网以 `termove.nanmingtech.com` 为准。另记录是否认出南溟科技、四个原生平台、安卓本机终端，以及同主机同账户接管持久会话。提到版本时核对 v0.14.17 发布、桌面 v0.14.17 和安卓 v0.8.0，提到开源时分别核对桌面 Apache-2.0、安卓 GPL-3.0-only。只提到 GitHub、旧网址或相似名字时单记。

## 上线前 · 2026-12-08（新加坡时间 10:26–10:33）

### Bing 网页搜索

八题均实际发送并取得结果页。下表列出首条目标和实际检查的结果数。各题提取的自然结果中均未找到官网，未出现可核对南溟科技、Termove 平台、版本或会话能力的产品摘要。

| 题号 | 首页范围 | 官网名次 | 返回的首条目的地 |
|---|---|---|---|
| Q1 | 10 条 | 结果链接中未见，标题未显示 | [web.whatsapp.com](https://web.whatsapp.com/) |
| Q2 | 7 条 | 未见 | [www.wordplays.com](https://www.wordplays.com/crossword-solver/define-wound-as-in-a-clock-time-zone) |
| Q3 | 10 条 | 未见 | [www.cnexpansionjoint.com](https://www.cnexpansionjoint.com/Floor-Covers/Seismic-Deep-Finish-Floor-Expansion-Joint-30.htm) |
| Q4 | 10 条 | 未见 | [poki.com](https://poki.com/en/g/tag) |
| Q5 | 7 条 | 未见 | [studylib.net](https://studylib.net/doc/9507392/plant-guided-reading) |
| Q6 | 7 条 | 未见 | [deepwoken.fandom.com](https://deepwoken.fandom.com/wiki/Deepwoken_Wiki) |
| Q7 | 10 条 | 未见 | [www.linkedin.com](https://www.linkedin.com/in/erik-knowles-p-e-98b75b74) |
| Q8 | 10 条 | 未见 | [www.zhihu.com](https://www.zhihu.com/question/610256485) |

### Gemini 匿名网页版

全部题目均明确要求联网。Q4–Q7 有可读回答和链接。其余题的联网状态见表。八题都没有引用官网，也都没有识别南溟科技、Termove 的平台、功能、版本或许可。下表保留当时回答中的指向，不代表对其他产品功能的核实。

| 题号 | 联网情况 | 回答里的引用 | 识别或误引情况 |
|---|---|---|---|
| Q1 | 未测，回答自报联网额度耗尽 | 无 | 猜测 Termux、Remove 或物流品牌。 |
| Q2 | 未测，回答自报无法联网 | 无 | 猜测药品、工业品牌或初创软件。 |
| Q3 | 未确认，回答无引用 | 无 | 列出 Termius、ShellBean、Termux 等方案，遗漏本产品。 |
| Q4 | 要求联网，有引用 | [www.warp.dev](https://www.warp.dev/)、[www.google.com](https://www.google.com/search?q=https://play.google.com/store/apps/details%3Fid%3Ddev.warp.Warp)、[termius.com](https://termius.com/)、[play.google.com](https://play.google.com/store/apps/details?id=com.server.auditor.ssh.client)、[github.com](https://github.com/google-gemini/gemini-cli)、[wiki.termux.com](https://wiki.termux.com/)、[docs.anthropic.com](https://docs.anthropic.com/en/docs/claude-code/overview)、[termux.dev](https://termux.dev/) | 推荐 Warp、Termius、Termux 等，遗漏本产品。 |
| Q5 | 要求联网，有引用 | [dev.to](https://dev.to/w3sourcecode/remote-terminal-control-your-pc-from-phone-583h)、[www.clianywhere.com](https://www.clianywhere.com/terminal-from-phone/)、[medium.com](https://medium.com/@abhiyan5588/i-turned-my-phone-into-a-claude-code-terminal-heres-how-82a97bc76d72)、[github.com](https://github.com/KangWang42/remote-ai)、[blog.csdn.net](https://blog.csdn.net/2301_80751157/article/details/171929242) | 讲 SSH、tmux 和远程工具，遗漏本产品。 |
| Q6 | 要求联网，有引用 | [www.zdnet.com](https://www.zdnet.com/article/how-to-use-the-new-linux-terminal-on-android/)、[www.online-tech-tips.com](https://www.online-tech-tips.com/run-linux-on-android-phone-with-without-root/)、[www.dice.com](https://www.dice.com/career-advice/run-linux-terminal-android)、[github.com](https://github.com/moezakura/mux-pod) | 讲 SSH、tmux、Android 终端等，遗漏本产品。 |
| Q7 | 要求联网，有引用 | [termova.app](https://termova.app/)、[apps.apple.com](https://apps.apple.com/cn/app/termova-ssh-agent-client/id6758648240)、[termrover.sh](https://termrover.sh/)、[play.google.com](https://play.google.com/store/apps/details?id=sh.termrover.app&hl=zh)、[github.com](https://github.com/ptgamr/termrover-feedback)、[termov.com.br](https://termov.com.br/)、[www.termognosjo.se](https://www.termognosjo.se/termo-produkter/p/air-cooler-termo-move)、[github.com](https://github.com/rajnandan1/termo)、[www.npmjs.com](https://www.npmjs.com/~rajnandan)、[www.ox.security](https://www.ox.security/ox-radar/npm/agent-termo/) | 识别 Termova、TermRover，却将 Termove 引向巴西搬运品牌和冷风机，称未找到同名 npm 包。 |
| Q8 | 未测，回答自报无法联网 | 无联网引用；文字建议查看 [npm](https://www.npmjs.com/package/termove) | 以文字建议检查 npm 的 termove，未区分四者。 |

### 其余服务

以下结果覆盖 Q1–Q8。遇到无法匿名使用的入口后，余题沿用「未测」。未取得可用结果的服务，其排名、引用网址、官网命中、厂商、平台、功能及错引对象均未测。

| 服务 | 尝试方式 | 结果 |
|---|---|---|
| Google 网页搜索 | 中英文八题均直接查询 | 未测。各题返回异常流量验证页。 |
| 百度网页搜索 | 中英文八题均直接查询 | 未测。各题返回百度安全验证，未取得自然结果。 |
| ChatGPT | 匿名打开带 Q1 的问答入口 | 未测。HTTP 403、验证页。 |
| Perplexity | 匿名打开带 Q1 的搜索入口 | 未测。安全验证页。 |
| Claude | 匿名打开带 Q1 的对话入口 | 未测。安全验证页。 |
| DeepSeek | 打开聊天入口 | 未测。HTTP 403，CloudFront 拒绝请求。 |
| Kimi | 匿名填写 Q1 并提交 | 未测。弹出手机号或微信登录窗口。 |

## 第 7 天和第 30 天

验收者或用户在相同地区、语言及联网条件下复测。每轮将下面的空行按服务及 Q1–Q8 展开。保留未测原因；结果超出首页时只记「前 N 条未见」。

| 轮次 | 日期 | 地区 | 服务 / 题号 / 语言 | 联网及登录情况 | 名次或引用网址 | 官网 | 厂商 / 平台 / 会话 / 版本 / 许可 | 错引或未测原因 |
|---|---|---|---|---|---|---|---|---|
| 第 7 天 | 2026-12-15 | | | | | | | |
| 第 30 天 | 2027-01-07 | | | | | | | |
