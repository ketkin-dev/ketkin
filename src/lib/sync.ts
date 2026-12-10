/**
 * Đồng bộ két với server (tùy chọn). Bật khi build có VITE_API_ORIGIN; không có thì app
 * chỉ lưu trên máy như trước.
 *
 * Server chỉ nhận:
 *  - bản két trên đĩa: phần đầu để mở bằng 12 từ + chỉ mục đã mã hóa nguyên khối + rev
 *  - blob: ciphertext từng file / thumbnail (đã đệm kích thước), id ngẫu nhiên
 *  - khóa công khai đăng nhập (sinh từ 12 từ) và chữ ký trả lời thử thách
 * Không bao giờ gửi: DEK, mật khẩu, 12 từ, bí mật đăng nhập, lớp bọc mật khẩu của máy.
 *
 * Nhiều máy: mỗi lần ghi nêu rev gốc (X-Ketkin-Base-Rev). Máy khác đã ghi trước → server
 * trả 409 → tải bản mới, gộp TRÊN MÁY (vaultStore.integrateRemote), ghi lại. Server không
 * đọc được nội dung nên không gộp hộ, và cũng không âm thầm đè được bản của máy khác.
 *
 * Phiên đăng nhập (token) chỉ nằm trong RAM, mất khi khóa két / tải lại trang.
 */

import * as V from './vaultStore';
import { deriveAuthSecret, signAuthChallenge, type AuthPurpose } from './identity';
import { tr } from './i18n';
import { SYNC_ORIGIN } from './apiOrigin';

export { SYNC_ORIGIN };

export function syncEnabled(): boolean {
  return SYNC_ORIGIN !== '';
}

/* -------------------------------- trạng thái -------------------------------- */

export type SyncState = 'off' | 'idle' | 'syncing' | 'offline' | 'error' | 'needs-telegram';

export interface SyncStatus {
  state: SyncState;
  /** lần đồng bộ xong gần nhất (giờ máy) */
  lastSyncAt: number | null;
  /** câu báo lỗi cho người dùng (đã dịch) */
  error: string;
  /** đang tải lên 1 file lớn (gửi theo phần): số byte đã gửi / tổng — null khi không có */
  upload: { done: number; total: number } | null;
}

let status: SyncStatus = { state: SYNC_ORIGIN ? 'idle' : 'off', lastSyncAt: null, error: '', upload: null };
const listeners = new Set<() => void>();

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getStatus(): SyncStatus {
  return status;
}

function setStatus(patch: Partial<SyncStatus>): void {
  status = { ...status, ...patch };
  listeners.forEach((fn) => fn());
}

/** Két trên máy vừa đổi do bản từ máy khác — UI đọc lại. */
const changeListeners = new Set<(kind: 'adopted' | 'merged') => void>();
export function onRemoteChange(fn: (kind: 'adopted' | 'merged') => void): () => void {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
}

/* --------------------------------- lỗi --------------------------------- */

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(`HTTP ${status}${code ? ` ${code}` : ''}`);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Máy này từng đồng bộ mà giờ server báo không có tài khoản → tài khoản đã bị xóa (từ máy
 * khác). KHÔNG tự tạo lại: tạo lại là tải két lên lần nữa, ngược ý người vừa xóa.
 */
class AccountGoneError extends Error {
  constructor() {
    super('account gone');
    this.name = 'AccountGoneError';
  }
}

/** Chưa có tài khoản trên server, mà tạo mới phải mở app trong Telegram (chống tài khoản rác). */
class NeedsTelegramError extends Error {
  constructor() {
    super('needs telegram');
    this.name = 'NeedsTelegramError';
  }
}

async function httpError(res: Response): Promise<HttpError> {
  let code = '';
  try {
    code = String(((await res.json()) as { code?: unknown }).code ?? '');
  } catch {
    /* không phải JSON */
  }
  return new HttpError(res.status, code);
}

/* --------------------------- initData Telegram --------------------------- */

