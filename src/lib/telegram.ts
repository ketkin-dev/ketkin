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
/**
 * Tham số startapp của link mở Mini App (t.me/KetKinAppBot?startapp=fb → 'fb'), '' nếu không có.
 * Telegram gửi nó ở query (?tgWebAppStartParam=fb) và trong initData (start_param) — KHÔNG ở #.
 */
export const tgStartParam: string = (() => {
  if (!inTelegram) return '';
  try {
    return (
      new URLSearchParams(location.search).get('tgWebAppStartParam') ||
      params.get('tgWebAppStartParam') ||
      new URLSearchParams(params.get('tgWebAppData') || '').get('start_param') ||
      ''
    );
  } catch {
    return '';
  }
})();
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

/** Sự kiện của Telegram có khi là chuỗi JSON, có khi là object. */
function obj(data: unknown): Record<string, unknown> {
  const d = typeof data === 'string' ? safeJson(data) : data;
  return d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
}
const px = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);

// Toàn màn hình (Telegram ≥ 8.0). Lúc toàn màn hình Telegram vẽ nút của nó đè lên mép trên trang:
// đẩy app xuống đúng phần đó qua biến CSS --tg-top (App.tsx). Thường thì --tg-top = 0.
let fullscreen = params.get('tgWebAppFullscreen') === '1';
let safeTop = 0;
let contentTop = 0;
function applyTop(): void {
  document.documentElement.style.setProperty('--tg-top', fullscreen ? `${safeTop + contentTop}px` : '0px');
}
let backVisible: boolean | null = null;
let closingConfirm: boolean | null = null;

/* ---------- vân tay / Face ID: Telegram BiometricManager (Telegram ≥ 7.2) ---------- */

export type BioType = 'finger' | 'face' | 'unknown';
export interface BioInfo {
  available: boolean;
  type: BioType;
  accessRequested: boolean;
  accessGranted: boolean;
  tokenSaved: boolean;
}
let bioInfo: BioInfo | null = null;
function readBioInfo(data: unknown): BioInfo {
  const d = obj(data);
  const available = d.available === true;
  const requested = available && d.access_requested === true;
  return {
    available,
    type: available && (d.type === 'finger' || d.type === 'face') ? d.type : 'unknown',
    accessRequested: requested,
    accessGranted: requested && d.access_granted === true,
    tokenSaved: requested && d.token_saved === true,
  };
}
const bioSupported = () => inTelegram && versionAtLeast('7.2');
if (bioSupported()) on('biometry_info_received', (d) => (bioInfo = readBioInfo(d)));

/** Gửi 1 sự kiện rồi chờ đúng 1 lần sự kiện trả lời (null = hết giờ, Telegram không trả lời). */
function ask(send: string, data: unknown, reply: string, ms: number): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const off = on(reply, (d) => {
      off();
      clearTimeout(timer);
      resolve(obj(d));
    });
    const timer = setTimeout(() => {
      off();
      resolve(null);
    }, ms);
    post(send, data);
  });
}
const reasonOf = (r: string) => ({ reason: r.trim().slice(0, 128) });

/**
 * Kho khóa sinh trắc học của Telegram: mỗi bot 1 chuỗi (≤ 1024 ký tự) cất trong Keychain / Keystore
 * của máy, chỉ trả về sau khi quét vân tay / Face ID thành công. Ngoài Telegram (hoặc bản cũ): không có.
 */
export const biometry = {
  /** Thông tin sinh trắc học của máy (null = không hỗ trợ / Telegram không trả lời). */
  async info(): Promise<BioInfo | null> {
    if (!bioSupported()) return null;
    if (bioInfo) return bioInfo;
    const d = await ask('web_app_biometry_get_info', '', 'biometry_info_received', 4000);
    return d ? (bioInfo = readBioInfo(d)) : null;
  },

  /** Xin quyền dùng vân tay / Face ID (Telegram hỏi người dùng 1 lần). true = được phép. */
  async requestAccess(reason: string): Promise<boolean> {
    if (!bioSupported()) return false;
    const d = await ask('web_app_biometry_request_access', reasonOf(reason), 'biometry_info_received', 120_000);
    if (d) bioInfo = readBioInfo(d);
    return !!bioInfo?.accessGranted;
  },

  /** Quét vân tay / Face ID → chuỗi đã cất (null = hủy / thất bại). */
  async authenticate(reason: string): Promise<string | null> {
    if (!bioSupported()) return null;
    const d = await ask('web_app_biometry_request_auth', reasonOf(reason), 'biometry_auth_requested', 120_000);
    return d?.status === 'authorized' && typeof d.token === 'string' && d.token ? d.token : null;
  },

  /** Cất chuỗi mới vào kho ('' = xóa). true = Telegram báo đã cất / đã xóa. */
  async setToken(token: string): Promise<boolean> {
    if (!bioSupported() || token.length > 1024) return false;
    const d = await ask('web_app_biometry_update_token', { token }, 'biometry_token_updated', 120_000);
    const ok = d?.status === (token ? 'updated' : 'removed');
    if (ok && bioInfo) bioInfo = { ...bioInfo, tokenSaved: !!token };
    return ok;
  },

  /** Xóa khóa đã cất (tắt / quên máy / xóa két) — chỉ khi Telegram đang giữ một khóa. */
  async clear(): Promise<void> {
    if (bioInfo?.tokenSaved) await this.setToken('');
  },

  /** Mở cài đặt quyền của bot (người dùng từng bấm "Không cho phép"). */
  openSettings(): void {
    if (bioSupported()) post('web_app_biometry_open_settings');
  },
};

