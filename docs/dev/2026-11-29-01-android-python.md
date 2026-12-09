# 安卓版装上就能用 Python：终端里直接敲 python，pip 能装常用的纯 Python 库

- 状态：验收通过
- 日期：2026-11-29
- 上一份：无
- 涉及：安卓

## 现在的样子

安卓版自带 Bash、Git、ripgrep、curl 和 Codex（国际版），README 写明「Python、Node、SSH、包管理器都没有带」。在终端里敲 `python` 或 `python3`，会提示找不到命令。「问 AI」和 Codex 碰到需要算数据、处理表格这类任务，只能写 Bash，有些事 Bash 写起来很难。

## 要做什么

把 Waddle 安卓版做成**手机上装好就能用的开发终端**，第一步先带上 Python。

为什么现在做：在小红书上宣传时，我们想跟 Termux 拉开差距。Termux 也能跑 Python，但要先换源、`pkg install`，新手常卡在这一步。Waddle 要做到装上就有 Python，AI 写好的 Python 脚本能直接在手机上跑。Python 能做的事比 Bash 多得多，比如处理 Excel 和 CSV、批量改文件、算数据、请求网页。普通人和学生都能看懂这个用处。

一个阶段：

- 国际版和国内版都带 Python 3，版本是当前还在维护的版本。在任何终端、任何目录（包括手机存储里的文件夹）敲 `python` 或 `python3` 都能用：
  - 能进交互模式：方向键、历史记录能用，`exit()` 或 Ctrl+D 能退出。
  - 能运行 `.py` 脚本，也能运行 `python -c '...'`。
- 常用标准库能正常用：读写文件和文件夹、json、csv、sqlite3、正则、日期时间、zip 压缩和解压，以及用 HTTPS 请求网页。HTTPS 不能出现证书错误。
- Python 脚本能读写手机存储里的文件，跟 Bash 一样（用户已给「所有文件访问权限」的前提下）。
- 有 pip：
  - 能装纯 Python 的库，比如 requests、openpyxl。装好以后 `import` 能用。
  - 关掉 App 再打开、覆盖安装新版本以后，已装的库还在。
  - 装不了的库（比如要在手机上编译的）要给出能看懂的失败提示，不能卡住，也不能把已有的环境弄坏。
- 「问 AI，写命令」和 Codex 都知道这台手机上有 Python：用户说「把这个 CSV 按第二列求和」这类话时，生成的命令可以用 Python，生成后点运行能跑通。运行出错时，「让 AI 看看」能看懂 Python 的报错并给出修正。
- 「设置与运行环境」里能看到自带的工具里多了 Python（如果那里有列出自带工具的地方）。README 里「没有带 Python」的说法改成实际情况，写清 pip 能装什么、不能装什么。
- 实现说明里写清安装包比之前大了多少。

## 不做

- Node、SSH、通用的包管理器（`pkg`、`apt`），以后再说。
- numpy、pandas、Pillow 这类要编译的库。这次只要做到装不了时有清楚的提示。要不要预先带上，等这次做完再定。
- Python 的图形界面（tkinter 等）、Jupyter。
- 桌面端：桌面端用电脑自己的 Python，这次不动。
- 官网和小红书的宣传文字这次不改，验收通过后另说。

## 怎样算做好

在安卓模拟器 `Waddle_API_35` 上装国际版和国内版各看一遍（`Youzai_API_35` 是别的项目的，不要用）。能连 Fold7 时也在 Fold7 上看。Fold7 只对用户 0 覆盖安装，不卸载、不清数据，不要装到用户 95。

- 新装的 App 不做任何设置，打开终端敲 `python3 --version` 能看到版本号。在「下载」文件夹里打开终端，运行一段读取这个文件夹、把文件名写进 CSV 的 Python 脚本，结果在「文件」里能看到。
- 交互模式能输入多行代码，方向键翻历史，`exit()` 退出后回到 Bash。
- `pip install requests openpyxl` 成功：用 requests 请求一个 HTTPS 网页能拿到内容；用 openpyxl 生成一个 xlsx，在「文件」里能看到这个文件。强制停止 App 再打开，以及覆盖安装一次以后，这两个库还能 `import`。装一个需要编译的库，比如 numpy，几分钟内给出能看懂的失败提示，之后 requests 和 openpyxl 仍然能用。
- 国际版里，「问 AI」（内置模型和 Codex 各一次）说「用 Python 统计这个文件夹里每种扩展名有几个文件」，生成的命令点运行能跑通。故意运行一个有错的 Python 脚本，「让 AI 看看」能指出错在哪。国内版用内置模型做同样的两件事。
- 原来的功能照常：Bash、Git、curl、ripgrep、文件浏览、多个终端，以及国际版的 Codex 对话和登录。从旧版本覆盖安装，原有文件、登录和设置都还在。
- 两种发行版的构建、单测、lint、设备测试都通过，推到 GitHub 后 Android 和 Desktop checks 通过。桌面端照常能用。

