import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import worker from '../cloudflare/_worker.js';
import { downloadGroups, releaseFilename, routes } from '../src/downloads.mjs';
import { report } from '../scripts/downloads.mjs';

const origin = 'https://termove.nanmingtech.com';
const path = '/download/en/v0.14.17/Termove-domestic-debug.apk';
test('single APK uses the Codex asset on existing tags and the public name on new tags', () => {
  const name = 'Termove-Android-arm64.apk';
  const old = 'Termove-international-debug.apk';
  for (const base of ['', '/domestic']) {
    for (const language of ['en', 'zh']) {
      const prefix = `${base}/download/${language}/v0.4.1/`;
      assert.ok(routes.get(prefix + name).destination.endsWith('/v0.4.1/' + old));
      assert.ok(routes.get(prefix + 'Termove-domestic-debug.apk').destination.endsWith('/v0.4.1/Termove-domestic-debug.apk'));
      const msi = 'Termove-win32-x64-0.4.1.msi';
      assert.ok(routes.get(prefix + msi).destination.endsWith('/v0.4.1/' + msi));
    }
  }
  assert.equal(releaseFilename(name, 'v0.4.1'), old);
  assert.equal(releaseFilename(name, 'v0.4.2'), name);
  assert.deepEqual(downloadGroups('v0.4.2').find(([platform]) => platform === 'android')[1], [['androidApk', name]]);
});

test('first open records only the published build dimensions on the production origin', async () => {
  const points = [];
  const env = { VISITS: { writeDataPoint: point => points.push(point) }, ASSETS: { fetch: () => new Response(null, { status: 404 }) } };
  const route = '/api/first-open/0.1.1/android/domestic';
  const request = (url, method = 'POST') => worker.fetch(new Request(url, {
    method, headers: { 'CF-Connecting-IP': '192.0.2.4', Cookie: 'private=1' },
  }), env, {});
  assert.equal((await request(origin + route)).status, 204);
  assert.equal((await request(origin + route, 'GET')).status, 405);
  for (const url of [origin + route + '?id=abc', origin + route.replace('android', 'windows'),
    origin + route.replace('0.1.1', '1.2.3'), 'https://preview.pages.dev' + route]) {
    assert.equal((await request(url)).status, 404);
  }
  assert.deepEqual(points, [{ indexes: ['termove-first-open'], blobs: ['android', '0.1.1', 'domestic'], doubles: [1] }]);
  for (const version of ['0.2.0', '0.3.0']) {
    assert.equal((await request(origin + route.replace('0.1.1', version))).status, 204);
    assert.deepEqual(points.at(-1), { indexes: ['termove-first-open'], blobs: ['android', version, 'domestic'], doubles: [1] });
  }
  for (const pair of ['android/international', 'macos/desktop', 'windows/desktop', 'linux/desktop']) {
    assert.equal((await request(origin + route.replace('android/domestic', pair))).status, 204);
  }
  assert.equal((await request(origin + '/api/first-open/0.5.0/windows/desktop')).status, 204);
  const previous = '/download/en/v0.1.0/Termove-international-debug.apk';
  const redirect = await request(origin + previous, 'HEAD');
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('Location'), 'https://github.com/NanmingTech/Termove-Releases/releases/download/v0.1.0/Termove-international-debug.apk');
  for (const tag of ['v0.1.1', 'v0.2.0']) {
    const prior = await request(origin + previous.replace('v0.1.0', tag), 'HEAD');
    assert.equal(prior.status, 302);
    assert.equal(prior.headers.get('Location'), redirect.headers.get('Location').replace('v0.1.0', tag));
  }
});
const assets = { fetch(request) {
  const pagePath = new URL(request.url).pathname;
  const download = pagePath === '/zh' ? path.replace('/en/', '/zh/') : path;
  return new Response(`<a href="${origin}${download}">APK</a><a href="./zh">中文</a>`, {
    headers: { 'Content-Type': 'text/html', 'Content-Length': '100', ETag: '"static"' },
  });
} };
function visit(url, { headers, method, write, cf } = {}) {
  const pending = [];
  const request = new Request(new URL(url, origin), { method, headers });
  request.cf = cf;
  return { response: worker.fetch(request, { ASSETS: assets, VISITS: { writeDataPoint: write } },
    { waitUntil: task => pending.push(task) }), pending };
}

