import test from 'node:test';
import assert from 'node:assert/strict';
import { DeliveryError } from '../cloudflare/delivery-error.js';
import worker from '../cloudflare/_worker.js';
import { createFeedbackHandler } from '../cloudflare/feedback.js';
import { render } from '../src/render.mjs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const screenshots = JSON.parse(await readFile(new URL('../assets/screenshots.json', import.meta.url)));
const origin = 'https://termove.nanmingtech.com';
const ip = '192.0.2.4';
const seed = crypto.randomUUID();
const env = { FEEDBACK_LARK_APP_PASSWORD: seed };
const timestamp = Date.UTC(2026, 11, 6, 18, 23, 45);
const fixed = () => timestamp;
const assets = { fetch(request) {
  const { pathname } = new URL(request.url);
  return new Response(render({ distribution: pathname.startsWith('/domestic/') ? 'domestic' : 'international',
    language: pathname.endsWith('/zh') ? 'zh' : 'en', screenshots }), { headers: { 'Content-Type': 'text/html' } });
} };

function submit(handler, fields = {}, { path = '/feedback/en', headers = {}, config = env } = {}) {
  const request = new Request(new URL(path, origin), { method: 'POST', body: new URLSearchParams(fields),
    headers: { 'cf-connecting-ip': ip, origin, 'user-agent': 'Mozilla/5.0 (Android; Mobile)', ...headers } });
  request.cf = { country: 'SG' };
  return worker.fetch(request, config, {}, handler);
}

test('all built page variants carry a private, native feedback form through submission and refresh', async () => {
  for (const base of ['/', '/domestic/']) {
    for (const language of ['en', 'zh']) {
      const home = base + (language === 'zh' ? 'zh' : '');
      const landing = new Request(origin + home + '?private=secret', { headers: { referer: 'https://t.co/private' } });
      const html = await (await worker.fetch(landing, { ASSETS: assets }, {})).text();
      const form = html.match(/<section id="feedback"[\s\S]*?<\/section>/)[0];
      assert.ok(html.indexOf(form) < html.indexOf('<footer'));
      assert.doesNotMatch(form, /github\.com/);
      assert.match(html, language === 'zh' ? /反馈内容和你留下的邮箱只发到我们的邮箱/ : /go only to our inbox/);
      assert.match(form, /<textarea[^>]+required maxlength="2000"/);
      assert.match(form, /<input[^>]+type="email"/);
      const path = form.match(/<form method="post" action="([^"]+)"/)[1];
      assert.equal(path, base + 'feedback/' + language + '?ref=t.co');
      const sent = [];
      const handler = createFeedbackHandler(mail => sent.push(mail), fixed);
      const result = await submit(handler, { message: 'A first line\r\n再写一行', platform: 'Linux', email: 'visitor@example.invalid' }, { path });
      assert.equal(result.status, 303);
      const location = result.headers.get('location');
      assert.equal(location, base + 'feedback/' + language + '/received');
      for (let i = 0; i < 2; i++) {
        const confirmation = await worker.fetch(new Request(origin + location), env, {}, handler);
        assert.match(confirmation.headers.get('cache-control'), /no-store/);
        const body = await confirmation.text();
        assert.ok(body.includes('href="' + home + '"'));
        assert.match(body, language === 'zh' ? /已收到，谢谢/ : /Feedback received/);
        assert.doesNotMatch(body, /visitor@example|A first line|<script/);
      }
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0], {
        subject: 'Termove 官网反馈 · ' + (base === '/' ? '国际版' : '国内版') + ' · ' + (language === 'zh' ? '中文' : 'English'),
        text: '平台：Linux\n联系邮箱：visitor@example.invalid\n页面：' + home + '\n时间：7 Dec 2026, 02:23:45 (Asia/Singapore, UTC+08:00)\n来源：X (t.co)\n国家：SG\n设备：mobile\n\n反馈内容\nA first line\n再写一行',
        reply_to: 'visitor@example.invalid',
      });
    }
  }
});

