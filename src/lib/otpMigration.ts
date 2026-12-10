/**
 * Đọc mã QR "Chuyển tài khoản" (Transfer accounts → Export) của Google Authenticator:
 *   otpauth-migration://offline?data=<base64 của protobuf MigrationPayload>
 * Mỗi mã QR chứa tối đa khoảng 10 tài khoản; nhiều hơn thì app chia thành nhiều mã (batch_size,
 * batch_index, batch_id). Đọc hoàn toàn trên máy — khóa trong mã không được gửi đi đâu.
 *
 * Cấu trúc (theo mã nguồn mở của Google Authenticator / các công cụ chuyển đổi):
 *   MigrationPayload { 1: repeated OtpParameters, 2: version, 3: batch_size, 4: batch_index, 5: batch_id }
 *   OtpParameters    { 1: secret (bytes), 2: name, 3: issuer, 4: algorithm, 5: digits, 6: type, 7: counter }
 *   algorithm: 0 không ghi / 1 SHA1 / 2 SHA256 / 3 SHA512 / 4 MD5
 *   digits:    0 không ghi / 1 sáu / 2 tám
 *   type:      0 không ghi / 1 HOTP / 2 TOTP
 *
 * Không có DOM: chạy được cả trong Node (scripts/test-otp-migration.mjs).
 */
import { base32Decode, parseTotp, type TotpAlgo, type TotpConfig } from './totp.ts';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let out = '';
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= 0xff; // chỉ giữ phần chưa dùng, tránh tràn số
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base64Bytes(s: string): Uint8Array {
  // URLSearchParams đổi "+" thành dấu cách nếu link không mã hóa %2B — đổi lại; nhận cả base64url
  const clean = s.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  const bin = atob(clean.padEnd(Math.ceil(clean.length / 4) * 4, '='));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Đọc protobuf tối thiểu: chỉ cần varint (kiểu 0) và chuỗi / bytes (kiểu 2). */
class Reader {
  private pos = 0;
  private readonly buf: Uint8Array;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  done(): boolean {
    return this.pos >= this.buf.length;
  }
  varint(): number {
    let result = 0;
    let mul = 1;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.buf.length) throw new Error('truncated');
      const b = this.buf[this.pos++];
      result += (b & 0x7f) * mul; // không dùng << để không tràn 32 bit
      if (!(b & 0x80)) return result;
      mul *= 128;
    }
    throw new Error('bad varint');
  }
  bytes(): Uint8Array {
    const len = this.varint();
    if (this.pos + len > this.buf.length) throw new Error('truncated');
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 2) this.bytes();
    else if (wire === 1) this.pos += 8;
    else if (wire === 5) this.pos += 4;
    else throw new Error('bad wire type');
    if (this.pos > this.buf.length) throw new Error('truncated');
  }
}

const utf8 = new TextDecoder();

export interface MigrationBatch {
  /** tài khoản TOTP đọc được (đã thành TotpConfig, khóa base32) */
  accounts: TotpConfig[];
  /** tài khoản bỏ qua: HOTP (mã theo bộ đếm), MD5, khóa hỏng — kèm tên để báo người dùng */
  skipped: string[];
  batchSize: number; // tổng số mã QR của lần xuất này (≥ 1)
  batchIndex: number; // mã này là thứ mấy (0 = đầu tiên)
  batchId: number; // giống nhau giữa các mã của cùng 1 lần xuất
}

export class MigrationError extends Error {}

export function isMigrationUri(s: string): boolean {
  return /^otpauth-migration:\/\//i.test(s.trim());
}

/** Đọc 1 mã QR xuất của Google Authenticator. Ném MigrationError nếu không phải / hỏng. */
export function parseMigrationUri(uri: string): MigrationBatch {
  const s = uri.trim();
  if (!isMigrationUri(s)) throw new MigrationError('not a migration link');
  const m = /[?&]data=([^&#]*)/i.exec(s);
  if (!m) throw new MigrationError('no data');
  let raw: Uint8Array;
  try {
    raw = base64Bytes(decodeURIComponent(m[1]));
  } catch {
    throw new MigrationError('bad base64');
  }

  const batch: MigrationBatch = { accounts: [], skipped: [], batchSize: 1, batchIndex: 0, batchId: 0 };
  try {
    const r = new Reader(raw);
    while (!r.done()) {
      const tag = r.varint();
      const field = Math.floor(tag / 8);
      const wire = tag & 7;
      if (field === 1 && wire === 2) readOtp(r.bytes(), batch);
      else if (field === 3 && wire === 0) batch.batchSize = Math.max(1, r.varint());
      else if (field === 4 && wire === 0) batch.batchIndex = r.varint();
      else if (field === 5 && wire === 0) batch.batchId = r.varint();
      else r.skip(wire);
    }
  } catch (e) {
    if (e instanceof MigrationError) throw e;
    throw new MigrationError('bad payload');
  }
  if (batch.batchIndex >= batch.batchSize) batch.batchIndex = 0;
  return batch;
}

function readOtp(buf: Uint8Array, batch: MigrationBatch): void {
  const r = new Reader(buf);
  let secret: Uint8Array = new Uint8Array(0);
  let name = '';
  let issuer = '';
  let algo = 0;
  let digits = 0;
  let type = 0;
  while (!r.done()) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1 && wire === 2) secret = r.bytes();
    else if (field === 2 && wire === 2) name = utf8.decode(r.bytes());
    else if (field === 3 && wire === 2) issuer = utf8.decode(r.bytes());
    else if (field === 4 && wire === 0) algo = r.varint();
    else if (field === 5 && wire === 0) digits = r.varint();
    else if (field === 6 && wire === 0) type = r.varint();
    else r.skip(wire);
  }
  const shown = issuer && name && !name.startsWith(`${issuer}:`) ? `${issuer} (${name})` : name || issuer || '?';
  const algorithm: TotpAlgo | null = algo === 0 || algo === 1 ? 'SHA1' : algo === 2 ? 'SHA256' : algo === 3 ? 'SHA512' : null;
  // type 0 (không ghi) coi như TOTP — bản cũ của app không ghi trường này
  if (type === 1 || !algorithm || secret.length < 8 || secret.length > 128) {
    batch.skipped.push(shown);
    return;
  }
  // đi qua parseTotp để dùng chung một luật kiểm tra với khóa dán tay
  const cfg = parseTotp(base32Encode(secret));
  if (!cfg) {
    batch.skipped.push(shown);
    return;
  }
  batch.accounts.push({
    ...cfg,
    algorithm,
    digits: digits === 2 ? 8 : 6,
    issuer: issuer.slice(0, 100),
    label: name.slice(0, 200),
  });
}

