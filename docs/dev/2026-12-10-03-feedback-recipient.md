# 官网反馈发到指定的公司邮箱

- 状态：已实现
- 日期：2026-12-10
- 上一份：[官网反馈改用公司邮箱](2026-12-08-01-website-feedback-nanming-mail.md)
- 涉及：官网国际版和国内版

## 现在的样子

官网通过 Lark 公共邮箱给自己发信，用户在自己的公司邮箱里看不到 Termove 的测试反馈。

## 要做什么

两个渠道的中英文表单均由 `hello@nanmingtech.com` 发信，投递至 `zhonghuawu@nanmingtech.com`。访客填写的邮箱继续用于回复。

## 怎样算做好

SMTP 收件人与邮件头的收件人一致。正式站成功提交一条带编号的反馈后，收件人可用编号核对投递。

## 实现说明

调整了 SMTP 收件人和邮件头的 To 字段。认证账号、信封发件人和发件人显示名沿用公共邮箱配置。测试分别检查发件人、收件人及访客的回复地址。

Windows 和 Mac mini 各通过 32 项官网测试。Cloudflare 已发布[生产部署 07094341](https://07094341.termove-website.pages.dev)，国际版和国内版均通过 `verify-online.py` 比对。正式站国际版中文页提交了编号 `TM-1210-07094341` 的反馈，Lark 接受后显示「已收到，谢谢！」。收件箱归类待收件人确认。

Mac mini 运行 `python3 scripts/local-checks.py` 全部通过，共 15 分 9 秒。安卓国际版、国内版均通过运行时、构建、单元测试、lint 和两种通知授权下的设备测试。桌面端通过共享会话 Go 测试、Vitest、TypeScript 和开发构建。

## 验收记录

待验收。
