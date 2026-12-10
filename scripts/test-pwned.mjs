/**
 * Kiểm thử kiểm tra mật khẩu bị lộ (src/lib/pwned.ts) bằng dịch vụ giả — không gọi mạng.
 * Chạy:  node scripts/test-pwned.mjs           (Node ≥ 23: tự bỏ kiểu TypeScript)
 *        node scripts/test-pwned.mjs --live    thêm 1 lần hỏi dịch vụ thật với mật khẩu mẫu "password"
 */
import { sha1Hex, countInRange, pwnedCount, forgetPwnedCache, PwnedError, PWNED_ORIGIN } from '../src/lib/pwned.ts';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

// ---------------- băm ----------------
check('SHA-1 "password"', (await sha1Hex('password')) === '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8');
check('SHA-1 chữ có dấu (UTF-8)', (await sha1Hex('mật khẩu')).length === 40);

// ---------------- đọc câu trả lời ----------------
const SUF = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';
const body = [
  '0018A45C4D1DEF81644B54AB7F969B88D65:10',
  `${SUF}:9659365`,
  '011053FD0102E94D6AE2F8B83D76FAF94F6:0',
].join('\r\n');
check('tìm đúng đuôi, bỏ \\r', countInRange(body, SUF) === 9659365);
check('đuôi chữ thường vẫn khớp', countInRange(body, SUF.toLowerCase()) === 9659365);
check('dòng độn (số lần 0) = không lộ', countInRange(body, '011053FD0102E94D6AE2F8B83D76FAF94F6') === 0);
check('không có đuôi = 0', countInRange(body, 'F'.repeat(35)) === 0);
check('dòng hỏng bị bỏ qua', countInRange('abc\n:5\nXYZ:1', 'XYZ') === 0);

// ---------------- gọi dịch vụ (giả) ----------------
const calls = [];
function fake(status, text) {
  return async (url, init) => {
    calls.push({ url, init });
    return new Response(text, { status });
  };
}
forgetPwnedCache();
const n = await pwnedCount('password', { fetchFn: fake(200, body) });
check('mật khẩu lộ → số lần', n === 9659365);
check('chỉ gửi 5 ký tự đầu mã băm', calls[0].url === `${PWNED_ORIGIN}/range/5BAA6`, calls[0].url);
const path = new URL(calls[0].url).pathname;
check('đường dẫn không có mật khẩu / mã băm đủ', path === '/range/5BAA6' && !path.includes(SUF), path);
check('có Add-Padding', calls[0].init.headers['Add-Padding'] === 'true');
check('không gửi cookie, không Referer', calls[0].init.credentials === 'omit' && calls[0].init.referrerPolicy === 'no-referrer');

await pwnedCount('password', { fetchFn: fake(200, body) });
check('cùng 5 ký tự đầu → dùng lại câu trả lời, không gọi lại', calls.length === 1);
forgetPwnedCache();
await pwnedCount('password', { fetchFn: fake(200, body) });
check('khóa két (quên bộ nhớ) → gọi lại', calls.length === 2);

check('mật khẩu rỗng → 0, không gọi', (await pwnedCount('', { fetchFn: fake(200, body) })) === 0 && calls.length === 2);

forgetPwnedCache();
let err = null;
try {
  await pwnedCount('abc', { fetchFn: fake(429, '') });
} catch (e) {
  err = e;
}
check('429 → PwnedError rate', err instanceof PwnedError && err.kind === 'rate');
err = null;
try {
  await pwnedCount('abc', { fetchFn: fake(503, '') });
} catch (e) {
  err = e;
}
check('503 → PwnedError server', err instanceof PwnedError && err.kind === 'server');
err = null;
try {
  await pwnedCount('abc', { fetchFn: async () => { throw new TypeError('Failed to fetch'); } });
} catch (e) {
  err = e;
}
check('mất mạng → PwnedError offline', err instanceof PwnedError && err.kind === 'offline');
const okAfter = await pwnedCount('abc', { fetchFn: fake(200, '') });
check('lỗi không bị giữ trong bộ nhớ — lần sau hỏi lại được', okAfter === 0);

err = null;
try {
  await pwnedCount('chậm', {
    timeoutMs: 50,
    fetchFn: (u, init) =>
      new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))),
  });
} catch (e) {
  err = e;
}
check('quá giờ → hủy, báo offline', err instanceof PwnedError && err.kind === 'offline');

if (process.argv.includes('--live')) {
  forgetPwnedCache();
  const live = await pwnedCount('password');
  check('dịch vụ thật: "password" đã lộ', live > 1000, String(live));
}

console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