test('field errors retain the escaped draft and the selected platform, without delivery', async () => {
  let calls = 0;
  const handler = createFeedbackHandler(() => calls++);
  const draft = '<b>terminal & files</b>';
  for (const [fields, status, hint] of [
    [{ message: ' \n ' }, 422, '请填写反馈内容'],
    [{ message: '界'.repeat(2001) }, 422, '超过 2000 字'],
    [{ email: 'bad' }, 422, '有效的联系邮箱'],
    [{ email: 'visitor@example.invalid\r\nBcc: extra@example.invalid' }, 422, '有效的联系邮箱'],
    [{ email: 'first@example.invalid,second@example.invalid' }, 422, '有效的联系邮箱'],
    [{ platform: 'Something else' }, 422, '列表中选择'],
    [{ website: 'filled' }, 429, '暂时没发出去'],
  ]) {
    const response = await submit(handler, { message: draft, platform: 'Linux', ...fields }, { path: '/domestic/feedback/zh?utm_source=x' });
    assert.equal(response.status, status);
    const body = await response.text();
    assert.ok(body.includes(hint));
    assert.ok(body.includes('action="/domestic/feedback/zh?utm_source=x"'));
    if (!fields.message) assert.ok(body.includes('&lt;b&gt;terminal &amp; files&lt;/b&gt;'));
    else assert.ok(body.includes(fields.message));
    if (!fields.platform) assert.match(body, /value="Linux" selected/);
    assert.doesNotMatch(body, /<b>terminal|<script/);
  }
  assert.equal(calls, 0);
});

test('only validated fields reach the transport and markup stays plain text', async () => {
  const sent = [];
  const handler = createFeedbackHandler((mail, key) => {
    assert.match(key, /^[0-9a-f]{64}$/);
    sent.push(mail);
  }, fixed);
  const response = await submit(handler, {
    message: 'v0.14.17\nSubject: new\nTo: extra\n<a href="https://example.invalid">another site</a>\u202e',
    subject: 'override', to: 'override', from: 'override', bcc: 'override', html: '<b>override</b>',
  });
  assert.equal(response.status, 303);
  assert.equal(sent.length, 1);
  const [payload] = sent;
  assert.deepEqual(Object.keys(payload).sort(), ['subject', 'text']);
  assert.equal(payload.subject, 'Termove 官网反馈 · 国际版 · English');
  assert.ok(payload.text.endsWith('v0.14.17\nSubject: new\nTo: extra\n<a href="https[://]example[.]invalid">another site</a>'));
  assert.doesNotMatch(payload.text, /192\.0\.2\.4|Mozilla|override/);
});

test('concurrent posts share a source limit across editions and languages until the next window', async () => {
  const keys = [];
  let time = timestamp;
  const handler = createFeedbackHandler((_, key) => keys.push(key), () => time);
  const post = path => submit(handler, { message: '界'.repeat(2000) }, { path, headers: { 'x-forwarded-for': crypto.randomUUID() } });
  const responses = await Promise.all([post('/feedback/en'), post('/domestic/feedback/zh'), post('/feedback/zh')]);
  assert.deepEqual(responses.map(r => r.status).sort(), [303, 429, 429]);
  assert.equal(keys.length, 1);
  // A fresh isolate supplies the provider with the very same deduplication key.
  const other = createFeedbackHandler((_, key) => keys.push(key), () => time);
  await submit(other, { message: 'Different draft' });
  assert.equal(keys[1], keys[0]);
  time += 60000;
  assert.equal((await post('/feedback/en')).status, 303);
  assert.notEqual(keys[2], keys[0]);
  assert.equal((await submit(handler, { message: 'Another visitor' }, { headers: { 'cf-connecting-ip': '192.0.2.5' } })).status, 303);
  assert.notEqual(keys[3], keys[2]);
});

test('missing settings, rejection and timeout return a private retry page with the draft', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const fields = { message: 'My draft', email: 'visitor@example.invalid' };
  async function check(response) {
    assert.equal(response.status, 503);
    const html = await response.text();
    for (const value of ['Please try again later', 'My draft', fields.email]) assert.ok(html.includes(value));
    for (const value of ['hello@nanmingtech.com', seed, 'private service details']) assert.ok(!html.includes(value));
    assert.match(response.headers.get('Cache-Control'), /no-store/);
  }
  await check(await submit(createFeedbackHandler(), fields, { config: {} }));
  for (const reason of ['rejected', 'timeout']) {
    const handler = createFeedbackHandler(() => { throw new DeliveryError('smtp_auth', reason); });
    await check(await submit(handler, fields));
  }
  assert.deepEqual(log.mock.calls.map(call => JSON.parse(call.arguments[0])), [
    { event: 'feedback_failure', stage: 'mail_credentials', reason: 'missing' },
    { event: 'feedback_failure', stage: 'smtp_auth', reason: 'rejected' },
    { event: 'feedback_failure', stage: 'smtp_auth', reason: 'timeout' },
  ]);
});

