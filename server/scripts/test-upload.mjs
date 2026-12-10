/**
 * Kiểm thử tải file lên theo phần (PUT /api/blobs/:id/upload), KHÔNG cần Telegram thật: script tự
 * chạy 1 server KetKin thử (thư mục data tạm, hạn mức nhỏ) rồi thử: gửi từng phần, gửi lệch chỗ,
 * hỏi lại chỗ đã nhận, đứt kết nối giữa chừng, 2 lượt gửi cùng lúc, vượt hạn mức, vượt giới hạn
 * file, ghép xong ra đúng từng byte, blob bất biến, dọn phần tải dở quá hạn.
 *
 * Chạy:  cd server && node scripts/test-upload.mjs      (thoát mã 1 nếu có bước sai)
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

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

// ---------------------------- server thử ----------------------------
const DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ketkin-upload-'));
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
    MAX_BLOB_BYTES: String(20 * MB),
    MAX_VAULT_BYTES_PER_USER: String(12 * MB),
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

// ---------------------------- tiện ích ----------------------------
async function api(method, p, { body, token, raw } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(buf.toString());
  } catch {
    /* nhị phân */
  }
  return { status: res.status, json, buf };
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
  return { token: r.json?.token, acct: r.json?.accountId };
}

const where = (token, id) => api('GET', `/api/blobs/${id}/upload`, { token });
const part = (token, id, offset, total, bytes) =>
  api('PUT', `/api/blobs/${id}/upload?offset=${offset}&total=${total}`, { token, raw: bytes });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Gửi 1 phần bằng http thô: khai Content-Length `declared`, gửi `send` byte; cut = cắt kết nối, hold = giữ mở. */
