import { tag } from './downloads.mjs';

// Keep every English/Chinese pair together. Product claims come from the task
// and the runtime checks recorded in README.md, not upstream marketing.
// Remember: domestic build excludes overseas service names across all copy keys
// rendered in domestic mode; keep overseas tool references in `*International` keys!
export const copy = {
  privacy: { en: 'Privacy policy', zh: '隐私政策' },
  privacyEyebrow: { en: 'TRANSPARENCY & DATA', zh: '数据与隐私透明' },
  privacyIntro: {
    en: 'The local terminal needs no account. Wanying Zhang publishes the Microsoft Store edition as an individual developer. Use the feedback form below to ask about access or deletion. Never include passwords, keys or private output.',
    zh: '使用本机终端无需注册。Microsoft Store 版由个人开发者 Wanying Zhang 发布。如需查询或删除数据，请通过下方反馈表单联系，切勿附上密码、密钥或私人输出。',
  },
  privacyLocalTitle: { en: 'Desktop history and files', zh: '桌面端记录与文件' },
  privacyLocal: {
    en: 'To reopen work, Termove can keep tabs, paths, terminal output and AI chats in your local profile. Review them in the corresponding panels. Find the profile in Diagnostics and local data. The Store edition uses %USERPROFILE%\\.termove-store. Your shell can also save command history. Account permissions protect these files. They may contain readable secrets. Lock your account and use disk encryption. To clear a profile, quit the app, back up what you need and remove only that profile. Clear shell history separately.',
    zh: '为方便继续工作，Termove 可在本机用户目录中保存标签、路径、终端输出和 AI 对话。可在相应面板回看，在「诊断与本地数据」查看位置。商店版使用 %USERPROFILE%\\.termove-store。Shell 还可能单独记录命令。这些文件依靠账号权限保护，可能含有明文机密。请锁定账号并开启磁盘加密。清理前退出应用、备份所需资料，只删除对应的应用数据。Shell 历史需另行清理。',
  },
  privacySecretsTitle: { en: 'Saved credentials', zh: '保存的凭据' },
  privacySecrets: {
    en: 'Desktop Secrets stores saved API keys and relay credentials in secrets.enc using Electron safeStorage. Protection depends on Windows DPAPI, macOS Keychain or the Linux keyring. Other programs running as you may have access. Without a Linux keyring the basic_text fallback offers no meaningful protection. Avoid saving secrets there or in plain text settings. Review and delete entries under Settings → Secrets. Manage SSH keys and external tool logins separately. Revoke compromised keys at their source.',
    zh: '桌面端「凭据」通过 Electron safeStorage 将保存的 API 密钥和中继凭据写入 secrets.enc。保护依赖 Windows DPAPI、macOS 钥匙串或 Linux 密钥环。同一账号下的其他程序可能有权读取。Linux 缺少密钥环时，basic_text 回退方式无法有效保护凭据，请勿保存，也不要写进明文配置。在「设置 → 凭据」查看和删除条目。SSH 密钥和外部工具登录需分别管理，泄露后请在签发处撤销。',
  },
  privacyAiTitle: { en: 'When you ask AI', zh: '使用 AI 时' },
  privacyAi: {
    en: 'The model or tool you choose can receive prompts, conversation context, attachments, terminal output, paths, code and results of authorized tools to answer you. Remote providers also receive authentication data and apply their own retention rules. Verify the endpoint, use HTTPS for remote models and review context and permissions before sending. Cancel the task, sign out or remove the key to stop future use. Ask the provider to delete copies already sent.',
    zh: '为回答问题，你选择的模型或工具可能收到提示词、对话上下文、附件、终端输出、路径、代码和获准调用的工具结果。远程服务商还会收到认证信息，按其规则保留数据。发送前核对接收地址、上下文和权限，远程模型请用 HTTPS。取消任务、退出登录或移除密钥可停止后续使用。已发送的副本需联系服务商删除。',
  },
  privacySshTitle: { en: 'SSH and file transfers', zh: 'SSH 与文件传输' },
  privacySsh: {
    en: 'When you connect, the selected host receives your username and authentication exchange, then your commands, input, paths and files you choose to transfer. SSH and SFTP encrypt traffic. Verify host fingerprints, including any jump host. The host can log activity. Check saved connections, disconnect and remove unused entries. Revoke access on the server. Disconnecting leaves persistent tasks running. End them on the host to stop them.',
    zh: '连接时，所选主机接收用户名和认证信息，随后接收命令、输入、路径及你选择传输的文件。SSH 和 SFTP 加密传输，请核对主机及跳板机指纹。主机可能记录活动。可查看已保存的连接，断开并移除不用的条目，在服务器上撤销权限。断开后持久任务仍会运行，要停止请在主机上结束任务。',
  },
  privacyRelayTitle: { en: 'Personal relay and shared sessions', zh: '个人中继与共享会话' },
  privacyRelay: {
    en: 'A paired device presents a credential to your relay. To preview or control the host it can exchange session details, screen output, input, file contents and Git changes. Verify the HTTPS address. TLS protects traffic to the endpoint. A proxy terminating TLS can read it. Each device credential grants access to the host account. Use only trusted devices and relays. Approved guests can see shared output and controllers can run commands. On the host, open Sessions → Manage relay devices to review or revoke a device. Revoke guest invitations separately. Deleting local credentials alone leaves other copies valid.',
    zh: '配对设备向你指定的中继出示凭据，预览或接管主机时可交换会话信息、屏幕输出、输入、文件内容和 Git 变更。请核对 HTTPS 地址。TLS 保护到接收端的传输，终止 TLS 的代理可读取内容。设备凭据授予主机账号权限，请只用可信的设备和中继。获准访客能看到共享输出，控制者能运行命令。在主机「会话 → 管理中继设备」核对或撤销设备，访客邀请需另行撤销。仅删除本地凭据不会使其他副本失效。',
  },
  privacyFirstOpenTitle: { en: 'First-open counter', zh: '首次打开计数' },
  privacyUsageTitle: { en: 'Opt-in usage totals', zh: '自愿加入使用统计' },
  privacySiteTitle: { en: 'Website & feedback', zh: '官网统计与反馈' },
  privacyFirstOpen: {
    en: 'Usage statistics are off by default for new Microsoft Store profiles. The same default applies to new Windows, macOS and Linux profiles in builds with this change. Older downloads may have this option preselected. Only if enabled at setup does desktop send a first-open count. Android counts first use independently. Since 0.1.1 the counter sends platform, version and edition to the Termove website over HTTPS. We use Cloudflare to count first opens by day. Network providers process IP addresses for delivery. The counter stores no IP address, account, device ID or terminal content.',
    zh: 'Microsoft Store 版新配置默认不勾选使用统计。采用此设置的 Windows、macOS 和 Linux 版本一致，旧安装包可能已预选。桌面端只有在首次设置时开启才上报首次打开，安卓独立计数。从 0.1.1 起，计数请求通过 HTTPS 向 Termove 官网发送平台、版本和发行版。官网通过 Cloudflare 按日统计首次打开次数。网络服务商为传输请求会处理 IP 地址。计数记录不保存 IP 地址、账号、设备标识或终端内容。',
  },
  privacyUsage: {
    en: 'If you opt in, the publisher receives daily foreground, active and AI time, feature and command counts, platform, version, edition and a random ID per installation or profile over HTTPS via the website and Cloudflare Analytics Engine. These totals help us understand usage and exclude commands, paths, host addresses and conversations. Check telemetry:enabled in desktop settings.json and set it to false to stop. On Android use Settings. Turning it off clears pending usage and the local ID. Previously delivered reports and local diagnostic records may remain.',
    zh: '开启后，应用通过 HTTPS 上报，发布者通过官网和 Cloudflare Analytics Engine 接收按日汇总的前台、活跃及 AI 时长、功能及命令次数、平台、版本、发行版和每次安装或每份配置的随机编号，用于了解使用情况。汇总不含命令正文、路径、主机地址和对话。在桌面端 settings.json 查看 telemetry:enabled，设为 false 即可关闭。安卓在设置中操作。关闭后会清除待发送的使用统计和本地编号，已送达的报告和本机诊断记录可能仍会保留。',
  },
  sourceCode: { en: 'Source code', zh: '源代码' },
  skip: { en: 'Skip to content', zh: '跳到正文' },
  navigation: { en: 'Main navigation', zh: '主导航' },
  navSessions: { en: 'Cross-device', zh: '跨设备' },
  navDesktop: { en: 'Desktop', zh: '桌面端' },
  navPhone: { en: 'Android', zh: '安卓端' },
  navDownloads: { en: 'Downloads', zh: '下载' },
  navFaq: { en: 'FAQ', zh: '问答' },
  headerDownload: { en: 'Download', zh: '立即下载' },
  language: { en: 'Language', zh: '语言' },

  heroBadge: { en: `${tag} Stable Release`, zh: `${tag} 正式版` },
  hero: { en: 'Start on your computer. Continue on your phone.', zh: '电脑开任务，手机接着用。' },
  platforms: { en: 'macOS · Windows · Linux · Android', zh: 'macOS · Windows · Linux · 安卓' },
  downloadAction: { en: `Download ${tag}`, zh: `下载 ${tag}` },
  handoffAction: { en: 'How session handoff works', zh: '了解跨设备接管' },

  pillar1Title: { en: 'Self-hosted SSH sessions', zh: '自有主机会话' },
  pillar1Body: { en: 'Tasks run on your own Mac, Windows or Linux host over SSH or Personal Relay. No Termove cloud or sign-up.', zh: '会话运行在你自己的 Mac、Windows 或 Linux 主机，经 SSH 或个人中继直连，无云端中转、免注册。' },
  pillar2Title: { en: 'Native Android terminal', zh: '安卓原生本地终端' },
  pillar2Body: { en: 'Real local PTY, Bash, Python, pip and pkg right on your phone—even offline.', zh: '手机本机自带完整 PTY、Bash、Python、pip 与 pkg，离线也能独立工作。' },
  pillar3Title: { en: 'Your own AI & models', zh: '自带模型与密钥' },
  pillar3Body: { en: 'Use your own API keys or local endpoints. Review commands before execution.', zh: '接入你自己的模型 API Key 或本地服务，生成命令先审阅确认再执行。' },
  pillar4Title: { en: 'Cross-device files & Git', zh: '跨设备文件与 Git' },
  pillar4Body: {
    en: 'Browse macOS, Windows drives and Linux files, upload phone screenshots, insert paths for terminal AI, and run graphical Git.',
    zh: '跨端浏览 Mac、Windows 盘符与 Linux 文件，手机传图一键把远端路径插给终端 AI，并支持图形化 Git。',
  },

  heroDesktopWindow: { en: 'termove — macOS workspace', zh: 'termove — macOS 工作区' },
  heroPhoneWindow: { en: 'termove — Android ~/demo', zh: 'termove — 安卓 ~/demo' },
  heroDesktopCaption: { en: 'Desktop · macOS', zh: '桌面端 · macOS' },
  heroPhoneCaption: { en: 'Android · Local Bash', zh: '安卓端 · 本地 Bash' },
  heroScreensCaption: { en: 'Actual running apps · Desktop (English UI) and Android (Chinese UI) · Click either screen for full resolution', zh: '真实运行实拍 · 桌面英文界面与安卓中文界面 · 点击任意画面可查看原图' },

  sessionsEyebrow: { en: 'PERSISTENT SESSION HANDOFF', zh: '跨设备持久会话' },
  stepLabel1: { en: 'STEP 01', zh: '步骤 01' },
  stepLabel2: { en: 'STEP 02', zh: '步骤 02' },
  stepLabel3: { en: 'STEP 03', zh: '步骤 03' },
  boundaryLabel: { en: 'Architecture & scope', zh: '运行边界与说明' },

  featuresEyebrow: { en: 'NATIVE WORKFLOWS', zh: '双端原生工作流' },
  features: { en: 'Purpose-built for desktop and mobile screens.', zh: '针对桌面大屏与移动触屏，各自深度打磨。' },
  featuresIntro: {
    en: 'A desktop workspace needs multi-pane density and remote file editing; a phone needs instant modifier keys, local Bash and safe AI command review.',
    zh: '桌面端注重多区块排布、远程文件与终端上下文联动；手机端注重顺手的快捷键栏、本地 Bash 环境与安全的命令确认。',
  },
  explorePlatforms: { en: 'Explore by platform', zh: '按平台查看功能' },
  desktopFeatures: { en: 'On your computer', zh: '在电脑上' },
  desktopPlatforms: { en: 'macOS · Windows · Linux', zh: 'macOS · Windows · Linux' },
  phoneFeatures: { en: 'On your phone', zh: '在手机上' },
  phonePlatform: { en: 'Android 8.0+ · ARM64', zh: '安卓 8.0+ · ARM64' },

  desktopAlt: { en: 'Termove running on macOS, with a local terminal and a Markdown preview arranged in blocks.', zh: 'macOS 上实际运行的 Termove：本地终端与 Markdown 预览排布在不同区块中。' },
  desktopCaption: { en: 'Desktop · Actual macOS app screenshot (English UI)', zh: '桌面端 · macOS App 实际截图（英文界面）' },
  desktopAiTag: { en: 'TERMINAL-AWARE AI', zh: '终端上下文 AI' },
  desktopAiTitle: { en: 'An assistant that can read your terminal.', zh: '能读懂终端输出的 AI 助手。' },
  desktopAiBody: { en: 'Bring terminal output into the AI panel to ask about your work. Switch between model providers, a local model, or your own compatible endpoint.', zh: '把终端输出带入右侧 AI 面板，围绕当前任务提问排障。可切换不同模型服务，也可接入本地模型或自定义兼容地址。' },
  desktopAiDomestic: { en: 'Bring terminal output into the AI panel to ask about your work. Configure domestic models, local models, or your own compatible endpoint.', zh: '把终端输出带入右侧 AI 面板，围绕当前任务提问排障。可配置国内模型、本地模型或自定义兼容地址。' },
  desktopAiAlt: { en: 'The desktop AI panel alongside a terminal, with a local model configuration selected.', zh: '桌面 AI 面板与终端并排，选中本地模型配置。' },
  desktopAiCaption: { en: 'Desktop AI · Actual macOS screenshot · Local test configuration', zh: '桌面 AI · macOS 实际截图 · 本地测试配置' },

  sshTag: { en: 'SSH & TAKEOVER', zh: 'SSH 与会话接续' },
  sshTitle: { en: 'Reconnect to the session you left.', zh: '重新连上，继续原来的会话。' },
  sshBody: { en: 'Open Cross-device sessions on desktop or Remote connections on Android. Select a saved SSH host to resume a running shell, connect through a Mac jump host, or take over a persistent session running on your Mac, Windows or Linux host.', zh: '在桌面打开 Cross-device sessions，或在安卓打开「远程连接」。选择已保存的 SSH 主机即可接着操作运行中的 Shell；也支持经 Mac 跳板连接服务器，或直接接管 Mac、Windows 与 Linux 主机上的持久会话。' },
  sshCaption: { en: 'Desktop command example · demo-host is a fictional SSH host', zh: '桌面命令示例 · demo-host 为虚构 SSH 主机' },

  filesTag: { en: 'CROSS-DEVICE FILES & GIT', zh: '跨设备文件与图形化 Git' },
  filesTitle: { en: 'Browse, preview, transfer and edit remote files.', zh: '跨设备浏览、预览、互传与编辑远程文件。' },
  filesBody: {
    en: 'Open files directly over SSH or Personal Relay—including native Windows hosts and C:/D: drive switching from macOS, Linux, Android, or iPhone and iPad. On desktop and Android, preview code, Markdown and images without taking over terminal control, edit text with concurrent-change conflict protection, upload screenshots from your phone and insert the remote path straight into the terminal for terminal AI to inspect, or download build outputs locally. The development version also includes graphical Git on desktop and Android: review diffs, stage files, commit, and publish or sync with GitHub, with new repositories private by default. On iPhone and iPad over Personal Relay, file browsing, previews and Git diffs are read-only.',
    zh: '通过 SSH 或个人中继直接打开远端主机文件——包括在 Mac、Linux、安卓以及 iPhone 和 iPad 上直接浏览原生 Windows 主机并切换 C: / D: 盘符。在桌面端和安卓端，无需抢占终端控制权即可在线预览代码、Markdown 与图片，支持外部并发修改冲突保护的轻量文本编辑，可从手机相册上传报错截图并一键把远端路径插入当前终端交给终端 AI 查看，或将构建产物下载到本机；开发版同时在桌面和安卓提供图形化 Git：可查看差异、暂存和提交，再将分支发布或同步到 GitHub，新建仓库默认私有。在 iPhone 和 iPad 上通过个人中继查看文件和 Git 差异目前为只读模式。',
  },
  layoutTitle: { en: 'Make room for the way you work.', zh: '按你的工作方式自由排布。' },
  layoutBody: { en: 'Drag terminal, editor and browser blocks into place. Resize them, split the workspace, or bring one block into focus.', zh: '自由拖拽终端、编辑器和网页区块，调整分屏比例，或一键聚焦当前正在处理的窗口。' },

  heroAlt: { en: 'Termove Android terminal showing a local Bash session in ~/demo and the keyboard shortcut bar.', zh: 'Termove 安卓终端：~/demo 中的本地 Bash 会话和底部快捷键栏。' },
  heroCaption: { en: 'Android · Local Bash · Actual app screenshot (Chinese UI)', zh: '安卓 · 本地 Bash · App 实际截图（中文界面）' },

  terminalTag: { en: 'LOCAL BASH & SHORTCUTS', zh: '本地环境与快捷键' },
  terminalTitle: { en: 'A real terminal, wherever you are.', zh: '随身带着真正的本地终端。' },
  terminalBody: { en: 'Run interactive programs in local Bash. Keep multiple sessions open, browse your files, and open a terminal in the folder you are working in.', zh: '在手机本地 Bash 中运行交互程序。支持多会话并存、内置 Python 与 pkg 工具包，在浏览的任意文件夹中直接打开终端。' },
  terminalLocal: { en: 'Local Bash, Python and multiple sessions', zh: '本地 Bash、Python 与多会话切换' },
  terminalFiles: {
    en: 'Local & remote host files—upload screenshots and insert paths into the terminal',
    zh: '本机与远程主机文件直达，手机传图一键插入远端路径到终端',
  },
  terminalKeys: { en: 'Ctrl, Esc, Tab and arrow keys within reach', zh: 'Ctrl、Esc、Tab 与方向键触手可及' },
  terminalCaption: { en: 'Example commands · Run in the current folder', zh: '命令示例 · 在当前目录直接运行' },

  aiTag: { en: 'SAFE COMMAND REVIEW', zh: '命令生成与确认' },
  aiTitle: { en: 'Describe a task. Review the command.', zh: '说出任务，确认后再执行。' },
  aiBody: { en: 'Ask AI to write a command or help explain an error. Review and edit the suggestion, then confirm before it runs in your terminal.', zh: '让 AI 写命令或排查报错。先查看并可自由修改生成的命令，手动确认后才会在当前终端执行。' },
  aiProviders: { en: 'Supports DeepSeek, Qwen, Kimi and Zhipu.', zh: '内置支持 DeepSeek、通义千问、Kimi、智谱。' },
  aiProvidersInternational: { en: 'Also supports custom OpenAI-compatible services.', zh: '同时支持自定义 OpenAI 兼容接口服务。' },
  aiAlt: { en: 'The app’s command-generation sheet, with a model selector and task input.', zh: 'App 的生成命令面板，包含模型选择和任务输入。' },
  aiAltDomestic: { en: 'The Android app asking to configure an AI model before generating commands or explaining errors.', zh: '安卓 App 提示：生成命令或解释报错前，先配置 AI 模型。' },
  aiCaption: { en: 'Built-in AI · Actual app screenshot (Chinese UI)', zh: '内置 AI · App 实际截图（中文界面）' },

  bundledTag: { en: 'BUNDLED CLI AGENT', zh: '内置命令行助手' },
  bundledTitle: { en: 'Codex comes with the app.', zh: '安装包开箱自带 Codex。' },
  bundledBody: { en: 'Type codex in a terminal to get started. Choose the chat interface or the original terminal interface, in your current working directory.', zh: '在终端里敲 codex 即可启动。可在当前工作目录中选择原生对话界面或原版终端界面，支持恢复本机历史会话。' },
  bundledFuture: { en: 'Claude Code and Antigravity are planned for later. They are not included yet.', zh: 'Claude Code、Antigravity 已列入后续计划，目前还没有包含。' },
  bundledCaption: { en: 'Launch command · Included on Android', zh: '启动命令 · 安卓安装包内置' },

  accountsTag: { en: 'UNIFIED CREDENTIALS', zh: '统一凭据管理' },
  accountsTitle: { en: 'One place for your accounts.', zh: '账号与密钥，集中管理。' },
  accountsBody: { en: 'Manage sign-ins and model API keys from Accounts. See each service’s status and open its configuration from the same page.', zh: '在「账号」页统一管理登录状态与各家模型 API Key，凭据由系统安全存储加密保护。' },
  accountsBodyDomestic: { en: 'Open Accounts from Settings to manage your domestic model API keys. Check each model’s status and configuration in one place.', zh: '从「设置」进入「账号」，集中管理各家国内模型的 API Key，状态与配置一目了然。' },
  accountsAlt: { en: 'The Accounts page lists tool sign-in and model configuration, with no credentials displayed.', zh: '账号页逐项显示工具登录和模型配置，不展示凭据。' },
  accountsAltDomestic: { en: 'The Android Settings page with the Accounts entry and the built-in AI model configuration entry.', zh: '安卓设置页中的「账号」入口和内置 AI 模型配置入口。' },
  accountsCaption: { en: 'Accounts · Actual app screenshot (Chinese UI)', zh: '账号 · App 实际截图（中文界面）' },
  accountsCaptionDomestic: { en: 'Settings → Accounts · Actual app screenshot (Chinese UI)', zh: '设置 → 账号 · App 实际截图（中文界面）' },

  foldTag: { en: 'ADAPTIVE WIDE LAYOUT', zh: '大屏与折叠屏适配' },
  foldTitle: { en: 'Unfold. Keep the workspace in view.', zh: '展开屏幕，工作区尽收眼底。' },
  foldBody: { en: 'On a wide screen, navigation stays on the left. Your files, sessions and settings stay close while you work in the terminal.', zh: '在折叠屏展开或宽屏设备上，导航栏常驻左侧。处理终端任务时，文件、多会话与设置始终触手可及。' },
  foldAlt: { en: 'Termove on an unfolded screen, with persistent navigation on the left and a local terminal on the right.', zh: '展开屏幕上的 Termove：左侧常驻导航，右侧为本地终端。' },
  foldCaption: { en: 'Unfolded layout · Actual app screenshot (Chinese UI)', zh: '展开布局 · App 实际截图（中文界面）' },

  downloadsEyebrow: { en: 'GET TERMOVE', zh: '获取安装包' },
  downloads: { en: 'Downloads', zh: '下载 Termove' },
  downloadNotice: {
    en: `Termove ${tag} unified stable release for desktop and Android. Free to use, no account required.`,
    zh: `Termove ${tag} 桌面端与安卓统一正式版本。免费下载使用，无需注册账号。`,
  },
  downloadMetaShort: {
    en: 'SHA-256 checksums and open source notices on GitHub · Server counts package downloads without storing IP addresses or using cookies.',
    zh: 'GitHub 发布页提供完整 SHA-256 校验值与开源说明 · 下载仅按安装包做匿名计数，不保存 IP 地址，不使用 cookie。',
  },
  downloadPrivacy: {
    en: 'We count page visits, reads of discovery files and download clicks on the server, by referring site and campaign tags (UTM), country, region and city, browser or recognized crawler, operating system, device category, preferred language and, for downloads, package, without storing IP addresses or using cookies.',
    zh: '服务器统计页面访问、爬虫说明文件读取和下载点击，记录来源网站与推广参数（UTM）、国家/地区与省市、浏览器或可识别的爬虫、操作系统、设备类别、首选语言，下载还按安装包计数。不保存 IP 地址，不使用 cookie。',
  },
  android: { en: 'Android', zh: '安卓 Android' },
  androidReq: { en: 'Android 8.0+ · ARM64 direct APK', zh: 'Android 8.0+ · ARM64 直装安装包' },
  androidHintInternational: {
    en: 'Includes Codex CLI and Python. Allow installation from your browser if prompted.',
    zh: '内置 Codex 和 Python。首次安装时，按系统提示允许浏览器安装。',
  },
  androidHintDomestic: {
    en: 'Direct ARM64 APK installer with local Bash, Python, pkg and domestic AI model support. Allow browser installation when prompted on Android.',
    zh: '官网直装 ARM64 安装包，内置本地 Bash、Python、pkg 与国内模型支持；首次安装时按系统提示允许浏览器安装即可。',
  },
  macosReq: { en: 'macOS 12+ · Apple Silicon & Intel', zh: 'macOS 12+ · Apple 芯片与 Intel' },
  macosHint: {
    en: 'Signed disk images (.dmg) for M1–M4 Macs and Intel Macs. Check “About This Mac” if unsure which chip you have. To upgrade from 0.4.0, quit Termove, download the DMG for your Mac and replace Termove in Applications.',
    zh: '提供 Apple 芯片（M1–M4）与 Intel 双架构签名镜像，可在系统左上角「关于本机」确认芯片类型。从 0.4.0 升级时，请退出 Termove，下载对应的 DMG，打开后将 Termove 拖入「应用程序」并选择「替换」。',
  },
  windowsReq: { en: 'Windows 10 / 11 · 64-bit', zh: 'Windows 10 / 11 · 64 位系统' },
  windowsHint: {
    en: 'The EXE and MSI are unsigned. If Microsoft Defender SmartScreen warns you, choose “More info” → “Run anyway” only if you trust the source and the SHA-256 matches.',
    zh: 'EXE 和 MSI 均无代码签名，安装时可能弹出 SmartScreen「Windows 已保护你的电脑」。确认来源可信且 SHA-256 一致后，才可点击「更多信息」→「仍要运行」。',
  },
  windowsVerify: { en: 'Verify your download with SHA-256', zh: '用 SHA-256 校验下载的文件' },
  windowsVerifySteps: {
    en: 'Open PowerShell in the download folder. Run the command for your file and compare the entire Hash value below, ignoring case. If it differs, do not run the file.',
    zh: '在下载目录打开 PowerShell，运行对应命令，逐位核对输出中的 Hash 与下方校验值（不区分大小写）。不一致时请勿运行安装包。',
  },
  storeInstaller: { en: 'Web Installer', zh: '下载网页安装器' },
  storeListing: { en: 'View in Store', zh: '查看商店页面' },
  windowsFallback: { en: 'Other downloads', zh: '备用下载' },
  linuxReq: { en: '64-bit Linux · AppImage & DEB', zh: '64 位 Linux · AppImage 与 DEB' },
  linuxHint: {
    en: 'Choose portable AppImage for any x86_64 distro, or DEB package for Ubuntu and Debian.',
    zh: 'AppImage 免安装通用主流 x86_64 发行版；Ubuntu 与 Debian 系统推荐使用 DEB 安装包。',
  },
  desktop: { en: 'Desktop', zh: '桌面端' },
  androidApk: { en: 'Download APK', zh: '下载 APK' },

  faqEyebrow: { en: 'COMMON QUESTIONS', zh: '常见疑问' },
  faqTitle: { en: 'Frequently asked questions', zh: '常见问答' },
  faqIntro: {
    en: 'Clear answers on supported platforms, persistent SSH session requirements, current release versions and open-source licensing.',
    zh: '关于支持平台、跨设备 SSH 持久会话条件、当前发行版本及开源许可证的详细说明。',
  },

  feedbackEyebrow: { en: 'DIRECT FEEDBACK', zh: '直接反馈' },
  footerSummary: {
    en: 'Cross-device native AI terminal for macOS, Windows, Linux and Android.',
    zh: '支持 macOS、Windows、Linux 与 Android 的跨设备原生 AI 终端。',
  },
  footerProduct: { en: 'Product', zh: '产品导航' },
  footerResources: { en: 'Open Source & Legal', zh: '开源与合规' },
  byline: {
    en: 'Individual developer Wanying Zhang publishes the Microsoft Store edition. {company} publishes the website downloads.',
    zh: 'Microsoft Store 版由个人开发者 Wanying Zhang 发布，官网版由{company}发布。',
  },
  company: { en: 'Nanming Tech', zh: '南溟科技' },
  releases: { en: 'Releases', zh: '版本发布' },
  releaseNotes: { en: 'Release notes', zh: '版本更新说明' },
  androidLicense: { en: 'Android source · GPL-3.0', zh: '安卓对应源码 · GPL-3.0' },
  desktopLicense: { en: 'Desktop third-party licenses and NOTICE', zh: '桌面端第三方许可证与 NOTICE' },
};

export const editions = {
  international: { desktop: 'desktop-workspace.png', desktopAi: 'desktop-ai.png', hero: 'terminal.png', ai: 'command.png', accounts: 'accounts.png', fold: 'unfolded-terminal.png' },
  domestic: { desktop: 'desktop-workspace.png', desktopAi: 'desktop-ai.png', hero: 'terminal-domestic.png', ai: 'command-domestic.png', accounts: 'settings-domestic.png', fold: 'unfolded-terminal.png' },
};