/**
 * initData chỉ cần LÚC TẠO tài khoản (server đếm số tài khoản tạo/ngày cho mỗi người
 * Telegram, chỉ trong RAM, không lưu). Lấy từ SDK nếu có, không thì từ #tgWebAppData mà
 * Telegram gắn vào URL lúc mở Mini App — đọc 1 lần lúc nạp trang.
 */
const launchInitData: string = (() => {
  try {
    const sdk = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData;
    if (sdk) return sdk;
    return new URLSearchParams(location.hash.slice(1)).get('tgWebAppData') ?? '';
  } catch {
    return '';
  }
})();

function telegramInitData(): string {
  if (launchInitData) return launchInitData;
  // chỉ bản dev: thử đăng ký ngoài Telegram bằng initData giả ký bằng bot token thử nghiệm
  if (import.meta.env.DEV) return sessionStorage.getItem('ketkin.devInitData') ?? '';
  return '';
}

/* ------------------------------- gọi API ------------------------------- */

type Signer = (purpose: AuthPurpose, nonce: string) => { pub: string; sig: string };

const vaultSigner: Signer = (purpose, nonce) => V.signAuth(purpose, SYNC_ORIGIN, nonce);

let token: string | null = null;
let tokenUntil = 0;

interface ReqOpts {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  auth?: boolean;
}

function request(path: string, { method = 'GET', json, body, headers = {}, auth = true }: ReqOpts = {}): Promise<Response> {
  const h: Record<string, string> = { ...headers };
  if (json !== undefined) h['Content-Type'] = 'application/json';
  if (auth && token) h.Authorization = `Bearer ${token}`;
  return fetch(SYNC_ORIGIN + path, {
    method,
    headers: h,
    body: json !== undefined ? JSON.stringify(json) : body,
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
}

async function challenge(purpose: AuthPurpose): Promise<string> {
  const res = await request('/api/auth/challenge', { method: 'POST', json: { purpose }, auth: false });
  if (!res.ok) throw await httpError(res);
  const nonce = ((await res.json()) as { nonce?: unknown }).nonce;
  if (typeof nonce !== 'string') throw new HttpError(502, 'BAD_CHALLENGE');
  return nonce;
}

/** Đăng nhập bằng chữ ký. Chưa có tài khoản: tạo (cần initData Telegram) hoặc báo 'no-account'. */
async function signIn(sign: Signer, allowRegister: boolean): Promise<'ok' | 'no-account'> {
  let nonce = await challenge('login');
  let signed = sign('login', nonce);
  let res = await request('/api/auth/login', { method: 'POST', json: { ...signed, nonce }, auth: false });
  if (res.status === 404) {
    if (!allowRegister) return 'no-account';
    const initData = telegramInitData();
    if (!initData) throw new NeedsTelegramError();
    nonce = await challenge('register');
    signed = sign('register', nonce);
    res = await request('/api/auth/register', { method: 'POST', json: { ...signed, nonce, initData }, auth: false });
  }
  if (!res.ok) throw await httpError(res);
  const j = (await res.json()) as { token?: unknown; expiresIn?: unknown };
  if (typeof j.token !== 'string') throw new HttpError(502, 'BAD_TOKEN');
  token = j.token;
  const ttl = typeof j.expiresIn === 'number' ? j.expiresIn : 600;
  tokenUntil = Date.now() + Math.max(30, ttl - 60) * 1000;
  return 'ok';
}

async function ensureSession(allowRegister = true): Promise<'ok' | 'no-account'> {
  // két phụ không bao giờ đăng nhập / tạo tài khoản, cũng không dùng phiên của két chính
  if (V.isDecoy()) throw new HttpError(503, 'OFFLINE');
  if (token && Date.now() < tokenUntil) return 'ok';
  token = null;
  const local = V.localSyncRecord();
  const everSynced = !!local && V.syncedRev(local.vaultId) > 0;
  const r = await signIn(vaultSigner, allowRegister && !everSynced);
  if (r === 'no-account' && allowRegister) throw new AccountGoneError();
  return r;
}

/** Gọi API cần đăng nhập; token hết hạn (401) thì ký lại 1 lần. */
async function authed(path: string, opts: ReqOpts = {}): Promise<Response> {
  await ensureSession();
  let res = await request(path, opts);
  if (res.status === 401) {
    token = null;
    await ensureSession();
    res = await request(path, opts);
  }
  return res;
}

/* -------------------------------- blob -------------------------------- */
/*
 * Dạng gửi lên: "KKB1" | độ dài phần đầu (u32) | phần đầu JSON | ciphertext các khối nối liền.
 * Phần đầu: kích thước đã đệm, cờ AAD, iv + độ dài từng khối — server vốn đã thấy (hoặc
 * suy ra được) những con số này; nội dung vẫn là ciphertext GCM.
 */
const MAGIC = [0x4b, 0x4b, 0x42, 0x31]; // KKB1

interface WireHeader {
  v: 1;
  size: number;
  aad: 0 | 1;
  parts: { iv: string; n: number }[];
}

function b64(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBlob(b: V.StoredBlob): Blob {
  const header: WireHeader = {
    v: 1,
    size: b.size,
    aad: b.aad ? 1 : 0,
    parts: b.parts.map((p) => ({ iv: b64(new Uint8Array(p.iv)), n: p.ct.byteLength })),
  };
  const hb = new TextEncoder().encode(JSON.stringify(header));
  const pre = new Uint8Array(8);
  pre.set(MAGIC, 0);
  new DataView(pre.buffer).setUint32(4, hb.length);
  return new Blob([pre, hb, ...b.parts.map((p) => p.ct)], { type: 'application/octet-stream' });
}

function decodeBlob(buf: ArrayBuffer): V.StoredBlob {
  const bad = () => new Error(tr('blob tải về không đúng dạng', 'the downloaded blob is malformed'));
  const u = new Uint8Array(buf);
  if (u.length < 8 || MAGIC.some((m, i) => u[i] !== m)) throw bad();
  const hl = new DataView(buf).getUint32(4);
  if (8 + hl > u.length) throw bad();
  let h: WireHeader;
  try {
    h = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + hl))) as WireHeader;
  } catch {
    throw bad();
  }
  if (h?.v !== 1 || !Array.isArray(h.parts) || !Number.isSafeInteger(h.size)) throw bad();
  let off = 8 + hl;
  const parts: V.StoredBlob['parts'] = [];
  for (const p of h.parts) {
    if (!Number.isSafeInteger(p?.n) || p.n < 16 || typeof p.iv !== 'string' || off + p.n > u.length) throw bad();
    parts.push({ iv: unb64(p.iv), ct: buf.slice(off, off + p.n) });
    off += p.n;
  }
  if (off !== u.length || !parts.length) throw bad();
  return { parts, size: h.size, ...(h.aad ? { aad: 1 as const } : {}) };
}

