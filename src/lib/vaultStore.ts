/**
 * Két Kín — lớp lưu trữ mã hóa phía client (bản chạy được, lưu trong máy).
 *
 * Mô hình dữ liệu:
 *   folders[]  — cây thư mục lồng nhau (tên đã mã hóa)
 *   items[]    — ghi chú / tài khoản / file, mỗi item thuộc 1 folder (parentId, null = gốc)
 *
 * File: nội dung được cắt khối 2MB, mỗi khối mã hóa AES-GCM bằng DEK rồi mới ghi vào
 * IndexedDB. localStorage chỉ giữ metadata (đã mã hóa) + ciphertext nhỏ.
 * Không có plaintext nào rời khỏi RAM, không có plaintext nào được lưu xuống đĩa.
 *
 * KDF (Argon2id) + seed BIP39: dùng chung code với lib/crypto.ts, không lặp lại ở đây,
 * để tránh 2 chỗ cài đặt crypto lệch nhau theo thời gian.
 */

import {
  bytesToB64 as toB64,
  b64ToBytes as fromB64,
  randomBytes,
  gcmEncrypt,
  gcmDecrypt as gcmDecryptRaw,
  gcmParams,
  kekFromPassword,
  kekFromSeed,
  legacyKekFromPassword,
  legacyKekFromSeed,
  generateSeed,
  isValidSeedPhrase,
  KDF_PARAMS,
  type KdfParams,
} from './crypto';
import { tr } from './i18n';
import { forgetTotpKeys } from './totp';
import { forgetPwnedCache } from './pwned';
import { setDraftSpace } from './draftStore';
import {
  deriveAuthSecret,
  authPublicKey,
  accountIdOf,
  accountFingerprint,
  signAuthChallenge,
  type AuthPurpose,
} from './identity';

export { generateSeed, isValidSeedPhrase };

const enc = new TextEncoder();
const dec = new TextDecoder();
const STORAGE_KEY = 'ketkin.app.v1';

/*
 * Két phụ (mật khẩu thứ hai, "két giả"): gõ mật khẩu thứ hai ở màn mở két thì mở một két riêng có nội
 * dung vô hại — để qua mặt khi bị ép mở két. Két phụ CHỈ nằm trên máy này: khóa localStorage riêng,
 * IndexedDB riêng (file + DeviceTrust), hàng nháp riêng; không đồng bộ, không đăng nhập server
 * (lib/sync.ts chặn khi isDecoy()). Khi két phụ đang mở, mọi hàm trong file này làm việc trên két phụ;
 * lock() đưa về két chính.
 */
const DECOY_KEY = 'ketkin.app.d1';
const DECOY_DB = 'ketkin.blobs.d1';
let storageKey = STORAGE_KEY;

/** Két đang mở (hoặc đang thử mở) là két phụ. */
export function isDecoy(): boolean {
  return storageKey === DECOY_KEY;
}

function switchSpace(decoy: boolean): void {
  storageKey = decoy ? DECOY_KEY : STORAGE_KEY;
  blobDb = decoy ? DECOY_DB : DB_NAME;
  setDraftSpace(decoy);
}

/** Máy này đã tạo két phụ chưa. */
export function hasDecoy(): boolean {
  return localStorage.getItem(DECOY_KEY) !== null;
}

function vaultIdIn(key: string): string | null {
  try {
    const id = (JSON.parse(localStorage.getItem(key) || 'null') as { vaultId?: unknown } | null)?.vaultId;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}
const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB / khối

export type ItemType = 'note' | 'credential' | 'file';

export interface Cipher {
  ct: string;
  iv: string;
  /** 1 = mã hóa có AAD (gắn với id mục + tên trường). Thiếu = dữ liệu cũ, chưa nâng cấp. */
  a?: 1;
}

async function gcmDecrypt(key: CryptoKey, c: Cipher): Promise<Uint8Array> {
  return gcmDecryptRaw(key, c.ct, c.iv);
}

/*
 * AAD trói mỗi ciphertext vào đúng chỗ của nó (id mục, tên trường, số thứ tự khối).
 * Không có AAD thì ai sửa được dữ liệu lưu trữ có thể tráo tiêu đề giữa 2 mục, hay
 * đảo/cắt khối của file mà GCM vẫn báo hợp lệ. Có AAD thì mọi kiểu tráo đều làm giải
 * mã thất bại. Gỡ cờ `a` để ép đọc kiểu cũ cũng không được: ciphertext tạo kèm AAD
 * thì giải mã không AAD luôn sai tag.
 */
const AAD_PREFIX = 'ketkin|aad1|';

function aadOf(...parts: (string | number)[]): Uint8Array {
  return enc.encode(AAD_PREFIX + parts.join('|'));
}

const folderAad = (id: string, field: 'name' | 'note') => aadOf('folder', id, field);
const itemAad = (it: { id: string; type: ItemType }, field: 'title' | 'body') =>
  aadOf('item', it.id, it.type, field);
const fileKeyAad = (itemId: string, blobId: string) => aadOf('filekey', itemId, blobId);
const chunkAad = (blobId: string, index: number, total: number) => aadOf('chunk', blobId, index, total);
const thumbAad = (blobId: string) => aadOf('thumb', blobId);
/** Chỉ mục két gắn với (vaultId, số phiên bản) — sửa số phiên bản mà không mã hóa lại là hỏng tag. */
const indexAad = (vaultId: string, rev: number) => aadOf('index', vaultId, rev);

async function seal(key: CryptoKey, data: Uint8Array, aad: Uint8Array): Promise<Cipher> {
  return { ...(await gcmEncrypt(key, data, aad)), a: 1 };
}

async function open(key: CryptoKey, c: Cipher, aad: Uint8Array): Promise<Uint8Array> {
  return gcmDecryptRaw(key, c.ct, c.iv, c.a ? aad : undefined);
}

/* ----------------------- chuẩn hóa mật khẩu (Unicode) ----------------------- */

/** Mật khẩu luôn được dẫn khóa ở dạng NFC — cùng chữ có dấu, bàn phím nào gõ cũng ra 1 dạng byte. */
const canonicalPw = (pw: string) => pw.normalize('NFC');

/** Két tạo trước bản chuẩn hóa có thể đã dẫn khóa từ dạng NFD/dạng gõ thô — thử cả các dạng đó. */
function passwordForms(pw: string): string[] {
  return [...new Set([canonicalPw(pw), pw.normalize('NFD'), pw])];
}

export interface VaultFolder {
  id: string;
  parentId: string | null;
  name: Cipher;
  /** ghi chú riêng của thư mục — mã hóa như mọi thứ khác */
  note?: Cipher;
  createdAt: number;
  /** lần đổi tên gần nhất */
  updatedAt?: number;
  /** lần sửa gần nhất bất kỳ (đổi tên, chuyển, ghi chú…) — dùng khi gộp két giữa các máy */
  m?: number;
}

export interface VaultItem {
  id: string;
  type: ItemType;
  parentId: string | null;
  title: Cipher;
  body: Cipher;
  createdAt: number;
  /** chỉ có ở type='file' — server nhìn thấy kích thước và số khối, không thấy nội dung */
  size?: number;
  parts?: number;

  /* ---- per-file key: mỗi file một khóa riêng, bọc bằng DEK của két ---- */
  /** khóa riêng của file (32B) đã mã hóa bằng DEK — server chỉ thấy ciphertext */
  keyWrap?: Cipher;
  /** id khối ciphertext trong IndexedDB (file cũ chưa có thì dùng = id) */
  blobId?: string;
  /** 1, 2, 3… mỗi lần thay file là 1 version mới */
  version?: number;
  updatedAt?: number;
  /** số byte thật sự lưu (sau khi đệm) — đúng con số server thấy */
  stored?: number;
  /** bản cũ giữ 24h sau khi thay — up lỗi giữa chừng khách vẫn còn file cũ */
  prev?: { blobId: string; keyWrap?: Cipher; size: number; parts: number; at: number; thumbId?: string };
  /** thumbnail mã hóa (ảnh / khung đầu video), sinh tại máy lúc upload */
  thumb?: { blobId: string; size: number; w: number; h: number; stored?: number };
  /** lần sửa gần nhất bất kỳ — dùng khi gộp két giữa các máy (xem VaultFolder.m) */
  m?: number;
}

/**
 * Dấu đã xóa (id thư mục/mục + lúc xóa) — nằm TRONG chỉ mục mã hóa. Gộp két giữa 2 máy
 * mà không có dấu này thì mục đã xóa ở máy này sẽ "sống lại" từ bản của máy kia.
 * Giữ tối đa GONE_MAX dấu gần nhất.
 */
export interface Tombstone {
  id: string;
  at: number;
}

export interface VaultRecord {
  schema: number;
  vaultId: string;
  wrapSeed: Cipher;
  /** Có field này = seed đã ở lớp Argon2id mới. Két tạo trước bản nâng cấp KHÔNG có field này. */
  saltSeed?: string;
  /** Có field này = lớp seed đã dùng Argon2id. Thiếu = két cũ, seed hash SHA-256 không salt. */
  seedKdf?: KdfParams;
  /**
   * CHỈ CÒN TỒN TẠI ở két tạo trước bản tách DeviceTrust (schema < 4) và CHƯA được
   * dời đi. Vault mới tạo từ giờ KHÔNG BAO GIỜ có 3 field này — wrapPw sống trong
   * DeviceTrust (IndexedDB), riêng theo từng máy, không đồng bộ. Thấy field này còn
   * tồn tại nghĩa là chưa dọn xong (unlockWithPassword/unlockWithSeed tự dọn khi có
   * dịp) — không xóa tay, để code tự dời đúng lúc có DEK trong tay.
   */
  salt?: string;
  wrapPw?: Cipher;
  pwKdf?: KdfParams;
  createdAt: number;
  folders: VaultFolder[];
  items: VaultItem[];
  /** chỉ có khi chỉ mục đang mở; nằm trong khối mã hóa, không bao giờ ở phần đầu */
  gone?: Tombstone[];
}

/**
 * Dạng lưu xuống đĩa (và sẽ gửi lên server) từ schema 5: toàn bộ cây thư mục + danh
 * sách mục (loại mục, thư mục cha, thời gian, kích thước thật, id blob, thumbnail…)
 * nằm trong MỘT khối mã hóa `index`. Ngoài khối đó chỉ còn phần đầu để mở két.
 * `rev` tăng sau mỗi lần ghi và nằm trong AAD của `index`.
 */
export interface StoredVault extends Omit<VaultRecord, 'folders' | 'items' | 'gone'> {
  index: Cipher;
  rev: number;
}

interface VaultIndex {
  folders: VaultFolder[];
  items: VaultItem[];
  gone?: Tombstone[];
}

export interface FileMeta {
  mime: string;
  size: number;
  parts: number;
  version?: number;
}

/* ------------------------------- helpers ------------------------------- */

function newId(): string {
  return toB64(randomBytes(12)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
}

/**
 * Id blob ngẫu nhiên, không suy ra được từ id mục / số phiên bản / "đây là thumbnail".
 * (Trước đây là `<idMục>.v<n>` và `<blob>.t` — server nhìn tên là biết file nào được
 * thay bao nhiêu lần và mục nào là ảnh/video.)
 */
function newBlobId(): string {
  return 'b' + Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Đệm kích thước kiểu Padmé: làm tròn lên để kích thước lưu trữ chỉ lộ cỡ "bậc", không
 * lộ số byte chính xác (vốn đủ để nhận ra 1 file cụ thể). Tốn thêm tối đa ~12%.
 * Dưới 4KB thì đều đệm thành 4KB.
 */
function padme(n: number): number {
  const e = Math.floor(Math.log2(n));
  const s = Math.floor(Math.log2(e)) + 1;
  const step = 2 ** Math.max(0, e - s);
  return Math.ceil(n / step) * step;
}
const PAD_MIN = 4096;
export const paddedSize = (n: number) => padme(Math.max(n, PAD_MIN));

/** Đệm chỉ mục JSON bằng dấu cách (JSON.parse bỏ qua khoảng trắng cuối). */
function padJson(json: string): Uint8Array {
  const raw = enc.encode(json);
  const out = new Uint8Array(paddedSize(raw.length)).fill(0x20);
  out.set(raw);
  return out;
}

/* ---------------- per-file key (mỗi file một khóa riêng) ---------------- */

async function importRawKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    raw as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

async function newFileKey(): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  const raw = randomBytes(32);
  return { key: await importRawKey(raw), raw };
}

/** Khóa file được bọc bằng DEK của két, gắn với đúng (mục, phiên bản blob) — server chỉ thấy ciphertext. */
async function wrapFileKey(raw: Uint8Array, itemId: string, blobId: string): Promise<Cipher> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  return seal(dekKey, raw, fileKeyAad(itemId, blobId));
}

/** File cũ (chưa có keyWrap) vẫn đọc được bằng DEK của két — không cần migrate dữ liệu. */
async function fileKeyOf(item: VaultItem): Promise<CryptoKey> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  if (!item.keyWrap) return dekKey;
  return importRawKey(await open(dekKey, item.keyWrap, fileKeyAad(item.id, item.blobId ?? item.id)));
}

