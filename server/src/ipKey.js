/**
 * Khóa dùng cho giới hạn số lần gọi theo IP.
 * IPv4 → nguyên địa chỉ. IPv6 → dải /64 (4 nhóm đầu): một máy / một mạng nhà thường được cấp
 * nguyên dải /64 và đổi địa chỉ trong dải tùy ý, nên tính theo từng địa chỉ thì giới hạn vô dụng.
 */

import net from 'node:net';

export function ipKey(ip) {
  let s = String(ip ?? '').trim();
  if (s.startsWith('::ffff:') && net.isIPv4(s.slice(7))) return s.slice(7);
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  if (net.isIPv4(s) || !net.isIPv6(s)) return s;
  return `${expandIPv6(s).slice(0, 4).join(':')}::/64`;
}

/** "2001:db8::1" → ["2001","db8","0","0","0","0","0","1"] (đuôi IPv4 "::1.2.3.4" đổi ra 2 nhóm). */
function expandIPv6(s) {
  let t = s.toLowerCase();
  const v4 = t.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const [a, b, c, d] = v4[1].split('.').map(Number);
    t = t.slice(0, -v4[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = t.split('::');
  const h = head ? head.split(':') : [];
  const tl = tail !== undefined && tail ? tail.split(':') : [];
  const fill = tail !== undefined ? Array(8 - h.length - tl.length).fill('0') : [];
  return [...h, ...fill, ...tl].map((x) => (parseInt(x, 16) || 0).toString(16));
}
