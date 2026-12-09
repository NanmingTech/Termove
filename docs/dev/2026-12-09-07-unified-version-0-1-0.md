# 今天的版本统一为 0.1.0，并同步 GitHub 和官网

- 状态：已实现
- 日期：2026-12-09
- 上一份：[2026-12-09-06](2026-12-09-06-web-homepage.md)
- 涉及：Android、桌面端、GitHub 发行与官网

## 现在的样子

桌面及 GitHub 最新版本为 0.14.19，Android 应用内部为 0.8.0，官网推荐仍为 0.14.17。用户确认旧用户均已卸载、尚无网上用户，决定今天这一版本从 0.1.0 开始统一编号。

## 要做什么

- Android 国际版、国内版与各桌面平台均显示 0.1.0，包含今天已完成的修复和官网默认主页。
- Android 内部安装流水号继续增加；对外只显示统一版本号。
- 后续修复递增末位（0.1.1），功能及明显改进递增中位（0.2.0）；稳定后进入 1.0.0。
- 发布 0.1.0 到 GitHub，并同步官网中英文、国内国际页面的下载链接、版本说明与更新说明。
- 用正式安装包在 Windows 和 Mac mini 安装验证，记录完整检查和发布结果。

## 不做

- 不删除历史公开发行包，不清空用户资料。
- 不修改 Android 签名、应用 ID 或恢复旧品牌。

## 怎样算做好

- 四平台安装包及应用显示 0.1.0；两个 APK 的 versionCode 大于之前的 8。
- GitHub Latest 为 v0.1.0，所有附件及更新清单匹配正式构建。
- 官网四页显示同一版本，下载目标全部指向 v0.1.0，历史下载入口保留。
- Windows 和 Mac mini 安装启动、终端、Files、Git/Web 布局及默认主页正常。
- 完整检查通过，版本规则和 GitHub 后同步官网的交付流程有记录。

---

## 实现说明（实现者填写）

- 桌面 package 与锁文件、Android 两个发行渠道的 versionName 均为 0.1.0；Android versionCode 为 9，保留原签名及应用 ID。打包脚本新增实际 APK 版本核对，防止发行标签与应用显示版本再次不一致。
- 官网推荐目录改为 v0.1.0，正文、FAQ 和使用指南引用同一版本目录，并提供本版更新说明链接。保留 v0.14.17 历史下载重定向。新增 `docs/versioning.md` 记录后续编号及 GitHub 发布后同步官网的交付顺序。
- 包含 06 的官网默认主页修改，以及既有 Files / Git / Web 与跨设备会话修复。本次只修改版本与发布信息，没有修改 Android 功能或测试用例。
- Windows 桌面完整测试 40 文件 / 229 用例通过（4.34 秒），TypeScript 通过；官网 30 项测试在 Windows / Mac 通过，中英文、国内国际四页在 1100 / 390 像素宽度预览通过。
- Mac `python3 scripts/local-checks.py` 全部通过，总耗时 17 分 20 秒。共享会话 Go 2 秒；国际版运行时 / 构建 / 单测 / lint / allow / deny 为 20 / 33 / 6 / 30 / 184 / 177 秒；国内版为 8 / 17 / 5 / 19 / 166 / 160 秒；桌面 Vitest 5 秒、TypeScript 9 秒、开发构建 175 秒。06 上一轮出现的 Android 用例失败未重现。日志：`/tmp/termove-v010-checks.log`。
- 正式发行来源为干净提交 `b77a32b36ea57db53b63b87fadaaec6df19539f7`。Windows / Mac / Linux / Android 构建分别耗时 540 / 392 / 230 / 71 秒，汇集后 31 个文件及更新清单全部通过本地校验。Linux 使用 WSL Ubuntu 26.04 原生文件系统中的已提交源码快照，构建后再次核对快照。两个实际 APK 均为 `dev.termove.mobile`、`versionName=0.1.0`、`versionCode=9`，原签名校验通过。
- Windows 使用正式 `Termove-win32-x64-0.1.0.exe` 安装，安装器退出码 0，系统卸载列表显示 Termove 0.1.0；安装后的 EXE、app.asar 和后端文件与正式构建哈希一致。Mac mini 从 ARM64 DMG 安装至 `/Applications/Termove.app`，ad-hoc 签名验证通过。两机均备份资料和旧应用，数据库完整性及原工作区对象保留检查通过，正常资料启动无 Profile migration 错误。Windows 备份位于 `%LOCALAPPDATA%/Termove-upgrade-backup/20261209-182834`，Mac 备份位于仓库 `artifacts/rollback-0.1.0-complete`。
- 两机正式安装版的隔离资料回归通过：新标签左侧 Files、终端命令回显、Files 关闭重开、多面板同列、连续三次开关 Web 后 Git 不移动、拖动右栏以及重启后的宽度保留。Git 右栏从 423 像素拖至 563 像素后重启保持一致。Web 实际加载官网，在 561 像素宽度下无横向溢出。截图和结果存于本机 `artifacts/layout-audit/v010-*`。最终保留正常资料应用运行，关闭测试实例；TermBay 的 Windows 卸载项和 Mac 应用已不存在。
- GitHub 草稿预演通过（389 秒），31 个附件远端 SHA-256 全部匹配，清理草稿及测试标签后原 Latest 不变。首次预演的辅助脚本受新建草稿列表延迟影响，改为使用已核对的草稿 ID 后通过，未改变仓库发布校验。正式发布耗时 502 秒：[Termove v0.1.0](https://github.com/wu-zhonghua/Termove-Releases/releases/tag/v0.1.0) 已设为 Latest；31 个匿名下载链接及三平台 `latest*.yml` 别名、版本与哈希全部核对通过。历史发行保留。
- 官网已部署至 [termove.nanmingtech.com](https://termove.nanmingtech.com/)；本次部署为 [0e001650](https://0e001650.termove-website.pages.dev)。部署前 30 项官网测试通过；`verify-online.py` 确认国际版 19 个文件、国内版 16 个文件逐字节匹配，四页版本和全部下载重定向正确。正式网站四页在 1100 / 390 像素宽度浏览通过；实际点击国际版 APK 下载，192818286 字节文件 SHA-256 与发布清单一致。未提交真实意见反馈邮件。
- 下载报表已能查询到 `v0.1.0/Termove-international-debug.apk` 的官网点击记录；GitHub 下载计数存在汇总延迟，下载成功以实际文件哈希核对为准。
- GitHub Latest 切换并验证完成后，两机临时关闭的自动更新设置已恢复原值，重启正常资料后日志均为 `update-not-available`，没有回到旧版本系列。
- 测试范围：Windows x64、Mac mini ARM64 实际安装与界面验证；Android 使用本地模拟器完整检查并验证正式 APK，未在实体手机安装；Linux 和 Intel Mac 完成打包及文件校验，未做实体机图形界面验证。Windows 未签名、Mac ad-hoc 签名和 Android ARM64 调试包的现状已在官网及发行说明标明。

## 验收记录（验收者填写）

- 待验收。
