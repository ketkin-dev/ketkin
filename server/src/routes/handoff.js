/**
 * Chuyển file sang trình duyệt ngoài (Telegram trên điện thoại không cho web app tải file về máy).
 *
 * App mã hóa các file đã giải mã bằng một khóa ngẫu nhiên DÙNG MỘT LẦN, gửi bản mã hóa lên đây,
 * rồi mở https://ketkin.app/dl#<id>.<khóa> bằng Chrome. Khóa nằm sau dấu # nên trình duyệt không
 * bao giờ gửi nó lên server: server chỉ giữ ciphertext, không đọc được file.
 *
 *   POST   /api/handoff[?ttl=giây] (cần đăng nhập) body = ciphertext → { id, expiresIn }
 *   GET    /api/handoff/:id  (không cần đăng nhập — id 128 bit ngẫu nhiên) → ciphertext, rồi XÓA
 *   DELETE /api/handoff/:id  trang /dl gọi khi đã giải mã xong
 *
 * Cũng dùng cho "Gửi tự hủy" (trang /s): cùng cách mã hóa, chỉ khác thời hạn (ttl: 10 phút, 1 giờ,
 * 1 ngày hoặc 7 ngày). GET chỉ trả được MỘT lần: file được đổi tên (giành quyền đọc, nguyên tử) rồi
 * xóa sau khi gửi xong — ai lấy trước thì người sau nhận 404, kể cả kẻ chặn được link.
 * Thời điểm hết hạn lưu ở giờ sửa (mtime) của file. Không tính vào hạn mức két.
 * Mỗi tài khoản giữ tối đa HANDOFF_MAX_ACCOUNT_BYTES bản chưa ai mở (sổ trong RAM, xem pendingByAcct).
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
// thời hạn người gửi được chọn (giây) — "Gửi tự hủy": 1 giờ / 1 ngày / 7 ngày
const ALLOWED_TTL = new Set([600, 3600, 86400, 604800]);
// Cloudflare (gói miễn phí) chặn request lớn hơn 100 MB
const MAX_BYTES = Number(process.env.HANDOFF_MAX_BYTES || 95 * 1024 * 1024);
// tổng mọi bản đang chờ — không để ai lấp đầy ổ bằng đường này
const MAX_TOTAL_BYTES = Number(process.env.HANDOFF_MAX_TOTAL_BYTES || 2 * 1024 ** 3);
// mỗi tài khoản chỉ được giữ chừng này bản đang chờ (chưa ai mở, chưa hết hạn): không để 1
// tài khoản lấp đầy MAX_TOTAL_BYTES làm "Gửi tự hủy" / tải qua Chrome hỏng với mọi người
const MAX_ACCOUNT_BYTES = Number(process.env.HANDOFF_MAX_ACCOUNT_BYTES || 300 * 1024 * 1024);

const dir = () => join(config.dataDir, 'handoff');
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const fileOf = (id) => join(dir(), `${id}.bin`);
// file tạm (.tmp đang nhận, .reading đang gửi) bỏ dở quá lâu thì dọn
const STALE_MS = 3600_000;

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
  // sổ giữ chỗ trong RAM: bỏ phần đã hết hạn (tài khoản không gửi lại thì cũng không đọng mãi)
  for (const [acct, mine] of pendingByAcct) {
    for (const [id, e] of mine) if (now > e.exp) mine.delete(id);
    if (!mine.size) pendingByAcct.delete(acct);
  }
  for (const f of await fsp.readdir(dir()).catch(() => [])) {
    const p = join(dir(), f);
    const st = await fsp.stat(p).catch(() => null);
    if (!st) continue;
    // .bin: mtime = lúc hết hạn; file tạm: mtime = lần ghi cuối
    const dead = f.endsWith('.bin') ? now > st.mtimeMs : now - st.mtimeMs > STALE_MS;
    if (dead) await fsp.unlink(p).catch(() => {});
  }
}

/*
 * Bản đang chờ của từng tài khoản — CHỈ trong RAM (khởi động lại là quên, không ghi đĩa):
 * acct → Map(id → { bytes, exp }). Không có chiều ngược id → tài khoản; bản đã được mở (file
 * không còn) hay hết hạn thì bỏ ra ở lần gửi kế tiếp của chính tài khoản đó.
 */
const pendingByAcct = new Map();

async function accountPending(acct, now = Date.now()) {
  const mine = pendingByAcct.get(acct);
  if (!mine) return 0;
  let n = 0;
  for (const [id, e] of mine) {
    const alive = now <= e.exp && (e.reserved || (await fsp.stat(fileOf(id)).then(() => true, () => false)));
    if (alive) n += e.bytes;
    else mine.delete(id);
  }
  if (!mine.size) pendingByAcct.delete(acct);
  return n;
}

function track(acct, id, entry) {
  if (!pendingByAcct.has(acct)) pendingByAcct.set(acct, new Map());
  pendingByAcct.get(acct).set(id, entry);
}

function untrack(acct, id) {
  const mine = pendingByAcct.get(acct);
  mine?.delete(id);
  if (mine && !mine.size) pendingByAcct.delete(acct);
}