/* ------------------------------- xuất (chiều ngược lại) ------------------------------- */

const utf8enc = new TextEncoder();

function pbVarint(out: number[], n: number): void {
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
}
function pbBytes(out: number[], field: number, bytes: ArrayLike<number>): void {
  pbVarint(out, field * 8 + 2);
  pbVarint(out, bytes.length);
  for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
}
function pbInt(out: number[], field: number, v: number): void {
  pbVarint(out, field * 8);
  pbVarint(out, v);
}
function toBase64(bytes: number[]): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export interface ExportAccount {
  cfg: TotpConfig;
  /** tên hiện trong app nhận (vd "Google") */
  issuer: string;
  /** tài khoản (vd email); '' → dùng issuer */
  name: string;
}

/**
 * Tạo link "Chuyển tài khoản" của Google Authenticator (otpauth-migration://offline?data=…) để app đó
 * (và các app đọc được định dạng này) quét nhập. Tối đa 10 tài khoản mỗi mã QR cho mã không quá dày.
 * Bỏ (trả trong skipped) tài khoản định dạng này không chở được: chu kỳ khác 30 giây, số chữ số khác 6 / 8.
 */
export function buildMigrationUris(
  list: ExportAccount[],
  opts: { batchId?: number; perCode?: number } = {}
): { uris: string[]; skipped: string[] } {
  const skipped: string[] = [];
  const otps: number[][] = [];
  for (const a of list) {
    const issuer = a.issuer.trim().slice(0, 100);
    const name = (a.name.trim() || issuer || 'KetKin').slice(0, 100);
    if (a.cfg.period !== 30 || (a.cfg.digits !== 6 && a.cfg.digits !== 8)) {
      skipped.push(issuer && a.name.trim() ? `${issuer} (${a.name.trim()})` : name);
      continue;
    }
    const o: number[] = [];
    pbBytes(o, 1, base32Decode(a.cfg.secret));
    pbBytes(o, 2, utf8enc.encode(name));
    if (issuer) pbBytes(o, 3, utf8enc.encode(issuer));
    pbInt(o, 4, a.cfg.algorithm === 'SHA256' ? 2 : a.cfg.algorithm === 'SHA512' ? 3 : 1);
    pbInt(o, 5, a.cfg.digits === 8 ? 2 : 1);
    pbInt(o, 6, 2); // TOTP
    otps.push(o);
  }
  const per = Math.max(1, opts.perCode ?? 10);
  // tối đa 600 byte mỗi mã (≈ phiên bản 20 ở mức L): quét từ màn hình vẫn dễ, và nhỏ hơn phiên bản 23
  // mà jsQR (bộ đọc của KetKin) đọc sai — tên rất dài thì ít tài khoản hơn mỗi mã
  const groups: number[][][] = [];
  for (const o of otps) {
    const g = groups[groups.length - 1];
    if (g && g.length < per && g.reduce((n, x) => n + x.length, 0) + o.length <= 600) g.push(o);
    else groups.push([o]);
  }
  const batchId = opts.batchId ?? crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
  const uris = groups.map((g, i) => {
    const p: number[] = [];
    for (const o of g) pbBytes(p, 1, o);
    pbInt(p, 2, 1); // version
    pbInt(p, 3, groups.length);
    pbInt(p, 4, i);
    pbInt(p, 5, batchId);
    return `otpauth-migration://offline?data=${encodeURIComponent(toBase64(p))}`;
  });
  return { uris, skipped };
}

/** Tên mục và tên đăng nhập để lưu: "Google" + "ban@gmail.com" từ issuer / name ("Google:ban@gmail.com"). */
export function accountTitle(c: Pick<TotpConfig, 'issuer' | 'label'>): { title: string; user: string } {
  let user = c.label;
  let issuer = c.issuer;
  const i = user.indexOf(':');
  if (i > 0) {
    if (!issuer) issuer = user.slice(0, i).trim();
    if (user.slice(0, i).trim() === issuer) user = user.slice(i + 1).trim();
  }
  return { title: (issuer || user).slice(0, 200), user: issuer ? user : '' }; // title '' → nơi gọi tự đặt tên
}
