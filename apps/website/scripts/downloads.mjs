import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { downloadGroups, releaseFilename, repository, tag } from '../src/downloads.mjs';

const tokenFile = join(homedir(), '.config/nanming/cloudflare-analytics-token');
const analytics = 'https://api.cloudflare.com/client/v4/accounts/126e8e133e04628deed789147c9243a4/analytics_engine/sql';

async function readToken() {
  const help = `Place the Account Analytics Read token in ${tokenFile} (chmod 600).`;
  const file = await open(tokenFile).catch(() => { throw new Error(help); });
  try {
    if ((await file.stat()).mode & 0o077) throw new Error(help);
    const token = (await file.readFile('utf8')).replace(/\s/g, '');
    if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) throw new Error(help);
    return token;
  } finally {
    await file.close();
  }
}

function table(title, columns, rows) {
  console.log('\n' + title);
  console.log(columns.join('\t'));
  for (const row of rows) console.log(row.join('\t'));
  if (rows.length === 0) console.log('(none)');
}

async function query(sql, token, request) {
  const response = await request(analytics, { method: 'POST', body: sql, headers: {
    Authorization: 'Bearer ' + token, 'Content-Type': 'text/plain',
  }, redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Cloudflare query failed (HTTP ${response.status}).`);
  return (await response.json()).data;
}

function checkDays(days) {
  if (!Number.isInteger(days) || days < 1 || days > 92) throw new Error('--days must be 1–92.');
}

export async function visitReport(days, token, request = fetch) {
  checkDays(days);
  const sql = `SELECT blob2 AS path, blob3 AS referrer, blob4 AS source, blob14 AS crawler,
      SUM(_sample_interval) AS reads FROM nanming_site_visits
    WHERE timestamp > NOW() - INTERVAL '${days}' DAY AND index1 IN ('termove', 'termove-cn')
      AND blob2 IN ('/', '/zh', '/domestic/', '/domestic/zh', '/robots.txt', '/llms.txt', '/sitemap.xml')
    GROUP BY path, referrer, source, crawler ORDER BY reads DESC FORMAT JSON`;
  const data = await query(sql, token, request);
  table(`Termove · last ${days} days · page and file reads`,
    ['type', 'path', 'referrer', 'source', 'crawler', 'reads'],
    data.map(row => [row.path.endsWith('.txt') || row.path.endsWith('.xml') ? 'discovery' : 'page',
      row.path, row.referrer || '—', row.source, row.crawler || '—', row.reads]));
}

async function firstOpens(days, token) {
  checkDays(days);
  const rows = await query(`SELECT toDate(timestamp) AS day, blob1 AS platform, blob2 AS version,
    blob3 AS edition, SUM(_sample_interval) AS opens FROM nanming_site_visits
    WHERE index1 = 'termove-first-open' AND timestamp > NOW() - INTERVAL '${days}' DAY
    GROUP BY day, platform, version, edition ORDER BY day DESC, platform, edition FORMAT JSON`, token, fetch);
  table(`Termove · reported first opens · last ${days} days`, ['day (UTC)', 'platform', 'version', 'edition', 'opens'],
    rows.map(row => [row.day, row.platform, row.version, row.edition, row.opens]));
}

async function usage(days, token) {
  checkDays(days);
  const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const rows = await query(`SELECT blob1 AS install, blob2 AS day, blob3 AS platform, blob4 AS version,
    blob5 AS edition, blob6 AS metric, MAX(double1) AS total FROM nanming_site_visits
    WHERE index1 = 'termove-usage' AND blob2 >= '${since}' AND timestamp >= NOW() - INTERVAL '${days}' DAY
    GROUP BY install, day, platform, version, edition, metric ORDER BY day DESC, install, metric FORMAT JSON`, token, fetch);
  table('Termove · daily usage by installation', ['install', 'UTC day', 'platform', 'version', 'edition', 'metric', 'total'],
    rows.map(r => [r.install, r.day, r.platform, r.version, r.edition, r.metric, r.total]));
}

export async function report(days, bots, token, request = fetch) {
  checkDays(days);
  const where = `timestamp > NOW() - INTERVAL '${days}' DAY
    AND ((index1 IN ('termove', 'termbay') AND startsWith(blob2, '/download/'))
      OR (index1 IN ('termove-cn', 'termbay-cn') AND startsWith(blob2, '/domestic/download/')))
    AND blob14 ${bots ? '!=' : '='} ''`;
  async function group(title, field, alias, ordering) {
    const sql = `SELECT ${field} AS ${alias}, SUM(_sample_interval) AS clicks FROM nanming_site_visits
      WHERE ${where} GROUP BY ${alias} ORDER BY ${ordering} FORMAT JSON`;
    const data = await query(sql, token, request);
    if (alias === 'path') {
      const totals = new Map();
      for (const { path, clicks } of data) {
        const [version, filename] = path.split('/').slice(-2);
        const asset = version + '/' + releaseFilename(filename, version);
        totals.set(asset, (totals.get(asset) || 0) + Number(clicks));
      }
      table(title, ['release/package', 'clicks'], [...totals].sort((a, b) => b[1] - a[1]));
    } else {
      table(title, [alias, 'clicks'], data.map(row => [row[alias] || '(unknown)', row.clicks]));
    }
  }
  console.log(`Termove · last ${days} days · ${bots ? 'crawlers' : 'people'}`);
  await group('By day (UTC)', 'toDate(timestamp)', 'day', 'day');
  await group('By package', 'blob2', 'path', 'clicks DESC');
  await group('By source', 'blob4', 'source', 'clicks DESC');
  await group('By country', 'blob8', 'country', 'clicks DESC');

  const release = await request(`https://api.github.com/repos/${repository}/releases/tags/${tag}`, {
    headers: { 'User-Agent': 'Termove-download-report' }, signal: AbortSignal.timeout(30000),
  });
  if (!release.ok) throw new Error(`GitHub release lookup failed (HTTP ${release.status}).`);
  const counts = new Map((await release.json()).assets.map(asset => [asset.name, asset.download_count]));
  const rows = downloadGroups(false).flatMap(([, links]) =>
    links.map(([, filename]) => [releaseFilename(filename), counts.get(releaseFilename(filename)) ?? '(asset missing)']));
  table(`GitHub · ${tag} · lifetime, all sources`, ['package', 'downloads'], rows);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { days: { type: 'string', default: '7' }, bots: { type: 'boolean' }, visits: { type: 'boolean' }, 'first-opens': { type: 'boolean' }, usage: {type:'boolean'} } });
    if (values.usage) await usage(Number(values.days), await readToken());
    else if (values['first-opens']) await firstOpens(Number(values.days), await readToken());
    else if (values.visits) await visitReport(Number(values.days), await readToken());
    else await report(Number(values.days), values.bots, await readToken());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
