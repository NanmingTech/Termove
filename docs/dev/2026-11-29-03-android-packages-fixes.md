# 软件包收尾：pkg 装过 numpy 后 pip 提示一致、设备测试照样通过，卸载和全部清掉的提示说清楚（29-01、29-02 没做到的部分）

- 状态：验收通过
- 日期：2026-11-29
- 上一份：[2026-11-29-02-android-packages](2026-11-29-02-android-packages.md)、[2026-11-29-01-android-python](2026-11-29-01-android-python.md)
- 涉及：安卓

## 现在的样子

29-02 的软件包功能在模拟器上都能用：装 Node、ffmpeg、SSH、zip / unzip、NumPy，Codex 自己装包，强停、覆盖安装后还在，`pkg reset --yes` 能清掉。但验收不通过，有三处没做到（详见 29-02 的验收记录）：

1. 用 `pkg install numpy` 装过 numpy 以后，再敲 `pip install numpy`，先显示「Waddle pip 仅支持纯 Python wheel……numpy 请运行 pkg install numpy」，接着又显示 `Requirement already satisfied`，退出码 0。提示自相矛盾。设备上装过 pkg 的 numpy 时，国际版完整设备测试 73 项里有 2 项 Python 用例因此失败（其中一项是不联网也会跑的默认用例）。
2. `pkg uninstall nodejs` 以后，新开的终端里敲 `node` 提示找不到命令；但卸载前已经运行过 `node` 的那个终端，提示的是 `.../p/bin/node: No such file or directory`，用户看不懂。ffmpeg 等其他包也一样。
3. `pkg reset --yes` 的输出是「准备 0 个包（含依赖），原环境在安装完成前仍可使用。完成。已装的软件可在任意终端直接使用。」，沿用了安装的文案，看不出清掉了什么、保留了什么。
4. （29-01）推到 GitHub 后，29-01 新加的「问 AI 生成的 Python 命令要确认后才运行」这条设备测试，在国际版 allow 组失败（命令编辑框没拿到焦点）；本地模拟器上是通过的。见 [Android 运行](https://github.com/wu-zhonghua/Waddle/actions/runs/46263932731)。

## 要做什么

把这四处补好，让 29-01、29-02 能通过验收。这是小红书宣传「手机上一条命令装软件」之前的收尾。

- 用 pkg 装过 numpy 以后，`pip install numpy`（以及 `pip3`、`python -m pip`）给出和实际情况一致的提示，比如告诉用户 numpy 已经由 pkg 装好、可以直接 `import`。没用 pkg 装过时，继续提示改用 `pkg install numpy`，并且算失败。两种情况都不能把已有的环境弄坏。
- 设备测试不能依赖设备上装没装过软件包：不管 pkg 装没装过 numpy 等包，默认设备测试都要全部通过；按实现说明的顺序跑网络、持久化、reset 的用例，以及同时打开 Python 和软件包的网络参数跑完整套，也都要全部通过。
- 卸载或 `pkg reset` 以后，在**任何**终端里（包括卸载前已经用过这个命令的终端）敲这个命令，都要提示找不到命令，或者给出一句能看懂的提示告诉用户怎么办。不能只显示 `No such file or directory`。
- GitHub 上的安卓设备测试里，29-01 加的 Python 命令确认用例要稳定通过（国际版、国内版的 allow、deny 组都是）。国际版账号页那两条老失败由 2026-11-24-01 处理，不算在这份里。
- `pkg reset --yes` 的输出说清楚这次清掉了什么（下载的软件包和缓存）、保留了什么（用户文件、pip 库、npm 项目、登录、设置、自带工具），不要用安装完成的文案。没装过任何包时执行也要给出合适的提示。

## 不做

- 新增可装的软件包，或者改动现有包的版本、下载来源。
- 改 29-02 已经验收做到的其他行为（安装进度、持久化、Codex 装包审批等）。
- 桌面端、官网、小红书文字。

## 怎样算做好

在安卓模拟器 `Waddle_API_35` 上装国际版和国内版各看一遍（`Youzai_API_35` 是别的项目的，不要用）。能连 Fold7 时也在 Fold7 上看。Fold7 只对用户 0 覆盖安装，不卸载、不清数据，不要装到用户 95。

- `pkg install numpy` 之后敲 `pip install numpy`，提示和实际一致，用户能看懂 numpy 已经能用；`python3 -c 'import numpy'` 正常。`pkg reset --yes` 之后再敲 `pip install numpy`，提示改用 `pkg install numpy`，退出码不是 0。requests、openpyxl 前后都能用。
- 同一个终端里先运行 `node`，再 `pkg uninstall nodejs`，然后在这个终端和一个新终端里分别敲 `node`，都显示能看懂的「找不到命令」或怎么办的提示。`pkg reset --yes` 之后对 ffmpeg 做同样的检查，结果一样。
- `pkg reset --yes` 的输出说清楚清掉了什么、保留了什么；没装过任何包时执行，提示也合理。之后用户文件、pip 库、Codex 登录、设置、自带的 Bash、Git、curl、ripgrep、Python、Codex 都还在。
- 设备测试：先按实现说明跑软件包的网络用例（装好包后留在设备上），接着不清掉、直接跑一次完整设备测试（同时打开 Python 和软件包的网络参数），全部通过；再强停、覆盖安装，跑持久化和 reset 用例，也全部通过。国际版、国内版都要这样跑一遍。
- 29-02 已做到的功能照常：Node / npm、ffmpeg、SSH / SCP / git over ssh、zip / unzip、NumPy、Codex 对话里装包并每条命令请用户允许、强停和覆盖安装后包还在。两种发行版的构建、单测、lint 通过。推到 GitHub 后，Android checks 里除了 2026-11-24-01 负责的账号页两条以外都通过，29-01 的 Python 命令确认用例在四组里都通过。

---

## 实现说明（实现者填写）

### 做了什么

- pip 的说明按实际 pkg 环境生成：NumPy 的模块和包元数据存在时，显示版本及「已由 pkg 安装，可直接 import numpy」，普通 `pip install numpy` 成功；未安装时提示 `pkg install numpy`，安装请求失败。`pip`、`pip3`、`python -m pip`、`python3 -m pip` 共用同一逻辑。继续只支持纯 Python wheel；增加 pkg 所属库的卸载保护，`pip uninstall numpy` 不会破坏 pkg 的 NumPy。
- 所有 Waddle Bash 启动时启用 `checkhash`，包括交互终端和子 Bash。包被卸载或 reset 后，旧终端会重新查找缓存的命令，和新终端一样显示 `command not found`，不再只报旧路径不存在。
- reset 使用独立的离线清理流程，删除软件包安装目录、活动链接和下载缓存，不再构建空安装环境。输出分别说明清掉的内容和保留的用户文件、pip 库、npm 项目、登录、设置、自带工具；重复 reset 有未安装软件包的提示。损坏的软件包清单仍可恢复。
- 默认 Python 回归按设备实际状态检查 NumPy，既不要求预先卸载，也不为测试而清包。软件包联网用例增加四种 pip 入口、NumPy 计算、pip 卸载保护，以及「同一终端卸载、另一个旧终端、新终端」的检查；持久化用例增加相同的 ffmpeg/reset 检查、空环境二次 reset 和保留数据的断言。宿主测试覆盖提示状态、损坏清单恢复、不经过安装/空间检查的 reset。
- 修复新增的 Python 命令确认 CI 用例：命令弹窗把已有 `ai-question` / `ai-command` 标签暴露为稳定的无障碍控件 ID，测试期间启用 ID 读取，结束恢复原服务标志。测试不再按「最后一个可编辑节点」定位，也不在修改多行文本后复用旧节点；改为等待新文本，滚动后重新获取节点、请求焦点，直到观察到实际焦点。保留硬件 Enter、IME Go、生成/编辑时不执行、确认后只执行一次、工作目录和 Shell 状态延续的断言。沿用现有测试框架，没有新增依赖，也未改账号页的旧用例。
- 更新安卓 README 和运行时来源记录；没有修改软件包版本、下载源、上游归属、桌面或官网。

### 怎么试用

在 `apps/android` 下使用 JDK 17、已配置的 Android SDK / NDK 28.2.13676358。国际版与国内版分别准备、构建，输出文件名相同，切换发行版前保存 APK：

```sh
python3 -m unittest discover -s tools -p 'test_*.py'
python3 tools/prepare-runtime.py --distribution international --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug
# 保存这两份国际版 APK，再构建国内版：
# app/build/outputs/apk/debug/app-debug.apk
# app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
python3 tools/prepare-runtime.py --distribution domestic --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug -PwaddleDistribution=domestic
```

对两种发行版分别执行以下顺序。`DEVICE_SERIAL` 必须由 `adb -s DEVICE_SERIAL emu avd name` 确认是 **Waddle_API_35**；`APP_APK` / `TEST_APK` 指向相应发行版保存的 APK。所有安装都是用户 0 覆盖安装，不卸载 App、不清数据：

```sh
adb -s DEVICE_SERIAL install --user 0 -r APP_APK
adb -s DEVICE_SERIAL install --user 0 -r TEST_APK

# 1. 真实联网安装，结束后保留软件包。
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e class dev.waddle.android.PackageIntegrationTest -e waddlePackagesNetwork true \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
# 2. 不清包，跑默认完整套。
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
# 3. 仍不清包，同时开启两种网络参数，跑完整套（不要加 class 过滤）。
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e waddlePythonNetwork true -e waddlePackagesNetwork true \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
# 4. 强停、覆盖安装，再验证持久化和 reset。
adb -s DEVICE_SERIAL shell am force-stop --user 0 dev.waddle.android
adb -s DEVICE_SERIAL install --user 0 -r APP_APK
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e class dev.waddle.android.PackageIntegrationTest -e waddlePackagesPersist true \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
# 5. reset 后再次跑默认完整套。
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
```

手动试用：终端先运行 `pip install requests openpyxl`、`pkg install numpy nodejs ffmpeg`，再分别运行四种 pip 入口的 `install numpy` 以及 `python3 -c 'import numpy; print(numpy.arange(5).sum())'`。在两个终端里先各运行 `node --version`，在第一个终端 `pkg uninstall nodejs`，随后在两个旧终端和新终端输入 `node`。对 ffmpeg 重复该检查，用 `pkg reset --yes` 清包；观察清理/保留提示，确认再次 `pip install numpy` 失败、`echo $?` 非 0，而 `python3 -c 'import requests, openpyxl'` 仍成功。再执行一次 reset 检查空环境提示。

第四项的本地 CI 组合验证：在该隔离模拟器上，对每种发行版分别用 `pm grant` / `pm revoke --user 0 dev.waddle.android android.permission.POST_NOTIFICATIONS` 设置真实的允许/拒绝状态，再跑完整套并传入对应的 `-e waddleNotifications allow` / `deny`，由 `NotificationPermissionIntegrationTest` 检查系统权限。不要用清 App 数据来切换组合。每组完整套之后，用下面的过滤参数额外跑两轮，检验 Python 生成命令与报错修复两条路径；最后恢复原有通知权限：

```sh
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e class 'dev.waddle.android.CommandSuggestionIntegrationTest#pythonDraftRunsOnlyAfterConfirmation,dev.waddle.android.CommandSuggestionIntegrationTest#pythonTracebackDiagnosisRunsEditedFixAfterConfirmation' \
  -e waddleNotifications allow \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
# 拒绝组将 allow 换成 deny；上述命令各重复两次。
```

### 验证记录与限制

验证平台：macOS ARM64、JDK 17、NDK 28.2.13676358；设备仅 **Waddle_API_35 / Android 15 / API 35 / ARM64**。设备检查只有该模拟器，Fold7 未连接；未使用 Youzai_API_35，也未操作用户 95。

- 两种发行版 ARM64 的 `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug` 均通过；宿主 `unittest discover` **8 项通过**；`git diff --check` 通过。
- 软件包修复按上述顺序完成：安装过 NumPy 等包后不清包直接运行默认及双网络完整套，然后强停、覆盖安装、验证持久化/reset，最后运行清包后的默认完整套。

| 验证 | 国际版 | 国内版 |
|---|---|---|
| 软件包联网用例，结束保留包 | 3 项、0 失败，82 秒 | 3 项、0 失败，78 秒 |
| 已装包时默认完整套 | 74 项、0 失败，137 秒 | 74 项、0 失败，119 秒 |
| 同时启用 Python / 软件包网络参数的完整套 | 74 项、0 失败，244 秒 | 74 项、0 失败，200 秒 |
| 强停、覆盖安装后的持久化和 reset | 3 项、0 失败，6 秒 | 3 项、0 失败，4 秒 |
| reset 后默认完整套 | 74 项、0 失败，123 秒 | 74 项、0 失败，122 秒 |

- 收尾期间需求新增的第四项也已完成。读取了需求所附 [CI job 日志](https://github.com/wu-zhonghua/Waddle/actions/runs/46263932731/job/141349541766)，确认失败点是 Python 命令编辑框焦点断言。最终实现的命令确认整组和通知检查先通过 **12 项**；随后使用最终 APK 跑以下四组完整套，每组之后再重复两轮 Python 生成命令/报错修复用例：

| 最终组合 | 完整设备测试 | 额外 Python 定向重复 |
|---|---|---|
| 国际版 / allow | 74 项、0 失败，128 秒 | 2 轮 × 2 项，全部通过 |
| 国际版 / deny | 74 项、0 失败，124 秒 | 2 轮 × 2 项，全部通过 |
| 国内版 / allow | 74 项、0 失败，116 秒 | 2 轮 × 2 项，全部通过 |
| 国内版 / deny | 74 项、0 失败，115 秒 | 2 轮 × 2 项，全部通过 |

以上数量为测试 runner 的统计；真实账号、额外存储权限及未启用模式的条件用例继续按原规则跳过。通知四组合是在保留数据的已安装模拟器上预置真实系统权限，并由用例核验；没有清数据重放首次安装弹窗。两条 Python 用例在每种组合均执行三次（完整套一次、定向两次），均保留确认前不执行及执行次数断言。

- 两版均验证了四种 pip 入口在 NumPy 已装/未装时的提示与退出码、NumPy 运算、pip 卸载保护；Node/npm 及子进程、Python 调 ffmpeg 转换、中文 ZIP、SSH/SCP 启动、卸载重装和更新通过。Node 卸载和 ffmpeg reset 均在两个旧 PTY、新 PTY及非交互 Bash 中验证，不只是检查 `command -v`。
- reset 前后 requests/openpyxl 可导入；测试 npm 项目的 `package.json` 和 `node_modules`、用户标记文件保留；存在的 Codex 登录、Shell 配置和应用偏好文件在内存中逐字节比较，未把其内容输出或存进仓库。自带 Bash/Git/curl/rg/Python/pip 及国际版 Codex 继续可用；软件包缓存删除，重复 reset 输出空环境提示。
- 初次联网测试发现模拟器遗留的软件包清单为空文件，先用本次实现的 `pkg reset --yes` 恢复包状态，未清 App 数据。之后重新执行软件包流程均通过。最后恢复国际版、原有通知允许状态并打开 App；软件包保持最后一轮 reset 后的空状态，用户数据保留。
- 两版测试 APK 临时保存在 `/tmp/waddle-packages-fixes/{international,domestic}/`，日志在 `/tmp/waddle-fixes-*.log`，未加入仓库。联网验证使用当前宿主网络、既有国内软件包镜像和 npm 源，不代表所有运营商网络。本轮未重新验证真机、x86_64 设备、远端 SSH/SCP/Git 服务或真实 AI 账号的装包任务；真实 Codex 逐条审批沿用 29-02 验收，本轮通过既有离线审批回归。
- 本轮未提交、推送、打 tag、新建/切换分支或 worktree。GitHub Android checks（包括 x86_64、首次安装的四组合）需验收者提交、推送后执行；本地结果不能替代新的云端结果。国际版账号页两条旧问题仍按需求由 2026-11-24-01 处理。

## 验收记录（验收者填写）

验收日期 2026-11-29，验收者 Claude。

环境同 29-01、29-02 的验收：Mac mini（macOS ARM64，JDK 17，NDK 28.2.13676358），模拟器只用 **Waddle_API_35**（Android 15 / API 35 / ARM64），开始前确认上面没有在跑的测试。Fold7 没连。国际版、国内版都只做 `--user 0 -r` 覆盖安装，没卸载、没清数据，Codex 登录一直保留。截图在 `screenshots/2026-11-29-03-accept-*.png`。

- **pkg 装过 numpy 后 pip 提示一致；reset 后 pip 装 numpy 失败（做到）**：
  - 国内版 `pkg install numpy nodejs ffmpeg` 用了 30 秒。之后 `pip install numpy` 显示「numpy 2.5.5 已由 pkg 安装，可直接 import numpy；版本由 pkg 管理」，接着是 `Requirement already satisfied`，提示和实际一致。`pip`、`pip3`、`python -m pip`、`python3 -m pip` 四个入口退出码都是 0；`import numpy` 和 requests、openpyxl 都正常（[截图](screenshots/2026-11-29-03-accept-dom-pip-numpy-installed.png)）。国际版同样四个入口都是 0，numpy 计算正常（[截图](screenshots/2026-11-29-03-accept-intl-regression.png)）。
  - 国际版另外试了 `pip uninstall -y numpy`：报「此库由 pkg 管理，请使用 pkg uninstall numpy」，退出码 1，numpy 还在（[截图](screenshots/2026-11-29-03-accept-intl-pip-uninstall-guard.png)）。
  - `pkg reset --yes` 之后，`pip install numpy` 提示「numpy 尚未由 pkg 安装，请运行 pkg install numpy」，退出码 1；requests、openpyxl 前后都能 import（国内版[截图](screenshots/2026-11-29-03-accept-dom-reset.png)、[截图](screenshots/2026-11-29-03-accept-dom-reset-old-terminal.png)，国际版[截图](screenshots/2026-11-29-03-accept-intl-reset.png)）。
- **卸载、reset 以后，旧终端和新终端都提示找不到命令（做到）**：两种发行版都开了两个终端，各自先运行 `node --version` 和 `ffmpeg -version`。然后在终端 1 里 `pkg uninstall nodejs`，再在终端 1、终端 2（旧终端）、新开的终端 3 里敲 `node`，都显示 `bash: node: command not found`，退出码 127。国内版截图：[同一终端](screenshots/2026-11-29-03-accept-dom-uninstall-same-terminal.png)、[旧终端](screenshots/2026-11-29-03-accept-dom-uninstall-old-terminal.png)、[新终端](screenshots/2026-11-29-03-accept-dom-uninstall-new-terminal.png)；国际版截图：[同一终端](screenshots/2026-11-29-03-accept-intl-uninstall-same-terminal.png)、[旧终端](screenshots/2026-11-29-03-accept-intl-uninstall-old-terminal.png)、[新终端](screenshots/2026-11-29-03-accept-intl-uninstall-new-terminal.png)。`pkg reset --yes` 之后，在新终端和运行过 ffmpeg 的旧终端里敲 `ffmpeg`，也都是 `command not found`（国内版[截图](screenshots/2026-11-29-03-accept-dom-reset-old-terminal.png)，国际版[截图](screenshots/2026-11-29-03-accept-intl-reset-old-terminal.png)）。小问题：`pkg uninstall` 的最后一行还是「完成。已装的软件可在任意终端直接使用。」，需求没要求改，不影响结论。
- **`pkg reset --yes` 说清清掉什么、保留什么；空环境 reset 提示合理；之后用户数据和自带工具都在（做到）**：reset 输出「完成。已清掉下载的软件包和缓存。已保留：用户文件、pip 库、npm 项目、登录、设置和自带工具（Bash、Git、curl、ripgrep、Python；国际版还含 Codex）。」，第二次 reset 输出「完成。没有已安装的下载软件包；已清理软件包缓存和残留安装目录。」，再加同样的保留说明，退出码都是 0（截图同上）。国际版 reset 后，`~/accjs` 的 npm 项目、pip 库都在，Bash、Git、curl、rg、`codex --version` 正常（[截图](screenshots/2026-11-29-03-accept-intl-reset.png)），账号页 Codex 仍是「已登录」（[截图](screenshots/2026-11-29-03-accept-intl-accounts.png)），设置里显示「尚未安装软件包」。
- **设备测试：装着包的时候跑完整套、两个网络参数一起开也全部通过（做到）**：两种发行版都按实现说明的 5 步顺序跑，中间不清包：

  | 步骤 | 国际版 | 国内版 |
  |---|---|---|
  | 1. 软件包联网用例，结束后包留在设备上 | 3 项通过，69 秒 | 3 项通过，70 秒 |
  | 2. 装着包，跑完整套 | 74 项、0 失败，125 秒 | 74 项、0 失败，114 秒 |
  | 3. 装着包，同时开 Python 和软件包网络参数跑完整套 | 74 项、0 失败，175 秒 | 74 项、0 失败，162 秒 |
  | 4. 强停、覆盖安装，跑持久化和 reset（加 Python 持久化） | 4 项通过 | 4 项通过 |
  | 5. reset 后再跑完整套 | 74 项、0 失败，123 秒 | 74 项、0 失败，111 秒 |

  每一步都带 `waddleStorage granted`、`waddleNotifications allow`。上次失败的 `pipInstallsOfflineWheelAndRejectsSourceWithoutRunningIt`、`publicHttpsPipAndXlsxWorkAndPersist`，以及 CI 上失败过的 `pythonDraftRunsOnlyAfterConfirmation`，在这 6 次完整套里都通过。
- **29-02 已做到的功能照常（做到）**：国际版 `pkg install numpy nodejs ffmpeg unzip ssh` 用了 33 秒；ffmpeg 把「下载」里的测试视频转成 mp3；unzip 解开中文文件名的 zip，文件名正确；`node -e`、`npm install is-number` 后运行正常（[截图](screenshots/2026-11-29-03-accept-intl-pkg-install.png)、[截图](screenshots/2026-11-29-03-accept-intl-regression.png)）。SSH / SCP / git over ssh、强停和覆盖安装后保留，由第 1、4 步的设备测试覆盖。Codex 对话里装包、每条命令请用户允许，这次没有重做，沿用 29-02 的验收。
- **构建、单测、lint（做到）**：国际版、国内版 × ARM64、x86_64 四种组合都跑了 `prepare-runtime.py` 和 `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug`，全部 BUILD SUCCESSFUL；lint 0 个错误（37 个警告，和之前一样）；宿主 Python 测试 8 项通过。
- 没验的项：Fold7（没连，未验，需用户）；x86_64 只构建，没在设备上跑（CI 会跑）。
- CI（`2277b349`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46273461524) **失败**。两种构建、国内版两组设备测试通过；国际版两组失败。账号页两条（找不到「AI 模型 · 配置 Key 和模型」）是老问题，归 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md)。**国际版 allow 组的 `pythonDraftRunsOnlyAfterConfirmation` 又失败了**，这次报 `Editor ai-command did not become ready (focus=true)`；国际版 deny 组和国内版两组里这条都通过。Desktop checks 这次没有触发（没改桌面端）。
- 结论：**验收不通过**（推送前写的是验收通过，看到 CI 后改了）。前三处（pip 提示、旧终端、reset 文案）都做到了，本地设备测试也全部通过；第四处（GitHub 上 Python 命令确认用例在四组里都通过）没做到，国际版 allow 组仍然失败。没做到的部分另提 [2026-11-29-04](2026-11-29-04-android-ci-python-draft.md)。

### 复验（2026-11-29，随 [29-04](2026-11-29-04-android-ci-python-draft.md)）

- 上次没做到的是第四处：GitHub 上 Python 命令确认用例在四组里都通过。29-04 修好了。
- CI（`cea76154`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46279351994) 两种构建、国内版两组设备测试通过。国际版两组的结果仍是失败，但失败的只有账号页两条老问题（`accountsAreFullPageAndEachProviderHasConfiguration`、`accountsAndHelpAreReachableWithoutCreationEntries`，找不到「AI 模型 · 配置 Key 和模型」），归 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md)。`pythonDraftRunsOnlyAfterConfirmation`、`pythonTracebackDiagnosisRunsEditedFixAfterConfirmation` 和新加的三条回归在四组里都没有失败（CI 的失败注解里只有账号页两条）。Desktop checks 没触发（没改桌面端）。
- 结论：**验收通过**。Fold7 没验。
