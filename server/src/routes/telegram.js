/**
 * POST /api/telegram/webhook — Telegram gửi cập nhật của bot tới đây (đặt bằng
 * scripts/telegram-webhook.mjs). Chỉ xử lý thanh toán và 3 lệnh /start, /terms, /paysupport.
 *
 * - Chỉ nhận khi header X-Telegram-Bot-Api-Secret-Token đúng bí mật đã đặt lúc setWebhook.
 * - Trả lời Telegram ngay trong phản hồi webhook (answerPreCheckoutQuery, sendMessage) — không
 *   cần gọi ngược Bot API.
 * - KHÔNG ghi nội dung tin nhắn hay ID người gửi ra log. Tin nhắn khác bị bỏ qua.
 * - Lỗi → 500 để Telegram gửi lại; mọi bước đều chịu được việc nhận trùng (theo mã giao dịch).
 */

import crypto from 'node:crypto';
import express from 'express';
import { config } from '../config.js';
import { checkOrder, recordPayment, recordRefund } from '../plans.js';

const router = express.Router();

function secretOk(got) {
  const want = config.billing.webhookSecret;
  if (!want || typeof got !== 'string') return false;
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

const vi = (from) => String(from?.language_code ?? '').startsWith('vi');

function reply(chatId, text) {
  return { method: 'sendMessage', chat_id: chatId, text, link_preview_options: { is_disabled: true } };
}

const fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10);

function commandReply(msg) {
  const cmd = /^\/([a-z_]+)(@\w+)?(\s|$)/i.exec(String(msg.text ?? ''))?.[1]?.toLowerCase();
  const v = vi(msg.from);
  const support = config.billing.supportContact;
  if (cmd === 'start') {
    return v
      ? 'KetKin — két mã hóa đầu-cuối. Bấm nút KetKin cạnh ô nhập tin để mở két.\n/terms — điều khoản · /paysupport — hỗ trợ thanh toán'
      : 'KetKin — end-to-end encrypted vault. Tap the KetKin button next to the message box to open it.\n/terms — terms · /paysupport — payment support';
  }
  if (cmd === 'terms') {
    return v ? `Điều khoản dịch vụ và hoàn tiền: ${config.billing.termsUrl}` : `Terms of service and refunds: ${config.billing.termsUrl}`;
  }
  if (cmd === 'paysupport') {
    const contact = support ? (v ? ` Liên hệ: ${support}.` : ` Contact: ${support}.`) : '';
    return v
      ? `Hỗ trợ thanh toán: gửi mã giao dịch (trong tin nhắn biên nhận của Telegram) và vấn đề gặp phải.${contact} Hoàn tiền theo điều khoản: ${config.billing.termsUrl}`
      : `Payment support: send the transaction ID (from Telegram's receipt message) and describe the problem.${contact} Refunds follow the terms: ${config.billing.termsUrl}`;
  }
  return null;
}

router.post('/webhook', express.json({ limit: '256kb' }), async (req, res) => {
  if (!config.billing.enabled || !secretOk(req.get('X-Telegram-Bot-Api-Secret-Token'))) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const u = req.body ?? {};
  try {
    // 1) Telegram hỏi trước khi trừ Stars: phải trả lời trong 10 giây
    const q = u.pre_checkout_query;
    if (q) {
      const why = await checkOrder(q.invoice_payload, q.currency, q.total_amount);
      if (why) console.warn('[thanh toán] từ chối đơn:', why);
      return res.json({
        method: 'answerPreCheckoutQuery',
        pre_checkout_query_id: q.id,
        ok: !why,
        ...(why
          ? {
              error_message: vi(q.from)
                ? 'Đơn này không còn hợp lệ. Mở lại KetKin và tạo đơn mới.'
                : 'This order is no longer valid. Reopen KetKin and start a new one.',
            }
          : {}),
      });
    }

    const msg = u.message;
    // 2) đã trả xong (lần đầu hoặc gia hạn tự động của gói tháng)
    const sp = msg?.successful_payment;
    if (sp) {
      const r = await recordPayment({
        payload: sp.invoice_payload,
        charge: sp.telegram_payment_charge_id,
        user: msg.from?.id ?? null,
        currency: sp.currency,
        amount: sp.total_amount,
      });
      if (r.status === 'orphan') console.warn('[thanh toán] giao dịch không khớp đơn nào — xem data/payments, cân nhắc hoàn tiền');
      if (r.status === 'applied') {
        const v = vi(msg.from);
        const name = r.plan === 'pro' ? 'Pro' : 'Plus';
        return res.json(
          reply(
            msg.chat.id,
            v
              ? `Cảm ơn bạn! KetKin ${name} có hiệu lực tới ${fmtDate(r.until)}. Mở lại két để thấy dung lượng mới.`
              : `Thank you! KetKin ${name} is active until ${fmtDate(r.until)}. Reopen the vault to see the new storage.`
          )
        );
      }
      return res.json({ ok: true });
    }

    // 3) Telegram báo đã hoàn tiền
    const rp = msg?.refunded_payment;
    if (rp) {
      await recordRefund(rp.telegram_payment_charge_id);
      return res.json({ ok: true });
    }

    // 4) lệnh văn bản trong chat riêng với bot
    if (msg?.chat?.type === 'private' && typeof msg.text === 'string') {
      const text = commandReply(msg);
      if (text) return res.json(reply(msg.chat.id, text));
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('[telegram webhook]', e?.message ?? e);
    res.status(500).json({ error: 'internal error' });
  }
});

export default router;