/**
 * Mã hóa 1 Blob theo khối 2MB, mỗi khối gắn AAD (blobId, thứ tự, tổng số khối).
 * `pad` = đệm số 0 vào cuối tới paddedSize() trước khi mã hóa; kích thước thật nằm
 * trong metadata đã mã hóa, lúc giải mã cắt bỏ phần đệm.
 */
async function sealChunks(
  key: CryptoKey,
  blobId: string,
  input: Blob,
  onProgress?: (done: number, total: number) => void,
  pad = true
): Promise<StoredBlob> {
  const target = pad ? paddedSize(input.size) : input.size;
  const src = target > input.size ? new Blob([input, new Uint8Array(target - input.size)]) : input;
  const total = Math.max(1, Math.ceil(src.size / CHUNK_SIZE));
  const parts: StoredBlob['parts'] = [];
  for (let i = 0; i < total; i++) {
    const buf = await src.slice(i * CHUNK_SIZE, Math.min(src.size, (i + 1) * CHUNK_SIZE)).arrayBuffer();
    const iv = randomBytes(12);
    const ct = await crypto.subtle.encrypt(gcmParams(iv, chunkAad(blobId, i, total)), key, buf);
    parts.push({ iv, ct });
    onProgress?.(i + 1, total);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { parts, size: src.size, aad: 1 };
}

/**
 * Giải mã các khối. `expectedParts` lấy từ metadata ĐÃ MÃ HÓA của file (không phải con
 * số server nhìn thấy) — số khối lệch nghĩa là file bị cắt bớt/chèn thêm → từ chối.
 */
async function openChunks(
  key: CryptoKey,
  blobId: string,
  stored: StoredBlob,
  expectedParts: number,
  onProgress?: (done: number, total: number) => void
): Promise<ArrayBuffer[]> {
  if (stored.parts.length !== expectedParts) {
    throw new Error(tr('số khối không khớp — dữ liệu file đã bị sửa', 'chunk count mismatch — the file data was tampered with'));
  }
  const out: ArrayBuffer[] = [];
  for (let i = 0; i < stored.parts.length; i++) {
    const p = stored.parts[i];
    const aad = stored.aad ? chunkAad(blobId, i, expectedParts) : undefined;
    out.push(await crypto.subtle.decrypt(gcmParams(p.iv, aad), key, p.ct));
    onProgress?.(i + 1, stored.parts.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

/* ------------------------------ thumbnail ------------------------------- */

const THUMB_MAX = 160;

async function imageBitmapOf(file: File): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file);
  } catch {
    /* thử đường <img> bên dưới */
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = () => rej(new Error('img'));
      el.src = url;
    });
    return await createImageBitmap(img);
  } catch {
    return null;
  } finally {
    // nhả <img> trước rồi mới thu hồi URL, tránh trình duyệt báo lỗi tải ảnh giữa chừng
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

async function videoFrameOf(file: File): Promise<ImageBitmap | null> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  try {
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 5000);
      video.onloadeddata = () => {
        clearTimeout(t);
        res();
      };
      video.onerror = () => {
        clearTimeout(t);
        rej(new Error('video'));
      };
      video.src = url;
    });
    const at = Math.min(1, (video.duration || 2) * 0.1);
    await new Promise<void>((res) => {
      const t = setTimeout(res, 1500);
      video.onseeked = () => {
        clearTimeout(t);
        res();
      };
      video.currentTime = at;
    });
    return await createImageBitmap(video);
  } catch {
    return null;
  } finally {
    // gỡ src khỏi <video> rồi mới thu hồi blob URL, tránh lỗi "Failed to load resource" trong console
    try {
      video.removeAttribute('src');
      video.load();
    } catch {
      /* bo qua */
    }
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

/** Sinh thumbnail NGAY TRÊN MÁY, trước khi mã hóa — server không thấy bản rõ nên không tự thu nhỏ được. */
async function makeThumb(file: File): Promise<{ blob: Blob; w: number; h: number } | null> {
  const kind = fileKind(file.type, file.name);
  if (kind !== 'image' && kind !== 'video') return null;
  try {
    const src = kind === 'image' ? await imageBitmapOf(file) : await videoFrameOf(file);
    if (!src) return null;
    const scale = Math.min(1, THUMB_MAX / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src as unknown as CanvasImageSource, 0, 0, w, h);
    if (typeof src.close === 'function') src.close();
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), 'image/webp', 0.62)
    );
    return blob ? { blob, w, h } : null;
  } catch {
    return null;
  }
}

/** Mã hóa thumbnail bằng đúng khóa riêng của file đó, thành 1 object riêng. */
async function putThumb(
  blobId: string,
  key: CryptoKey,
  thumb: { blob: Blob; w: number; h: number }
): Promise<VaultItem['thumb']> {
  const iv = randomBytes(12);
  const raw = new Uint8Array(paddedSize(thumb.blob.size));
  raw.set(new Uint8Array(await thumb.blob.arrayBuffer()));
  const ct = await crypto.subtle.encrypt(gcmParams(iv, thumbAad(blobId)), key, raw as unknown as BufferSource);
  await idbPut(blobId, { parts: [{ iv, ct }], size: raw.length, aad: 1 });
  return { blobId, size: thumb.blob.size, w: thumb.w, h: thumb.h, stored: raw.length };
}

/* ------------------------------ IndexedDB ------------------------------ */

const DB_NAME = 'ketkin.blobs.v1';
/** DB đang dùng: DB_NAME (két chính) hoặc DECOY_DB (két phụ). */
let blobDb = DB_NAME;
const DB_STORE = 'chunks';
/** Lớp khóa theo THIẾT BỊ — wrapPw sống ở đây, KHÔNG BAO GIỜ nằm trong VaultRecord
 * (localStorage) hay bất kỳ thứ gì có thể đồng bộ lên server sau này. Máy chưa có
 * dòng này thì mật khẩu không mở được két — phải mở bằng seed trước (xem
 * unlockWithPassword/unlockWithSeed). Đây là lý do server lộ DB cũng không giúp kẻ
 * tấn công dùng mật khẩu bị lộ để mở két từ máy khác. */
const TRUST_STORE = 'device_trust';

export interface StoredBlob {
  parts: { iv: Uint8Array; ct: ArrayBuffer }[];
  size: number;
  /** 1 = các khối mã hóa có AAD. Thiếu = file cũ (vẫn kiểm số khối, nhưng không chống đảo thứ tự). */
  aad?: 1;
}

export interface DeviceTrust {
  salt: string;
  wrapPw: Cipher;
  /** Thiếu field này = wrapPw vẫn ở thuật toán cũ (chỉ xảy ra khi dời nguyên trạng
   * từ két bản cũ qua, không re-derive vì không có mật khẩu lúc dời). */
  pwKdf?: KdfParams;
  createdAt: number;
  /**
   * Bí mật đăng nhập (dẫn từ 12 từ, xem lib/identity.ts) bọc bằng DEK. Có nó thì máy
   * mở két bằng mật khẩu vẫn ký đăng nhập được mà không cần gõ lại 12 từ. Chỉ nằm ở máy
   * này, không đồng bộ. Thiếu = máy chưa mở két bằng 12 từ từ bản có đăng nhập khóa.
   */
  authWrap?: Cipher;
  /**
   * DEK bọc bằng một khóa ngẫu nhiên 32 byte; khóa đó nằm trong kho sinh trắc học của điện thoại
   * (Telegram BiometricManager: Keychain / Keystore), chỉ lấy ra được sau khi quét vân tay / Face ID.
   * Thiếu = máy này chưa bật mở két bằng vân tay / Face ID. Chỉ nằm ở máy này, không đồng bộ.
   */
  bioWrap?: Cipher;
}

