import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { requireAuth } from '../session.js';
import { isValidBlobId, blobPath, ensureUserDir, dirSize, deleteBlob, listBlobs } from '../blobStore.js';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';
import { getPlanRecord, effectivePlan, planBytes, storageState } from '../plans.js';

/** Ổ đĩa còn trống (byte); không đọc được thì coi như đủ. */
async function freeDiskBytes() {
  try {
    const st = await fsp.statfs(config.dataDir);
    return st.bavail * st.bsize;
  } catch {
    return Infinity;
  }
}

const router = express.Router();
router.use(requireAuth);

/**
 * PUT /api/blobs/:blobId — ghi thẳng body (binary) xuống đĩa bằng stream, KHÔNG dùng
 * express.json()/express.raw() ở route này — nếu dùng sẽ ép Express đọc hết request
 * vào RAM trước, với file tới 300MB thì vài request đồng thời là tốn hết bộ nhớ server.
 * Pipe trực tiếp req -> file tmp -> link, chặn sớm nếu vượt MAX_BLOB_BYTES.
 *
 * Blob là BẤT BIẾN: blobId đã tồn tại thì trả 409, không ghi đè. Client luôn tạo
 * blobId mới cho mỗi phiên bản file (id.v1, id.v2…), nên ghi đè chỉ có thể là phá
 * hoại (token bị lộ ghi rác đè lên file thật). 409 khi client gửi lại cùng blob sau
 * khi đã lưu thành công thì coi như đã có — nội dung vẫn được GCM kiểm khi đọc.
 */
router.put('/:blobId', rateLimit({ windowMs: 60_000, max: 40 }), async (req, res) => {
  const { blobId } = req.params;
  if (!isValidBlobId(blobId)) return res.status(400).json({ error: 'blob_id khong hop le' });

  const acct = req.auth.acct;
  let dir;
  try {
    dir = await ensureUserDir(acct);
  } catch {
    return res.status(500).json({ error: 'khong tao duoc thu muc luu' });
  }

  const dest = blobPath(acct, blobId);
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  if (fs.existsSync(dest)) return res.status(409).json({ error: 'blob da ton tai' });

  const declaredLen = Number(req.headers['content-length'] || 0);
  if (declaredLen > config.maxBlobBytes) {
    return res.status(413).json({ error: 'file vuot gioi han 1 file' });
  }
  // hạn mức theo gói đang có (miễn phí / Plus / Pro); tính cả thùng rác như trước
  const quota = planBytes(effectivePlan(await getPlanRecord(acct).catch(() => ({}))).plan);
  const usedBefore = await dirSize(dir);
  if (usedBefore + declaredLen > quota) {
    return res.status(507).json({ error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' });
  }
  if ((await freeDiskBytes()) - declaredLen < config.minFreeDiskBytes) {
    return res.status(507).json({ error: 'server tam het cho', code: 'SERVER_FULL' });
  }

  let total = 0;
  let aborted = false;
  let responded = false;
  const finishOnce = (status, body) => {
    if (responded) return;
    responded = true;
    res.status(status).json(body);
  };

  const ws = fs.createWriteStream(tmp);

  req.on('data', (chunk) => {
    total += chunk.length;
    if (total > config.maxBlobBytes) {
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
    finishOnce(500, { error: 'ghi file loi' });
  });

  ws.on('finish', async () => {
    if (aborted) {
      await fsp.unlink(tmp).catch(() => {});
      return finishOnce(413, { error: 'file vuot gioi han' });
    }
    try {
      // link() báo EEXIST nếu dest đã có — không bao giờ ghi đè, kể cả 2 request đua nhau
      await fsp.link(tmp, dest);
    } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      if (e.code === 'EEXIST') return finishOnce(409, { error: 'blob da ton tai' });
      return finishOnce(500, { error: 'khong luu duoc file' });
    }
    await fsp.unlink(tmp).catch(() => {});
    // kiểm lại hạn mức sau khi ghi thật (phòng Content-Length thiếu/sai)
    const usedAfter = await dirSize(dir);
    if (usedAfter > quota) {
      await fsp.unlink(dest).catch(() => {});
      return finishOnce(507, { error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' });
    }
    finishOnce(200, { ok: true, size: total });
  });

  req.pipe(ws);
});

/**
 * GET /api/blobs — danh sách blob của tài khoản: id, kích thước, lúc tải lên (giờ server).
 * Client dùng để dọn blob không còn mục nào trỏ tới (xóa ở máy khác, bản cũ hết hạn…).
 * Server vốn đã biết hết những con số này — không lộ thêm gì.
 */
router.get('/', rateLimit({ windowMs: 60_000, max: 60 }), async (req, res, next) => {
  try {
    const { locked } = await storageState(req.auth.acct);
    const blobs = (await listBlobs(req.auth.acct)).map((b) => (locked.has(b.id) ? { ...b, locked: true } : b));
    res.json({ now: Date.now(), blobs });
  } catch (e) {
    next(e);
  }
});

router.get('/:blobId', rateLimit({ windowMs: 60_000, max: 120 }), async (req, res) => {
  const { blobId } = req.params;
  if (!isValidBlobId(blobId)) return res.status(400).json({ error: 'blob_id khong hop le' });
  // vượt hạn mức gói đang có (hết hạn chưa gia hạn): file vẫn nằm nguyên, chỉ tạm khóa
  try {
    if ((await storageState(req.auth.acct)).locked.has(blobId)) {
      return res.status(402).json({ error: 'file tam khoa: vuot han muc goi', code: 'LOCKED' });
    }
  } catch {
    return res.status(500).json({ error: 'internal error' });
  }

  const dest = blobPath(req.auth.acct, blobId);
  fs.stat(dest, (err, st) => {
    if (err) return res.status(404).json({ error: 'khong tim thay' });
    res.setHeader('Content-Length', String(st.size));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    const rs = fs.createReadStream(dest);
    rs.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    rs.pipe(res);
  });
});

router.delete('/:blobId', rateLimit({ windowMs: 60_000, max: 60 }), async (req, res, next) => {
  const { blobId } = req.params;
  if (!isValidBlobId(blobId)) return res.status(400).json({ error: 'blob_id khong hop le' });
  try {
    await deleteBlob(req.auth.acct, blobId);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default router;
