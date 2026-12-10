/**
 * Kiểm thử đầu-cuối đăng nhập bằng khóa (ketkin-auth/1) trên một server ĐANG CHẠY.
 * Chỉ dùng với server thử nghiệm, dữ liệu thử — script tạo rồi xóa tài khoản.
 *
 * Chạy:  BASE=http://127.0.0.1:8799 AUDIENCE=http://127.0.0.1:8799 BOT_TOKEN=<token thử> \
 *        DATA_DIR=<thư mục data của server thử> node scripts/test-auth.mjs
 * AUDIENCE phải trùng API_ORIGIN của server. Thoát mã 1 nếu có bước sai.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8799';
const AUDIENCE = process.env.AUDIENCE || BASE;
const BOT_TOKEN = process.env.BOT_TOKEN;
const DATA_DIR = process.env.DATA_DIR;
if (!BOT_TOKEN) throw new Error('Thiếu BOT_TOKEN (token thử của server thử)');

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

function newKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x; // base64url, 43 ký tự
  return { pub, privateKey };
}

function message(purpose, nonce, pub, audience = AUDIENCE) {
  return Buffer.from(['ketkin-auth/1', `purpose: ${purpose}`, `audience: ${audience}`, `nonce: ${nonce}`, `pub: ${pub}`].join('\n'));
}

function sign(key, purpose, nonce, audience) {
  return crypto.sign(null, message(purpose, nonce, key.pub, audience), key.privateKey).toString('base64url');
}

function initData(telegramId) {
  const fields = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'AAHtest',
    user: JSON.stringify({ id: telegramId, first_name: 'Test' }),
  };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const hash = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

async function api(method, p, { body, token, headers = {}, raw } = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* blob nhị phân */
  }
  return { status: res.status, json, text };
}

const challenge = async (purpose) => (await api('POST', '/api/auth/challenge', { body: { purpose } })).json?.nonce;

async function register(key, tgId, audience) {
  const nonce = await challenge('register');
  return api('POST', '/api/auth/register', {
    body: { pub: key.pub, nonce, sig: sign(key, 'register', nonce, audience), initData: initData(tgId) },
  });
}

async function login(key, { purpose = 'login', audience, nonce } = {}) {
  nonce ??= await challenge(purpose);
  return api('POST', '/api/auth/login', { body: { pub: key.pub, nonce, sig: sign(key, 'login', nonce, audience) } });
}

const TG = 900000000 + Math.floor(Math.random() * 1e6);
const A = newKey();
const B = newKey();

// --- tạo tài khoản ---
let r = await register(A, TG);
check('tạo tài khoản A', r.status === 200 && r.json?.created === true && /^[0-9a-f]{64}$/.test(r.json?.accountId));
const accountA = r.json?.accountId;
check('accountId = SHA-256(khóa công khai)', accountA === crypto.createHash('sha256').update(Buffer.from(A.pub, 'base64url')).digest('hex'));
r = await register(A, TG);
check('đăng ký lại cùng khóa = đăng nhập, không tạo mới', r.status === 200 && r.json?.created === false);
r = await register(B, TG);
check('tạo tài khoản B', r.status === 200 && r.json?.created === true);

// --- đăng nhập ---
r = await login(A);
check('đăng nhập A bằng chữ ký', r.status === 200 && r.json?.accountId === accountA);
const tokenA = r.json?.token;
const tokenB = (await login(B)).json?.token;
r = await login(newKey());
check('khóa chưa đăng ký → 404', r.status === 404 && r.json?.code === 'ACCOUNT_NOT_FOUND');

const used = await challenge('login');
await login(A, { nonce: used });
r = await login(A, { nonce: used });
check('dùng lại nonce → 401', r.status === 401);
r = await login(A, { purpose: 'delete' });
check('nonce xin cho "delete" không dùng để đăng nhập → 401', r.status === 401);
r = await login(A, { audience: 'https://server-gia.example' });
check('chữ ký cho server khác (audience sai) → 401', r.status === 401);
{
  const nonce = await challenge('login');
  r = await api('POST', '/api/auth/login', { body: { pub: A.pub, nonce, sig: sign(B, 'login', nonce) } });
  check('chữ ký bằng khóa khác → 401', r.status === 401);
  r = await login(A, { nonce });
  check('chữ ký sai không tiêu nonce: cùng nonce, chữ ký đúng → 200', r.status === 200);
  const bad = nonce.slice(0, -1) + (nonce.endsWith('A') ? 'B' : 'A');
  r = await login(A, { nonce: bad });
  check('nonce bị sửa 1 ký tự → 401', r.status === 401);
}
r = await api('POST', '/api/auth/login', { body: { pub: A.pub, nonce: 'khong-co', sig: 'x' } });
check('nonce bịa → 401', r.status === 401);
r = await api('POST', '/api/auth/challenge', { body: { purpose: 'admin' } });
check('mục đích lạ → 400', r.status === 400);

// --- initData chỉ để chống rác ---
{
  const nonce = await challenge('register');
  r = await api('POST', '/api/auth/register', {
    body: { pub: newKey().pub, nonce, sig: 'x', initData: initData(TG).replace(/hash=[0-9a-f]+/, 'hash=' + '0'.repeat(64)) },
  });
  check('initData giả → 401', r.status === 401);
}
const TG2 = TG + 1;
for (let i = 0; i < 3; i++) await register(newKey(), TG2);
r = await register(newKey(), TG2);
check('quá 3 tài khoản/ngày cho 1 người Telegram → 429', r.status === 429 && r.json?.code === 'REGISTRATION_LIMIT');

