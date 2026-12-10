/**
 * Kiểm thử báo động ổ đĩa (src/diskAlert.js), KHÔNG cần Telegram thật:
 *   1) luật chọn mức / lúc nhắn (hàm thuần);
 *   2) chạy server thử với "Bot API giả", ngưỡng 99.99 % (ổ nào cũng "thiếu chỗ") → phải nhắn đúng chat;
 *   3) server thử không đặt ALERT_CHAT_ID → không gọi bot.
 *
 * Chạy:  cd server && node scripts/test-disk-alert.mjs      (thoát mã 1 nếu có bước sai)
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOT_TOKEN = '123456:TEST-' + crypto.randomBytes(8).toString('hex');
const CHAT = '777000111';
const GB = 1024 ** 3;

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

// ---------------------------- 1) luật ----------------------------
// config.js cần vài biến môi trường; giá trị thử, chỉ để nạp được module
process.env.BOT_TOKEN ||= BOT_TOKEN;
process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
process.env.ALLOWED_ORIGIN ||= 'http://localhost:5173';
process.env.API_ORIGIN ||= 'http://127.0.0.1';
const { diskLevel, shouldSend, alertText, LEVEL_OK, LEVEL_LOW, LEVEL_FULL } = await import('../src/diskAlert.js');

const opt = { freePercent: 20, minFreeBytes: 2 * GB };
const d = (freeGb, totalGb = 37) => ({ freeBytes: freeGb * GB, totalBytes: totalGb * GB, freePct: (freeGb / totalGb) * 100 });
check('trống 50% → ổn', diskLevel(d(18.5), LEVEL_OK, opt) === LEVEL_OK);
check('trống 16% → thiếu', diskLevel(d(6), LEVEL_OK, opt) === LEVEL_LOW);
check('dưới 2 GB → chạm mức chặn', diskLevel(d(1.5), LEVEL_LOW, opt) === LEVEL_FULL);
check('đang báo, trống 21% (chưa qua ngưỡng + 2) → vẫn thiếu', diskLevel(d(7.8), LEVEL_LOW, opt) === LEVEL_LOW);
check('đang báo, trống 23% → ổn lại', diskLevel(d(8.5), LEVEL_LOW, opt) === LEVEL_OK);

const H = 3600_000;
check('mới thiếu → nhắn', shouldSend(LEVEL_LOW, LEVEL_OK, 0, 10 * H, 24 * H));
check('vẫn thiếu sau 1 giờ → không nhắn', !shouldSend(LEVEL_LOW, LEVEL_LOW, 10 * H, 11 * H, 24 * H));
check('vẫn thiếu sau 24 giờ → nhắc lại', shouldSend(LEVEL_LOW, LEVEL_LOW, 10 * H, 34 * H, 24 * H));
check('thiếu → chạm mức chặn → nhắn ngay', shouldSend(LEVEL_FULL, LEVEL_LOW, 10 * H, 11 * H, 24 * H));
check('mức chặn → chỉ còn thiếu → không nhắn ngay', !shouldSend(LEVEL_LOW, LEVEL_FULL, 10 * H, 11 * H, 24 * H));
check('ổn lại → nhắn', shouldSend(LEVEL_OK, LEVEL_LOW, 10 * H, 11 * H, 24 * H));
check('vẫn ổn → không nhắn', !shouldSend(LEVEL_OK, LEVEL_OK, 0, 100 * H, 24 * H));

const t = alertText(LEVEL_LOW, d(6), 2 * GB);
check('tin "sắp đầy" có số GB', t.includes('6 GB trống / 37 GB (16%)') && t.includes('dưới 2 GB'), t.split('\n')[0]);
check('tin "chạm mức chặn" nói đang từ chối file', alertText(LEVEL_FULL, d(1.5), 2 * GB).includes('TỪ CHỐI'));

// ---------------------------- 2), 3) server thử ----------------------------
const botCalls = [];
const fakeBot = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const m = /^\/bot([^/]+)\/(\w+)$/.exec(req.url);
    botCalls.push({ token: m?.[1], method: m?.[2], params: body ? JSON.parse(body) : {} });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(m?.[1] === BOT_TOKEN ? { ok: true, result: {} } : { ok: false, description: 'Unauthorized' }));
  });
});
await new Promise((r) => fakeBot.listen(0, '127.0.0.1', r));
const botBase = `http://127.0.0.1:${fakeBot.address().port}`;

async function runServer(extraEnv, waitMs) {
  const DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ketkin-disk-'));
  const PORT = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      BOT_TOKEN,
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      ALLOWED_ORIGIN: 'http://localhost:5173',
      API_ORIGIN: `http://127.0.0.1:${PORT}`,
      DATA_DIR,
      TELEGRAM_API_BASE: botBase,
      PAYMENTS_ENABLED: '0',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (x) => (log += x));
  child.stderr.on('data', (x) => (log += x));
  await new Promise((r) => setTimeout(r, waitMs));
  child.kill();
  await fs.rm(DATA_DIR, { recursive: true, force: true });
  return log;
}

// 2) ngưỡng 99.99 %, kiểm mỗi giây, chạy ~3,5 giây → chỉ 1 tin (chưa tới lúc nhắc lại)
let log = await runServer(
  { ALERT_CHAT_ID: CHAT, DISK_ALERT_FREE_PERCENT: '99.99', DISK_ALERT_CHECK_SECONDS: '1', MIN_FREE_DISK_BYTES: '0' },
  3500,
);
const sent = botCalls.filter((c) => c.method === 'sendMessage');
check('server thử nhắn đúng 1 tin', sent.length === 1, `${sent.length} tin`);
check('tin gửi đúng chat, đúng token', sent[0]?.params.chat_id === CHAT && sent[0]?.token === BOT_TOKEN);
check('tin là "sắp đầy"', String(sent[0]?.params.text).startsWith('⚠️ KetKin: ổ đĩa server sắp đầy'));
check('log ghi đã bật + đã nhắn', log.includes('[báo động ổ đĩa] bật') && log.includes('[báo động ổ đĩa] đã nhắn'));
check('log không lộ token', !log.includes(BOT_TOKEN));

// 3) không đặt ALERT_CHAT_ID
botCalls.length = 0;
log = await runServer({ ALERT_CHAT_ID: '', DISK_ALERT_FREE_PERCENT: '99.99', DISK_ALERT_CHECK_SECONDS: '1' }, 2000);
check('không đặt ALERT_CHAT_ID → không gọi bot', botCalls.length === 0);
check('không đặt ALERT_CHAT_ID → log nhắc', log.includes('Chưa đặt ALERT_CHAT_ID'));

// chat ID sai dạng → tắt, không gọi bot
log = await runServer({ ALERT_CHAT_ID: '@ten_toi', DISK_ALERT_FREE_PERCENT: '99.99', DISK_ALERT_CHECK_SECONDS: '1' }, 2000);
check('ALERT_CHAT_ID sai dạng → tắt, không gọi bot', botCalls.length === 0 && log.includes('cấu hình sai'));

fakeBot.close();
console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
