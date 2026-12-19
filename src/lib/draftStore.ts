/**
 * Nháp chưa gửi — lưu tạm xuống máy để đóng tab / tải lại không mất hàng chờ.
 *
 * Nguyên tắc:
 *  - Chỉ nằm trên máy người dùng (IndexedDB), không gửi đi đâu, không nằm trong két.
 *  - Nháp được MÃ HÓA bằng DEK của két (xem vaultStore.sealDraftJson/sealDraftBlob) —
 *    có cả mật khẩu của mục "tài khoản" và nguyên file, nên không được nằm dạng rõ.
 *    Nháp chỉ tạo/đọc được khi két đang mở. Bản v1 cũ (dạng rõ) được đọc 1 lần rồi
 *    ghi đè bằng bản mã hóa ngay khi mở két.
 *  - Xóa két / xóa tài khoản là xóa luôn phần này. Gửi xong hoặc bỏ hàng chờ thì dọn sạch.
 */

import type { Cipher, StoredBlob } from './vaultStore';
import { tr } from './i18n';

const DB_NAME = 'ketkin.drafts.v1';
const DB_VERSION = 1;
const QUEUE_STORE = 'queue';
const BLOB_STORE = 'blobs';
const QUEUE_KEY = 'pending';

export type DraftNote = { key: string; kind: 'note'; title: string; body: string };
export type DraftCred = {
  key: string;
  kind: 'cred';
  title: string;
  user: string;
  pass: string;
  note: string;
  totp?: string;
};
export type DraftFileRef = {
  key: string;
  name: string;
  type: string;
  size: number;
  lastModified: number;
  /** đường dẫn thư mục (tải cả thư mục) — lúc gửi tạo lại cây thư mục này */
  dir?: string;
};
export type DraftFile = { kind: 'file'; file: DraftFileRef };
export type DraftEntry = DraftNote | DraftCred | DraftFile;

/** Bản cũ, dạng rõ — chỉ còn để đọc và chuyển sang bản mã hóa. */
export type LegacyDraftQueue = { v: 1; savedAt: number; items: DraftEntry[] };
export type SealedDraftQueue = { v: 2; savedAt: number; sealed: Cipher };
export type DraftQueue = LegacyDraftQueue | SealedDraftQueue;

let dbPromise: Promise<IDBDatabase> | null = null;
/** DB nháp đang dùng: của két chính hoặc của két phụ (lib/vaultStore.ts, isDecoy). */
let dbName = DB_NAME;

/** vaultStore gọi khi đổi giữa két chính và két phụ — mỗi két có hàng nháp riêng. */
export function setDraftSpace(decoy: boolean): void {
  const want = decoy ? 'ketkin.drafts.d1' : DB_NAME;
  if (want === dbName) return;
  dbName = want;
  const old = dbPromise;
  dbPromise = null;
  void old?.then((db) => db.close()).catch(() => {});
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  let req: IDBOpenDBRequest;
  try {
    req = indexedDB.open(dbName, DB_VERSION);
  } catch (e) {
    reject(e);
    return promise;
  }
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains(QUEUE_STORE)) db.createObjectStore(QUEUE_STORE);
    if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? new Error(tr('không mở được kho nháp', 'could not open the draft store')));
  dbPromise = promise;
  return promise;
}

async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  const t = db.transaction(store, mode);
  const req = run(t.objectStore(store));
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? new Error(tr('lỗi kho nháp', 'draft store error')));
  return promise;
}

export async function saveQueue(queue: SealedDraftQueue): Promise<void> {
  await run(QUEUE_STORE, 'readwrite', (s) => s.put(queue, QUEUE_KEY));
}

export async function readQueue(): Promise<DraftQueue | null> {
  try {
    const v = (await run(QUEUE_STORE, 'readonly', (s) => s.get(QUEUE_KEY))) as
      | DraftQueue
      | undefined;
    if (!v) return null;
    if (v.v === 2 && v.sealed?.ct) return v;
    if (v.v === 1 && Array.isArray(v.items)) return v;
    return null;
  } catch {
    return null;
  }
}

export function putBlob(key: string, sealed: StoredBlob): Promise<void> {
  return run(BLOB_STORE, 'readwrite', (s) => s.put(sealed, key)).then(() => undefined);
}

/** Blob = nháp cũ dạng rõ (cần chuyển), StoredBlob = nháp đã mã hóa. */
export async function getBlob(key: string): Promise<Blob | StoredBlob | null> {
  try {
    const b = (await run(BLOB_STORE, 'readonly', (s) => s.get(key))) as Blob | StoredBlob | undefined;
    return b ?? null;
  } catch {
    return null;
  }
}

export async function delBlob(key: string): Promise<void> {
  try {
    await run(BLOB_STORE, 'readwrite', (s) => s.delete(key));
  } catch {
    /* bỏ qua */
  }
}

/** Dọn sạch nháp: cả danh sách lẫn blob. */
export async function clearAll(): Promise<void> {
  try {
    await run(QUEUE_STORE, 'readwrite', (s) => s.clear());
    await run(BLOB_STORE, 'readwrite', (s) => s.clear());
  } catch {
    /* bỏ qua */
  }
}
