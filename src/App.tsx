import { lazy, Suspense, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import Landing from './components/Landing';
import TopBar from './components/TopBar';
import { handoffLang, onHandoffPage } from './lib/handoff';
import { setLibLang } from './lib/i18n';
import { inTelegram as openedInTelegram, tg, tgStartParam } from './lib/telegram';
import { rememberSource, reportAppVisit, reportSource } from './lib/funnel';
import { readTheme, type Theme } from './lib/theme';
import { FRAME_CLASS, PANE_CLASS } from './lib/frame';
import { verifiedChunks } from './lib/lazyChunks';

/**
 * Phần két (mã hóa, đồng bộ, Argon2…) và trang /dl nạp thành file JS riêng: người chỉ xem trang
 * giới thiệu không phải tải chúng. Vào két lần đầu (bấm "Mở két", mở trong Telegram, người đã có
 * két) mới nạp — có kiểm mã băm như file JS chính (lib/lazyChunks.ts).
 */
const AppProto = lazy(() => verifiedChunks().then(() => import('./components/AppProto')).catch(loadFailed));
const Handoff = lazy(() => verifiedChunks().then(() => import('./components/Handoff')).catch(loadFailed));

/** Không nạp được phần két (mất mạng, hoặc file bị sửa nên trình duyệt chặn). */
function loadFailed() {
  return {
    default: function LoadFailed({ lang }: { lang: Lang }) {
      const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
      return (
        <div className="grid h-full place-items-center p-6 text-center">
          <div className="max-w-sm">
            <p className="text-[0.92rem] text-text-main">
              {t('Không tải được KetKin. Kiểm tra mạng rồi tải lại trang.', 'Could not load KetKin. Check your connection and reload the page.')}
            </p>
            <button onClick={() => location.reload()} className="btn btn-primary mx-auto mt-4">
              {t('Tải lại', 'Reload')}
            </button>
          </div>
        </div>
      );
    },
  };
}

type Lang = 'vi' | 'en';
type View = 'landing' | 'app';

/**
 * Mở trong Telegram (Mini App) → vào thẳng app. Telegram gửi initData qua #tgWebAppData.
 * KHÔNG đổi location.hash ở đâu cả: lib/sync.ts còn đọc initData ở đó lúc tạo tài khoản.
 */
function inTelegram(): boolean {
  return openedInTelegram;
}

/** Nguồn của lần mở này: Telegram ?startapp=<nguồn>, web ?src=<nguồn>; nhớ ngay, trước lần render đầu. */
const openSrc = tgStartParam || (onHandoffPage ? '' : new URLSearchParams(location.search).get('src') || '');
rememberSource(openSrc);

/** Màu thật của một biến CSS / nền trang, dạng #rrggbb (Telegram chỉ nhận dạng này). */
function cssHex(value: string): string {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
  return m ? '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : '';
}

/** Trình duyệt đã có két (người quay lại) → vào thẳng app; khách mới → trang giới thiệu. */
function firstView(): View {
  if (inTelegram()) return 'app';
  try {
    if (localStorage.getItem('ketkin.app.v1')) return 'app';
  } catch {
    /* không đọc được localStorage thì cứ cho xem giới thiệu */
  }
  return 'landing';
}

function readLang(): Lang {
  if (handoffLang) return handoffLang; // trang /dl mở từ két: theo ngôn ngữ két đang dùng
  try {
    return localStorage.getItem('ketkin.lang') === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
}

/** Chỉ nhớ khi người dùng tự chọn; chưa chọn thì lần sau vẫn theo Telegram / mặc định. */
function saveTheme(t: Theme) {
  try {
    localStorage.setItem('ketkin.theme', t);
  } catch {
    /* máy chặn localStorage thì thôi */
  }
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [lang, setLang] = useState<Lang>(readLang);
  const [view, setView] = useState<View>(firstView);
  // két đã nạp lần nào chưa: nạp rồi thì giữ gắn (ẩn) khi qua lại trang giới thiệu
  const [appMounted, setAppMounted] = useState(() => view === 'app');
  if (view === 'app' && !appMounted) setAppMounted(true);
  const [telegram] = useState(inTelegram);
  // thông báo lỗi trong lib/*.ts đọc ngôn ngữ từ đây; đặt ngay lúc render để con đọc đúng
  setLibLang(lang);
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);

  useEffect(() => {
    tg.start();
    // mở từ link quảng cáo: Telegram ?startapp=<nguồn>, web ?src=<nguồn> — chỉ đếm số (lib/sync.ts)
    if (openSrc) reportSource(openSrc);
  }, []);

  // phễu: lần đầu vào màn két trên máy này (Telegram, hoặc trình duyệt sau trang giới thiệu),
  // và quay lại đúng ngày hôm sau (D1)
  useEffect(() => {
    if (view === 'app' && !onHandoffPage) reportAppVisit();
  }, [view]);

  useEffect(() => {
    applyTheme(theme);
    // thanh tiêu đề + nền của Telegram theo màu giao diện app
    const css = getComputedStyle(document.documentElement);
    tg.setColors(cssHex(css.getPropertyValue('--c-surface-deep')), cssHex(css.getPropertyValue('--c-body')));
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('ketkin.lang', lang);
    } catch {
      /* máy chặn localStorage thì thôi */
    }
  }, [lang]);

  const loading = (
    <div className="grid h-full place-items-center text-text-dark">
      <Loader2 size={22} className="animate-spin" aria-label={t('Đang tải…', 'Loading…')} />
    </div>
  );

  return (
    <div className={FRAME_CLASS} style={{ paddingTop: 'var(--tg-top, 0px)' }}>
      <TopBar
        lang={lang}
        theme={theme}
        view={view}
        telegram={telegram}
        handoff={onHandoffPage}
        onView={setView}
        onToggleLang={() => setLang(lang === 'vi' ? 'en' : 'vi')}
        onToggleTheme={() => {
          const next = theme === 'light' ? 'dark' : 'light';
          saveTheme(next);
          setTheme(next);
        }}
      />

      {/* /dl: nhận file chuyển từ KetKin trên điện thoại — không mở két, không gắn app */}
      {onHandoffPage && (
        <Suspense fallback={loading}>
          <Handoff lang={lang} />
        </Suspense>
      )}
      {/* app vẫn gắn (ẩn) khi xem giới thiệu: két đang mở không bị khóa / mất nháp khi qua lại */}
      {!onHandoffPage && appMounted && (
        <div className={view === 'app' ? PANE_CLASS : 'hidden'}>
          <Suspense fallback={loading}>
            <AppProto lang={lang} />
          </Suspense>
        </div>
      )}
      {!onHandoffPage && view === 'landing' && (
        <div className={PANE_CLASS}>
          <Landing lang={lang} onOpenApp={() => setView('app')} />
        </div>
      )}
    </div>
  );
}