test('external landing, language switch and repeat clicks keep only the shared visit fields', async () => {
  const landing = await visit('/?utm_medium=social&utm_campaign=launch&click_id=tracking-id', {
    headers: { referer: 'https://www.xiaohongshu.com/path/private?id=secret' },
  }).response;
  assert.match(landing.headers.get('Cache-Control'), /private, no-store/);
  assert.equal(landing.headers.get('etag'), null);
  const html = await landing.text();
  assert.doesNotMatch(html, /secret|tracking-id|private|click_id/);
  const languageLink = html.match(/href="(\.\/zh[^"]+)"/)[1].replaceAll('&amp;', '&');
  const translated = await visit(languageLink, { headers: { referer: origin + '/' } }).response;
  const click = (await translated.text()).match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&');
  const records = [];
  for (let i = 0; i < 2; i++) {
    const { response, pending } = visit(click, {
      headers: { referer: origin + '/zh', cookie: 'private=secret', 'cf-connecting-ip': '192.0.2.3',
        'user-agent': 'Mozilla/5.0 (Linux; Android; Mobile) Chrome/100.0 secret', 'accept-language': 'zh-CN,en' },
      cf: { country: 'SG', region: 'Central', city: 'Singapore' }, write: point => records.push(point),
    });
    assert.equal((await response).status, 302);
    await Promise.all(pending);
  }
  assert.equal(records.length, 2);
  for (const record of records) assert.deepEqual(record, {
    indexes: ['termove'], doubles: [1], blobs: ['termove', path.replace('/en/', '/zh/'), 'www.xiaohongshu.com', 'Xiaohongshu',
      '', 'social', 'launch', 'SG', 'Central', 'Singapore', 'Chrome', 'Android', 'mobile', '', 'zh-CN'],
  });
});

test('UTM source, bot classification and privacy on direct download requests', async () => {
  for (const source of ['x', 'user@example.com']) {
    const records = [];
    const { response, pending } = visit(path + '?utm_source=' + source, {
      headers: { referer: 'http://192.0.2.3/private', 'user-agent': 'Googlebot/2.1 (private)' },
      write: point => records.push(point),
    });
    assert.equal((await response).status, 302);
    await Promise.all(pending);
    assert.equal(records.length, 1);
    const { blobs } = records[0];
    assert.equal(blobs[2], '');
    assert.equal(blobs[3], source === 'x' ? 'x' : 'direct');
    assert.equal(blobs[13], 'Googlebot');
    assert.doesNotMatch(JSON.stringify(blobs), /192\.0|2\.1|private|example/);
  }
});

test('only listed routes redirect, HEAD does not count, legacy domain takes precedence', async () => {
  for (const url of ['/download', path + '/more', path.replace('/en/', '/xx/'), path.replace('0.14', '0.15'),
    '/download/https://example.com', path.replace('Termove', '%2FTermove'), '/domestic' + path.replace('-domestic', '-international')]) {
    const { response, pending } = visit(url);
    const result = await response;
    assert.equal(result.status, 404, url);
    assert.equal(result.headers.get('Location'), null);
    assert.match(await result.text(), /页面不存在/);
    assert.equal(pending.length, 0);
  }
  for (const [url, method, status] of [[path, 'HEAD', 302], [path, 'POST', 405],
    ['https://waddle.nanmingtech.com/zh.html?q=1', 'GET', 301]]) {
    const { response, pending } = visit(url, { method });
    const result = await response;
    assert.equal(result.status, status);
    if (status === 301) assert.equal(result.headers.get('Location'), origin + '/zh?q=1');
    assert.equal(pending.length, 0);
  }
});

test('sync errors, rejected writes and stalled analytics never hold up the redirect', { timeout: 2000 }, async () => {
  for (const write of [() => { throw Error(); }, () => Promise.reject(Error()), () => new Promise(() => {})]) {
    const { response } = visit(path + '?url=https://example.com', { write });
    const result = await response;
    assert.equal(result.status, 302);
    assert.equal(result.headers.get('Location'), 'https://github.com/NanmingTech/Termove-Releases/releases/download/v0.14.17/TermBay-domestic-debug.apk');
  }
});

test('report filters both sites and time window, combines package counts and contacts GitHub without a token', async t => {
  const log = t.mock.method(console, 'log', () => {});
  for (const bots of [false, true]) {
    const calls = [];
    await report(9, bots, 'test-only', async (url, options) => {
      calls.push(url);
      if (url.startsWith('https://api.github.com/')) {
        assert.equal(options.headers.Authorization, undefined);
        return Response.json({ assets: [{ name: 'Termove-Android-arm64.apk', download_count: 31 }] });
      }
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, 'Bearer test-only');
      assert.match(options.body, /INTERVAL '9' DAY/);
      assert.match(options.body, /index1 IN \('termove-cn', 'termbay-cn'\)/);
      assert.ok(options.body.includes(`blob14 ${bots ? '!=' : '='} ''`));
      return Response.json({ data: options.body.includes('blob2 AS path') ?
        [{ path, clicks: 2 }, { path: '/domestic' + path.replace('Termove-', 'TermBay-'), clicks: 4 }] : [] });
    });
    assert.equal(calls.length, 5);
  }
  const output = log.mock.calls.map(call => call.arguments[0]).join('\n');
  for (const part of ['people', 'crawlers', 'By day', 'By package', 'By source', 'By country',
    'v0.14.17/TermBay-domestic-debug.apk\t6', 'Termove-Android-arm64.apk\t31']) assert.ok(output.includes(part));
  assert.ok(!output.includes('test-only'));
});

