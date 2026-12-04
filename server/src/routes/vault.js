import express from 'express';
import { requireAuth, requireFreshInitData } from '../session.js';
import { getVault, putVault, deleteVault } from '../store.js';
import { deleteAllBlobsFor } from '../blobStore.js';
import { rateLimit } from '../rateLimit.js';

const router = express.Router();
router.use(requireAuth);

/** Trả đúng những gì đã lưu — toàn ciphertext, salt, kdf params. Không có plaintext. */
router.get('/', rateLimit({ windowMs: 60_000, max: 60 }), async (req, res, next) => {
  try {
    const record = await getVault(req.auth.telegramId);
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
 * chỉ kiểm tra đây có đúng là object JSON không rồi lưu nguyên vẹn. Bản trước đó
 * được giữ lại làm sao lưu (xem store.backupCurrent).
 * Rate-limit đặt TRƯỚC express.json: bị chặn thì khỏi tốn công đọc 16MB body.
 */
router.put('/', rateLimit({ windowMs: 60_000, max: 30 }), express.json({ limit: '16mb' }), async (req, res, next) => {
  try {
    const record = req.body;
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return res.status(400).json({ error: 'body phai la object' });
    }
    await putVault(req.auth.telegramId, record);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

/**
 * Xóa tài khoản: xóa vault + sao lưu + toàn bộ file của đúng telegram_id này.
 * Bắt buộc initData MỚI (header X-Telegram-Init-Data) — session token một mình không đủ.
 */
router.delete('/', rateLimit({ windowMs: 60_000, max: 10 }), requireFreshInitData, async (req, res, next) => {
  try {
    await deleteVault(req.auth.telegramId);
    await deleteAllBlobsFor(req.auth.telegramId);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default router;
