# 安卓版能装软件包：一条命令装 Node、ffmpeg、SSH 等工具，Codex 也能自己装

- 状态：验收通过
- 日期：2026-11-29
- 上一份：无（在 [2026-11-29-01-android-python](2026-11-29-01-android-python.md) 之后做）
- 涉及：安卓

## 现在的样子

安卓版装好就有 Bash、Git、ripgrep、curl，0.7.0 起还有 Python 和 pip（29-01，待验收），国际版另有 Codex。除了这些，别的程序都装不上。pip 只能装纯 Python 的库，numpy 这类会被拒绝。

2026-11-29 在模拟器上试过，环境是 Waddle 0.7.0 国际版，App 自己的权限：
- 把安装包里的程序复制到 App 数据目录，直接运行会提示 Permission denied（安卓 10 以后的限制）。
- 同一个文件交给系统自带的加载器 `/system/bin/linker64` 去运行，就能跑。
- 用这种方式启动的程序，如果它再去启动另一个下载来的程序，还是 Permission denied。

所以下载来的程序在新版安卓上不是完全跑不了，只是现在 Waddle 没有让它们正常运行的机制。

## 要做什么

让用户和 Codex 能**在手机上装软件包**，装好的程序跟自带的一样能用。这样 Waddle 才算真正的手机开发终端。

为什么要做：用户说「我们只要能在手机上用 Codex，东西都可以让 Codex 装」。宣传上，我们要跟 Termux 拉开差距：Termux 能装几千个包，Waddle 不能只有自带的那几个。我们的不同在于：装上就能用，有 AI 帮忙装、帮忙用，国内网络装得快。

- 在终端里，一条命令能做到：搜索软件包、安装、卸载、更新、列出已装的包。命令和提示用中文用户能看懂的方式，比如失败时说清是网络、空间不够还是包不存在。
- 能装的包要覆盖常用的开发和处理文件的工具。这次至少要有：
  - Node.js（含 npm）
  - ffmpeg
  - SSH 客户端（ssh、scp）
  - zip / unzip
  - 能让自带 Python 用上 numpy 的办法（走包管理器还是 pip，由实现者定）
- 装好的程序跟自带程序一样用：
  - 在任意终端、任意目录直接敲名字就能跑。
  - 程序再去启动别的程序也能跑，比如 npm 调 node、git 调 ssh、Python 的子进程调 ffmpeg。
- 国内网络下装包要快、要稳：国际版、国内版都能装，不依赖海外网络。包从哪里来，在实现说明里写清楚。
- Codex 知道手机上能装包：在 Codex 对话里说「帮我装 ffmpeg，把这个视频转成 mp3」，Codex 会自己装好再用。每条命令仍然要用户点「允许」。「问 AI，写命令」也知道可以装包。
- 装坏了能恢复：要有办法把装的包全部清掉、回到刚装好的状态。清掉时不删用户文件、登录和设置，也不影响自带的 Bash、Git、Python、Codex。
- README 写清能装什么、怎么装、跟自带工具的关系；设置里的运行环境能看到已装了哪些包（如果那里有列出工具的地方）。

## 不做

- 上架 Google Play 的合规问题（Play 不允许下载可执行代码）。这次只考虑官网和国内应用商店发布的安装包。
- 图形界面程序（X11、桌面环境）、root、在手机上开服务器、开机自启。
- 保证所有包都能用。这次保证上面列的几个和它们的依赖能用；其他包装不上或跑不起来时，要给出能看懂的提示。
- 桌面端不动。
- 官网和小红书的宣传这次不改。

## 怎样算做好

在安卓模拟器 `Waddle_API_35` 上装国际版和国内版各看一遍（`Youzai_API_35` 是别的项目的，不要用）。能连 Fold7 时也在 Fold7 上看。Fold7 只对用户 0 覆盖安装，不卸载、不清数据，不要装到用户 95。

- 新装的 App，在终端里用一条命令装 Node.js：
  - 国内网络下几分钟内装完，有进度显示。
  - `node -e` 能跑。
  - `npm install` 一个纯 JS 的包并运行。
  - 卸载后 `node` 提示找不到命令。
