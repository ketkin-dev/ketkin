/**
 * Chạy sau Cloudflare (TRUST_CLOUDFLARE=1): IP người dùng thật nằm trong header CF-Connecting-IP.
 *
 * Đường đi: người dùng → Cloudflare → Caddy (cùng máy) → server này. Với TRUST_PROXY=1, req.ip là
 * máy vừa gửi tới Caddy — tức một máy của Cloudflare, mọi người trông như vài chục IP chung, giới
 * hạn số lần gọi (rateLimit.js) chặn nhầm cả loạt người. Middleware này thay req.ip bằng
 * CF-Connecting-IP, NHƯNG CHỈ KHI máy gửi tới đúng là của Cloudflare: ai đi vòng qua Cloudflare
 * gọi thẳng VPS (nếu tường lửa chưa chặn) và tự ghi header này thì bị bỏ qua.
 *
 * Dải IP của Cloudflare: https://www.cloudflare.com/ips/ (đổi rất hiếm). Đổi thì sửa danh sách
 * dưới đây, hoặc đặt CLOUDFLARE_IPS (các dải ngăn bằng dấu phẩy / khoảng trắng) — script
 * scripts/firewall-cloudflare.sh in sẵn dòng này từ danh sách mới nhất.
 * IP chỉ dùng trong RAM cho giới hạn số lần gọi, không ghi ra đĩa hay log.
 */

import net from 'node:net';

export const CLOUDFLARE_RANGES = [
  // IPv4
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  // IPv6
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

/** "::ffff:1.2.3.4" (IPv4 trong socket IPv6) → "1.2.3.4" */
function plain(ip) {
  const s = String(ip ?? '');
  return s.startsWith('::ffff:') && net.isIPv4(s.slice(7)) ? s.slice(7) : s;
}

export function makeBlockList(ranges) {
  const list = new net.BlockList();
  let n = 0;
  for (const r of ranges) {
    const [addr, bits] = String(r).trim().split('/');
    const type = net.isIPv4(addr) ? 'ipv4' : net.isIPv6(addr) ? 'ipv6' : null;
    const prefix = Number(bits);
    if (!type || !Number.isInteger(prefix) || prefix < 0 || prefix > (type === 'ipv4' ? 32 : 128)) {
      throw new Error(`Dải IP Cloudflare không hợp lệ: ${r}`);
    }
    list.addSubnet(addr, prefix, type);
    n++;
  }
  if (!n) throw new Error('Danh sách dải IP Cloudflare rỗng');
  return list;
}

export function isFrom(list, ip) {
  const p = plain(ip);
  const type = net.isIPv4(p) ? 'ipv4' : net.isIPv6(p) ? 'ipv6' : null;
  return !!type && list.check(p, type);
}

/** Middleware: req.ip = CF-Connecting-IP khi (và chỉ khi) request tới từ Cloudflare. */
export function cloudflareClientIp(ranges = CLOUDFLARE_RANGES) {
  const list = makeBlockList(ranges);
  return (req, res, next) => {
    if (isFrom(list, req.ip)) {
      const real = plain(req.get('CF-Connecting-IP')?.trim());
      if (net.isIP(real)) Object.defineProperty(req, 'ip', { value: real, configurable: true, enumerable: true });
    }
    next();
  };
}
