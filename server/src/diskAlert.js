/**
 * Báo động ổ đĩa: cứ DISK_ALERT_CHECK_SECONDS xem ổ chứa DATA_DIR còn trống bao nhiêu, thiếu thì
 * bot nhắn vào ALERT_CHAT_ID (chat của chủ server). Không nhắn liên tục:
 *   - báo khi mới thiếu chỗ (dưới DISK_ALERT_FREE_PERCENT %), báo ngay khi nặng thêm (chạm mức chặn
 *     MIN_FREE_DISK_BYTES — server đang từ chối file mới), vẫn thiếu thì nhắc lại sau DISK_ALERT_REPEAT_HOURS;
 *   - báo 1 lần khi đã ổn lại (trống từ ngưỡng + 2 % trở lên, tránh báo qua báo lại quanh ngưỡng).
 * Tin nhắn chỉ có số liệu ổ đĩa — không có gì về tài khoản hay người dùng.
 * Trạng thái chỉ nằm trong RAM: khởi động lại lúc đang thiếu chỗ thì báo lại 1 lần, chấp nhận được.
 */

import fsp from 'node:fs/promises';
import { config } from './config.js';
import { callBot } from './telegramBot.js';

export const LEVEL_OK = 0;
export const LEVEL_LOW = 1;
export const LEVEL_FULL = 2;
const RECOVER_MARGIN = 2; // %

/** Mức của ổ đĩa, có tính trễ khi hồi phục (đang báo thì phải trống hẳn hơn ngưỡng mới coi là ổn). */
export function diskLevel({ freeBytes, freePct }, prev, { freePercent, minFreeBytes }) {
  if (freeBytes < minFreeBytes) return LEVEL_FULL;
  if (freePct < freePercent) return LEVEL_LOW;
  if (prev !== LEVEL_OK && freePct < freePercent + RECOVER_MARGIN) return LEVEL_LOW;
  return LEVEL_OK;
}

/** Có nhắn không: mức tăng → nhắn ngay; về ổn → nhắn; vẫn thiếu → nhắc lại sau repeatMs. */
export function shouldSend(level, prev, lastSentAt, now, repeatMs) {
  if (level > prev) return true;
  if (level === LEVEL_OK) return prev !== LEVEL_OK;
  return now - lastSentAt >= repeatMs;
}

const gb = (b) => (b / 1024 ** 3).toFixed(1).replace(/\.0$/, '');

export function alertText(level, { freeBytes, totalBytes, freePct }, minFreeBytes) {
  const now = `còn ${gb(freeBytes)} GB trống / ${gb(totalBytes)} GB (${Math.floor(freePct)}%)`;
  if (level === LEVEL_FULL) {
    return (
      `⛔ KetKin: ổ đĩa server đã chạm mức chặn — ${now}.\n` +
      `Server đang TỪ CHỐI file mới của mọi người (ghi chú, mật khẩu vẫn lưu được). ` +
      `Cần mua thêm ổ hoặc dọn bớt ngay.`
    );
  }
  if (level === LEVEL_LOW) {
    return (
      `⚠️ KetKin: ổ đĩa server sắp đầy — ${now}.\n` +
      `Khi còn dưới ${gb(minFreeBytes)} GB, server sẽ ngừng nhận file mới. Nên mua thêm ổ hoặc dọn bớt.`
    );
  }
  return `✅ KetKin: ổ đĩa server đã ổn lại — ${now}.`;
}

export async function readDisk(dir) {
  const st = await fsp.statfs(dir);
  const totalBytes = st.blocks * st.bsize;
  const freeBytes = st.bavail * st.bsize;
  return { freeBytes, totalBytes, freePct: totalBytes > 0 ? (freeBytes / totalBytes) * 100 : 100 };
}

let level = LEVEL_OK;
let lastSentAt = 0;
let running = false;

export async function checkDisk(now = Date.now()) {
  const a = config.diskAlert;
  if (running) return;
  running = true;
  try {
    const disk = await readDisk(config.dataDir);
    const next = diskLevel(disk, level, { freePercent: a.freePercent, minFreeBytes: config.minFreeDiskBytes });
    if (!shouldSend(next, level, lastSentAt, now, a.repeatHours * 3600_000)) {
      if (next < level) level = next; // giảm mức (FULL → LOW) không nhắn, chờ nhắc lại theo lịch
      return;
    }
    // nhắn không được (mạng, chat sai) → giữ trạng thái cũ, lượt kiểm sau thử lại
    await callBot('sendMessage', { chat_id: a.chatId, text: alertText(next, disk, config.minFreeDiskBytes) });
    console.log(`[báo động ổ đĩa] đã nhắn: mức ${next}, trống ${Math.floor(disk.freePct)}%`);
    level = next;
    lastSentAt = now;
  } catch (e) {
    console.error('[báo động ổ đĩa]', e?.message ?? e);
  } finally {
    running = false;
  }
}

const CHAT_ID_RE = /^-?\d{1,20}$/;

export function startDiskAlert() {
  const a = config.diskAlert;
  if (!a.chatId) {
    console.warn('[cảnh báo] Chưa đặt ALERT_CHAT_ID — không có báo động khi ổ đĩa sắp đầy.');
    return;
  }
  if (!CHAT_ID_RE.test(a.chatId) || !(a.freePercent > 0 && a.freePercent < 100) || !(a.checkSeconds >= 1)) {
    console.error('[báo động ổ đĩa] cấu hình sai (ALERT_CHAT_ID / DISK_ALERT_*) — tắt báo động.');
    return;
  }
  console.log(`[báo động ổ đĩa] bật: báo khi trống dưới ${a.freePercent}%, kiểm mỗi ${a.checkSeconds} giây`);
  checkDisk();
  setInterval(() => checkDisk(), a.checkSeconds * 1000).unref();
}
