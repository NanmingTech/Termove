// Shared by the static homepage and the Worker's no-JavaScript retry page.
export const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const strings = {
  en: {
    eyebrow: 'DIRECT FEEDBACK',
    title: 'Feedback', intro: 'What would you like to see in Termove? Tell us what worked or where you got stuck.',
    message: 'Your feedback', limit: 'Up to 2,000 characters',
    platform: 'Platform (optional)', choose: 'Select a platform', android: 'Android', other: 'Other',
    email: 'Email (optional)', reply: 'Leave your address if you’d like a reply.', send: 'Send feedback',
    privacy: 'Your feedback and any email address you provide go only to our inbox so we can respond, along with the referring site or campaign tag, country, device category, page edition/language and send time. We keep them private and use them only for that purpose.',
    empty: 'Enter your feedback before sending.', long: 'Shorten your feedback to 2,000 characters.',
    invalidEmail: 'Enter a valid email address or leave it blank.', invalidPlatform: 'Choose a platform from the list.',
    retry: 'Your feedback couldn’t be sent. Please try again later.', received: 'Feedback received. Thank you!', home: 'Back to home',
  },
  zh: {
    eyebrow: '直接反馈',
    title: '意见反馈', intro: '想要什么功能、遇到了什么问题，都可以直接告诉我们。',
    message: '反馈内容', limit: '最多 2000 字',
    platform: '使用平台（选填）', choose: '选择平台', android: '安卓', other: '其他',
    email: '联系邮箱（选填）', reply: '想要我们回复，就留下你的邮箱。', send: '发送反馈',
    privacy: '反馈内容和你留下的邮箱只发到我们的邮箱，用来回复你，同时附带来源网站或推广参数、国家/地区、设备类型、所在页面与发送时间；内容不公开，也不作其他用途。',
    empty: '请填写反馈内容。', long: '反馈内容超过 2000 字，请缩短后再发送。',
    invalidEmail: '请填写有效的联系邮箱，或留空。', invalidPlatform: '请从列表中选择平台。',
    retry: '暂时没发出去，请稍后再试。', received: '已收到，谢谢！', home: '返回首页',
  },
};

export const platforms = ['Android', 'macOS', 'Windows', 'Linux', 'Other'];
export const feedbackLimit = 2000;
export const feedbackPrivacy = language => strings[language].privacy;
export const feedbackPath = (domestic, language) => (domestic ? '/domestic' : '') + '/feedback/' + language;

export function feedbackForm(domestic, language, values = {}, error = '', suffix = '') {
  const t = strings[language];
  const options = platforms.map(name => {
    const label = name === 'Android' ? t.android : name === 'Other' ? t.other : name;
    return `<option value="${name}"${values.platform === name ? ' selected' : ''}>${label}</option>`;
  });
  const invalid = field => (
    (field === 'message' && ['empty', 'long'].includes(error)) ||
    (field === 'email' && error === 'invalidEmail') || (field === 'platform' && error === 'invalidPlatform')
  ) ? ' aria-invalid="true" aria-errormessage="feedback-error"' : '';
  return `<section id="feedback" class="feedback editorial-section" aria-labelledby="feedback-title">
    <div class="feedback-layout editorial-grid">
      <div class="feedback-intro editorial-head">
        <p class="eyebrow">${t.eyebrow}</p>
        <h2 class="editorial-title" id="feedback-title"><span class="prompt" aria-hidden="true">&gt;</span> ${t.title}</h2>
        <p>${t.intro}</p>
        <p class="editorial-note">${t.privacy}</p>
      </div>
      <form method="post" action="${feedbackPath(domestic, language)}${escapeHTML(suffix)}">
        ${error ? `<p id="feedback-error" role="alert">${t[error]}</p>` : ''}
        <label for="message">${t.message} <small id="feedback-limit">${t.limit}</small></label>
        <textarea id="message" name="message" rows="5" required maxlength="${feedbackLimit}" aria-describedby="feedback-limit"${invalid('message')}>
${escapeHTML(values.message ?? '')}</textarea>
        <div class="feedback-fields">
          <div><label for="platform">${t.platform}</label><div class="select-wrap"><select id="platform" name="platform"${invalid('platform')}><option value="">${t.choose}</option>${options.join('')}</select><svg class="select-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></div></div>
          <div><label for="email">${t.email}</label><input id="email" name="email" type="email" maxlength="254" autocomplete="email" value="${escapeHTML(values.email ?? '')}" aria-describedby="feedback-reply"${invalid('email')}><small id="feedback-reply">${t.reply}</small></div>
        </div>
        <div hidden><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
        <button class="primary" type="submit">${t.send}</button>
      </form>
    </div>
  </section>`;
}

export function feedbackPage(domestic, language, values, error, suffix) {
  const t = strings[language];
  const base = domestic ? '/domestic/' : '/';
  const title = error ? t.title : t.received;
  return `<!doctype html><html lang="${language === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Termove</title>
    <link rel="stylesheet" href="${base}styles.css"><link rel="icon" href="${base}favicon.svg"></head>
    <body><main class="container feedback-result">
    ${error ? feedbackForm(domestic, language, values, error, suffix) : `<h1>${t.received}</h1>`}
    <a href="${base}${language === 'zh' ? 'zh' : ''}">${t.home}</a></main></body></html>`;
}
