/**
 * Lưu file ciphertext (chunk đã mã hóa AES-GCM phía client) xuống đĩa, 1 thư mục
 * riêng mỗi tài khoản (accountId). Server chỉ thấy bytes ngẫu nhiên — không có khóa để đọc.
 */

import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { isValidAccountId } from './identity.js';

// blobId do client đặt tên (vd "ab12cd34.v1") — chặn path traversal / ký tự lạ.
// Bắt đầu bằng chữ/số: không cho đụng tên ẩn như ".trash".
const BLOB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const TRASH = '.trash';
// file đang tải lên theo phần (routes/blobs.js): .uploads/<blobId>, tính vào hạn mức, quá hạn thì dọn
const UPLOADS = '.uploads';
const UPLOAD_MAX_AGE_MS = 24 * 3600_000;

export function isValidBlobId(id) {
  return typeof id === 'string' && BLOB_ID_RE.test(id) && !id.includes('..');
}

function sanitizeAccount(acct) {
  if (!isValidAccountId(acct)) throw new Error('account_id khong hop le');
  return acct;
}

export function userBlobDir(acct) {
  return path.join(config.dataDir, 'blobs', sanitizeAccount(acct));
}

export function blobPath(acct, blobId) {
  if (!isValidBlobId(blobId)) throw new Error('blob_id khong hop le');
  return path.join(userBlobDir(acct), blobId);
}

/** Chỗ ghép dần 1 file đang tải lên theo phần (chưa phải blob: không nằm trong danh sách, không đọc được). */
export function uploadPath(acct, blobId) {
  if (!isValidBlobId(blobId)) throw new Error('blob_id khong hop le');
  return path.join(userBlobDir(acct), UPLOADS, blobId);
}

export async function ensureUserDir(acct) {
  const dir = userBlobDir(acct);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Dung lượng đang chiếm — tính CẢ thùng rác (để xóa-rồi-up liên tục không lấp đầy đĩa) và file
 * đang tải lên dở (để tải dở nhiều file không vượt hạn mức).
 */
export async function dirSize(dir) {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && (entry.name === TRASH || entry.name === UPLOADS)) {
      total += await dirSize(path.join(dir, entry.name));
    } else if (entry.isFile() && !entry.name.endsWith('.tmp')) {
      try {
        const st = await fs.stat(path.join(dir, entry.name));
        total += st.size;
      } catch {
        /* file vừa bị xóa song song - bỏ qua */
      }
    }
  }
  return total;
}

/** Blob đang dùng (không tính thùng rác, file tạm): [{ id, size, at }]. */
export async function listBlobs(acct) {
  const dir = userBlobDir(acct);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isValidBlobId(entry.name) || entry.name.endsWith('.tmp')) continue;
    try {
      const st = await fs.stat(path.join(dir, entry.name));
      out.push({ id: entry.name, size: st.size, at: Math.round(st.mtimeMs) });
    } catch {
      /* vừa bị xóa song song */
    }
  }
  return out;
}

export function blobExistsSync(acct, blobId) {
  try {
    return fssync.existsSync(blobPath(acct, blobId));
  } catch {
    return false;
  }
}

/**
 * Xóa mềm: dời vào .trash/<blobId>.<epoch_ms>, xóa hẳn sau BLOB_TRASH_SECONDS. Token bị
 * lộ mà xóa từng file thì vẫn cứu được trong thời gian đó (chép tay về chỗ cũ).
 */
export async function deleteBlob(acct, blobId) {
  const src = blobPath(acct, blobId);
  const trashDir = path.join(userBlobDir(acct), TRASH);
  await fs.mkdir(trashDir, { recursive: true });
  try {
    await fs.rename(src, path.join(trashDir, `${blobId}.${Date.now()}`));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}

/** Xóa hẳn những blob đã nằm trong thùng rác quá hạn. Trả về số file đã xóa. */
export async function sweepTrash(now = Date.now()) {
  const root = path.join(config.dataDir, 'blobs');
  let removed = 0;
  let users;
  try {
    users = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const u of users) {
    if (!u.isDirectory()) continue;
    removed += await sweepUploads(path.join(root, u.name, UPLOADS), now);
    const trashDir = path.join(root, u.name, TRASH);
    let names;
    try {
      names = await fs.readdir(trashDir);
    } catch {
      continue;
    }
    for (const name of names) {
      const deletedAt = Number(name.slice(name.lastIndexOf('.') + 1));
      if (Number.isFinite(deletedAt) && now - deletedAt > config.blobTrashSeconds * 1000) {
        await fs.rm(path.join(trashDir, name), { force: true });
        removed++;
      }
    }
  }
  return removed;
}

/** Bỏ file tải lên dở quá 24 giờ không ai gửi tiếp (máy mất mạng hẳn, xóa mục trước khi tải xong…). */
async function sweepUploads(dir, now) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    try {
      const st = await fs.stat(path.join(dir, name));
      if (now - st.mtimeMs > UPLOAD_MAX_AGE_MS) {
        await fs.rm(path.join(dir, name), { force: true });
        removed++;
      }
    } catch {
      /* vừa xong / vừa bị xóa song song */
    }
  }
  return removed;
}

/** Xóa tài khoản: xóa hẳn mọi blob kể cả thùng rác (đã xác nhận bằng chữ ký mới). */
export async function deleteAllBlobsFor(acct) {
  await fs.rm(userBlobDir(acct), { recursive: true, force: true });
}
