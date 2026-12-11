import test from 'node:test';
import assert from 'node:assert/strict';
import { sendLark } from '../cloudflare/lark.js';

const key = 'a'.repeat(64);
const address = 'hello@nanmingtech.com';
const password = crypto.randomUUID();
const mail = { subject: 'Termove 官网反馈 · 国内版 · 中文', text: '反馈\n.\n另一行', reply_to: 'visitor@example.invalid' };

function simulatedLark(replies) {
  const sent = [], markers = new Set();
  let closes = 0;
  const cache = {
    match: async req => markers.has(req.url),
    async put(req, res) {
      assert.ok(req.url.endsWith('/' + key));
      assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
      markers.add(req.url);
    },
  };
  function connect(address, options) {
    assert.deepEqual(address, { hostname: 'smtp.larksuite.com', port: 465 });
    assert.deepEqual(options, { secureTransport: 'on' });
    return {
      closed: Promise.resolve(), close: async () => { closes++; },
      readable: new ReadableStream({ start(controller) {
        for (const chunk of replies) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      } }),
      writable: new WritableStream({ write: data => sent.push(new TextDecoder().decode(data)) }),
    };
  }
  return { sent, connect, cache, closes: () => closes };
}

test('SMTP accepts only an acknowledged TLS delivery and preserves a plain-text message and Reply-To', async () => {
  const smtp = simulatedLark(['220 ready\r', '\n250-host\r\n250 AUTH PLAIN\r\n235 OK\r\n',
    '250 OK\r\n250 OK\r\n354 send\r\n250 queued\r\n']);
  await sendLark(mail, key, password, smtp.connect, smtp.cache);
  const [ehlo, auth, sender, recipient, data, message] = smtp.sent;
  assert.ok(ehlo.startsWith('EHLO '));
  assert.equal(auth, 'AUTH PLAIN ' + Buffer.from('\0' + address + '\0' + password).toString('base64') + '\r\n');
  assert.equal(sender, 'MAIL FROM:<' + address + '>\r\n');
  assert.equal(recipient, 'RCPT TO:<zhonghuawu@nanmingtech.com>\r\n');
  assert.equal(data, 'DATA\r\n');
  const [headers, body] = message.split('\r\n\r\n');
  assert.ok(headers.split('\r\n').includes('From: Nanming Technology <hello@nanmingtech.com>'));
  assert.ok(headers.split('\r\n').includes('To: <zhonghuawu@nanmingtech.com>'));
  assert.ok(headers.includes('Reply-To: <' + mail.reply_to + '>'));
  assert.ok(headers.includes('Content-Type: text/plain; charset=UTF-8'));
  assert.equal(Buffer.from(headers.match(/Subject: =\?UTF-8\?B\?(.*?)\?=/)[1], 'base64').toString(), mail.subject);
  assert.ok(body.endsWith('\r\n.\r\n'));
  assert.equal(Buffer.from(body.slice(0,-5), 'base64').toString(), mail.text.replaceAll('\n', '\r\n'));
  assert.equal(smtp.closes(), 1);
  await assert.rejects(sendLark(mail, key, password, smtp.connect, smtp.cache), /already attempted/);
  assert.equal(smtp.closes(), 1);
});

test('SMTP rejection or disconnect before acceptance fails without echoing server details', async () => {
  for (const [replies, diagnostic] of [
    ['220 hello\r\n250 hello\r\n535 5.7.8 private provider details\r\n',
      { stage: 'smtp_auth', reason: 'rejected' }],
    ['220 hello\r\n250 hello\r\n235 ok\r\n250 ok\r\n250 ok\r\n354 data\r\n',
      { stage: 'smtp_message', reason: 'incomplete_reply' }],
  ]) {
    const smtp = simulatedLark([replies]);
    await assert.rejects(sendLark(mail, key, password, smtp.connect, smtp.cache), error => {
      assert.deepEqual(JSON.parse(JSON.stringify(error.diagnostic)), diagnostic);
      return true;
    });
    assert.equal(smtp.closes(), 1);
  }
});
