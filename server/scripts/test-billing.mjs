/**
 * Kiểm thử gói dung lượng + thanh toán Stars, KHÔNG cần Telegram thật: script tự dựng
 * 1 "Bot API giả" và tự chạy 1 server KetKin thử (thư mục data tạm, hạn mức nhỏ), rồi đi hết
 * luồng: tạo hóa đơn → Telegram hỏi trước khi trừ → trả tiền → gia hạn → hết hạn khóa phần
 * vượt → xóa bớt mở khóa → hoàn tiền → giao dịch lạ → xóa tài khoản.
 *
 * Chạy:  cd server && node scripts/test-billing.mjs      (thoát mã 1 nếu có bước sai)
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
const SECRET = crypto.randomBytes(32).toString('hex');
const KB = 1024;

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

// ---------------------------- Bot API giả ----------------------------
const botCalls = [];
const fakeBot = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const m = /^\/bot([^/]+)\/(\w+)$/.exec(req.url);
    const params = body ? JSON.parse(body) : {};
    botCalls.push({ token: m?.[1], method: m?.[2], params });
    res.setHeader('Content-Type', 'application/json');
    if (m?.[1] !== BOT_TOKEN) return res.end(JSON.stringify({ ok: false, description: 'Unauthorized' }));
    if (m[2] === 'createInvoiceLink') return res.end(JSON.stringify({ ok: true, result: `https://t.me/$inv${botCalls.length}` }));
    res.end(JSON.stringify({ ok: true, result: true }));
  });
});
await new Promise((r) => fakeBot.listen(0, '127.0.0.1', r));
const botBase = `http://127.0.0.1:${fakeBot.address().port}`;

// ---------------------------- server thử ----------------------------
const DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ketkin-billing-'));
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
    MAX_BLOB_BYTES: String(2 * 1024 * KB),
    MAX_VAULT_BYTES_PER_USER: String(1024 * KB), // miễn phí: 1MB
    PLAN_PLUS_BYTES: String(3 * 1024 * KB), // Plus: 3MB
    PLAN_PRO_BYTES: String(6 * 1024 * KB),
    MIN_FREE_DISK_BYTES: '0',
    PAYMENTS_ENABLED: '1',
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    TELEGRAM_API_BASE: botBase,
    PAY_TEST_PRODUCT: '1',
    PRICE_PLUS_MONTH: '200',
    PRICE_PLUS_YEAR: '2000',
    PRICE_PRO_MONTH: '700',
    PRICE_PRO_YEAR: '0', // tắt: không bán
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => (serverLog += d));
child.stderr.on('data', (d) => (serverLog += d));

async function cleanup() {
  child.kill();
  fakeBot.close();
  await fs.rm(DATA_DIR, { recursive: true, force: true });
}

for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${BASE}/healthz`)).ok) break;
  } catch {
    /* chưa lên */
  }
  await new Promise((r) => setTimeout(r, 100));
}

// ---------------------------- tiện ích ----------------------------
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
    /* nhị phân */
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
const challenge = async (purpose) => (await api('POST', '/api/auth/challenge', { body: { purpose } })).json?.nonce;
async function register(key, tgId) {
  const nonce = await challenge('register');
  return api('POST', '/api/auth/register', { body: { pub: key.pub, nonce, sig: sign(key, 'register', nonce), initData: initData(tgId) } });
}
const hook = (update, secret = SECRET) =>
  api('POST', '/api/telegram/webhook', { body: update, headers: secret ? { 'X-Telegram-Bot-Api-Secret-Token': secret } : {} });
const put = (token, id, size) => api('PUT', `/api/blobs/${id}`, { token, raw: crypto.randomBytes(size) });
const storage = async (token) => (await api('GET', '/api/account/storage', { token })).json;
let upd = 1;
const paid = (payload, charge, amount, userId = 4242) =>
  hook({
    update_id: upd++,
    message: {
      message_id: upd,
      from: { id: userId, language_code: 'vi' },
      chat: { id: userId, type: 'private' },
      successful_payment: { currency: 'XTR', total_amount: amount, invoice_payload: payload, telegram_payment_charge_id: charge, provider_payment_charge_id: '' },
    },
  });
const preCheckout = (payload, amount, currency = 'XTR') =>
  hook({ update_id: upd++, pre_checkout_query: { id: `q${upd}`, from: { id: 4242, language_code: 'en' }, currency, total_amount: amount, invoice_payload: payload } });
