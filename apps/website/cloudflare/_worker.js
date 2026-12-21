import { routes, siteOrigin, statisticsVersions, tag } from '../src/downloads.mjs';
import { notFound } from '../src/not-found.mjs';
import { normalizeClientSource } from './client-source.js';
import { describeVisit } from './visit.js';
import { receiveUsage } from './usage.js';
import { createFeedbackHandler } from './feedback.js';

const handleFeedback = createFeedbackHandler();
const telemetryWindowMs = 60_000;
const telemetryLimitPerSource = 60;
let telemetrySlot = -1;
let telemetryCounts = new Map();

function telemetryRateLimited(request, bucket, now = Date.now) {
  const source = normalizeClientSource(request.headers.get('cf-connecting-ip'));
  if (!source) return false;
  const slot = Math.floor(now() / telemetryWindowMs);
  if (slot !== telemetrySlot) {
    telemetrySlot = slot;
    telemetryCounts = new Map();
  }
  const key = `${bucket}:${source}`;
  const count = telemetryCounts.get(key) || 0;
  if (count >= telemetryLimitPerSource || telemetryCounts.size >= 10000) {
    return true;
  }
  telemetryCounts.set(key, count + 1);
  return false;
}
const feedbackRoute = /^\/(domestic\/)?feedback\/(en|zh)(\/received)?$/;
const landingPage = /^\/(?:domestic\/)?(?:index\.html|zh(?:\.html)?)?$/;
const pagePaths = new Set(['/', '/zh', '/domestic/', '/domestic/zh']);
const discoveryPaths = new Set(['/robots.txt', '/llms.txt', '/sitemap.xml']);
const privateCache = 'private, no-store, no-transform';

// Only carry public campaign labels. Arbitrary query values can be personal IDs.
const campaigns = {
  utm_source: new Set(['xiaohongshu', 'xhs', 'rednote', 'x', 'twitter', 'google', 'bing', 'baidu', 'github', 'wechat', 'newsletter']),
  utm_medium: new Set(['social', 'organic', 'referral', 'email', 'cpc', 'paid', 'post']),
  utm_campaign: new Set(['launch', 'termbay', 'termove', tag]),
};

function referringHost(value) {
  try {
    const url = new URL(value);
    // Omit IP literals, local addresses and everything after the hostname.
    if (/^https?:$/.test(url.protocol) && /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname)) return url.hostname;
  } catch { /* absent or malformed */ }
  return '';
}

function attribution(request, url) {
  const params = new URLSearchParams();
  const ref = referringHost(request.headers.get('referer'));
  const carried = url.searchParams.get('ref') || '';
  const host = ref && ref !== url.hostname ? ref : referringHost('https://' + carried);
  if (host && host !== url.hostname) params.set('ref', host);
  for (const [key, allowed] of Object.entries(campaigns)) {
    const value = url.searchParams.get(key)?.toLowerCase();
    if (allowed.has(value)) params.set(key, value);
  }
  return params;
}

