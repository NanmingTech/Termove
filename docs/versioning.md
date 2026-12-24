# Termove 版本与发布约定

从 2026-12-09 的 0.1.0 开始，Windows、macOS、Linux、Android使用同一个对外版本号。历史发行保留，0.1.0 包含当天最新代码和修复。

## 版本体系更替说明（`0.14.19 → 0.1.0`）

2026-12-09 上午（UTC 09:28）发布 `v0.14.19` 时沿用了上游 Wave Terminal 的 `0.14.x` 编号；同日（UTC 10:50）正式切换为 Termove 独立的跨端统一版本序列 `v0.1.0`（及后续 `0.2.0`、`0.3.0`、`0.4.x`）。因此 **`0.1.0` 及以上的 `0.4.x` 版本晚于并包含 `0.14.19` 的全部修复**。

- **旧版自动更新限制**：`0.14.17–0.14.19` 的桌面自动更新器按 SemVer 数字大小比较，会误判 `0.14.x > 0.4.x` 而停留在旧版。
- **旧版用户一次性升级步骤**：退出正在运行的 Termove，前往 [GitHub Releases](https://github.com/NanmingTech/Termove-Releases/releases/latest) 或[官网下载区](https://termove.nanmingtech.com/zh#downloads)下载最新安装包并核对 SHA-256，执行一次手动覆盖安装即可进入 `0.4.x` 更新线（用户配置与连接数据会保留）。
- **外部发布页标注说明**：对历史 `v0.14.17–v0.14.19` 远端 GitHub Release 页面追加归档/过时提示属于远端仓库维护操作，本地代码修改不改动历史已发布附件 URL（确保旧链接不 404）。

| 改动 | 示例 |
|---|---|
| 修复问题、小幅调整 | 0.1.0 → 0.1.1 → 0.1.2 |
| 新功能、明显体验改进 | 0.1.x → 0.2.0 → 0.3.0 |
| 核心功能、安装升级和跨设备体验稳定 | 1.0.0 |

Android 的 `versionName` 是用户看到的统一版本号；`versionCode` 是系统判断安装包新旧的整数流水号。0.1.0 首批内部编号从 8 增至 9；2026-12-09 按发布者决定迁移 GitHub 后同版本重打包，内部编号继续增至 10。后续正式 Android 更新继续递增，不随显示版本重置。

0.4.1 之后只发布一个 Android ARM64 安装包 `Termove-Android-arm64.apk`，内置 Codex。应用名称和版本号不附加地区名。旧版两种 APK 和对应源码保留原地址。

发布前核对 `apps/desktop/package.json` 与锁文件、`apps/android/app/build.gradle.kts`、`apps/website/src/downloads.mjs`，以及 `docs/releases/v<版本>.md`；同步更新或发布 iOS 时一并核对 `apps/ios/Info.plist`（`CFBundleShortVersionString`）与 `apps/ios/package.json`。官网正文和 FAQ 引用下载目录中的版本，避免重复维护。

交付顺序：本地完整检查与打包 → 两台电脑试装 → GitHub 草稿演练与附件校验 → 公开 GitHub Release → 同步部署官网 → 核对四页版本和每个下载目标。官网同步完成后，才算这一版交付完成。详细命令见[本地发布手册](../apps/desktop/RELEASES.md)和[官网部署说明](../apps/website/README.md)。