test('read-only probes, cross-site posts, unexpected body types and oversized requests cannot send mail', async () => {
  let calls = 0;
  const handler = createFeedbackHandler(() => calls++);
  for (const method of ['GET', 'HEAD', 'PUT']) {
    const result = await worker.fetch(new Request(origin + '/feedback/en', { method }), env, {}, handler);
    assert.equal(result.status, 405);
    assert.equal(result.headers.get('allow'), 'POST');
  }
  assert.equal((await submit(handler, { message: 'Test' }, { headers: { origin: 'https://example.invalid' } })).status, 403);
  assert.equal((await submit(handler, { message: 'Test' }, { headers: { 'content-type': 'application/json' } })).status, 415);
  assert.equal((await submit(handler, { message: 'x'.repeat(65537) })).status, 413);
  assert.equal(calls, 0);
});

test('even when mail settings exist in the shell, both static builds exclude their values', async t => {
  const settings = env;
  const temp = await mkdtemp(join(tmpdir(), 'termove-feedback-build-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const builder = new URL('../scripts/build.mjs', import.meta.url).href;
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { build } from ${JSON.stringify(builder)};
    for (const edition of ['international', 'domestic']) await build(edition, process.argv[1]);
  `, temp], { env: { ...process.env, ...settings } });
  for (const file of await readdir(temp, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const bytes = await readFile(join(file.parentPath ?? file.path, file.name));
    for (const value of Object.values(settings)) assert.ok(!bytes.includes(value), file.name);
  }
});

test('an open form on a previous domain still submits the draft once', async () => {
  for (const hostname of ['termbay.nanmingtech.com', 'waddle.nanmingtech.com']) {
    const previous = 'https://' + hostname;
    const mail = [];
    const handler = createFeedbackHandler(async message => mail.push(message), fixed);
    const response = await submit(handler, { message: 'Already typed' }, {
      path: previous + '/domestic/feedback/zh', headers: { origin: previous },
    });
    assert.equal(response.status, 303);
    assert.equal(mail.length, 1);
    assert.match(mail[0].text, /Already typed/);
    const receipt = await worker.fetch(new Request(previous + response.headers.get('Location')), env, {});
    assert.equal(receipt.status, 301);
    assert.equal(receipt.headers.get('Location'), origin + '/domestic/feedback/zh/received');
  }
});

test('cross-isolate cache hits return 429 without error logs, pre-DATA failures allow retry, and IPv6 shares /64 limits', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const dupHandler = createFeedbackHandler(() => {
    throw new DeliveryError('cache', 'already attempted');
  }, fixed);
  const dupResp = await submit(dupHandler, { message: 'Duplicate from second isolate' });
  assert.equal(dupResp.status, 429);
  assert.equal(log.mock.calls.length, 0);

  let attempts = 0;
  const retryHandler = createFeedbackHandler(() => {
    attempts++;
    if (attempts === 1) throw new DeliveryError('smtp_auth', 'rejected');
  }, fixed);
  assert.equal((await submit(retryHandler, { message: 'First try fails auth' })).status, 503);
  assert.equal((await submit(retryHandler, { message: 'Immediate retry succeeds' })).status, 303);
  assert.equal(attempts, 2);

  const ipv6Keys = [];
  const ipv6Handler = createFeedbackHandler((_, key) => ipv6Keys.push(key), fixed);
  const r1 = await submit(ipv6Handler, { message: 'From v6 host 1' }, { headers: { 'cf-connecting-ip': '2001:db8:abcd:1::1' } });
  const r2 = await submit(ipv6Handler, { message: 'From v6 host 2 in same /64' }, { headers: { 'cf-connecting-ip': '2001:db8:abcd:1::9999' } });
  assert.equal(r1.status, 303);
  assert.equal(r2.status, 429);
  assert.equal(ipv6Keys.length, 1);
});
