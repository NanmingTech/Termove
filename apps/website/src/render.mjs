import { downloadGroups, downloadPath, siteOrigin, releases, sourceRepository, sourceArchive, desktopNotices, tag, windowsStore, windowsChecksums } from './downloads.mjs';
import { copy, editions } from './content.mjs';
import { escapeHTML, feedbackForm, feedbackPrivacy } from './feedback.mjs';
import { definition, guide, metadata, questions } from './discovery.mjs';

export { escapeHTML };

const paths = {
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m5 0h5"/>',
  folder: '<path d="M3 7V5h6l2 3h10v11H3Z"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h1m4 0h1m4 0h1M6 13h1m4 0h1m4 0h1M8 16h8"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',
  desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
  windows: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/>',
  shield: '<path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Z"/><path d="m9.5 12 1.8 1.8 3.4-3.6"/>',
  sync: '<path d="m17 4 3 3-3 3M4 11V9a2 2 0 0 1 2-2h14M7 20l-3-3 3-3m16-1v2a2 2 0 0 1-2 2H4"/>',
  cpu: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 3v4m6-4v4M9 17v4m6-4v4M3 9h4m-4 6h4m10-6h4m-4 6h4"/>',
  layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16m0-8h11"/>',
  external: '<path d="M7 17 17 7M9 7h8v8"/>',
};

