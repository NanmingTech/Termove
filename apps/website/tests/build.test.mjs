import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import worker from '../cloudflare/_worker.js';
import { build, distributionFromArgs, root } from '../scripts/build.mjs';

const direct = 'https://get.microsoft.com/installer/download/9NNKQWKQX5Z7';

const temp = await mkdtemp(join(tmpdir(), 'termove-website-test-'));
const international = await build('international', temp);
const domestic = await build('domestic', temp);
test.after(() => rm(temp, { recursive: true, force: true }));

test('both languages distinguish Store and website publishers in the intro, FAQ and footer', async () => {
  for (const dir of [international, domestic]) {
    for (const file of ['index.html', 'zh.html']) {
      const html = await readFile(join(dir, file), 'utf8');
      const zh = file === 'zh.html';
      const sections = [
        html.match(/<div class="hero-definition">([\s\S]*?)<\/div>/),
        html.match(/<dl class="faq-list">([\s\S]*?)<\/dl>/),
        html.match(/<p class="footer-byline">([\s\S]*?)<\/p>/),
      ];
      for (const section of sections) {
        const text = section[1].replace(/<[^>]+>/g, '');
        assert.match(text, zh ? /Microsoft Store 版由个人开发者 Wanying Zhang 发布/ : /Wanying Zhang publishes the Microsoft Store edition/);
        assert.match(text, zh ? /官网版由南溟科技/ : /Nanming Tech publishes the website downloads/);
      }
      assert.doesNotMatch(html, /Each release from Nanming Tech|Made by Nanming Tech|南溟科技（Nanming Tech）出品/);
      assert.match(sections[2][1], /href="https:\/\/nanmingtech\.com\/"/);
    }
  }
});

test('both sites disclose desktop data flows and consent at the Store privacy anchors', async () => {
  for (const dir of [international, domestic]) {
    for (const file of ['index.html', 'zh.html']) {
      const html = await readFile(join(dir, file), 'utf8');
      const policy = html.match(/<section id="privacy"[\s\S]*?<\/section>/)?.[0];
      const terms = file === 'index.html'
        ? ['on by default', 'In the Microsoft Store edition, statistics are off by default', 'Share usage statistics', 'shell history', 'remote models', 'host fingerprints', 'Manage relay devices', 'revoke']
        : ['默认开启使用统计', '微软商店版默认关闭，不生成首次打开计数', '发送使用统计', 'Shell 历史', '远程模型', '跳板机指纹', '管理中继设备', '撤销'];
      for (const term of [...terms, 'Wanying Zhang', '.termove-store', 'secrets.enc', 'DPAPI', 'HTTPS', 'SFTP', 'telemetry:enabled', 'false']) {
        assert.ok(policy?.includes(term), `Missing ${term} in ${file}`);
      }
    }
  }
});

