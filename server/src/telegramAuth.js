/**
 * Xác thực Telegram WebApp initData — theo đúng thuật toán Telegram công bố:
 *   secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
 *   hash        = HMAC_SHA256(key=secret_key,  data=data_check_string)
 * data_check_string = các field (trừ "hash") sắp theo alphabet, nối "key=value" bằng "\n".
 *
 * Đây CHỈ LÀ XÁC THỰC DANH TÍNH (ai đang gọi API), không phải mã hóa dữ liệu két.
 * bot_token thật chỉ sống ở đây — không bao giờ gửi về Mini App.
 */

import crypto from 'node:crypto';

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

/**
 * @param {string} initDataRaw  — chuỗi query string Telegram.WebApp.initData gửi từ Mini App
 * @param {string} botToken     — token bot thật, chỉ server biết
 * @param {number} maxAgeSeconds — initData cũ hơn thì từ chối (chặn replay initData bị lộ)
 */
export function verifyTelegramInitData(initDataRaw, botToken, maxAgeSeconds = 86400) {
  if (typeof initDataRaw !== 'string' || !initDataRaw) {
    return { ok: false, reason: 'empty initData' };
  }

  let params;
  try {
    params = new URLSearchParams(initDataRaw);
  } catch {
    return { ok: false, reason: 'khong parse duoc initData' };
  }

  const hash = params.get('hash');
  if (!hash) return { ok: false, reason: 'thieu hash' };
  params.delete('hash');

  const dataCheckString = Array.from(params.keys())
    .sort()
    .map((key) => `${key}=${params.get(key)}`)
    .join('\n');

  const secretKey = hmacSha256('WebAppData', botToken);
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(computedHash, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'chu ky sai' };
  }

  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) {
    return { ok: false, reason: 'initData qua cu' };
  }

  let user;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    return { ok: false, reason: 'user payload hong' };
  }
  if (!user || typeof user.id !== 'number' || !Number.isInteger(user.id) || user.id <= 0) {
    return { ok: false, reason: 'thieu user.id' };
  }

  return { ok: true, user, authDate };
}
