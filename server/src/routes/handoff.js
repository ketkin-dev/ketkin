/**
 * Chuyển file sang trình duyệt ngoài (Telegram trên điện thoại không cho web app tải file về máy).
 *
 * App mã hóa các file đã giải mã bằng một khóa ngẫu nhiên DÙNG MỘT LẦN, gửi bản mã hóa lên đây,
 * rồi mở https://ketkin.app/dl#<id>.<khóa> bằng Chrome. Khóa nằm sau dấu # nên trình duyệt không
 * bao giờ gửi nó lên server: server chỉ giữ ciphertext, không đọc được file.
 *
 *   POST   /api/handoff      (cần đăng nhập) body = ciphertext → { id, expiresIn }
 *   GET    /api/handoff/:id  (không cần đăng nhập — id 128 bit ngẫu nhiên) → ciphertext
 *   DELETE /api/handoff/:id  trang /dl gọi khi đã giải mã xong
 *
 * Tự xóa sau HANDOFF_TTL_SECONDS (mặc định 10 phút). Không tính vào hạn mức két.
 */
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { join } from 'node:path';
import { requireAuth } from '../session.js';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';

const TTL_MS = Number(process.env.HANDOFF_TTL_SECONDS || 600) * 1000;
// Cloudflare (gói miễn phí) chặn request lớn hơn 100 MB
const MAX_BYTES = Number(process.env.HANDOFF_MAX_BYTES || 95 * 1024 * 1024);
// tổng mọi bản đang chờ — không để ai lấp đầy ổ bằng đường này
const MAX_TOTAL_BYTES = Number(process.env.HANDOFF_MAX_TOTAL_BYTES || 2 * 1024 ** 3);

const dir = () => join(config.dataDir, 'handoff');
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const fileOf = (id) => join(dir(), `${id}.bin`);

async function usedBytes() {
  let n = 0;
  for (const f of await fsp.readdir(dir()).catch(() => [])) {
    n += (await fsp.stat(join(dir(), f)).catch(() => ({ size: 0 }))).size;
  }
  return n;
}

/** Xóa bản quá hạn (và file tạm bỏ dở). Gọi định kỳ từ index.js. */
export async function sweepHandoff() {
  const now = Date.now();
  for (const f of await fsp.readdir(dir()).catch(() => [])) {
    const p = join(dir(), f);
    const st = await fsp.stat(p).catch(() => null);
    if (st && now - st.mtimeMs > TTL_MS) await fsp.unlink(p).catch(() => {});
  }
}

const router = express.Router();

router.post('/', rateLimit({ windowMs: 60_000, max: 20 }), requireAuth, async (req, res) => {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BYTES) return res.status(413).json({ error: 'qua lon', code: 'TOO_LARGE', max: MAX_BYTES });
  try {
    await fsp.mkdir(dir(), { recursive: true });
    if ((await usedBytes()) + declared > MAX_TOTAL_BYTES) return res.status(507).json({ error: 'server tam het cho', code: 'SERVER_FULL' });
  } catch {
    return res.status(500).json({ error: 'khong tao duoc thu muc' });
  }

  const id = crypto.randomBytes(16).toString('base64url');
  const dest = fileOf(id);
  const tmp = `${dest}.tmp`;
  let total = 0;
  let aborted = false;
  let responded = false;
  const finish = (status, body) => {
    if (responded) return;
    responded = true;
    res.status(status).json(body);
  };

  const ws = fs.createWriteStream(tmp, { flags: 'wx' });
  req.on('data', (chunk) => {
    total += chunk.length;
    if (total > MAX_BYTES) {
      aborted = true;
      ws.destroy();
      req.destroy();
    }
  });
  req.on('aborted', () => {
    aborted = true;
    ws.destroy();
  });
  ws.on('error', async () => {
    await fsp.unlink(tmp).catch(() => {});
    finish(500, { error: 'ghi file loi' });
  });
  ws.on('finish', async () => {
    if (aborted || total < 28) {
      await fsp.unlink(tmp).catch(() => {});
      return finish(aborted ? 413 : 400, { error: aborted ? 'qua lon' : 'rong' });
    }
    try {
      await fsp.rename(tmp, dest);
    } catch {
      await fsp.unlink(tmp).catch(() => {});
      return finish(500, { error: 'khong luu duoc' });
    }
    finish(200, { id, expiresIn: Math.round(TTL_MS / 1000) });
  });
  req.pipe(ws);
});

router.get('/:id', rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(404).json({ error: 'not found' });
  const p = fileOf(id);
  const st = await fsp.stat(p).catch(() => null);
  if (!st || Date.now() - st.mtimeMs > TTL_MS) {
    if (st) await fsp.unlink(p).catch(() => {});
    return res.status(404).json({ error: 'het han', code: 'EXPIRED' });
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(st.size));
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(p).on('error', () => res.destroy()).pipe(res);
});

router.delete('/:id', rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
  const { id } = req.params;
  if (ID_RE.test(id)) await fsp.unlink(fileOf(id)).catch(() => {});
  res.json({ ok: true });
});

export default router;
