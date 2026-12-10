/**
 * Rate-limit đơn giản, tự chế, trong RAM (không cần Redis). Đủ cho 1 instance.
 * Nếu sau này chạy nhiều instance phía sau load balancer, phải chuyển sang
 * rate-limit tập trung (Redis) — bucket trong RAM không chia sẻ giữa các instance.
 */

import { ipKey } from './ipKey.js';

const buckets = new Map();

export function rateLimit({ windowMs, max }) {
  return (req, res, next) => {
    // Tính theo TÀI KHOẢN (acct sau requireAuth, chưa đăng nhập thì theo IP) + loại thao tác
    // (method + route mẫu như "/:blobId"). IPv6 tính theo dải /64 (ipKey.js). KHÔNG dùng req.path: mỗi blobId là 1 path khác
    // nhau → mỗi file 1 bộ đếm riêng → đổi tên blob là lách được giới hạn.
    const who = req.auth?.acct ? `a${req.auth.acct}` : `ip${ipKey(req.ip)}`;
    const route = req.route?.path ?? req.path;
    const key = `${who}:${req.method}:${req.baseUrl}${route}`;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now > b.resetAt) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    if (b.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((b.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'qua nhieu request, thu lai sau' });
    }
    next();
  };
}

// dọn bucket cũ để không rò rỉ bộ nhớ khi server chạy lâu
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [key, b] of buckets) {
    if (now > b.resetAt + 60_000) buckets.delete(key);
  }
}, 10 * 60_000);
sweep.unref?.();