function openDb(name = blobDb): Promise<IDBDatabase> {
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const req = indexedDB.open(name, 2);
  req.onupgradeneeded = () => {
    if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
    if (!req.result.objectStoreNames.contains(TRUST_STORE)) req.result.createObjectStore(TRUST_STORE);
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  return promise;
}

async function idbPut(id: string, value: StoredBlob): Promise<void> {
  const db = await openDb();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const tx = db.transaction(DB_STORE, 'readwrite');
  tx.objectStore(DB_STORE).put(value, id);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  await promise;
  db.close();
}

async function idbGet(id: string): Promise<StoredBlob | undefined> {
  const db = await openDb();
  const { promise, resolve, reject } = Promise.withResolvers<StoredBlob | undefined>();
  const tx = db.transaction(DB_STORE, 'readonly');
  const req = tx.objectStore(DB_STORE).get(id);
  req.onsuccess = () => resolve(req.result as StoredBlob | undefined);
  req.onerror = () => reject(req.error);
  const out = await promise;
  db.close();
  return out;
}

async function idbDel(id: string): Promise<void> {
  const db = await openDb();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const tx = db.transaction(DB_STORE, 'readwrite');
  tx.objectStore(DB_STORE).delete(id);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  await promise;
  db.close();
}

async function getDeviceTrust(vaultId: string, dbName = blobDb): Promise<DeviceTrust | undefined> {
  const db = await openDb(dbName);
  const { promise, resolve, reject } = Promise.withResolvers<DeviceTrust | undefined>();
  const tx = db.transaction(TRUST_STORE, 'readonly');
  const req = tx.objectStore(TRUST_STORE).get(vaultId);
  req.onsuccess = () => resolve(req.result as DeviceTrust | undefined);
  req.onerror = () => reject(req.error);
  const out = await promise;
  db.close();
  return out;
}

async function putDeviceTrust(vaultId: string, trust: DeviceTrust, keep = true, dbName = blobDb): Promise<void> {
  // bọc lại mật khẩu (đổi KDF, dời từ két cũ…) không được làm rơi lớp bọc khóa đăng nhập
  // hay lớp bọc vân tay / Face ID (cả 2 bọc DEK / khóa đăng nhập — đổi mật khẩu không đổi DEK)
  if (keep && (!trust.authWrap || !trust.bioWrap)) {
    const prev = await getDeviceTrust(vaultId, dbName);
    if (prev?.authWrap && !trust.authWrap) trust = { ...trust, authWrap: prev.authWrap };
    if (prev?.bioWrap && !trust.bioWrap) trust = { ...trust, bioWrap: prev.bioWrap };
  }
  const db = await openDb(dbName);
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const tx = db.transaction(TRUST_STORE, 'readwrite');
  tx.objectStore(TRUST_STORE).put(trust, vaultId);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  await promise;
  db.close();
}

async function deleteDeviceTrust(vaultId: string): Promise<void> {
  const db = await openDb();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const tx = db.transaction(TRUST_STORE, 'readwrite');
  tx.objectStore(TRUST_STORE).delete(vaultId);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  await promise;
  db.close();
}

/** Máy này đã có sẵn mật khẩu mở két chưa — UI gọi trước khi cho chọn tab "Mật khẩu". */
export async function hasDeviceTrust(vaultId: string): Promise<boolean> {
  return (await getDeviceTrust(vaultId)) !== undefined;
}

/** Ném ra khi máy chưa có DeviceTrust cho két này — mật khẩu không thể mở được, phải dùng seed. */
export class DeviceNotTrustedError extends Error {
  constructor() {
    super(tr('Máy này chưa được kích hoạt bằng seed — mật khẩu không mở được ở đây.', 'This device has not been activated with the 12 words — the password cannot open the vault here.'));
    this.name = 'DeviceNotTrustedError';
  }
}

/* ------------------------------ vault state ----------------------------- */

let dekKey: CryptoKey | null = null; // chỉ nằm trong RAM
/**
 * DEK thô, chỉ tồn tại tạm ngay sau khi mở két bằng seed trên 1 máy CHƯA có
 * DeviceTrust và CŨNG không có wrapPw cũ nào để dời — nghĩa là máy hoàn toàn mới,
 * chưa từng đặt mật khẩu. Chờ UI gọi setDevicePassword(); bị xóa ngay sau khi dùng,
 * khi khóa két, hoặc khi mở két lần khác — không lưu bền, không rời khỏi RAM.
 */
let pendingDekRaw: Uint8Array | null = null;

/** Bí mật đăng nhập (Ed25519) — chỉ trong RAM khi két đang mở, xóa trắng khi khóa. */
let authSecret: Uint8Array | null = null;
const authAad = (vaultId: string) => aadOf('auth', vaultId);

function setAuthSecret(s: Uint8Array | null): void {
  if (authSecret && authSecret !== s) authSecret.fill(0);
  authSecret = s;
}

/** Máy đã có DeviceTrust mà chưa có lớp bọc khóa đăng nhập → thêm (cần két đang mở + khóa trong RAM). */
async function ensureAuthWrap(vaultId: string): Promise<void> {
  if (!authSecret || !dekKey) return;
  try {
    const trust = await getDeviceTrust(vaultId);
    if (!trust || trust.authWrap) return;
    await putDeviceTrust(vaultId, { ...trust, authWrap: await seal(dekKey, authSecret, authAad(vaultId)) });
  } catch {
    /* lần mở két bằng 12 từ sau thử lại — không ảnh hưởng két đang mở */
  }
}

export interface AccountInfo {
  accountId: string;
  fingerprint: string;
}

/** Mã tài khoản server dùng để nhận ra két này. null = két đang khóa, hoặc máy này chưa mở bằng 12 từ lần nào. */
export function accountInfo(): AccountInfo | null {
  if (!authSecret) return null;
  const accountId = accountIdOf(authPublicKey(authSecret));
  return { accountId, fingerprint: accountFingerprint(accountId) };
}

/** Ký thử thách đăng nhập của server. Ném lỗi nếu chưa có khóa đăng nhập trong RAM. */
export function signAuth(purpose: AuthPurpose, audience: string, nonce: string): { pub: string; sig: string } {
  if (!authSecret) throw new Error(tr('Chưa có khóa đăng nhập — mở két bằng 12 từ trên máy này một lần.', 'No sign-in key yet — open the vault with the 12 words on this device once.'));
  return signAuthChallenge(authSecret, purpose, audience, nonce);
}

export function isUnlocked(): boolean {
  return dekKey !== null;
}

/** true = vừa mở bằng seed trên máy chưa từng đặt mật khẩu, cần gọi setDevicePassword() hoặc skipDevicePassword(). */
export function needsDevicePassword(): boolean {
  return pendingDekRaw !== null;
}

/** Đặt mật khẩu cho THIẾT BỊ NÀY sau khi vừa mở két bằng seed trên máy mới. */
export async function setDevicePassword(vaultId: string, password: string): Promise<void> {
  if (!pendingDekRaw) throw new Error(tr('Không có két đang chờ đặt mật khẩu — mở két bằng seed trước.', 'No vault is waiting for a password — open it with the 12 words first.'));
  const saltPw = randomBytes(16);
  const kekP = await kekFromPassword(canonicalPw(password), saltPw);
  await putDeviceTrust(vaultId, {
    salt: toB64(saltPw),
    wrapPw: await gcmEncrypt(kekP, pendingDekRaw),
    pwKdf: KDF_PARAMS,
    createdAt: Date.now(),
    ...(authSecret && dekKey ? { authWrap: await seal(dekKey, authSecret, authAad(vaultId)) } : {}),
  });
  clearPendingDek();
}

/** Bỏ qua việc đặt mật khẩu cho máy này — lần sau vẫn phải mở bằng seed, không sao cả. */
export function skipDevicePassword(): void {
  clearPendingDek();
}

function clearPendingDek(): void {
  pendingDekRaw?.fill(0);
  pendingDekRaw = null;
}

/** Mật khẩu hiện tại / 12 từ đưa ra khi đổi mật khẩu không đúng. */
export class WrongProofError extends Error {
  readonly kind: 'password' | 'seed';
  constructor(kind: 'password' | 'seed') {
    super(
      kind === 'password'
        ? tr('Mật khẩu hiện tại không đúng.', 'The current password is wrong.')
        : tr('12 từ không đúng với két này.', 'These 12 words do not match this vault.')
    );
    this.name = 'WrongProofError';
    this.kind = kind;
  }
}

/**
 * Đổi (hoặc đặt) mật khẩu của MÁY NÀY. Két đang mở thôi chưa đủ: phải chứng minh lại bằng
 * mật khẩu hiện tại của máy này, hoặc bằng 12 từ (quên mật khẩu / máy chưa đặt mật khẩu) —
 * người cầm được máy đang mở két không tự đổi mật khẩu để chiếm máy được.
 * Chỉ bọc lại DEK bằng mật khẩu mới trong DeviceTrust: DEK, dữ liệu, 12 từ và bản trên
 * server không đổi; mật khẩu cũ hết tác dụng ngay; máy khác giữ mật khẩu riêng của chúng.
 */
export async function changeDevicePassword(
  meta: VaultRecord,
  proof: { password: string } | { seed: string },
  newPassword: string
): Promise<void> {
  if (!dekKey) throw new Error(tr('Két đang khóa — mở két trước.', 'The vault is locked — unlock it first.'));
  const kind = 'password' in proof ? 'password' : 'seed';
  let dekRaw: Uint8Array;
  if ('password' in proof) {
    const trust = await getDeviceTrust(meta.vaultId);
    if (!trust) throw new DeviceNotTrustedError();
    try {
      ({ dekRaw } = await unwrapByPassword(proof.password, fromB64(trust.salt), trust.wrapPw, trust.pwKdf));
    } catch {
      throw new WrongProofError(kind);
    }
  } else {
    try {
      dekRaw = await dekFromSeed(meta, proof.seed);
    } catch {
      throw new WrongProofError(kind);
    }
  }
  try {
    // khóa vừa mở ra phải đúng là khóa của két đang mở — không bao giờ bọc nhầm khóa khác
    try {
      await gcmDecrypt(dekKey, await gcmEncrypt(await importDekKey(dekRaw), randomBytes(16)));
    } catch {
      throw new WrongProofError(kind);
    }
    const saltPw = randomBytes(16);
    const kekP = await kekFromPassword(canonicalPw(newPassword), saltPw);
    await putDeviceTrust(meta.vaultId, {
      salt: toB64(saltPw),
      wrapPw: await gcmEncrypt(kekP, dekRaw),
      pwKdf: KDF_PARAMS,
      createdAt: Date.now(),
      ...(authSecret ? { authWrap: await seal(dekKey, authSecret, authAad(meta.vaultId)) } : {}),
    });
    clearPendingDek();
  } finally {
    dekRaw.fill(0);
  }
}

/**
 * "Quên máy này": bỏ mật khẩu của máy này (DeviceTrust: lớp bọc DEK bằng mật khẩu + lớp bọc
 * khóa đăng nhập) rồi khóa két. Dữ liệu két trên máy vẫn còn nguyên (đã mã hóa), bản trên server
 * và máy khác không đổi — nhưng từ giờ mở két trên máy này phải gõ 12 từ (mở xong có thể đặt
 * mật khẩu mới). Két bản cũ còn wrapPw nằm trong record cũng bị bỏ luôn.
 */
export async function forgetThisDevice(vaultId: string): Promise<void> {
  await saveChain.catch(() => {});
  await deleteDeviceTrust(vaultId);
  const d = readDisk();
  if (d?.vaultId === vaultId && (d.wrapPw || d.salt || d.pwKdf)) await stripEmbeddedPasswordWrap();
  lock();
}

export function lock(): void {
  dekKey = null;
  forgetTotpKeys();
  forgetPwnedCache();
  clearPendingDek();
  setAuthSecret(null);
  setIndex(null);
  indexRev = 0;
  switchSpace(false);
}

/* ------------------- chỉ mục két: mã hóa nguyên khối ------------------- */

/** Chỉ mục đã giải mã — chỉ nằm trong RAM, có sau openIndex(), mất khi khóa. */
let indexCache: VaultIndex | null = null;
/** Số phiên bản của chỉ mục đang mở (lần ghi tiếp theo = indexRev + 1). */
let indexRev = 0;
/** Ghi két lần lượt — 2 thao tác cùng lúc không được cấp trùng số phiên bản. */
let saveChain: Promise<void> = Promise.resolve();

/**
 * Thế hệ của chỉ mục trong RAM — tăng mỗi lần indexCache đổi. loadVault() đánh dấu bản
 * trả ra bằng thế hệ lúc đọc; saveVault() nhận lại bản đã cũ (trong lúc mã hóa file lớn,
 * máy khác gộp vào / thao tác khác ghi trước) thì chỉ áp ĐÚNG những gì người gọi đã đổi
 * so với bản nó đọc lên bản mới nhất, thay vì đè mất thay đổi kia.
 */
let indexGen = 0;
const GEN = Symbol('ketkin.indexGen');
/** chỉ mục theo thế hệ — để biết người gọi đã đổi gì (giữ vài chục bản gần nhất) */
const snapshots = new Map<number, VaultIndex>();
const SNAPSHOT_KEEP = 30;

function setIndex(idx: VaultIndex | null): void {
  indexCache = idx;
  indexGen++;
  if (!idx) {
    snapshots.clear();
    return;
  }
  snapshots.set(indexGen, idx);
  for (const g of snapshots.keys()) if (g <= indexGen - SNAPSHOT_KEEP) snapshots.delete(g);
}

function genOf(v: VaultRecord): number | undefined {
  return (v as unknown as Record<symbol, number | undefined>)[GEN];
}

function stampGen(v: VaultRecord): VaultRecord {
  Object.defineProperty(v, GEN, { value: indexGen, enumerable: true, configurable: true, writable: true });
  return v;
}

/* ---- gộp chỉ mục (giữa 2 máy, hoặc thao tác dựa trên bản cũ) ---- */

const GONE_MAX = 5000;
type Entry = VaultFolder | VaultItem;
/** nội dung để so "có đổi không" — bỏ nhãn m */
const sigOf = (x: Entry) => JSON.stringify({ ...x, m: undefined });
const stampOf = (x: Entry) => x.m ?? x.updatedAt ?? x.createdAt ?? 0;

/** Áp dấu xóa, đưa mục/thư mục mồ côi ra gốc, bẻ vòng lặp thư mục, cắt bớt dấu xóa cũ. */
function normalizeIndex(idx: VaultIndex): VaultIndex {
  const goneAt = new Map<string, number>();
  for (const g of idx.gone ?? []) goneAt.set(g.id, Math.max(goneAt.get(g.id) ?? 0, g.at));
  const folders = idx.folders.filter((x) => !goneAt.has(x.id));
  const items = idx.items.filter((x) => !goneAt.has(x.id));
  const byId = new Map(folders.map((x) => [x.id, x]));
  for (const x of folders) if (x.parentId && !byId.has(x.parentId)) x.parentId = null;
  // 2 máy cùng lúc chuyển A vào B và B vào A → vòng lặp: đưa thư mục gặp vòng ra gốc
  for (const x of folders) {
    const seen = new Set<string>([x.id]);
    let p = x.parentId;
    while (p) {
      if (seen.has(p)) {
        x.parentId = null;
        break;
      }
      seen.add(p);
      p = byId.get(p)?.parentId ?? null;
    }
  }
  for (const x of items) if (x.parentId && !byId.has(x.parentId)) x.parentId = null;
  const gone = [...goneAt].map(([id, at]) => ({ id, at })).sort((a, b) => b.at - a.at).slice(0, GONE_MAX);
  return { folders, items, gone };
}

/** Gộp 2 bản (cả 2 đều có thể đã đổi): giữ mọi mục; mục có ở cả 2 thì lấy bản sửa sau. */
function mergeIndex(a: VaultIndex, b: VaultIndex): VaultIndex {
  const pick = <T extends Entry>(xs: T[], ys: T[]): T[] => {
    const out = new Map<string, T>();
    for (const x of xs) out.set(x.id, x);
    for (const y of ys) {
      const x = out.get(y.id);
      if (!x || stampOf(y) > stampOf(x)) out.set(y.id, y);
    }
    return [...out.values()];
  };
  return normalizeIndex(
    structuredClone({
      folders: pick(a.folders, b.folders),
      items: pick(a.items, b.items),
      gone: [...(a.gone ?? []), ...(b.gone ?? [])],
    })
  );
}

/** Người gọi đọc `base`, sửa thành `mine`; trong lúc đó chỉ mục đã thành `cur` → áp phần mình đổi lên `cur`. */
function rebaseIndex(base: VaultIndex, mine: VaultIndex, cur: VaultIndex): VaultIndex {
  const apply = <T extends Entry>(b: T[], m: T[], c: T[]): T[] => {
    const baseById = new Map(b.map((x) => [x.id, x]));
    const mineIds = new Set(m.map((x) => x.id));
    const out = new Map(c.map((x) => [x.id, x]));
    for (const x of m) {
      const was = baseById.get(x.id);
      if (!was || sigOf(was) !== sigOf(x)) out.set(x.id, x);
    }
    for (const x of b) if (!mineIds.has(x.id)) out.delete(x.id);
    return [...out.values()];
  };
  return normalizeIndex(
    structuredClone({
      folders: apply(base.folders, mine.folders, cur.folders),
      items: apply(base.items, mine.items, cur.items),
      gone: [...(cur.gone ?? []), ...(mine.gone ?? [])],
    })
  );
}

/** Đóng nhãn m cho thư mục/mục mới hoặc vừa đổi so với `prev`. */
function stampChanges(next: VaultIndex, prev: VaultIndex | null): void {
  const now = Date.now();
  const before = new Map<string, string>();
  for (const x of [...(prev?.folders ?? []), ...(prev?.items ?? [])]) before.set(x.id, sigOf(x));
  for (const x of [...next.folders, ...next.items]) {
    if (before.get(x.id) !== sigOf(x)) x.m = now;
  }
}

/** Ghi dấu xóa vào bản đang sửa (gọi trước saveVault). */
function markGone(meta: VaultRecord, ids: string[]): void {
  const at = Date.now();
  meta.gone = [...(meta.gone ?? []), ...ids.map((id) => ({ id, at }))];
}

/** id mọi blob mà chỉ mục đang trỏ tới (file, thumbnail, bản cũ giữ 24h). */
function blobIdsOf(idx: VaultIndex | null): Set<string> {
  const out = new Set<string>();
  for (const it of idx?.items ?? []) {
    if (it.type !== 'file') continue;
    out.add(it.blobId ?? it.id);
    if (it.thumb) out.add(it.thumb.blobId);
    if (it.prev) {
      out.add(it.prev.blobId);
      out.add(it.prev.thumbId ?? `${it.prev.blobId}.t`);
    }
  }
  return out;
}

/**
 * Mốc phiên bản cao nhất MÁY NÀY từng thấy cho két (lưu riêng trên máy, không đồng bộ).
 * Server (hay ai sửa được dữ liệu lưu) trả về 1 bản két cũ hơn — dù là bản thật, giải
 * mã được — thì rev của nó thấp hơn mốc này → bị phát hiện.
 */
const seenRevKey = (vaultId: string) => `ketkin.rev.${vaultId}`;

function seenRev(vaultId: string): number {
  const n = Number(localStorage.getItem(seenRevKey(vaultId)));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function bumpSeenRev(vaultId: string, rev: number): void {
  if (rev > seenRev(vaultId)) localStorage.setItem(seenRevKey(vaultId), String(rev));
}

/** Bản két nhận được cũ hơn bản máy này đã thấy — có thể bị lùi về bản cũ (mất mục mới thêm). */
export class VaultRollbackError extends Error {
  got: number;
  seen: number;
  constructor(got: number, seen: number) {
    super(
      tr(
        `Két đang ở phiên bản ${got}, máy này đã thấy phiên bản ${seen}.`,
        `The vault is at version ${got}, but this device has already seen version ${seen}.`
      )
    );
    this.name = 'VaultRollbackError';
    this.got = got;
    this.seen = seen;
  }
}

/** Mở khóa được (đúng mật khẩu/seed) nhưng chỉ mục két không qua kiểm tra toàn vẹn. */
export class VaultTamperedError extends Error {
  constructor() {
    super(tr('Chỉ mục két đã bị sửa hoặc hỏng — không giải mã được.', 'The vault index was tampered with or is damaged — it cannot be decrypted.'));
    this.name = 'VaultTamperedError';
  }
}

type DiskVault = StoredVault | (VaultRecord & { index?: undefined; rev?: undefined });

function readDisk(): DiskVault | null {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as DiskVault) : null;
  } catch {
    return null;
  }
}

