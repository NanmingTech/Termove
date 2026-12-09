# 改名之后 GitHub 上安卓检查全部通过

- 状态：已实现
- 日期：2026-12-06
- 上一份：[2026-12-06-08-remove-waddle-name](2026-12-06-08-remove-waddle-name.md)
- 涉及：安卓（GitHub CI）

## 现在的样子

08 把旧名称全部换成了 TermBay，功能在模拟器、macOS 和官网上都验过了。但推到 main 以后（`36e1d84a`），GitHub 上 Android 检查没有全绿：

- 国际版构建失败，在「构建 + 单元测试 + lint」这一步，开始约 4 分钟就退出。上一次提交这一项是通过的。Mac mini 上用干净检出按同样步骤跑是通过的，所以可能只在 GitHub 的 Linux 环境里出现。
- 国际版 allow 组设备测试失败：打开文件查看器的用例超时，界面回到了桌面。上一次提交 `a19fd153` 也是同样失败。
- 国内版构建、国内版两组设备测试、国际版 deny 组设备测试、Desktop checks 都通过。

## 要做什么

让每次推到 main 时，GitHub 上的 Android 检查（两种发行版的构建、四组设备测试）都能通过，这样以后的验收能以 CI 为准。查出国际版构建为什么只在 GitHub 上失败，查出文件查看器用例为什么在国际版 allow 组超时，修好。如果查下来是 App 本身在这种情况下打不开查看器，那就是要修的 bug，不能只改测试。

## 不做

- 不改 08 已经做好的改名结果，不把任何 waddle 名称加回来。
- 不处理桌面文档站构建（从 2026-07 起一直失败，另说）。
- 不发布新版本、不打 tag。

## 怎样算做好

- 推到 main 后，GitHub 上 Android 的两种构建和四组设备测试全部通过，连续两次推送都是全绿。
- 国际版里打开图片、文本等文件的查看器，在模拟器上照常能打开（Youzai_API_35，两种发行版）。
- Desktop checks 照常通过；08 验过的改名结果（仓库里搜 waddle 只剩旧域名跳转）不变。

---

## 实现说明（实现者填写）

### 故障原因与修改

- 每次推送到 `main` 都运行两种构建和四组设备测试，包括只改验收文档的推送。PR 仍按 Android、共享会话组件和工作流的改动路径触发，也可手动运行。
- 国际版在配置 Gradle 插件时，下载 `kotlin-stdlib:2.0.21` 等依赖收到 Maven Central 的 HTTP 429。插件门户也重定向到同一地址，任务在编译前退出。Android CI 的六个任务现在都启用 Gradle 缓存。首次下载插件依赖和应用依赖时，CI 优先从 Google 托管的 Maven Central 镜像读取 Central 上的构件，保留原有仓库和固定版本。[国际版构建日志](https://github.com/wu-zhonghua/TermBay/actions/runs/47661243111/job/146119039822)
- 国际版 allow 组在 `a19fd153` 和 `36e1d84a` 都已显示完整图片，失败点是按系统返回键后等不到原对话的缩略图。查看器是独立对话框，原先宿主 Activity 在对话中打开查看器后会停用自己的返回处理。在旧版上把返回事件交给宿主，可以复现同样的桌面画面。现在查看器打开时，宿主收到返回也会关闭当前文件，保留原对话或终端。设备回归分别覆盖宿主收到返回和真实系统返回键，并检查返回后仍是原会话。[国际版 allow 设备日志](https://github.com/wu-zhonghua/TermBay/actions/runs/47661243111/job/146119040221)

### 怎么试用

- 按[安卓构建说明](../../apps/android/README.md#build)准备对应发行版的运行时，用 Gradle wrapper 构建并安装到 Youzai_API_35。两版都可在终端运行 `printf '# TermBay\n' > preview.md` 再运行 `termbay-open preview.md`，切换「排版」「原文」，按系统返回键回到原终端。也可以在「文件」中点开一张图片，缩放后按系统返回键回到原目录。
- 国际版可在 Codex 对话中点开消息里的本地图片缩略图，看到大图后立即按系统返回键，应回到同一条消息。自动复验无需登录。在 `apps/android` 中执行以下命令，切换发行版时同步更换运行时和 `termbayDistribution`。验证通知选择时使用首次安装的测试环境，将 `allow` 换为 `deny` 可跑拒绝组。

```sh
./gradlew connectedDebugAndroidTest -PtermbayDistribution=international \
  -Pandroid.testInstrumentationRunnerArguments.termbayNotifications=allow \
  -Pandroid.testInstrumentationRunnerArguments.class=dev.termbay.android.FileViewingIntegrationTest
```

### 本地验证与待验收项

- macOS ARM64、JDK 17：两种发行版的 `assembleDebug`、`assembleDebugAndroidTest`、`testDebugUnitTest`、`lintDebug` 均通过。启用工作流的镜像配置构建通过，运行时工具的 9 项 Python 测试通过。
- Youzai_API_35（Android 15、ARM64）：两版均在首次安装状态分别选择允许和拒绝通知，四组返回的权限选择均与预期一致。每组发现 80 项：国际版两组各通过 67 项、条件跳过 13 项，国内版两组各通过 63 项、条件跳过 17 项，全部零失败。两版均验证了图片、PDF 和 Markdown/HTML 查看器，以及返回后的原终端。宿主返回的回归在修复前复现回桌面，在修复后通过。
- 在国际版允许通知的状态下，另将原失败用例连续运行 5 次，均能从 Codex 对话打开图片，按系统返回键回到同一条消息，并在 Activity 重建后继续原对话。
- Desktop checks 的共享 Go 模块测试、桌面前端 204 项测试、TypeScript 检查和开发构建在 macOS 上通过。复查历史需求以外的旧名命中均用于官网旧域名跳转或其验证。
- GitHub 的 Ubuntu 构建、x86_64 模拟器四组测试及 Desktop checks 的新结果，需在验收者连续两次推送到 `main` 后核对。

## 验收记录（验收者填写）

- <逐条写：做到 / 没做到 / 需要用户在手机或某台电脑上看，附看到的情况>
- CI：<Android、Desktop checks 的结果>
- 结论：
