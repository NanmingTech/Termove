import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { build, distributionFromArgs } from './build.mjs';
import { createFeedbackHandler } from '../cloudflare/feedback.js';
import worker from '../cloudflare/_worker.js';

const distribution = distributionFromArgs(process.argv.slice(2));
const root = await build(distribution);
const port = distribution === 'domestic' ? 4174 : 4173;
const origin = `http://127.0.0.1:${port}`;
const types = { '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

async function fetchAsset(request) {
  try {
    let path = decodeURIComponent(new URL(request.url).pathname);
    if (distribution === 'domestic') path = path.replace(/^\/domestic\//, '/');
    if (path.endsWith('/')) path += 'index.html';
    if (['/zh', '/iphone-privacy', '/iphone-privacy-zh'].includes(path)) path += '.html';
    const target = resolve(root, '.' + path);
    if (!target.startsWith(root + sep)) throw new Error('Outside preview');
    return new Response(await readFile(target), { headers: {
      'Content-Type': types[extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store, no-transform',
    } });
  } catch {
    return new Response(await readFile(resolve(root, '404.html')), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

// All mail stays in this terminal. Never inherit production mail settings.
const previewFeedback = createFeedbackHandler(async mail => {
  if (process.env.PREVIEW_MAIL_FAILURE === '1') throw new Error('Simulated delivery failure');
  console.log(['', '[Local preview] To: (deployment inbox)', 'Subject: ' + mail.subject,
    'Reply-To: ' + (mail.reply_to || '—'), '', mail.text, ''].join('\n'));
});
const previewEnv = { ASSETS: { fetch: fetchAsset }, FEEDBACK_LARK_APP_PASSWORD: crypto.randomUUID() };
const server = createServer(async (req, res) => {
  try {
    const headers = new Headers(req.headers);
    headers.set('cf-connecting-ip', req.socket.remoteAddress);
    const init = { method: req.method, headers };
    if (req.method === 'POST') Object.assign(init, { body: req, duplex: 'half' });
    const request = new Request(new URL(req.url, origin), init);
    const response = await worker.fetch(request, previewEnv, { waitUntil() {} }, previewFeedback);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500).end('Preview failed');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Local preview (${distribution}): ${origin}`));
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