- 装 ffmpeg 后，把「下载」里的一个视频转成 mp3，在「文件」里能播放。装 unzip 后能解压带中文文件名的 zip，文件名不乱码。用自带 Python 能 `import numpy` 并算一个数组。
- 装 ssh 后，能用密钥连上一台电脑并执行命令，git 能通过 ssh 地址拉代码。如果模拟器连电脑太麻烦，可以用实现者准备的测试服务器，在实现说明里写清楚。
- 国际版 Codex 对话里说「帮我装 ffmpeg，把这个视频转成 mp3」：Codex 自己装好并完成，中间每条命令都请用户允许。国内版用「问 AI」说「装 unzip 并解压这个文件」，生成的命令点运行能跑通。
- 强制停止再打开、覆盖安装新版本以后，已装的包都还在、能用。执行「全部清掉」以后，回到刚装好的状态，用户文件、登录、设置、自带工具都还在。
- 原来的功能照常：自带的 Bash、Git、curl、ripgrep、Python、pip、Codex、文件浏览、多终端都不受影响。两种发行版的构建、单测、lint、设备测试都通过。推到 GitHub 后，Android 和 Desktop checks 都通过。

---

## 实现说明（实现者填写）

### 做了什么

- 版本升到 **0.8.0**。国际版、国内版都内置 `pkg` / `waddle-pkg`，支持 `search`、`install`、`uninstall`（或 `remove`）、`list`、`update`（或 `upgrade`）、`reset --yes`。帮助、下载进度、包不存在/未适配、镜像失败、空间不足、并发安装提示均为中文。
- 本次目录支持 **Node.js 26.13.1 + npm 12.2.3、ffmpeg 9.1、OpenSSH 10.6p2、zip 3.0-7、unzip 6.0-11、NumPy 2.5.5**。`node`/`npm`、`ssh`/`scp`、`numpy` 可作为安装别名。ARM64、x86_64 分别固定 99 个下载包（含依赖），自带的 Python/基础库作为已有依赖使用。
- 增加 APK 内的执行适配库：下载的 ELF 交给 Android linker64，处理脚本解释器、exec/posix_spawn 子进程、Node 对自身程序路径的查询和 Git 上游写死的 Shell 路径。安装后的程序直接进入每个终端 PATH；NumPy 进入自带 Python 的模块路径。
- 下载包独立于 `HOME`、自带运行时和设置。安装使用文件锁、大小/SHA-256 校验、安全解包和暂存目录，完成后原子切换；卸载同时回收不再需要的依赖。强停/覆盖安装保留包，覆盖安装时刷新内置解释器链接。`pkg reset --yes` 不联网也能执行，损坏的包元数据不妨碍恢复；不删除用户文件、pip 库、npm 项目、SSH/Codex 登录或模型设置。
- 设置的运行环境新增「已装软件包」，显示主动安装的工具与版本。Codex 对话、原版终端 Codex、内置 AI 与 Codex 命令建议都加入包管理上下文。沿用用户审批和命令草稿确认，不增加后台自动安装路径；新增安装/转换分别等待审批、拒绝后不执行的协议测试。
- 更新两份 README、运行时来源说明和 NOTICE。没有改桌面端源码、Termux 终端组件、官网或宣传；保留工作区原有 Python 需求的未提交改动。

### 软件包从哪里来

1. 首选清华 TUNA：`https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main/`。
2. 失败时回退中科大 USTC：`https://mirrors.ustc.edu.cn/termux/termux-main/`。备用地址已实际返回对应包的 HTTP 200。
3. npm 默认使用 `https://registry.npmmirror.com`；可以通过 npm 的 `--registry` 自行指定。

上游为 Termux 主仓库，原始配方见 <https://github.com/termux/termux-packages>。APK 只带适配层与固定目录，工具在用户运行安装命令时下载，不增加几百 MB 的预装体积。目录在 `apps/android/runtime/packages/{aarch64,x86_64}.json`，含版本、大小、SHA-256、依赖、上游首页；安装后保留包中的版权/许可证文件。

