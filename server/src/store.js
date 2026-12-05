/**
 * Lưu vault metadata (salt, wrapPw/wrapSeed, kdf, folders/items đã mã hóa) — 1 file
 * JSON phẳng mỗi tài khoản, tra theo accountId (SHA-256 khóa công khai, không phải ID Telegram). Không dùng DB ngoài để khỏi thêm phụ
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
import { isValidAccountId } from './identity.js';

function sanitizeAccount(acct) {
  if (!isValidAccountId(acct)) throw new Error('account_id khong hop le');
  return acct;
}

function vaultPath(acct) {
  const id = sanitizeAccount(acct);
  return path.join(config.dataDir, 'vaults', `${id}.json`);
}

/** data/vault-backups/<account_id>/<epoch_ms>.json — chỉ là ciphertext như bản chính. */
export function backupDir(acct) {
  return path.join(config.dataDir, 'vault-backups', sanitizeAccount(acct));
}

export async function listBackups(acct) {
  try {
    const names = await fs.readdir(backupDir(acct));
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
async function backupCurrent(acct, currentPath) {
  const dir = backupDir(acct);
  const existing = await listBackups(acct);
  const newest = existing.length ? Number.parseInt(existing[0]) : 0;
  if (Date.now() - newest < config.vaultBackupIntervalSeconds * 1000) return;
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.copyFile(currentPath, path.join(dir, `${Date.now()}.json`));
  } catch (e) {
    if (e.code === 'ENOENT') return; // chưa có két → không có gì để sao lưu
    throw e;
  }
  for (const old of (await listBackups(acct)).slice(config.vaultBackupKeep)) {
    await fs.rm(path.join(dir, old), { force: true });
  }
}

export async function getVault(acct) {
  try {
    const raw = await fs.readFile(vaultPath(acct), 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function putVault(acct, record) {
  const p = vaultPath(acct);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await backupCurrent(acct, p);
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(record));
  await fs.rename(tmp, p); // rename cùng filesystem -> atomic, không bao giờ để file nửa vời
}

/** Xóa tài khoản = xóa cả bản sao lưu (người dùng đã xác nhận bằng chữ ký mới). */
export async function deleteVault(acct) {
  await fs.rm(vaultPath(acct), { force: true });
  await fs.rm(backupDir(acct), { recursive: true, force: true });
}
