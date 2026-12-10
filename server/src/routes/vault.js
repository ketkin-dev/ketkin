import express from 'express';
import { requireAuth, requireFreshProof } from '../session.js';
import { deleteAccount } from '../identity.js';
import { getVault, putVault, deleteVault, withAccountLock, revOf } from '../store.js';
import { deleteAllBlobsFor } from '../blobStore.js';
import { deletePlanData } from '../plans.js';
import { callBot } from '../telegramBot.js';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';

const router = express.Router();
router.use(requireAuth);

/** Trả đúng những gì đã lưu — toàn ciphertext, salt, kdf params. Không có plaintext. */
router.get('/', rateLimit({ windowMs: 60_000, max: 60 }), async (req, res, next) => {
  try {
    const record = await getVault(req.auth.acct);
    if (!record) return res.status(404).json({ error: 'chua co ket' });
    res.json(record);
  } catch (e) {
    next(e);
  }
});

/**
 * Ghi đè toàn bộ vault record (client gửi đúng object nó đã mã hóa: saltSeed, wrapSeed,
 * kdf, và từ schema 5 là `index` — khối mã hóa chứa cả cây thư mục + danh sách mục — cùng
 * `rev` mà client dùng để phát hiện rollback). Server KHÔNG đọc/hiểu nội dung,
 * chỉ kiểm tra hình dạng rồi lưu nguyên vẹn. Bản trước đó được giữ lại làm sao lưu
 * (xem store.backupCurrent).
 *
 * Header X-Ketkin-Base-Rev = rev của bản két client dựa vào khi sửa (0 = chưa có két
 * trên server). Khác rev đang lưu → 409 REV_CONFLICT kèm rev hiện tại: thiết bị khác
 * vừa ghi, client phải tải về gộp rồi ghi lại — không bao giờ đè mù lên thay đổi của
 * thiết bị khác. `rev` mới phải lớn hơn base.
 * Rate-limit đặt TRƯỚC express.json: bị chặn thì khỏi tốn công đọc 16MB body.
 */
router.put('/', rateLimit({ windowMs: 60_000, max: 30 }), express.json({ limit: '16mb' }), async (req, res, next) => {
  try {
    const record = req.body;
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return res.status(400).json({ error: 'body phai la object' });
    }
    const baseRaw = req.get('X-Ketkin-Base-Rev');
    const base = baseRaw !== undefined && /^\d{1,15}$/.test(baseRaw) ? Number(baseRaw) : NaN;
    if (!Number.isSafeInteger(base)) {
      return res.status(428).json({ error: 'thieu X-Ketkin-Base-Rev', code: 'BASE_REV_REQUIRED' });
    }
    if (!Number.isSafeInteger(record.rev) || record.rev <= base || !record.index || typeof record.index !== 'object') {
      return res.status(400).json({ error: 'rev hoac index khong hop le' });
    }
    const out = await withAccountLock(req.auth.acct, async () => {
      const current = revOf(await getVault(req.auth.acct));
      if (current !== base) return { status: 409, body: { error: 'ket da doi tren server', code: 'REV_CONFLICT', rev: current } };
      await putVault(req.auth.acct, record);
      return { status: 200, body: { ok: true, rev: record.rev } };
    });
    res.status(out.status).json(out.body);
  } catch (e) {
    next(e);
  }
});

/**
 * Xóa tài khoản: xóa vault + sao lưu + toàn bộ file + chính tài khoản (khóa công khai).
 * Bắt buộc chữ ký "delete" MỚI (header X-Ketkin-Proof) — session token một mình không đủ.
 */
router.delete('/', rateLimit({ windowMs: 60_000, max: 10 }), requireFreshProof, async (req, res, next) => {
  try {
    let subs = [];
    await withAccountLock(req.auth.acct, async () => {
      await deleteVault(req.auth.acct);
      await deleteAllBlobsFor(req.auth.acct);
      subs = await deletePlanData(req.auth.acct);
      await deleteAccount(req.auth.acct);
    });
    // gói tháng còn tự gia hạn: hủy luôn để Telegram không trừ Stars cho két đã xóa
    if (config.billing.enabled) {
      for (const { user, charge } of subs) {
        await callBot('editUserStarSubscription', { user_id: user, telegram_payment_charge_id: charge, is_canceled: true }).catch((e) =>
          console.warn('[thanh toán] chưa hủy được gói tự gia hạn của két vừa xóa:', e?.message ?? e)
        );
      }
    }
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default router;