// --- két và file theo tài khoản ---
const vault = { schema: 5, vaultId: 'v-test', index: { ct: 'AAAA', iv: 'BBBB', a: 1 }, rev: 1 };
r = await api('PUT', '/api/vault', { token: tokenA, body: vault });
check('ghi két không nêu phiên bản gốc → 428', r.status === 428 && r.json?.code === 'BASE_REV_REQUIRED');
r = await api('PUT', '/api/vault', { token: tokenA, body: vault, headers: { 'X-Ketkin-Base-Rev': '0' } });
check('A ghi két', r.status === 200);
r = await api('PUT', '/api/vault', { token: tokenA, body: { ...vault, rev: 2 }, headers: { 'X-Ketkin-Base-Rev': '0' } });
check('ghi dựa trên bản cũ (máy khác đã ghi) → 409 kèm rev hiện tại', r.status === 409 && r.json?.code === 'REV_CONFLICT' && r.json?.rev === 1);
r = await api('PUT', '/api/vault', { token: tokenA, body: { ...vault, rev: 1 }, headers: { 'X-Ketkin-Base-Rev': '1' } });
check('rev mới không lớn hơn gốc → 400', r.status === 400);
{
  // 2 máy cùng dựa trên rev 1 gửi cùng lúc: đúng 1 bản qua, bản kia 409
  const [x, y] = await Promise.all([
    api('PUT', '/api/vault', { token: tokenA, body: { ...vault, rev: 2, who: 'x' }, headers: { 'X-Ketkin-Base-Rev': '1' } }),
    api('PUT', '/api/vault', { token: tokenA, body: { ...vault, rev: 2, who: 'y' }, headers: { 'X-Ketkin-Base-Rev': '1' } }),
  ]);
  check('2 lần ghi đua nhau: đúng 1 lần qua', [x.status, y.status].sort().join() === '200,409');
}
r = await api('GET', '/api/vault', { token: tokenA });
check('A đọc lại đúng két', r.status === 200 && r.json?.vaultId === 'v-test');
r = await api('GET', '/api/vault', { token: tokenB });
check('B không thấy két của A', r.status === 404);
r = await api('PUT', '/api/blobs/blobtest.v1', { token: tokenA, raw: crypto.randomBytes(1000) });
check('A tải lên blob', r.status === 200);
r = await api('GET', '/api/blobs/blobtest.v1', { token: tokenB });
check('B không đọc được blob của A', r.status === 404);
r = await api('GET', '/api/blobs', { token: tokenA });
check('A liệt kê blob của mình', r.status === 200 && r.json?.blobs?.length === 1 && r.json.blobs[0].id === 'blobtest.v1' && r.json.blobs[0].size === 1000);
r = await api('GET', '/api/blobs', { token: tokenB });
check('B không thấy blob của A trong danh sách', r.status === 200 && r.json?.blobs?.length === 0);
r = await api('GET', '/api/vault', { token: tokenA.slice(0, -2) + 'xx' });
check('token sửa chữ ký → 401', r.status === 401);

// --- xóa tài khoản cần chữ ký mới ---
r = await api('DELETE', '/api/vault', { token: tokenA });
check('xóa chỉ bằng token → 401', r.status === 401 && r.json?.code === 'FRESH_PROOF_REQUIRED');
{
  const nonce = await challenge('delete');
  r = await api('DELETE', '/api/vault', { token: tokenA, headers: { 'X-Ketkin-Proof': `${nonce}.${sign(B, 'delete', nonce)}` } });
  check('xóa A bằng chữ ký của B → 401', r.status === 401);
}
{
  const nonce = await challenge('login');
  r = await api('DELETE', '/api/vault', { token: tokenA, headers: { 'X-Ketkin-Proof': `${nonce}.${sign(A, 'delete', nonce)}` } });
  check('xóa bằng nonce xin cho "login" → 401', r.status === 401);
}
{
  const nonce = await challenge('delete');
  r = await api('DELETE', '/api/vault', { token: tokenA, headers: { 'X-Ketkin-Proof': `${nonce}.${sign(A, 'delete', nonce)}` } });
  check('xóa A bằng chữ ký mới của A', r.status === 200);
}
r = await api('GET', '/api/vault', { token: tokenA });
check('token cũ của A hết dùng được sau khi xóa', r.status === 401);
r = await login(A);
check('A không đăng nhập lại được (tài khoản đã xóa)', r.status === 404);

// --- trên đĩa không có ID Telegram ---
if (DATA_DIR) {
  const hits = [];
  async function walk(dir) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if ((await fs.readFile(p)).includes(String(TG)) || e.name.includes(String(TG))) hits.push(p);
    }
  }
  await walk(DATA_DIR);
  check('trên đĩa server không có ID Telegram', hits.length === 0, hits.join(', '));
  const accounts = await fs.readdir(path.join(DATA_DIR, 'accounts'));
  check('A đã bị xóa khỏi danh sách tài khoản', !accounts.includes(`${accountA}.json`));
}

console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