const windowBar = title => `<div class="window-bar" aria-hidden="true"><span class="window-dots"><i></i><i></i><i></i></span><span class="window-title">${escapeHTML(title)}</span></div>`;
const prompt = '<span class="prompt" aria-hidden="true">&gt;</span> ';
const icon = (name, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;

export function render({ language, distribution, screenshots }) {
  const t = key => {
    if (!copy[key]?.[language]) throw new Error(`Missing ${language} copy: ${key}`);
    return escapeHTML(copy[key][language]);
  };
  const domestic = distribution === 'domestic';
  const useZhDesktopAsset = language === 'zh' && !domestic;
  const desktopFile = (name) => (useZhDesktopAsset ? `zh-${name}` : name);
  const assets = {
    ...editions[distribution],
    desktop: desktopFile(editions[distribution].desktop),
    desktopAi: desktopFile(editions[distribution].desktopAi),
  };
  const desktopShotMeta = (file) => {
    if (domestic && file.startsWith('desktop-')) {
      return screenshots[`zh-${file}`] || screenshots[file];
    }
    return screenshots[file];
  };

  const platformSpecs = {
    android: {
      iconName: 'phone',
      title: t('android'),
      req: t('androidReq'),
    },
    macOS: {
      iconName: 'desktop',
      title: 'macOS',
      req: t('macosReq'),
    },
    Windows: {
      iconName: 'windows',
      title: 'Windows',
      req: t('windowsReq'),
    },
    Linux: {
      iconName: 'terminal',
      title: 'Linux',
      req: t('linuxReq'),
    },
  };

  const describePackage = (platform, label) => {
    if (platform === 'android') {
      return {
        name: t(label),
        meta: 'ARM64',
      };
    }
    if (label === 'Apple Silicon · DMG') return { name: 'Apple Silicon', meta: 'M1–M4 · DMG' };
    if (label === 'Intel · DMG') return { name: 'Intel Mac', meta: 'x86_64 · DMG' };
    if (label === 'x86_64 · AppImage') return { name: 'AppImage', meta: 'x86_64' };
    if (label === 'amd64 · DEB') return { name: 'Debian / Ubuntu', meta: 'DEB' };
    const [arch, format] = label.split(' · ');
    return { name: escapeHTML(arch), meta: escapeHTML(format || '') };
  };

  const windowsExeFile = `Termove-win32-x64-${tag.slice(1)}.exe`;
  const windowsExeSha = windowsChecksums[windowsExeFile] || '';
  const downloadRows = downloadGroups().map(([platform, links]) => {
    const spec = platformSpecs[platform];
    const exe = platform === 'Windows' && links.find(([label]) => label === 'x64 · EXE')[1];
    const packages = exe
      ? [
          { href: windowsStore.installer, name: t('storeInstaller'), meta: `Microsoft Store · v${windowsStore.version}` },
          { href: siteOrigin + downloadPath(domestic, language, exe), name: t('windowsExe'), meta: `x64 · ${tag}` },
        ]
      : links.map(([label, filename]) => ({
          href: siteOrigin + downloadPath(domestic, language, filename),
          ...describePackage(platform, label),
        }));
    const buttons = packages.map(({ href, name, meta }, idx) => {
      const btnClass = idx === 0 ? 'download-btn download-btn-primary' : 'download-btn';
      return `<a class="${btnClass}" href="${escapeHTML(href)}"><span class="download-btn-main">${icon('download', 'icon-sm')}<span>${name}</span></span><span class="pkg-meta">${meta}</span></a>`;
    });
    return `<div class="download-row">
      <div class="download-card-top">
        <div class="download-platform">
          <span class="platform-badge">${icon(spec.iconName)}</span>
          <div class="download-platform-text">
            <strong>${spec.title}</strong>
            <span>${spec.req}</span>
          </div>
        </div>
        <div class="download-links">${buttons.join('')}</div>
      </div>
    </div>`;
  });

  const shot = (file, alt, caption, { hero = false, wide = false, compact = false, title = 'termove' } = {}) => {
    const { width, height } = desktopShotMeta(file);
    const classes = ['shot', wide ? 'wide' : 'phone', compact ? 'compact-phone' : '', 'feature-media'].filter(Boolean).join(' ');
    return `<figure class="${classes}">
      <a class="window" href="./assets/${file}" aria-label="${t(alt)}">${windowBar(title)}<img src="./assets/${file}" width="${width}" height="${height}" alt="${t(alt)}" ${hero ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></a>
      <figcaption>${t(caption)}</figcaption>
    </figure>`;
  };

  const terminal = (command, caption, title = '~/demo') => `<figure class="terminal feature-media">
    ${windowBar(title)}
    <pre><code>${escapeHTML(command).replace(/^(.*?\$)/gm, '<span class="prompt">$1</span>')}</code></pre>
    <figcaption>${t(caption)}</figcaption>
  </figure>`;

  const walk = guide[language];
  const stepLabels = [t('stepLabel1'), t('stepLabel2'), t('stepLabel3')];
  const steps = walk.steps.map(([heading, instruction, caption], i) => {
    const file = [desktopFile('desktop-sessions.png'), 'android-selected.png', desktopFile('desktop-takeover.png')][i];
    const { width, height } = desktopShotMeta(file);
    return `<li class="walkthrough-card">
      <div class="walkthrough-card-head">
        <span class="step-badge">${stepLabels[i]}</span>
        <h3>${escapeHTML(heading)}</h3>
      </div>
      <p>${escapeHTML(instruction)}</p>
      <figure class="walkthrough-figure">
        <a class="walkthrough-stage" href="./assets/${file}">
          <img src="./assets/${file}" width="${width}" height="${height}" alt="${escapeHTML(caption)}">
        </a>
        <figcaption>${escapeHTML(caption)}</figcaption>
      </figure>
    </li>`;
  });

  return `<!doctype html>
<html lang="${language === 'zh' ? 'zh-CN' : 'en'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${metadata(language, distribution)}
  <link rel="icon" href="./favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="./styles.css">
</head>
<body>
  <a class="skip-link" href="#main">${t('skip')}</a>
  <header class="site-header">
    <nav class="container header-inner" aria-label="${t('navigation')}">
      <div class="header-brand">
        <a class="brand" href="${language === 'zh' ? './zh' : './'}"><img src="./favicon.svg" alt="" width="32" height="32">Termove</a>
        <span class="version-pill">${escapeHTML(tag)}</span>
      </div>
      <div class="header-links">
        <a class="nav-link" href="#sessions">${t('navSessions')}</a>
        <a class="nav-link" href="#desktop-features">${t('navDesktop')}</a>
        <a class="nav-link" href="#phone-features">${t('navPhone')}</a>
        <a class="nav-link" href="#downloads">${t('navDownloads')}</a>
        <a class="nav-link" href="#faq">${t('navFaq')}</a>
      </div>
      <div class="header-actions">
        <div class="languages" aria-label="${t('language')}">
          <a href="./" lang="en" hreflang="en" ${language === 'en' ? 'aria-current="page"' : ''}>EN</a>
          <a href="./zh" lang="zh-CN" hreflang="zh-CN" ${language === 'zh' ? 'aria-current="page"' : ''}>中文</a>
        </div>
        <a class="nav-link header-ext" href="${sourceRepository}">GitHub</a>
        <a class="header-cta" href="#downloads">${t('headerDownload')}</a>
      </div>
    </nav>
  </header>
  <main id="main" class="container">
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-copy">
        <div class="hero-eyebrow">
          <span class="status-pill">${t('heroBadge')}</span>
          <span class="platforms">${t('platforms')}</span>
        </div>
        <h1 id="hero-title">${prompt}${t('hero')}</h1>
        <div class="hero-definition"><p>${escapeHTML(definition[language])}</p></div>
        <div class="hero-actions">
          <a class="primary" href="#downloads">${icon('download', 'icon-sm')}<span>${t('downloadAction')}</span></a>
          <a class="secondary" href="#sessions">${t('handoffAction')}</a>
        </div>
      </div>

      <div class="hero-stage">
        <div class="hero-screens">
          ${shot(assets.desktop, 'desktopAlt', domestic && language === 'en' ? 'heroDesktopCaptionDomesticEn' : 'heroDesktopCaption', { hero: true, wide: true, title: copy.heroDesktopWindow[language] })}
          ${shot(assets.hero, 'heroAlt', 'heroPhoneCaption', { hero: true, title: copy.heroPhoneWindow[language] })}
        </div>
        <p class="hero-caption">${t(domestic && language === 'en' ? 'heroScreensCaptionDomesticEn' : 'heroScreensCaption')}</p>
      </div>

      <div class="hero-pillars">
        <div class="pillar-card">
          <div class="pillar-head">${icon('sync', 'icon-sm')}<strong>${t('pillar1Title')}</strong></div>
          <p>${t('pillar1Body')}</p>
        </div>
        <div class="pillar-card">
          <div class="pillar-head">${icon('terminal', 'icon-sm')}<strong>${t('pillar2Title')}</strong></div>
          <p>${t('pillar2Body')}</p>
        </div>
        <div class="pillar-card">
          <div class="pillar-head">${icon('cpu', 'icon-sm')}<strong>${t('pillar3Title')}</strong></div>
          <p>${t('pillar3Body')}</p>
        </div>
        <div class="pillar-card">
          <div class="pillar-head">${icon('layout', 'icon-sm')}<strong>${t('pillar4Title')}</strong></div>
          <p>${t('pillar4Body')}</p>
        </div>
      </div>
    </section>

    <section id="sessions" class="walkthrough" aria-labelledby="sessions-title">
      <header class="section-header">
        <p class="eyebrow">${t('sessionsEyebrow')}</p>
        <h2 id="sessions-title" class="section-heading">${prompt}${escapeHTML(walk.title)}</h2>
        <p class="section-lead">${escapeHTML(walk.intro)}</p>
      </header>
      <ol class="walkthrough-grid">${steps.join('')}</ol>
      <div class="walkthrough-boundary">
        <strong>${t('boundaryLabel')}</strong>
        <p>${escapeHTML(walk.boundary)}</p>
      </div>
    </section>

    <section class="features-section" aria-labelledby="features-title">
      <header class="section-header section-header-split">
        <div>
          <p class="eyebrow">${t('featuresEyebrow')}</p>
          <h2 class="section-heading" id="features-title">${prompt}${t('features')}</h2>
          <p class="section-lead">${t('featuresIntro')}</p>
        </div>
        <nav class="platform-nav" aria-label="${t('explorePlatforms')}">
          <a href="#desktop-features">${icon('desktop', 'icon-sm')}<span>${t('desktopFeatures')}</span></a>
          <a href="#phone-features">${icon('phone', 'icon-sm')}<span>${t('phoneFeatures')}</span></a>
        </nav>
      </header>

      <section class="platform-block" aria-labelledby="desktop-features">
        <header class="platform-heading">
          <div class="platform-heading-title">${icon('desktop')}<h3 id="desktop-features">${t('desktopFeatures')}</h3></div>
          <span class="platform-tag">${t('desktopPlatforms')}</span>
        </header>
        <article class="feature desktop-lead">
          <div class="feature-copy">
            <span class="feature-tag">${t('desktopAiTag')}</span>
            <h4>${t('desktopAiTitle')}</h4>
            <p>${t(domestic ? 'desktopAiDomestic' : 'desktopAiBody')}</p>
          </div>
          ${shot(assets.desktopAi, 'desktopAiAlt', domestic && language === 'en' ? 'desktopAiCaptionDomesticEn' : 'desktopAiCaption', { wide: true, title: 'termove — desktop + AI' })}
        </article>
        <article class="feature reverse">
          <div class="feature-copy">
            <span class="feature-tag">${t('sshTag')}</span>
            <h4>${t('sshTitle')}</h4>
            <p>${t('sshBody')}</p>
          </div>
          ${terminal('demo $ wsh ssh demo-host', 'sshCaption', 'ssh — demo-host')}
        </article>
        <article class="feature desktop-lead">
          <div class="feature-copy">
            <span class="feature-tag">${t('filesTag')}</span>
            <div class="feature-subblock">
              <h4>${t('filesTitle')}</h4>
              <p>${t('filesBody')}</p>
            </div>
            <div class="feature-subblock feature-subblock-divider">
              <h4>${t('layoutTitle')}</h4>
              <p>${t('layoutBody')}</p>
            </div>
          </div>
          ${shot(assets.desktop, 'desktopAlt', domestic && language === 'en' ? 'desktopCaptionDomesticEn' : 'desktopCaption', { wide: true, title: 'termove — blocks & preview' })}
        </article>
      </section>

      <section class="platform-block" aria-labelledby="phone-features">
        <header class="platform-heading">
          <div class="platform-heading-title">${icon('phone')}<h3 id="phone-features">${t('phoneFeatures')}</h3></div>
          <span class="platform-tag">${t('phonePlatform')}</span>
        </header>
        <article class="feature reverse">
          <div class="feature-copy">
            <span class="feature-tag">${t('terminalTag')}</span>
            <h4>${t('terminalTitle')}</h4>
            <p>${t('terminalBody')}</p>
            <ul class="spec-list">
              <li>${icon('terminal')}<span>${t('terminalLocal')}</span></li>
              <li>${icon('folder')}<span>${t('terminalFiles')}</span></li>
              <li>${icon('keys')}<span>${t('terminalKeys')}</span></li>
            </ul>
          </div>
          ${terminal('~/demo $ ls\nREADME.md  notes.txt  src\n\n~/demo $ cat notes.txt\nTermove workspace\n\n~/demo $', 'terminalCaption', 'android — ~/demo')}
        </article>

        ${domestic ? '' : `<article class="feature cli-spotlight">
          <div class="feature-copy">
            <span class="feature-tag">${t('bundledTag')}</span>
            <h4>${t('bundledTitle')}</h4>
            <p>${t('bundledBody').replace(/\bcodex\b/g, '<code>codex</code>')}</p>
            <p class="feature-note">${t('bundledFuture')}</p>
          </div>
          ${terminal('~/demo $ codex', 'bundledCaption', 'android — codex')}
        </article>`}

        <div class="phone-bento">
          <article class="bento-card">
            <div class="feature-copy">
              <span class="feature-tag">${t('aiTag')}</span>
              <h4>${t('aiTitle')}</h4>
              <p>${t('aiBody')}</p>
              <p class="feature-note">${t('aiProviders')}${domestic ? '' : ` ${t('aiProvidersInternational')}`}</p>
            </div>
            ${shot(assets.ai, domestic ? 'aiAltDomestic' : 'aiAlt', 'aiCaption', { compact: true, title: 'termove — AI command' })}
          </article>
          <article class="bento-card">
            <div class="feature-copy">
              <span class="feature-tag">${t('accountsTag')}</span>
              <h4>${t('accountsTitle')}</h4>
              <p>${t(domestic ? 'accountsBodyDomestic' : 'accountsBody')}</p>
            </div>
            ${shot(assets.accounts, domestic ? 'accountsAltDomestic' : 'accountsAlt', domestic ? 'accountsCaptionDomestic' : 'accountsCaption', { compact: true, title: 'termove — accounts' })}
          </article>
        </div>

        <article class="feature foldable">
          <div class="feature-copy">
            <span class="feature-tag">${t('foldTag')}</span>
            <h4>${t('foldTitle')}</h4>
            <p>${t('foldBody')}</p>
          </div>
          ${shot(assets.fold, 'foldAlt', 'foldCaption', { wide: true, title: 'termove — unfolded layout' })}
        </article>
      </section>
    </section>

    <section id="scope" class="editorial-section" aria-labelledby="scope-title">
      <header class="section-header">
        <p class="eyebrow">${t('scopeEyebrow')}</p>
        <h2 id="scope-title" class="section-heading">${prompt}${t('scopeTitle')}</h2>
        <p class="section-lead">${t('scopeIntro')}</p>
      </header>
      <div class="scope-grid">
        <article class="scope-card">
          <h3>${t('scopeWhoTitle')}</h3>
          <p>${t('scopeWhoBody')}</p>
        </article>
        <article class="scope-card">
          <h3>${t('scopeWhatTitle')}</h3>
          <p>${t('scopeWhatBody')}</p>
        </article>
        <article class="scope-card">
          <h3>${t('scopeDataTitle')}</h3>
          <p>${t('scopeDataBody')}</p>
        </article>
        <article class="scope-card">
          <h3>${t('scopePricingTitle')}</h3>
          <p>${t('scopePricingBody')}</p>
        </article>
      </div>
    </section>

    <section id="downloads" class="downloads" aria-labelledby="downloads-title">
      <div class="downloads-header">
        <div class="downloads-heading-copy">
          <p class="eyebrow">${t('downloadsEyebrow')}</p>
          <h2 id="downloads-title">${prompt}${t('downloads')}</h2>
        </div>
        <a class="release-notes-btn" href="${releases}/tag/${tag}"><span>${t('releaseNotes')} · ${escapeHTML(tag)}</span>${icon('external', 'icon-sm')}</a>
      </div>
      <div class="download-list">
        ${downloadRows.join('\n')}
      </div>
      <div class="downloads-editions">
        <div class="downloads-edition-card">
          <strong>${t('editionStoreTitle')}</strong>
          <p>${t('editionStoreBody')}</p>
        </div>
        <div class="downloads-edition-card">
          <strong>${t('editionWebsiteTitle')}</strong>
          <p>${t('editionWebsiteBody')}</p>
        </div>
      </div>
      <div class="downloads-trust">
        ${icon('shield', 'icon-sm')}
        <div class="downloads-trust-body">
          <p>${t('downloadMetaShort')}</p>
          ${windowsExeSha ? `<p class="downloads-checksum">${t('checksumLabel')} (<code>${escapeHTML(windowsExeFile)}</code>): <code>${escapeHTML(windowsExeSha)}</code></p>` : ''}
        </div>
      </div>
    </section>

    <section id="faq" class="faq editorial-section" aria-labelledby="faq-title">
      <div class="editorial-grid">
        <div class="editorial-head">
          <p class="eyebrow">${t('faqEyebrow')}</p>
          <h2 id="faq-title" class="editorial-title">${prompt}${t('faqTitle')}</h2>
        </div>
        <dl class="faq-list">${questions(language).map(([question, answer]) =>
          `<div class="faq-item"><dt>${escapeHTML(question)}</dt><dd>${escapeHTML(answer)}</dd></div>`).join('')}</dl>
      </div>
    </section>

    <section id="privacy" class="privacy editorial-section" aria-labelledby="privacy-title">
      <div class="editorial-grid">
        <div class="editorial-head">
          <p class="eyebrow">${t('privacyEyebrow')}</p>
          <h2 id="privacy-title" class="editorial-title">${prompt}${t('privacy')}</h2>
          <p>${t('privacyIntro')}</p>
        </div>
        <div class="privacy-cards">
          ${['Local', 'Secrets', 'Ai', 'Ssh', 'Relay', 'FirstOpen', 'Usage'].map(topic => `
          <article class="privacy-card">
            <h3>${t(`privacy${topic}Title`)}</h3>
            <p>${t(`privacy${topic}`)}</p>
          </article>`).join('')}
          <article class="privacy-card">
            <h3>${t('privacySiteTitle')}</h3>
            <p>${t('downloadPrivacy')} ${feedbackPrivacy(language)}</p>
          </article>
        </div>
      </div>
    </section>

    ${feedbackForm(domestic, language)}
  </main>

  <footer class="site-footer">
    <div class="container footer-grid">
      <div class="footer-brand">
        <div class="footer-logo"><img src="./favicon.svg" alt="" width="28" height="28"><strong>Termove</strong><span class="version-pill">${escapeHTML(tag)}</span></div>
        <p class="footer-summary">${t('footerSummary')}</p>
        <p class="footer-byline">${t('byline').replace('{company}', `<a href="https://nanmingtech.com/">${t('company')}</a>`)}</p>
      </div>
      <div class="footer-col">
        <h3>${t('footerProduct')}</h3>
        <a href="#sessions">${t('navSessions')}</a>
        <a href="#desktop-features">${t('navDesktop')}</a>
        <a href="#phone-features">${t('navPhone')}</a>
        <a href="#downloads">${t('navDownloads')}</a>
        <a href="#faq">${t('navFaq')}</a>
      </div>
      <div class="footer-col licenses">
        <h3>${t('footerResources')}</h3>
        <a href="${sourceRepository}">${t('sourceCode')}</a>
        <a href="${releases}">${t('releases')}</a>
        <a href="${sourceArchive}">${t('androidLicense')}</a>
        <a href="${desktopNotices}">${t('desktopLicense')}</a>
        <a href="#privacy">${t('privacy')}</a>
        <a href="${language === 'en' ? './iphone-privacy' : './iphone-privacy-zh'}">${language === 'en' ? 'iPhone &amp; iPad privacy policy' : 'iPhone 和 iPad 隐私政策'}</a>
      </div>
    </div>
  </footer>
</body>
</html>\n`;
}

export function renderPhonePrivacy(language, { title, date, sections }) {
  const zh = language === 'zh';
  const home = zh ? './zh' : './';
  return `<!doctype html>
<html lang="${zh ? 'zh-CN' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHTML(title)}</title>
  <link rel="stylesheet" href="./styles.css">
  <link rel="icon" href="./favicon.svg">
</head>
<body>
  <main class="container phone-policy">
    <nav>
      <a class="brand" href="${home}"><img src="./favicon.svg" alt="" width="32" height="32">Termove</a>
      ${zh ? '<a href="./iphone-privacy" lang="en">English</a>' : '<a href="./iphone-privacy-zh" lang="zh-CN">简体中文</a>'}
    </nav>
    <h1>${escapeHTML(title)}</h1>
    <p>${escapeHTML(date)}</p>
    ${sections.map(({ heading, body }) =>
      `<section><h2>${escapeHTML(heading)}</h2><p>${escapeHTML(body)}</p></section>`).join('\n    ')}
    <a href="${home}#feedback">${zh ? '意见反馈' : 'Feedback'}</a>
  </main>
</body>
</html>\n`;
}