function rawPart(token, id, offset, total, declared, send, { cut = false } = {}) {
  return new Promise((resolve) => {
    const req = http.request(`${BASE}/api/blobs/${id}/upload?offset=${offset}&total=${total}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Content-Length': String(declared) },
    });
    req.on('response', (res) => {
      let t = '';
      res.on('data', (c) => (t += c));
      res.on('end', () => resolve({ status: res.statusCode, text: t }));
    });
    req.on('error', () => resolve({ status: 0 }));
    req.write(crypto.randomBytes(send));
    const handle = {
      finish: (n) => req.end(crypto.randomBytes(n)),
      cut: () => req.destroy(),
    };
    if (cut) setTimeout(() => handle.cut(), 300);
    resolve.handle = handle;
    rawPart.last = handle;
  });
}

async function uploadsDir(acct) {
  try {
    return await fs.readdir(path.join(DATA_DIR, 'blobs', acct, '.uploads'));
  } catch {
    return [];
  }
}

try {
  const { token, acct } = await register(888001);
  check('tạo tài khoản thử', !!token);

  // ---------------- gửi từng phần ----------------
  const file = crypto.randomBytes(Math.floor(3.5 * MB));
  const T = file.length;
  let r = await where(token, 'big.v1');
  check('chưa gửi gì → offset 0', r.status === 200 && r.json?.offset === 0 && r.json?.partMax === 16 * MB);

  r = await part(token, 'big.v1', 0, T, file.subarray(0, MB));
  check('phần 1 (1 MB) → offset 1 MB', r.status === 200 && r.json?.offset === MB);

  r = await part(token, 'big.v1', 0, T, file.subarray(0, MB));
  check('gửi lại phần 1 (lệch chỗ) → 409 OFFSET, offset 1 MB', r.status === 409 && r.json?.code === 'OFFSET' && r.json?.offset === MB);

  r = await where(token, 'big.v1');
  check('hỏi lại → offset 1 MB (gửi tiếp được)', r.json?.offset === MB);

  r = await api('GET', '/api/blobs', { token });
  check('file đang tải dở KHÔNG nằm trong danh sách blob', r.status === 200 && r.json?.blobs.length === 0);
  r = await api('GET', '/api/blobs/big.v1', { token });
  check('file đang tải dở KHÔNG tải về được', r.status === 404);

  // ---------------- đứt kết nối giữa chừng ----------------
  r = await rawPart(token, 'big.v1', MB, T, MB, 300 * 1024, { cut: true });
  await new Promise((res) => setTimeout(res, 300));
  r = await where(token, 'big.v1');
  check('đứt giữa phần 2 → vẫn offset 1 MB (phần dở bị bỏ)', r.json?.offset === MB);
  check('đứt giữa chừng không để lại file tạm', (await uploadsDir(acct)).every((n) => !n.endsWith('.tmp')), (await uploadsDir(acct)).join(','));

  // ---------------- 2 lượt gửi cùng lúc ----------------
  const slow = rawPart(token, 'big.v1', MB, T, MB, 100 * 1024);
  await new Promise((res) => setTimeout(res, 200));
  r = await part(token, 'big.v1', MB, T, file.subarray(MB, 2 * MB));
  check('đang nhận 1 phần → lượt thứ 2 bị 409 UPLOAD_BUSY', r.status === 409 && r.json?.code === 'UPLOAD_BUSY');
  rawPart.last.cut();
  await slow;
  await new Promise((res) => setTimeout(res, 300));

  // ---------------- gửi nốt, ghép xong ----------------
  r = await part(token, 'big.v1', MB, T, file.subarray(MB, 2 * MB));
  check('phần 2 → offset 2 MB', r.json?.offset === 2 * MB);
  r = await part(token, 'big.v1', 2 * MB, T, file.subarray(2 * MB, 3 * MB));
  r = await part(token, 'big.v1', 3 * MB, T, file.subarray(3 * MB));
  check('phần cuối → done, đủ kích thước', r.status === 200 && r.json?.done === true && r.json?.size === T);
  r = await api('GET', '/api/blobs/big.v1', { token });
  check('tải về đúng từng byte', r.status === 200 && sha(r.buf) === sha(file));
  check('xong thì không còn file ghép', (await uploadsDir(acct)).length === 0);
  r = await api('GET', '/api/blobs', { token });
  check('blob ghép xong có trong danh sách', r.json?.blobs.some((b) => b.id === 'big.v1' && b.size === T));

  // ---------------- blob bất biến ----------------
  r = await where(token, 'big.v1');
  check('đã có blob → hỏi chỗ = 409', r.status === 409);
  r = await part(token, 'big.v1', 0, MB, crypto.randomBytes(MB));
  check('không ghi đè blob đã có bằng tải theo phần', r.status === 409);
  r = await api('GET', '/api/blobs/big.v1', { token });
  check('blob vẫn nguyên', sha(r.buf) === sha(file));

  // ---------------- giới hạn ----------------
  r = await part(token, 'x.v1', 0, 23 * MB, crypto.randomBytes(1024));
  check('tổng vượt MAX_BLOB_BYTES + phần đệm → 413', r.status === 413);
  r = await part(token, 'x.v1', 0, 21 * MB, crypto.randomBytes(1024));
  check('file 20 MB sau khi đệm (21 MB) không bị coi là quá lớn', r.status !== 413, `status ${r.status}`);
  r = await part(token, 'x.v1', 0, 2 * MB, crypto.randomBytes(1024 + 2 * MB));
  check('phần vượt tổng khai báo → 413', r.status === 413);
  r = await rawPart(token, 'x.v1', 0, 20 * MB, 17 * MB, 0);
  check('phần trên 16 MB → 413 (từ Content-Length, không đọc body)', r.status === 413);
  r = await part(token, 'x.v1', 0, 10 * MB, crypto.randomBytes(MB));
  check('tổng vượt hạn mức còn lại (đã dùng 3,5 MB / 12 MB) → 507 ngay từ phần đầu', r.status === 507 && r.json?.code === 'QUOTA_EXCEEDED');
  check('bị từ chối thì không để lại gì', (await uploadsDir(acct)).length === 0);
  r = await part(token, 's.v1', 0, 8 * MB, crypto.randomBytes(MB));
  check('file 8 MB vừa hạn mức → nhận phần đầu', r.status === 200 && r.json?.offset === MB);
  r = await part(token, 'q.v1', 0, 8 * MB, crypto.randomBytes(MB));
  check('phần tải dở tính vào hạn mức: file 8 MB thứ 2 → 507', r.status === 507 && r.json?.code === 'QUOTA_EXCEEDED');
  for (const bad of ['offset=-1&total=5', 'offset=6&total=5', 'offset=0&total=0', 'offset=a&total=5', 'total=5']) {
    const x = await api('PUT', `/api/blobs/y.v1/upload?${bad}`, { token, raw: Buffer.alloc(1) });
    check(`tham số sai (${bad}) → 400`, x.status === 400);
  }
  r = await api('PUT', '/api/blobs/..%2Fz/upload?offset=0&total=1', { token, raw: Buffer.alloc(1) });
  check('blob id sai → 400', r.status === 400 || r.status === 404);
  r = await fetch(`${BASE}/api/blobs/z.v1/upload`);
  check('chưa đăng nhập → 401', r.status === 401);

  // ---------------- nhận đủ mà chưa kịp ghép (server dừng giữa chừng) → gửi phần rỗng ----------------
  const tail = crypto.randomBytes(MB);
  await fs.mkdir(path.join(DATA_DIR, 'blobs', acct, '.uploads'), { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'blobs', acct, '.uploads', 'tail.v1'), tail);
  r = await where(token, 'tail.v1');
  check('đã nhận đủ → offset = tổng', r.json?.offset === MB);
  r = await part(token, 'tail.v1', MB, MB, Buffer.alloc(0));
  check('phần rỗng ở cuối → ghép xong', r.status === 200 && r.json?.done === true);
  r = await api('GET', '/api/blobs/tail.v1', { token });
  check('ghép xong đúng nội dung', sha(r.buf) === sha(tail));

  // ---------------- file ghép cũ dài hơn tổng mới → bỏ, gửi lại từ 0 ----------------
  await fs.writeFile(path.join(DATA_DIR, 'blobs', acct, '.uploads', 'odd.v1'), crypto.randomBytes(2 * MB));
  r = await part(token, 'odd.v1', MB, Math.floor(1.5 * MB), Buffer.alloc(0));
  check('file ghép cũ dài hơn tổng → 409 OFFSET 0', r.status === 409 && r.json?.code === 'OFFSET' && r.json?.offset === 0);

  // ---------------- dọn phần tải dở quá 24 giờ ----------------
  const stale = path.join(DATA_DIR, 'blobs', acct, '.uploads', 'stale.v1');
  await fs.writeFile(stale, crypto.randomBytes(1024));
  const old = new Date(Date.now() - 25 * 3600_000);
  await fs.utimes(stale, old, old);
  await fs.writeFile(path.join(DATA_DIR, 'blobs', acct, '.uploads', 'fresh.v1'), crypto.randomBytes(1024));
  process.env.BOT_TOKEN = BOT_TOKEN;
  process.env.SESSION_SECRET ||= crypto.randomBytes(32).toString('hex');
  process.env.ALLOWED_ORIGIN = 'http://localhost:5173';
  process.env.API_ORIGIN = BASE;
  process.env.DATA_DIR = DATA_DIR;
  const { sweepTrash } = await import('../src/blobStore.js');
  await sweepTrash();
  const left = await uploadsDir(acct);
  check('dọn: bỏ phần tải dở quá 24 giờ, giữ phần mới', !left.includes('stale.v1') && left.includes('fresh.v1') && left.includes('s.v1'), left.join(','));

  // ---------------- PUT 1 lần (client cũ / file nhỏ) vẫn chạy ----------------
  const small = crypto.randomBytes(200 * 1024);
  r = await api('PUT', '/api/blobs/small.v1', { token, raw: small });
  check('PUT nguyên file nhỏ vẫn được', r.status === 200);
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
