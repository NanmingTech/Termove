# 修复 Windows 接管 Mac 持久会话时的 helper 路径和命令参数

- 状态：已实现
- 日期：2026-12-08
- 上一份：[2026-12-06-04](2026-12-06-04-cross-device-sessions.md)
- 涉及：桌面端 SSH 连接与跨设备会话（Windows 客户端、macOS 运行端）

## 现在的样子

2026-12-08 Alienware 与 Mac mini 实测：Mac GUI 创建的持久会话能通过 Windows SSH CLI 接管并从 Mac GUI 接回，但 Windows GUI 接管失败。远端列表返回不存在的 `~/.termove/bin/wsh`，实际 helper 在 `Library/Application Support/termove/bin/wsh`。另有完整接管命令被错误拆成 Shell 参数、含空格的自定义 helper 路径无法启动的问题。

## 要做什么

用户在本次对话明确要求改代码修复上述问题。Windows 桌面应能用远端实际运行的 helper 创建、列出和接管会话；路径含空格或引号时仍可正常工作。接管时完整保留命令参数，断开再接入后原画面、工作目录和进程不变，Mac 能主动接回。

## 不做

- 不实现 2026-12-08-04 的整套 Windows 检查、发布和流程改造。
- 不改系统安全设置、SSH 服务或非测试会话，不发布、不提交、不推送、不切分支。
- 不通过创建兼容路径或修改已安装二进制来代替源码修复。

## 怎样算做好

- 远端返回实际可执行的 helper 路径，自定义及含空格路径不导致误判未安装。
- Windows GUI 能接管 Mac 持久会话，不再报 helper 不存在或只显示帮助；输入命令及参数完整到达远端。
- 断开重连、Mac GUI 接回后画面、目录、变量和持续进程保持一致；只结束本次测试会话。
- 针对上述失败补充回归测试，记录 Windows 检查和实际 GUI 验证结果与限制。

---

## 实现说明（实现者填写）

本需求依据用户直接授权整理。已修复以下三处，不涉及原 2026-12-08-04 的发布流程：

- 远端 connserver 返回 `os.Executable()`，复用正在运行的 helper；本机桌面 helper 取值不变。
- SSH 与 WSL 执行非交互命令时逐个引用参数，确保整个会话接管命令作为 Shell 的一个 `-c` 参数传入。
- connserver 探测和启动均引用自定义 helper 路径；仅展开开头的 `~/`，其余空格、引号、美元符号等保持字面值。

补充了三类回归测试：实际运行的 helper 路径、真实 POSIX shell 下的完整 session 参数传递、含空格及特殊字符的 connserver 路径（含 `~/`）。Windows 受影响 Go 包通过，已有符号链接测试因普通用户权限限制单独排除；三个包的测试程序也在 Mac mini 原生执行并全部通过，包含该符号链接测试。共享 sessionhost 检查、TypeScript 检查和开发构建通过。前端 204 项测试中一次发布配置测试在并行构建时超时，其所在文件单独复跑通过。

实际 GUI 验证使用 Windows 源码开发构建和本次编译的 Darwin arm64 helper（位于独立的 `Helper Space/wsh` 路径），Mac 使用已安装的 Termove 0.14.17。Mac GUI 创建的会话被 Windows GUI 接管、关闭视图后再次接入，再从 Mac GUI 主动接回：原画面、标记变量、工作目录、Shell PID 和持续 sleep PID 保持一致。另从 Windows GUI 新建 Mac 持久会话，工作目录也含空格，自动接入成功。测试会话均只操作本次创建的 UUID。

复测入口：运行隔离开发构建后，`settings → Cross-device sessions → zhonghua@macmini → Connect and list sessions`，选择本轮新建会话的 `Take over`。关闭共享终端只断开；再次打开面板并接管同一 UUID 即可恢复。远端 helper 也须包含本修复；仅更新 Windows 程序无法改变旧 helper 返回的路径。含空格的 `conn:wshpath` 应填原始路径，不需要手工增加 Shell 引号。

未发布、未提交、未推送；原 Windows TermBay 安装包没有被本次开发构建替换，源码安装包未重新打包。未在 WSL 实机运行，WSL 改动共享同一参数引用函数。被另一设备接管时，Windows 原视图仍显示现有的 `Disconnected; task remains on host` 和退出 -1；它表示主动交接，区别于修复前的 helper 不存在导致无法接入。

耗时、截图及完整记录见本地忽略目录 [修复验证报告](../../artifacts/codex/session-helper-fix/report.md) 和 [原 Windows 试跑报告](../../artifacts/codex/windows-smoke-test/report.md)。辅助 Taskfile 和独立启动脚本也保留在修复报告目录。没有修改系统安全设置，开发测试配置关闭遥测并使用回环诊断地址。

## 验收记录（验收者填写）

- 待验收。
