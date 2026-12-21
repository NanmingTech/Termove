import { DeliveryError } from './delivery-error.js';
import { normalizeClientSource } from './client-source.js';
import { feedbackLimit, feedbackPage, platforms } from '../src/feedback.mjs';
import { sendLark } from './lark.js';
import { deviceOf, sourceOf } from './visit.js';

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store, no-transform',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const encoder = new TextEncoder();
const windowMs = 60_000;
const maxBodyBytes = 64 * 1024;
const mailbox = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && value.indexOf('@') <= 64 && !/\s/.test(value) && mailbox.test(value);
}

async function readFields(request) {
  if (Number(request.headers.get('content-length')) > maxBodyBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return new URLSearchParams();
  const decoder = new TextDecoder();
  let length = 0, body = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBodyBytes) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
  return new URLSearchParams(body + decoder.decode());
}

function validate({ message, email, platform }) {
  if (!message.trim()) return 'empty';
  if (message.length > feedbackLimit) return 'long';
  if (email && !validEmail(email)) return 'invalidEmail';
  if (platform && !platforms.includes(platform)) return 'invalidPlatform';
  return '';
}

function emailText(message) {
  // Remove terminal/direction controls. Break URL schemes and domain dots even in
  // clients that turn bare URLs in text/plain into clickable links.
  return message.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/:\/\//g, '[://]')
    .replace(/[\p{L}\p{N}.-]+/gu, word => /\.\p{L}{2,63}(?:\.|$)/u.test(word)
      ? word.replace(/\.(?=[\p{L}\p{N}-])/gu, '[.]') : word);
}

async function sendEmail(mail, key, password) {
  const { connect } = await import('cloudflare:sockets').catch(() => {
    throw new DeliveryError('smtp_module', 'unavailable');
  });
  return sendLark(mail, key, password, connect, caches.default);
}

// Reject repeat submissions in the isolate before contacting the mail server.
export function createFeedbackHandler(deliver = sendEmail, now = Date.now) {
  let currentWindow, seen = new Set();
  return async function handleFeedback(request, env, route, attribution) {
    const [, domesticPrefix, language, received] = route;
    const domestic = Boolean(domesticPrefix);
    const url = new URL(request.url);
    const suffix = attribution.size ? '?' + attribution : '';
    const values = {};
    const page = (status, error) => new Response(feedbackPage(domestic, language, values, error, suffix), { status, headers });
    const methodError = allow => new Response(null, { status: 405, headers: { ...headers, Allow: allow } });
    if (received) {
      if (request.method === 'HEAD') return new Response(null, { headers });
      return request.method === 'GET' ? page(200) : methodError('GET, HEAD');
    }
    if (request.method !== 'POST') return methodError('POST');
    if ((request.headers.has('origin') && request.headers.get('origin') !== url.origin) ||
        request.headers.get('sec-fetch-site') === 'cross-site') return page(403, 'retry');
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') return page(415, 'retry');

    let stage = 'form_read';
    let reservedKey = '';
    try {
      const fields = await readFields(request);
      if (!fields) return page(413, 'long');
      values.message = (fields.get('message') || '').replace(/\r\n?/g, '\n');
      values.email = fields.get('email') || '';
      values.platform = fields.get('platform') || '';
      if (fields.get('website')) return page(429, 'retry');
      const error = validate(values);
      if (error) return page(422, error);

      const ip = request.headers.get('cf-connecting-ip');
      const sourceId = normalizeClientSource(ip);
      const signingKey = env.FEEDBACK_LARK_APP_PASSWORD;
      if (!sourceId) throw new DeliveryError('source_ip', 'missing');
      if (!signingKey) throw new DeliveryError('mail_credentials', 'missing');
      stage = 'rate_limit';
      const timestamp = now();
      const slot = Math.floor(timestamp / windowMs);
      const secret = await crypto.subtle.importKey('raw', encoder.encode(signingKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const signature = await crypto.subtle.sign('HMAC', secret, encoder.encode(`termove-feedback/${slot}/${sourceId}`));
      const key = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
      if (slot !== currentWindow) {
        seen = new Set();
        currentWindow = slot;
      }
      if (seen.has(key) || seen.size >= 10000) return page(429, 'retry');
      seen.add(key);
      reservedKey = key;

      stage = 'compose';
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', dateStyle: 'medium', timeStyle: 'medium' }).format(timestamp);
      const host = attribution.get('ref');
      const source = sourceOf(host, attribution.get('utm_source'));
      const mail = {
        subject: `Termove 官网反馈 · ${domestic ? '国内版' : '国际版'} · ${language === 'zh' ? '中文' : 'English'}`,
        text: [
          '平台：' + (values.platform || '—'), '联系邮箱：' + (values.email || '—'),
          '页面：' + (domestic ? '/domestic/' : '/') + (language === 'zh' ? 'zh' : ''),
          '时间：' + time + ' (Asia/Singapore, UTC+08:00)',
          '来源：' + (host && host !== source ? `${source} (${host})` : source),
          '国家：' + (request.cf?.country || '—'), '设备：' + deviceOf(request.headers.get('user-agent') || ''),
          '', '反馈内容', emailText(values.message),
        ].join('\n'),
      };
      if (values.email) mail.reply_to = values.email;
      stage = 'smtp_delivery';
      await deliver(mail, key, signingKey);
      return new Response(null, { status: 303, headers: { ...headers, Location: url.pathname + '/received' } });
    } catch (error) {
      const diagnostic = error instanceof DeliveryError ? error.diagnostic : { stage, reason: 'error' };
      if (diagnostic.stage === 'cache' && diagnostic.reason === 'already attempted') {
        return page(429, 'retry');
      }
      if (reservedKey && diagnostic.stage !== 'smtp_message' && diagnostic.stage !== 'cache') {
        seen.delete(reservedKey);
      }
      console.error(JSON.stringify({ event: 'feedback_failure', ...diagnostic }));
      return page(503, 'retry');
    }
  };
}
