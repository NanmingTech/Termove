# Termove 0.4.1 · Windows App Certification Kit

2026-12-18 · Windows 11 x64 10.0.26300 · WACK 10.0.26100.9457 · 101.09 s · **OVERALL_RESULT = WARNING**

从 XML 报告提取测试编号、名称、可选性、结果和消息数。原始报告含本机信息，不入库。测试对象为临时签名的 MSIX 副本。退出码 0 表示工具执行完毕，报告有 21 项通过、2 项可选失败、1 项警告。The tool completed successfully. The report contains 21 passes, two optional failures and one warning.

| ID | Test | Optional | Result | Messages |
|---|---|---|---|---|
| 2 | Install signed driver and executable files | Yes | PASS | 0 |
| 11 | User account control run level | Yes | PASS | 0 |
| 77 | Application count | Yes | PASS | 0 |
| 31 | App manifest | No | PASS | 0 |
| 87 | File association verbs | Yes | PASS | 0 |
| 86 | Registry checks | Yes | PASS | 0 |
| 91 | Enterprise Features | No | PASS | 0 |
| 90 | Resource Packages | No | PASS | 0 |
| 70 | Banned file analyzer | No | PASS | 0 |
| 62 | Private code signing | No | PASS | 0 |
| 45 | App resources | Yes | PASS | 0 |
| 61 | Branding | No | PASS | 0 |
| 46 | Debug configuration | Yes | PASS | 0 |
| 52 | Special use capabilities | No | PASS | 0 |
| 56 | ExclusiveTo attribute | No | PASS | 0 |
| 57 | Type location | No | PASS | 0 |
| 55 | Type name case-sensitivity | No | PASS | 0 |
| 54 | Type name correctness | No | PASS | 0 |
| 58 | General metadata correctness | Yes | PASS | 0 |
| 53 | Properties | No | PASS | 0 |
| 89 | Archive files usage | Yes | PASS | 0 |
| 88 | Blocked executables | Yes | FAIL | 83 |
| 63 | Platform appropriate files | Yes | FAIL | 0 |
| 92 | DPIAwarenessValidation | No | WARNING | 2 |

## 异常项 / Findings

- **88**　Termove.exe 和 watcher.node 引用 CreateProcessW。Electron 资源、DLL、语言包、后端及 wsh 中存在 cmd、PowerShell、Bash 等名称。终端按用户要求启动进程，字符串命中本身不能说明所有命令都执行过。/ The scanner found process launch APIs and command names in executables, libraries and resources. Starting user-selected shells is essential to the app. String matches do not establish execution.
- **63**　日志显示检查器在核对 x64 目标时遇到 COM 类未注册（0x80040154），报告未列具体文件。独立核对 PE 头得到 14 个 x64 和 1 个 ARM64。后者是供远端主机使用的 wsh-0.4.1-windows.arm64.exe，不能断言它导致本次失败。/ The checker encountered an unregistered COM class. No offending file was identified in the report. Independent inspection found 14 x64 binaries and one Windows ARM64 remote helper. Its role in this result is unconfirmed.
- **92**　报告提示 DPI 感知异常。日志已识别 Termove.exe 使用 SetProcessDpiAwarenessContext，随后发生同一 COM 异常。主程序内嵌清单含 dpiAware=true/pm。/ WACK warned about DPI awareness after detecting the DPI API and encountering the same COM error. The embedded executable manifest declares per-monitor awareness.

本次在临时目录解包 SDK，未在系统注册组件或更改系统策略。正式提交前在完整安装 WACK 的环境重跑 63 和 92，结合多显示器缩放检查。Recheck 63 and 92 with a fully installed kit and verify mixed-DPI displays before submission.

| SHA-256 | Digest |
|---|---|
| Unsigned MSIX | `ac0238813389c12ea3364fd3be1e29fbb7d298ebd6307981576646f44b69851b` |
| Original XML | `a578c0def6e769f0882018396edb8cc08dd5ed722d900d21629f8d21e1244905` |