const blobPath = (id: string) => `/api/blobs/${encodeURIComponent(id)}`;

async function downloadBlob(id: string): Promise<V.StoredBlob | undefined> {
  const res = await authed(blobPath(id));
  if (res.status === 404) return undefined;
  if (!res.ok) throw await httpError(res);
  return decodeBlob(await res.arrayBuffer());
}

async function listRemoteBlobs(): Promise<{ now: number; blobs: { id: string; size: number; at: number }[] }> {
  const res = await authed('/api/blobs');
  if (!res.ok) throw await httpError(res);
  const j = (await res.json()) as { now?: unknown; blobs?: unknown };
  const blobs = Array.isArray(j.blobs) ? (j.blobs as { id: string; size: number; at: number }[]) : [];
  return { now: typeof j.now === 'number' ? j.now : Date.now(), blobs };
}

/**
 * Blob lớn hơn chừng này gửi theo phần (server: PUT /api/blobs/:id/upload). Mỗi request phải dưới
 * 100 MB để đi qua Cloudflare; phần nhỏ thì mạng điện thoại đứt giữa chừng chỉ mất phần đang gửi.
 */
const UPLOAD_PART = 8 * 1024 * 1024;
const OCTET = { 'Content-Type': 'application/octet-stream' };

class StoppedError extends Error {}

