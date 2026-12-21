// Normalize client IP strings for abuse rate limiting without persisting raw IPs.
// IPv4 addresses are kept intact; IPv6 addresses are grouped by /64 prefix.
export function normalizeClientSource(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return '';
  if (!ip.includes(':')) return ip;
  const clean = ip.replace(/^\[|\]$/g, '').split('%')[0];
  const parts = clean.split('::');
  if (parts.length > 2) return clean;
  const expandSide = (side) => {
    if (!side) return [];
    const tokens = side.split(':').filter(Boolean);
    const out = [];
    for (const token of tokens) {
      if (token.includes('.')) {
        const octets = token.split('.').map(Number);
        if (octets.length === 4 && octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
          out.push(((octets[0] << 8) | octets[1]).toString(16).padStart(4, '0'));
          out.push(((octets[2] << 8) | octets[3]).toString(16).padStart(4, '0'));
          continue;
        }
      }
      out.push(token.padStart(4, '0'));
    }
    return out;
  };
  const left = expandSide(parts[0]);
  const right = parts.length === 2 ? expandSide(parts[1]) : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0 || (parts.length === 1 && missing !== 0)) return clean;
  const full = [...left, ...Array(missing).fill('0000'), ...right];
  return full.slice(0, 4).join(':') + '::/64';
}
