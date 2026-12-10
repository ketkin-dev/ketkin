/**
 * Kiểm thử đọc IP thật sau Cloudflare (src/cloudflare.js), không cần mạng: chỉ tin CF-Connecting-IP
 * khi request tới từ dải IP của Cloudflare; còn lại giữ nguyên IP (không giả mạo được); và chạy
 * nguyên server thử với TRUST_PROXY=1 + TRUST_CLOUDFLARE=1 để thấy giới hạn số lần gọi tính theo
 * IP thật, không theo máy Cloudflare.
 *
 * Chạy:  cd server && node scripts/test-cloudflare.mjs      (thoát mã 1 nếu có bước sai)
 */

import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cloudflareClientIp, makeBlockList, isFrom, CLOUDFLARE_RANGES } from '../src/cloudflare.js';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

// ---------------- hàm thuần ----------------
const list = makeBlockList(CLOUDFLARE_RANGES);
check('IP Cloudflare v4 (104.16.1.1) nằm trong danh sách', isFrom(list, '104.16.1.1'));
check('IP Cloudflare dạng ::ffff:162.158.1.1', isFrom(list, '::ffff:162.158.1.1'));
check('IP Cloudflare v6 (2606:4700::1)', isFrom(list, '2606:4700::1'));
check('IP thường (8.8.8.8) không nằm trong', !isFrom(list, '8.8.8.8'));
check('127.0.0.1 không nằm trong', !isFrom(list, '127.0.0.1'));
check('chuỗi rác không nằm trong', !isFrom(list, 'abc') && !isFrom(list, undefined));
let threw = false;
try {
  makeBlockList(['1.2.3.4/40']);
} catch {
  threw = true;
}
check('dải sai → báo lỗi lúc khởi động', threw);

const mw = cloudflareClientIp();
const run = (ip, headers) => {
  const req = { ip, get: (h) => headers[h.toLowerCase()] };
  mw(req, null, () => {});
  return req.ip;
};
check('từ Cloudflare + CF-Connecting-IP → IP thật', run('172.64.1.2', { 'cf-connecting-ip': '113.161.5.6' }) === '113.161.5.6');
check('từ Cloudflare + IP thật v6', run('2a06:98c0::5', { 'cf-connecting-ip': '2001:db8::7' }) === '2001:db8::7');
check('KHÔNG từ Cloudflare + CF-Connecting-IP giả → giữ IP gốc', run('5.6.7.8', { 'cf-connecting-ip': '1.1.1.1' }) === '5.6.7.8');
check('từ Cloudflare nhưng header rác → giữ IP gốc', run('172.64.1.2', { 'cf-connecting-ip': 'không phải ip' }) === '172.64.1.2');
check('từ Cloudflare, không có header → giữ IP gốc', run('172.64.1.2', {}) === '172.64.1.2');

// ---------------- server thử: giới hạn số lần gọi theo IP thật ----------------
const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ketkin-cf-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn(process.execPath, ['src/index.js'], {
  cwd: SERVER_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    BOT_TOKEN: '123456:TEST-' + crypto.randomBytes(8).toString('hex'),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    ALLOWED_ORIGIN: 'http://localhost:5173',
    API_ORIGIN: BASE,
    DATA_DIR,
    TRUST_PROXY: '1',
    TRUST_CLOUDFLARE: '1',
    ALERT_CHAT_ID: '',
    PAYMENTS_ENABLED: '0',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${BASE}/healthz`)).ok) break;
  } catch {
    /* chưa lên */
  }
  await new Promise((r) => setTimeout(r, 100));
}

// Caddy ghi X-Forwarded-For = máy Cloudflare vừa gửi tới; Cloudflare ghi CF-Connecting-IP = người dùng
const challenge = (cfEdge, user) =>
  fetch(`${BASE}/api/auth/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': cfEdge, ...(user ? { 'CF-Connecting-IP': user } : {}) },
    body: JSON.stringify({ purpose: 'login' }),
  }).then((r) => r.status);

try {
  // người A gọi dồn dập tới khi bị chặn
  let blockedAt = 0;
  for (let i = 1; i <= 200; i++) {
    if ((await challenge('172.64.0.10', '203.0.113.1')) === 429) {
      blockedAt = i;
      break;
    }
  }
  check('người A gọi dồn dập → bị chặn (429)', blockedAt > 0, `ở lượt ${blockedAt}`);
  check('người B đi qua CÙNG máy Cloudflare → vẫn gọi được', (await challenge('172.64.0.10', '203.0.113.2')) === 200);
  check('người A đi qua máy Cloudflare khác → vẫn bị chặn (theo IP thật)', (await challenge('104.16.0.20', '203.0.113.1')) === 429);
  check('gọi thẳng (không qua Cloudflare) tự ghi CF-Connecting-IP của B → không lách được giới hạn của mình',
    await (async () => {
      let s = 200;
      for (let i = 0; i < 200 && s !== 429; i++) s = await challenge('198.51.100.9', `203.0.113.${(i % 200) + 10}`);
      return s === 429;
    })());
} finally {
  child.kill();
  await fs.rm(DATA_DIR, { recursive: true, force: true }).catch(() => {});
}

console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
