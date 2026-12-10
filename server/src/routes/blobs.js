import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { requireAuth } from '../session.js';
import { isValidBlobId, blobPath, uploadPath, ensureUserDir, dirSize, deleteBlob, listBlobs } from '../blobStore.js';
import { config, blobWireLimit } from '../config.js';
import { rateLimit } from '../rateLimit.js';
import { getPlanRecord, effectivePlan, planBytes, storageState } from '../plans.js';
import { uploadBudget } from '../uploadBudget.js';

/** Ổ đĩa còn trống (byte); không đọc được thì coi như đủ. */
async function freeDiskBytes() {
  try {
    const st = await fsp.statfs(config.dataDir);
    return st.bavail * st.bsize;
  } catch {
    return Infinity;
  }
}

/**
 * Lượt tải lên đang chạy, theo tài khoản (chỉ trong RAM): acct → Set<{ bytes }>.
 * Dùng để hạn mức và mức trống ổ đĩa tính cả phần đang tải dở, không chỉ file đã lưu xong.
 */
const inflight = new Map();
function reserve(acct, up) {
  if (!inflight.has(acct)) inflight.set(acct, new Set());
  inflight.get(acct).add(up);
}
function unreserve(acct, up) {
  const set = inflight.get(acct);
  if (!set) return;
  set.delete(up);
  if (!set.size) inflight.delete(acct);
}
function reservedBy(acct, except) {
  let sum = 0;
  for (const up of inflight.get(acct) ?? []) if (up !== except) sum += up.bytes;
  return sum;
}
function reservedAll() {
  let sum = 0;
  for (const set of inflight.values()) for (const up of set) sum += up.bytes;
  return sum;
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
  if (declaredLen > blobWireLimit()) {
    return res.status(413).json({ error: 'file vuot gioi han 1 file' });
  }
  // hạn mức theo gói đang có (miễn phí / Plus / Pro); tính cả thùng rác như trước
  const plan = effectivePlan(await getPlanRecord(acct).catch(() => ({}))).plan;
  const quota = planBytes(plan);
  const usedBefore = await dirSize(dir);
  // tính cả các lượt tải KHÁC của tài khoản này đang chạy: trước đây chỉ so với file đã lưu xong
  // → gửi nhiều file song song (hoặc không khai Content-Length) là cùng lọt qua hạn mức
  if (usedBefore + reservedBy(acct) + declaredLen > quota) {
    return res.status(507).json({ error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' });
  }
  if ((await freeDiskBytes()) - reservedAll() - declaredLen < config.minFreeDiskBytes) {
    return res.status(507).json({ error: 'server tam het cho', code: 'SERVER_FULL' });
  }
  const budget = uploadBudget(req, plan);
  const over = budget.fits(declaredLen);
  if (over) return res.status(over[0]).json(over[1]);

  // giữ chỗ cho lượt tải này tới khi xong (hoặc đứt): số byte = max(khai báo, đã nhận)
  const up = { bytes: declaredLen };
  reserve(acct, up);
  let saved = false;
  res.on('close', () => {
    unreserve(acct, up);
    if (!saved) budget.refund();
  });

  let total = 0;
  let abortWith = null; // [status, body] khi tự cắt lượt tải
  let responded = false;
  const finishOnce = (status, body) => {
    if (responded) return;
    responded = true;
    res.status(status).json(body);
  };

  const ws = fs.createWriteStream(tmp);
  const abort = (status, body) => {
    if (abortWith) return;
    abortWith = [status, body];
    req.unpipe(ws);
    ws.destroy();
    // trả lời trước rồi mới cắt kết nối (không đọc nốt phần còn lại của file)
    res.setHeader('Connection', 'close');
    finishOnce(status, body);
    res.once('finish', () => req.destroy());
  };

  req.on('data', (chunk) => {
    total += chunk.length;
    if (total > up.bytes) up.bytes = total;
    if (total > blobWireLimit()) abort(413, { error: 'file vuot gioi han' });
    else if (usedBefore + reservedBy(acct, up) + total > quota) {
      abort(507, { error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' });
    } else {
      const over = budget.charge(chunk.length);
      if (over) abort(...over);
    }
  });

  req.on('aborted', () => {
    abortWith ??= [400, { error: 'ket noi bi dut' }];
    ws.destroy();
  });

  // ws bị hủy (vượt giới hạn / đứt kết nối) thì không có 'finish' — dọn file tạm ở đây,
  // nếu không file .tmp nằm lại trên đĩa mãi mà không tính vào hạn mức của ai
  ws.on('close', () => {
    if (abortWith) fsp.unlink(tmp).catch(() => {});
  });

  ws.on('error', async () => {
    await fsp.unlink(tmp).catch(() => {});
    finishOnce(500, { error: 'ghi file loi' });
  });

  ws.on('finish', async () => {
    if (abortWith) return;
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
    saved = true;
    finishOnce(200, { ok: true, size: total });
  });

  req.pipe(ws);
});

/* ------------------------------ tải lên theo phần ------------------------------ */
/**
 * File lớn không gửi trong 1 request: Cloudflare (gói miễn phí) chặn request trên 100 MB, mạng điện
 * thoại đứt giữa chừng thì phải gửi lại từ đầu. Client gửi từng phần nối tiếp nhau, server ghép
 * vào DATA_DIR/blobs/<tài khoản>/.uploads/<blobId>:
 *
 *   GET /api/blobs/:blobId/upload                  → { offset }  — đã nhận bao nhiêu byte (409 nếu blob đã có)
 *   PUT /api/blobs/:blobId/upload?offset=N&total=T   body = byte N … N+len−1 của file (len ≤ UPLOAD_PART_MAX)
 *       → { offset }                   chưa đủ T byte
 *       → { ok, done: true, size: T }  đủ: thành blob, bất biến như PUT /:blobId (409 nếu đã có)
 *       → 409 { code: 'OFFSET', offset }       N lệch chỗ server đang có: gửi tiếp từ offset đó
 *       → 409 { code: 'UPLOAD_BUSY' }          đang nhận 1 phần khác của chính file này
 *
 * Mỗi phần ghi ra file tạm, nhận đủ phần đó mới nối vào file ghép → file ghép luôn dừng đúng cuối
 * một phần đã nhận trọn. Hạn mức và chỗ trống ổ đĩa tính cho CẢ phần còn lại (T − N) ngay từ phần
 * đầu: hết chỗ thì báo luôn, không đợi tải gần xong mới từ chối. File ghép tính vào hạn mức, quá
 * 24 giờ không ai gửi tiếp thì bị dọn (blobStore.sweepTrash). Nội dung vẫn là ciphertext GCM: ghép
 * sai / bị sửa thì client giải mã báo lỗi, không đọc ra dữ liệu sai.
 */
const UPLOAD_PART_MAX = 16 * 1024 * 1024;
const uploading = new Set(); // `${acct}/${blobId}` đang nhận 1 phần

async function sizeOf(file) {
  try {
    return (await fsp.stat(file)).size;
  } catch (e) {
    if (e.code === 'ENOENT') return 0;
    throw e;
  }
}

const intParam = (v) => (typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : NaN);

/**
 * Nhận body vào file tạm. check(sốByteĐãNhận) trả [status, body] để cắt ngay (vượt giới hạn).
 * → { bytes } khi nhận trọn; { reject: [status, body], dropped } khi cắt / đứt kết nối (file tạm đã xóa).
 */
function receiveTo(req, file, check) {
  return new Promise((resolve) => {
    let got = 0;
    let failed = false;
    let settled = false;
    const ws = fs.createWriteStream(file);
    const fail = (reject, dropped = false) => {
      if (settled) return;
      settled = failed = true;
      req.unpipe(ws);
      ws.destroy();
      resolve({ reject, dropped });
    };
    req.on('data', (chunk) => {
      got += chunk.length;
      const why = check(got);
      if (why) fail(why);
    });
    req.on('close', () => {
      if (!req.complete) fail([400, { error: 'ket noi bi dut' }], true);
    });
    // bị hủy thì không có 'finish' — xóa file tạm khi stream đóng hẳn (kể cả lúc chưa kịp mở file)
    ws.on('close', () => {
      if (failed) fsp.unlink(file).catch(() => {});
    });
    ws.on('error', () => fail([500, { error: 'ghi file loi' }]));
    ws.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve({ bytes: got });
    });
    req.pipe(ws);
  });
}

router.get('/:blobId/upload', rateLimit({ windowMs: 60_000, max: 120 }), async (req, res, next) => {
  const { blobId } = req.params;
  if (!isValidBlobId(blobId)) return res.status(400).json({ error: 'blob_id khong hop le' });
  try {
    if (fs.existsSync(blobPath(req.auth.acct, blobId))) return res.status(409).json({ error: 'blob da ton tai' });
    res.json({ offset: await sizeOf(uploadPath(req.auth.acct, blobId)), partMax: UPLOAD_PART_MAX });
  } catch (e) {
    next(e);
  }
});

router.put('/:blobId/upload', rateLimit({ windowMs: 60_000, max: 240 }), async (req, res, next) => {
  const { blobId } = req.params;
  if (!isValidBlobId(blobId)) return res.status(400).json({ error: 'blob_id khong hop le' });
  const offset = intParam(req.query.offset);
  const total = intParam(req.query.total);
  const declaredLen = Number(req.headers['content-length'] || 0);
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(total) || total < 1 || offset > total) {
    return res.status(400).json({ error: 'offset/total khong hop le' });
  }
  if (total > blobWireLimit()) return res.status(413).json({ error: 'file vuot gioi han 1 file' });
  if (!(declaredLen >= 0) || declaredLen > UPLOAD_PART_MAX || offset + declaredLen > total) {
    return res.status(413).json({ error: 'phan qua lon' });
  }

  const acct = req.auth.acct;
  const key = `${acct}/${blobId}`;
  if (uploading.has(key)) return res.status(409).json({ error: 'dang nhan phan khac', code: 'UPLOAD_BUSY' });
  uploading.add(key);
  const up = { bytes: declaredLen };
  let tmp = null;
  let budget = null;
  let partOk = false;
  try {
    const dir = await ensureUserDir(acct);
    const dest = blobPath(acct, blobId);
    const staging = uploadPath(acct, blobId);
    await fsp.mkdir(path.dirname(staging), { recursive: true });
    if (fs.existsSync(dest)) {
      await fsp.unlink(staging).catch(() => {});
      return res.status(409).json({ error: 'blob da ton tai' });
    }

    let have = await sizeOf(staging);
    if (have > total) {
      // file ghép cũ của lần tải khác (dài hơn file này) — bỏ, gửi lại từ đầu
      await fsp.unlink(staging).catch(() => {});
      have = 0;
    }
    if (offset !== have) return res.status(409).json({ error: 'sai vi tri', code: 'OFFSET', offset: have });

    const plan = effectivePlan(await getPlanRecord(acct).catch(() => ({}))).plan;
    const quota = planBytes(plan);
    const usedBefore = await dirSize(dir); // đã gồm phần ghép sẵn
    const rest = total - offset;
    if (usedBefore + reservedBy(acct) + rest > quota) {
      return res.status(507).json({ error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' });
    }
    if ((await freeDiskBytes()) - reservedAll() - rest < config.minFreeDiskBytes) {
      return res.status(507).json({ error: 'server tam het cho', code: 'SERVER_FULL' });
    }
    // hạn mức trong ngày: phải còn đủ cho cả phần còn lại của file, tính dần theo byte nhận được
    budget = uploadBudget(req, plan);
    const over = budget.fits(rest);
    if (over) return res.status(over[0]).json(over[1]);

    reserve(acct, up);
    let counted = 0;
    tmp = `${staging}.${process.pid}.${Date.now()}.tmp`;
    const got = await receiveTo(req, tmp, (n) => {
      if (n > up.bytes) up.bytes = n;
      if (n > UPLOAD_PART_MAX || offset + n > total) return [413, { error: 'phan qua lon' }];
      if (usedBefore + reservedBy(acct, up) + n > quota) {
        return [507, { error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' }];
      }
      const why = budget.charge(n - counted);
      counted = n;
      return why;
    });
    if (got.reject) {
      tmp = null; // receiveTo tự xóa
      if (got.dropped) return;
      // trả lời rồi mới cắt kết nối (không đọc nốt phần còn lại)
      res.setHeader('Connection', 'close');
      res.status(got.reject[0]).json(got.reject[1]);
      res.once('finish', () => req.destroy());
      return;
    }

    await pipeline(fs.createReadStream(tmp), fs.createWriteStream(staging, { flags: 'a' }));
    await fsp.unlink(tmp).catch(() => {});
    tmp = null;
    partOk = true;
    const now = offset + got.bytes;
    if (now < total) return res.json({ offset: now });

    // đủ T byte: thành blob — link() báo EEXIST nếu đã có, không bao giờ ghi đè
    try {
      await fsp.link(staging, dest);
    } catch (e) {
      await fsp.unlink(staging).catch(() => {});
      if (e.code === 'EEXIST') return res.status(409).json({ error: 'blob da ton tai' });
      throw e;
    }
    await fsp.unlink(staging).catch(() => {});
    if ((await dirSize(dir)) > quota) {
      await fsp.unlink(dest).catch(() => {});
      return res.status(507).json({ error: 'vuot han muc luu tru', code: 'QUOTA_EXCEEDED' });
    }
    res.json({ ok: true, done: true, size: total });
  } catch (e) {
    next(e);
  } finally {
    unreserve(acct, up);
    if (!partOk) budget?.refund();
    if (tmp) fsp.unlink(tmp).catch(() => {});
    uploading.delete(key);
  }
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
