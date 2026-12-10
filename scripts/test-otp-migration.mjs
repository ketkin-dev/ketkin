/**
 * Kiểm thử đọc mã QR xuất của Google Authenticator (src/lib/otpMigration.ts).
 * Chạy:  node scripts/test-otp-migration.mjs   (Node ≥ 23: tự bỏ kiểu TypeScript)
 */
import { accountTitle, base32Encode, isMigrationUri, MigrationError, parseMigrationUri } from '../src/lib/otpMigration.ts';
import { base32Decode, totpCode } from '../src/lib/totp.ts';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

/* ---- bộ mã protobuf tối thiểu để tạo dữ liệu thử ---- */
function varint(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}
const enc = (s) => [...new TextEncoder().encode(s)];
const fieldV = (f, v) => [...varint(f * 8), ...varint(v)];
const fieldB = (f, bytes) => [...varint(f * 8 + 2), ...varint(bytes.length), ...bytes];
function otp({ secret, name = '', issuer = '', algo = 1, digits = 1, type = 2 }) {
  return [
    ...fieldB(1, [...secret]),
    ...(name ? fieldB(2, enc(name)) : []),
    ...(issuer ? fieldB(3, enc(issuer)) : []),
    ...fieldV(4, algo),
    ...fieldV(5, digits),
    ...fieldV(6, type),
  ];
}
function link(otps, { size = 1, index = 0, id = 12345, extra = [] } = {}) {
  const bytes = [...otps.flatMap((o) => fieldB(1, otp(o))), ...fieldV(2, 1), ...fieldV(3, size), ...fieldV(4, index), ...fieldV(5, id), ...extra];
  const b64 = Buffer.from(bytes).toString('base64');
  return `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;
}
const ascii = (s) => new TextEncoder().encode(s);

/* ---- base32 ---- */
check('base32 "Hello!\\xDE\\xAD\\xBE\\xEF"', base32Encode(new Uint8Array([...ascii('Hello!'), 0xde, 0xad, 0xbe, 0xef])) === 'JBSWY3DPEHPK3PXP');
check('base32 20 byte RFC', base32Encode(ascii('12345678901234567890')) === 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
for (const n of [1, 5, 7, 10, 13, 32, 64]) {
  const b = new Uint8Array(n).map((_, i) => (i * 37 + 11) & 0xff);
  const back = base32Decode(base32Encode(b));
  check(`base32 khứ hồi ${n} byte`, back.length === n && back.every((x, i) => x === b[i]));
}

/* ---- ví dụ công khai (README của dim13/otpauth): Example:alice@google.com, khóa JBSWY3DPEHPK3PXP ---- */
{
  const sample =
    'otpauth-migration://offline?data=CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZSABKAEwAhABGAEgACjr4JKe%2Bv%2F%2F%2F%2F8B';
  const b = parseMigrationUri(sample);
  const a = b.accounts[0];
  check('mẫu công khai: 1 tài khoản', b.accounts.length === 1 && b.skipped.length === 0);
  check('mẫu công khai: khóa', a?.secret === 'JBSWY3DPEHPK3PXP', a?.secret);
  check('mẫu công khai: tên / issuer', a?.label === 'Example:alice@google.com' && a?.issuer === 'Example');
  check('mẫu công khai: SHA1 6 số 30 giây', a?.algorithm === 'SHA1' && a?.digits === 6 && a?.period === 30);
  check('mẫu công khai: batch', b.batchSize === 1 && b.batchIndex === 0);
  const t = accountTitle(a);
  check('tên mục "Example", tài khoản "alice@google.com"', t.title === 'Example' && t.user === 'alice@google.com', JSON.stringify(t));
}

/* ---- nhiều tài khoản, các thuật toán, HOTP bị bỏ ---- */
{
  const k1 = ascii('12345678901234567890');
  const k2 = new Uint8Array(32).map((_, i) => i + 1);
  const u = link(
    [
      { secret: k1, name: 'ban@gmail.com', issuer: 'Google' },
      { secret: k2, name: 'Bank:minh', issuer: 'Bank', algo: 2, digits: 2 },
      { secret: k1, name: 'cu', issuer: 'HOTP site', type: 1 },
      { secret: k1, name: 'md5', issuer: 'Old', algo: 4 },
      { secret: ascii('abc'), name: 'ngan', issuer: 'Short' },
      { secret: k1, name: 'Tiếng Việt có dấu', issuer: '' , type: 0, algo: 0, digits: 0 },
    ],
    { size: 3, index: 1, id: 777 }
  );
  const b = parseMigrationUri(u);
  check('đọc 3 tài khoản TOTP', b.accounts.length === 3, String(b.accounts.length));
  check('bỏ 3 (HOTP, MD5, khóa ngắn)', b.skipped.length === 3, b.skipped.join(' | '));
  check('tên mục bị bỏ có issuer', b.skipped[0] === 'HOTP site (cu)', b.skipped[0]);
  check('batch 2/3, id', b.batchSize === 3 && b.batchIndex === 1 && b.batchId === 777);
  const [g, bank, vn] = b.accounts;
  check('Google SHA1 6 số', g.algorithm === 'SHA1' && g.digits === 6 && g.secret === base32Encode(k1));
  check('Bank SHA256 8 số', bank.algorithm === 'SHA256' && bank.digits === 8);
  check('trường không ghi → SHA1 / 6 số / TOTP', vn.algorithm === 'SHA1' && vn.digits === 6);
  check('tên UTF-8', vn.label === 'Tiếng Việt có dấu');
  check('accountTitle Google', JSON.stringify(accountTitle(g)) === JSON.stringify({ title: 'Google', user: 'ban@gmail.com' }));
  check('accountTitle Bank:minh', JSON.stringify(accountTitle(bank)) === JSON.stringify({ title: 'Bank', user: 'minh' }));
  check('accountTitle không issuer', JSON.stringify(accountTitle(vn)) === JSON.stringify({ title: 'Tiếng Việt có dấu', user: '' }));
  // RFC 6238 phụ lục B: khóa "1234…890", T = 59 giây, SHA1 8 số = 94287082 → 6 số cuối 287082
  check('mã tính từ khóa đọc được đúng RFC 6238', (await totpCode(g, 59_000)) === '287082');
}

/* ---- trường lạ (bản app mới hơn) bị bỏ qua; "+" thành dấu cách vẫn đọc được ---- */
{
  const k = ascii('12345678901234567890');
  const extra = [...varint(9 * 8 + 2), 3, 1, 2, 3, ...fieldV(10, 99)];
  const u = link([{ secret: k, name: 'x', issuer: 'Y' }], { extra });
  check('bỏ qua trường lạ', parseMigrationUri(u).accounts.length === 1);
  // tìm link có "+" trong base64 rồi thay bằng dấu cách như URLSearchParams làm
  let found = false;
  for (let i = 0; i < 200 && !found; i++) {
    const u2 = link([{ secret: new Uint8Array(20).map((_, j) => (j * 13 + i) & 0xff), name: `n${i}`, issuer: 'P' }]);
    const raw = decodeURIComponent(u2.split('data=')[1]);
    if (raw.includes('+')) {
      found = true;
      const spaced = `otpauth-migration://offline?data=${raw.replace(/\+/g, ' ')}`;
      check('"+" bị đổi thành dấu cách vẫn đọc đúng', parseMigrationUri(spaced).accounts[0].secret === parseMigrationUri(u2).accounts[0].secret);
    }
  }
  check('tìm được mẫu có "+"', found);
}

/* ---- lỗi ---- */
function throws(name, fn) {
  try {
    fn();
    check(name, false, 'không ném lỗi');
  } catch (e) {
    check(name, e instanceof MigrationError, String(e));
  }
}
check('nhận ra link migration', isMigrationUri('  OTPAUTH-MIGRATION://offline?data=x') && !isMigrationUri('otpauth://totp/x?secret=A'));
throws('không phải link', () => parseMigrationUri('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP'));
throws('thiếu data', () => parseMigrationUri('otpauth-migration://offline'));
throws('protobuf cụt', () => parseMigrationUri(`otpauth-migration://offline?data=${encodeURIComponent(Buffer.from([0x0a, 0x40, 1, 2]).toString('base64'))}`));
throws('wire type lạ', () => parseMigrationUri(`otpauth-migration://offline?data=${encodeURIComponent(Buffer.from([0x0b]).toString('base64'))}`));
{
  const b = parseMigrationUri('otpauth-migration://offline?data=');
  check('data rỗng → 0 tài khoản', b.accounts.length === 0);
}

console.log(failed ? `\n${failed} kiểm tra SAI.` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