const router = express.Router();

router.post('/', rateLimit({ windowMs: 60_000, max: 20 }), requireAuth, async (req, res) => {
  const ttl = req.query.ttl === undefined ? Math.round(TTL_MS / 1000) : Number(req.query.ttl);
  if (req.query.ttl !== undefined && !ALLOWED_TTL.has(ttl)) return res.status(400).json({ error: 'ttl khong hop le', code: 'BAD_TTL' });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BYTES) return res.status(413).json({ error: 'qua lon', code: 'TOO_LARGE', max: MAX_BYTES });
  const acct = req.auth.acct;
  const mineBefore = await accountPending(acct);
  if (mineBefore + declared > MAX_ACCOUNT_BYTES)
    return res.status(429).json({ error: 'dang cho qua nhieu', code: 'ACCOUNT_FULL', max: MAX_ACCOUNT_BYTES });
  try {
    await fsp.mkdir(dir(), { recursive: true });
    if ((await usedBytes()) + declared > MAX_TOTAL_BYTES) return res.status(507).json({ error: 'server tam het cho', code: 'SERVER_FULL' });
  } catch {
    return res.status(500).json({ error: 'khong tao duoc thu muc' });
  }

  const id = crypto.randomBytes(16).toString('base64url');
  // giữ chỗ ngay (2 request cùng lúc của 1 tài khoản không cùng lọt qua kiểm tra ở trên)
  track(acct, id, { bytes: declared, exp: Date.now() + ttl * 1000, reserved: true });
  const dest = fileOf(id);
  const tmp = `${dest}.tmp`;
  let total = 0;
  let aborted = false;
  let responded = false;
  const finish = (status, body) => {
    if (responded) return;
    responded = true;
    if (status === 200) track(acct, id, { bytes: total, exp: Date.now() + ttl * 1000, reserved: false });
    else untrack(acct, id);
    res.status(status).json(body);
  };
  let overAccount = false;

  const ws = fs.createWriteStream(tmp, { flags: 'wx' });
  req.on('data', (chunk) => {
    total += chunk.length;
    if (total > MAX_BYTES || mineBefore + total > MAX_ACCOUNT_BYTES) {
      overAccount = total <= MAX_BYTES;
      aborted = true;
      ws.destroy();
      req.destroy();
    }
  });
  req.on('aborted', () => {
    aborted = true;
    ws.destroy();
  });
  // bị cắt giữa chừng (quá lớn / người gửi bỏ dở): 'finish' không chạy → tự trả chỗ đã giữ
  ws.on('close', () => {
    if (!aborted || responded) return;
    responded = true;
    untrack(acct, id);
    fsp.unlink(tmp).catch(() => {});
  });
  ws.on('error', async () => {
    await fsp.unlink(tmp).catch(() => {});
    finish(500, { error: 'ghi file loi' });
  });
  ws.on('finish', async () => {
    if (aborted || total < 28) {
      await fsp.unlink(tmp).catch(() => {});
      if (overAccount) return finish(429, { error: 'dang cho qua nhieu', code: 'ACCOUNT_FULL', max: MAX_ACCOUNT_BYTES });
      return finish(aborted ? 413 : 400, { error: aborted ? 'qua lon' : 'rong' });
    }
    try {
      await fsp.rename(tmp, dest);
      const now = new Date();
      await fsp.utimes(dest, now, new Date(now.getTime() + ttl * 1000)); // mtime = lúc hết hạn
    } catch {
      await fsp.unlink(tmp).catch(() => {});
      await fsp.unlink(dest).catch(() => {});
      return finish(500, { error: 'khong luu duoc' });
    }
    finish(200, { id, expiresIn: ttl });
  });
  req.pipe(ws);
});

router.get('/:id', rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(404).json({ error: 'not found' });
  const p = fileOf(id);
  const st = await fsp.stat(p).catch(() => null);
  if (!st || Date.now() > st.mtimeMs) {
    if (st) await fsp.unlink(p).catch(() => {});
    return res.status(404).json({ error: 'het han', code: 'EXPIRED' });
  }
  // giành quyền đọc: rename là nguyên tử → 2 request cùng lúc chỉ 1 cái thắng, cái kia nhận 404
  const reading = `${p}.${crypto.randomBytes(6).toString('hex')}.reading`;
  try {
    await fsp.rename(p, reading);
  } catch {
    return res.status(404).json({ error: 'het han', code: 'EXPIRED' });
  }
  const burn = () => fsp.unlink(reading).catch(() => {});
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(st.size));
  res.setHeader('Cache-Control', 'no-store');
  res.on('close', burn); // gửi xong hay đứt giữa chừng đều xóa — chỉ đọc được 1 lần
  fs.createReadStream(reading)
    .on('error', () => {
      burn();
      res.destroy();
    })
    .pipe(res);
});

router.delete('/:id', rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
  const { id } = req.params;
  if (ID_RE.test(id)) await fsp.unlink(fileOf(id)).catch(() => {});
  res.json({ ok: true });
});

export default router;
