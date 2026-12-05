/**
 * Session token tự chế: {payload}.{HMAC-SHA256(payload)} — base64url.
 * Không dùng thư viện JWT ngoài để giảm phụ thuộc; thuật toán cực đơn giản,
 * dễ soát lại bằng mắt hơn là tin một lib không kiểm được ở đây.
 *
 * Token này CHỈ xác nhận "request này đến từ tài khoản nào" (accountId = SHA-256 của
 * khóa công khai sinh từ 12 từ) — không liên quan gì đến mật khẩu/seed/DEK của két,
 * và không chứa ID Telegram.
 */

import crypto from 'node:crypto';
import { config } from './config.js';
import { consumeChallenge } from './challenges.js';
import {
  isValidAccountId,
  accountExists,
  getAccount,
  decodePublicKey,
  authMessage,
  verifySignature,
  audienceFor,
} from './identity.js';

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
  if (!isValidAccountId(body.acct)) return null;
  return body;
}

/**
 * Middleware: bắt buộc có Bearer token hợp lệ CỦA TÀI KHOẢN CÒN TỒN TẠI, gắn req.auth.acct.
 * Tài khoản đã xóa thì token cũ (chưa hết hạn) cũng hết dùng được — không ghi két lại được.
 */
export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const payload = token ? verifyToken(token) : null;
    if (!payload || !(await accountExists(payload.acct))) return res.status(401).json({ error: 'unauthorized' });
    req.auth = { acct: payload.acct };
    next();
  } catch (e) {
    next(e);
  }
}

/**
 * Middleware cho thao tác phá hủy (đặt SAU requireAuth): ngoài session token còn phải
 * ký một thử thách "delete" MỚI bằng khóa đăng nhập — header X-Ketkin-Proof: "<nonce>.<chữ ký>".
 * Token lộ (log, proxy, máy khác) một mình nó không xóa được két: phải có 12 từ (hoặc
 * máy đã mở két) để ký.
 */
export async function requireFreshProof(req, res, next) {
  try {
    const proof = req.headers['x-ketkin-proof'];
    const [nonce, sig] = typeof proof === 'string' ? proof.split('.') : [];
    if (!nonce || !sig) return res.status(401).json({ error: 'can chu ky moi', code: 'FRESH_PROOF_REQUIRED' });

    const account = await getAccount(req.auth.acct);
    const pubBytes = account ? decodePublicKey(account.pub) : null;
    const ok =
      !!pubBytes &&
      consumeChallenge(nonce, 'delete') &&
      verifySignature(pubBytes, authMessage('delete', audienceFor(req), nonce, account.pub), sig);
    if (!ok) return res.status(401).json({ error: 'chu ky khong hop le hoac da cu', code: 'FRESH_PROOF_REQUIRED' });
    next();
  } catch (e) {
    next(e);
  }
}
