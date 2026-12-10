import crypto from 'node:crypto';
import express from 'express';
import { verifyTelegramInitData } from '../telegramAuth.js';
import { signToken } from '../session.js';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';
import { issueChallenge, useChallenge } from '../challenges.js';
import {
  decodePublicKey,
  accountIdOf,
  authMessage,
  verifySignature,
  audienceFor,
  accountExists,
  createAccount,
} from '../identity.js';

const router = express.Router();
router.use(express.json({ limit: '16kb' }));

/**
 * POST /api/auth/challenge  { purpose: "login" | "register" | "delete" }
 * → { nonce, expiresIn }. Client ký chuỗi authMessage(purpose, audience, nonce, pub)
 * bằng khóa đăng nhập sinh từ 12 từ rồi gửi lại trong thời hạn, dùng được 1 lần.
 */
router.post('/challenge', rateLimit({ windowMs: 60_000, max: 30 }), (req, res) => {
  const c = issueChallenge(req.body?.purpose);
  if (c.error) return res.status(400).json({ error: 'purpose khong hop le' });
  res.json(c);
});

/** Kiểm nonce + chữ ký. Trả { pubB64, accountId } hoặc null. Nonce chỉ bị tiêu khi chữ ký đúng. */
function checkSigned(req, purpose) {
  const { pub, nonce, sig } = req.body ?? {};
  const pubBytes = decodePublicKey(pub);
  if (!pubBytes) return null;
  const ok = useChallenge(nonce, purpose, () => verifySignature(pubBytes, authMessage(purpose, audienceFor(req), nonce, pub), sig));
  if (!ok) return null;
  return { pubB64: pub, accountId: accountIdOf(pubBytes) };
}

function issueSession(res, accountId, created) {
  res.json({ token: signToken({ acct: accountId }), expiresIn: config.sessionTtlSeconds, accountId, created });
}

/**
 * POST /api/auth/login  { pub, nonce, sig }
 * Tài khoản chưa có → 404 ACCOUNT_NOT_FOUND (client gọi /register).
 */
router.post('/login', rateLimit({ windowMs: 60_000, max: 20 }), async (req, res, next) => {
  try {
    const who = checkSigned(req, 'login');
    if (!who) return res.status(401).json({ error: 'chu ky hoac thu thach khong hop le' });
    if (!(await accountExists(who.accountId))) {
      return res.status(404).json({ error: 'chua co tai khoan', code: 'ACCOUNT_NOT_FOUND' });
    }
    issueSession(res, who.accountId, false);
  } catch (e) {
    next(e);
  }
});

/*
 * Chống tạo tài khoản rác: tạo tài khoản MỚI phải kèm initData Telegram còn mới (chứng
 * minh là người dùng Telegram thật), và mỗi người Telegram tạo tối đa N tài khoản/ngày.
 * Bộ đếm chỉ nằm trong RAM, khóa bằng HMAC của ID — KHÔNG ghi ID Telegram xuống đĩa,
 * không lưu cạnh tài khoản: server không nối được tài khoản nào với người Telegram nào.
 */
const regCounts = new Map();
const DAY_MS = 86_400_000;

function takeRegistrationSlot(telegramId) {
  const key = crypto.createHmac('sha256', config.sessionSecret).update(`reg|${telegramId}`).digest('base64url');
  const now = Date.now();
  let c = regCounts.get(key);
  if (!c || now > c.resetAt) {
    c = { count: 0, resetAt: now + DAY_MS };
    regCounts.set(key, c);
  }
  if (c.count >= config.registrationsPerTelegramUserPerDay) return false;
  c.count += 1;
  return true;
}

const regSweep = setInterval(() => {
  const now = Date.now();
  for (const [k, c] of regCounts) if (now > c.resetAt) regCounts.delete(k);
}, 3600_000);
regSweep.unref?.();

/**
 * POST /api/auth/register  { pub, nonce, sig, initData }
 * Tài khoản đã có (cùng 12 từ đăng ký lại) → coi như đăng nhập, không tính lượt.
 */
router.post('/register', rateLimit({ windowMs: 60_000, max: 10 }), async (req, res, next) => {
  try {
    const tg = verifyTelegramInitData(req.body?.initData, config.botToken, config.initDataMaxAgeSeconds);
    if (!tg.ok) return res.status(401).json({ error: 'initData khong hop le', reason: tg.reason });

    const who = checkSigned(req, 'register');
    if (!who) return res.status(401).json({ error: 'chu ky hoac thu thach khong hop le' });

    if (await accountExists(who.accountId)) return issueSession(res, who.accountId, false);
    if (!takeRegistrationSlot(tg.user.id)) {
      return res.status(429).json({ error: 'tao qua nhieu tai khoan hom nay', code: 'REGISTRATION_LIMIT' });
    }
    const created = await createAccount(who.accountId, who.pubB64);
    issueSession(res, who.accountId, created);
  } catch (e) {
    next(e);
  }
});

export default router;
