/**
 * Chuyển file đã giải mã sang trình duyệt ngoài (Chrome / Safari) — Telegram trên điện thoại
 * không cho web app tải file về máy.
 *
 *   1. Gói các file thành 1 khối: "KKH1" | độ dài phần đầu (u32) | phần đầu JSON | nội dung nối liền.
 *   2. Mã hóa cả khối bằng AES-256-GCM với một khóa NGẪU NHIÊN DÙNG MỘT LẦN (không liên quan khóa két).
 *   3. Gửi bản mã hóa lên server (/api/handoff, tự xóa sau 10 phút) → nhận id.
 *   4. Mở https://ketkin.app/dl#<id>.<khóa> trong trình duyệt ngoài. Phần sau dấu # không bao giờ
 *      được gửi lên server → server chỉ có ciphertext; trang /dl giải mã ngay trên điện thoại.
 */

/** Đang ở trang /dl hoặc /s (App.tsx chọn trang theo cái này; components/Handoff.tsx là trang đó). */
export const onHandoffPage = location.pathname === '/dl' || location.pathname === '/s';

export interface HandoffFile {
  name: string;
  /** thư mục trong két (vd "122" hoặc "A/B"), '' nếu không có */
  dir: string;
  mime: string;
  blob: Blob;
}

const MAGIC = [0x4b, 0x4b, 0x48, 0x31]; // KKH1
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64u(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** Gói + mã hóa. Trả bản gửi lên server (iv | ciphertext) và khóa (base64url) để đặt sau dấu #. */
export async function sealHandoff(files: HandoffFile[], msg = ''): Promise<{ body: Blob; key: string }> {
  // msg: lời nhắn / ghi chú / tài khoản dạng chữ của "Gửi tự hủy" — nằm TRONG khối mã hóa
  const head = new TextEncoder().encode(
    JSON.stringify({ v: 1, ...(msg ? { t: msg } : {}), files: files.map((f) => ({ n: f.name, d: f.dir, m: f.mime, s: f.blob.size })) })
  );
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, head.length);
  const plain = await new Blob([new Uint8Array(MAGIC), len, head, ...files.map((f) => f.blob)]).arrayBuffer();

  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return { body: new Blob([iv, ct], { type: 'application/octet-stream' }), key: b64u(raw) };
}

/** Giải mã + mở gói (trang /dl, /s). Sai khóa / bị sửa → AES-GCM báo lỗi. */
export async function openHandoff(data: ArrayBuffer, keyB64: string): Promise<{ files: HandoffFile[]; msg: string }> {
  const raw = unb64u(keyB64);
  if (raw.length !== 32 || data.byteLength < 28) throw new Error('bad handoff');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(data, 0, 12) }, key, new Uint8Array(data, 12))
  );
  if (!MAGIC.every((b, i) => plain[i] === b)) throw new Error('bad handoff');
  const hl = new DataView(plain.buffer, plain.byteOffset + 4, 4).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(plain.subarray(8, 8 + hl))) as {
    t?: unknown;
    files?: { n?: unknown; d?: unknown; m?: unknown; s?: unknown }[];
  };
  let off = 8 + hl;
  const out: HandoffFile[] = [];
  for (const f of head.files ?? []) {
    const size = Number(f.s);
    if (!Number.isSafeInteger(size) || size < 0 || off + size > plain.length) throw new Error('bad handoff');
    const mime = typeof f.m === 'string' ? f.m : 'application/octet-stream';
    out.push({
      name: typeof f.n === 'string' ? f.n : 'file',
      dir: typeof f.d === 'string' ? f.d : '',
      mime,
      blob: new Blob([plain.subarray(off, off + size)], { type: mime }),
    });
    off += size;
  }
  return { files: out, msg: typeof head.t === 'string' ? head.t : '' };
}

/** "#<id>.<khóa>" → phần id và khóa; sai dạng → null. */
export function parseHandoffHash(hash: string): { id: string; key: string } | null {
  const m = /^#?([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(hash);
  return m ? { id: m[1], key: m[2] } : null;
}

/**
 * Ngôn ngữ két đang dùng, gửi theo link /dl?lang=en|vi (Chrome không chung bộ nhớ với Telegram).
 * Đọc lúc nạp module, TRƯỚC khi components/Handoff.tsx xóa link khỏi thanh địa chỉ.
 */
export const handoffLang: 'vi' | 'en' | null = (() => {
  if (!onHandoffPage) return null;
  const l = new URLSearchParams(location.search).get('lang');
  return l === 'en' || l === 'vi' ? l : null;
})();
