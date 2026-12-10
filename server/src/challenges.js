/**
 * Thử thách đăng nhập (nonce) dùng một lần, sống CHALLENGE_TTL_SECONDS.
 * Mỗi nonce gắn với một mục đích (login / register / delete): chữ ký xin để đăng nhập
 * không dùng được để xóa tài khoản.
 *
 * Nonce do server TỰ KÝ, không cất lúc cấp:
 *   nonce = base64url( mục đích 1 byte | hạn dùng 4 byte (giây) | ngẫu nhiên 16 byte | HMAC 16 byte )
 * HMAC dùng khóa ngẫu nhiên sinh mỗi lần server khởi động (không ghi ra đâu) → nonce không giả
 * được, và khởi động lại thì mọi nonce đang chờ hết hiệu lực (client xin cái mới là xong).
 * Cấp nonce không giữ gì trong bộ nhớ; chỉ nonce ĐÃ DÙNG với chữ ký hợp lệ mới được nhớ
 * (tới khi hết hạn) để chặn dùng lại.
 * Chạy nhiều instance thì danh sách "đã dùng" phải chuyển sang kho chung (Redis…).
 */

import crypto from 'node:crypto';
import { config } from './config.js';

const PURPOSE_CODE = { login: 1, register: 2, delete: 3 };
export const PURPOSES = new Set(Object.keys(PURPOSE_CODE));

const KEY = crypto.randomBytes(32); // khóa HMAC của tiến trình này
const BODY = 1 + 4 + 16;
const MAC = 16;
const LEN = BODY + MAC; // 37 byte → 50 ký tự base64url
const NONCE_RE = /^[A-Za-z0-9_-]{50}$/;

/* Nonce đã dùng (phần ngẫu nhiên, hex) → hạn dùng (ms). Mức trần là chốt an toàn bộ nhớ. */
const MAX_USED = 1_000_000;
const used = new Map();

function mac(body) {
  return crypto.createHmac('sha256', KEY).update(body).digest().subarray(0, MAC);
}

function sweep(now = Date.now()) {
  for (const [id, exp] of used) if (now > exp) used.delete(id);
}

/** → { nonce, expiresIn } | { error: 'purpose' } */
export function issueChallenge(purpose) {
  if (!PURPOSES.has(purpose)) return { error: 'purpose' };
  const body = Buffer.alloc(BODY);
  body[0] = PURPOSE_CODE[purpose];
  body.writeUInt32BE(Math.floor(Date.now() / 1000) + config.challengeTtlSeconds, 1);
  crypto.randomFillSync(body, 5, 16);
  const nonce = Buffer.concat([body, mac(body)]).toString('base64url');
  return { nonce, expiresIn: config.challengeTtlSeconds };
}

/**
 * Dùng nonce một lần: đúng định dạng, đúng chữ ký server, đúng mục đích, còn hạn, chưa dùng —
 * rồi gọi `isValid()` (kiểm chữ ký của người dùng). Chỉ khi `isValid()` đúng nonce mới bị đánh
 * dấu đã dùng; chữ ký sai không tiêu nonce của ai. Toàn bộ chạy đồng bộ: hai request cùng nonce
 * không lọt qua được cả hai.
 */
export function useChallenge(nonce, purpose, isValid) {
  if (typeof nonce !== 'string' || !NONCE_RE.test(nonce) || !PURPOSES.has(purpose)) return false;
  const raw = Buffer.from(nonce, 'base64url');
  // dạng chuẩn: ký tự cuối có bit thừa → nhiều chuỗi cùng ra 1 nonce; chỉ nhận đúng chuỗi server cấp
  if (raw.length !== LEN || raw.toString('base64url') !== nonce) return false;
  const body = raw.subarray(0, BODY);
  if (!crypto.timingSafeEqual(raw.subarray(BODY), mac(body))) return false;
  if (body[0] !== PURPOSE_CODE[purpose]) return false;
  const expMs = body.readUInt32BE(1) * 1000;
  const now = Date.now();
  if (now > expMs) return false;
  const id = body.subarray(5).toString('hex');
  if (used.has(id)) return false;
  if (used.size >= MAX_USED) {
    sweep(now);
    if (used.size >= MAX_USED) return false;
  }
  if (!isValid()) return false;
  used.set(id, expMs);
  return true;
}

const timer = setInterval(() => sweep(), 60_000);
timer.unref?.();