async function putWhole(id: string, body: Blob): Promise<void> {
  const res = await authed(blobPath(id), { method: 'PUT', body, headers: OCTET });
  // 409 = server đã có (lần trước tải xong nhưng chưa kịp ghi nhận) — GCM vẫn kiểm khi đọc
  if (!res.ok && res.status !== 409) throw await httpError(res);
}

/**
 * Gửi 1 blob. Nhỏ: 1 request. Lớn: từng phần UPLOAD_PART, bắt đầu từ chỗ server đã nhận —
 * lần trước đứt mạng / khóa két giữa chừng thì lần đồng bộ sau gửi tiếp, không gửi lại từ đầu.
 */
async function uploadBlob(id: string, body: Blob, onProgress: (done: number) => void): Promise<void> {
  if (body.size <= UPLOAD_PART) return putWhole(id, body);
  const base = `${blobPath(id)}/upload`;
  const where = async (): Promise<number | 'done' | 'old-server'> => {
    const res = await authed(base);
    if (res.status === 409) return 'done'; // server đã có blob này
    if (res.status === 404) return 'old-server'; // server chưa có tải theo phần
    if (!res.ok) throw await httpError(res);
    const n = Number(((await res.json()) as { offset?: unknown }).offset);
    return Number.isSafeInteger(n) && n >= 0 && n <= body.size ? n : 0;
  };
  const start = await where();
  if (start === 'done') return;
  if (start === 'old-server') return putWhole(id, body);
  let offset = start;
  let detours = 0;
  for (;;) {
    if (!active) throw new StoppedError();
    onProgress(offset);
    // offset === size: gửi phần rỗng để server ghép xong (lần trước nhận đủ nhưng chưa kịp xong)
    const end = Math.min(offset + UPLOAD_PART, body.size);
    const res = await authed(`${base}?offset=${offset}&total=${body.size}`, {
      method: 'PUT',
      body: body.slice(offset, end),
      headers: OCTET,
    });
    if (res.ok) {
      const j = (await res.json()) as { done?: unknown; offset?: unknown };
      if (j.done === true) return onProgress(body.size);
      const next = Number(j.offset);
      if (!Number.isSafeInteger(next) || next <= offset || next > body.size) throw new HttpError(502, 'BAD_OFFSET');
      offset = next;
      detours = 0;
      continue;
    }
    if (res.status !== 409) throw await httpError(res);
    const j = (await res.json().catch(() => ({}))) as { code?: unknown; offset?: unknown };
    if (j.code !== 'OFFSET' && j.code !== 'UPLOAD_BUSY') return; // blob đã có
    if (++detours > 5) throw new HttpError(409, String(j.code));
    if (j.code === 'UPLOAD_BUSY') {
      // server còn đang xử lý lần gửi trước của chính phần này (vd mạng chậm, gửi lại) — chờ rồi hỏi lại
      await new Promise((r) => setTimeout(r, 3000));
      const pos = await where();
      if (pos === 'done') return;
      if (pos === 'old-server') throw new HttpError(404, '');
      offset = pos;
    } else {
      offset = Number.isSafeInteger(j.offset) ? (j.offset as number) : 0;
    }
  }
}

/** Tải lên mọi blob chỉ mục đang trỏ tới mà server chưa có — LUÔN trước khi ghi chỉ mục. */
async function uploadMissingBlobs(): Promise<void> {
  const want = V.referencedBlobIds();
  if (!want.length) return;
  const have = new Set((await listRemoteBlobs()).blobs.map((b) => b.id));
  try {
    for (const id of want) {
      if (have.has(id)) continue;
      const stored = await V.readLocalBlob(id);
      if (!stored) continue; // máy này không có (vd thumbnail của bản cũ chưa từng sinh) — bỏ qua
      const body = encodeBlob(stored);
      const big = body.size > UPLOAD_PART;
      await uploadBlob(id, body, (done) => {
        if (big) setStatus({ upload: { done, total: body.size } });
      });
    }
  } finally {
    if (status.upload) setStatus({ upload: null });
  }
}

