/**
 * Tài khoản = khóa công khai Ed25519 sinh từ 12 từ phía client (xem src/lib/identity.ts
 * của app). Server chỉ giữ khóa công khai + thời điểm tạo — không có ID Telegram, tên,
 * số điện thoại hay bất cứ gì nối tài khoản với một người cụ thể.
 *
 * accountId = hex(SHA-256(khóa công khai)) — dùng làm tên thư mục/file trên đĩa.
 * Chuỗi được ký phải khớp từng byte với authMessage() phía client.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

export const AUTH_PROTOCOL = 'ketkin-auth/1';

const ACCOUNT_RE = /^[0-9a-f]{64}$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;
// tiền tố DER SubjectPublicKeyInfo của Ed25519 (OID 1.3.101.112) — ghép với 32 byte khóa
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function isValidAccountId(id) {
  return typeof id === 'string' && ACCOUNT_RE.test(id);
}

/** Khóa công khai base64url → 32 byte. Chỉ nhận dạng chuẩn (không đệm "=") để chuỗi ký khớp từng byte. */
export function decodePublicKey(pubB64) {
  if (typeof pubB64 !== 'string' || pubB64.length !== 43 || !B64URL_RE.test(pubB64)) return null;
  const bytes = Buffer.from(pubB64, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== pubB64) return null;
  return bytes;
}

export function accountIdOf(pubBytes) {
  return crypto.createHash('sha256').update(pubBytes).digest('hex');
}

export function authMessage(purpose, audience, nonce, pubB64) {
  return Buffer.from(
    [AUTH_PROTOCOL, `purpose: ${purpose}`, `audience: ${audience}`, `nonce: ${nonce}`, `pub: ${pubB64}`].join('\n'),
    'utf8'
  );
}

export function verifySignature(pubBytes, message, sigB64) {
  if (typeof sigB64 !== 'string' || sigB64.length !== 86 || !B64URL_RE.test(sigB64)) return false;
  const sig = Buffer.from(sigB64, 'base64url');
  if (sig.length !== 64) return false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, pubBytes]),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(null, message, key, sig);
  } catch {
    return false;
  }
}

/**
 * Origin mà chữ ký phải nhắm tới. Đặt API_ORIGIN khi deploy; thiếu thì lấy từ request
 * (sau proxy cần TRUST_PROXY=1 để đọc đúng https).
 */
export function audienceFor(req) {
  return config.apiOrigin ?? `${req.protocol}://${req.get('host')}`;
}

function accountPath(accountId) {
  if (!isValidAccountId(accountId)) throw new Error('account_id khong hop le');
  return path.join(config.dataDir, 'accounts', `${accountId}.json`);
}

export async function getAccount(accountId) {
  try {
    return JSON.parse(await fs.readFile(accountPath(accountId), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function accountExists(accountId) {
  try {
    await fs.access(accountPath(accountId));
    return true;
  } catch {
    return false;
  }
}

/** Tạo tài khoản; true = mới tạo, false = đã có từ trước. Ghi kiểu "wx": 2 request đua nhau không đè nhau. */
export async function createAccount(accountId, pubB64) {
  const p = accountPath(accountId);
  await fs.mkdir(path.dirname(p), { recursive: true });
  try {
    await fs.writeFile(p, JSON.stringify({ pub: pubB64, createdAt: Date.now() }), { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
}

export async function deleteAccount(accountId) {
  await fs.rm(accountPath(accountId), { force: true });
}