function headerOf(d: DiskVault): Omit<VaultRecord, 'folders' | 'items'> {
  const h = { ...d } as Partial<StoredVault & VaultRecord>;
  delete h.index;
  delete h.rev;
  delete h.folders;
  delete h.items;
  delete h.gone;
  return h as Omit<VaultRecord, 'folders' | 'items'>;
}

function legacyIndexOf(d: VaultRecord): VaultIndex {
  return {
    folders: Array.isArray(d.folders) ? d.folders : [],
    items: (d.items ?? []).map((i) => ({ ...i, parentId: i.parentId ?? null })),
  };
}

/**
 * Két ở dạng dùng được trong app. Két đã khóa (hoặc chưa openIndex) thì folders/items
 * rỗng — phần đầu (vaultId, lớp bọc seed) vẫn có để mở két.
 */
export function loadVault(): VaultRecord | null {
  const d = readDisk();
  if (!d) return null;
  if (!d.index) {
    // két định dạng cũ: chỉ mục còn dạng rõ trên đĩa, openIndex() sẽ mã hóa lại
    return { ...headerOf(d), ...legacyIndexOf(d as VaultRecord) };
  }
  const idx = indexCache ? structuredClone(indexCache) : { folders: [], items: [] };
  return stampGen({ ...headerOf(d), ...idx });
}

/** Ghi két. Có chỉ mục đang mở thì mã hóa lại nguyên khối với số phiên bản mới. */
export function saveVault(v: VaultRecord): Promise<void> {
  const run = saveChain.then(() => writeVault(v));
  saveChain = run.catch(() => undefined);
  return run;
}

async function writeVault(v: VaultRecord, opts: { stamp?: boolean } = {}): Promise<void> {
  const { folders, items, gone, ...header } = v;
  const disk = readDisk();
  if (!indexCache || !dekKey) {
    // chưa mở chỉ mục (đang trong lúc mở két / nâng cấp lớp bọc): chỉ đổi phần đầu
    if (disk?.index) {
      const out: StoredVault = { ...header, schema: disk.schema, index: disk.index, rev: disk.rev };
      localStorage.setItem(storageKey, JSON.stringify(out));
    } else {
      localStorage.setItem(storageKey, JSON.stringify(v));
    }
    return;
  }
  let next: VaultIndex = structuredClone({ folders, items, gone: gone ?? [] });
  const g = genOf(v);
  if (g !== undefined && g !== indexGen) {
    // người gọi sửa trên bản đã cũ → chỉ áp phần nó đổi lên bản mới nhất
    const base = snapshots.get(g);
    next = base ? rebaseIndex(base, next, indexCache) : mergeIndex(indexCache, next);
  }
  if (opts.stamp !== false) stampChanges(next, indexCache);
  next = normalizeIndex(next);
  const rev = indexRev + 1;
  const index = await seal(dekKey, padJson(JSON.stringify(next)), indexAad(v.vaultId, rev));
  const out: StoredVault = { ...header, schema: Math.max(header.schema ?? 0, 5), index, rev };
  localStorage.setItem(storageKey, JSON.stringify(out));
  setIndex(next);
  indexRev = rev;
  bumpSeenRev(v.vaultId, rev);
  // người gọi giữ đúng bản vừa ghi (có cả phần gộp vào) để dùng tiếp / hiện lên
  const view = structuredClone(next);
  v.folders = view.folders;
  v.items = view.items;
  v.gone = view.gone;
  stampGen(v);
  onSaved?.();
}

/**
 * Gọi ngay sau unlockWithPassword/unlockWithSeed: giải mã chỉ mục và kiểm tra
 *  - toàn vẹn: GCM + AAD(vaultId, rev) — sửa/xóa/thêm mục, đổi rev → VaultTamperedError
 *  - rollback: rev nhỏ hơn mốc máy này đã thấy → VaultRollbackError (DEK vẫn giữ để
 *    người dùng chọn: mở bản này với acceptRollback, hoặc khóa lại)
 * Két định dạng cũ (chỉ mục dạng rõ) được mã hóa nguyên khối ngay tại đây.
 */
export async function openIndex(opts: { acceptRollback?: boolean } = {}): Promise<void> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const d = readDisk();
  if (!d) throw new Error(tr('chưa có két', 'no vault yet'));
  const seen = seenRev(d.vaultId);

  if (!d.index) {
    // máy này từng thấy bản mã hóa nguyên khối mà giờ lại là dạng cũ → bị hạ cấp
    if (seen > 0 && !opts.acceptRollback) throw new VaultRollbackError(0, seen);
    setIndex(legacyIndexOf(d as VaultRecord));
    indexRev = seen;
    await saveVault({ ...headerOf(d), ...structuredClone(indexCache!) });
    return;
  }

  if (!Number.isSafeInteger(d.rev) || d.rev < 1) throw new VaultTamperedError();
  let idx: VaultIndex;
  try {
    // luôn giải mã CÓ AAD (không tin cờ `a` trên đĩa)
    const pt = await gcmDecryptRaw(dekKey, d.index.ct, d.index.iv, indexAad(d.vaultId, d.rev));
    idx = JSON.parse(dec.decode(pt)) as VaultIndex;
    if (!Array.isArray(idx.folders) || !Array.isArray(idx.items)) throw new Error('index');
  } catch {
    throw new VaultTamperedError();
  }
  if (d.rev < seen && !opts.acceptRollback) throw new VaultRollbackError(d.rev, seen);

  setIndex(idx);
  indexRev = Math.max(d.rev, seen);
  if (d.rev < seen) {
    // người dùng chấp nhận bản cũ → ghi lại với số phiên bản mới để lần sau không báo nữa
    await saveVault({ ...headerOf(d), ...structuredClone(idx) });
  } else {
    bumpSeenRev(d.vaultId, d.rev);
  }
}

/* ------------------------------ đồng bộ ------------------------------ */
/*
 * lib/sync.ts lo mạng; ở đây chỉ có phần cần DEK / chỉ mục. Server chỉ nhận đúng bản
 * két trên đĩa (localSyncRecord) và blob đã mã hóa — không bao giờ có DEK, mật khẩu, 12 từ.
 */

/** Gọi sau mỗi lần ghi chỉ mục (lib/sync.ts đặt để biết cần đẩy lên). */
let onSaved: (() => void) | null = null;
export function setOnSaved(fn: (() => void) | null): void {
  onSaved = fn;
}

