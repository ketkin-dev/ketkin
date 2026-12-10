/**
 * Gói dung lượng của tài khoản đang đăng nhập + tạo hóa đơn Telegram Stars.
 *
 * GET  /api/account/storage  → gói, hạn, dung lượng dùng / hạn mức, phần bị khóa, bảng giá
 * POST /api/billing/invoice  { product } → { link, slug } — app mở bằng web_app_open_invoice
 */

import express from 'express';
import { requireAuth } from '../session.js';
import { rateLimit } from '../rateLimit.js';
import { config } from '../config.js';
import { callBot } from '../telegramBot.js';
import {
  products,
  productById,
  planBytes,
  storageState,
  createOrder,
  SUBSCRIPTION_PERIOD_SECONDS,
} from '../plans.js';

export const accountRouter = express.Router();
accountRouter.use(requireAuth);

accountRouter.get('/storage', rateLimit({ windowMs: 60_000, max: 60 }), async (req, res, next) => {
  try {
    const s = await storageState(req.auth.acct);
    const now = Date.now();
    const plans = {};
    for (const p of ['plus', 'pro']) {
      const until = Number(s.record?.[p]?.until) || 0;
      if (until > now) plans[p] = until;
    }
    res.json({
      plan: s.plan,
      until: s.until || null,
      plans,
      quota: s.quota,
      used: s.used,
      lockedBytes: s.lockedBytes,
      lockedCount: s.locked.size,
      locked: [...s.locked],
      freeQuota: planBytes('free'),
      maxFileBytes: config.maxBlobBytes,
      payments: config.billing.enabled,
      products: config.billing.enabled
        ? products().map((p) => ({ id: p.id, plan: p.plan, period: p.period, stars: p.stars, bytes: planBytes(p.plan) }))
        : [],
    });
  } catch (e) {
    next(e);
  }
});

export const billingRouter = express.Router();
billingRouter.use(requireAuth);

const GB = 1024 ** 3;
const TITLES = { plus: 'KetKin Plus', pro: 'KetKin Pro' };
const PERIOD_VI = { day: '1 ngày (thử)', month: '30 ngày, tự gia hạn', year: '365 ngày' };
const PERIOD_EN = { day: '1 day (test)', month: '30 days, auto-renews', year: '365 days' };

billingRouter.post(
  '/invoice',
  rateLimit({ windowMs: 60_000, max: 10 }),
  express.json({ limit: '1kb' }),
  async (req, res, next) => {
    try {
      if (!config.billing.enabled) return res.status(404).json({ error: 'chua mo ban', code: 'PAYMENTS_DISABLED' });
      const product = productById(req.body?.product);
      if (!product) return res.status(400).json({ error: 'san pham khong hop le' });
      const { payload } = await createOrder(req.auth.acct, product);
      const gb = Math.round(planBytes(product.plan) / GB);
      const params = {
        title: `${TITLES[product.plan]} ${gb}GB`,
        description:
          `${gb}GB két mã hóa đầu-cuối, ${PERIOD_VI[product.period]}. ` +
          `${gb}GB end-to-end encrypted vault, ${PERIOD_EN[product.period]}.`,
        payload,
        currency: 'XTR',
        prices: [{ label: `${TITLES[product.plan]} ${gb}GB`, amount: product.stars }],
      };
      if (product.period === 'month') params.subscription_period = SUBSCRIPTION_PERIOD_SECONDS;
      const link = await callBot('createInvoiceLink', params);
      const m = /^https:\/\/t\.me\/\$([A-Za-z0-9_-]+)$/.exec(String(link));
      res.json({ link, slug: m ? m[1] : null });
    } catch (e) {
      next(e);
    }
  }
);
