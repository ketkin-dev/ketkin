import express from 'express';
import { verifyTelegramInitData } from '../telegramAuth.js';
import { signToken } from '../session.js';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';

const router = express.Router();

/**
 * POST /api/auth/telegram  { initData: string }
 * initData = window.Telegram.WebApp.initData gửi nguyên văn từ Mini App.
 * Verify xong thì cấp session token — token này chỉ dùng để gọi các API khác,
 * không liên quan gì tới mật khẩu/seed mở két (vẫn luôn xử lý trên máy user).
 */
router.post(
  '/telegram',
  express.json({ limit: '64kb' }),
  rateLimit({ windowMs: 60_000, max: 20 }),
  (req, res) => {
    const initData = req.body?.initData;
    if (typeof initData !== 'string' || !initData) {
      return res.status(400).json({ error: 'thieu initData' });
    }

    const result = verifyTelegramInitData(initData, config.botToken, config.initDataMaxAgeSeconds);
    if (!result.ok) {
      return res.status(401).json({ error: 'initData khong hop le', reason: result.reason });
    }

    const telegramId = result.user.id;
    const token = signToken({ telegramId });

    res.json({
      token,
      expiresIn: config.sessionTtlSeconds,
      user: {
        id: telegramId,
        firstName: result.user.first_name ?? null,
        username: result.user.username ?? null,
      },
    });
  }
);

export default router;