/** rev của bản két mà máy này biết chắc đang nằm trên server (0 = chưa đồng bộ lần nào). */
const syncedRevKey = (vaultId: string) => `ketkin.sync.rev.${vaultId}`;
export function syncedRev(vaultId: string): number {
  const n = Number(localStorage.getItem(syncedRevKey(vaultId)));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
export function setSyncedRev(vaultId: string, rev: number): void {
  localStorage.setItem(syncedRevKey(vaultId), String(rev));
}

/** Két trên server thuộc két khác (vaultId khác) — không gộp. */
export class VaultMismatchError extends Error {
  constructor() {
    super(tr('Két trên server không phải két này.', 'The vault on the server is not this vault.'));
    this.name = 'VaultMismatchError';
  }
}

/** Bỏ các field mật khẩu cũ (nếu két rất cũ còn sót) — lớp bọc mật khẩu KHÔNG bao giờ lên server. */
function forServer(d: StoredVault): StoredVault {
  const out = { ...d } as StoredVault & Partial<VaultRecord>;
  delete out.salt;
  delete out.wrapPw;
  delete out.pwKdf;
  delete out.folders;
  delete out.items;
  delete out.gone;
  return out;
}

/** Bản két gửi lên server: đúng bản trên đĩa (chỉ mục đã mã hóa nguyên khối). null = chưa có / dạng cũ. */
export function localSyncRecord(): StoredVault | null {
  const d = readDisk();
  if (!d?.index || !Number.isSafeInteger(d.rev)) return null;
  return forServer(d as StoredVault);
}

function asStoredVault(x: unknown): StoredVault {
  const r = x as Partial<StoredVault> | null;
  if (
    !r ||
    typeof r !== 'object' ||
    typeof r.vaultId !== 'string' ||
    !r.wrapSeed ||
    typeof r.wrapSeed !== 'object' ||
    !r.index ||
    typeof r.index !== 'object' ||
    typeof r.index.ct !== 'string' ||
    typeof r.index.iv !== 'string' ||
    !Number.isSafeInteger(r.rev) ||
    (r.rev as number) < 1
  ) {
    throw new VaultTamperedError();
  }
  return r as StoredVault;
}

/** Máy mới (chưa có két): lấy két từ server về đĩa, sau đó mở bằng 12 từ như thường. */
export function importRemoteVault(remote: unknown): VaultRecord {
  if (readDisk()) throw new Error(tr('máy này đã có két', 'this device already has a vault'));
  const r = forServer(asStoredVault(remote));
  localStorage.setItem(storageKey, JSON.stringify(r));
  setSyncedRev(r.vaultId, r.rev);
  return loadVault()!;
}

/** id blob chỉ mục đang trỏ tới — để tải lên / dọn rác trên server. */
export function referencedBlobIds(): string[] {
  return [...blobIdsOf(indexCache)];
}

/** Ciphertext blob trên máy (để tải lên). */
export function readLocalBlob(id: string): Promise<StoredBlob | undefined> {
  return idbGet(id);
}

/** Nguồn blob từ server: máy này chưa có file (thêm từ máy khác) thì tải về khi mở. */
let remoteBlobSource: ((id: string) => Promise<StoredBlob | undefined>) | null = null;
export function setRemoteBlobSource(fn: ((id: string) => Promise<StoredBlob | undefined>) | null): void {
  remoteBlobSource = fn;
}

/** Đọc blob: có trên máy thì dùng, chưa có thì tải từ server (đã mã hóa) rồi cất lại trên máy. */
async function getBlob(id: string): Promise<StoredBlob | undefined> {
  const local = await idbGet(id);
  if (local || !remoteBlobSource) return local;
  const remote = await remoteBlobSource(id);
  if (remote) await idbPut(id, remote);
  return remote;
}

/**
 * Gộp bản két từ server vào máy này (cần két đang mở). Kiểm tra: cùng vaultId, chỉ mục
 * giải mã được với AAD(vaultId, rev) — server sửa/ghép bậy là VaultTamperedError.
 *  - máy này không có thay đổi chưa đẩy và bản server mới hơn → lấy đúng bản server
 *  - còn lại → gộp 2 bản trên máy (không mất mục nào; dấu xóa được tôn trọng) rồi ghi rev mới
 * Phần đầu két (lớp bọc seed) luôn giữ bản của máy này.
 */
export function integrateRemote(remote: unknown): Promise<'adopted' | 'merged'> {
  const run = saveChain.then(async () => {
    if (!dekKey || !indexCache) throw new Error(tr('két đang khóa', 'the vault is locked'));
    const r = asStoredVault(remote);
    const d = readDisk();
    if (!d?.index) throw new Error(tr('chưa có két', 'no vault yet'));
    if (r.vaultId !== d.vaultId) throw new VaultMismatchError();
    let theirs: VaultIndex;
    try {
      const pt = await gcmDecryptRaw(dekKey, r.index.ct, r.index.iv, indexAad(r.vaultId, r.rev));
      theirs = JSON.parse(dec.decode(pt)) as VaultIndex;
      if (!Array.isArray(theirs.folders) || !Array.isArray(theirs.items)) throw new Error('index');
    } catch {
      throw new VaultTamperedError();
    }
    const before = blobIdsOf(indexCache);
    const localDirty = d.rev !== syncedRev(d.vaultId);
    let result: 'adopted' | 'merged';
    if (!localDirty && r.rev > indexRev) {
      const out: StoredVault = { ...forServer(d as StoredVault), index: r.index, rev: r.rev };
      localStorage.setItem(storageKey, JSON.stringify(out));
      setIndex(normalizeIndex(theirs));
      indexRev = r.rev;
      bumpSeenRev(d.vaultId, r.rev);
      setSyncedRev(d.vaultId, r.rev);
      result = 'adopted';
    } else {
      const merged = mergeIndex(indexCache, theirs);
      indexRev = Math.max(indexRev, r.rev);
      await writeVault({ ...headerOf(d), ...merged }, { stamp: false });
      result = 'merged';
    }
    // file đã xóa ở máy khác: bỏ luôn ciphertext trên máy này (chỉ những blob vừa hết được trỏ tới)
    const after = blobIdsOf(indexCache);
    for (const id of before) if (!after.has(id)) await idbDel(id).catch(() => undefined);
    return result;
  });
  saveChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Đúng những gì "server" nhìn thấy — không có plaintext, không có khóa. */
export function serverView(): string {
  const d = readDisk();
  if (!d) return '{}';
  const acct = accountInfo();
  const vault = {
    account_id: acct
      ? `${acct.accountId} ${tr('(= SHA-256 của khóa công khai sinh từ 12 từ — không phải ID Telegram)', '(= SHA-256 of the public key derived from the 12 words — not a Telegram ID)')}`
      : tr('(mở két bằng 12 từ trên máy này một lần để tính)', '(open the vault with the 12 words on this device once to compute it)'),
    vault_id: d.vaultId,
    seed_kdf: d.seedKdf
      ? `${d.seedKdf.algo} (t=${d.seedKdf.t}, m=${d.seedKdf.m}KB, p=${d.seedKdf.p})`
      : tr('legacy SHA-256 không salt — chưa nâng cấp, lần mở két tiếp theo bằng seed sẽ tự nâng', 'legacy unsalted SHA-256 — not upgraded yet; the next unlock with the 12 words upgrades it'),
    salt_seed_b64: d.saltSeed ?? null,
    wrap_seed: d.wrapSeed,
    wrap_pw: tr('KHÔNG CÓ Ở ĐÂY — sống riêng trong DeviceTrust của từng máy, không đồng bộ', 'NOT HERE — kept separately in each device’s DeviceTrust, never synced'),
    ...(d.wrapPw ? { legacy_wrap_pw_chua_don: tr('(két cũ còn sót, sẽ tự dời khi mở bằng mật khẩu/seed)', '(left over from an old vault; moved automatically on the next unlock)') } : {}),
  };
  const knows = {
    folder_names: null,
    folder_tree: null,
    item_types: null,
    item_count: tr('chỉ ước lượng thô qua kích thước chỉ mục (đã đệm)', 'only a rough guess from the (padded) index size'),
    timestamps: null,
    file_names: null,
    exact_file_sizes: null,
    file_content: null,
    file_keys: null,
    thumbnails: null,
    password: null,
    seed: null,
    dek: null,
    plaintext: null,
  };

  if (!d.index) {
    // két định dạng cũ — chỉ mục còn dạng rõ cho tới lần mở két tiếp theo
    const v = d as VaultRecord;
    return JSON.stringify(
      {
        vault,
        index: tr('DẠNG CŨ — cây thư mục, loại mục, thời gian còn lộ; mở két 1 lần để mã hóa nguyên khối', 'OLD FORMAT — folder tree, item types and times still visible; open the vault once to encrypt it as one block'),
        folders: (v.folders ?? []).map((f) => ({ id: f.id, parent_id: f.parentId })),
        items: (v.items ?? []).map((i) => ({
          id: i.id,
          type: i.type,
          parent_id: i.parentId,
          ...(i.type === 'file' ? { size_visible: i.size, blob_id: i.blobId ?? i.id } : {}),
          created_at: new Date(i.createdAt).toISOString(),
        })),
      },
      null,
      2
    );
  }

  // server lưu các blob nên luôn thấy id + kích thước của chúng; danh sách dựng từ
  // chỉ mục đang mở (khóa két thì không liệt kê được ở đây, nhưng server vẫn thấy)
  const blobs: { id: string; bytes: number }[] = [];
  for (const it of indexCache?.items ?? []) {
    if (it.type !== 'file') continue;
    blobs.push({ id: it.blobId ?? it.id, bytes: it.stored ?? it.size ?? 0 });
    if (it.thumb) blobs.push({ id: it.thumb.blobId, bytes: it.thumb.stored ?? it.thumb.size });
    if (it.prev) blobs.push({ id: it.prev.blobId, bytes: it.prev.size });
  }
  blobs.sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify(
    {
      vault,
      index: {
        enc: d.index.ct.slice(0, 40) + '…',
        iv: d.index.iv,
        bytes: Math.floor((d.index.ct.length * 3) / 4),
        rev: d.rev,
        note: tr('thư mục + mục + loại + thời gian + kích thước thật nằm hết trong khối này; rev nằm trong AAD', 'folders + items + types + times + real sizes all live inside this block; rev is in the AAD'),
      },
      blobs: indexCache
        ? blobs
        : tr('(khóa két nên trang này không liệt kê — server vẫn thấy: id ngẫu nhiên + kích thước đã đệm)', '(vault locked, so this page cannot list them — the server still sees random ids + padded sizes)'),
      server_still_sees: [
        tr('khóa công khai đăng nhập (sinh từ 12 từ) — không biết đó là ai trên Telegram', 'the public sign-in key (derived from the 12 words) — not who it is on Telegram'),
        tr('vault_id và phần đầu để mở két (lớp bọc seed)', 'vault_id and the unlock header (the 12-word wrap)'),
        tr('rev = số lần ghi két', 'rev = number of vault writes'),
        tr('kích thước chỉ mục và từng blob — đã làm tròn (Padmé), không phải số byte thật', 'size of the index and each blob — rounded up (Padmé), not the real byte count'),
        tr('số blob và thời điểm tải lên / ghi két', 'number of blobs and upload / write times'),
      ],
      server_knows: knows,
    },
    null,
    2
  );
}

/* ------------------------------- actions ------------------------------- */

export async function createVault(password: string, seed: string): Promise<VaultRecord> {
  const dek = randomBytes(32);
  const saltPw = randomBytes(16);
  const saltSeed = randomBytes(16);

  // DEK không extractable: chỉ dùng để encrypt/decrypt qua CryptoKey, không export raw
  // được ra ngoài — kể cả nếu trang bị XSS, không lấy nguyên DEK ra khỏi WebCrypto.
  const key = await importDekKey(dek);

  const kekP = await kekFromPassword(canonicalPw(password), saltPw);
  const kekS = await kekFromSeed(seed, saltSeed);

  const vaultId = newId();
  const auth = await deriveAuthSecret(seed);

  const record: VaultRecord = {
    schema: 5,
    vaultId,
    saltSeed: toB64(saltSeed),
    wrapSeed: await gcmEncrypt(kekS, dek),
    seedKdf: KDF_PARAMS,
    createdAt: Date.now(),
    folders: [],
    items: [],
  };

  // wrapPw CHỈ nằm ở máy đang tạo két này — không ghi vào record đồng bộ.
  await putDeviceTrust(vaultId, {
    salt: toB64(saltPw),
    wrapPw: await gcmEncrypt(kekP, dek),
    pwKdf: KDF_PARAMS,
    createdAt: Date.now(),
    authWrap: await seal(key, auth, authAad(vaultId)),
  });

  dekKey = key;
  setAuthSecret(auth);
  setIndex({ folders: [], items: [], gone: [] });
  indexRev = 0;
  await saveVault(record);
  return record;
}

/** Chỉ dùng để import DEK — non-extractable, không bao giờ export raw ra được. */
async function importDekKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as unknown as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

async function unwrapDekRaw(kek: CryptoKey, wrapped: Cipher): Promise<Uint8Array> {
  return gcmDecrypt(kek, wrapped);
}

/**
 * Mở két bằng mật khẩu phải tốn CÙNG một khoảng thời gian dù mật khẩu mở két chính, mở két còn
 * lại hay sai: app thử két chính trước rồi mới thử két còn lại, nên nếu không bù thì mật khẩu két
 * còn lại (và mật khẩu sai) chạy KDF gấp đôi — người đứng cạnh nhìn thời gian là đoán được đang
 * mở két nào. Đếm số lần chạy KDF của một lần thử, rồi chạy thêm phép tính giả cho đủ
 * 2 × số dạng Unicode của mật khẩu (= trường hợp tốn nhất: sai ở cả 2 két).
 */
let kdfRuns = 0;
export function beginPasswordAttempt(): void {
  kdfRuns = 0;
}
export async function padPasswordAttempt(password: string): Promise<void> {
  const target = 2 * passwordForms(password).length;
  const salt = randomBytes(16);
  while (kdfRuns < target) {
    kdfRuns++;
    await kekFromPassword(canonicalPw(password), salt).catch(() => undefined);
  }
}

/**
 * Mở lớp bọc DEK bằng mật khẩu, thử lần lượt các dạng Unicode của mật khẩu.
 * `canonical` = false nghĩa là lớp bọc đang dẫn từ dạng cũ (NFD/thô) → nên bọc lại bằng NFC.
 */
async function unwrapByPassword(
  password: string,
  salt: Uint8Array,
  wrap: Cipher,
  kdf: KdfParams | undefined
): Promise<{ dekRaw: Uint8Array; canonical: boolean }> {
  let lastErr: unknown = new Error(tr('sai mật khẩu', 'wrong password'));
  for (const form of passwordForms(password)) {
    kdfRuns++;
    try {
      // không có pwKdf = lớp bọc PBKDF2 cũ; có thì sinh khóa theo ĐÚNG tham số đã ghi
      const kek = kdf ? await kekFromPassword(form, salt, kdf) : await legacyKekFromPassword(form, salt);
      return { dekRaw: await unwrapDekRaw(kek, wrap), canonical: form === canonicalPw(password) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** Kiểm tra mật khẩu mở két (dùng cho các thao tác nhạy cảm: xuất, xóa). */
export async function verifyPassword(meta: VaultRecord, password: string): Promise<boolean> {
  try {
    const trust = await getDeviceTrust(meta.vaultId);
    if (trust) {
      await unwrapByPassword(password, fromB64(trust.salt), trust.wrapPw, trust.pwKdf);
      return true;
    }
    if (meta.wrapPw && meta.salt) {
      await unwrapByPassword(password, fromB64(meta.salt), meta.wrapPw, meta.pwKdf);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Mật khẩu CHỈ mở được két trên máy đã có DeviceTrust (xem putDeviceTrust) — đây là
 * chủ đích, không phải thiếu sót: wrapPw không nằm trên server/đồng bộ nên kẻ tấn
 * công có DB + biết mật khẩu vẫn không mở được két từ máy khác, phải có seed.
 *
 * Két tạo trước bản này (schema < 4) còn giữ wrapPw ngay trong VaultRecord — vẫn mở
 * được bằng đúng thuật toán đã mã hóa nó (PBKDF2 cũ hoặc Argon2id chưa dời), mở
 * xong tự dời sang DeviceTrust của máy này (và nâng PBKDF2→Argon2id nếu cần) —
 * người dùng không phải làm gì, mật khẩu/seed không đổi.
 */
export async function unlockWithPassword(meta: VaultRecord, password: string): Promise<void> {
  const trust = await getDeviceTrust(meta.vaultId);

  if (trust) {
    const isLegacy = !trust.pwKdf;
    const { dekRaw, canonical } = await unwrapByPassword(password, fromB64(trust.salt), trust.wrapPw, trust.pwKdf);
    dekKey = await importDekKey(dekRaw);
    setAuthSecret(null);
    if (trust.authWrap) {
      try {
        setAuthSecret(await open(dekKey, trust.authWrap, authAad(meta.vaultId)));
      } catch {
        /* lớp bọc hỏng: két vẫn mở được, chỉ là phải mở bằng 12 từ để đăng nhập server */
      }
    }
    if (isLegacy || !canonical) await migrateDeviceTrustKdf(meta.vaultId, dekRaw, password);
    return;
  }

  if (meta.wrapPw && meta.salt) {
    const { dekRaw } = await unwrapByPassword(password, fromB64(meta.salt), meta.wrapPw, meta.pwKdf);
    dekKey = await importDekKey(dekRaw);
    setAuthSecret(null); // két bản cũ: chưa có khóa đăng nhập cho tới lần mở bằng 12 từ
    await relocatePasswordWrapToDevice(meta.vaultId, dekRaw, password);
    return;
  }

  throw new DeviceNotTrustedError();
}

/* ------------- mở két bằng vân tay / Face ID (Telegram BiometricManager) ------------- */

const bioAad = (vaultId: string) => aadOf('bio', vaultId);

/** Máy này đã bật mở két bằng vân tay / Face ID chưa (phía két; còn cần khóa trong kho của Telegram). */
export async function hasBiometricUnlock(vaultId: string): Promise<boolean> {
  return !!(await getDeviceTrust(vaultId))?.bioWrap;
}

/**
 * Bật mở két bằng vân tay / Face ID cho MÁY NÀY. Cần mật khẩu của máy này (vừa là bằng chứng, vừa
 * để lấy lại DEK thô — két đang mở chỉ giữ DEK dạng không xuất ra được). Tạo khóa ngẫu nhiên, bọc DEK
 * bằng nó, đưa khóa cho `saveToken` cất vào kho sinh trắc học của máy; cất không được thì không bật.
 */
export async function enableBiometricUnlock(
  meta: VaultRecord,
  password: string,
  saveToken: (token: string) => Promise<boolean>
): Promise<void> {
  if (!dekKey) throw new Error(tr('Két đang khóa — mở két trước.', 'The vault is locked — unlock it first.'));
  const trust = await getDeviceTrust(meta.vaultId);
  if (!trust) throw new DeviceNotTrustedError();
  let dekRaw: Uint8Array;
  try {
    ({ dekRaw } = await unwrapByPassword(password, fromB64(trust.salt), trust.wrapPw, trust.pwKdf));
  } catch {
    throw new WrongProofError('password');
  }
  const k = randomBytes(32);
  try {
    // khóa vừa mở ra phải đúng là khóa của két đang mở
    try {
      await gcmDecrypt(dekKey, await gcmEncrypt(await importDekKey(dekRaw), randomBytes(16)));
    } catch {
      throw new WrongProofError('password');
    }
    const bioWrap = await seal(await importDekKey(k), dekRaw, bioAad(meta.vaultId));
    if (!(await saveToken(toB64(k))))
      throw new Error(tr('Điện thoại chưa cất được khóa vân tay / Face ID. Thử lại.', 'The phone could not store the biometric key. Try again.'));
    const now = await getDeviceTrust(meta.vaultId);
    if (!now) throw new DeviceNotTrustedError();
    await putDeviceTrust(meta.vaultId, { ...now, bioWrap });
    // Telegram chỉ giữ 1 khóa cho bot → vân tay mở đúng 1 két: két kia bỏ lớp bọc cũ (đã vô dụng)
    const other = otherSpace();
    if (other) {
      const t = await getDeviceTrust(other.id, other.db).catch(() => undefined);
      if (t?.bioWrap) {
        const rest = { ...t };
        delete rest.bioWrap;
        await putDeviceTrust(other.id, rest, false, other.db);
      }
    }
  } finally {
    dekRaw.fill(0);
    k.fill(0);
  }
}

/** Tắt mở két bằng vân tay / Face ID trên máy này (khóa trong kho của Telegram: UI tự xóa). */
export async function disableBiometricUnlock(vaultId: string): Promise<void> {
  const trust = await getDeviceTrust(vaultId);
  if (!trust?.bioWrap) return;
  const rest = { ...trust };
  delete rest.bioWrap;
  await putDeviceTrust(vaultId, rest, false);
}

/**
 * Đang ở két chính: chuyển vân tay / Face ID sang mở KÉT PHỤ (cần mật khẩu két phụ). Dùng khi đã bật
 * vân tay cho két chính rồi mới tạo két phụ — bị ép quét thì ra két phụ. Két chính bỏ lớp bọc vân tay.
 */
export async function enableDecoyBiometric(password: string, saveToken: (token: string) => Promise<boolean>): Promise<void> {
  if (isDecoy()) throw new Error(tr('Đang mở két phụ.', 'The second vault is open.'));
  const id = vaultIdIn(DECOY_KEY);
  const trust = id ? await getDeviceTrust(id, DECOY_DB) : undefined;
  if (!id || !trust) throw new DeviceNotTrustedError();
  let dekRaw: Uint8Array;
  try {
    ({ dekRaw } = await unwrapByPassword(password, fromB64(trust.salt), trust.wrapPw, trust.pwKdf));
  } catch {
    throw new WrongProofError('password');
  }
  const k = randomBytes(32);
  try {
    const bioWrap = await seal(await importDekKey(k), dekRaw, bioAad(id));
    if (!(await saveToken(toB64(k))))
      throw new Error(tr('Điện thoại chưa cất được khóa vân tay / Face ID. Thử lại.', 'The phone could not store the biometric key. Try again.'));
    await putDeviceTrust(id, { ...trust, bioWrap }, false, DECOY_DB);
    const mainId = vaultIdIn(STORAGE_KEY);
    const main = mainId ? await getDeviceTrust(mainId, DB_NAME).catch(() => undefined) : undefined;
    if (mainId && main?.bioWrap) {
      const rest = { ...main };
      delete rest.bioWrap;
      await putDeviceTrust(mainId, rest, false, DB_NAME);
    }
  } finally {
    dekRaw.fill(0);
    k.fill(0);
  }
}

/** Đang ở két chính: vân tay / Face ID có đang mở két phụ không. */
export async function decoyHasBiometric(): Promise<boolean> {
  if (isDecoy()) return false;
  const id = vaultIdIn(DECOY_KEY);
  return !!(id && (await getDeviceTrust(id, DECOY_DB).catch(() => undefined))?.bioWrap);
}

/** Đang ở két chính: tắt vân tay / Face ID của két phụ (khóa trong kho của Telegram: UI tự xóa). */
export async function disableDecoyBiometric(): Promise<void> {
  if (isDecoy()) return;
  const id = vaultIdIn(DECOY_KEY);
  const trust = id ? await getDeviceTrust(id, DECOY_DB) : undefined;
  if (!id || !trust?.bioWrap) return;
  const rest = { ...trust };
  delete rest.bioWrap;
  await putDeviceTrust(id, rest, false, DECOY_DB);
}

/** Két chính hoặc két phụ của máy này đã bật vân tay / Face ID (màn mở két hiện nút). */
export async function anyBiometricUnlock(): Promise<boolean> {
  for (const [key, db] of [
    [STORAGE_KEY, DB_NAME],
    [DECOY_KEY, DECOY_DB],
  ] as const) {
    const id = vaultIdIn(key);
    if (id && (await getDeviceTrust(id, db).catch(() => undefined))?.bioWrap) return true;
  }
  return false;
}

/**
 * Mở két bằng khóa Telegram trả về sau khi quét vân tay / Face ID. Khóa đó thuộc két chính hoặc két
 * phụ (bật ở két nào thì mở két đó): thử két chính trước, không được thì két phụ. Ném lỗi = không két nào.
 */
export async function unlockWithBiometric(meta: VaultRecord, token: string): Promise<void> {
  try {
    await unlockSpaceWithBiometric(meta, token);
    return;
  } catch (e) {
    if (!hasDecoy()) throw e;
  }
  switchSpace(true);
  try {
    const decoy = loadVault();
    if (!decoy) throw new DeviceNotTrustedError();
    await unlockSpaceWithBiometric(decoy, token);
  } catch (e) {
    lock();
    throw e;
  }
}

async function unlockSpaceWithBiometric(meta: VaultRecord, token: string): Promise<void> {
  const trust = await getDeviceTrust(meta.vaultId);
  if (!trust?.bioWrap) throw new DeviceNotTrustedError();
  const k = fromB64(token);
  let dekRaw: Uint8Array;
  try {
    dekRaw = await open(await importDekKey(k), trust.bioWrap, bioAad(meta.vaultId));
  } finally {
    k.fill(0);
  }
  try {
    dekKey = await importDekKey(dekRaw);
  } finally {
    dekRaw.fill(0);
  }
  clearPendingDek();
  setAuthSecret(null);
  if (trust.authWrap) {
    try {
      setAuthSecret(await open(dekKey, trust.authWrap, authAad(meta.vaultId)));
    } catch {
      /* như mở bằng mật khẩu: két vẫn mở, đăng nhập server cần 12 từ */
    }
  }
}

/** Mở lớp bọc DEK bằng 12 từ (đúng thuật toán đã bọc: Argon2id + salt, hoặc bản cũ). */
async function dekFromSeed(meta: VaultRecord, seed: string): Promise<Uint8Array> {
  const kek =
    !meta.seedKdf || !meta.saltSeed
      ? await legacyKekFromSeed(seed)
      : await kekFromSeed(seed, fromB64(meta.saltSeed), meta.seedKdf);
  return unwrapDekRaw(kek, meta.wrapSeed);
}

/**
 * opts.resetPassword = "quên mật khẩu": máy đã có mật khẩu vẫn giữ DEK thô tạm trong RAM
 * như máy mới, để UI hỏi đặt mật khẩu mới (setDevicePassword) — 12 từ vừa gõ là bằng chứng.
 */
export async function unlockWithSeed(
  meta: VaultRecord,
  seed: string,
  opts: { resetPassword?: boolean } = {}
): Promise<void> {
  const isLegacySeed = !meta.seedKdf || !meta.saltSeed;
  const dekRaw = await dekFromSeed(meta, seed);
  dekKey = await importDekKey(dekRaw);
  clearPendingDek();
  setAuthSecret(await deriveAuthSecret(seed));

  if (isLegacySeed) await migrateSeedKdf(dekRaw, seed);

  if (await hasDeviceTrust(meta.vaultId)) {
    await ensureAuthWrap(meta.vaultId);
    if (opts.resetPassword) pendingDekRaw = dekRaw;
    else dekRaw.fill(0);
    return;
  }

  if (meta.wrapPw && meta.salt) {
    // Két cũ còn wrapPw kẹt trong VaultRecord — dời sang local-only ĐÚNG NGUYÊN
    // thuật toán cũ (không re-derive vì không có mật khẩu ở đây để làm điều đó).
    // Lần người dùng gõ đúng mật khẩu, nhánh trust.pwKdf ở trên sẽ tự nâng tiếp.
    try {
      await putDeviceTrust(meta.vaultId, {
        salt: meta.salt,
        wrapPw: meta.wrapPw,
        pwKdf: meta.pwKdf,
        createdAt: Date.now(),
      });
      await stripEmbeddedPasswordWrap();
    } catch {
      /* chưa dời được thì để lần sau — wrapPw cũ vẫn còn, không mất gì */
    }
    await ensureAuthWrap(meta.vaultId);
    if (opts.resetPassword) pendingDekRaw = dekRaw;
    else dekRaw.fill(0);
    return;
  }

  // Máy hoàn toàn mới, két không còn gì để dời — chưa có mật khẩu nào cho máy này.
  // Giữ DEK thô tạm trong RAM, chờ UI gọi setDevicePassword() (hoặc skipDevicePassword()).
  pendingDekRaw = dekRaw;
}

async function stripEmbeddedPasswordWrap(): Promise<void> {
  const fresh = loadVault();
  if (!fresh) return;
  delete fresh.salt;
  delete fresh.wrapPw;
  delete fresh.pwKdf;
  await saveVault(fresh);
}

/** Bọc lại DEK bằng Argon2id + mật khẩu dạng NFC trong DeviceTrust — chạy khi lớp bọc còn ở PBKDF2 cũ hoặc dạng Unicode cũ. */
async function migrateDeviceTrustKdf(vaultId: string, dekRaw: Uint8Array, password: string): Promise<void> {
  try {
    const saltPw = randomBytes(16);
    const kekP = await kekFromPassword(canonicalPw(password), saltPw);
    await putDeviceTrust(vaultId, {
      salt: toB64(saltPw),
      wrapPw: await gcmEncrypt(kekP, dekRaw),
      pwKdf: KDF_PARAMS,
      createdAt: Date.now(),
    });
  } catch {
    /* thử lại lần mở két sau */
  }
}

/** Két bản cũ (trước khi tách DeviceTrust) mở bằng mật khẩu thành công → dời wrapPw
 * sang DeviceTrust của máy này, nâng luôn lên Argon2id (đang có password thật trong tay). */
async function relocatePasswordWrapToDevice(vaultId: string, dekRaw: Uint8Array, password: string): Promise<void> {
  try {
    const saltPw = randomBytes(16);
    const kekP = await kekFromPassword(canonicalPw(password), saltPw);
    await putDeviceTrust(vaultId, {
      salt: toB64(saltPw),
      wrapPw: await gcmEncrypt(kekP, dekRaw),
      pwKdf: KDF_PARAMS,
      createdAt: Date.now(),
    });
    await stripEmbeddedPasswordWrap();
  } catch {
    /* chưa dời được thì để lần sau — wrapPw cũ vẫn còn trong VaultRecord, vẫn mở được */
  }
}

/** Như trên, cho lớp seed. */
async function migrateSeedKdf(dekRaw: Uint8Array, seed: string): Promise<void> {
  try {
    const saltSeed = randomBytes(16);
    const kekS = await kekFromSeed(seed, saltSeed);
    const wrapSeed = await gcmEncrypt(kekS, dekRaw);
    const fresh = loadVault();
    if (!fresh) return;
    fresh.saltSeed = toB64(saltSeed);
    fresh.wrapSeed = wrapSeed;
    fresh.seedKdf = KDF_PARAMS;
    await saveVault(fresh);
  } catch {
    /* nâng cấp thất bại thì thôi, lần mở két sau thử lại — không ảnh hưởng két đang mở */
  }
}

/* ------------------------------ thư mục -------------------------------- */

export async function createFolder(name: string, parentId: string | null): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));

  const id = newId();
  const folder: VaultFolder = {
    id,
    parentId,
    name: await seal(dekKey, enc.encode(name), folderAad(id, 'name')),
    createdAt: Date.now(),
  };
  meta.folders.push(folder);
  await saveVault(meta);
  return meta;
}

/** Độ dài tối đa của tên thư mục / tiêu đề mục (tính theo ký tự). */
export const NAME_MAX = 120;

/**
 * Chuẩn hóa tên người dùng gõ: NFC (cùng chữ có dấu → cùng byte), bỏ ký tự điều khiển,
 * gộp khoảng trắng, cắt độ dài. Ném lỗi nếu rỗng. Tên nằm trong két ở dạng mã hóa nên
 * không cấm ký tự nào khác — chỉ lọc ký tự Windows cấm lúc TẢI FILE VỀ máy.
 */
export function cleanName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const s = raw.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) throw new Error(tr('tên không được để trống', 'the name cannot be empty'));
  return [...s].slice(0, NAME_MAX).join('');
}

/**
 * Đổi tên thư mục: chỉ mã hóa lại đúng trường tên (AES-GCM bằng DEK, AAD gắn id thư mục),
 * rồi chỉ mục két được mã hóa lại nguyên khối với rev mới. Tên dạng rõ không ghi xuống đâu.
 */
export async function renameFolder(id: string, name: string): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const f = meta.folders.find((x) => x.id === id);
  if (!f) throw new Error(tr('không tìm thấy thư mục', 'folder not found'));
  f.name = await seal(dekKey, enc.encode(cleanName(name)), folderAad(f.id, 'name'));
  f.updatedAt = Date.now();
  await saveVault(meta);
  return meta;
}

/**
 * Đổi tên file / tiêu đề ghi chú / tài khoản. Nội dung (kể cả file vài trăm MB) KHÔNG bị
 * giải mã hay mã hóa lại — chỉ trường tiêu đề. "Tạo lúc" giữ nguyên, ghi nhận "Cập nhật".
 */
export async function renameItem(id: string, title: string): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const it = meta.items.find((x) => x.id === id);
  if (!it) throw new Error(tr('không tìm thấy mục', 'item not found'));
  it.title = await seal(dekKey, enc.encode(cleanName(title)), itemAad(it, 'title'));
  it.updatedAt = Date.now();
  await saveVault(meta);
  return meta;
}

/**
 * Sửa nội dung ghi chú / tài khoản (vd thêm mã 2 lớp cho tài khoản đã có). Chỉ trường nội dung được
 * mã hóa lại (cùng AAD id mục + 'body'); file không sửa kiểu này.
 */
export async function updateItemBody(id: string, body: string): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const it = meta.items.find((x) => x.id === id);
  if (!it) throw new Error(tr('không tìm thấy mục', 'item not found'));
  if (it.type === 'file') throw new Error(tr('không sửa nội dung file kiểu này', 'files cannot be edited this way'));
  it.body = await seal(dekKey, enc.encode(body), itemAad(it, 'body'));
  it.updatedAt = Date.now();
  await saveVault(meta);
  return meta;
}

/** Chuyển thư mục sang thư mục cha khác (null = gốc két). Không cho thả vào chính nó / con của nó. */
export async function moveFolder(id: string, newParentId: string | null): Promise<VaultRecord> {
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const f = meta.folders.find((x) => x.id === id);
  if (!f) throw new Error(tr('không tìm thấy thư mục', 'folder not found'));
  if (newParentId) {
    if (descendantFolderIds(meta, id).includes(newParentId)) {
      throw new Error(tr('không chuyển được vào chính nó hoặc thư mục con của nó', 'a folder cannot be moved into itself or one of its subfolders'));
    }
    if (!meta.folders.some((x) => x.id === newParentId)) throw new Error(tr('thư mục đích không tồn tại', 'the destination folder does not exist'));
  }
  f.parentId = newParentId;
  await saveVault(meta);
  return meta;
}

/** Chuyển 1 mục (file / ghi chú / tài khoản) sang thư mục khác — không đụng nội dung. */
export async function moveItem(id: string, newParentId: string | null): Promise<VaultRecord> {
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const it = meta.items.find((x) => x.id === id);
  if (!it) throw new Error(tr('không tìm thấy mục', 'item not found'));
  if (newParentId && !meta.folders.some((x) => x.id === newParentId)) {
    throw new Error(tr('thư mục đích không tồn tại', 'the destination folder does not exist'));
  }
  it.parentId = newParentId;
  await saveVault(meta);
  return meta;
}

export async function readFolderNames(
  meta: VaultRecord
): Promise<
  { id: string; parentId: string | null; name: string; note: string; createdAt: number; updatedAt?: number }[]
> {
  if (!dekKey) return [];
  const out: {
    id: string;
    parentId: string | null;
    name: string;
    note: string;
    createdAt: number;
    updatedAt?: number;
  }[] = [];
  for (const f of meta.folders) {
    try {
      let note = '';
      if (f.note) {
        try {
          note = dec.decode(await open(dekKey, f.note, folderAad(f.id, 'note')));
        } catch {
          note = '';
        }
      }
      out.push({
        id: f.id,
        parentId: f.parentId,
        name: dec.decode(await open(dekKey, f.name, folderAad(f.id, 'name'))),
        note,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
      });
    } catch {
      /* thư mục hỏng: bỏ qua */
    }
  }
  return out;
}

/** Ghi chú của thư mục: lưu mã hóa, gắn vào đúng thư mục đang đứng. */
export async function setFolderNote(id: string, note: string): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const f = meta.folders.find((x) => x.id === id);
  if (!f) throw new Error(tr('không tìm thấy thư mục', 'folder not found'));
  f.note = await seal(dekKey, enc.encode(note), folderAad(f.id, 'note'));
  await saveVault(meta);
  return meta;
}

