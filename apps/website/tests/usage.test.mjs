import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/_worker.js';

test('usage accepts only a bounded daily counter and discards request metadata', async () => {
  const records = [];
  const env = { VISITS: { writeDataPoint: p => records.push(p) }, ASSETS: { fetch: () => new Response(null, {status:404}) } };
  const body = { install:'0a123456-1234-4000-b000-123456789abc', day:new Date().toISOString().slice(0,10),
    version:'0.1.1', platform:'android', edition:'domestic', metric:'active_seconds', value:18 };
  const send = obj => worker.fetch(new Request('https://termove.nanmingtech.com/api/usage', { method:'POST',
    body:JSON.stringify(obj), headers:{'content-type':'application/json','cookie':'private'} }), env, {});
  assert.equal((await send(body)).status, 204);
  for (const extra of [{cmd:'ls'}, {metric:'chat-id'}, {install:'email@example.com'}, {value:-1}, {edition:'desktop'}, {version:'1.2.3'}]) {
    assert.equal((await send({...body,...extra})).status, 400);
  }
  assert.deepEqual(records,[{indexes:['termove-usage'],blobs:[body.install,body.day,'android','0.1.1','domestic','active_seconds'],doubles:[18]}]);
  assert.equal((await send({...body, platform:'windows', edition:'desktop', version:'0.5.0'})).status, 204);
  for (const version of ['0.2.0', '0.3.0']) {
    assert.equal((await send({...body, version})).status, 204);
    assert.deepEqual(records.at(-1), {indexes:['termove-usage'],blobs:[body.install,body.day,'android',version,'domestic','active_seconds'],doubles:[18]});
  }
});