const DAY = 86_400_000;
const near = (a, b) => Math.abs(a - b) < 60_000;

try {
  // ---------------- tài khoản + gói miễn phí ----------------
  const A = newKey();
  let r = await register(A, 777001);
  const tokenA = r.json?.token;
  const acctA = r.json?.accountId;
  check('tạo tài khoản thử', r.status === 200 && !!tokenA);

  let s = await storage(tokenA);
  check('mới tạo: gói miễn phí, hạn mức 1MB', s?.plan === 'free' && s.quota === 1024 * KB && s.used === 0 && s.payments === true);
  check('bảng giá: có plus-month 200, test-day 1; pro-year (giá 0) bị ẩn',
    s?.products?.some((p) => p.id === 'plus-month' && p.stars === 200) &&
      s.products.some((p) => p.id === 'test-day' && p.stars === 1) &&
      !s.products.some((p) => p.id === 'pro-year'));
  check('chưa đăng nhập không xem được gói', (await api('GET', '/api/account/storage')).status === 401);

  r = await put(tokenA, 'b1.v1', 600 * KB);
  check('tải file 600KB (trong hạn mức miễn phí)', r.status === 200);
  r = await put(tokenA, 'b2.v1', 600 * KB);
  check('file thứ 2 vượt 1MB → 507 QUOTA_EXCEEDED', r.status === 507 && r.json?.code === 'QUOTA_EXCEEDED');

  // ---------------- hóa đơn ----------------
  r = await api('POST', '/api/billing/invoice', { token: tokenA, body: { product: 'pro-year' } });
  check('sản phẩm đã tắt → 400', r.status === 400);
  r = await api('POST', '/api/billing/invoice', { token: tokenA, body: { product: 'plus-month' } });
  const inv = botCalls.at(-1);
  check('tạo hóa đơn Plus tháng → link + slug', r.status === 200 && /^https:\/\/t\.me\/\$inv\d+$/.test(r.json?.link) && /^inv\d+$/.test(r.json?.slug));
  check('Bot API: XTR, 200 ⭐, định kỳ 30 ngày, payload ngẫu nhiên',
    inv?.method === 'createInvoiceLink' && inv.params.currency === 'XTR' && inv.params.prices?.[0]?.amount === 200 &&
      inv.params.subscription_period === 2592000 && /^[0-9a-f]{32}$/.test(inv.params.payload) && !('provider_token' in inv.params));
  check('payload KHÔNG phải mã tài khoản', inv?.params.payload !== acctA && !inv?.params.payload.includes(acctA.slice(0, 16)));
  const subPayload = inv.params.payload;

  // ---------------- webhook: bí mật ----------------
  check('webhook thiếu bí mật → 401', (await hook({ update_id: 1 }, null)).status === 401);
  check('webhook sai bí mật → 401', (await hook({ update_id: 1 }, 'x'.repeat(64))).status === 401);

  // ---------------- trước khi trừ Stars ----------------
  r = await preCheckout(subPayload, 199);
  check('sai số Stars → từ chối', r.json?.method === 'answerPreCheckoutQuery' && r.json.ok === false && !!r.json.error_message);
  r = await preCheckout(subPayload, 200, 'USD');
  check('sai loại tiền → từ chối', r.json?.ok === false);
  r = await preCheckout('f'.repeat(32), 200);
  check('đơn không tồn tại → từ chối', r.json?.ok === false);
  r = await preCheckout(subPayload, 200);
  check('đơn đúng → đồng ý', r.json?.method === 'answerPreCheckoutQuery' && r.json.ok === true);

  // ---------------- trả tiền ----------------
  const t0 = Date.now();
  r = await paid(subPayload, 'charge-1', 200);
  check('trả xong → bot nhắn cảm ơn', r.json?.method === 'sendMessage' && /Plus/.test(r.json.text));
  s = await storage(tokenA);
  check('đã lên Plus 30 ngày, hạn mức 3MB', s?.plan === 'plus' && s.quota === 3 * 1024 * KB && near(s.until, t0 + 30 * DAY));
  r = await paid(subPayload, 'charge-1', 200);
  check('Telegram gửi lại cùng giao dịch → không cộng lần 2', near((await storage(tokenA)).until, t0 + 30 * DAY));
  r = await paid(subPayload, 'charge-2', 200);
  check('gia hạn tự động (cùng đơn, giao dịch mới) → thêm 30 ngày', near((await storage(tokenA)).until, t0 + 60 * DAY));
  r = await preCheckout(subPayload, 200);
  check('đơn định kỳ đã trả không mua lại lần nữa', r.json?.ok === false);

  r = await put(tokenA, 'b2.v1', 600 * KB);
  const r3 = await put(tokenA, 'b3.v1', 600 * KB);
  check('Plus: tải thêm 2 file (tổng 1,8MB)', r.status === 200 && r3.status === 200);

  // gói thử 1 ⭐: một lần, đơn bị xóa sau khi trả
  r = await api('POST', '/api/billing/invoice', { token: tokenA, body: { product: 'test-day' } });
  const testPayload = botCalls.at(-1).params.payload;
  check('hóa đơn thử 1 ⭐ không định kỳ', r.status === 200 && botCalls.at(-1).params.prices[0].amount === 1 && !('subscription_period' in botCalls.at(-1).params));
  await paid(testPayload, 'charge-test', 1);
  check('trả gói thử → Plus thêm 1 ngày', near((await storage(tokenA)).until, t0 + 61 * DAY));
  r = await preCheckout(testPayload, 1);
  check('đơn một lần đã trả không trả lại được', r.json?.ok === false);

  // ---------------- hết hạn: khóa phần vượt, không xóa ----------------
  const planFile = path.join(DATA_DIR, 'plans', `${acctA}.json`);
  const saved = await fs.readFile(planFile, 'utf8');
  await fs.writeFile(planFile, JSON.stringify({ plus: { until: Date.now() - 1000 } }));
  s = await storage(tokenA);
  check('hết hạn → về miễn phí 1MB, file vẫn đủ 1,8MB', s?.plan === 'free' && s.quota === 1024 * KB && s.used === 1800 * KB);
  check('khóa đúng 2 file mới hơn (b2, b3), giữ b1', s?.lockedCount === 2 && s.locked.includes('b2.v1') && s.locked.includes('b3.v1') && !s.locked.includes('b1.v1'));
  r = await api('GET', '/api/blobs/b2.v1', { token: tokenA });
  check('tải file bị khóa → 402 LOCKED', r.status === 402 && r.json?.code === 'LOCKED');
  r = await api('GET', '/api/blobs/b1.v1', { token: tokenA });
  check('file cũ trong hạn mức vẫn tải được', r.status === 200);
  r = await api('GET', '/api/blobs', { token: tokenA });
  check('danh sách file đánh dấu bị khóa', r.json?.blobs?.filter((b) => b.locked).length === 2);
  r = await put(tokenA, 'b4.v1', 300 * KB);
  check('đang vượt hạn mức → không tải thêm được', r.status === 507);
  await fs.access(path.join(DATA_DIR, 'blobs', acctA, 'b3.v1')).then(
    () => check('file bị khóa vẫn nằm nguyên trên đĩa', true),
    () => check('file bị khóa vẫn nằm nguyên trên đĩa', false)
  );
  r = await api('DELETE', '/api/blobs/b3.v1', { token: tokenA });
  s = await storage(tokenA);
  check('xóa được file bị khóa; b2 vẫn khóa (1,2MB > 1MB)', r.status === 200 && s.lockedCount === 1 && s.locked[0] === 'b2.v1');
  await fs.writeFile(planFile, saved);
  s = await storage(tokenA);
  check('gia hạn lại → mở khóa hết', s?.plan === 'plus' && s.lockedCount === 0);
  r = await api('GET', '/api/blobs/b2.v1', { token: tokenA });
  check('file vừa mở khóa tải được', r.status === 200);

  // ---------------- hoàn tiền ----------------
  r = await hook({
    update_id: upd++,
    message: { message_id: 9, from: { id: 4242 }, chat: { id: 4242, type: 'private' }, refunded_payment: { currency: 'XTR', total_amount: 200, invoice_payload: subPayload, telegram_payment_charge_id: 'charge-2' } },
  });
  check('Telegram báo hoàn tiền → trừ 30 ngày', r.status === 200 && near((await storage(tokenA)).until, t0 + 31 * DAY));
  await hook({
    update_id: upd++,
    message: { message_id: 10, from: { id: 4242 }, chat: { id: 4242, type: 'private' }, refunded_payment: { currency: 'XTR', total_amount: 200, invoice_payload: subPayload, telegram_payment_charge_id: 'charge-2' } },
  });
  check('báo hoàn trùng → không trừ lần 2', near((await storage(tokenA)).until, t0 + 31 * DAY));

  // ---------------- giao dịch lạ ----------------
  r = await paid('0'.repeat(32), 'charge-orphan', 50);
  const orphanFile = path.join(DATA_DIR, 'payments', `${crypto.createHash('sha256').update('charge-orphan').digest('hex')}.json`);
  const orphan = JSON.parse(await fs.readFile(orphanFile, 'utf8').catch(() => '{}'));
  check('giao dịch không khớp đơn: lưu lại để hoàn, không cộng gói', r.status === 200 && orphan.orphan === true && near((await storage(tokenA)).until, t0 + 31 * DAY));

  // ---------------- lệnh bot ----------------
  r = await hook({ update_id: upd++, message: { message_id: 11, from: { id: 5, language_code: 'vi' }, chat: { id: 5, type: 'private' }, text: '/paysupport' } });
  check('/paysupport trả lời', r.json?.method === 'sendMessage' && /thanh toán/.test(r.json.text));
  r = await hook({ update_id: upd++, message: { message_id: 12, from: { id: 5 }, chat: { id: -100, type: 'group' }, text: '/start' } });
  check('tin nhắn trong nhóm bị bỏ qua', r.status === 200 && !r.json?.method);
  r = await hook({ update_id: upd++, message: { message_id: 13, from: { id: 5 }, chat: { id: 5, type: 'private' }, text: 'xin chào' } });
  check('tin nhắn thường không trả lời', r.status === 200 && !r.json?.method);

  // ---------------- token bot không lọt vào log ----------------
  check('log server không chứa token bot / bí mật webhook', !serverLog.includes(BOT_TOKEN) && !serverLog.includes(SECRET));

  // ---------------- xóa tài khoản ----------------
  const nonce = await challenge('delete');
  r = await api('DELETE', '/api/vault', { token: tokenA, headers: { 'X-Ketkin-Proof': `${nonce}.${sign(A, 'delete', nonce)}` } });
  const planGone = await fs.access(planFile).then(() => false, () => true);
  check('xóa tài khoản → xóa luôn bản ghi gói', r.status === 200 && planGone);
  const cancel = botCalls.find((c) => c.method === 'editUserStarSubscription');
  check('xóa tài khoản → hủy gói tháng đang tự gia hạn (giao dịch chưa hoàn)',
    cancel?.params.user_id === 4242 && cancel.params.telegram_payment_charge_id === 'charge-1' && cancel.params.is_canceled === true);
  const payFile = (c) => path.join(DATA_DIR, 'payments', `${crypto.createHash('sha256').update(c).digest('hex')}.json`);
  const pay1 = JSON.parse(await fs.readFile(payFile('charge-1'), 'utf8').catch(() => '{}'));
  check('giao dịch còn giữ (để hoàn tiền) nhưng hết nối với két', pay1.charge === 'charge-1' && pay1.acct === null);
  const ordersLeft = await fs.readdir(path.join(DATA_DIR, 'orders')).catch(() => []);
  check('đơn của tài khoản đã xóa không còn', !ordersLeft.some((n) => n.endsWith('.json')));
  await paid(subPayload, 'charge-3', 200);
  check('gia hạn tới sau khi xóa → không tạo lại gói', await fs.access(planFile).then(() => false, () => true));
  r = await hook({
    update_id: upd++,
    message: { message_id: 14, from: { id: 4242 }, chat: { id: 4242, type: 'private' }, refunded_payment: { currency: 'XTR', total_amount: 200, invoice_payload: subPayload, telegram_payment_charge_id: 'charge-1' } },
  });
  check('hoàn tiền sau khi xóa → ghi nhận, không tạo lại gói',
    r.status === 200 && JSON.parse(await fs.readFile(payFile('charge-1'), 'utf8')).refunded > 0 && (await fs.access(planFile).then(() => false, () => true)));
} catch (e) {
  check('không lỗi bất ngờ', false, e?.stack ?? String(e));
} finally {
  await cleanup();
}

console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đúng.');
if (failed) {
  console.log('--- log server ---\n' + serverLog);
  process.exit(1);
}
