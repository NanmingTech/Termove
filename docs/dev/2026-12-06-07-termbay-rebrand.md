# 统一使用 TermBay 品牌

- 状态：已实现
- 日期：2026-12-06
- 上一份：[品牌提案](2026-12-06-05-brand-name-and-logo.md)
- 涉及：官网、Android、桌面客户端、项目目录和 GitHub 仓库

## 现在的样子

用户已选定 TermBay。官网、安装包和项目入口仍使用以前的名称和图标。

## 要做什么

让用户在下载、安装、打开应用、浏览源码时都能认出 TermBay。官网和各平台使用同一主标。项目根目录和 GitHub 仓库同步改名。

## 不做

本次不发布客户端新版本，不改写 Git 提交历史。

## 怎样算做好

- 官网两个发行渠道的中英文页面、导航图标和项目链接使用新品牌。
- Android 和桌面应用显示 TermBay 名称和主标，覆盖安装能找到原有数据。
- 源码、构建入口和项目文档使用新名，原始授权和验收记录可以追溯。
- 本地目录和 GitHub 仓库可以从新名称访问。

## 实现说明

- 官网、桌面和 Android 共用 [TermBay 矢量主标](../brand/termbay/termbay.svg)。图形取自终端提示符和向上收口的港湾。Android VectorDrawable、Windows ICO、macOS ICNS、Linux PNG 和网页 favicon 均由相同轮廓导出。
- 项目名称、产品文案、源码目录、Go 模块与包名、文档和项目链接已更新。Android Kotlin 命名空间为 `dev.termbay.android`。既有 Android applicationId、启动快捷方式、Keystore 别名、可选软件包清单、桌面数据库/套接字与 RPC 协议名保留兼容。原需求、历史实拍和许可证保留原始记录。
- GitHub 仓库 `wu-zhonghua/TermBay` 改名前后仓库 ID 均为 `1273013761`。本地 origin 和仓库主页已同步。[中文官网](https://termbay.nanmingtech.com/zh) 已启用 HTTPS。两个域名共用既有 Cloudflare Pages 项目，网站代码和 DNS 独立于 Git 推送。
- macOS 上通过桌面 TypeScript、204 项 Vitest 和 Go 后端测试。Android 使用 Gradle Wrapper 离线构建两个 ARM64 调试发行版以及测试 APK，运行单元测试，另通过 5 项可选包运行时测试。官网中英文、国内与国际构建已测试。

- macOS ARM64 的 0.14.17 本地签名应用已安装在 `/Applications/TermBay.app`，签名校验通过。原应用保存在忽略的本地目录 `artifacts/termbay/previous-macos/`。两版 Android 调试包在 `artifacts/termbay/`。覆盖安装保留了先前创建的文件，旧启动入口可进入新 Activity。
- 官网九张产品图片从最终桌面界面及两个 Android 发行版重新拍摄，七项官网测试通过。国际站部署后核对中英文页面及全部公开静态文件。国内版已完成本地构建。
- 工作区根目录已由 `waddle` 原位更名为 `TermBay`。移动前后核对目录 inode、Git HEAD、全部未提交和未跟踪路径。Windows 与 Linux 客户端尚待对应系统实机验收。客户端未发布，代码留待验收后提交。

## 验收记录

待验收。
