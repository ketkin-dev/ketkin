/**
 * Phễu đếm ẩn danh (nguồn quảng cáo + các bước của người dùng mới). Tách khỏi lib/sync.ts để
 * trang giới thiệu gọi được mà không nạp phần két. Server: server/src/routes/stats.js.
 */
import { SYNC_ORIGIN } from './apiOrigin';

/**
 * Báo server 1 lượt mở từ link nguồn (quảng cáo) — server chỉ cộng 1 vào con số của nguồn đó,
 * không lưu là ai (server/src/routes/stats.js). Mỗi máy chỉ báo 1 lần cho mỗi nguồn. Lỗi thì thôi.
 */
const sourcesSent = new Set<string>();
const FIRST_SRC_KEY = 'ketkin.src.first.v1';
/**
 * Nhớ nguồn ĐẦU TIÊN của máy này để các bước phễu (reportStep) mang theo. Gọi lúc nạp trang,
 * TRƯỚC lần render đầu: effect của component con (Landing) chạy trước effect của App.
 */
export function rememberSource(src: string): void {
  src = src.toLowerCase();
  try {
    if (/^[a-z0-9_]{1,24}$/.test(src) && !localStorage.getItem(FIRST_SRC_KEY)) localStorage.setItem(FIRST_SRC_KEY, src);
  } catch {
    /* máy chặn localStorage thì thôi */
  }
}
export function reportSource(src: string): void {
  src = src.toLowerCase();
  // React dev (StrictMode) chạy effect 2 lần: chặn gửi trùng trong cùng lần nạp trang
  if (!SYNC_ORIGIN || !/^[a-z0-9_]{1,24}$/.test(src) || sourcesSent.has(src)) return;
  sourcesSent.add(src);
  const KEY = 'ketkin.src.v1';
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(KEY) || '[]') as string[];
    if (!Array.isArray(seen)) seen = [];
  } catch {
    /* hỏng thì coi như chưa báo */
  }
  if (seen.includes(src)) return;
  fetch(`${SYNC_ORIGIN}/api/stats/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ src }),
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })
    .then((res) => {
      if (!res.ok) return;
      try {
        localStorage.setItem(KEY, JSON.stringify([...seen, src].slice(-50)));
      } catch {
        /* máy chặn localStorage thì thôi */
      }
    })
    .catch(() => {});
}

/**
 * Phễu người dùng mới: web (mở trang giới thiệu) → cta (bấm sang Telegram) → app (vào màn két:
 * Telegram hoặc trình duyệt) → vault (tạo két) → item (lưu món đầu tiên). Server chỉ cộng 1 vào con số của
 * (bước, nguồn, ngày) — không biết là ai (server/src/routes/stats.js). Mỗi máy báo mỗi bước
 * 1 lần, kèm nguồn đầu tiên đã nhớ (không có → server ghi "truc_tiep"). Lỗi thì thôi.
 * sendBeacon: gửi được cả khi trang đang chuyển đi, thân text/plain nên không cần hỏi CORS trước.
 */
export type FunnelStep = 'web' | 'cta' | 'app' | 'vault' | 'item' | 'd1';
const stepsSent = new Set<FunnelStep>();
export function reportStep(step: FunnelStep): void {
  if (!SYNC_ORIGIN || stepsSent.has(step)) return;
  stepsSent.add(step);
  const KEY = 'ketkin.funnel.v1';
  let seen: string[] = [];
  let src = '';
  try {
    seen = JSON.parse(localStorage.getItem(KEY) || '[]') as string[];
    if (!Array.isArray(seen)) seen = [];
    src = localStorage.getItem(FIRST_SRC_KEY) || '';
  } catch {
    /* hỏng thì coi như chưa báo */
  }
  if (seen.includes(step)) return;
  const body = JSON.stringify(src ? { step, src } : { step });
  const url = `${SYNC_ORIGIN}/api/stats/step`;
  let sent = false;
  try {
    sent = typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url, body);
  } catch {
    /* thử fetch */
  }
  if (!sent) {
    fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => {});
  }
  try {
    localStorage.setItem(KEY, JSON.stringify([...seen, step]));
  } catch {
    /* máy chặn localStorage thì thôi */
  }
}

/**
 * Vào màn két: bước "app" (lần đầu) và "d1" (quay lại đúng ngày hôm sau lần đầu — đo giữ chân
 * ngày 1). Máy tự nhớ ngày vào lần đầu (UTC, cùng cách server chia ngày); server chỉ thấy con số.
 */
export function reportAppVisit(): void {
  reportStep('app');
  const KEY = 'ketkin.firstday.v1';
  const today = new Date().toISOString().slice(0, 10);
  let first = '';
  try {
    first = localStorage.getItem(KEY) || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(first)) {
      localStorage.setItem(KEY, today);
      return;
    }
  } catch {
    return;
  }
  if (today === new Date(Date.parse(first) + 86_400_000).toISOString().slice(0, 10)) reportStep('d1');
}