export const tg = {
  /** Báo Telegram app đã sẵn sàng (tắt màn chờ), mở hết chiều cao, tắt vuốt xuống để đóng. */
  start(): void {
    post('web_app_ready');
    post('web_app_expand');
    // vuốt danh sách xuống dễ đóng nhầm app giữa chừng; nút đóng của Telegram vẫn dùng bình thường
    if (versionAtLeast('7.7')) post('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
    if (inTelegram && versionAtLeast('8.0')) {
      on('fullscreen_changed', (d) => {
        fullscreen = obj(d).is_fullscreen === true;
        applyTop();
      });
      on('safe_area_changed', (d) => {
        safeTop = px(obj(d).top);
        applyTop();
      });
      on('content_safe_area_changed', (d) => {
        contentTop = px(obj(d).top);
        applyTop();
      });
      post('web_app_request_safe_area');
      post('web_app_request_content_safe_area');
      applyTop();
    }
  },

  /** Nút toàn màn hình: chỉ bày trên Telegram máy tính (Windows/Linux, macOS), bản ≥ 8.0. */
  canFullscreen(): boolean {
    return inTelegram && versionAtLeast('8.0') && (tgPlatform === 'tdesktop' || tgPlatform === 'macos');
  },

  isFullscreen(): boolean {
    return fullscreen;
  },

  setFullscreen(want: boolean): void {
    post(want ? 'web_app_request_fullscreen' : 'web_app_exit_fullscreen');
  },

  /** Báo khi vào / thoát toàn màn hình (kể cả khi người dùng thoát bằng phím của Telegram). */
  onFullscreenChanged(h: (isFull: boolean) => void): () => void {
    const offChanged = on('fullscreen_changed', (d) => h(obj(d).is_fullscreen === true));
    const offFailed = on('fullscreen_failed', (d) => {
      if (obj(d).error === 'ALREADY_FULLSCREEN') {
        fullscreen = true;
        applyTop();
      }
      h(fullscreen);
    });
    return () => {
      offChanged();
      offFailed();
    };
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

  /**
   * Mở link bằng trình duyệt ngoài (app Telegram không bị đóng). browser: 'chrome' | 'safari'…
   * — Telegram thử mở đúng trình duyệt đó nếu máy có. Ngoài Telegram: mở tab mới.
   */
  openLink(url: string, browser?: string): void {
    if (!inTelegram) {
      window.open(url, '_blank', 'noopener');
      return;
    }
    post('web_app_open_link', browser ? { url, try_browser: browser } : { url });
  },

  /**
   * Mở hộp "Chia sẻ" của Telegram (chọn chat để gửi link) — t.me/share/url. Ngoài Telegram: tab mới.
   */
  shareUrl(url: string, text = ''): void {
    const q = `url=${encodeURIComponent(url)}${text ? `&text=${encodeURIComponent(text)}` : ''}`;
    if (!inTelegram || !versionAtLeast('6.1')) {
      window.open(`https://t.me/share/url?${q}`, '_blank', 'noopener');
      return;
    }
    post('web_app_open_tg_link', { path_full: `/share/url?${q}` });
  },

  /** Quét mã QR bằng camera của Telegram — chỉ app điện thoại (Android / iOS), bản ≥ 6.4. */
  canScanQr(): boolean {
    return inTelegram && versionAtLeast('6.4') && (tgPlatform === 'android' || tgPlatform === 'android_x' || tgPlatform === 'ios');
  },

  /**
   * Mở camera quét QR; trả nội dung mã đầu tiên đọc được, null nếu người dùng đóng. Nội dung chỉ đi
   * từ Telegram vào app này (không qua mạng).
   */
  scanQr(text: string): Promise<string | null> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: string | null) => {
        if (done) return;
        done = true;
        offText();
        offClosed();
        resolve(v);
      };
      const offText = on('qr_text_received', (d) => {
        const data = obj(d).data;
        if (typeof data !== 'string' || !data) return;
        post('web_app_close_scan_qr_popup');
        finish(data);
      });
      const offClosed = on('scan_qr_popup_closed', () => finish(null));
      post('web_app_open_scan_qr_popup', { text: text.slice(0, 64) });
    });
  },

  /**
   * Như scanQr nhưng để camera mở, quét liên tiếp nhiều mã (vd Google Authenticator chia tài khoản
   * thành nhiều mã QR). onText trả true = đủ rồi, đóng camera. Xong (đóng) thì resolve.
   */
  scanQrMany(text: string, onText: (data: string) => boolean): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        offText();
        offClosed();
        resolve();
      };
      const offText = on('qr_text_received', (d) => {
        const data = obj(d).data;
        if (typeof data !== 'string' || !data || done) return;
        if (onText(data)) {
          post('web_app_close_scan_qr_popup');
          finish();
        }
      });
      const offClosed = on('scan_qr_popup_closed', () => finish());
      post('web_app_open_scan_qr_popup', { text: text.slice(0, 64) });
    });
  },

  /** Hỏi lại trước khi đóng app (đang gõ dở / đang gửi). */
  setClosingConfirmation(need: boolean): void {
    if (!versionAtLeast('6.2') || closingConfirm === need) return;
    closingConfirm = need;
    post('web_app_setup_closing_behavior', { need_confirmation: need });
  },
};