function descendantFolderIds(meta: VaultRecord, rootId: string): string[] {
  const out: string[] = [rootId];
  const queue = [rootId];
  while (queue.length) {
    const cur = queue.shift() as string;
    for (const f of meta.folders) {
      if (f.parentId === cur && !out.includes(f.id)) {
        out.push(f.id);
        queue.push(f.id);
      }
    }
  }
  return out;
}

export async function deleteFolder(id: string): Promise<VaultRecord> {
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const folderIds = descendantFolderIds(meta, id);
  const doomed = meta.items.filter((i) => i.parentId && folderIds.includes(i.parentId));
  for (const it of doomed) {
    if (it.type === 'file') {
      await idbDel(it.blobId ?? it.id);
      if (it.thumb) await idbDel(it.thumb.blobId);
      if (it.prev) await delPrev(it.prev);
    }
  }
  meta.items = meta.items.filter((i) => !(i.parentId && folderIds.includes(i.parentId)));
  meta.folders = meta.folders.filter((f) => !folderIds.includes(f.id));
  markGone(meta, [...folderIds, ...doomed.map((i) => i.id)]);
  await saveVault(meta);
  return meta;
}

/** Xóa bản cũ của file (và thumbnail của nó). Bản tạo trước khi đổi sang id ngẫu nhiên thì thumbnail là `<blob>.t`. */
async function delPrev(prev: NonNullable<VaultItem['prev']>): Promise<void> {
  await idbDel(prev.blobId);
  await idbDel(prev.thumbId ?? `${prev.blobId}.t`);
}

