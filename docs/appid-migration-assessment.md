# `appId` 变更兼容性与迁移评估（`dev.commandline.termove`）

## 当前状态

- `apps/desktop/package.json` 的 `author` 已更正为 `Nanming Tech <hello@nanmingtech.com>`，同时在 `contributors` 与 `apps/desktop/NOTICE` 中完整保留上游 Wave Terminal（`Command Line Inc`）的 Apache-2.0 版权署名与来源。
- `apps/desktop/electron-builder.config.cjs` 的 `linux.maintainer` 同步设为 `Nanming Tech <hello@nanmingtech.com>`，避免 Linux FPM 目标（DEB/RPM/Pacman）打包失败；Microsoft Store 打包覆盖逻辑（`RENDERER_VITE_STORE_PUBLISHER`）保持不变。
- `apps/desktop/package.json` 的 `build.appId` 目前**有意维持** `dev.commandline.termove`。

## 为什么不在 0.4.x 小版本直接修改 `appId`

直接把 `build.appId` 改为 `com.nanmingtech.termove` 会影响已安装桌面用户的系统级标识与凭据访问，属于破坏性迁移：

1. **macOS 钥匙串（Keychain）与 `safeStorage`**：Electron `safeStorage` 及应用签名标识关联 `CFBundleIdentifier`（由 `appId` 派生）。直接改 ID 会导致升级后无法静默解密既有 `secrets.enc` 中保存的 API Key 与中继凭据，且 macOS 权限授权（本地网络、文件访问等）需重新授权。
2. **Windows 桌面版（NSIS / MSI）**：`appId` 参与 NSIS 安装器注册表键、开始菜单快捷方式 `AppUserModelId` 与通知归属。变更后覆盖安装可能出现双快捷方式、双卸载条目或旧通知/任务栏固定失效。（注：Microsoft Store 版使用独立的 MSIX 包身份 `NanmingTech.Termove` 与独立配置目录 `%USERPROFILE%\.termove-store`，不受此字段影响。）
3. **Linux 桌面集成与密钥环**：`.desktop` 文件名、WMClass、D-Bus/通知标识及部分桌面密钥环条目与 `appId` 或包元数据绑定，直接改名会导致桌面快捷方式与密钥环迁移断裂。

## 后续迁移方案（计划用于大版本或显式迁移周期）

1. **前置准备**：实现凭据与配置的显式导出/迁移提示，在检测到旧 `appId` 配置目录或密钥环时，提供可读迁移引导，确保不丢历史会话、SSH 配置与已存密钥。
2. **分平台验证**：
   - macOS：验证签名与公证配置、钥匙串重新授权及旧 `.app` 替换升级路径。
   - Windows：在 NSIS/MSI 中配置旧安装器检测与清理迁移，防止产生重复入口。
   - Linux：确保 DEB/RPM/AppImage 升级替换旧 `.desktop` 条目并保留 `~/.config` / `~/.local/share` 数据路径。
3. **发布公告**：在迁移版发布说明中提前告知用户备份凭据并在升级后完成一次密钥环重新解锁。