这是**已适配的固定目录**，不是任意 apt 源。`pkg update` 把已装包更新至当前 App 目录版本；上游新版本经适配验证后随新版 App 更新目录。镜像撤下旧版本时会明确提示重试/更新 App，不静默改装未经校验的滚动版本。未支持的包会提示用 `pkg search` 查看范围。

### 怎么试用

```sh
cd apps/android
python3 tools/prepare-runtime.py --distribution international --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug
# 国内版同样准备，构建增加 -PwaddleDistribution=domestic
# x86_64 准备增加 --abi x86_64，构建增加 -PwaddleAbi=x86_64
adb -s DEVICE install --user 0 -r app/build/outputs/apk/debug/app-debug.apk
```

手机终端中：

```sh
pkg search
pkg install nodejs
node -e 'console.log(6 * 7)'
npm install is-number
node -e 'console.log(require("is-number")("42"))'
pkg install ffmpeg ssh zip unzip numpy
python -c 'import numpy as np; print(np.arange(5).sum())'
ffmpeg -i '/storage/emulated/0/Download/example.mp4' '/storage/emulated/0/Download/example.mp3'
unzip '中文文件.zip'
ssh -i ~/.ssh/id_ed25519 user@computer 'pwd'
scp -i ~/.ssh/id_ed25519 example.txt user@computer:path/
pkg list
pkg uninstall nodejs
pkg update
pkg reset --yes
```

访问「下载」前开启 Waddle 的所有文件访问权限；转换后在同目录的「文件」里打开 MP3。重进「设置与运行环境」查看已装工具。国际版可向 Codex 说「帮我装 ffmpeg，把这个视频转成 mp3」；国内版可在「问 AI，写命令」说「装 unzip 并解压这个文件」，检查命令后确认执行。

### 验证记录与范围

本次只使用 **Waddle_API_35，Android 15 / API 35 / ARM64**；没有使用 Youzai_API_35。开始时 adb 没有连接 Fold7，因此未动任何真机或用户 95。

- 国际版实际镜像安装：Node/npm、ffmpeg、SSH、zip/unzip、NumPy 全部装好；`node -e`、国内 npm 纯 JS 包、npm 调 Node、Node 自身子进程、Python 子进程调 ffmpeg 转 MP3、中文 ZIP 解压/再压缩、NumPy 数组计算、卸载 Node 后找不到命令、重装和更新均通过。包含这些操作的测试约 46 秒（首次网络下载六种工具及依赖约 35 秒；后续会复用下载缓存）。这是当前宿主网络下的国内镜像实测，不等同于所有大陆运营商网络测速。
- SSH/SCP/Git：用本机隔离的 Paramiko 测试服务，生成临时 RSA 测试密钥、固定主机公钥，仅绑定回环地址。通过 adb reverse 连接；SSH 公钥登录执行 `printf WADDLE_SSH_OK`、默认 SCP/SFTP 上传、Git 通过 SSH 克隆含 README 的仓库通过。测试服务代码在 `apps/android/tools/package-ssh-peer.py`；无需真实服务器账号，不关闭主机密钥校验。
- 国际版强停、覆盖安装、损坏包元数据后 reset：3 项测试通过；保留用户文件，自带 Bash/Git/curl/rg/Python/pip/Codex 可用。
- 国际版完整设备回归：**73 项，0 失败**，包含新增执行兼容和逐次审批测试；需要真实账号、网络开关或特殊权限的用例按既有规则跳过。
- 宿主 Python 测试：**7 项通过**，覆盖目录依赖、固定校验值、安全路径、安装失败不切换环境、元数据损坏后恢复且保留用户文件。

- 国内版真实镜像安装与工具/子进程测试：**3 项通过，138 秒**（reset 清缓存后的下载、安装、npm 及工具验证、卸载重装和更新）；强停/覆盖安装及元数据损坏恢复 **3 项通过**。SSH/SCP/Git 同样通过。
- Desktop checks 的本地对应项：**37 个测试文件、200 项测试通过**，TypeScript 检查和 `npm run build:dev` 通过。构建使用工作流同样的 `NODE_OPTIONS=--max-old-space-size=8192`；没有改桌面源码。

