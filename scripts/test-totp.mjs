/**
 * Kiểm thử mã 2 lớp (src/lib/totp.ts) theo bộ số chuẩn của RFC 6238 (phụ lục B) và các dạng khóa
 * người dùng hay dán. Chạy:  node scripts/test-totp.mjs   (Node ≥ 23: tự bỏ kiểu TypeScript)
 */
import { parseTotp, totpCode, totpUri, totpSecondsLeft, formatCode, base32Decode } from '../src/lib/totp.ts';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
const ascii = (s) => new TextEncoder().encode(s);

// ---------------- RFC 6238, phụ lục B ----------------
const seeds = {
  SHA1: b32(ascii('12345678901234567890')),
  SHA256: b32(ascii('12345678901234567890123456789012')),
  SHA512: b32(ascii('1234567890123456789012345678901234567890123456789012345678901234')),
};
const vectors = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
];
for (const [t, ...want] of vectors) {
  for (const [i, algo] of ['SHA1', 'SHA256', 'SHA512'].entries()) {
    const c = parseTotp(`otpauth://totp/RFC?secret=${seeds[algo]}&algorithm=${algo}&digits=8`);
    const got = c ? await totpCode(c, t * 1000) : null;
    check(`RFC 6238 ${algo} T=${t}`, got === want[i], `${got} / ${want[i]}`);
  }
}

// ---------------- các dạng khóa người dùng dán ----------------
const g = parseTotp('jbsw y3dp ehpk 3pxp');
check('khóa base32 chữ thường, có dấu cách', g?.secret === 'JBSWY3DPEHPK3PXP' && g.digits === 6 && g.period === 30 && g.algorithm === 'SHA1');
check('khóa có dấu gạch và "="', parseTotp('JBSW-Y3DP-EHPK-3PXP====')?.secret === 'JBSWY3DPEHPK3PXP');
const u = parseTotp('otpauth://totp/GitHub:ketkin-dev?secret=JBSWY3DPEHPK3PXP&issuer=GitHub');
check('link otpauth từ mã QR: issuer + nhãn', u?.issuer === 'GitHub' && u.label === 'GitHub:ketkin-dev');
check('nhãn có dấu cách mã hóa %20', parseTotp('otpauth://totp/My%20Bank:me?secret=JBSWY3DPEHPK3PXP')?.label === 'My Bank:me');
check('issuer lấy từ nhãn khi thiếu tham số issuer', parseTotp('otpauth://totp/Acme:me?secret=JBSWY3DPEHPK3PXP')?.issuer === 'Acme');
check('OTPAUTH chữ hoa vẫn nhận', !!parseTotp('OTPAUTH://TOTP/x?secret=JBSWY3DPEHPK3PXP'));
check('link hotp (đếm lượt) → không nhận', parseTotp('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1') === null);
check('thuật toán lạ → không nhận', parseTotp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&algorithm=MD5') === null);
check('số chữ số lạ → không nhận', parseTotp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=4') === null);
check('chu kỳ lạ → không nhận', parseTotp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&period=0') === null);
check('thiếu secret → không nhận', parseTotp('otpauth://totp/x?issuer=a') === null);
check('khóa quá ngắn → không nhận', parseTotp('JBSWY3DP') === null);
check('ký tự ngoài base32 (0, 1, 8) → không nhận', parseTotp('JBSWY3DPEHPK3PX0') === null && parseTotp('mật khẩu') === null);
check('chuỗi rỗng → không nhận', parseTotp('   ') === null);

// ---------------- lưu rồi đọc lại ----------------
const c8 = parseTotp(`otpauth://totp/Ngân hàng?secret=${seeds.SHA256}&algorithm=SHA256&digits=8&period=60&issuer=Ngân%20hàng`);
const back = parseTotp(totpUri(c8));
check('lưu (otpauth) rồi đọc lại giữ nguyên cấu hình', JSON.stringify(back) === JSON.stringify(c8), totpUri(c8));
check('dạng lưu bỏ tham số mặc định', !totpUri(g).includes('algorithm') && !totpUri(g).includes('digits') && !totpUri(g).includes('period'));

// ---------------- tiện ích ----------------
check('còn 30 giây ở đầu chu kỳ', totpSecondsLeft(g, 60_000) === 30);
check('còn 1 giây ở cuối chu kỳ', totpSecondsLeft(g, 89_999) === 1);
check('định dạng 6 số', formatCode('123456') === '123 456');
check('định dạng 8 số', formatCode('12345678') === '1234 5678');
check('giải base32 "MZXW6===" = "foo"', new TextDecoder().decode(base32Decode('MZXW6===')) === 'foo');
check('mã có số 0 ở đầu vẫn đủ 6 chữ số', (await totpCode(g, 0)).length === 6);

console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
