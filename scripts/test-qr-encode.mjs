/**
 * Kiểm thử bộ tạo mã QR (src/lib/qrEncode.ts) và bộ tạo link xuất Google Authenticator
 * (buildMigrationUris trong src/lib/otpMigration.ts): tạo mã → vẽ ra pixel → đọc lại bằng jsQR
 * (bộ đọc độc lập, cũng là bộ app dùng để quét) → phải ra đúng chuỗi ban đầu.
 * Chạy:  node scripts/test-qr-encode.mjs   (Node ≥ 23: tự bỏ kiểu TypeScript)
 */
import jsQR from 'jsqr';
import { encodeQr, QrTooLongError } from '../src/lib/qrEncode.ts';
import { buildMigrationUris, parseMigrationUri } from '../src/lib/otpMigration.ts';
import { parseTotp, totpCode, totpUri } from '../src/lib/totp.ts';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

/** Vẽ mã QR thành ảnh RGBA (mỗi ô `scale` pixel, viền trắng 4 ô) rồi đọc bằng jsQR. */
function roundTrip(qr, scale = 3) {
  const margin = 4;
  const w = (qr.size + margin * 2) * scale;
  const px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y][x]) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = (((y + margin) * scale + dy) * w + (x + margin) * scale + dx) * 4;
          px[i] = px[i + 1] = px[i + 2] = 0;
        }
      }
    }
  }
  return jsQR(px, w, w, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

// chuỗi giả ngẫu nhiên có lặp lại được (đủ loại ký tự, cả tiếng Việt)
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:/?&=%+-_.~ ';
function randText(len) {
  let s = '';
  for (let i = 0; i < len; i++) s += rnd() < 0.03 ? 'ệ' : ALPHA[Math.floor(rnd() * ALPHA.length)];
  return s;
}

/* ---- 1. mọi mức sửa lỗi × mọi phiên bản 1 → 40 (mã đầy tới sức chứa) ---- */
// jsQR 1.4.0 ghi sai vị trí ô căn chỉnh của phiên bản 23 (74 thay vì 78 theo chuẩn): ở mức L không
// đủ mã sửa lỗi bù → jsQR không đọc được, dù mã đúng chuẩn. Bỏ ô đó; mã xuất của KetKin giữ < phiên bản 23.
const JSQR_BUG = new Set(['L23']);
for (const ecc of ['L', 'M', 'Q', 'H']) {
  const bad = [];
  let len = 1;
  let n = 0;
  for (let v = 1; v <= 40; v++) {
    for (;;) {
      let q;
      try {
        q = encodeQr('A'.repeat(len + 1), ecc);
      } catch {
        break;
      }
      if (q.version > v) break;
      len++;
    }
    const text = randText(len).replace(/ệ/g, 'e');
    const qr = encodeQr(text, ecc);
    if (qr.version !== v) bad.push(`v${v}→${qr.version}`);
    else if (JSQR_BUG.has(ecc + v)) continue;
    else if (roundTrip(qr, 2) !== text) bad.push(`v${v}`);
    else n++;
  }
  check(`mức ${ecc}: ${n} phiên bản, mã đầy đọc lại đúng`, bad.length === 0, bad.join(' '));
}
// chuỗi có tiếng Việt (UTF-8 nhiều byte), ngắn và dài
{
  const bad = [];
  for (const len of [1, 10, 50, 120, 300, 700]) {
    const text = randText(len) + ' Mã 2 lớp — Ngân hàng';
    if (roundTrip(encodeQr(text, 'M')) !== text) bad.push(len);
  }
  check('chuỗi có dấu tiếng Việt đọc lại đúng', bad.length === 0, bad.join(','));
}

check('quá dài → QrTooLongError', (() => {
  try {
    encodeQr('x'.repeat(4000), 'M');
    return false;
  } catch (e) {
    return e instanceof QrTooLongError;
  }
})());

/* ---- 2. link otpauth:// từng mã ---- */
{
  const cfg = parseTotp('otpauth://totp/Google:alice%40gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=Google');
  const uri = totpUri(cfg);
  const back = roundTrip(encodeQr(uri, 'M'));
  check('QR link otpauth:// đọc lại → parseTotp ra đúng khóa', parseTotp(back ?? '')?.secret === 'JBSWY3DPEHPK3PXP', back ?? '');
}

/* ---- 3. xuất sang Google Authenticator ---- */
const accounts = [
  { cfg: parseTotp('JBSWY3DPEHPK3PXP'), issuer: 'Google', name: 'alice@gmail.com' },
  { cfg: parseTotp('otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA256&digits=8'), issuer: 'Ngân hàng Á Châu', name: '' },
  { cfg: parseTotp('otpauth://totp/x?secret=KRSXG5CTMVRXEZLUKN2XAZLSKNSWG4TFOQ&period=60'), issuer: 'Cũ', name: 'chu kỳ 60 giây' },
  { cfg: parseTotp('otpauth://totp/x?secret=MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U&digits=7'), issuer: 'Bảy số', name: '' },
];
{
  const out = buildMigrationUris(accounts, { batchId: 42 });
  check('xuất: 1 mã QR cho 2 tài khoản dùng được, bỏ 2 (chu kỳ 60 giây, 7 chữ số)', out.uris.length === 1 && out.skipped.length === 2, `${out.uris.length} mã, bỏ ${out.skipped.join(' / ')}`);
  check('link bắt đầu otpauth-migration://offline?data=', out.uris[0].startsWith('otpauth-migration://offline?data='));
  const b = parseMigrationUri(out.uris[0]);
  check('đọc lại: đủ 2 tài khoản, batch 1/1, id 42', b.accounts.length === 2 && b.batchSize === 1 && b.batchIndex === 0 && b.batchId === 42);
  const [g, bank] = b.accounts;
  check('Google: khóa, SHA1, 6 số, issuer, tên', g.secret === 'JBSWY3DPEHPK3PXP' && g.algorithm === 'SHA1' && g.digits === 6 && g.issuer === 'Google' && g.label === 'alice@gmail.com');
  check('ngân hàng: SHA256, 8 số, tên có dấu', bank.algorithm === 'SHA256' && bank.digits === 8 && bank.issuer === 'Ngân hàng Á Châu' && bank.label === 'Ngân hàng Á Châu');
  const t = 1_700_000_000_000;
  check('mã sinh ra giống hệt trước khi xuất', (await totpCode(g, t)) === (await totpCode(accounts[0].cfg, t)) && (await totpCode(bank, t)) === (await totpCode(accounts[1].cfg, t)));
  const scanned = roundTrip(encodeQr(out.uris[0], 'L'));
  check('mã QR xuất (mức L) đọc lại bằng jsQR ra đúng link', scanned === out.uris[0]);
}
{
  // 25 tài khoản → chia 3 mã QR (tối đa 10 mỗi mã), cùng batch id, đánh số 0..2
  const many = Array.from({ length: 25 }, (_, i) => ({
    cfg: parseTotp('JBSWY3DPEHPK3PXP'.slice(0, 12) + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[i] + 'XQ2'),
    issuer: `Trang số ${i + 1}`,
    name: `nguoi.dung.${i + 1}@example.com`,
  }));
  const out = buildMigrationUris(many, { batchId: 7 });
  const parsed = out.uris.map(parseMigrationUri);
  check('25 tài khoản → 3 mã QR', out.uris.length === 3, `${out.uris.length}`);
  check('đánh số 0,1,2 / tổng 3 / cùng id', parsed.every((p, i) => p.batchIndex === i && p.batchSize === 3 && p.batchId === 7));
  check('đủ 25 tài khoản, đúng thứ tự', parsed.flatMap((p) => p.accounts.map((a) => a.issuer)).join('|') === many.map((m) => m.issuer).join('|'));
  check('mỗi mã đọc lại được bằng jsQR', out.uris.every((u) => roundTrip(encodeQr(u, 'L')) === u));
  const maxVer = Math.max(...out.uris.map((u) => encodeQr(u, 'L').version));
  check('mã QR không quá dày (phiên bản ≤ 22, jsQR đọc được)', maxVer <= 22, `phiên bản lớn nhất ${maxVer}`);
}
{
  // tên rất dài không làm mã quá dày: cắt bớt
  const long = [{ cfg: parseTotp('JBSWY3DPEHPK3PXP'), issuer: 'A'.repeat(300), name: 'b'.repeat(300) }];
  const p = parseMigrationUri(buildMigrationUris(long).uris[0]).accounts[0];
  check('tên dài bị cắt (≤ 100 / 100 ký tự)', p.issuer.length <= 100 && p.label.length <= 100);
  check('không có tài khoản → 0 mã', buildMigrationUris([]).uris.length === 0);
}

console.log(failed ? `\n${failed} kiểm tra SAI` : '\nTất cả đúng.');
process.exit(failed ? 1 : 0);
