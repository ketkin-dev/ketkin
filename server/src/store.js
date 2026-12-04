/**
 * Lưu vault metadata (salt, wrapPw/wrapSeed, kdf, folders/items đã mã hóa) — 1 file
 * JSON phẳng mỗi user, tra theo telegram_id. Không dùng DB ngoài để khỏi thêm phụ
 * thuộc native module phải compile (better-sqlite3...) khó verify trên máy không có Node.
 *
 * Giới hạn đã biết: ghi đè toàn bộ record mỗi lần PUT (không merge), nên 2 thiết bị
 * cùng sửa két đồng thời có thể làm thiết bị ghi sau đè mất thay đổi của thiết bị
 * ghi trước (last-write-wins). Chấp nhận được cho 1 người dùng 1 két; nếu cần đa
 * thiết bị dùng đồng thời thật, phải thêm optimistic lock (so updatedAt) hoặc đổi
 * sang DB có transaction.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

function sanitizeTelegramId(telegramId) {
  const id = Number(telegramId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('telegram_id khong hop le');
  return id;
}

function vaultPath(telegramId) {
  const id = sanitizeTelegramId(telegramId);
  return path.join(config.dataDir, 'vaults', `${id}.json`);
}

/** data/vault-backups/<telegram_id>/<epoch_ms>.json — chỉ là ciphertext như bản chính. */
export function backupDir(telegramId) {
  return path.join(config.dataDir, 'vault-backups', String(sanitizeTelegramId(telegramId)));
}

export async function listBackups(telegramId) {
  try {
    const names = await fs.readdir(backupDir(telegramId));
    return names.filter((n) => /^\d+\.json$/.test(n)).sort((a, b) => Number.parseInt(b) - Number.parseInt(a));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

/**
 * Trước khi ghi đè: chép bản hiện tại thành 1 bản sao lưu, nhưng tối đa 1 bản mỗi
 * VAULT_BACKUP_INTERVAL_SECONDS. Ghi liên tục (kể cả do kẻ có token) không đẩy được
 * bản cũ ra ngoài nhanh hơn nhịp đó. Khôi phục: chép tay 1 file trong thư mục này đè
 * lên data/vaults/<id>.json (xem README).
 */
async function backupCurrent(telegramId, currentPath) {
  const dir = backupDir(telegramId);
  const existing = await listBackups(telegramId);
  const newest = existing.length ? Number.parseInt(existing[0]) : 0;
  if (Date.now() - newest < config.vaultBackupIntervalSeconds * 1000) return;
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.copyFile(currentPath, path.join(dir, `${Date.now()}.json`));
  } catch (e) {
    if (e.code === 'ENOENT') return; // chưa có két → không có gì để sao lưu
    throw e;
  }
  for (const old of (await listBackups(telegramId)).slice(config.vaultBackupKeep)) {
    await fs.rm(path.join(dir, old), { force: true });
  }
}

export async function getVault(telegramId) {
  try {
    const raw = await fs.readFile(vaultPath(telegramId), 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function putVault(telegramId, record) {
  const p = vaultPath(telegramId);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await backupCurrent(telegramId, p);
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(record));
  await fs.rename(tmp, p); // rename cùng filesystem -> atomic, không bao giờ để file nửa vời
}

/** Xóa tài khoản = xóa cả bản sao lưu (người dùng đã xác nhận bằng initData mới). */
export async function deleteVault(telegramId) {
  await fs.rm(vaultPath(telegramId), { force: true });
  await fs.rm(backupDir(telegramId), { recursive: true, force: true });
}
