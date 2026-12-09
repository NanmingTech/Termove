# GitHub 上国际版设备测试里的「Python 命令确认」用例要稳定通过（29-01、29-03 没做到的部分）

- 状态：验收通过
- 日期：2026-11-29
- 上一份：[2026-11-29-03-android-packages-fixes](2026-11-29-03-android-packages-fixes.md)、[2026-11-29-01-android-python](2026-11-29-01-android-python.md)
- 涉及：安卓

## 现在的样子

29-01 新加的设备测试 `pythonDraftRunsOnlyAfterConfirmation`（「问 AI」生成的 Python 命令要用户确认后才运行，只运行一次）在本地模拟器 Waddle_API_35 上一直通过：29-03 验收时，两种发行版共跑了 6 次完整套，都通过。但在 GitHub 上已经连续两次失败，都只在**国际版 allow 组**：

- `2a25b287`（[Android 运行](https://github.com/wu-zhonghua/Waddle/actions/runs/46263932731)）：`Command editor did not receive focus`。
- `2277b349`（[Android 运行](https://github.com/wu-zhonghua/Waddle/actions/runs/46273461524)）：29-03 改了等编辑框的方式以后，报 `Editor ai-command did not become ready (focus=true)`。

国际版 deny 组、国内版两组都通过。国际版账号页那两条失败（找不到「AI 模型 · 配置 Key 和模型」）是老问题，由 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md) 处理，不在这份里。

## 要做什么

让这条用例在 GitHub 的四组设备测试里都稳定通过，并且仍然检查它本来要检查的事：生成和编辑命令时不运行，用户确认后只运行一次，工作目录和 Shell 状态能延续。要先弄清楚为什么只在 CI 的国际版 allow 组失败，修真正的原因；不能靠跳过、放宽断言或者只在 CI 上关掉它来让检查变绿。如果原因在 App 本身（比如国际版在通知允许时，命令编辑框确实会丢焦点），就修 App。

## 不做

- 国际版账号页那两条老失败（归 2026-11-24-01）。
- Python、pip、pkg 的功能本身，已经在 29-01、29-02、29-03 验收过。

## 怎样算做好

- 推到 GitHub 后，Android checks 里四组设备测试中，`pythonDraftRunsOnlyAfterConfirmation` 和 `pythonTracebackDiagnosisRunsEditedFixAfterConfirmation` 都通过。除了 2026-11-24-01 负责的账号页两条，没有其他失败。
- 实现说明里写清楚：只在国际版 allow 组失败的原因是什么，改了什么。
- 在安卓模拟器 `Waddle_API_35` 上（不要用 `Youzai_API_35`），国际版、国内版的「问 AI」都照常：生成的命令可以编辑，按回车或点「运行命令」只运行一次。
- 两种发行版的构建、单测、lint、本地设备测试照常通过。

---

## 实现说明（实现者填写）

### 原因与复现

- 读取了 [2277b349 国际版 allow 的 CI 日志](https://github.com/wu-zhonghua/Waddle/actions/runs/46273461524/job/141379317348)。该任务使用 API 35、x86_64、默认 AVD、关闭窗口动画，没有指定手机硬件 profile。旧日志只打印 `focus=true`（这是等待参数，并非实测焦点状态），没有输出编辑框是否存在，因此不能从这行报错断定是通知权限抢走了焦点。
- 在 **Waddle_API_35** 上保留旧 App 和旧等待逻辑，仅增加控件状态诊断，设置 `wm size 320x640`、`wm density 160`、通知允许，在同一次 instrumentation 内重复原 Python 生成/编辑/Enter 流程，复现了相同的 `Editor ai-command did not become ready (focus=true)`。失败时面板可见内容范围为 `Rect(0, 48 - 320, 346)`，停在标题、模型选择、问题输入框和生成按钮处；**控件树里完全没有 `ai-command`**。原尺寸以及部分小屏轮次则能通过，说明这是布局时序问题。
- 根因有两层：App 只在生成结果到达时请求一次焦点，没有在软键盘改变可用高度、多行编辑改变控件高度后保证编辑框仍可见；Compose 会从 accessibility 树中排除完全被滚动区域裁掉的节点。旧测试只有“已经找到编辑框且文本匹配”才执行 `SHOW_ON_SCREEN` / 聚焦；编辑框一旦被裁掉，等待 15 秒也不会滚动父容器，所以 29-03 的重新查找节点没有解决它。
- 为什么历史 CI 只出现在国际版 allow：国际版多了一行「内置模型 / Codex」，小屏下留给编辑框的高度更少；长 Python 命令、IME 与面板布局的先后顺序使问题偶发。allow 是两次失败时的矩阵环境，并不是命令面板中的权限分支，国内版和 deny 也不能据此认定永远安全。**已复现上述失败机制；历史 CI 没有现场节点/窗口日志，无法进一步证明通知允许具体改变了哪一帧的时序。**本次按布局问题修复所有组合，没有增加发行版、通知权限或 CI 专用分支。

### 改了什么

- `CommandSheet.kt`：生成命令与编辑初值在同次 composition 中建立，避免后续 effect 再赋值覆盖已经开始的编辑；面板展开后请求命令框焦点，在焦点、编辑框尺寸或 IME 高度变化后等待布局帧，再将焦点编辑框滚入可见区域。
- 给面板滚动容器加稳定标签 `ai-content`。测试需要主动找回屏幕外控件时，先滚动该容器，再重新获取编辑框；超时报告记录编辑框/滚动容器的存在、焦点、可见性、位置、文本长度与匹配结果，不打印命令或终端内容。
- 普通生成、编辑测试现在**只观察 App 自动焦点和可见性**，不会用测试侧点击/滚动掩盖产品问题。保留原两条 Python 用例，并增加 Python「运行命令」按钮、软键盘 Go、长解释下主动把编辑框滚出屏幕后再找回并确认三条回归。屏幕外回归先断言节点确实消失，避免用例空跑。
- 保留执行次数、cwd、Shell 环境变量断言，新增生成和编辑前后 `promptEpoch` 不变断言，确认前连原始建议命令也不能执行；确认后等待新 prompt，再检查只写入一行 `once`、目录切换和 `export` 延续。没有延长超时、减少断言、跳过 Python 用例或修改 CI 矩阵。
- 重复实验还发现独立的测试启动竞态：通知监听线程和测试同时首次获取 `uiAutomation`，可能拿到尚未连接的实例（`UiAutomation not connected`）。`WaddleTestRunner` 现在在启动监听线程前完成连接，两者共用同一实例。测试自己的 workspace 结束时用 `closeAll()` 释放资源，不关闭主 Activity 的服务 workspace。

### 怎么构建和试用

在仓库根目录进入 `apps/android`，使用本机 JDK 17 / Android SDK / NDK 28.2.13676358，分别执行：

```sh
python3 tools/prepare-runtime.py --distribution international --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug
# 先另存这一版的 App 和 androidTest APK，再构建国内版（输出文件名相同）。
python3 tools/prepare-runtime.py --distribution domestic --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug -PwaddleDistribution=domestic
```

CI ABI 检查：准备运行时加 `--abi x86_64`，Gradle 加 `-PwaddleAbi=x86_64`，两种发行版分别构建。设备验证用 ARM64 APK。

确认 `adb -s DEVICE_SERIAL emu avd name` 为 **Waddle_API_35**，覆盖安装对应发行版的两个 APK，保留文件和登录。每种发行版分别运行 allow / deny；权限必须实际设置，不能只改测试参数：

```sh
adb -s DEVICE_SERIAL shell am force-stop --user 0 dev.waddle.android
adb -s DEVICE_SERIAL shell pm grant --user 0 dev.waddle.android android.permission.POST_NOTIFICATIONS
# deny 组合把 grant 换成 revoke，以下 allow 换成 deny。
adb -s DEVICE_SERIAL shell wm size 320x640
adb -s DEVICE_SERIAL shell wm density 160
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e class dev.waddle.android.CommandSuggestionIntegrationTest,dev.waddle.android.NotificationPermissionIntegrationTest \
  -e waddleNotifications allow \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
# 恢复原尺寸后跑完整套，不加 class 过滤。
adb -s DEVICE_SERIAL shell wm size reset
adb -s DEVICE_SERIAL shell wm density reset
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e waddleNotifications allow \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
```

命令确认测试通过本地 HTTP fixture 返回建议，不需要真实 Key、不会调用外部 AI。手动试用可在两版中选择已配置的内置模型，打开「问 AI，写命令」生成 Python 建议，观察键盘展开后编辑框仍在屏幕内；将命令编辑为含 `cd`、Python 追加文件和 `export` 的多行脚本，分别按 Enter、软键盘运行、点「运行命令 ↵」。生成和编辑期间不应产生文件；确认后只追加一次，回到终端的 `pwd` 和环境变量应保持。用 `python3 -c 'print(1/0)'` 产生报错，再从「让 AI 看看」重复编辑确认检查。也可先向上滚动看解释，再向下滚回编辑框确认。

### 验证记录与限制

平台：macOS ARM64、JDK 17、NDK 28.2.13676358；设备测试仅 **Waddle_API_35 / Android 15 / API 35 / ARM64**。小屏检查使用 320×640、160 dpi，完整套恢复 1080×2400、420 dpi。没有在 Youzai_API_35 或真机执行测试。

- 国际版、国内版 × ARM64、x86_64 四种构建组合的 `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug` 均通过。终端组件宿主单测报告为 145 项、0 失败；宿主 Python `unittest discover` 8 项通过。没有修改桌面端或第三方终端源码。
- 原代码在小屏重复实验中失败；修复后的命令整组先通过 14 项，再用不替 App 聚焦/滚动的严格版本通过 14 项。随后用最终 APK 验证四种发行版/通知权限组合，完整套没有 class 过滤；小屏组额外包含真实通知权限核验。

| 组合 | 小屏命令与通知检查 | 原尺寸完整设备测试 |
|---|---|---|
| 国际版 / allow | 15 项、0 失败，72.099 秒 | 77 项、0 失败，201.593 秒 |
| 国际版 / deny | 15 项、0 失败，24.945 秒 | 77 项、0 失败，118.778 秒 |
| 国内版 / allow | 15 项、0 失败，24.381 秒 | 77 项、0 失败，108.788 秒 |
| 国内版 / deny | 15 项、0 失败，23.198 秒 | 77 项、0 失败，110.039 秒 |

- 数量采用 instrumentation runner 的统计，包含既有条件跳过项（真实账号、未启用的联网/持久化模式等）。本次新增的三条回归及原两条 Python 确认用例均实际执行；没有因 CI、发行版或通知权限跳过。测试使用已安装模拟器上的实际通知授权/撤销，未清 App 数据重放首次安装授权弹窗。
- 验证中模拟器曾异常退出，重启同一 Waddle_API_35、保留数据后重新运行最终回归。测试只覆盖安装、临时切换屏幕参数与通知权限；最终恢复原尺寸、国际版和通知允许状态。未删除用户文件或账号。
- APK 和复现/验证日志保存在 `/tmp/waddle-ci-draft/`、`/tmp/waddle-ci-draft-*.log`，未加入仓库；本地生成运行时和默认构建输出恢复为 ARM64 国际版，国内版生成运行时也恢复为 ARM64。
- **没有提交、推送、打 tag、新建/切换分支或 worktree。**因此未运行包含本次修改的 GitHub Actions；新的云端 x86_64 四组合结果必须由验收者提交、推送后确认，本地通过不等于云端已通过。国际版账号页两条老问题未改，仍归 2026-11-24-01；真实 AI 服务和真机未重验。

## 验收记录（验收者填写）

验收日期 2026-11-29，验收者 Claude。

环境同 29-01 到 29-03 的验收：Mac mini（macOS ARM64，JDK 17，NDK 28.2.13676358），模拟器只用 **Waddle_API_35**（Android 15 / API 35 / ARM64），开始前模拟器是关着的。Fold7 没连。国际版、国内版都只做 `--user 0 -r` 覆盖安装，没卸载、没清数据，Codex 登录一直保留。截图在 `screenshots/2026-11-29-04-accept-*.png`。

- **构建、单测、lint（做到）**：国际版、国内版 × ARM64、x86_64 四种组合都跑了 `prepare-runtime.py` 和 `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug`，全部 BUILD SUCCESSFUL；lint 0 个错误（37 个警告，和之前一样）；宿主 Python 测试 8 项通过。
- **本地设备测试，含实现说明里的小屏复现（做到，记一次偶发失败）**：每种发行版、每种通知权限都先用 `pm grant` / `pm revoke` 真的改权限，再 `wm size 320x640`、`wm density 160`，跑两遍 `CommandSuggestionIntegrationTest` 加 `NotificationPermissionIntegrationTest`；然后 `wm size reset`、`wm density reset`，在原尺寸（1080×2400、420 dpi）跑完整套（加 `waddleStorage granted`）。

  | 组合 | 小屏第 1 遍 | 小屏第 2 遍 | 原尺寸完整套 |
  |---|---|---|---|
  | 国际版 / allow | 15 项、0 失败 | 15 项、**1 失败** | 77 项、0 失败，118 秒 |
  | 国际版 / deny | 15 项、0 失败 | 15 项、0 失败 | 77 项、0 失败，115 秒 |
  | 国内版 / allow | 15 项、0 失败 | 15 项、0 失败 | 77 项、0 失败，113 秒 |
  | 国内版 / deny | 15 项、0 失败 | 15 项、0 失败 | 77 项、0 失败，105 秒 |

  失败的是新加的回归 `pythonDraftCanBeConfirmedAfterEditorScrollsOffscreen`，在测试还没把编辑框滚出屏幕之前：编辑框已经找到、已经有焦点，但对它 `ACTION_SET_TEXT` 返回了 false（测试第 240 行）。这条用例的解释有 40 行，看起来是 App 自动把编辑框滚进可见区域时，测试手里的控件快照过期了。之后在国际版 allow、小屏下又单独重跑了 8 遍 `CommandSuggestionIntegrationTest`（14 项），8 遍都全部通过，即小屏下 10 遍里失败 1 遍。原尺寸的完整套 4 组都通过，原来的两条 Python 用例 `pythonDraftRunsOnlyAfterConfirmation`、`pythonTracebackDiagnosisRunsEditedFixAfterConfirmation` 在所有轮次都通过。CI 用的是默认尺寸，以 CI 结果为准；如果这条回归在 CI 上失败，就不算稳定。跑完已 `wm size reset`、`wm density reset`（确认是 1080×2400、420），通知权限恢复为允许。
- **国际版「问 AI」：命令可以编辑，按回车或点「运行命令」只运行一次（做到）**：在 `~/acc04` 空目录里打开「问 AI」，选 Codex，说「Use python to append one line saying hello to a file named log.txt in this folder」（[截图](screenshots/2026-11-29-04-accept-intl-ask.png)）。生成了一段 `python3 - <<'PY'` 的命令，键盘弹出后编辑框自动获得焦点、整段都在键盘上方（[截图](screenshots/2026-11-29-04-accept-intl-generated.png)）。把它全部改成 `python3 -c "print('edited', file=open('log.txt','a'))"`（[截图](screenshots/2026-11-29-04-accept-intl-edited.png)），这时目录还是空的；按回车后终端里只执行了一次，`log.txt` 只有一行 `edited`（[截图](screenshots/2026-11-29-04-accept-intl-enter-once.png)）。再问一次「append one line saying button」，编辑框同样自动获得焦点、在屏幕内（[截图](screenshots/2026-11-29-04-accept-intl-button-draft.png)），收起键盘点「运行命令 ↵」，`log.txt` 变成 `edited`、`button` 两行（[截图](screenshots/2026-11-29-04-accept-intl-button-once.png)）。
- **国内版「问 AI」（需要用户验）**：模拟器上国内版没有内置模型的 Key，点「问 AI」显示「先配置 AI 模型」（[截图](screenshots/2026-11-29-04-accept-dom-ask-ai.png)），**需要用户自己配 Key 验**，验收者没有填任何 Key。国内版的生成、编辑、回车 / 软键盘 / 按钮只运行一次，由上面国内版两组设备测试覆盖（测试用本地返回的建议，不调用真实 AI）。
- **实现说明写清了原因和改动（做到）**：写了在小屏上复现到同样的报错、失败时控件树里没有编辑框，原因是编辑框被滚动区域裁掉后 App 没有把它滚回来；也写明了为什么只在国际版 allow 出现无法从历史 CI 完全证明。改动在 App 里（`CommandSheet.kt` 获得焦点、键盘或编辑框高度变化后把编辑框滚进可见区域），测试没有放宽断言、没有跳过，只是新增三条回归和 `promptEpoch` 检查。
- 没验的项：Fold7（没连，未验，需用户）；国内版「问 AI」用真实内置模型（没 Key，需用户验）；x86_64 只构建，没在设备上跑（CI 会跑）。
- CI（`cea76154`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46279351994) 两种构建、国内版两组设备测试通过。国际版两组的结果仍是失败，但失败的只有账号页两条老问题（`accountsAreFullPageAndEachProviderHasConfiguration`、`accountsAndHelpAreReachableWithoutCreationEntries`，找不到「AI 模型 · 配置 Key 和模型」），归 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md)。`pythonDraftRunsOnlyAfterConfirmation`、`pythonTracebackDiagnosisRunsEditedFixAfterConfirmation` 和新加的三条回归在四组里都没有失败（CI 的失败注解里只有账号页两条）。Desktop checks 没触发（没改桌面端）。
- 结论：**验收通过**。CI 上四组里 Python 命令确认的两条用例和三条新回归都通过，失败的只有归 24-01 的账号页两条；国际版「问 AI」手动验过，生成的命令可编辑，回车或点「运行命令」都只运行一次。国内版用真实内置模型「问 AI」需用户配 Key 验，Fold7 没验。小屏下新回归 10 遍失败 1 遍（见上），CI 上没有出现，记录在这里，后面如果 CI 上再出现就另提需求。
