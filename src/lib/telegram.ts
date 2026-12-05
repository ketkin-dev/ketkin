/**
 * Cầu nối tối thiểu với Telegram Mini App.
 *
 * Không dùng telegram-web-app.js của Telegram: file đó 128 KB, không ghi giấy phép, và có đường
 * để trang web.telegram.org chèn CSS tùy ý vào app. Ở đây chỉ làm đúng mấy việc app cần, theo
 * giao thức sự kiện của Telegram (https://core.telegram.org/api/web-events), cùng cách gửi/nhận
 * như file gốc:
 *   gửi : TelegramWebviewProxy.postEvent (app điện thoại / máy tính)
 *         | window.external.notify (app Windows cũ)
 *         | postMessage lên trang cha, CHỈ tới https://web.telegram.org (bản web)
 *   nhận: window.Telegram.WebView.receiveEvent (app) | message từ đúng https://web.telegram.org
 *
 * Mở ngoài Telegram thì mọi hàm là no-op. Không đụng location.hash (lib/sync.ts đọc initData ở đó).
 */

const WEB_ORIGIN = 'https://web.telegram.org';

type Handler = (data: unknown) => void;
type Win = Window & {
  TelegramWebviewProxy?: { postEvent: (type: string, data: string) => void };
  external?: { notify?: (data: string) => void };
  Telegram?: { WebView?: Record<string, unknown> } & Record<string, unknown>;
  TelegramGameProxy?: { receiveEvent: (type: string, data: unknown) => void };
  TelegramGameProxy_receiveEvent?: (type: string, data: unknown) => void;
};
const w = window as Win;

function readHash(): URLSearchParams {
  try {
    return new URLSearchParams(location.hash.slice(1));
  } catch {
    return new URLSearchParams();
  }
}

const params = readHash();
/** Đang chạy trong Telegram (Telegram gắn #tgWebApp… vào URL lúc mở Mini App). */
export const inTelegram: boolean = /(^|[#&])tgWebApp/.test(location.hash);
/** Loại app Telegram đang mở Mini App: 'tdesktop', 'android', 'ios', 'weba'… ('' khi ngoài Telegram). */
export const tgPlatform: string = inTelegram ? params.get('tgWebAppPlatform') || '' : '';
const version = params.get('tgWebAppVersion') || '6.0';
const isIframe = (() => {
  try {
    return window.parent != null && window !== window.parent;
  } catch {
    return false;
  }
})();

function versionAtLeast(want: string): boolean {
  const a = version.split('.').map(Number);
  const b = want.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}

function post(type: string, data: unknown = ''): void {
  if (!inTelegram) return;
  try {
    if (w.TelegramWebviewProxy !== undefined) {
      w.TelegramWebviewProxy.postEvent(type, JSON.stringify(data));
    } else if (w.external && 'notify' in w.external && typeof w.external.notify === 'function') {
      w.external.notify(JSON.stringify({ eventType: type, eventData: data }));
    } else if (isIframe) {
      window.parent.postMessage(JSON.stringify({ eventType: type, eventData: data }), WEB_ORIGIN);
    }
  } catch {
    /* Telegram cũ không hiểu sự kiện này: bỏ qua */
  }
}

const handlers = new Map<string, Set<Handler>>();

function receive(type: string, data: unknown): void {
  handlers.get(type)?.forEach((h) => {
    try {
      h(data);
    } catch {
      /* một handler lỗi không làm hỏng các handler khác */
    }
  });
}

function on(type: string, h: Handler): () => void {
  let set = handlers.get(type);
  if (!set) handlers.set(type, (set = new Set()));
  set.add(h);
  return () => set.delete(h);
}

if (inTelegram) {
  w.Telegram = w.Telegram || {};
  w.Telegram.WebView = { ...(w.Telegram.WebView || {}), receiveEvent: receive };
  // các bản app cũ gọi qua tên này
  w.TelegramGameProxy = { receiveEvent: receive };
  w.TelegramGameProxy_receiveEvent = receive;

  if (isIframe) {
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent || e.origin !== WEB_ORIGIN) return;
      let msg: { eventType?: unknown; eventData?: unknown };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (!msg || typeof msg.eventType !== 'string') return;
      if (msg.eventType === 'set_custom_style') return; // không cho trang cha chèn CSS
      if (msg.eventType === 'reload_iframe') {
        post('iframe_will_reload');
        location.reload();
        return;
      }
      receive(msg.eventType, msg.eventData);
    });
    post('iframe_ready', { reload_supported: true });
  }
}

/** Màu nền tối/sáng Telegram đang dùng (lấy từ tgWebAppThemeParams), để chọn giao diện lần đầu. */
export function telegramColorScheme(): 'light' | 'dark' | null {
  if (!inTelegram) return null;
  try {
    const theme = JSON.parse(params.get('tgWebAppThemeParams') || '{}') as { bg_color?: string };
    const m = /^#?([0-9a-f]{6})$/i.exec(theme.bg_color || '');
    if (!m) return null;
    const n = parseInt(m[1], 16);
    const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum < 0.5 ? 'dark' : 'light';
  } catch {
    return null;
  }
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
let backVisible: boolean | null = null;
let closingConfirm: boolean | null = null;

export const tg = {
  /** Báo Telegram app đã sẵn sàng (tắt màn chờ), mở hết chiều cao, tắt vuốt xuống để đóng. */
  start(): void {
    post('web_app_ready');
    post('web_app_expand');
    // vuốt danh sách xuống dễ đóng nhầm app giữa chừng; nút đóng của Telegram vẫn dùng bình thường
    if (versionAtLeast('7.7')) post('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
  },

  /** Thanh tiêu đề + nền của Telegram theo màu giao diện app. */
  setColors(header: string, background: string): void {
    if (HEX.test(header) && versionAtLeast('6.9')) post('web_app_set_header_color', { color: header });
    if (HEX.test(background) && versionAtLeast('6.1')) post('web_app_set_background_color', { color: background });
    if (HEX.test(background) && versionAtLeast('7.10')) post('web_app_set_bottom_bar_color', { color: background });
  },

  /** Hiện / ẩn nút Back trên thanh tiêu đề Telegram. */
  setBackButton(visible: boolean): void {
    if (!versionAtLeast('6.1') || backVisible === visible) return;
    backVisible = visible;
    post('web_app_setup_back_button', { is_visible: visible });
  },

  onBackButton(h: () => void): () => void {
    return on('back_button_pressed', h);
  },

  /** Mở được hóa đơn Telegram Stars ngay trong app (Telegram ≥ 6.1). */
  canOpenInvoice(): boolean {
    return inTelegram && versionAtLeast('6.1');
  },

  /**
   * Mở hóa đơn Stars (slug lấy từ link https://t.me/$slug). Xong khi Telegram báo đóng
   * hóa đơn: 'paid' | 'cancelled' | 'failed' | 'pending'.
   */
  openInvoice(slug: string): Promise<string> {
    return new Promise((resolve) => {
      const off = on('invoice_closed', (data) => {
        const d = (typeof data === 'string' ? safeJson(data) : data) as { slug?: unknown; status?: unknown } | null;
        if (d?.slug !== slug) return;
        off();
        resolve(typeof d.status === 'string' ? d.status : 'failed');
      });
      post('web_app_open_invoice', { slug });
    });
  },

  /** Hỏi lại trước khi đóng app (đang gõ dở / đang gửi). */
  setClosingConfirmation(need: boolean): void {
    if (!versionAtLeast('6.2') || closingConfirm === need) return;
    closingConfirm = need;
    post('web_app_setup_closing_behavior', { need_confirmation: need });
  },
};
