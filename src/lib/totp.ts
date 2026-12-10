/**
 * Mã xác thực 2 lớp (TOTP, RFC 6238) — như Google Authenticator: khóa bí mật + giờ hiện tại → mã
 * 6 số đổi mỗi 30 giây. Tính hoàn toàn trên máy (WebCrypto HMAC), khóa nằm trong nội dung mục tài
 * khoản đã mã hóa như mật khẩu — server không thấy.
 *
 * Nhận cả 2 dạng các trang web đưa ra:
 *   - khóa base32 (vd "JBSW Y3DP EHPK 3PXP", có/không dấu cách, chữ thường cũng được)
 *   - link otpauth://totp/Nhãn?secret=…&issuer=…&algorithm=SHA1&digits=6&period=30 (mã QR chứa link này)
 * Lưu dạng chuẩn hóa: chuỗi otpauth://… (giữ thuật toán / số chữ số / chu kỳ nếu khác mặc định).
 *
 * Không có DOM: chạy được cả trong Node (scripts/test-totp.mjs kiểm theo bộ số của RFC 6238).
 */

export type TotpAlgo = 'SHA1' | 'SHA256' | 'SHA512';

export interface TotpConfig {
  secret: string; // base32 chuẩn hóa: chữ hoa, không dấu cách, không '='
  algorithm: TotpAlgo;
  digits: number;
  period: number;
  issuer: string;
  label: string;
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(s: string): Uint8Array<ArrayBuffer> {
  const clean = s.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) throw new Error('bad base32');
  const out = new Uint8Array(Math.floor((clean.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out[i++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out;
}

function cleanSecret(s: string): string | null {
  const c = s.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!/^[A-Z2-7]+$/.test(c)) return null;
  // 80 bit là tối thiểu RFC 4226 khuyên; vài trang cũ dùng 64 bit (13 ký tự) — vẫn nhận từ 8 byte
  const bytes = Math.floor((c.length * 5) / 8);
  if (bytes < 8 || bytes > 128) return null;
  return c;
}

/**
 * Đọc khóa người dùng dán / quét được. null = không phải khóa TOTP hợp lệ (vd link otpauth://hotp,
 * thuật toán lạ, khóa quá ngắn).
 */
export function parseTotp(input: string): TotpConfig | null {
  const s = input.trim();
  if (!s) return null;
  if (/^otpauth:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    // URL coi "totp" là host: otpauth://totp/Nhãn
    if (u.host.toLowerCase() !== 'totp') return null;
    const q = u.searchParams;
    const secret = cleanSecret(q.get('secret') ?? '');
    if (!secret) return null;
    const algorithm = (q.get('algorithm') ?? 'SHA1').toUpperCase();
    if (algorithm !== 'SHA1' && algorithm !== 'SHA256' && algorithm !== 'SHA512') return null;
    const digits = Number(q.get('digits') ?? 6);
    const period = Number(q.get('period') ?? 30);
    if (!(digits === 6 || digits === 7 || digits === 8)) return null;
    if (!Number.isInteger(period) || period < 10 || period > 300) return null;
    let label = '';
    try {
      label = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    } catch {
      label = u.pathname.replace(/^\/+/, '');
    }
    const issuer = (q.get('issuer') ?? (label.includes(':') ? label.split(':')[0] : '')).trim();
    return { secret, algorithm, digits, period, issuer: issuer.slice(0, 100), label: label.slice(0, 200) };
  }
  const secret = cleanSecret(s);
  return secret ? { secret, algorithm: 'SHA1', digits: 6, period: 30, issuer: '', label: '' } : null;
}

/** Dạng lưu trong mục: otpauth://totp/… (đọc lại được bằng parseTotp, xuất ra app khác cũng dùng được). */
export function totpUri(c: TotpConfig): string {
  const q = new URLSearchParams({ secret: c.secret });
  if (c.issuer) q.set('issuer', c.issuer);
  if (c.algorithm !== 'SHA1') q.set('algorithm', c.algorithm);
  if (c.digits !== 6) q.set('digits', String(c.digits));
  if (c.period !== 30) q.set('period', String(c.period));
  return `otpauth://totp/${encodeURIComponent(c.label || c.issuer || 'KetKin')}?${q.toString()}`;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(c: TotpConfig): Promise<CryptoKey> {
  const id = `${c.algorithm}:${c.secret}`;
  let k = keyCache.get(id);
  if (!k) {
    const raw = base32Decode(c.secret);
    k = crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: `SHA-${c.algorithm.slice(3)}` }, false, ['sign']);
    keyCache.set(id, k);
    // không giữ khóa của mục đã đóng mãi trong RAM
    if (keyCache.size > 32) keyCache.delete(keyCache.keys().next().value as string);
  }
  return k;
}

/** Quên khóa HMAC đã tạo (khóa két). */
export function forgetTotpKeys(): void {
  keyCache.clear();
}

/** Mã tại thời điểm `nowMs` (mặc định bây giờ). */
export async function totpCode(c: TotpConfig, nowMs = Date.now()): Promise<string> {
  const counter = Math.floor(nowMs / 1000 / c.period);
  const msg = new Uint8Array(8);
  // bộ đếm 64 bit big-endian (số giây / chu kỳ vượt 2^32 sau năm 6000 — vẫn tách 2 nửa cho đúng)
  new DataView(msg.buffer).setUint32(0, Math.floor(counter / 2 ** 32));
  new DataView(msg.buffer).setUint32(4, counter >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(c), msg));
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** c.digits).padStart(c.digits, '0');
}

/** Còn bao nhiêu giây trước khi mã đổi. */
export function totpSecondsLeft(c: TotpConfig, nowMs = Date.now()): number {
  return c.period - (Math.floor(nowMs / 1000) % c.period);
}

/** "123456" → "123 456" cho dễ đọc. */
export function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
}
