// Source: nanming/lib/visit.js. Keep the shared dataset layout in sync.
// Turn one page request into a visit record for Workers Analytics Engine.
// Recorded: site, page, referring site, utm tags, country/city, browser family,
// operating system, device type, known-crawler name and preferred language.
// Never recorded: IP address, full user agent, cookies or any identifier.

const AI_AND_SEARCH = [
  // More specific hosts first.
  [/(^|\.)gemini\.google\.com$/, "Gemini"],
  [/(^|\.)yiyan\.baidu\.com$/, "ERNIE"],
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$/, "ChatGPT"],
  [/(^|\.)perplexity\.ai$/, "Perplexity"],
  [/(^|\.)claude\.ai$/, "Claude"],
  [/(^|\.)copilot\.microsoft\.com$/, "Copilot"],
  [/(^|\.)deepseek\.com$/, "DeepSeek"],
  [/(^|\.)(kimi\.com|kimi\.moonshot\.cn)$/, "Kimi"],
  [/(^|\.)doubao\.com$/, "Doubao"],
  [/(^|\.)tongyi\.aliyun\.com$/, "Tongyi"],
  [/(^|\.)google\.[a-z.]+$/, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)baidu\.com$/, "Baidu"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yandex\.[a-z.]+$/, "Yandex"],
  [/(^|\.)(x\.com|t\.co|twitter\.com)$/, "X"],
  [/(^|\.)github\.com$/, "GitHub"],
  [/(^|\.)xiaohongshu\.com$/, "Xiaohongshu"],
  [/(^|\.)nanmingtech\.com$/, "Nanming sites"],
];

const BOTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot",
  "PerplexityBot", "Perplexity-User", "Google-Extended", "Googlebot", "bingbot", "Bytespider",
  "Baiduspider", "YandexBot", "Applebot", "DuckDuckBot", "meta-externalagent",
  "facebookexternalhit", "Twitterbot", "Slackbot", "Discordbot", "TelegramBot", "WhatsApp",
];

const clip = (value, max = 100) => String(value || "").slice(0, max);

export function sourceOf(host, utmSource) {
  if (utmSource) return clip(utmSource.toLowerCase(), 60);
  if (!host) return "direct";
  for (const [pattern, name] of AI_AND_SEARCH) if (pattern.test(host)) return name;
  return host;
}

export function botOf(ua) {
  for (const name of BOTS) if (ua.toLowerCase().includes(name.toLowerCase())) return name;
  if (/bot|crawler|spider|curl|wget|python-requests|httpclient|headless|scrapy|go-http/i.test(ua)) return "other-bot";
  return "";
}

export function browserOf(ua) {
  if (/MicroMessenger/i.test(ua)) return "WeChat";
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\/|CriOS\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "other";
}

export function osOf(ua) {
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Linux|CrOS/.test(ua)) return "Linux";
  return "other";
}

export function deviceOf(ua) {
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "tablet";
  if (/Mobi|iPhone|iPod/.test(ua)) return "mobile";
  return "desktop";
}

export function describeVisit(request, site) {
  const url = new URL(request.url);
  const ua = request.headers.get("user-agent") || "";
  let refHost = "";
  try {
    const ref = new URL(request.headers.get("referer") || "");
    if (ref.hostname !== url.hostname) refHost = ref.hostname.toLowerCase();
  } catch { /* no or invalid referrer */ }
  const utm = (name) => clip(url.searchParams.get(name), 60);
  const cf = request.cf || {};
  const lang = clip((request.headers.get("accept-language") || "").split(",")[0].trim(), 20);
  return {
    indexes: [clip(site, 32)],
    blobs: [
      clip(site, 32),            // blob1  site
      clip(url.pathname, 200),   // blob2  page
      clip(refHost),             // blob3  referring host ("" = none or same site)
      sourceOf(refHost, utm("utm_source")), // blob4 source label
      utm("utm_source"),         // blob5
      utm("utm_medium"),         // blob6
      utm("utm_campaign"),       // blob7
      clip(cf.country, 8),       // blob8  country code
      clip(cf.region, 60),       // blob9  region
      clip(cf.city, 60),         // blob10 city
      browserOf(ua),             // blob11
      osOf(ua),                  // blob12
      deviceOf(ua),              // blob13
      botOf(ua),                 // blob14 crawler name ("" = person)
      lang,                      // blob15 first Accept-Language entry
    ],
    doubles: [1],
  };
}