---

## 实现说明（实现者填写）

### 做了什么

- 安卓版本升到 `0.7.0`（versionCode 7）。国际版、国内版均内置 **Python 3.14.10 / pip 26.3**，保留 ARM64、x86_64 两套固定输入。Python 3.14 仍在维护期，来源见 [Python 官方版本状态](https://devguide.python.org/versions/)。没有改桌面端和官网。
- 提供 `python`、`python3`、`python3.14`、`pip`、`pip3`；脚本、`-c`、标准输入及 Readline 交互模式共用当前终端目录与 Android 权限。标准库原生扩展由 APK 安装到 nativeLibraryDir，再通过导入名链接加载，符合 targetSdk 35 的执行限制。包含 SQLite、压缩、readline、SSL 等依赖。
- 共享 Waddle 固定 CA 证书，修复上游 pip 的 Termux 绝对证书链接；urllib、requests、pip 保持 HTTPS 校验，没有关闭证书验证。
- pip 默认只解析 `none-any` 纯 Python wheel，拒绝源码目录、源码链接、editable 安装和原生扩展，拒绝发生在运行编译后端之前。显示中文范围说明并限制重试/连接等待；pip 自身由 APK 更新。`--target`、`--prefix`、`--root` 不支持。普通库装在 `HOME/.local/lib/python3.14/site-packages`，不随 APK 的标准库替换而删除。
- 内置模型、Codex 命令建议、新建/恢复的 Codex 对话、终端 Codex 启动提示均包含 Python 能力和 pip 限制。生成命令仍需用户确认；Python traceback 与退出码进入「让 AI 看看」的上下文。设置的运行环境列表、根 README、安卓 README、许可证及来源记录同步更新。
- 新增 Python 设备测试：标准库和子进程、非 ASCII/空格目录、交互多行/历史/退出、离线 wheel 安装、源码拒绝且不执行 setup.py、失败后仍可 import、手机下载目录 CSV 和文件列表、真实 HTTPS/PyPI/xlsx、覆盖安装持久化。补充 Python 命令编辑确认与 traceback 诊断的模拟模型 UI 测试。
- 全套回归发现的测试状态依赖也已隔离：未配置 AI 的导航用例使用自己创建的 Shell；抽屉 Back 测试先等待软键盘关闭，避免首次返回键被 IME 消耗；模拟 AI 用例使用独立后端偏好，避免覆盖安装保留的 Codex 选择让测试误走真实后端。生产的用户偏好及原有 home、登录和设置仍保留。
- 新增 21 个原始上游依赖包，共 **14,385,636 字节**；现在共 60 个原始包。两套 lock、固定源码配方提交和 SHA-256 一起记录，准备运行时仍完全离线。生成物、SDK 路径及设备日志不加入仓库。详细改造与许可证见 [runtime/PROVENANCE.md](../../apps/android/runtime/PROVENANCE.md)。

### 怎么构建、试用

先按 [安卓 README](../../apps/android/README.md) 配好 JDK 17、Android SDK、NDK，然后：

```sh
cd apps/android
python3 tools/prepare-runtime.py --distribution international --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug
adb -s DEVICE_SERIAL install --user 0 -r app/build/outputs/apk/debug/app-debug.apk
```

国内版准备时用 `--distribution domestic`，Gradle 加 `-PwaddleDistribution=domestic`。x86_64 准备时加 `--abi x86_64`，Gradle 加 `-PwaddleAbi=x86_64`。两种发行版输出同名 APK，切换构建前先另存。Fold7 只用 `--user 0 -r`，不要卸载或清数据。

1. 新建终端，运行 `python3 --version`，应为 `Python 3.14.10`。运行 `python`，输入多行 `for` 循环，空行结束，↑ 回看历史，`exit()` 或 Ctrl+D 回到 Bash。
2. 在「文件 → 手机存储」授权所有文件访问，进入 Download，点「打开终端」。执行下方脚本，回到同一文件夹可看到 CSV 和 xlsx；没有存储权限时也可在 Waddle 文件里试。

```sh
pip install requests openpyxl
python3 - <<'PY'
from pathlib import Path
import csv, requests
from openpyxl import Workbook
with open('files.csv', 'w', newline='', encoding='utf-8') as f:
    csv.writer(f).writerows([[p.name] for p in Path('.').iterdir()])
print(requests.get('https://example.com', timeout=20).status_code)
book = Workbook()
book.active.append(['Python', 42])
book.save('example.xlsx')
PY
pip install numpy
python3 -c 'import requests, openpyxl; print("仍然可用")'
```

3. 强制停止后重开、再 `adb install --user 0 -r` 覆盖安装，重复最后一条 import；已装库与生成文件应保留。纯 Python 包若提供模块入口，使用 `python -m 包名`，Android 不允许直接执行私有目录中的 pip 脚本或下载的原生程序。
4. 配置真实模型/账号后，在「问 AI」选择内置模型（国际版另试 Codex），输入「用 Python 统计这个文件夹里每种扩展名有几个文件」，检查草稿再点运行。运行 `python3 -c 'print(1/0)'`，点「让 AI 看看」检查诊断。Codex 新对话、历史对话和终端界面均可使用同一 Python。

### 验证记录与边界

本机 macOS ARM64，设备只使用 **Waddle_API_35 / API 35 ARM64**；未启动 Youzai_API_35。Fold7 未连接，未在其任何用户安装、卸载或清理数据。

- `python3 -m unittest discover -s tools -p 'test_*.py'`：3 项通过，60 个原始包与两套锁的哈希全部匹配。
- 两种发行版 × ARM64 / x86_64：Gradle `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug` 全部通过；准备脚本同时检查每个 ELF 的依赖闭包。宿主单测包含已有终端组件单测，Python 本身以设备测试验证。
- 国内版最终完整设备测试：**69 tests，0 failures**，187.585 秒；启用真实 PyPI/HTTPS、手机存储、持久化和通知允许参数。未启用的真实账号、真实模型及截图用例按原有条件跳过。
- 国际版最终完整设备测试：**69 tests，0 failures**，123.623 秒，使用相同的网络/存储/持久化/通知允许参数。中间完整运行暴露了抽屉 Back 与 IME 的时序依赖；补齐键盘关闭前置条件后整套通过，保留原来的抽屉关闭断言。Codex 原版终端、对话启动、隔离账号与协议测试也通过，真实账号用例按条件跳过。
- 国内版首次 Python 网络专项：5 项通过，合计 11.2 秒，包含真实安装 requests/openpyxl、urllib/requests HTTPS、xlsx 读写、numpy 失败后 import、交互和下载目录。后续完整回归也启用此网络用例。
- 从旧 0.6.0 APK 建立 `python-upgrade-marker.txt` 后覆盖到本版；安装 requests/openpyxl、生成 xlsx，再强制停止、覆盖安装、跨国内/国际版切换。持久化用例不执行 pip、不重建文件，直接验证 marker、import 和已有 xlsx。
- 桌面 `npm test -- --run`：200 项通过；`npx tsc --noEmit --pretty false` 与 `NODE_OPTIONS=--max-old-space-size=8192 npm run build:dev` 通过。首次未加 CI 中的 8-GiB Node 堆配置时构建内存不足，按原工作流配置重跑通过；未修改桌面源码。

设备测试命令（先构建、覆盖安装对应的 app/test APK；设备须为专用模拟器并已有所有文件访问权限）：

```sh
adb -s DEVICE_SERIAL shell am instrument --user 0 -w \
  -e waddleStorage granted -e waddlePythonNetwork true \
  -e waddlePythonPersist true -e waddleNotifications allow \
  dev.waddle.android.test/dev.waddle.android.WaddleTestRunner
```

`waddlePythonPersist` 依赖升级标记及此前网络测试生成的 `waddle-python-example.xlsx`。复现时先在旧版终端运行 `printf old-version-preserved > ~/python-upgrade-marker.txt`；覆盖新版并先运行带 `waddlePythonNetwork=true`、不带 persist 的 PythonIntegrationTest；再强制停止并覆盖安装，最后运行上面的完整命令。新装时不要传 persist 参数。普通离线 CI 不传 network/storage/persist 参数，新加的标准库、交互、离线 pip 和 AI 确认测试仍默认运行。本轮本地设备采用覆盖安装，未清空已有模拟器数据。

真实模型/ChatGPT 账号没有在本轮提供，所以真实内置模型与 Codex 的 Python 生成/诊断、真实登录保持仍需验收者按上面第 4 步确认；模拟模型用例仅证明上下文和确认执行链路，不能替代真实模型验收。x86_64 已做本机构建和 ELF 依赖闭包检查，设备执行使用 ARM64。未进行真机视觉验收。

没有 git commit、git push、tag、建分支、切分支或 worktree。GitHub Android / Desktop checks 需要验收者提交推送后确认，本轮没有宣称远端全绿。

### APK 体积

对比本轮改动前 `0.6.0` 与当前 ARM64 debug APK；相同 ABI、发行版及 Gradle 打包设置，当前包清除增量打包空洞后测量。这里只比较 APK 文件，不包含 pip 下载后的库和缓存。

| ARM64 debug | 改动前 | 当前 | 增加 |
|---|---:|---:|---:|
| 国内版 | 23,423,535 字节（22.34 MiB） | 33,752,298 字节（32.19 MiB） | **10,328,763 字节（9.85 MiB）** |
| 国际版 | 174,438,457 字节（166.36 MiB） | 184,767,384 字节（176.21 MiB） | **10,328,927 字节（9.85 MiB）** |

两种发行版都约增加 **9.85 MiB**。实际 release 包随签名、压缩设置而变化，本轮没有发布 release。

## 验收记录（验收者填写）

验收日期 2026-11-29，验收者 Claude。

环境：Mac mini（macOS ARM64，JDK 17，NDK 28.2.13676358）；模拟器只用 **Waddle_API_35**（Android 15 / API 35 / ARM64），没有启动 Youzai_API_35。Fold7 没有连接（`adb devices` 为空），没有动真机。工作区里 29-01 和 29-02 是一起实现的，验收用的是同一份 0.8.0 构建（它包含本需求的全部内容）。模拟器上原来就装着实现者的 0.8.0 国际版，Codex 已登录；为了保留登录，全程只做 `--user 0 -r` 覆盖安装，没有卸载、没有清数据。adb 只能输入英文，所以给 AI 的话用了同义的英文。截图在 `screenshots/2026-11-29-01-accept-*.png`。

- **新装后直接有 Python；在「下载」里跑 Python 写 CSV，「文件」里能看到（做到）**：
  - 终端里直接 `python3 --version`、`python --version` 都是 3.14.10，`pip --version` 是 26.3，`python3`、`pip`、`pkg` 都在 PATH 里（[截图](screenshots/2026-11-29-01-accept-python-version.png)）。说明：没有卸载重装（要保留 Codex 登录），「完全新装」由设备测试覆盖。
  - 「文件 → 手机存储 → Download → 打开终端」，在终端里用 `python3 -c` 列出这个文件夹并写进 `files.csv`，中文文件名正常（[截图](screenshots/2026-11-29-01-accept-python-download-csv.png)）。回「文件」能看到 `files.csv`，点开内容正确（[列表](screenshots/2026-11-29-01-accept-python-files-csv.png)、[打开](screenshots/2026-11-29-01-accept-python-files-csv-open.png)）。注意：「文件」停在这个文件夹时不会自己刷新，要退出再进来才看到新文件，这是原来的行为。
  - 标准库脚本（在「下载」里跑）：sqlite3、json（中文）、re、datetime、zipfile（中文路径）、urllib 访问 HTTPS（200，没有证书错误）、subprocess 调 git 都正常，当前目录是手机存储（[截图](screenshots/2026-11-29-01-accept-python-stdlib.png)）。
- **交互模式：多行代码、方向键翻历史、`exit()` 回到 Bash（做到）**：输入 `for` 循环两行加空行执行正确；按两次 ↑ 翻回上一行代码，点屏幕上的 ↑ 键也能翻（[截图](screenshots/2026-11-29-01-accept-python-repl.png)）；`exit()` 回到 Bash（[截图](screenshots/2026-11-29-01-accept-python-repl-exit.png)）。Ctrl+D 没有手动按，设备测试 `interactiveMultilineHistoryExitAndCtrlDReturnToBash` 覆盖了，两种发行版都通过。
- **pip 装 requests、openpyxl；装 numpy 有看得懂的失败提示；强停和覆盖安装后还在（做到）**：
  - 先 `pip uninstall` 掉设备测试留下的两个库，`import requests` 报找不到；再 `pip install requests openpyxl` 成功（[截图](screenshots/2026-11-29-01-accept-pip-install.png)）。
  - requests 请求 `https://www.python.org` 返回 200；openpyxl 在「下载」里生成 `python-demo.xlsx`，「文件」里能看到（[截图](screenshots/2026-11-29-01-accept-pip-requests-xlsx-numpy.png)、[文件列表](screenshots/2026-11-29-02-accept-files-list.png)）。
  - `pip3 install numpy`：1.15 秒内给出中文提示「Waddle pip 仅支持纯 Python wheel……numpy 请运行 pkg install numpy」，退出码 1（同一张截图）。之后 requests、openpyxl 仍能 import。
  - 强停后覆盖安装国际版，requests、openpyxl 还能 import（[截图](screenshots/2026-11-29-02-accept-persist-after-upgrade.png)）；之后又做了「国际版 → 国内版 → 国际版」两次覆盖安装，国内版里也能 import。设备测试 `installedPackagesSurviveForceStopAndApkUpgrade` 两种发行版都通过。
  - 有一个和 29-02 的交互问题：用 `pkg install numpy` 装过 numpy 以后，`pip install numpy` 先打印上面的「不支持」提示，接着显示 `Requirement already satisfied`，退出码 0。提示自相矛盾，也让两个 Python 设备测试失败。问题记在 [29-02 的验收记录](2026-11-29-02-android-packages.md)里，由 29-02 改。
- **「问 AI」和「让 AI 看看」懂 Python（Codex 做到；内置模型需要用户验）**：
  - 国际版「问 AI」选 Codex，说「Use Python to count how many files of each extension are in this folder」，生成了 `python3 - <<'PY'` 加 `Counter` 的命令（[截图](screenshots/2026-11-29-01-accept-codex-suggest-python.png)），点「运行命令」后按扩展名统计正确（[截图](screenshots/2026-11-29-01-accept-codex-suggest-python-run.png)）。
  - 故意运行 `len(dat)` 写错的 Python，出现「退出码 1 · 让 AI 看看」；Codex 指出 `NameError`、变量应该是 `data`，并给出修复命令（[截图](screenshots/2026-11-29-01-accept-codex-diagnose-python.png)），运行后输出 `average: 4.0`（[截图](screenshots/2026-11-29-01-accept-codex-diagnose-fix-run.png)）。
  - **内置模型（DeepSeek 等）在模拟器上没有配 Key**，国内版点「问 AI」显示「先配置 AI 模型」。国际版、国内版用内置模型生成 Python 命令和解释报错，**需要用户自己配 Key 验**。验收者没有填任何 Key。
- **设置和 README（做到）**：「设置与运行环境 → 运行环境」显示 `Bash · Git · ripgrep · curl · Python 3.14 · pip`（[截图](screenshots/2026-11-29-02-accept-settings-packages.png)，国内版[截图](screenshots/2026-11-29-02-accept-domestic-settings.png)）。根 README、安卓 README 已改成带 Python，写了 pip 能装什么、不能装什么。实现说明写了安装包增大约 9.85 MiB；验收者构建的国际版 ARM64 debug 包是 184,796,782 字节，国内版 33,781,628 字节（都含 29-02 的 `pkg`）。
- **原来的功能照常（做到）**：Bash 5.3、Git 2.56.1、curl 8.23、ripgrep 15.2 都能跑（[截图](screenshots/2026-11-29-02-accept-pkg-reset.png)）；文件浏览、预览、播放正常；同时开了 3 个终端；Codex 对话和登录正常（账号页「已登录」，[截图](screenshots/2026-11-29-02-accept-accounts.png)）。覆盖安装（含国际版、国内版来回切）后 `~/.codex/auth.json` 没变、设置里的模型还是 DeepSeek、home 里的文件都在。「从 0.6.0 覆盖安装」验收者没有重做，实现者从 0.6.0 留下的 `python-upgrade-marker.txt` 还在，持久化测试两种发行版都通过。
- **构建、单测、lint、设备测试（本需求的测试做到；CI 见下）**：
  - 国际版、国内版 × ARM64、x86_64 四种组合都跑了 `prepare-runtime.py` 和 `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug`，全部 BUILD SUCCESSFUL；lint 0 个错误（37 个警告）；`tools` 下宿主 Python 测试 7 项通过。
  - 国内版完整设备测试（开 `waddleStorage`、`waddleNotifications`、`waddlePythonNetwork`）：**73 项，0 失败**。
  - 国际版完整设备测试同时开了 `waddlePythonNetwork` 和 `waddlePackagesNetwork`：**73 项，2 项失败**，都是上面说的「pkg 装过 numpy 后 pip install numpy 退出码 0」。用 `pkg reset --yes` 清掉以后重跑 `PythonIntegrationTest`，**6 项全部通过**。这是 29-02 带来的问题。
  - x86_64 只构建，没有在设备上跑。桌面端本地没有跑，看下面的 CI。
- 没验的项：内置模型的两项（国际版、国内版，没有 Key，需用户验）；Fold7（没连，未验，需用户）；卸载后完全新装（为保留 Codex 登录没做）。
- CI（`2a25b287`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46263932731) **失败**。两种构建、国内版两组设备测试通过；国际版两组设备测试失败。其中账号页的两条（`accountsAreFullPageAndEachProviderHasConfiguration`、`accountsAndHelpAreReachableWithoutCreationEntries`，找不到「AI 模型 · 配置 Key 和模型」）是老问题，上一次 main 的运行就有，由 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md) 处理。**新的失败**是 29-01 新加的 `CommandSuggestionIntegrationTest.pythonDraftRunsOnlyAfterConfirmation`（国际版 allow 组，`Command editor did not receive focus`），本地模拟器上通过、CI 的 x86_64 模拟器上失败。Desktop checks 只在桌面端或工作流文件改动时触发，这次没有运行（没改桌面端）。
- 结论：**验收不通过**（推送前写的是验收通过，看到 CI 后改了）。功能在模拟器上逐项做到；内置模型的两项需要用户配 Key 后自己验，Fold7 没验。没做到的是 CI：本需求新加的 Python 命令确认用例在 GitHub 国际版设备测试里失败。这一条和 29-02 没做到的部分一起写进 [2026-11-29-03](2026-11-29-03-android-packages-fixes.md)。

