# Termove 版本与发布约定

从 2026-12-09 的 0.1.0 开始，Windows、macOS、Linux、Android使用同一个对外版本号。历史发行保留，0.1.0 包含当天最新代码和修复。

| 改动 | 示例 |
|---|---|
| 修复问题、小幅调整 | 0.1.0 → 0.1.1 → 0.1.2 |
| 新功能、明显体验改进 | 0.1.x → 0.2.0 → 0.3.0 |
| 核心功能、安装升级和跨设备体验稳定 | 1.0.0 |

Android 的 `versionName` 是用户看到的统一版本号；`versionCode` 是系统判断安装包新旧的整数流水号。0.1.0 首批内部编号从 8 增至 9；2026-12-09 按发布者决定迁移 GitHub 后同版本重打包，内部编号继续增至 10。后续正式 Android 更新继续递增，不随显示版本重置。

0.4.1 之后只发布一个 Android ARM64 安装包 `Termove-Android-arm64.apk`，内置 Codex。应用名称和版本号不附加地区名。旧版两种 APK 和对应源码保留原地址。

发布前核对 `apps/desktop/package.json` 与锁文件、`apps/android/app/build.gradle.kts`、`apps/website/src/downloads.mjs`，以及 `docs/releases/v<版本>.md`；同步更新或发布 iOS 时一并核对 `apps/ios/Info.plist`（`CFBundleShortVersionString`）与 `apps/ios/package.json`。官网正文和 FAQ 引用下载目录中的版本，避免重复维护。

交付顺序：本地完整检查与打包 → 两台电脑试装 → GitHub 草稿演练与附件校验 → 公开 GitHub Release → 同步部署官网 → 核对四页版本和每个下载目标。官网同步完成后，才算这一版交付完成。详细命令见[本地发布手册](../apps/desktop/RELEASES.md)和[官网部署说明](../apps/website/README.md)。