/**
 * Dọn blob không còn mục nào trỏ tới (xóa ở máy khác, bản cũ quá 24h…). Chỉ chạy khi
 * chỉ mục trên máy chính là bản đang trên server, chỉ xóa blob đã nằm đó quá 1 ngày
 * (máy khác có thể vừa tải lên mà chưa kịp ghi chỉ mục) và server còn giữ trong thùng rác.
 */
const GC_EVERY_MS = 10 * 60_000;
const GC_MIN_AGE_MS = 24 * 3600_000;
let lastGc = 0;

async function collectGarbage(): Promise<void> {
  if (Date.now() - lastGc < GC_EVERY_MS) return;
  const local = V.localSyncRecord();
  if (!local || local.rev !== V.syncedRev(local.vaultId)) return;
  lastGc = Date.now();
  const keep = new Set(V.referencedBlobIds());
  const { now, blobs } = await listRemoteBlobs();
  for (const b of blobs) {
    if (keep.has(b.id) || now - b.at < GC_MIN_AGE_MS) continue;
    const res = await authed(blobPath(b.id), { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw await httpError(res);
  }
}

/* -------------------------------- đồng bộ -------------------------------- */

let running: Promise<void> | null = null;
let again = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let retryDelay = 5_000;
let active = false;

/**
 * Đồng bộ ngay (gọi chồng thì gộp: chạy thêm đúng 1 lượt sau lượt đang chạy).
 * auto = gọi tự động (sau khi ghi, định kỳ…): bỏ qua khi đang chờ người dùng mở Telegram.
 */
export function syncNow(auto = false): Promise<void> {
  if (!SYNC_ORIGIN || !active || V.isDecoy()) return Promise.resolve();
  if (auto && status.state === 'needs-telegram') return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again && active);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function syncOnce(): Promise<void> {
  if (!V.isUnlocked() || !V.localSyncRecord()) return;
  clearTimeout(retryTimer);
  setStatus({ state: 'syncing', error: '' });
  try {
    let pushed = false;
    for (let attempt = 0; attempt < 4 && !pushed; attempt++) {
      const local = V.localSyncRecord();
      if (!local) return;
      const synced = V.syncedRev(local.vaultId);

      // 1) bản trên server
      const res = await authed('/api/vault');
      let remote: V.StoredVault | null = null;
      if (res.status !== 404) {
        if (!res.ok) throw await httpError(res);
        remote = (await res.json()) as V.StoredVault;
      }
      const remoteRev = remote && Number.isSafeInteger(remote.rev) ? remote.rev : 0;

      // 2) server có bản máy này chưa biết → gộp vào máy (hoặc lấy nguyên nếu máy không đổi gì)
      if (remote && remoteRev !== synced) {
        const kind = await V.integrateRemote(remote);
        changeListeners.forEach((fn) => fn(kind));
      }

      // 3) máy này có thay đổi server chưa có → tải blob rồi ghi chỉ mục, nêu rev gốc
      const cur = V.localSyncRecord();
      if (!cur) return;
      if (cur.rev === V.syncedRev(cur.vaultId) || cur.rev === remoteRev) {
        V.setSyncedRev(cur.vaultId, cur.rev);
        pushed = true;
        break;
      }
      await uploadMissingBlobs();
      const put = await authed('/api/vault', {
        method: 'PUT',
        json: cur,
        headers: { 'X-Ketkin-Base-Rev': String(remoteRev) },
      });
      if (put.status === 409) continue; // máy khác vừa ghi — vòng sau tải về gộp tiếp
      if (!put.ok) throw await httpError(put);
      V.setSyncedRev(cur.vaultId, cur.rev);
      pushed = true;
    }
    if (!pushed) throw new HttpError(409, 'REV_CONFLICT');
    await collectGarbage().catch(() => undefined);
    retryDelay = 5_000;
    setStatus({ state: 'idle', lastSyncAt: Date.now(), error: '' });
  } catch (e) {
    failed(e);
  }
}

function failed(e: unknown): void {
  if (!active) return;
  if (e instanceof NeedsTelegramError) {
    setStatus({
      state: 'needs-telegram',
      error: tr(
        'Chưa có tài khoản đồng bộ. Mở app trong Telegram một lần để tạo — két vẫn dùng bình thường trên máy này.',
        'No sync account yet. Open the app in Telegram once to create it — the vault still works on this device.'
      ),
    });
    return;
  }
  if (e instanceof AccountGoneError) {
    setStatus({
      state: 'error',
      error: tr(
        'Tài khoản đồng bộ đã bị xóa (từ máy khác). Két trên máy này vẫn còn nhưng không đồng bộ nữa.',
        'The sync account was deleted (from another device). The vault on this device is still here but no longer syncs.'
      ),
    });
    return;
  }
  if (e instanceof V.VaultTamperedError || e instanceof V.VaultMismatchError) {
    // không tự thử lại: bản trên server không tin được — không gộp, không ghi đè
    setStatus({
      state: 'error',
      error:
        e instanceof V.VaultMismatchError
          ? e.message
          : tr(
              'Bản két trên server không qua kiểm tra toàn vẹn — không gộp vào máy này.',
              'The vault copy on the server failed its integrity check — it was not merged into this device.'
            ),
    });
    return;
  }
  const offline = e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const http = e instanceof HttpError ? e : null;
  setStatus(
    offline
      ? { state: 'offline', error: tr('Không kết nối được server — sẽ thử lại.', 'Cannot reach the server — will retry.') }
      : {
          state: 'error',
          error:
            http?.code === 'SERVER_FULL'
              ? tr('Server tạm hết chỗ cho file mới — sẽ thử lại sau.', 'The server is temporarily out of space for new files — will retry later.')
              : http?.status === 507
              ? tr(
                  'Hết dung lượng của gói — xóa bớt file hoặc nâng cấp trong Cài đặt → Dung lượng.',
                  'Your plan’s storage is full — delete some files or upgrade in Settings → Storage.'
                )
              : http?.status === 429
                ? tr('Server đang giới hạn tốc độ — sẽ thử lại.', 'The server is rate-limiting — will retry.')
                : http?.code === 'REGISTRATION_LIMIT'
                  ? tr('Hôm nay đã tạo quá nhiều tài khoản từ Telegram này.', 'Too many accounts were created from this Telegram account today.')
                  : tr('Đồng bộ lỗi — sẽ thử lại.', 'Sync failed — will retry.'),
        }
  );
  // lỗi phía client (4xx khác 408/429) thì thử lại cũng vậy — chờ lần mở két / bấm tay
  if (http && http.status >= 400 && http.status < 500 && http.status !== 408 && http.status !== 409 && http.status !== 429) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void syncNow(true), retryDelay);
  retryDelay = Math.min(retryDelay * 2, 120_000);
}

function schedulePush(): void {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void syncNow(true), 1_500);
}

