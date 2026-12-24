# 在本地发布 Termove

Mac mini 汇总同一源码提交的四组产物，上传到公开仓库的草稿。脚本校验所有附件后，演练会删除草稿，正式发布会公开草稿。桌面更新清单和官网历史下载地址沿用原路径。[公开版本页](https://github.com/NanmingTech/Termove-Releases/releases)

## 准备构建机

| 机器 | 环境 | 产物 |
|---|---|---|
| Mac mini | Python 3.9+、Git、Go 1.25.6+、Task 3、Node 22、Xcode 命令行工具 | arm64 和 x64 各一份 DMG、ZIP 和两个 blockmap，三个渠道的 macOS 更新清单，桌面第三方许可证 ZIP |
| Mac mini | JDK 17、Android SDK 36、build-tools 36.0.0、NDK 28.2.13676358、Go | 内置 Codex 的 ARM64 APK、对应源码归档 |
| Alienware 原生 Windows x64 | Git、PowerShell、Python 3（`python` 可执行）、Node 22、Go、Zig、Task 3 | NSIS EXE 及 blockmap、MSI、ZIP、Windows 更新清单 |
| 本机 x86_64 Ubuntu | Alienware 的 Linux 虚拟机或 WSL2（启用 systemd 和 snapd），也可用 Mac mini 的 x86_64 Ubuntu 虚拟机。用 `uname -m` 确认架构。需要 Python 3、Git、Node 22、Go、Zig、Task 3 | AppImage、DEB、RPM、Pacman、Snap、ZIP、Linux 更新清单 |

各机器从当前分支的同一提交工作，确认 `git rev-parse HEAD` 相同。各操作系统用自己的依赖目录。在 Windows PowerShell 可用 `winget install --id Task.Task` 安装 Task，把 Go、Node 22、Zig、Python 的可执行目录加入 PATH。Mac mini 上可用 `brew install go-task node@22 gh`，并将 Homebrew 的 `opt/node@22/bin` 放在 PATH 最前。安卓环境同[仓库说明](../../README.md#mac-mini-本地检查)。首次构建需要联网下载锁定依赖。

Ubuntu 安装 GCC、Ruby 和各安装格式的工具。以下命令在本机 Ubuntu 终端执行。先在 PATH 配好 Go、Node 22、Task 和 Zig。

```sh
sudo apt-get update
sudo apt-get install -y build-essential git curl zip unzip ruby-dev rpm libarchive-tools libopenjp2-tools squashfs-tools snapd fakeroot xz-utils
sudo gem install fpm --no-document
sudo snap install snapcraft --classic --channel=8.x/stable
```

Mac mini 保管发行维护者原有的安卓调试签名库（用户的 `.android/debug.keystore`），离线备份由维护者保存。构建会检查 APK 签名，必须匹配已公开 APK 的证书指纹。安卓覆盖升级还要求 application ID 相同。v0.14.17 的 TermBay 和改名后的 Termove 使用不同 ID，系统会分别安装。

macOS 默认对两个架构作 ad-hoc 签名。有 Developer ID 证书和公证账号的版本，在 Mac mini 本机安全环境设置 `CSC_LINK`（指向本机证书）、`CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`，由 electron-builder 签名并公证。Windows 沿用原版签名条件，配置签名时在 Alienware 安装 Windows SDK 签名工具和现有 DigiCert KSP，同步证书，设置本机签名服务所需的 `SM_*` 环境与 `SM_CODE_SIGNING_CERT_SHA1_HASH`。发布者用 `Get-AuthenticodeSignature` 核对 EXE 和 MSI。保留既有签名水平。证书、密钥和口令留在对应机器的凭据存储与仓库外，勿写入命令历史、日志或附件。Alienware 启用 Smart App Control 时，出现拦截应记录失败并保留现场。

发布机上准备可写 `NanmingTech/Termove-Releases` 的 GitHub CLI 凭据。可由维护者创建仅选此仓库、Contents 读写的 fine-grained token，从本机密码管理器注入当前发布进程的 `GH_TOKEN`。已用 GitHub CLI 登录的维护者也可沿用本机凭据。Git 使用 SSH 时，`gh auth login --hostname github.com --git-protocol ssh --web --skip-ssh-key` 可保留原有公钥并在浏览器完成 API 授权。`ssh -T git@github.com` 检查 Git 身份，`gh auth status --hostname github.com` 检查发布身份。所有命令均从仓库根目录执行。一次性在主仓库 Settings → Actions → General 选 Disable actions 并保存，可同时阻止旧源码标签运行历史工作流。用 Settings → Billing 的用量视图和主仓库 Actions 最近运行记录记下演练前后的读数。

## 本地打包

Mac mini 运行以下命令。本地检查和发布共用 Gradle 输出，请在整套检查结束后打 APK。发布只构建 `international` 配置，生成 `Termove-Android-arm64.apk`。

```sh
python3 scripts/local-release.py build mac
python3 scripts/local-release.py build android
```

Alienware 在原生 Windows PowerShell 运行 `python scripts/local-release.py build windows`。在本机 x86_64 Ubuntu 运行 `python3 scripts/local-release.py build linux`。桌面打包会重新生成生产前端、Go 后端和许可证。可为所有命令指定 `--out 目录`。完整平台目录已存在时，为新构建指定另一处空目录。

脚本会打印产物路径。将 Windows 的整个 `windows` 和 Ubuntu 的整个 `linux` 目录用局域网、SCP 或移动硬盘复制到 Mac mini 的 `artifacts/local-release/<版本>/<源码提交>/`，保留目录内的 `bundle.json`。安卓对应源码归档内含同提交构建输入和这一个 APK 的摘要。稳定版共 30 个公开附件，包括三个平台各自的 latest、beta、alpha 清单。构建器调试日志和内部传输清单留在本机。

## Microsoft Store 单独打包

送审前，先在 Partner Center 的产品身份页核对显示名 **Wanying Zhang**、包名 `NanmingTech.Termove` 和发布者 `CN=C2791737-27AD-47EE-9FCB-D91C71B98D0E`。个人改名审核未完成或任何一项不一致时暂缓上传。仅显示名调整时，在 [AppxManifest.xml](build/store/AppxManifest.xml) 核准 `PublisherDisplayName` 后重跑下方命令。脚本从清单取署名，随这次打包传给欢迎页、默认 Web 面板首页、关于、帮助、Windows 文件属性和组件清单。复用本机 npm、Go 依赖缓存即可，无需改官网包或切换更新源。

在 Alienware 原生 Windows x64 上，使用包含 `apps/desktop` 和整个 `protocols` 的独立构建目录。沿用上面的 Windows 工具，另需 Windows SDK 的 x64 MakeAppx。将它放进 PATH，或把当前 PowerShell 的 `$env:MAKEAPPX` 设为其完整路径。在仓库根目录运行下列命令。底层 `task package` 会清空桌面端的 `make` 和 `dist`，先保存此前需要的产物。

```powershell
Push-Location apps/desktop
try {
    node scripts/package-store.cjs
    if ($LASTEXITCODE) { throw 'MSIX build failed' }
    Get-FileHash make/store/*.msix -Algorithm SHA256
    (Get-Item make/store/win-unpacked/Termove.exe).VersionInfo.CompanyName
    ([xml](Get-Content -Raw make/store/win-unpacked/AppxManifest.xml)).Package.Properties.PublisherDisplayName
} finally { Pop-Location }
```

只把 `make/store/Termove-<版本>-x64.msix` 未签名原件留给商店。它不进入官网发布清单、GitHub 附件和自动更新源。版本取自桌面 `package.json`，只接受稳定版。按[微软版本规则](https://learn.microsoft.com/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix)，包身份为 `(主版本+1).次版本.补丁.0`，例如桌面 0.4.1 对应 1.4.1.0，桌面 1.0.0 对应 2.0.0.0。产品显示版本、文件名和后端版本都保持桌面原值。

试装前确认没有同身份包，备份用户数据，复制原件到临时目录。仅对副本使用与清单 Publisher 同名的本机短期代码签名证书，私钥不导出。按[微软测试签名说明](https://learn.microsoft.com/windows/msix/package/signing-package-overview)用 SignTool 签 SHA256，仅在试装机的 LocalMachine TrustedPeople 临时信任这张公钥证书。以交互桌面普通用户执行 `Add-AppxPackage .\trial.msix`。从开始菜单打开 Termove，在「关于」核对更新渠道。分别试开两版，检查 Shell、持久会话、文件和 Git，退出重开。操作步骤见[商店材料](../../docs/microsoft-store/README.md)。

首次启动用新配置保留默认布局进入终端。分别用英文和中文核对欢迎页、右下角 Web 面板与「关于」的商店发布者。面板默认显示随包提供的说明，官网下载和隐私政策链接仍访问线上网站。官网发布者文案单独维护，改名时一并核对两站的简介、常见问题、页脚和隐私说明。

退出 Termove，在没有其他认证测试运行时，以管理员身份在 Windows App Certification Kit 目录运行 `appcert.exe reset`，再运行 `appcert.exe test -appxpackagepath <已签副本绝对路径> -reportoutputpath <报告绝对路径.xml>`。以实际报告为准。结束后仅移除本次试装的包、测试证书及其私钥，结束测试会话，清理本次临时目录，核对原数据。不要将本地签名副本、证书、调试输出或包含本机信息的完整报告放进仓库。

## 验证流程

1. 在 Mac mini 运行 `python3 scripts/local-checks.py`。打开 ARM64 DMG，将应用复制到本地目录，启动后新开终端并运行 `echo Termove-Mac-OK`。在 Alienware 运行 EXE，打开终端并运行 `echo Termove-Windows-OK`，退出再打开。安卓在已有同 ID 旧版的专用模拟器上运行 `adb -s <序列号> install -r <APK路径>`，核对旧文件仍在。Linux 实机试用安排在最后。
2. 在 Mac mini 运行 `python3 scripts/local-release.py verify`。它校验平台、提交、版本、完整文件集合、传输前后的 SHA-256，以及每份更新清单引用的安装包、大小和 SHA-512。
3. 运行 `python3 scripts/local-release.py rehearse`。脚本先读匿名 Latest，使用唯一的 `verify-local-…` 草稿，比较 GitHub 返回的附件名称和 SHA-256，再删除草稿、检查并清除测试标签，复查匿名 Latest 和原附件。异常强制退出时，在同一版本和输出目录运行 `python3 scripts/local-release.py clean-rehearsal`。保留本地记录直到清理完成。若开发期间 HEAD 已前进，给 verify、rehearse、clean-rehearsal 加 `--commit 原打包提交` 可复核旧产物。
4. 用未登录的浏览器打开公开版本页与官网下载入口。可在 Mac mini 运行下面的命令检查三个更新入口。记下演练总耗时、各平台试装和 Actions 用量。GitHub Releases 负责托管，整个过程使用本机计算、磁盘和网络。

```sh
for name in latest-mac.yml latest.yml latest-linux.yml; do
  curl -fsSL -o /dev/null "https://github.com/NanmingTech/Termove-Releases/releases/latest/download/$name" || exit 1
done
```

## 发布硬门禁

以下任一条件不满足时，**一律禁止公开新版本**：

1. **安全与数据保护零阻断**：不得存在未解决的终端输入误执行（弹窗抢焦点失败）、持久会话重连首条命令静默丢失、关闭标签/窗口/退出时未确认即终止运行中前台任务，或未签名 Windows 独立版静默自动安装更新。
2. **本地全端检查全部通过**：在 Mac mini 仓库根目录执行 `python3 scripts/local-checks.py`（可附 `--summary-json` 留档）全部通过；涉及桌面原生或 iOS 时，补齐 Alienware Windows 回归、Linux x86_64 验证与 `apps/ios/README.md` 测试。
3. **未决缺陷核对**：核查 [历史验收不通过与未决问题台账](../../docs/dev/open-defects.md)，确认本期无未关闭的高危回归。
4. **校验值与署名一致**：发布说明（`docs/releases/v<版本>.md`）、GitHub Release 附件与官网下载区（`apps/website/src/downloads.mjs`）提供一致的 SHA-256 校验值；桌面包元数据署名与上游归属符合 `package.json`、`NOTICE` 及 [`appId` 迁移评估](../../docs/appid-migration-assessment.md)。

## 正式发布

1. 由发布者准备审核通过且工作区干净的发行提交，更新 `apps/desktop/package.json` 和锁文件中的版本。安卓版本按安卓计划维护。可公开的双语版本说明可放入 `docs/releases/vX.Y.Z.md`。正式版本号须尚未公开。
2. 在各机器用该提交按上文打包，将四个平台目录汇总到 Mac mini，完成验证流程。正式发布复用刚演练和试装的同一组文件。
3. 经用户决定发布后，在 Mac mini 运行 `python3 scripts/local-release.py publish`。它以 `v<版本>` 在公开仓库创建草稿。逐项核对远端的 SHA-256 后，稳定版设为 Latest，预发布设为 prerelease。若上传中断，用相同提交、相同附件再次执行；已核对的附件跳过，同名未完整附件重传。遇到已公开版本、其他来源的草稿或额外附件会停止。请在同一 Mac mini 上操作同一个版本。
4. 匿名打开版本页，检查各平台安装包和更新清单。官网推荐标签由 `apps/website/src/downloads.mjs` 固定，已有历史路径继续有效。若决定推荐新版本，按官网流程单独更新并部署。[官网部署说明](../website/README.md)

Mac mini 本地检查预留 20–25 分钟。双架构 macOS 打包约 7–12 分钟，安卓两包和源码约 1 分钟。Alienware Windows 打包约 3–10 分钟（完整重装 npm 依赖时更久），覆盖安装、启动和终端试用约 1 分钟。Linux 首次准备依赖和跨架构虚拟机耗时取决于设备。上传按实际带宽估算，例如 3 GB 以 20 Mbit/s 上传约 20 分钟，另留草稿核对与试装时间。

v0.14.17 及更早桌面版的旧更新地址已随主仓库私有化停止提供下载。用户可手动安装下一版一次，后续版本从公开仓库检查更新。[官网](https://termove.nanmingtech.com/#downloads)
