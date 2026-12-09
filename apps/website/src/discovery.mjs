import { siteOrigin, releases, sourceRepository, sourceArchive, desktopNotices, tag } from './downloads.mjs';
import { escapeHTML } from './feedback.mjs';

export const pages = { international: { en: '/', zh: '/zh' }, domestic: { en: '/domestic/', zh: '/domestic/zh' } };
export const definition = {
  en: 'Termove is a cross-device AI terminal by Nanming Tech for macOS, Windows, Linux and Android. Run a terminal locally on Android, or connect to the same macOS or Linux host to continue a session that is still running there.',
  zh: 'Termove 是南溟科技（Nanming Tech）开发的跨设备 AI 终端，支持 macOS、Windows、Linux 和 Android。安卓上能直接在本机运行终端，也能连接同一台 macOS 或 Linux 主机，继续操作主机上仍在运行的会话。',
};
const faq = {
  en: [
    ['What is Termove?', definition.en],
    ['What can I do on a computer or phone?', 'On desktop, arrange terminals, edit remote files and ask the AI panel about terminal output. On Android, run local Bash, browse files and review AI-generated commands before running them.'],
    ['Which sessions can I take over?', 'Start a persistent session on your own macOS or Linux host. Each device connects to that host with the same SSH account. The shell, working directory and processes stay on the host. Ordinary local tabs, phone files and AI chats stay on their device.'],
    ['Which version can I download?', `Termove ${tag} includes the same version for desktop and Android ARM64 APKs. Choose your platform and Android edition in Downloads.`],
    ['Where can I find sources and license notices?', 'Each release from Nanming Tech includes the corresponding Android source under GPL-3.0-only and third-party licenses and notices for desktop.'],
  ],
  zh: [
    ['Termove 是什么？', definition.zh],
    ['电脑和手机上分别能做什么？', '桌面端可以排布终端、编辑远程文件，并在 AI 面板里询问终端输出。安卓端可以运行本地 Bash、浏览文件，也可以先检查 AI 生成的命令，再确认运行。'],
    ['手机能接管电脑上的哪种会话？', '先在自己的 macOS 或 Linux 主机上创建持久会话。各设备用同一个 SSH 系统账户连接该主机，Shell、工作目录和进程都留在主机。普通本地标签页、手机文件和 AI 对话仍留在原设备。'],
    ['现在能下载哪一版？', `Termove ${tag} 的电脑和安卓版使用统一版本号，安卓提供 ARM64 APK。下载区可按平台和安卓发行渠道选择。`],
    ['在哪里获取安卓源码和许可说明？', '南溟科技在每个版本的发布页提供 GPL-3.0-only 对应安卓源码，以及桌面端的第三方许可证和 NOTICE。'],
  ],
};

export const guide = {
  en: {
    title: 'Start on desktop. Continue on Android. Return to a computer.',
    intro: `Use Termove ${tag} on desktop and Android. Keep the macOS or Linux host awake and reachable over SSH, directly, on your LAN or through your VPN. On a remote host, connect from desktop first to install or update the helper.`,
    steps: [
      ['Start a task on the host', 'Open Cross-device sessions in the desktop settings menu. Select the host, connect and choose New persistent session. Give it a name and start your task there. On Mac or Linux, “This computer” hosts it locally.', 'Desktop · The local host selected in the session panel.'],
      ['Pick it up on Android', 'In Remote connections, select the same host and SSH user, then connect and list sessions. Choose the session number and confirm takeover. The previous controller disconnects.', 'Android · A saved demo SSH connection in the Chinese interface.'],
      ['Continue on another computer', 'Open Cross-device sessions on the next computer, connect with the same account and choose Take over beside the running session. Its directory, output and process are still there.', 'Desktop · Take over beside a running demo session.'],
    ],
    boundary: 'Windows and Android can control a session hosted on Mac or Linux. Local files and native AI chats stay on each device. Disconnect to leave the task running. Exiting its shell ends the session.',
  },
  zh: {
    title: '电脑上开始，安卓接管，换台电脑继续',
    intro: `电脑与安卓均使用 Termove ${tag}。保持 macOS 或 Linux 主机开机、唤醒，让各设备能通过直连、局域网或自己的 VPN 访问 SSH。远端主机首次使用时，先从桌面端连接，按提示安装或更新辅助程序。`,
    steps: [
      ['在主机上开始任务', '打开桌面设置菜单的 Cross-device sessions，选择主机、连接，再点 New persistent session。为会话命名，在里面开始任务。Mac 或 Linux 也可以选 This computer，在本机托管。', '桌面实拍 · 已在跨设备会话面板中选择此电脑作为主机。'],
      ['在安卓上接过来', '打开「远程连接」，选择同一台主机和同一 SSH 用户，点「连接并查看会话」。按编号选中刚才的会话，确认接管。原设备会断开控制。', '安卓实拍 · 中文界面中已选好的演示 SSH 连接。'],
      ['在另一台电脑上继续', '在另一台电脑打开 Cross-device sessions，用同一个账户连接，在运行中的会话旁点 Take over。原来的目录、输出和进程都还在。', '桌面实拍 · 运行中的演示会话及其 Take over 按钮。'],
    ],
    boundary: 'Windows 和安卓可以接管 Mac 或 Linux 托管的会话。本机文件和原生 AI 对话仍在各自设备上。断开连接后任务继续运行，在会话里退出 Shell 才会结束。',
  },
};
export const questions = language => faq[language];