/* -------------------------------- items -------------------------------- */

export async function addItem(
  type: ItemType,
  title: string,
  body: string,
  parentId: string | null = null
): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));

  const ref = { id: newId(), type };
  meta.items.unshift({
    ...ref,
    parentId,
    title: await seal(dekKey, enc.encode(title), itemAad(ref, 'title')),
    body: await seal(dekKey, enc.encode(body), itemAad(ref, 'body')),
    createdAt: Date.now(),
  });

  await saveVault(meta);
  return meta;
}

/**
 * Thêm nhiều mục chữ (ghi chú / tài khoản) một lượt: mã hóa từng mục, ghi két 1 lần — nhập hàng
 * trăm tài khoản từ CSV không phải ghi lại cả két sau mỗi mục. Thứ tự như gọi addItem lần lượt.
 */
export async function addItems(
  list: { type: 'note' | 'credential'; title: string; body: string }[],
  parentId: string | null = null,
  onProgress?: (done: number, total: number) => void
): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const now = Date.now();
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    const ref = { id: newId(), type: x.type };
    meta.items.unshift({
      ...ref,
      parentId,
      title: await seal(dekKey, enc.encode(x.title), itemAad(ref, 'title')),
      body: await seal(dekKey, enc.encode(x.body), itemAad(ref, 'body')),
      createdAt: now,
    });
    onProgress?.(i + 1, list.length);
  }
  await saveVault(meta);
  return meta;
}

export async function readItem(item: VaultItem): Promise<{ title: string; body: string }> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  return {
    title: dec.decode(await open(dekKey, item.title, itemAad(item, 'title'))),
    body: dec.decode(await open(dekKey, item.body, itemAad(item, 'body'))),
  };
}

export async function deleteItem(id: string): Promise<VaultRecord> {
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const target = meta.items.find((i) => i.id === id);
  if (target?.type === 'file') {
    await idbDel(target.blobId ?? target.id);
    if (target.thumb) await idbDel(target.thumb.blobId);
    if (target.prev) await delPrev(target.prev);
  }
  meta.items = meta.items.filter((i) => i.id !== id);
  markGone(meta, [id]);
  await saveVault(meta);
  return meta;
}

/* --------------------------------- file -------------------------------- */

/** Mã hóa file ngay trên máy rồi mới ghi xuống IndexedDB. Mỗi file một khóa riêng. */
export async function addFile(
  file: File,
  parentId: string | null,
  mimeOverride?: string,
  onProgress?: (done: number, total: number) => void
): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));

  const ref = { id: newId(), type: 'file' as const };
  const id = ref.id;
  const blobId = newBlobId();
  // khóa riêng của file này — không dùng chung với file khác
  const { key, raw } = await newFileKey();
  const stored = await sealChunks(key, blobId, file, onProgress);
  const total = stored.parts.length;
  await idbPut(blobId, stored);

  // thumbnail sinh tại máy, mã hóa bằng khóa của file, lưu thành object riêng
  const th = await makeThumb(file);
  const thumb = th ? await putThumb(newBlobId(), key, th) : undefined;

  const keyWrap = await wrapFileKey(raw, id, blobId);
  const mime = mimeOverride || file.type || 'application/octet-stream';
  const fileMeta: FileMeta = { mime, size: file.size, parts: total, version: 1 };

  meta.items.unshift({
    ...ref,
    parentId,
    title: await seal(dekKey, enc.encode(file.name), itemAad(ref, 'title')),
    body: await seal(dekKey, enc.encode(JSON.stringify(fileMeta)), itemAad(ref, 'body')),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    size: file.size,
    stored: stored.size,
    parts: total,
    keyWrap,
    blobId,
    version: 1,
    thumb,
  });

  await saveVault(meta);
  return meta;
}

/**
 * Thay đúng 1 file: mã hóa file mới, ghi thành version mới, xong mới đổi con trỏ.
 * Các file khác trong thư mục không bị đọc, không bị tải, không bị mã hóa lại.
 * Bản cũ giữ 24h (xoá sau) để up lỗi giữa chừng khách vẫn còn ảnh cũ.
 */
export async function replaceFile(
  itemId: string,
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<VaultRecord> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = loadVault();
  if (!meta) throw new Error(tr('chưa có két', 'no vault yet'));
  const it = meta.items.find((i) => i.id === itemId && i.type === 'file');
  if (!it) throw new Error(tr('không tìm thấy file', 'file not found'));

  const version = (it.version ?? 1) + 1;
  const blobId = newBlobId();
  const { key, raw } = await newFileKey();
  const stored = await sealChunks(key, blobId, file, onProgress);
  const total = stored.parts.length;
  await idbPut(blobId, stored);

  const th = await makeThumb(file);
  const thumb = th ? await putThumb(newBlobId(), key, th) : undefined;
  const keyWrap = await wrapFileKey(raw, it.id, blobId);
  const mime = file.type || 'application/octet-stream';
  const fileMeta: FileMeta = { mime, size: file.size, parts: total, version };

  // giữ con trỏ cũ để rollback trong 24h. File rất cũ chưa có khóa riêng (dùng DEK) thì
  // không có keyWrap — để trống, KHÔNG bọc khóa rỗng (bản cũ sẽ không mở lại được).
  const oldBlob = it.blobId ?? it.id;
  if (it.prev) await delPrev(it.prev);
  it.prev = {
    blobId: oldBlob,
    keyWrap: it.keyWrap,
    size: it.stored ?? it.size ?? 0,
    parts: it.parts ?? 1,
    at: Date.now(),
    thumbId: it.thumb?.blobId,
  };

  it.blobId = blobId;
  it.keyWrap = keyWrap;
  it.version = version;
  it.updatedAt = Date.now();
  it.size = file.size;
  it.stored = stored.size;
  it.parts = total;
  it.thumb = thumb;
  // giữ nguyên tên file cũ: thay nội dung, không đổi tên trong thư mục
  it.body = await seal(dekKey, enc.encode(JSON.stringify(fileMeta)), itemAad(it, 'body'));

  await saveVault(meta);
  return meta;
}

