/**
 * Toàn bộ crypto ở đây chạy bằng Web Crypto API (AES-GCM) + Argon2id (noble-hashes)
 * ngay trên máy người dùng. Không có đoạn nào gửi plaintext ra ngoài.
 */

import { argon2id } from '@noble/hashes/argon2';
import { generateMnemonic, validateMnemonic } from '@scure/bip39';
import { wordlist as bip39Wordlist } from '@scure/bip39/wordlists/english';
import { tr } from './i18n';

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

export function b64ToHex(s: string): string {
  return bytesToHex(b64ToBytes(s));
}

export function shortHex(hex: string, head = 10, tail = 6): string {
  if (hex.length <= head + tail + 1) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

/** HMAC-SHA256 với key là chuỗi ASCII, trả về bytes */
export async function hmacRaw(keyStr: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyStr),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return new Uint8Array(sig);
}

/** HMAC-SHA256 với key là bytes, trả về bytes */
export async function hmacRawBytes(keyBytes: Uint8Array, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return new Uint8Array(sig);
}

export async function hmacHex(keyStr: string, msg: string): Promise<string> {
  return bytesToHex(await hmacRaw(keyStr, msg));
}

export async function sha256Bytes(text: string): Promise<Uint8Array> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return new Uint8Array(d);
}

/* ------------------------------------------------------------------ */
/* Telegram initData                                                   */
/* ------------------------------------------------------------------ */

export const DEMO_BOT_TOKEN = '7290322358:AAH9x7K2_demo_token_khong_phai_token_that';

export type InitFields = Record<string, string>;

export function buildDataCheckString(fields: InitFields): string {
  return Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
}

export function buildInitDataString(fields: InitFields, hash: string): string {
  const params = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${encodeURIComponent(fields[k])}`);
  return [...params, `hash=${hash}`].join('&');
}

/**
 * Telegram: secret_key = HMAC_SHA256(key="WebAppData", msg=bot_token)
 *            hash       = HMAC_SHA256(key=secret_key,    msg=data_check_string)
 */
export async function signInitData(fields: InitFields, botToken = DEMO_BOT_TOKEN): Promise<string> {
  const secret = await hmacRaw('WebAppData', botToken);
  const sig = await hmacRawBytes(secret, buildDataCheckString(fields));
  return bytesToHex(sig);
}

export async function verifyInitData(
  fields: InitFields,
  receivedHash: string,
  botToken = DEMO_BOT_TOKEN
): Promise<{ ok: boolean; expected: string; received: string }> {
  const expected = await signInitData(fields, botToken);
  return { ok: expected === receivedHash, expected, received: receivedHash };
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

export interface VaultBlob {
  salt: string; // b64 — salt riêng cho khóa dẫn từ mật khẩu
  saltSeed: string; // b64 — salt riêng cho khóa dẫn từ seed phrase (không dùng chung salt với mật khẩu)
  wrapPw: string; // b64 (AES-GCM(KEK_p, DEK))
  wrapPwIv: string;
  wrapSeed: string;
  wrapSeedIv: string;
  iv: string; // IV của ciphertext nội dung
  ciphertext: string;
  kdf: KdfParams;
  createdAt: number;
  sizeBytes: number;
  folderNames: { plainLabel: string; cipher: string; iv: string }[];
}

export interface CreateResult {
  blob: VaultBlob;
  dekHex: string;
  timingMs: number;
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

async function deriveKekRaw(secret: string, salt: Uint8Array): Promise<Uint8Array> {
  return argon2id(enc.encode(secret), salt, ARGON2_OPTS);
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as unknown as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function kekFromPassword(password: string, salt: Uint8Array): Promise<CryptoKey> {
  return importAesKey(await deriveKekRaw(password, salt));
}

export async function kekFromSeed(seedPhrase: string, salt: Uint8Array): Promise<CryptoKey> {
  return importAesKey(await deriveKekRaw(normalizeSeedPhrase(seedPhrase), salt));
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

const FOLDER_LABELS = ['Khách hàng A', 'Mật khẩu ngân hàng', 'Giấy tờ tùy thân'];

export async function createVault(
  password: string,
  seedPhrase: string,
  plaintext: string,
  folderLabels: string[] = FOLDER_LABELS
): Promise<CreateResult> {
  const t0 = performance.now();
  const dek = randomBytes(32);
  const saltPw = randomBytes(16);
  const saltSeed = randomBytes(16);

  const kekP = await kekFromPassword(password, saltPw);
  const kekS = await kekFromSeed(seedPhrase, saltSeed);

  const wrappedPw = await gcmEncrypt(kekP, dek);
  const wrappedSeed = await gcmEncrypt(kekS, dek);

  const dekKey = await importAesKey(dek);
  const body = await gcmEncrypt(dekKey, enc.encode(plaintext));

  const folderNames = [];
  for (const label of folderLabels) {
    const r = await gcmEncrypt(dekKey, enc.encode(label));
    folderNames.push({ plainLabel: label, cipher: r.ct, iv: r.iv });
  }

  const blob: VaultBlob = {
    salt: bytesToB64(saltPw),
    saltSeed: bytesToB64(saltSeed),
    wrapPw: wrappedPw.ct,
    wrapPwIv: wrappedPw.iv,
    wrapSeed: wrappedSeed.ct,
    wrapSeedIv: wrappedSeed.iv,
    iv: body.iv,
    ciphertext: body.ct,
    kdf: KDF_PARAMS,
    createdAt: Date.now(),
    sizeBytes: body.ct.length,
    folderNames,
  };

  return { blob, dekHex: bytesToHex(dek), timingMs: Math.round(performance.now() - t0) };
}

async function unwrapAndDecrypt(
  blob: VaultBlob,
  kek: CryptoKey,
  wrapped: string,
  wrappedIv: string
): Promise<string> {
  const dek = await gcmDecrypt(kek, wrapped, wrappedIv);
  const dekKey = await importAesKey(dek);
  const pt = await gcmDecrypt(dekKey, blob.ciphertext, blob.iv);
  return new TextDecoder().decode(pt);
}

export async function unlockWithPassword(blob: VaultBlob, password: string): Promise<string> {
  const kek = await kekFromPassword(password, b64ToBytes(blob.salt));
  return unwrapAndDecrypt(blob, kek, blob.wrapPw, blob.wrapPwIv);
}

export async function unlockWithSeed(blob: VaultBlob, seedPhrase: string): Promise<string> {
  const kek = await kekFromSeed(seedPhrase, b64ToBytes(blob.saltSeed));
  return unwrapAndDecrypt(blob, kek, blob.wrapSeed, blob.wrapSeedIv);
}

/** Kẻ tấn công / server: chỉ có blob, thử mở bằng khóa đoán mò → luôn thất bại */
export async function attackAttempt(
  blob: VaultBlob,
  passwordGuess: string
): Promise<{ ok: boolean; error: string }> {
  try {
    await unlockWithPassword(blob, passwordGuess);
    return { ok: true, error: '' };
  } catch {
    return { ok: false, error: tr('Mã xác thực GCM sai — không có mật khẩu đúng thì không mở được.', 'Wrong GCM authentication tag — it cannot be opened without the right password.') };
  }
}
