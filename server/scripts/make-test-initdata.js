/**
 * Sinh 1 chuỗi initData GIẢ LẬP hợp lệ (ký đúng thuật toán Telegram) để test API
 * bằng curl mà không cần mở Mini App thật trong Telegram.
 *
 * Chạy: node scripts/make-test-initdata.js [telegram_id]
 * Cần biến môi trường BOT_TOKEN giống với server đang chạy (đọc từ .env).
 */

import 'dotenv/config';
import crypto from 'node:crypto';

const botToken = process.env.BOT_TOKEN;
if (!botToken) {
  console.error('Thiếu BOT_TOKEN trong .env');
  process.exit(1);
}

const telegramId = Number(process.argv[2] || 7290322358);

const fields = {
  auth_date: String(Math.floor(Date.now() / 1000)),
  query_id: 'AAHtest1234567890',
  user: JSON.stringify({
    id: telegramId,
    first_name: 'Test',
    last_name: 'User',
    username: 'test_user',
    language_code: 'vi',
  }),
};

const dataCheckString = Object.keys(fields)
  .sort()
  .map((k) => `${k}=${fields[k]}`)
  .join('\n');

const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

const initData = [
  ...Object.keys(fields).map((k) => `${k}=${encodeURIComponent(fields[k])}`),
  `hash=${hash}`,
].join('&');

console.log(initData);