const onVisible = () => {
  if (document.visibilityState === 'visible') void syncNow(true);
};
const onOnline = () => void syncNow(true);

/** Gọi khi két vừa mở (chỉ mục đã giải mã): bắt đầu đồng bộ nền. */
export function startSync(): void {
  if (!SYNC_ORIGIN || active) return;
  // két phụ (két giả) chỉ nằm trên máy: không đồng bộ, nhưng trông như vừa đồng bộ xong
  if (V.isDecoy()) {
    setStatus({ state: 'idle', error: '', lastSyncAt: status.lastSyncAt ?? Date.now() });
    // mỗi lần ghi: "Đang đồng bộ…" một lúc rồi cập nhật giờ, như két thật
    V.setOnSaved(() => {
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        setStatus({ state: 'syncing', error: '' });
        pushTimer = setTimeout(() => setStatus({ state: 'idle', error: '', lastSyncAt: Date.now() }), 900 + Math.random() * 900);
      }, 1500);
    });
    return;
  }
  active = true;
  V.setOnSaved(schedulePush);
  V.setRemoteBlobSource(downloadBlob);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  // kéo thay đổi từ máy khác định kỳ khi đang mở app
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow(true);
  }, 60_000);
  void syncNow();
}

/** Gọi khi khóa két: dừng mọi thứ, bỏ phiên đăng nhập khỏi RAM. */
export function stopSync(): void {
  active = false;
  V.setOnSaved(null);
  V.setRemoteBlobSource(null);
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('online', onOnline);
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  clearInterval(pollTimer);
  token = null;
  tokenUntil = 0;
  lastGc = 0;
  retryDelay = 5_000;
  setStatus({ state: SYNC_ORIGIN ? 'idle' : 'off', error: '' });
}

