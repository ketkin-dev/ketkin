/**
 * Toàn bộ crypto ở đây chạy bằng Web Crypto API (AES-GCM) + Argon2id (noble-hashes)
 * ngay trên máy người dùng. Không có đoạn nào gửi plaintext ra ngoài.
 */

import { argon2id } from '@noble/hashes/argon2';
import { generateMnemonic, validateMnemonic } from '@scure/bip39';
import { wordlist as bip39Wordlist } from '@scure/bip39/wordlists/english';

const enc = new TextEncoder();

export const hasWebCrypto = () =>
  typeof crypto !== 'undefined' && !!crypto.subtle && !!crypto.getRandomValues;

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

export function b64ToBytes(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export async function sha256Bytes(text: string): Promise<Uint8Array> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return new Uint8Array(d);
}

/* ------------------------------------------------------------------ */
/* Két: DEK + 2 lớp khóa                                               */
/* ------------------------------------------------------------------ */

/**
 * Argon2id, tham số theo khuyến nghị OWASP Password Storage Cheat Sheet
 * (mức cân bằng cho thiết bị di động chạy trong WebView của Telegram):
 * t=2 vòng, m=19456 KiB (~19MB), p=1 luồng, đầu ra 32 byte dùng làm khóa AES-256-GCM.
 * Argon2id chống brute-force bằng GPU/ASIC tốt hơn PBKDF2 vì tốn bộ nhớ, không chỉ CPU.
 */
export const ARGON2_OPTS = { t: 2, m: 19456, p: 1, dkLen: 32 } as const;
export const KDF_ALGO = 'argon2id' as const;

export interface KdfParams {
  algo: typeof KDF_ALGO;
  t: number;
  m: number;
  p: number;
}

export const KDF_PARAMS: KdfParams = { algo: KDF_ALGO, t: ARGON2_OPTS.t, m: ARGON2_OPTS.m, p: ARGON2_OPTS.p };

/**
 * Tham số Argon2id để MỞ một lớp bọc: đọc đúng tham số đã ghi cạnh lớp bọc đó (không dùng hằng
 * số hiện tại) — để sau này đổi KDF_PARAMS cho lớp bọc MỚI thì lớp bọc cũ vẫn mở được.
 * Thiếu trường → giá trị đã dùng từ đầu (t=2, m=19456, p=1). Ngoài khoảng → từ chối: tham số của
 * lớp bọc 12 từ đến từ server, không để nó ép máy chạy KDF yếu hơn mức sàn hay nặng đến treo máy.
 */
const KDF_LIMITS = { t: [1, 10], m: [19456, 262144], p: [1, 4] } as const;
export function kdfOptsOf(params?: Partial<KdfParams>): { t: number; m: number; p: number; dkLen: 32 } {
  if (params?.algo !== undefined && params.algo !== KDF_ALGO) throw new Error('KDF không hỗ trợ');
  const o = { t: params?.t ?? ARGON2_OPTS.t, m: params?.m ?? ARGON2_OPTS.m, p: params?.p ?? ARGON2_OPTS.p };
  for (const k of ['t', 'm', 'p'] as const) {
    const [lo, hi] = KDF_LIMITS[k];
    if (!Number.isInteger(o[k]) || o[k] < lo || o[k] > hi) throw new Error('tham số KDF không hợp lệ');
  }
  return { ...o, dkLen: 32 };
}

/** Chuẩn hóa seed phrase: cắt khoảng trắng dư, về chữ thường — gõ lệch hoa/thường hay thừa dấu cách vẫn ra đúng khóa. */
export function normalizeSeedPhrase(seedPhrase: string): string {
  return seedPhrase.trim().toLowerCase().split(/\s+/).join(' ');
}

/** Sinh seed phrase chuẩn BIP39 (12 từ = 128 bit entropy, 24 từ = 256 bit) từ bộ 2048 từ tiếng Anh chuẩn. */
export function generateSeed(wordCount: 12 | 24 = 12): string {
  return generateMnemonic(bip39Wordlist, wordCount === 24 ? 256 : 128);
}

/** Kiểm tra seed phrase đúng chuẩn BIP39 (đúng từ trong wordlist + checksum) — bắt lỗi gõ sai trước khi thử mở két. */
export function isValidSeedPhrase(seedPhrase: string): boolean {
  return validateMnemonic(normalizeSeedPhrase(seedPhrase), bip39Wordlist);
}

/* ---------------------------------------------------------------- */
/* Lớp KDF CŨ (trước bản nâng Argon2id) — GIỮ LẠI, không xóa.         */
/* Két tạo từ trước vẫn phải mở được bằng đúng thuật toán đã mã hóa  */
/* nó, nếu không dữ liệu người dùng mất vĩnh viễn (không cứu được). */
/* ---------------------------------------------------------------- */

const LEGACY_PBKDF2_ITERATIONS = 600000;

export async function legacyKekFromPassword(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: LEGACY_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** Seed cũ không có salt riêng (domain string cố định) — giữ đúng nguyên bản để unwrap được. */
export async function legacyKekFromSeed(seedPhrase: string): Promise<CryptoKey> {
  const raw = await sha256Bytes(`ketkin-seed-v1|${normalizeSeedPhrase(seedPhrase)}`);
  return crypto.subtle.importKey('raw', raw as unknown as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

async function deriveKekRaw(secret: string, salt: Uint8Array, params?: Partial<KdfParams>): Promise<Uint8Array> {
  return argon2id(enc.encode(secret), salt, kdfOptsOf(params));
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as unknown as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** params: tham số ghi cạnh lớp bọc khi MỞ; bỏ trống khi tạo lớp bọc mới (= KDF_PARAMS). */
export async function kekFromPassword(password: string, salt: Uint8Array, params: Partial<KdfParams> = KDF_PARAMS): Promise<CryptoKey> {
  return importAesKey(await deriveKekRaw(password, salt, params));
}

export async function kekFromSeed(seedPhrase: string, salt: Uint8Array, params: Partial<KdfParams> = KDF_PARAMS): Promise<CryptoKey> {
  return importAesKey(await deriveKekRaw(normalizeSeedPhrase(seedPhrase), salt, params));
}

/** Tham số AES-GCM; aad (nếu có) được xác thực cùng ciphertext nhưng không mã hóa. */
export function gcmParams(iv: Uint8Array, aad?: Uint8Array): AesGcmParams {
  return aad
    ? { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: aad as unknown as BufferSource }
    : { name: 'AES-GCM', iv: iv as unknown as BufferSource };
}

export async function gcmEncrypt(
  key: CryptoKey,
  data: Uint8Array,
  aad?: Uint8Array
): Promise<{ ct: string; iv: string }> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(gcmParams(iv, aad), key, data as unknown as BufferSource);
  return { ct: bytesToB64(new Uint8Array(ct)), iv: bytesToB64(iv) };
}

export async function gcmDecrypt(
  key: CryptoKey,
  ctB64: string,
  ivB64: string,
  aad?: Uint8Array
): Promise<Uint8Array> {
  const pt = await crypto.subtle.decrypt(
    gcmParams(b64ToBytes(ivB64), aad),
    key,
    b64ToBytes(ctB64) as unknown as BufferSource
  );
  return new Uint8Array(pt);
}