- 国际版与国内版的 **ARM64 / x86_64** 均通过 `assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug`；宿主为 macOS ARM64、JDK 17、NDK 28.2.13676358。x86_64 只完成构建/静态检查，设备执行使用指定的 ARM64 模拟器。

- 国内版完整设备回归：**73 项，0 失败**。两版的完整回归分别约 144 秒 / 173 秒；条件用例的跳过规则同上。最终国际版安装后，包执行兼容、发行版切换及 Codex 审批定向回归 **9 项通过**。测试结束已停止临时 SSH 服务、移除端口转发并清理临时密钥。

### 需要知道的限制

- 当前下载包路径适配针对标准 `dev.waddle.android` 应用 ID、Android 用户 0；不支持改 applicationId 或工作资料/其他用户中的包安装，自带工具不受此限制影响。
- 仅保证上述工具及依赖；不支持任意 apt 仓库、源码编译、原生 npm 插件、pandas/Pillow、X11、SSH 服务端或开机服务。pip 继续安装纯 Python wheel，安装 numpy 时提示改用 `pkg install numpy`。
- 正在运行的可选程序应先退出再卸载/更新/reset。重置仅清包管理器的安装区及下载缓存，用户自己放进 HOME 的 npm 全局包/项目及 pip 库属于用户文件，保留不删。
- 本次未使用真实 Codex 登录或真实内置模型 Key，真实模型能否完整选择安装并完成任务仍需验收者在已登录设备上走一遍；已验证上下文、命令执行能力和审批协议，不把模拟模型测试写成真实模型验收。
- 未推送、未提交、未打 tag、未新建/切换分支。GitHub 上的 Android/Desktop checks 要等验收者提交并触发工作流后确认。


## 验收记录（验收者填写）

验收日期 2026-11-29，验收者 Claude。

环境同 [29-01 的验收记录](2026-11-29-01-android-python.md)：Mac mini，模拟器只用 **Waddle_API_35**（Android 15 / API 35 / ARM64），Fold7 没连。0.8.0 国际版、国内版都只做 `--user 0 -r` 覆盖安装，保留了 Codex 登录。手动验收前，设备测试已经用 `pkg reset --yes` 清空了软件包，所以下面是从「没装任何包」开始的。网络是 Mac mini 当前的网络，镜像用的是实现说明里的清华 TUNA。adb 不能输入中文，命令里的中文文件名用通配符代替，给 Codex 的话用了同义的英文。截图在 `screenshots/2026-11-29-02-accept-*.png`。

- **一条命令装 Node.js，有进度；`node -e`、`npm install` 纯 JS 包能用；卸载后找不到命令（做到，有一个小问题）**：
  - `pkg search` 列出 nodejs、ffmpeg、openssh、zip、unzip、python-numpy 和版本（[截图](screenshots/2026-11-29-02-accept-pkg-search.png)）。
  - `pkg install nodejs`：准备 5 个包，每个包都显示「下载 … (大小)」「已下载 (100%)」「安装 …」，最后显示「完成」，用时 **6.2 秒**（[进行中](screenshots/2026-11-29-02-accept-pkg-node-progress.png)、[完成](screenshots/2026-11-29-02-accept-pkg-node-done.png)）。
  - 新开的终端里 `node -e` 输出 `v26.13.1 42`；`npm install is-number` 2 秒装好，`require("is-number")` 结果正确（[截图](screenshots/2026-11-29-02-accept-node-npm.png)）；`npm run` 一个调 `node` 的脚本也能跑（[截图](screenshots/2026-11-29-02-accept-npm-run-node.png)）。补充：`npm exec -- node` 会去 npm 上找一个叫 node 的包并询问是否安装，桌面上的 npm 也是这样，不算问题，验收时回答了 n。
  - `pkg uninstall nodejs` 以后，新开的终端里 `node` 提示 `command not found`，`npm` 也没了（[截图](screenshots/2026-11-29-02-accept-node-uninstall.png)）。**问题**：卸载前已经运行过 `node` 的那个终端，再敲 `node` 提示的是 `/data/data/dev.waddle.android/p/bin/node: No such file or directory`，不是找不到命令（bash 记住了旧路径，[截图](screenshots/2026-11-29-02-accept-node-uninstall-old-terminal.png)）。ffmpeg 也一样。
