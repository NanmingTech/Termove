import { DeliveryError } from './delivery-error.js';

// Cloudflare's connect() and Cache are supplied by the production entry point.
const senderAddress = 'hello@nanmingtech.com';
const recipientAddress = 'zhonghuawu@nanmingtech.com';
const encode = new TextEncoder();

function base64(text) {
  return btoa(String.fromCharCode(...encode.encode(text)));
}

function messageData(mail, key) {
  const body = base64(mail.text.replace(/\r?\n/g, '\r\n')).match(/.{1,76}/g);
  return [
    `From: Nanming Technology <${senderAddress}>`, `To: <${recipientAddress}>`,
    ...(mail.reply_to ? [`Reply-To: <${mail.reply_to}>`] : []),
    `Subject: =?UTF-8?B?${base64(mail.subject)}?=`,
    'Date: ' + new Date().toUTCString(),
    `Message-ID: <feedback.${key}@termove.nanmingtech.com>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', ...body, '.', '',
  ].join('\r\n');
}

export async function sendLark(mail, key, password, connect, cache) {
  // Reserve the source's minute in this edge location before opening a socket.
  // Only the keyed digest enters the Cache. An ambiguous delivery isn't retried.
  const marker = new Request('https://termove.nanmingtech.com/.feedback-limit/' + key);
  try {
    if (await cache.match(marker)) throw new DeliveryError('cache', 'already attempted');
    await cache.put(marker, new Response('1', { headers: { 'Cache-Control': 'public, max-age=60' } }));
  } catch (error) {
    if (error instanceof DeliveryError) throw error;
    throw new DeliveryError('cache', 'unavailable');
  }

  let stage = 'smtp_connect';
  let socket;
  let timer;
  async function send() {
    socket = connect({ hostname: 'smtp.larksuite.com', port: 465 }, { secureTransport: 'on' });
    socket.closed.catch(() => {});
    const reader = socket.readable.getReader();
    const writer = socket.writable.getWriter();
    const decoder = new TextDecoder();
    let buffer = '';
    async function expect(code) {
      for (;;) {
        let end = buffer.indexOf('\r\n');
        while (end < 0) {
          const { value, done } = await reader.read();
          if (done || buffer.length > 16384) throw new DeliveryError(stage, 'incomplete_reply');
          buffer += decoder.decode(value, { stream: true });
          end = buffer.indexOf('\r\n');
        }
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        // Responses can contain addresses or authentication details. Never log them.
        if (line.slice(0, 3) !== code) {
          const rejected = /^[45]\d{2}(?:[ -]|$)/.test(line);
          throw new DeliveryError(stage, rejected ? 'rejected' : 'invalid_reply');
        }
        if (line[3] === ' ' || line.length === 3) return;
        if (line[3] !== '-') throw new DeliveryError(stage, 'invalid_reply');
      }
    }
    async function command(step, text, code) {
      stage = step;
      await writer.write(encode.encode(text + '\r\n'));
      await expect(code);
    }
    await socket.opened;
    stage = 'smtp_greeting';
    await expect('220');
    await command('smtp_ehlo', 'EHLO termove.nanmingtech.com', '250');
    const login = base64('\0' + senderAddress + '\0' + password);
    await command('smtp_auth', 'AUTH PLAIN ' + login, '235');
    await command('smtp_sender', 'MAIL FROM:<' + senderAddress + '>', '250');
    await command('smtp_recipient', 'RCPT TO:<' + recipientAddress + '>', '250');
    await command('smtp_data', 'DATA', '354');
    stage = 'smtp_message';
    await writer.write(encode.encode(messageData(mail, key)));
    await expect('250'); // The provider has accepted the complete message.
  }

  try {
    await Promise.race([send(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new DeliveryError(stage, 'timeout')), 20000);
    })]);
  } catch (error) {
    if (stage !== 'smtp_message') {
      await cache.delete?.(marker)?.catch?.(() => {});
    }
    if (error instanceof DeliveryError) throw error;
    throw new DeliveryError(stage, 'transport_error');
  } finally {
    clearTimeout(timer);
    // Closing also interrupts a pending read/write after the deadline.
    void socket?.close().catch(() => {});
  }
}