test('each language has real local navigation, complete images, and platform-specific release downloads', async () => {
  for (const dir of [international, domestic]) {
    for (const file of ['index.html', 'zh.html']) {
      const html = await readFile(join(dir, file), 'utf8');
      assert.match(html, file === 'index.html' ? /<html lang="en">/ : /<html lang="zh-CN">/);
      assert.match(html, file === 'index.html' ? /graphical Git[\s\S]*sync with GitHub/ : /图形化 Git[\s\S]*同步到 GitHub/);
      assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
      assert.match(html, /href="#privacy"/);
      assert.match(html, file === 'index.html' ? /count first opens by day/ : /按日统计首次打开次数/);
      assert.match(html, /href="\.\/" lang="en"/);
      assert.match(html, /href="\.\/zh" lang="zh-CN"/);
      assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1);
      for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
        if (link.startsWith('#')) {
          assert.ok(html.includes(`id="${link.slice(1)}"`), `Missing anchor ${link}`);
        } else if (link.startsWith('https://termove.nanmingtech.com/')) {
          assert.match(new URL(link).pathname, /^\/(?:domestic\/)?(?:zh|download\/.+)?$/);
        } else if (link.startsWith('https:')) {
          if (link === direct) continue;
          assert.ok(link.startsWith('https://github.com/NanmingTech/Termove-Releases/releases') || link === 'https://github.com/NanmingTech/Termove' || link === 'https://nanmingtech.com/');
        } else if (link !== './' && link !== './zh') {
          assert.ok((await stat(join(dir, /^\.\/iphone-privacy(-zh)?$/.test(link) ? link + '.html' : link))).isFile(), `Missing resource ${link}`);
        }
      }
      for (const [, asset, width, height, alt] of html.matchAll(/<img src="\.\/assets\/([^"]+)" width="(\d+)" height="(\d+)" alt="([^"]+)"/g)) {
        const png = await readFile(join(dir, 'assets', asset));
        assert.equal(png.readUInt32BE(16), Number(width));
        assert.equal(png.readUInt32BE(20), Number(height));
        assert.ok(alt.length > 20);
      }
      const downloads = html.match(/<section id="downloads"[\s\S]*?<\/section>/)[0];
      assert.match(downloads, /releases\/tag\/v0\.5\.0/);
      assert.doesNotMatch(html, /v0\.14\.17|v0\.8\.0|安装后显示 TermBay/);
      const prefix = `${dir === domestic ? '/domestic' : ''}/download/${file === 'index.html' ? 'en' : 'zh'}/v0.5.0/`;
      const files = [];
      for (const [, href] of downloads.matchAll(/href="([^"]+)"/g)) {
        if (href === direct) continue;
        if (href === 'https://github.com/NanmingTech/Termove-Releases/releases/tag/v0.5.0') continue;
        const { origin, pathname: path } = new URL(href);
        assert.equal(origin, 'https://termove.nanmingtech.com');
        assert.ok(path.startsWith(prefix));
        const filename = path.slice(prefix.length);
        files.push(filename);
        const records = [], pending = [];
        const result = await worker.fetch(new Request('https://termove.nanmingtech.com' + path), {
          VISITS: { writeDataPoint: point => records.push(point) },
        }, { waitUntil: task => pending.push(task) });
        assert.equal(result.status, 302);
        assert.equal(result.headers.get('Location'), 'https://github.com/NanmingTech/Termove-Releases/releases/download/v0.5.0/' + filename);
        assert.match(result.headers.get('Cache-Control'), /no-store/);
        await Promise.all(pending);
        assert.equal(records.length, 1);
        const site = dir === domestic ? 'termove-cn' : 'termove';
        assert.deepEqual(records[0].indexes, [site]);
        assert.deepEqual(records[0].blobs.slice(0, 4), [site, path, '', 'direct']);
      }
      assert.match(downloads, file === 'index.html' ? /without storing IP addresses or using cookies/ : /不保存 IP 地址，不使用 cookie/);
      assert.doesNotMatch(html, /国际版|国内版|International APK|Domestic APK|Android edition/i);
      assert.match(downloads, file === 'index.html' ? /Download APK/ : /下载 APK/);
      assert.deepEqual(files, [
        'Termove-Android-arm64.apk',
        'Termove-darwin-arm64-0.5.0.dmg', 'Termove-darwin-x64-0.5.0.dmg',
        'Termove-win32-x64-0.5.0.exe',
        'termove-linux-x86_64-0.5.0.AppImage', 'termove-linux-amd64-0.5.0.deb',
      ]);
      assert.equal([...downloads.matchAll(/class="download-row"/g)].length, 4);
      assert.doesNotMatch(downloads, /download-hint/);
      assert.doesNotMatch(html, /<script\b(?! type="application\/ld\+json">)|<iframe\b/);
      for (const [, resource] of html.matchAll(/(?:src|<link[^>]+?href)="([^"]+)"/g)) {
        assert.ok(resource.startsWith('./') || resource.startsWith('https://termove.nanmingtech.com/'), `Nonlocal page resource: ${resource}`);
      }
    }
  }
});

