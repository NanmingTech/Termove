import { downloadGroups, downloadPath, siteOrigin, releases, sourceRepository, sourceArchive, desktopNotices, tag } from './downloads.mjs';
import { copy, editions } from './content.mjs';
import { escapeHTML, feedbackForm, feedbackPrivacy } from './feedback.mjs';

import { definition, guide, metadata, questions } from './discovery.mjs';

export { escapeHTML };
const paths = {
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  folder: '<path d="M3 7V5h6l2 3h10v12H3Z"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h1m4 0h1m4 0h1M6 13h1m4 0h1m4 0h1M8 16h8"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',
  desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
};
const windowBar = title => `<div class="window-bar" aria-hidden="true"><span class="window-dots"><i></i><i></i><i></i></span><span>${title}</span></div>`;
const prompt = '<span class="prompt" aria-hidden="true">&gt;</span> ';
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;

export function render({ language, distribution, screenshots }) {
  const t = key => {
    if (!copy[key]?.[language]) throw new Error(`Missing ${language} copy: ${key}`);
    return escapeHTML(copy[key][language]);
  };
  const domestic = distribution === 'domestic';
  const assets = editions[distribution];
  const downloadRows = downloadGroups(domestic).map(([platform, links]) => {
    const android = platform === 'android';
    const buttons = links.map(([label, filename]) => {
      const href = siteOrigin + downloadPath(domestic, language, filename);
      return `<a href="${href}">${android ? t(label) : label}</a>`;
    });
    return `<div class="download-row"><div class="download-platform">${icon(android ? 'phone' : 'desktop')}<span>${android ? t('android') : platform}</span></div><div class="download-links">${buttons.join(' ')}</div></div>`;
  });
  const shot = (file, alt, caption, { hero = false, wide = false } = {}) => {
    const { width, height } = screenshots[file];
    return `<figure class="shot ${wide ? '' : 'phone'} feature-media">
      <a class="window" href="./assets/${file}" aria-label="${t(alt)}">${windowBar('termove')}<img src="./assets/${file}" width="${width}" height="${height}" alt="${t(alt)}" ${hero ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></a>
      <figcaption>${t(caption)}</figcaption>
    </figure>`;
  };
  const terminal = (command, caption) => `<figure class="terminal feature-media">
    ${windowBar('~/demo')}
    <pre><code>${escapeHTML(command).replace(/^(.*?\$)/gm, '<span class="prompt">$1</span>')}</code></pre><figcaption>${t(caption)}</figcaption>
  </figure>`;
  const walk = guide[language];
  const steps = walk.steps.map(([heading, instruction, caption], i) => {
    const file = ['desktop-sessions.png', 'android-selected.png', 'desktop-takeover.png'][i];
    const { width, height } = screenshots[file];
    return `<li><h3>${escapeHTML(heading)}</h3><p>${escapeHTML(instruction)}</p>
      <figure><a href="./assets/${file}"><img src="./assets/${file}" width="${width}" height="${height}" alt="${escapeHTML(caption)}" loading="lazy"></a>
      <figcaption>${escapeHTML(caption)}</figcaption></figure></li>`;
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
      <a class="brand" href="${language === 'zh' ? './zh' : './'}"><img src="./favicon.svg" alt="" width="32" height="32">Termove</a>
      <div class="header-actions">
        <div class="languages" aria-label="${t('language')}">
          <a href="./" lang="en" hreflang="en" ${language === 'en' ? 'aria-current="page"' : ''}>English</a>
          <a href="./zh" lang="zh-CN" hreflang="zh-CN" ${language === 'zh' ? 'aria-current="page"' : ''}>中文</a>
        </div>
        <a class="nav-link" href="${releases}">${t('releases')}</a>
      </div>
    </nav>
  </header>
  <main id="main" class="container">
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-copy">
        <h1 id="hero-title">${prompt}${t('hero')}</h1>
        <p class="platforms">${t('platforms')}</p>
        <p>${escapeHTML(definition[language])}</p>
        <a class="primary" href="#downloads">${prompt}${t('downloadAction')}</a>
      </div>
      <div class="hero-screens">
        ${shot(assets.desktop, 'desktopAlt', 'heroDesktopCaption', { hero: true, wide: true })}
        ${shot(assets.hero, 'heroAlt', 'heroPhoneCaption', { hero: true })}
      </div>
      <p class="hero-caption">${t('heroScreensCaption')}</p>
    </section>
    <section id="sessions" class="walkthrough" aria-labelledby="sessions-title">
      <h2 id="sessions-title" class="section-title">${prompt}${escapeHTML(walk.title)}</h2>
      <p>${escapeHTML(walk.intro)}</p><ol>${steps.join('')}</ol><p>${escapeHTML(walk.boundary)}</p>
    </section>
    <section aria-labelledby="features-title">
      <h2 class="section-title" id="features-title">${prompt}${t('features')}</h2>
      <nav class="platform-nav" aria-label="${t('explorePlatforms')}"><a href="#desktop-features">${t('desktopFeatures')}</a><a href="#phone-features">${t('phoneFeatures')}</a></nav>
      <section aria-labelledby="desktop-features">
        <header class="platform-heading"><h3 id="desktop-features">${t('desktopFeatures')}</h3><p>${t('desktopPlatforms')}</p></header>
        <article class="feature desktop-lead">
          <div class="feature-copy"><h4>${t('desktopAiTitle')}</h4><p>${t(domestic ? 'desktopAiDomestic' : 'desktopAiBody')}</p></div>
          ${shot(assets.desktopAi, 'desktopAiAlt', 'desktopAiCaption', { wide: true })}
        </article>
        <article class="feature reverse">
          <div class="feature-copy"><h4>${t('sshTitle')}</h4><p>${t('sshBody')}</p></div>
          ${terminal('demo $ wsh ssh demo-host', 'sshCaption')}
        </article>
        <article class="feature">
          <div class="feature-copy"><h4>${t('filesTitle')}</h4><p>${t('filesBody')}</p><h4>${t('layoutTitle')}</h4><p>${t('layoutBody')}</p></div>
          ${shot(assets.desktop, 'desktopAlt', 'desktopCaption', { wide: true })}
        </article>
      </section>
      <section aria-labelledby="phone-features">
        <header class="platform-heading"><h3 id="phone-features">${t('phoneFeatures')}</h3><p>${t('phonePlatform')}</p></header>
        <article class="feature reverse">
          <div class="feature-copy">
            <h4>${t('terminalTitle')}</h4>
            <p>${t('terminalBody')}</p>
            <ul>
              <li>${icon('terminal')}<span>${t('terminalLocal')}</span></li>
              <li>${icon('folder')}<span>${t('terminalFiles')}</span></li>
              <li>${icon('keys')}<span>${t('terminalKeys')}</span></li>
            </ul>
          </div>
          ${terminal('~/demo $ ls\nREADME.md  notes.txt  src\n\n~/demo $ cat notes.txt\nTermove workspace\n\n~/demo $', 'terminalCaption')}
        </article>
        <article class="feature">
          <div class="feature-copy">
            <h4>${t('aiTitle')}</h4><p>${t('aiBody')}</p>
            <p>${t('aiProviders')}${domestic ? '' : `<br>${t('aiProvidersInternational')}`}</p>
          </div>
          ${shot(assets.ai, domestic ? 'aiAltDomestic' : 'aiAlt', 'aiCaption')}
        </article>
        ${domestic ? '' : `<article class="feature reverse">
          <div class="feature-copy">
            <h4>${t('bundledTitle')}</h4><p>${t('bundledBody').replace(/\bcodex\b/g, '<code>codex</code>')}</p><p>${t('bundledFuture')}</p>
          </div>
          ${terminal('~/demo $ codex', 'bundledCaption')}
        </article>`}
        <article class="feature reverse">
          <div class="feature-copy">
            <h4>${t('accountsTitle')}</h4><p>${t(domestic ? 'accountsBodyDomestic' : 'accountsBody')}</p>
          </div>
          ${shot(assets.accounts, domestic ? 'accountsAltDomestic' : 'accountsAlt', domestic ? 'accountsCaptionDomestic' : 'accountsCaption')}
        </article>
        <article class="feature foldable">
          <div class="feature-copy"><h4>${t('foldTitle')}</h4><p>${t('foldBody')}</p></div>
          ${shot(assets.fold, 'foldAlt', 'foldCaption', { wide: true })}
        </article>
      </section>
    </section>
    <section id="downloads" class="downloads" aria-labelledby="downloads-title">
      <h2 id="downloads-title">${prompt}${t('downloads')}</h2><p>${t('downloadNotice')} <a href="${releases}/tag/${tag}">${t('releaseNotes')}</a></p>
      <div class="download-list">
        ${downloadRows.join('\n')}
      </div>
      <p>${t('downloadPrivacy')} ${feedbackPrivacy(language)}</p>
    </section>
    <section id="faq" class="faq" aria-labelledby="faq-title">
      <h2 id="faq-title" class="section-title">${prompt}${language === 'zh' ? '常见问答' : 'Frequently asked questions'}</h2>
      <dl>${questions(language).map(([question, answer]) =>
        `<dt>${escapeHTML(question)}</dt><dd>${escapeHTML(answer)}</dd>`).join('')}</dl>
    </section>
    <section id="privacy" aria-labelledby="privacy-title">
      <h2 id="privacy-title" class="section-title">${t('privacy')}</h2>
      <p>${t('firstOpenPrivacy')}</p>
      <p>${t('usagePrivacy')}</p>
      <p>${t('downloadPrivacy')} ${feedbackPrivacy(language)}</p>
    </section>
    ${feedbackForm(domestic, language)}
  </main>
  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-brand"><strong>Termove</strong><p>${t('byline').replace('{company}', `<a href="https://nanmingtech.com/">${t('company')}</a>`)}</p></div>
      <a class="nav-link" href="#privacy">${t('privacy')}</a>
      <div class="licenses"><a href="${sourceArchive}">${t('androidLicense')}</a><a href="${desktopNotices}">${t('desktopLicense')}</a></div>
      <a class="nav-link" href="${sourceRepository}">${t('sourceCode')}</a>
      <a class="nav-link" href="${releases}">${t('releases')}</a>
    </div>
  </footer>
</body>
</html>\n`;
}
