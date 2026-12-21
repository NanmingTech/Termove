import { statisticsVersions } from '../src/downloads.mjs';

const metrics = new Set(['active_seconds', 'foreground_seconds', 'ai_seconds', 'terminal_seconds', 'ssh_seconds', 'files_seconds', 'terminal', 'ssh', 'files', 'ai', 'commands']);
const fields = ['install', 'day', 'platform', 'version', 'edition', 'metric', 'value'];

export async function receiveUsage(request, env) {
  if (request.method !== 'POST') return new Response(null, {status:405, headers:{Allow:'POST'}});
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return new Response(null, {status:415});
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, {status:400});
  const buffer = new Uint8Array(512);
  let size = 0;
  let data;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (size + value.length > buffer.length) {
        await reader.cancel();
        return new Response(null, {status:413});
      }
      buffer.set(value, size);
      size += value.length;
    }
    data = JSON.parse(new TextDecoder().decode(buffer.subarray(0, size)));
  } catch {
    return new Response(null, {status:400});
  }
  if (!data || typeof data !== 'object' || Object.keys(data).length !== fields.length ||
      fields.some(key => !Object.hasOwn(data, key))) return new Response(null, {status:400});
  const {install, day, platform, version, edition, metric, value} = data;
  if (typeof day !== 'string') return new Response(null, {status:400});
  const date = Date.parse(day + 'T00:00:00Z');
  const today = new Date().setUTCHours(0,0,0,0);
  const build = platform === 'android' ? ['international','domestic'].includes(edition) :
    ['macos','linux','windows'].includes(platform) && edition === 'desktop';
  if (typeof install !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(install) ||
      typeof day !== 'string' || !Number.isFinite(date) || new Date(date).toISOString().slice(0,10) !== day ||
      date > today || today-date > 7*86400000 || !build || !statisticsVersions.has(version) || !metrics.has(metric) ||
      !Number.isSafeInteger(value) || value < 1 || value > (metric.endsWith('_seconds') ? 86400 : 1000000)) return new Response(null, {status:400});
  try {
    await env.VISITS.writeDataPoint({indexes:['termove-usage'], blobs:[install, day, platform, version, edition, metric], doubles:[value]});
    return new Response(null, {status:204});
  } catch {
    return new Response(null, {status:503});
  }
}