test('Windows offers the Store installer and a direct EXE', async () => {
  const file050 = 'Termove-win32-x64-0.5.0.exe';
  for (const dir of [international, domestic]) {
    for (const file of ['index.html', 'zh.html']) {
      const html = await readFile(join(dir, file), 'utf8');
      const card = html.split('<strong>Windows</strong>')[1].split('<div class="download-row">')[0];
      const language = file === 'zh.html' ? 'zh' : 'en';
      const exe = `https://termove.nanmingtech.com${dir === domestic ? '/domestic' : ''}/download/${language}/v0.5.0/${file050}`;
      assert.deepEqual([...card.matchAll(/<a [^>]*href="([^"]+)"/g)].map(match => match[1]), [direct, exe]);
      assert.ok(card.includes(`class="download-btn download-btn-primary" href="${direct}"`));
      assert.ok(card.includes('Microsoft Store'));
      assert.ok(card.includes(file === 'zh.html' ? '下载 Windows 安装包' : 'Download for Windows'));
      assert.ok(card.includes(language === 'zh' ? '直接下载 EXE' : 'Download EXE directly'));
      assert.ok(card.includes('x64 · EXE'));
      assert.ok(html.includes('23c7baf0ef045d2083d5e192a6f5f7d6f6d0e46a9de08a471e40c22208aff1b7'));
      assert.equal(html.split(direct).length, 2);
      assert.doesNotMatch(html, /\.msi|SmartScreen|Get-FileHash|apps\.microsoft\.com/);
      const visibleText = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
      assert.doesNotMatch(visibleText, /\bv?0\.\d+(?:\.\d+)?\b/, `Visible version number leaked in ${file}`);
    }
  }
});

test('bookmarked Windows EXE and MSI downloads still redirect to their original packages', async () => {
  for (const base of ['', '/domestic']) {
    for (const language of ['en', 'zh']) {
      for (const ext of ['exe', 'msi']) {
        const file = `Termove-win32-x64-0.4.2.${ext}`;
        const url = `https://termove.nanmingtech.com${base}/download/${language}/v0.4.2/${file}`;
        const response = await worker.fetch(new Request(url, { method: 'HEAD' }), {});
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('Location'), `https://github.com/NanmingTech/Termove-Releases/releases/download/v0.4.2/${file}`);
      }
    }
  }
});

test('every edition publishes the Termove master mark and product identity', async () => {
  const mark = await readFile(join(root, '../../docs/brand/termove/termove.svg'));
  for (const dir of [international, domestic]) {
    assert.deepEqual(await readFile(join(dir, 'favicon.svg')), mark);
    for (const page of ['index.html', 'zh.html']) {
      const html = await readFile(join(dir, page), 'utf8');
      assert.match(html, /<title>Termove/);
      assert.match(html, /class="brand"[^>]*><img[^>]+favicon\.svg[^>]*>Termove<\/a>/);
      assert.doesNotMatch(html, /挖豆/i);
    }
  }
});

test('domestic artifacts exclude overseas services and international screenshots', async () => {
  for (const name of await readdir(domestic)) {
    if (name === 'assets') continue;
    const text = await readFile(join(domestic, name), 'utf8');
    assert.doesNotMatch(text, /codex|claude|antigravity|openai|chatgpt|anthropic|gemini/i, name);
  }
  // These exact screenshots were visually inspected. In particular, the
  // domestic Accounts screenshot itself contains an overseas protocol name,
  // so only its Settings entry is allowed here.
  assert.deepEqual((await readdir(join(domestic, 'assets'))).sort(), [
    'android-selected.png', 'command-domestic.png', 'desktop-ai.png', 'desktop-sessions.png', 'desktop-takeover.png', 'desktop-workspace.png', 'settings-domestic.png', 'terminal-domestic.png', 'unfolded-terminal.png',
  ]);
  for (const name of ['index.html', 'zh.html']) {
    const html = await readFile(join(international, name), 'utf8');
    for (const service of ['Codex', 'Claude Code', 'Antigravity', 'OpenAI']) assert.ok(html.includes(service));
    assert.match(html, /not included yet|目前还没有包含/);
  }
});

test('screenshots are exact copies with accurate provenance and dimensions', async () => {
  const manifest = JSON.parse(await readFile(join(root, 'assets/screenshots.json'), 'utf8'));
  for (const [name, data] of Object.entries(manifest)) {
    const copy = await readFile(join(root, 'assets/screenshots', name));
    if (data.sha256) {
      assert.equal(createHash('sha256').update(copy).digest('hex'), data.sha256);
      assert.ok(data.capture && data.source && data.review);
    } else {
      assert.deepEqual(copy, await readFile(join(root, '../..', data.source)));
    }
    assert.equal(copy.readUInt32BE(16), data.width);
    assert.equal(copy.readUInt32BE(20), data.height);
  }
});

test('rebuilding one edition removes stale artifacts without deleting the other', async () => {
  await writeFile(join(domestic, 'assets', 'stale.png'), 'stale');
  const before = await readFile(join(international, 'index.html'));
  await build('domestic', temp);
  assert.ok(!(await readdir(join(domestic, 'assets'))).includes('stale.png'));
  assert.deepEqual(await readFile(join(international, 'index.html')), before);
});

