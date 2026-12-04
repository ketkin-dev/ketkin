/**
 * Lưu file ciphertext (chunk đã mã hóa AES-GCM phía client) xuống đĩa, 1 thư mục
 * riêng mỗi telegram_id. Server chỉ thấy bytes ngẫu nhiên — không có khóa để đọc.
 */

import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

// blobId do client đặt tên (vd "ab12cd34.v1") — chặn path traversal / ký tự lạ.
// Bắt đầu bằng chữ/số: không cho đụng tên ẩn như ".trash".
const BLOB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const TRASH = '.trash';

export function isValidBlobId(id) {
  return typeof id === 'string' && BLOB_ID_RE.test(id) && !id.includes('..');
}

function sanitizeTelegramId(telegramId) {
  const id = Number(telegramId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('telegram_id khong hop le');
  return id;
}

export function userBlobDir(telegramId) {
  return path.join(config.dataDir, 'blobs', String(sanitizeTelegramId(telegramId)));
}

export function blobPath(telegramId, blobId) {
  if (!isValidBlobId(blobId)) throw new Error('blob_id khong hop le');
  return path.join(userBlobDir(telegramId), blobId);
}

export async function ensureUserDir(telegramId) {
  const dir = userBlobDir(telegramId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** Dung lượng đang chiếm — tính CẢ thùng rác, để xóa-rồi-up liên tục không lấp đầy đĩa. */
export async function dirSize(dir) {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name === TRASH) {
      total += await dirSize(path.join(dir, TRASH));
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

export function blobExistsSync(telegramId, blobId) {
  try {
    return fssync.existsSync(blobPath(telegramId, blobId));
  } catch {
    return false;
  }
}

/**
 * Xóa mềm: dời vào .trash/<blobId>.<epoch_ms>, xóa hẳn sau BLOB_TRASH_SECONDS. Token bị
 * lộ mà xóa từng file thì vẫn cứu được trong thời gian đó (chép tay về chỗ cũ).
 */
export async function deleteBlob(telegramId, blobId) {
  const src = blobPath(telegramId, blobId);
  const trashDir = path.join(userBlobDir(telegramId), TRASH);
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

/** Xóa tài khoản: xóa hẳn mọi blob kể cả thùng rác (đã xác nhận bằng initData mới). */
export async function deleteAllBlobsFor(telegramId) {
  await fs.rm(userBlobDir(telegramId), { recursive: true, force: true });
}
