/**
 * Thử thách đăng nhập (nonce) dùng một lần, sống CHALLENGE_TTL_SECONDS, giữ trong RAM.
 * Mỗi nonce gắn với một mục đích (login / register / delete): chữ ký xin để đăng nhập
 * không dùng được để xóa tài khoản. Nonce bị xóa ngay lần dùng đầu, kể cả khi chữ ký sai.
 * Chạy nhiều instance thì phải chuyển sang kho chung (Redis…) như rate-limit.
 */

import crypto from 'node:crypto';
import { config } from './config.js';

export const PURPOSES = new Set(['login', 'register', 'delete']);
const MAX_PENDING = 50_000; // chặn kẻ xin nonce liên tục làm đầy RAM
const pending = new Map();

function sweep(now = Date.now()) {
  for (const [nonce, c] of pending) if (now > c.exp) pending.delete(nonce);
}

/** null = mục đích không hợp lệ, hoặc đang quá nhiều thử thách chờ. */
export function issueChallenge(purpose) {
  if (!PURPOSES.has(purpose)) return null;
  if (pending.size >= MAX_PENDING) sweep();
  if (pending.size >= MAX_PENDING) return null;
  const nonce = crypto.randomBytes(32).toString('base64url');
  pending.set(nonce, { purpose, exp: Date.now() + config.challengeTtlSeconds * 1000 });
  return { nonce, expiresIn: config.challengeTtlSeconds };
}

export function consumeChallenge(nonce, purpose) {
  if (typeof nonce !== 'string') return false;
  const c = pending.get(nonce);
  if (!c) return false;
  pending.delete(nonce);
  return c.purpose === purpose && Date.now() <= c.exp;
}

const timer = setInterval(() => sweep(), 60_000);
timer.unref?.();
