/**
 * Gọi Bot API của Telegram (chỉ vài lệnh thanh toán). Token chỉ nằm trong URL gửi tới
 * Telegram — lỗi ném ra KHÔNG kèm URL để token không lọt vào log.
 */

import { config } from './config.js';

export class BotApiError extends Error {
  constructor(method, description) {
    super(`Bot API ${method}: ${description}`);
    this.name = 'BotApiError';
  }
}

export async function callBot(method, params = {}) {
  let res;
  try {
    res = await fetch(`${config.billing.telegramApiBase}/bot${config.botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BotApiError(method, 'khong ket noi duoc Telegram');
  }
  let j = null;
  try {
    j = await res.json();
  } catch {
    /* không phải JSON */
  }
  if (!j?.ok) throw new BotApiError(method, String(j?.description ?? `HTTP ${res.status}`).slice(0, 200));
  return j.result;
}