function recordVisit(request, env, url, site) {
  const params = attribution(request, url);
  const headers = new Headers({ 'user-agent': request.headers.get('user-agent') || '' });
  const lang = (request.headers.get('accept-language') || '').split(',')[0].trim();
  if (/^[a-z]{2,3}(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?$/i.test(lang)) headers.set('accept-language', lang);
  if (params.has('ref')) headers.set('referer', 'https://' + params.get('ref'));
  const visitUrl = new URL(url.pathname, url.origin);
  visitUrl.search = params.toString();
  return env.VISITS.writeDataPoint(describeVisit({ url: visitUrl.href, headers, cf: request.cf }, site));
}

function count(request, env, ctx, url, site) {
  if (env.VISITS && url.origin === siteOrigin && request.method === 'GET') {
    ctx.waitUntil(Promise.resolve().then(() => recordVisit(request, env, url, site)).catch(() => {}));
  }
}

async function serve(request, env, ctx, submitFeedback) {
  const url = new URL(request.url);
  if (url.pathname === '/api/usage') {
    if (url.origin !== siteOrigin || url.search) return new Response(null, {status:404});
    if (request.method === 'POST' && telemetryRateLimited(request, 'usage')) {
      return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    }
    return receiveUsage(request, env);
  }
  if (url.pathname.startsWith('/api/first-open/')) {
    const match = /^\/api\/first-open\/([^/]+)\/(android\/(?:domestic|international)|(?:windows|macos|linux)\/desktop)$/.exec(url.pathname);
    if (!match || !statisticsVersions.has(match[1]) || url.origin !== siteOrigin || url.search) return new Response(null, { status: 404 });
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    if (telemetryRateLimited(request, 'first-open')) {
      return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    }
    if (request.headers.has('Transfer-Encoding') || Number(request.headers.get('Content-Length')) > 0) {
      return new Response(null, { status: 400 });
    }
    const [platform, edition] = match[2].split('/');
    try {
      await env.VISITS.writeDataPoint({ indexes: ['termove-first-open'], blobs: [platform, match[1], edition], doubles: [1] });
      return new Response(null, { status: 204 });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  const feedback = feedbackRoute.exec(url.pathname);
  if (['termbay.nanmingtech.com', 'waddle.nanmingtech.com'].includes(url.hostname)) {
    if (feedback && request.method === 'POST') return submitFeedback(request, env, feedback, attribution(request, url));
    const path = url.pathname.replace(/^(\/(?:domestic\/)?)index\.html$/, '$1')
      .replace(/^(\/(?:domestic\/)?zh)\.html$/, '$1').replace(/^\/domestic$/, '/domestic/');
    return Response.redirect(siteOrigin + path + url.search, 301);
  }
  if (feedback) return submitFeedback(request, env, feedback, attribution(request, url));
  if (/^\/(?:domestic\/)?download(?:\/|$)/.test(url.pathname)) {
    const route = routes.get(url.pathname);
    if (!route) return new Response(notFound(url.pathname.startsWith('/domestic/')), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': privateCache } });
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    count(request, env, ctx, url, route.site);
    return new Response(null, { status: 302, headers: {
      Location: route.destination, 'Cache-Control': privateCache, 'Referrer-Policy': 'no-referrer',
    } });
  }

  if (request.method !== 'GET' || !landingPage.test(url.pathname)) {
    const asset = await env.ASSETS.fetch(request);
    if (asset.status === 200 && discoveryPaths.has(url.pathname)) count(request, env, ctx, url, 'termove');
    if (asset.status !== 404) return asset;
    // Pages does not apply _headers to its fallback 404 on every edge.
    const headers = new Headers(asset.headers);
    headers.set('Cache-Control', privateCache);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    for (const key of ['content-length', 'content-encoding', 'etag']) headers.delete(key);
    return new Response(request.method === 'HEAD' ? null : notFound(url.pathname.startsWith('/domestic/')), { status: 404, headers });
  }
  const params = attribution(request, url);
  const assetRequest = new Request(request);
  // The static file's validators do not describe the attributed page body.
  for (const key of ['if-none-match', 'if-modified-since', 'range']) assetRequest.headers.delete(key);
  const asset = await env.ASSETS.fetch(assetRequest);
  if (asset.status !== 200 || !asset.headers.get('content-type')?.includes('text/html')) return asset;
  if (pagePaths.has(url.pathname)) count(request, env, ctx, url, url.pathname.startsWith('/domestic/') ? 'termove-cn' : 'termove');
  const headers = new Headers(asset.headers);
  headers.set('Cache-Control', privateCache);
  if (!params.size && url.origin === siteOrigin) return new Response(asset.body, { headers });
  for (const key of ['etag', 'last-modified', 'content-length', 'content-encoding']) headers.delete(key);
  const suffix = params.size ? '?' + params.toString().replaceAll('&', '&amp;') : '';
  // Only links generated by our renderer. Keep alternate-language metadata and assets static.
  const html = (await asset.text()).replace(/(<a\b[^>]*? href=")([^"]+)"/g, (match, prefix, href) => {
    // Static files also work over file://. On a preview host, keep downloads local.
    if (href.startsWith(siteOrigin + '/') && routes.has(href.slice(siteOrigin.length))) {
      return prefix + url.origin + href.slice(siteOrigin.length) + suffix + '"';
    }
    if (href === './zh' || href === './') return prefix + href + suffix + '"';
    return match;
  });
  const attributed = html.replace(/(<form method="post" action=")(\/(?:domestic\/)?feedback\/(?:en|zh))"/g,
    (_, prefix, path) => prefix + path + suffix + '"');
  return new Response(attributed, { headers });
}

export default {
  async fetch(request, env, ctx, submitFeedback = handleFeedback) {
    const response = await serve(request, env, ctx, submitFeedback);
    if (!new URL(request.url).hostname.endsWith('.pages.dev')) return response;
    const marked = new Response(response.body, response);
    marked.headers.set('X-Robots-Tag', 'noindex');
    return marked;
  },
};