- **ffmpeg 把「下载」里的视频转成 mp3，「文件」里能播放；unzip 解压中文文件名；Python 能 `import numpy`（做到）**：
  - `pkg install ffmpeg ssh zip unzip numpy` 一条命令装完，用时 **55 秒**（[截图](screenshots/2026-11-29-02-accept-pkg-install-rest.png)）。
  - 测试视频是在 Mac 上生成的 6 秒 H.264 + AAC 的 `测试视频.mp4`，放进「下载」。在「下载」的终端里用 ffmpeg 转出 `测试视频.mp3`；`unzip` 解开 `中文压缩包.zip`，`资料/说明文档.txt`、`资料/成绩表.csv` 文件名和内容都正确；`numpy 2.5.5` 数组求和、按行求平均正确（[截图](screenshots/2026-11-29-02-accept-ffmpeg-unzip-numpy.png)）。
  - Python 的 `subprocess` 调 ffmpeg 读出 mp3 是 6 秒；`zip` 把中文文件夹重新压缩，`unzip -l` 列出的文件名正确（[截图](screenshots/2026-11-29-02-accept-python-subprocess-ffmpeg-zip.png)）。
  - 「文件」里点 `测试视频.mp3`，播放到 4 / 6 秒（[截图](screenshots/2026-11-29-02-accept-files-play-mp3.png)）。
  - 补充：安卓系统自带一个 `/system/bin/unzip`，没装 pkg 的 unzip 时 `unzip` 也能找到；装了以后用的是 Info-ZIP 6.00。
- **ssh 用密钥连电脑执行命令，scp 能传，git 能走 ssh 拉代码（做到，用实现者的测试对端）**：在 Mac 上用 `apps/android/tools/package-ssh-peer.py` 起了一次性的测试服务（只听本机回环，临时 RSA 密钥）。模拟器直接连 `10.0.2.2:22228`（模拟器访问电脑的地址），开着 `StrictHostKeyChecking=yes` 校验主机密钥。`ssh` 执行命令返回 `WADDLE_SSH_OK`；`scp` 上传的文件在 Mac 上的测试目录里收到了，内容一致；`GIT_SSH_COMMAND="ssh …" git clone ssh://…/fixture.git` 克隆成功，README 是 `WADDLE_GIT_OK`（[截图](screenshots/2026-11-29-02-accept-ssh-scp-git.png)）。验收后停了测试服务、删了临时密钥和端口转发。
- **国际版 Codex 对话里「帮我装 ffmpeg，把这个视频转成 mp3」（做到）**：先 `pkg uninstall ffmpeg`、删掉 mp3。在「下载」里敲 `codex` 选对话界面，发「Install ffmpeg for me, then convert this video to mp3.」。Codex 一共请求了 3 次允许，每次验收者都读完整条命令再点「允许本次」：
  1. `command -v ffmpeg || true` 和用 `rg --files` 找视频文件（只读，[截图](screenshots/2026-11-29-02-accept-codex-approve-1.png)）；
  2. `pkg install ffmpeg`（[截图](screenshots/2026-11-29-02-accept-codex-approve-2.png)）；
  3. `ffmpeg -nostdin … -n -i './测试视频.mp4' … './测试视频.mp3'` 加 `ffprobe` 检查（`-n` 不覆盖已有文件，[截图](screenshots/2026-11-29-02-accept-codex-approve-3.png)）。
  
  最后 Codex 回复已装好 ffmpeg 并转换完成，ffprobe 显示 mp3、6 秒（[截图](screenshots/2026-11-29-02-accept-codex-done.png)）。小问题：命令卡片在执行中时下面显示一行 `null`，看起来是对话界面原来就有的显示问题，不影响结果。