/** Xoá bản cũ đã quá 24h (chạy mỗi lần mở két). */
export async function purgeExpired(): Promise<void> {
  const meta = loadVault();
  if (!meta) return;
  let changed = false;
  for (const it of meta.items) {
    if (it.prev && Date.now() - it.prev.at > 24 * 3600 * 1000) {
      await delPrev(it.prev);
      delete it.prev;
      changed = true;
    }
  }
  if (changed) await saveVault(meta);
}

export async function readFileMeta(item: VaultItem): Promise<FileMeta> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const raw = dec.decode(await open(dekKey, item.body, itemAad(item, 'body')));
  try {
    const p = JSON.parse(raw) as Partial<FileMeta>;
    return {
      mime: p.mime ?? 'application/octet-stream',
      size: p.size ?? item.size ?? 0,
      parts: p.parts ?? item.parts ?? 1,
      version: p.version ?? item.version ?? 1,
    };
  } catch {
    return {
      mime: 'application/octet-stream',
      size: item.size ?? 0,
      parts: item.parts ?? 1,
      version: item.version ?? 1,
    };
  }
}

/** Giải mã thumbnail trong RAM → Blob nhỏ để hiện lưới ảnh. */
export async function decryptThumb(item: VaultItem): Promise<Blob | null> {
  if (!dekKey || !item.thumb) return null;
  const thumbId = item.thumb.blobId;
  const stored = await getBlob(thumbId).catch(() => undefined);
  if (!stored) return null;
  const key = await fileKeyOf(item);
  const out: BlobPart[] = [];
  for (const p of stored.parts) {
    out.push(await crypto.subtle.decrypt(gcmParams(p.iv, stored.aad ? thumbAad(thumbId) : undefined), key, p.ct));
  }
  // bỏ phần đệm: kích thước thật nằm trong chỉ mục đã mã hóa
  return new Blob(out).slice(0, item.thumb.size, 'image/webp');
}

/** Giải mã file trong RAM rồi trả Blob để xem / tải xuống. Không ghi bản rõ xuống đĩa. */
export async function decryptFile(
  item: VaultItem,
  onProgress?: (done: number, total: number) => void
): Promise<{ blob: Blob; meta: FileMeta; name: string }> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const meta = await readFileMeta(item);
  const key = await fileKeyOf(item);
  const blobId = item.blobId ?? item.id;
  const stored = await getBlob(blobId);
  if (!stored) throw new Error(tr('không tìm thấy dữ liệu file', 'file data not found'));
  const name = dec.decode(await open(dekKey, item.title, itemAad(item, 'title')));
  const out = await openChunks(key, blobId, stored, meta.parts, onProgress);
  const full = new Blob(out, { type: meta.mime });
  // bỏ phần đệm cuối file (kích thước thật lấy từ metadata đã mã hóa)
  const blob = full.size > meta.size ? full.slice(0, meta.size, meta.mime) : full;
  return { blob, meta, name };
}

/* ---------------------- nâng cấp dữ liệu cũ lên AAD ---------------------- */

/**
 * Chạy mỗi lần mở két: mã hóa lại phần metadata nhỏ (tên/ghi chú thư mục, tiêu đề, nội
 * dung mục, khóa file) còn ở dạng không AAD. Nội dung file lớn KHÔNG mã hóa lại (tốn
 * thời gian và bộ nhớ) — file cũ vẫn được kiểm số khối nhờ metadata đã gắn AAD.
 * Mục nào giải mã lỗi thì bỏ qua, không làm hỏng mục khác.
 */
export async function upgradeToAad(): Promise<number> {
  const key = dekKey;
  if (!key) return 0;
  const meta = loadVault();
  if (!meta) return 0;
  let changed = 0;

  const reseal = async (c: Cipher, aad: Uint8Array): Promise<Cipher> => {
    if (c.a) return c;
    const pt = await gcmDecrypt(key, c);
    changed++;
    return seal(key, pt, aad);
  };

  for (const f of meta.folders) {
    try {
      f.name = await reseal(f.name, folderAad(f.id, 'name'));
      if (f.note) f.note = await reseal(f.note, folderAad(f.id, 'note'));
    } catch {
      /* thư mục hỏng: để nguyên */
    }
  }
  for (const it of meta.items) {
    try {
      it.title = await reseal(it.title, itemAad(it, 'title'));
      it.body = await reseal(it.body, itemAad(it, 'body'));
      if (it.keyWrap) it.keyWrap = await reseal(it.keyWrap, fileKeyAad(it.id, it.blobId ?? it.id));
      if (it.prev?.keyWrap) {
        const pt = it.prev.keyWrap.a ? null : await gcmDecrypt(key, it.prev.keyWrap);
        if (pt && pt.length === 0) {
          // khóa rỗng do lỗi bản cũ — thực ra bản trước dùng DEK của két
          delete it.prev.keyWrap;
          changed++;
        } else if (pt) {
          it.prev.keyWrap = await seal(key, pt, fileKeyAad(it.id, it.prev.blobId));
          changed++;
        }
      }
    } catch {
      /* mục hỏng: để nguyên */
    }
  }

  if (changed) await saveVault(meta);
  return changed;
}

/* ------------------ nháp chưa gửi: mã hóa bằng DEK của két ------------------ */

const draftQueueAad = () => aadOf('draft', 'queue');
const draftBlobId = (key: string) => `draft:${key}`;

/** Hàng chờ nháp (ghi chú, tài khoản, thông tin file) mã hóa thành 1 khối. */
export async function sealDraftJson(value: unknown): Promise<Cipher> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  return seal(dekKey, enc.encode(JSON.stringify(value)), draftQueueAad());
}

export async function openDraftJson<T>(c: Cipher): Promise<T> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  return JSON.parse(dec.decode(await open(dekKey, c, draftQueueAad()))) as T;
}

/** File nháp: mã hóa theo khối bằng DEK, gắn với khóa nháp của nó. */
export async function sealDraftBlob(key: string, blob: Blob): Promise<StoredBlob> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  return sealChunks(dekKey, draftBlobId(key), blob, undefined, false);
}

export async function openDraftBlob(key: string, stored: StoredBlob, type: string): Promise<Blob> {
  if (!dekKey) throw new Error(tr('két đang khóa', 'the vault is locked'));
  const out = await openChunks(dekKey, draftBlobId(key), stored, stored.parts.length);
  return new Blob(out, { type });
}

/* -------------------------------- export ------------------------------- */

export async function decryptAll(): Promise<{ title: string; type: ItemType; body: string }[]> {
  const meta = loadVault();
  if (!meta || !dekKey) return [];
  const out: { title: string; type: ItemType; body: string }[] = [];
  for (const item of meta.items) {
    const r = await readItem(item);
    out.push({ title: r.title, type: item.type, body: r.body });
  }
  return out;
}

export function resetVault(): void {
  const decoy = isDecoy();
  const d = readDisk();
  if (d) {
    localStorage.removeItem(seenRevKey(d.vaultId));
    localStorage.removeItem(syncedRevKey(d.vaultId));
  }
  localStorage.removeItem(storageKey);
  // xóa két chính = xóa hết, kể cả két phụ; đang ở két phụ thì chỉ xóa két phụ
  if (!decoy) dropDecoyStorage();
  dekKey = null;
  pendingDekRaw = null;
  setAuthSecret(null);
  setIndex(null);
  indexRev = 0;
  // xóa luôn ciphertext file + DeviceTrust (cùng 1 DB) trong máy
  try {
    indexedDB.deleteDatabase(blobDb);
  } catch {
    /* bỏ qua */
  }
  switchSpace(false);
}

function dropDecoyStorage(): void {
  const id = vaultIdIn(DECOY_KEY);
  if (id) localStorage.removeItem(seenRevKey(id));
  localStorage.removeItem(DECOY_KEY);
  try {
    indexedDB.deleteDatabase(DECOY_DB);
    indexedDB.deleteDatabase(DECOY_DRAFT_DB);
  } catch {
    /* bỏ qua */
  }
}

/* --------------------------- két phụ (két giả) --------------------------- */

const DECOY_DRAFT_DB = 'ketkin.drafts.d1';

/**
 * Tạo két phụ rỗng cho máy này, mở bằng `password` (phải khác mật khẩu két chính). Không đụng tới
 * két đang mở. Két phụ có 12 từ ngẫu nhiên bị bỏ đi ngay (không ai giữ) — chỉ để có mã tài khoản trông
 * như thật trong Cài đặt; nó không bao giờ đăng nhập server.
 */
export async function createDecoy(password: string): Promise<void> {
  if (hasDecoy()) throw new Error(tr('Máy này đã có két phụ.', 'This device already has a second vault.'));
  const dek = randomBytes(32);
  const seed = generateSeed(12);
  const auth = await deriveAuthSecret(seed);
  try {
    const saltPw = randomBytes(16);
    const saltSeed = randomBytes(16);
    const key = await importDekKey(dek);
    const vaultId = newId();
    const rev = 1;
    const out: StoredVault = {
      schema: 5,
      vaultId,
      saltSeed: toB64(saltSeed),
      wrapSeed: await gcmEncrypt(await kekFromSeed(seed, saltSeed), dek),
      seedKdf: KDF_PARAMS,
      createdAt: Date.now(),
      index: await seal(key, padJson(JSON.stringify({ folders: [], items: [], gone: [] })), indexAad(vaultId, rev)),
      rev,
    };
    await putDeviceTrust(
      vaultId,
      {
        salt: toB64(saltPw),
        wrapPw: await gcmEncrypt(await kekFromPassword(canonicalPw(password), saltPw), dek),
        pwKdf: KDF_PARAMS,
        createdAt: Date.now(),
        authWrap: await seal(key, auth, authAad(vaultId)),
      },
      false,
      DECOY_DB
    );
    localStorage.setItem(DECOY_KEY, JSON.stringify(out));
    bumpSeenRev(vaultId, rev);
  } finally {
    dek.fill(0);
    auth.fill(0);
  }
}

/** Xóa két phụ của máy này (dữ liệu + mật khẩu). Két chính không đổi. */
export async function deleteDecoy(): Promise<void> {
  if (isDecoy()) throw new Error(tr('Đang mở két phụ.', 'The second vault is open.'));
  dropDecoyStorage();
}

/**
 * Mở két phụ bằng mật khẩu thứ hai (gọi khi mật khẩu không mở được két chính). true = đã mở, mọi hàm
 * từ giờ làm việc trên két phụ cho tới khi lock(). false = không phải mật khẩu két phụ.
 */
export async function unlockDecoy(password: string): Promise<boolean> {
  if (!hasDecoy()) return false;
  switchSpace(true);
  try {
    const meta = loadVault();
    if (!meta) throw new DeviceNotTrustedError();
    await unlockWithPassword(meta, password);
    return true;
  } catch {
    lock();
    return false;
  }
}

function otherSpace(): { id: string; db: string } | null {
  const id = isDecoy() ? vaultIdIn(STORAGE_KEY) : hasDecoy() ? vaultIdIn(DECOY_KEY) : null;
  return id ? { id, db: isDecoy() ? DB_NAME : DECOY_DB } : null;
}

/**
 * Mật khẩu này có mở được két CÒN LẠI không (két chính khi đang ở két phụ, hoặc ngược lại) — 2 két
 * không được trùng mật khẩu, nếu không gõ mật khẩu đó sẽ luôn ra két chính.
 */
export async function opensOtherVault(password: string): Promise<boolean> {
  const other = otherSpace();
  if (!other) return false;
  const trust = await getDeviceTrust(other.id, other.db).catch(() => undefined);
  if (!trust) return false;
  try {
    (await unwrapByPassword(password, fromB64(trust.salt), trust.wrapPw, trust.pwKdf)).dekRaw.fill(0);
    return true;
  } catch {
    return false;
  }
}

/** Ước lượng dung lượng két đang mở (file + ảnh thu nhỏ) — Cài đặt của két phụ hiện số này. */
export function approxUsedBytes(): number {
  let n = 0;
  for (const it of indexCache?.items ?? []) n += (it.size ?? 0) + (it.thumb?.size ?? 0);
  return n;
}

/* ------------------------------ tiện ích UI ---------------------------- */

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fileKind(mime: string, name: string): 'image' | 'video' | 'audio' | 'text' | 'other' {
  const lower = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|bmp|svg)$/.test(lower)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi|m4v)$/.test(lower)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac)$/.test(lower)) return 'audio';
  if (mime.startsWith('text/') || /\.(txt|md|csv|json|log|xml|html|css|js|ts|srt)$/.test(lower))
    return 'text';
  return 'other';
}

export const MAX_FILE_SIZE = 300 * 1024 * 1024; // 300MB / file
