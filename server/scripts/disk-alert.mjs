/**
 * Xem ổ đĩa và gửi THỬ 1 tin báo động tới ALERT_CHAT_ID — để chắc bot nhắn được cho anh trước khi
 * cần thật. Chạy trên VPS:
 *
 *   cd /opt/ketkin/app/server && node scripts/disk-alert.mjs
 *
 * Đọc cấu hình từ /etc/ketkin/server.env (đổi bằng ENV_FILE=...); ổ đĩa của /opt/ketkin/data
 * (đổi bằng DATA_DIR=... hoặc KETKIN_DATA_DIR=...). Không nhận được tin: bấm Start với bot trước,
 * kiểm lại ALERT_CHAT_ID (ID số của tài khoản Telegram, không phải @tên).
 */

import dotenv from 'dotenv';

dotenv.config({ path: process.env.ENV_FILE || '/etc/ketkin/server.env' });
if (!process.env.DATA_DIR) process.env.DATA_DIR = process.env.KETKIN_DATA_DIR || '/opt/ketkin/data';
const { config } = await import('../src/config.js');
const { readDisk, diskLevel, alertText, LEVEL_OK } = await import('../src/diskAlert.js');
const { callBot } = await import('../src/telegramBot.js');

const a = config.diskAlert;
const disk = await readDisk(config.dataDir);
const level = diskLevel(disk, LEVEL_OK, { freePercent: a.freePercent, minFreeBytes: config.minFreeDiskBytes });
const text = alertText(level, disk, config.minFreeDiskBytes);

console.log(`Thư mục dữ liệu: ${config.dataDir}`);
console.log(`Ngưỡng báo: trống dưới ${a.freePercent}% · mức chặn file mới: dưới ${(config.minFreeDiskBytes / 1024 ** 3).toFixed(1)} GB trống`);
console.log(`Bây giờ: ${text}`);

if (!a.chatId) {
  console.log('\nChưa đặt ALERT_CHAT_ID trong server.env → server không báo động.');
  process.exit(1);
}
try {
  await callBot('sendMessage', { chat_id: a.chatId, text: `(Tin thử) ${text}` });
  console.log('\nĐã gửi tin thử — xem Telegram.');
} catch (e) {
  console.error(`\nKhông gửi được: ${e.message}`);
  process.exit(1);
}