test('missing token has an actionable error without a stack', () => {
  const cli = fileURLToPath(new URL('../scripts/downloads.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli], { encoding: 'utf8', env: { HOME: '/nonexistent-termove-test' } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Account Analytics Read.*chmod 600/);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});

test('historical bookmarks and campaign tags survive the domain change', async () => {
  const legacyPath = path.replace('Termove-', 'TermBay-');
  const query = '?utm_campaign=termbay';
  for (const host of ['termbay', 'waddle']) {
    for (const [old, canonical] of [['/index.html', '/'], ['/zh.html', '/zh'], ['/domestic', '/domestic/'],
      ['/domestic/index.html', '/domestic/'], ['/domestic/zh.html', '/domestic/zh'], ['/missing', '/missing'], [legacyPath, legacyPath]]) {
      const { response, pending } = visit('https://' + host + '.nanmingtech.com' + old + query);
      assert.equal((await response).headers.get('Location'), origin + canonical + query);
      assert.equal(pending.length, 0);
    }
  }
  const records = [];
  const { response, pending } = visit(legacyPath + query, { write: record => records.push(record) });
  assert.equal((await response).headers.get('Location'), 'https://github.com/NanmingTech/Termove-Releases/releases/download/v0.14.17/TermBay-domestic-debug.apk');
  await Promise.all(pending);
  assert.equal(records.length, 1);
  assert.equal(records[0].blobs[6], 'termbay');
});

test('successful landing and discovery GETs each count once with sanitized source and crawler fields', async () => {
  const cases = [['/', 'Googlebot'], ['/zh', 'Claude-SearchBot'], ['/domestic/', ''], ['/domestic/zh', 'bingbot'],
    ['/robots.txt', 'Baiduspider'], ['/llms.txt', 'ChatGPT-User'], ['/sitemap.xml', 'PerplexityBot']];
  for (const [path, bot] of cases) {
    const records = [];
    const { response, pending } = visit(path + '?private=secret&utm_campaign=tracking-id', {
      headers: { referer: 'https://www.bing.com/search?q=secret', 'user-agent': 'Custom ' + bot + '/private',
        'cf-connecting-ip': '192.0.2.101', cookie: 'id=secret' }, write: p => records.push(p),
    });
    assert.equal((await response).status, 200);
    await Promise.all(pending);
    assert.equal(records.length, 1);
    const point = records[0];
    assert.deepEqual(point.indexes, [path.startsWith('/domestic/') ? 'termove-cn' : 'termove']);
    assert.deepEqual(point.blobs.slice(1, 7), [path, 'www.bing.com', 'Bing', '', '', '']);
    assert.equal(point.blobs[13], bot);
    assert.doesNotMatch(JSON.stringify(point), /192\.0|private|secret|tracking-id|Custom/);
  }
});

test('assets, 404s, redirects, preview hosts and HEAD requests produce no visit', async () => {
  const pending = [];
  for (const [path, status, method] of [['/styles.css', 200, 'GET'], ['/assets/terminal.png', 200, 'GET'],
    ['/missing', 404, 'GET'], ['/llms.txt', 404, 'GET'], ['/zh.html', 308, 'GET'], ['/robots.txt', 200, 'HEAD'],
    ['/domestic/', 200, 'HEAD'], ['https://preview.termove-website.pages.dev/llms.txt', 200, 'GET']]) {
    await worker.fetch(new Request(new URL(path, origin), { method }), {
      ASSETS: { fetch: () => new Response('asset', { status }) }, VISITS: { writeDataPoint: assert.fail },
    }, { waitUntil: p => pending.push(p) });
  }
  assert.equal(pending.length, 0);
});

test('a failing or stalled visit write cannot prevent reading pages and discovery files', { timeout: 2000 }, async () => {
  for (const path of ['/', '/llms.txt']) {
    for (const write of [() => { throw Error(); }, () => Promise.reject(Error()), () => new Promise(() => {})]) {
      const { response } = visit(path, { write });
      const result = await response;
      assert.equal(result.status, 200);
      assert.ok((await result.text()).includes('APK'));
    }
  }
});