/**
 * Máy mới chưa có két: đăng nhập bằng khóa dẫn từ 12 từ, lấy két trên server về máy.
 * null = 12 từ này chưa có tài khoản / chưa có két trên server.
 * Bí mật đăng nhập chỉ sống trong hàm này, xóa ngay sau khi ký.
 */
export async function restoreFromServer(seed: string): Promise<V.VaultRecord | null> {
  if (!SYNC_ORIGIN) return null;
  const secret = await deriveAuthSecret(seed);
  try {
    const sign: Signer = (purpose, nonce) => signAuthChallenge(secret, purpose, SYNC_ORIGIN, nonce);
    if ((await signIn(sign, false)) === 'no-account') return null;
  } finally {
    secret.fill(0);
  }
  const res = await request('/api/vault');
  if (res.status === 404) return null;
  if (!res.ok) throw await httpError(res);
  return V.importRemoteVault(await res.json());
}

/* --------------------------- gói dung lượng --------------------------- */

export type PlanId = 'free' | 'plus' | 'pro';

export interface StorageProduct {
  id: string;
  plan: 'plus' | 'pro';
  period: 'day' | 'month' | 'year';
  stars: number;
  bytes: number;
}

export interface StorageInfo {
  plan: PlanId;
  until: number | null;
  plans: { plus?: number; pro?: number };
  quota: number;
  used: number;
  lockedBytes: number;
  lockedCount: number;
  locked: string[];
  freeQuota: number;
  maxFileBytes: number;
  payments: boolean;
  products: StorageProduct[];
}

/** Gói + dung lượng của tài khoản. null = chưa nối server / chưa có tài khoản / server cũ chưa có gói. */
export async function getStorage(): Promise<StorageInfo | null> {
  if (!SYNC_ORIGIN) return null;
  if (V.isDecoy()) return decoyStorage();
  if ((await ensureSession(false)) === 'no-account') return null;
  const res = await authed('/api/account/storage');
  if (res.status === 404) return null;
  if (!res.ok) throw await httpError(res);
  const info = (await res.json()) as StorageInfo;
  rememberPlans(info);
  return info;
}

/*
 * Két phụ: Cài đặt → Dung lượng hiện gói miễn phí với đúng dung lượng của két phụ. Bảng giá / hạn mức
 * lấy từ lần két chính hỏi server gần nhất (chỉ số chung, không có gói hay dung lượng thật của bạn).
 */
const PLANS_KEY = 'ketkin.plans.v1';
type PlanCatalog = Pick<StorageInfo, 'plans' | 'freeQuota' | 'maxFileBytes' | 'payments' | 'products'>;
function rememberPlans(i: StorageInfo): void {
  const c: PlanCatalog = { plans: i.plans, freeQuota: i.freeQuota, maxFileBytes: i.maxFileBytes, payments: i.payments, products: i.products };
  try {
    localStorage.setItem(PLANS_KEY, JSON.stringify(c));
  } catch {
    /* hết chỗ: thôi */
  }
}
function decoyStorage(): StorageInfo {
  let c: Partial<PlanCatalog> = {};
  try {
    c = JSON.parse(localStorage.getItem(PLANS_KEY) || '{}') as Partial<PlanCatalog>;
  } catch {
    /* dùng mặc định */
  }
  const freeQuota = typeof c.freeQuota === 'number' ? c.freeQuota : 2 * 1024 ** 3;
  return {
    plan: 'free',
    until: null,
    plans: c.plans ?? {},
    quota: freeQuota,
    used: V.approxUsedBytes(),
    lockedBytes: 0,
    lockedCount: 0,
    locked: [],
    freeQuota,
    maxFileBytes: typeof c.maxFileBytes === 'number' ? c.maxFileBytes : 300 * 1024 ** 2,
    payments: c.payments ?? false,
    products: c.products ?? [],
  };
}