test('invalid distribution flags fail instead of silently selecting international', () => {
  assert.equal(distributionFromArgs([]), 'international');
  assert.equal(distributionFromArgs(['--distribution', 'domestic']), 'domestic');
  assert.throws(() => distributionFromArgs(['--distribution', 'domestci']));
  assert.throws(() => distributionFromArgs(['--domestic']));
});


test('both editions introduce all four platforms and show both real clients in the hero', async () => {
  for (const dir of [international, domestic]) {
    for (const file of ['index.html', 'zh.html']) {
      const html = await readFile(join(dir, file), 'utf8');
      const hero = html.match(/<section class="hero"[\s\S]*?<\/section>/)[0];
      for (const platform of ['macOS', 'Windows', 'Linux', file === 'index.html' ? 'Android' : '安卓']) {
        assert.ok(hero.includes(platform), `Hero missing ${platform}`);
      }
      const images = [...hero.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]);
      assert.equal(images.length, 2);
      assert.ok(images.some(src => src.endsWith('desktop-workspace.png')));
      assert.ok(images.some(src => /terminal(?:-domestic)?\.png$/.test(src)));
      assert.match(html, /aria-labelledby="desktop-features"/);
      assert.match(html, /aria-labelledby="phone-features"/);
      assert.doesNotMatch(html, /Free Beta AI credits|docs\.waveterm|docs\.termove|iOS/i);
    }
  }
});

test('fallback Pages 404 responses retain their body and prohibit edge script injection', async () => {
  const page = await readFile(join(international, '404.html'), 'utf8');
  const ASSETS = { fetch: async () => new Response(page, {
    status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  }) };
  for (const path of ['/missing', '/domestic/missing']) {
    const missing = await worker.fetch(new Request('https://termove.nanmingtech.com' + path), { ASSETS }, {});
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get('Cache-Control'), /no-transform/);
    assert.equal(await missing.text(), await readFile(join(path.startsWith('/domestic/') ? domestic : international, '404.html'), 'utf8'));
  }
});

test('sitemap, cards, language clusters and visible answers describe the same official software', async () => {
  const origin = 'https://termove.nanmingtech.com';
  const sitemap = await readFile(join(international, 'sitemap.xml'), 'utf8');
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]),
    ['/', '/zh', '/domestic/', '/domestic/zh'].map(path => origin + path));
  assert.equal(await readFile(join(international, 'robots.txt'), 'utf8'), 'User-agent: *\nAllow: /\n\nSitemap: ' + origin + '/sitemap.xml\n');
  const llms = await readFile(join(international, 'llms.txt'), 'utf8');
  for (const [dir, base] of [[international, '/'], [domestic, '/domestic/']]) {
    const image = await readFile(join(dir, 'share.png'));
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
    for (const [file, suffix] of [['index.html', ''], ['zh.html', 'zh']]) {
      const html = await readFile(join(dir, file), 'utf8');
      const url = origin + base;
      assert.ok(html.includes('rel="canonical" href="' + url + suffix + '"'));
      for (const [lang, page] of [['en', ''], ['zh-CN', 'zh'], ['x-default', '']]) {
        assert.ok(html.includes('hreflang="' + lang + '" href="' + url + page + '"'));
      }
      for (const property of ['og:title', 'og:description', 'og:url', 'og:image', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) {
        assert.ok(html.includes('="' + property + '" content="'));
      }
      const [app, faq] = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])['@graph'];
      assert.equal(app['@id'], origin + '/#software');
      assert.equal(app.name, suffix ? 'Termove 官网版' : 'Termove website edition');
      assert.equal(app.publisher['@id'], 'https://nanmingtech.com/#organization');
      assert.equal(app.downloadUrl, 'https://github.com/NanmingTech/Termove-Releases/releases/tag/v0.5.0');
      for (const text of [html, llms]) {
        assert.doesNotMatch(text, /github\.com\/wu-zhonghua\//i);
        assert.match(text, /Termove-Android-source\.tar\.gz/);
        assert.match(text, /Termove-desktop-notices\.zip/);
      }
      assert.ok(html.includes('<p>' + app.description + '</p>') && llms.includes(app.description));
      assert.ok(html.includes('href="https://github.com/NanmingTech/Termove"'));
      assert.equal(faq.mainEntity.length, 4);
      for (const text of [html, llms]) {
        assert.doesNotMatch(text, /现在能下载哪一版|Which version can I download|统一版本号|统一正式版本|unified stable release/i);
      }
      for (const { name, acceptedAnswer } of faq.mainEntity)
        assert.ok(html.includes('<dt>' + name + '</dt><dd>' + acceptedAnswer.text + '</dd>'));
    }
  }
});