- **国内版「问 AI」说「装 unzip 并解压这个文件」（需要用户验）**：模拟器上没有内置模型的 Key，国内版点「问 AI」显示「先配置 AI 模型」（[截图](screenshots/2026-11-29-02-accept-domestic-ask-ai.png)），**需要用户自己配 Key 验**。验收者在国内版里手动做了同样的事：`pkg install unzip` 后解开中文 zip，文件名正确，`codex` 在国内版里是找不到命令（[截图](screenshots/2026-11-29-02-accept-domestic-unzip.png)）。国际版「问 AI」会不会主动生成装包命令，这次没有单独试。
- **强停、覆盖安装后包都还在；「全部清掉」后回到刚装好的状态，用户文件、登录、设置、自带工具都在（做到，有一个小问题）**：
  - 国际版强停后覆盖安装：`node`、`ffmpeg`、`unzip`、`ssh`、`numpy`、pip 装的 requests / openpyxl、`~/accjs` 里的 npm 项目都还能用（[截图](screenshots/2026-11-29-02-accept-persist-after-upgrade.png)）。
  - `pkg reset --yes` 以后：ffmpeg、ssh、numpy 没了，unzip 退回系统自带的；pip 库、`~/accjs`、`~/.ssh`、`~/acc-git`、「下载」里的文件都在；Bash、Git、curl、rg、Python、`codex --version` 正常（[截图](screenshots/2026-11-29-02-accept-pkg-reset.png)、[截图](screenshots/2026-11-29-02-accept-pkg-reset-2.png)）。设置里变成「尚未安装软件包」，账号页 Codex 仍是「已登录」（[截图](screenshots/2026-11-29-02-accept-after-reset-accounts.png)），`auth.json` 修改时间没变，模型设置还是 DeepSeek。
  - **问题**：`pkg reset --yes` 的输出是「准备 0 个包（含依赖），原环境在安装完成前仍可使用。完成。已装的软件可在任意终端直接使用。」，用的是安装的文案，看不出清掉了什么、保留了什么。
  - 设备测试：两种发行版都按实现说明的顺序跑了 `PackageIntegrationTest`（开 `waddlePackagesNetwork`），再强停、覆盖安装，跑 `waddlePackagesPersist`（含元数据损坏后 reset）。国际版、国内版都通过（网络用例国内版 69 秒）。
- **设置里能看到已装的包（做到）**：「设置与运行环境」多了「已装软件包」，列出 `ffmpeg 9.1 · nodejs 26.13.1 · openssh 10.6p2 · python-numpy 2.5.5 · unzip 6.0-11 · zip 3.0-7`（[截图](screenshots/2026-11-29-02-accept-settings-packages.png)），国内版只装了 unzip 时显示 `unzip 6.0-11`（[截图](screenshots/2026-11-29-02-accept-domestic-settings.png)）。README 写了能装什么、怎么装、包从哪里来。
- **原来的功能照常；构建、单测、lint、设备测试都通过（没有完全做到）**：
  - 自带工具、文件浏览、多终端、Codex 对话和登录照常，见 29-01 的记录。四种组合的构建、lint、单测都通过；国内版完整设备测试 73 项 0 失败。
  - **国际版完整设备测试（同时开 `waddlePythonNetwork` 和 `waddlePackagesNetwork`）73 项里 2 项失败**：`PackageIntegrationTest` 先跑，按设计把 numpy 等包留在设备上给持久化测试用；接着 `PythonIntegrationTest` 里 `pip install numpy` 打印「Waddle pip 仅支持纯 Python wheel……numpy 请运行 pkg install numpy」之后又显示 `Requirement already satisfied: numpy in /data/data/dev.waddle.android/p/lib/python3.14/site-packages (2.5.5)`，退出码 0。断言要求失败，所以 `pipInstallsOfflineWheelAndRejectsSourceWithoutRunningIt`（默认不联网也会跑的用例）和 `publicHttpsPipAndXlsxWorkAndPersist` 失败。`pkg reset --yes` 后重跑这 6 个 Python 用例全部通过。也就是说：只要设备上用 pkg 装过 numpy，默认设备测试就会失败；用户看到的提示也自相矛盾。
- 没验的项：Fold7（没连，未验，需用户）；国内版「问 AI」装 unzip 并解压、国际版内置模型（没有 Key，需用户验）；x86_64 只构建没在设备上跑；「国内网络下几分钟内装完」只在 Mac mini 当前网络下测过（Node 6 秒，其余五个工具 55 秒），没有测不同运营商。