/** Tạo hóa đơn Telegram Stars cho 1 sản phẩm; app mở bằng tg.openInvoice(slug). */
export async function createInvoice(product: string): Promise<{ link: string; slug: string | null }> {
  const res = await authed('/api/billing/invoice', { method: 'POST', json: { product } });
  if (!res.ok) throw await httpError(res);
  return (await res.json()) as { link: string; slug: string | null };
}

/** File đang tạm khóa vì két vượt hạn mức gói hiện tại (hết hạn chưa gia hạn). */
export function isLockedError(e: unknown): boolean {
  return e instanceof HttpError && e.code === 'LOCKED';
}

/**
 * Xóa tài khoản trên server (két + mọi file + khóa công khai). Server đòi chữ ký "delete"
 * MỚI — token một mình không đủ. Chưa từng có tài khoản thì không có gì để xóa.
 */
export async function deleteRemoteAccount(): Promise<void> {
  if (!SYNC_ORIGIN || V.isDecoy()) return; // két phụ không có gì trên server
  if ((await ensureSession(false)) === 'no-account') return;
  for (let attempt = 0; attempt < 2; attempt++) {
    const nonce = await challenge('delete');
    const { sig } = V.signAuth('delete', SYNC_ORIGIN, nonce);
    const res = await request('/api/vault', { method: 'DELETE', headers: { 'X-Ketkin-Proof': `${nonce}.${sig}` } });
    if (res.ok) return;
    if (res.status === 401 && attempt === 0) {
      token = null;
      if ((await ensureSession(false)) === 'no-account') return;
      continue;
    }
    throw await httpError(res);
  }
}

/* ------------------- chuyển file sang trình duyệt ngoài ------------------- */
/*
 * Telegram trên điện thoại không cho web app tải file về máy. Gửi BẢN MÃ HÓA (khóa dùng một lần,
 * lib/handoff.ts) lên server giữ tạm 10 phút; trang /dl mở trong Chrome / Safari lấy về và giải
 * mã ngay trên máy. Server không có khóa (khóa nằm sau dấu # của link).
 */

/** Gửi bản mã hóa, trả id (cần đăng nhập như đồng bộ). ttl (giây): 600 / 3600 / 86400 / 604800. */
export async function uploadHandoff(body: Blob, ttl?: number): Promise<string> {
  if (!syncEnabled()) throw new HttpError(503, 'NO_SERVER');
  const res = await authed(`/api/handoff${ttl ? `?ttl=${ttl}` : ''}`, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } });
  if (!res.ok) throw await httpError(res);
  const id = ((await res.json()) as { id?: unknown }).id;
  if (typeof id !== 'string') throw new HttpError(502, 'BAD_HANDOFF');
  return id;
}

/** Trang /dl, /s: lấy bản mã hóa (không cần đăng nhập — id ngẫu nhiên 128 bit). Server xóa ngay sau khi gửi. */
export async function fetchHandoff(id: string): Promise<ArrayBuffer> {
  const res = await request(`/api/handoff/${encodeURIComponent(id)}`, { auth: false });
  if (!res.ok) throw await httpError(res);
  return res.arrayBuffer();
}

/** Trang /dl: giải mã xong thì xóa luôn bản trên server (không chờ hết 10 phút). */
export function dropHandoff(id: string): void {
  void request(`/api/handoff/${encodeURIComponent(id)}`, { method: 'DELETE', auth: false }).catch(() => {});
}

// phễu đếm ẩn danh: ở lib/funnel.ts (nhẹ, trang giới thiệu nạp được mà không kéo theo két / mã hóa)
export { rememberSource, reportSource, reportStep, reportAppVisit, type FunnelStep } from './funnel';