test('Pages project and deployment subdomains are noindex, production is indexable', async () => {
  for (const host of ['termove-website.pages.dev', '1234.termove-website.pages.dev', 'termove.nanmingtech.com']) {
    const env = { ASSETS: { fetch: () => new Response('static body') } };
    for (const path of ['/', '/domestic/zh', '/llms.txt']) {
      const response = await worker.fetch(new Request('https://' + host + path), env, {});
      assert.equal(response.headers.get('X-Robots-Tag'), host.endsWith('.pages.dev') ? 'noindex' : null);
    }
  }
});

test('both editions link to bilingual phone policies with the same content as the app', async () => {
  const policies = JSON.parse(await readFile(join(root, '../../docs/iphone-privacy.json'), 'utf8'));
  for (const dir of [international, domestic]) {
    for (const lang of ['en', 'zh']) {
      const zh = lang === 'zh';
      const index = await readFile(join(dir, zh ? 'zh.html' : 'index.html'), 'utf8');
      const route = zh ? 'iphone-privacy-zh' : 'iphone-privacy';
      assert.ok(index.includes(`href="./${route}"`));
      const policy = await readFile(join(dir, route + '.html'), 'utf8');
      assert.ok(policy.includes(zh ? 'href="./iphone-privacy"' : 'href="./iphone-privacy-zh"'));
      assert.match(policy, zh ? /钥匙串/ : /Keychain/);
      assert.match(policy, zh ? /南溟科技看不到/ : /cannot see this data/);
      assert.doesNotMatch(policy, /<script|<iframe/);
      for (const part of policies[lang].sections) assert.ok(policy.includes(part.body));
    }
  }
});

test('deploy.py stage_site copies every transitive relative Worker module import', async () => {
  const deploySource = await readFile(join(root, 'scripts/deploy.py'), 'utf8');
  const parseList = (marker) => {
    const m = deploySource.match(new RegExp(`${marker}[\\s\\S]*?for name in \\[([^\\]]+)\\]`));
    assert.ok(m, `Missing file list after ${marker}`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };
  const stagedFiles = new Set([
    ...parseList("work / 'cloudflare'").map((name) => resolve(root, 'cloudflare', name)),
    ...parseList("work / 'src'").map((name) => resolve(root, 'src', name)),
  ]);

  const checkGraph = async (entryFile, allowedFiles) => {
    const seen = new Set();
    const queue = [entryFile];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (seen.has(cur)) continue;
      seen.add(cur);
      const src = await readFile(cur, 'utf8');
      for (const match of src.matchAll(/\b(?:import|export)\b[^'"]*?\bfrom\s+['"]([^'"]+)['"]/g)) {
        const spec = match[1];
        if (!spec.startsWith('.')) continue;
        const target = resolve(dirname(cur), spec);
        const info = await stat(target);
        assert.ok(info.isFile(), `Unresolved import ${spec} from ${cur}`);
        if (allowedFiles) {
          assert.ok(allowedFiles.has(target), `deploy.py stage_site missing ${target} (imported by ${cur})`);
        }
        queue.push(target);
      }
    }
  };

  await checkGraph(resolve(root, 'cloudflare/_worker.js'), stagedFiles);

  // When python3 is available (e.g. macOS/Linux), run the real stage_site() against a fresh temp work dir.
  const pyCheck = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (pyCheck.status === 0) {
    const work = await mkdtemp(join(tmpdir(), 'termove-stage-test-'));
    try {
      await build('international');
      await build('domestic');
      const res = spawnSync(
        'python3',
        [
          '-c',
          'import importlib.util, pathlib, sys; spec = importlib.util.spec_from_file_location("deploy", sys.argv[1]); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); staged = mod.stage_site(pathlib.Path(sys.argv[2])); print(staged)',
          join(root, 'scripts/deploy.py'),
          work,
        ],
        { cwd: root, encoding: 'utf8' }
      );
      assert.equal(res.status, 0, res.stderr || res.stdout);
      const stagedEntry = join(work, 'site/_worker.js');
      await checkGraph(stagedEntry, null);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
});
