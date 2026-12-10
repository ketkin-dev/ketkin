/**
 * Kiểm thử hạn mức tải lên mỗi ngày (src/uploadBudget.js): mỗi IP (IPv6 theo /64), cả server,
 * trả lại phần đã tính khi tải hỏng, tải theo phần phải còn đủ cho cả file, sang ngày mới đặt lại.
 * Script tự chạy 1 server thử (TRUST_PROXY=1, IP giả qua X-Forwarded-For), không cần Telegram thật.
 *
 * Chạy:  cd server && node scripts/test-upload-budget.mjs      (thoát mã 1 nếu có bước sai)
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
const MB = 1024 * 1024;
const PER_IP = 3 * MB;
const ALL = 8 * MB;

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

const DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ketkin-budget-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn(process.execPath, ['src/index.js'], {
  cwd: SERVER_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    BOT_TOKEN,
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    ALLOWED_ORIGIN: 'http://localhost:5173',
    API_ORIGIN: BASE,
    DATA_DIR,
    TRUST_PROXY: '1',
    MAX_BLOB_BYTES: String(20 * MB),
    MAX_VAULT_BYTES_PER_USER: String(12 * MB),
    UPLOAD_DAILY_BYTES: String(ALL),
    UPLOAD_DAILY_BYTES_PER_IP: String(PER_IP),
    MIN_FREE_DISK_BYTES: '0',
    PAYMENTS_ENABLED: '0',
    ALERT_CHAT_ID: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => (serverLog += d));
child.stderr.on('data', (d) => (serverLog += d));
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${BASE}/healthz`)).ok) break;
  } catch {
    /* chưa lên */
  }
  await new Promise((r) => setTimeout(r, 100));
}

async function api(method, p, { body, token, raw, ip } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(ip ? { 'X-Forwarded-For': ip } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* không phải JSON */
  }
  return { status: res.status, json };
}

function newKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { pub: publicKey.export({ format: 'jwk' }).x, privateKey };
}
const sign = (key, purpose, nonce) =>
  crypto
    .sign(null, Buffer.from(['ketkin-auth/1', `purpose: ${purpose}`, `audience: ${BASE}`, `nonce: ${nonce}`, `pub: ${key.pub}`].join('\n')), key.privateKey)
    .toString('base64url');
function initData(id) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAHtest', user: JSON.stringify({ id, first_name: 'T' }) };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: crypto.createHmac('sha256', secret).update(dcs).digest('hex') }).toString();
}
async function register(tgId) {
  const key = newKey();
  const nonce = (await api('POST', '/api/auth/challenge', { body: { purpose: 'register' } })).json?.nonce;
  const r = await api('POST', '/api/auth/register', { body: { pub: key.pub, nonce, sig: sign(key, 'register', nonce), initData: initData(tgId) } });
  return r.json?.token;
}

const put = (token, id, bytes, ip) => api('PUT', `/api/blobs/${id}`, { token, raw: bytes, ip });
const part = (token, id, offset, total, bytes, ip) =>
  api('PUT', `/api/blobs/${id}/upload?offset=${offset}&total=${total}`, { token, raw: bytes, ip });