### 复验（2026-11-29，随 [29-03](2026-11-29-03-android-packages-fixes.md)）

- 上次没做到的是 CI：`pythonDraftRunsOnlyAfterConfirmation` 在 GitHub 国际版 allow 组失败。29-03 改了这条用例找编辑框和等焦点的方式。本地两种发行版共 6 次完整设备测试（包括装着 pkg 的 numpy、两个网络参数一起开的情况）都通过。另外，pkg 装过 numpy 后 Python 设备测试失败的问题也已经修好，见 29-03 的记录。
- 其余各项上次已经在 App 里做到，这次没有变化。
- CI（复验，`2277b349`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46273461524) **失败**。两种构建、国内版两组设备测试通过；国际版两组失败。账号页两条（找不到「AI 模型 · 配置 Key 和模型」）是老问题，归 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md)。**国际版 allow 组的 `pythonDraftRunsOnlyAfterConfirmation` 又失败了**，这次报 `Editor ai-command did not become ready (focus=true)`；国际版 deny 组和国内版两组里这条都通过。Desktop checks 这次没有触发（没改桌面端）。
- 结论：**验收不通过**（推送前写的是验收通过，看到 CI 后改了）。本需求的功能都做到了，只差 CI 上这一条用例，另提 [2026-11-29-04](2026-11-29-04-android-ci-python-draft.md)。

### 再复验（2026-11-29，随 [29-04](2026-11-29-04-android-ci-python-draft.md)）

- 上次没做到的只有 CI 上的 `pythonDraftRunsOnlyAfterConfirmation`。29-04 修了命令编辑框在小屏上被滚出屏幕的问题。
- CI（`cea76154`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46279351994) 两种构建、国内版两组设备测试通过。国际版两组的结果仍是失败，但失败的只有账号页两条老问题（`accountsAreFullPageAndEachProviderHasConfiguration`、`accountsAndHelpAreReachableWithoutCreationEntries`，找不到「AI 模型 · 配置 Key 和模型」），归 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md)。`pythonDraftRunsOnlyAfterConfirmation`、`pythonTracebackDiagnosisRunsEditedFixAfterConfirmation` 和新加的三条回归在四组里都没有失败（CI 的失败注解里只有账号页两条）。Desktop checks 没触发（没改桌面端）。
- 结论：**验收通过**。内置模型的两项需要用户配 Key 后自己验，Fold7 没验。
