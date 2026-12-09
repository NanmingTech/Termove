# 网页默认打开 Termove 官网

- 状态：已实现
- 日期：2026-12-09
- 上一份：[2026-12-09-04](2026-12-09-04-default-files-and-panel-close.md)
- 涉及：桌面端网页默认主页

## 现在的样子

网页面板默认打开 GitHub，用户希望默认展示 Termove 自己的主页。

## 要做什么

- 新网页默认打开 `https://termove.nanmingtech.com/`。
- 未单独指定主页的网页面板，点击主页按钮进入同一官网地址。
- Windows 本机和 Mac mini 已安装应用的默认主页同步生效。

## 不做

- 不改搜索引擎，不覆盖已有面板浏览地址及单独设置的主页。
- 不增加新版本发布流程。

## 怎样算做好

- 默认配置与现有网页测试一致使用 Termove 官网。
- 两台机器中新打开网页能加载官网，主页按钮指向官网。
- 用户自定义的面板主页仍优先于全局默认值。

---

## 实现说明（实现者填写）

- 将内置 `web:defaulturl` 改为 `https://termove.nanmingtech.com/`，更新现有默认主页测试；网页模型原有的面板独立主页优先级、恢复浏览地址和搜索引擎行为保持不变。
- 通过已安装应用的 `setconfig` 接口同步 Windows / Mac mini 正常用户的主页设置，无需重新安装。两端都从原来的 `https://github.com` 变为官网，应用立即读回新设置。
- 两端实际新开网页及从空白页点击主页按钮均加载官网，读取页面标题为 `Termove cross-device AI terminal · International edition`。直接检查网页内容层截图，窄面板宽 705 / 745 像素时标题、导航和下载按钮排版正常。
- Windows 现有网页测试 4 项通过（先确认旧默认值导致目标用例失败，再修改配置验证通过），TypeScript 通过。
- Mac 执行 `python3 scripts/local-checks.py`，总耗时 15 分 47 秒，退出码 1。桌面 40 个测试文件 / 229 项用例通过（5 秒），TypeScript 通过（8 秒），开发构建通过（119 秒），共享会话 Go 通过（2 秒）。国际版运行时 / 构建 / 单测 / lint / allow / deny 全部通过（20 / 22 / 5 / 20 / 177 / 177 秒）；国内版运行时 / 构建 / 单测 / lint / deny 通过（8 / 16 / 4 / 17 / 155 秒），allow 失败（168 秒）。
- 上一轮国内版 allow 唯一失败为 `CommandSuggestionIntegrationTest.pythonDraftCanBeConfirmedAfterEditorScrollsOffscreen` 的 `java.lang.AssertionError`。当时保留失败记录及「待实现」状态，没有修改 Android 功能。该轮日志在 Mac `/tmp/termove-homepage-checks.log`。
- 随 07 统一版本后重新运行完整检查，全部通过，17 分 20 秒；Android 四组设备测试通过，桌面 229 用例、TypeScript 和开发构建通过，详见 07 实现说明及 Mac `/tmp/termove-v010-checks.log`。没有修改该 Android 用例或降低检查要求。
- 试用：点右侧 Web 新开网页，或在未设置独立主页的网页中点小房子按钮。已有网页的浏览位置继续保留；全局默认值可在设置中修改。
- 本项随后纳入用户明确决定的 [0.1.0 统一发布](2026-12-09-07-unified-version-0-1-0.md)，保留原需求范围及独立验收记录。

## 验收记录（验收者填写）

- 待验收。