export function metadata(language, distribution) {
  const paths = pages[distribution], url = siteOrigin + paths[language];
  const zh = language === 'zh', domestic = distribution === 'domestic';
  const channel = zh ? (domestic ? '国内版' : '国际版') : (domestic ? 'Domestic edition' : 'International edition');
  const title = zh ? 'Termove 跨设备 AI 终端 · ' + channel : 'Termove cross-device AI terminal · ' + channel;
  const description = definition[language] + (zh ? ' 查看' + channel + '下载。' : ' ' + channel + ' downloads.');
  const image = siteOrigin + '/share.png';
  const app = siteOrigin + '/#software';
  const graph = [
    { '@type': 'SoftwareApplication', '@id': app, name: 'Termove', description: definition[language],
      operatingSystem: ['macOS', 'Windows', 'Linux', 'Android'], applicationCategory: 'DeveloperApplication',
      url: siteOrigin + '/', inLanguage: ['en', 'zh-CN'], image,
      publisher: { '@type': 'Organization', '@id': 'https://nanmingtech.com/#organization', name: 'Nanming Tech', url: 'https://nanmingtech.com/' },
      downloadUrl: releases + '/tag/' + tag },
    { '@type': 'FAQPage', '@id': url + '#faq', mainEntity: faq[language].map(([name, text]) =>
      ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) },
  ];
  const tags = {
    'og:type': 'website', 'og:site_name': 'Termove', 'og:locale': zh ? 'zh_CN' : 'en_US',
    'og:locale:alternate': zh ? 'en_US' : 'zh_CN', 'og:url': url, 'og:title': title, 'og:description': description,
    'og:image': image, 'og:image:width': '1200', 'og:image:height': '630', 'og:image:type': 'image/png',
    'og:image:alt': zh ? 'Termove 主标与桌面、安卓实际终端截图' : 'Termove logo and actual desktop and Android terminals',
    'twitter:card': 'summary_large_image', 'twitter:title': title, 'twitter:description': description, 'twitter:image': image,
  };
  tags['twitter:image:alt'] = tags['og:image:alt'];
  return [
    '<title>' + escapeHTML(title) + '</title>',
    '<meta name="description" content="' + escapeHTML(description) + '">',
    '<link rel="canonical" href="' + url + '">',
    ...[['en', paths.en], ['zh-CN', paths.zh], ['x-default', paths.en]].map(([lang, path]) =>
      '<link rel="alternate" hreflang="' + lang + '" href="' + siteOrigin + path + '">'),
    ...Object.entries(tags).map(([key, value]) => '<meta ' + (key.startsWith('og:') ? 'property' : 'name') + '="' + key + '" content="' + escapeHTML(value) + '">'),
    '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c') + '</script>',
  ].join('\n  ');
}

export function discoveryFiles() {
  const urls = Object.values(pages).flatMap(paths => Object.values(paths)).map(path => siteOrigin + path);
  return {
    'robots.txt': 'User-agent: *\nAllow: /\n\nSitemap: ' + siteOrigin + '/sitemap.xml\n',
    'sitemap.xml': '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map(url => '  <url><loc>' + url + '</loc></url>').join('\n') + '\n</urlset>\n',
    'llms.txt': ['# Termove', ...['en', 'zh'].flatMap(lang => [lang === 'en' ? '## English' : '## 中文',
      ...faq[lang].map(([, answer]) => answer)]), '## Official links / 官方链接',
      ...['International · English', '国际版 · 中文', 'Domestic · English', '国内版 · 中文'].map((label, i) => '- ' + label + ': ' + urls[i]),
      '- Nanming Tech / 南溟科技: https://nanmingtech.com/', '- Source code / 源代码: ' + sourceRepository, '- Android GPL-3.0: ' + sourceArchive, '- Desktop licenses and NOTICE: ' + desktopNotices,
      '- Release / 版本: ' + releases + '/tag/' + tag].join('\n\n') + '\n',
  };
}