**要改的地方**：

1. 已经用 `pkg install numpy` 装过 numpy 时，`pip install numpy` 不能一边说「不支持，请用 pkg 装」一边说「已经装好」、退出码 0。提示要一致（比如说明 numpy 已由 pkg 装好、可以直接 import）。设备测试不能依赖设备上有没有装过 pkg 的包：按实现说明的顺序，或者同时开网络参数跑完整套，都要全部通过。
2. 卸载（或 `pkg reset`）以后，已经运行过这个命令的终端里也要提示找不到命令，或者告诉用户怎么办，不能只显示 `No such file or directory`。
3. `pkg reset --yes` 的输出要说清楚清掉了什么、保留了什么，不要沿用「安装完成、可以使用」的文案。

- CI（`2a25b287`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46263932731) **失败**。两种构建、国内版两组设备测试通过；国际版两组设备测试失败。其中账号页的两条（`accountsAreFullPageAndEachProviderHasConfiguration`、`accountsAndHelpAreReachableWithoutCreationEntries`，找不到「AI 模型 · 配置 Key 和模型」）是老问题，上一次 main 的运行就有，由 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md) 处理。**新的失败**是 29-01 新加的（见 29-01 记录） `CommandSuggestionIntegrationTest.pythonDraftRunsOnlyAfterConfirmation`（国际版 allow 组，`Command editor did not receive focus`），本地模拟器上通过、CI 的 x86_64 模拟器上失败。Desktop checks 只在桌面端或工作流文件改动时触发，这次没有运行（没改桌面端）。本需求的 `PackageIntegrationTest` 在 CI 上按设计跳过网络用例，没有失败。
- 结论：**验收不通过**。要求的功能在模拟器上都做到了：装 Node / ffmpeg / SSH / zip / unzip / NumPy、程序再启动程序、Codex 自己装包、持久化、reset 都实际操作过。没做到的是「设备测试都通过」：设备上用 pkg 装过 numpy 后，两个 Python 设备测试会失败，给用户的提示也自相矛盾；另外有两个小问题（第 2、3 条）。改完这三条再验，已另提 [2026-11-29-03](2026-11-29-03-android-packages-fixes.md)。

### 复验（2026-11-29，随 [29-03](2026-11-29-03-android-packages-fixes.md)）

- 上次「要改的地方」三条，这次在两种发行版的 App 里都看过（详见 29-03 的记录和截图）：
  1. pkg 装过 numpy 后，四种 pip 入口都提示「已由 pkg 安装，可直接 import numpy」，退出码 0；reset 后提示改用 `pkg install numpy`，退出码 1。装着包的时候跑完整设备测试、两个网络参数一起开跑完整套，都全部通过。**做到。**
  2. 卸载 nodejs、reset 掉 ffmpeg 以后，用过这个命令的旧终端、另一个旧终端、新终端，都提示 `command not found`。**做到。**
  3. `pkg reset --yes` 说清清掉了什么、保留了什么；空环境再 reset 也有提示。**做到。**
- 原来做到的功能抽查：装包、ffmpeg 转 mp3、unzip 中文 zip、node / npm、numpy、reset 后用户数据和 Codex 登录都在，都正常。
- CI（复验，`2277b349`）：[Android](https://github.com/wu-zhonghua/Waddle/actions/runs/46273461524) **失败**。两种构建、国内版两组设备测试通过；国际版两组失败。账号页两条（找不到「AI 模型 · 配置 Key 和模型」）是老问题，归 [2026-11-24-01](2026-11-24-01-android-ci-green-international.md)。**国际版 allow 组的 `pythonDraftRunsOnlyAfterConfirmation` 又失败了**，这次报 `Editor ai-command did not become ready (focus=true)`；国际版 deny 组和国内版两组里这条都通过。Desktop checks 这次没有触发（没改桌面端）。本需求自己的用例（`PackageIntegrationTest` 等）在四组里都没有失败；剩下的失败分别归 24-01 和 29-01（29-04）。
- 结论：**验收通过**。本需求要求的功能和上次没做到的三条都做到了；CI 上剩下的失败不是本需求的用例。