const rnd = (n) => crypto.randomBytes(n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** PUT 1 lần, khai `declared` byte nhưng chỉ gửi `send` byte rồi cắt kết nối. */
function cutPut(token, id, declared, send, ip) {
  return new Promise((resolve) => {
    const req = http.request(`${BASE}/api/blobs/${id}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(declared),
        'X-Forwarded-For': ip,
      },
    });
    req.on('error', () => {});
    req.write(rnd(send), () => setTimeout(() => (req.destroy(), resolve()), 300));
  });
}

try {
  const a = await register(9001);
  const b = await register(9002);
  const c = await register(9003);
  const d = await register(9004);
  check('tạo 4 tài khoản thử', a && b && c && d);

  // ---------------- mỗi IP ----------------
  let r = await put(a, 'a1.v1', rnd(MB), '198.51.100.1');
  check('IP 1: PUT 1MB', r.status === 200);
  r = await part(a, 'a2.v1', 0, 2 * MB, rnd(MB), '198.51.100.1');
  check('IP 1: phần 1/2 của file 2MB', r.status === 200 && r.json?.offset === MB);
  r = await part(a, 'a2.v1', MB, 2 * MB, rnd(MB), '198.51.100.1');
  check('IP 1: phần 2/2 → xong (đủ 3MB)', r.status === 200 && r.json?.done === true);
  r = await put(a, 'a3.v1', rnd(100 * 1024), '198.51.100.1');
  check('IP 1: thêm 100KB → 429 DAILY_LIMIT', r.status === 429 && r.json?.code === 'DAILY_LIMIT', `${r.status}`);
  r = await api('GET', '/api/blobs', { token: a, ip: '198.51.100.1' });
  check('vượt hạn mức ngày vẫn đọc danh sách được', r.status === 200);

  // ---------------- IPv6 tính theo /64 ----------------
  r = await put(d, 'd1.v1', rnd(2 * MB), '2001:db8:0:5::1');
  check('IPv6 ::1 trong /64: PUT 2MB', r.status === 200);
  r = await put(d, 'd2.v1', rnd(1.5 * MB), '2001:db8:0:5::ffff');
  check('địa chỉ khác cùng /64 → chung hạn mức (429)', r.status === 429 && r.json?.code === 'DAILY_LIMIT', `${r.status}`);
  r = await put(d, 'd3.v1', rnd(MB / 2), '2001:db8:0:6::1');
  check('/64 khác → hạn mức riêng', r.status === 200);
  // tới đây cả server đã nhận 3 + 2 + 0,5 = 5,5MB

  // ---------------- tải hỏng thì trả lại ----------------
  await cutPut(b, 'b1.v1', MB, 600 * 1024, '198.51.100.2');
  await sleep(300);
  r = await put(b, 'b2.v1', rnd(2.5 * MB), '198.51.100.2');
  check('lượt tải bị đứt không tính vào hạn mức (PUT 2,5MB sau đó vẫn được)', r.status === 200, `${r.status}`);
  // cả server: 8MB = đúng trần

  // ---------------- trần chung của cả server ----------------
  r = await part(c, 'c1.v1', 0, MB, rnd(MB / 2), '198.51.100.3');
  check('hết trần chung: tải theo phần → 507 SERVER_FULL', r.status === 507 && r.json?.code === 'SERVER_FULL', `${r.status}`);
  r = await put(c, 'c2.v1', rnd(1), '198.51.100.3');
  check('hết trần chung: PUT 1 byte → 507 SERVER_FULL', r.status === 507 && r.json?.code === 'SERVER_FULL', `${r.status}`);
  r = await api('GET', '/api/blobs/a1.v1', { token: a, ip: '198.51.100.3' });
  check('hết trần chung vẫn tải file về được', r.status === 200);

  // ---------------- trong tiến trình: sang ngày mới, gói trả phí ----------------
  Object.assign(process.env, {
    BOT_TOKEN,
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    ALLOWED_ORIGIN: 'http://localhost:5173',
    API_ORIGIN: BASE,
    DATA_DIR,
    UPLOAD_DAILY_BYTES: String(ALL),
    UPLOAD_DAILY_BYTES_PER_IP: String(PER_IP),
  });
  const { uploadBudget, _resetUploadBudget } = await import('../src/uploadBudget.js');
  const realNow = Date.now;
  try {
    Date.now = () => Date.UTC(2030, 0, 1, 23, 59);
    _resetUploadBudget();
    const u = uploadBudget({ ip: '203.0.113.9' }, 'free');
    check('trong ngày: 3MB được', u.charge(PER_IP) === null);
    check('trong ngày: thêm 1 byte bị chặn', u.charge(1)?.[0] === 429);
    Date.now = () => Date.UTC(2030, 0, 2, 0, 1);
    const v = uploadBudget({ ip: '203.0.113.9' }, 'free');
    check('sang ngày mới (UTC): đặt lại', v.charge(PER_IP) === null);
    u.refund(); // lượt của hôm qua: không được trừ vào hôm nay
    check('trả lại lượt hôm trước không làm sai số hôm nay', v.fits(1)?.[0] === 429);
    const p = uploadBudget({ ip: '203.0.113.9' }, 'plus');
    check('gói trả phí không bị hạn mức ngày', p.charge(100 * MB) === null);
  } finally {
    Date.now = realNow;
  }
} catch (e) {
  console.error(e);
  failed++;
} finally {
  child.kill();
  await fs.rm(DATA_DIR, { recursive: true, force: true }).catch(() => {});
}

if (failed && serverLog) console.log('\n--- log server ---\n' + serverLog.slice(-3000));
console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
