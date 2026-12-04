/**
 * Session token tự chế: {payload}.{HMAC-SHA256(payload)} — base64url.
 * Không dùng thư viện JWT ngoài để giảm phụ thuộc; thuật toán cực đơn giản,
 * dễ soát lại bằng mắt hơn là tin một lib không kiểm được ở đây.
 *
 * Token này CHỈ xác nhận "request này đến từ telegram_id nào", dùng để server biết
 * trả blob nào cho ai — không liên quan gì đến mật khẩu/seed/DEK của két.
 */

import crypto from 'node:crypto';
import { config } from './config.js';
import { verifyTelegramInitData } from './telegramAuth.js';

/**
 * Middleware cho thao tác phá hủy (đặt SAU requireAuth): ngoài session token còn phải
 * gửi kèm initData MỚI (header X-Telegram-Init-Data) của ĐÚNG telegram_id đó, ký bởi
 * Telegram trong FRESH_INIT_DATA_MAX_AGE_SECONDS gần nhất. Token lộ (log, proxy, máy
 * khác) thì một mình nó không đủ để xóa két.
 */
export function requireFreshInitData(req, res, next) {
  const initData = req.headers['x-telegram-init-data'];
  if (typeof initData !== 'string' || !initData) {
    return res.status(401).json({ error: 'can initData moi', code: 'FRESH_INIT_DATA_REQUIRED' });
  }
  const r = verifyTelegramInitData(initData, config.botToken, config.freshInitDataMaxAgeSeconds);
  if (!r.ok) {
    // initData cũ hơn giới hạn: client nên bảo người dùng đóng rồi mở lại Mini App
    return res.status(401).json({ error: 'initData khong hop le hoac da cu', code: 'FRESH_INIT_DATA_REQUIRED' });
  }
  if (r.user.id !== req.auth?.telegramId) {
    return res.status(403).json({ error: 'initData khong khop tai khoan' });
  }
  next();
}

function sign(payloadB64) {
  return crypto.createHmac('sha256', config.sessionSecret).update(payloadB64).digest('base64url');
}

export function signToken(payload, ttlSeconds = config.sessionTtlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const body = { ...payload, iat: now, exp: now + ttlSeconds };
  const payloadB64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = sign(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;

  const expected = sign(payloadB64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let body;
  try {
    body = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!body || typeof body.exp !== 'number' || Date.now() / 1000 > body.exp) return null;
  if (typeof body.telegramId !== 'number') return null;
  return body;
}

/** Middleware: bắt buộc có Bearer token hợp lệ, gắn req.auth.telegramId. */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const payload = token ? verifyToken(token) : null;
  if (!payload) return res.status(401).json({ error: 'unauthorized' });
  req.auth = { telegramId: payload.telegramId };
  next();
}
