/**
 * Kiểm tra mật khẩu đã nằm trong các vụ lộ dữ liệu chưa — dịch vụ Pwned Passwords của Have I Been
 * Pwned (https://haveibeenpwned.com/Passwords), theo cách "k-anonymity":
 *   1. băm SHA-1 mật khẩu NGAY TRÊN MÁY
 *   2. chỉ gửi 5 ký tự đầu của mã băm (vd "21BD1") — khoảng 1 triệu mật khẩu khác nhau có chung
 *      5 ký tự đó, dịch vụ không biết bạn hỏi mật khẩu nào
 *   3. dịch vụ trả về mọi đuôi mã băm có 5 ký tự đầu như vậy (vài trăm dòng); so đuôi trên máy
 * Gửi kèm "Add-Padding: true": câu trả lời được độn thêm dòng giả (số lần = 0) cho cùng cỡ → người
 * nhìn đường truyền cũng không đoán được 5 ký tự đó từ độ dài.
 * Không gửi gì khác: không mật khẩu, không tên đăng nhập, không tên mục, không mã tài khoản. Chỉ chạy
 * khi người dùng bấm kiểm tra (không tự chạy nền).
 *
 * Không có DOM: chạy được cả trong Node (scripts/test-pwned.mjs).
 */

export const PWNED_ORIGIN = 'https://api.pwnedpasswords.com';

const HEX = '0123456789ABCDEF';

export async function sha1Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
  let out = '';
  for (const b of d) out += HEX[b >> 4] + HEX[b & 15];
  return out;
}

/** Đọc câu trả lời "ĐUÔI:SỐ_LẦN" từng dòng → số lần của đúng đuôi cần tìm (0 = không có). */
export function countInRange(body: string, suffix: string): number {
  const want = suffix.toUpperCase();
  for (const line of body.split('\n')) {
    const i = line.indexOf(':');
    if (i !== 35) continue; // đuôi SHA-1 luôn 35 ký tự hex
    if (line.slice(0, 35).toUpperCase() !== want) continue;
    const n = parseInt(line.slice(36).trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : 0; // dòng độn có số lần 0
  }
  return 0;
}

export class PwnedError extends Error {
  readonly kind: 'offline' | 'rate' | 'server';
  constructor(kind: 'offline' | 'rate' | 'server', message: string) {
    super(message);
    this.kind = kind;
  }
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

// câu trả lời theo 5 ký tự đầu, giữ trong RAM tới khi khóa két (kiểm cả két = ít lượt gọi hơn)
const rangeCache = new Map<string, Promise<string>>();

/** Quên các câu trả lời đã nhận (khóa két). */
export function forgetPwnedCache(): void {
  rangeCache.clear();
}

function fetchRange(prefix: string, fetchFn: FetchFn, timeoutMs: number): Promise<string> {
  let p = rangeCache.get(prefix);
  if (!p) {
    p = (async () => {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res: Response;
      try {
        res = await fetchFn(`${PWNED_ORIGIN}/range/${prefix}`, {
          headers: { 'Add-Padding': 'true' },
          // không gửi cookie / Referer: dịch vụ không cần biết ai, từ trang nào
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: ctl.signal,
        });
      } catch {
        throw new PwnedError('offline', 'offline');
      } finally {
        clearTimeout(timer);
      }
      if (res.status === 429) throw new PwnedError('rate', 'HTTP 429');
      if (!res.ok) throw new PwnedError('server', `HTTP ${res.status}`);
      return res.text();
    })();
    rangeCache.set(prefix, p);
    // lỗi thì không giữ — lần sau hỏi lại
    p.catch(() => rangeCache.delete(prefix));
  }
  return p;
}

/**
 * Mật khẩu này đã lộ bao nhiêu lần (0 = không thấy trong các vụ lộ đã biết). Ném PwnedError khi
 * không hỏi được (mất mạng, dịch vụ lỗi).
 */
export async function pwnedCount(
  password: string,
  opts: { fetchFn?: FetchFn; timeoutMs?: number } = {}
): Promise<number> {
  if (!password) return 0;
  const h = await sha1Hex(password);
  const body = await fetchRange(h.slice(0, 5), opts.fetchFn ?? ((u, i) => fetch(u, i)), opts.timeoutMs ?? 15_000);
  return countInRange(body, h.slice(5));
}
