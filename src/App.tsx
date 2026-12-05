import { useEffect, useState } from 'react';
import { Sun, Moon, ArrowRight, Info } from 'lucide-react';
import AppProto from './components/AppProto';
import Landing from './components/Landing';
import { setLibLang } from './lib/i18n';

type Theme = 'light' | 'dark';
type Lang = 'vi' | 'en';
type View = 'landing' | 'app';

/**
 * Mở trong Telegram (Mini App) → vào thẳng app. Telegram gửi initData qua #tgWebAppData
 * (hoặc SDK nếu có). KHÔNG đổi location.hash ở đâu cả: lib/sync.ts còn đọc initData ở đó
 * lúc tạo tài khoản.
 */
function inTelegram(): boolean {
  try {
    const sdk = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData;
    return !!sdk || /(^|[#&])tgWebApp/.test(location.hash);
  } catch {
    return false;
  }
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
  try {
    return localStorage.getItem('ketkin.lang') === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

function readTheme(): Theme {
  try {
    return localStorage.getItem('ketkin.theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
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
  const [telegram] = useState(inTelegram);
  // thông báo lỗi trong lib/*.ts đọc ngôn ngữ từ đây; đặt ngay lúc render để con đọc đúng
  setLibLang(lang);
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('ketkin.lang', lang);
    } catch {
      /* máy chặn localStorage thì thôi */
    }
  }, [lang]);

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden">
      <div className="shrink-0 border-b border-line-soft bg-surface-deep">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <button
            onClick={() => setView('landing')}
            disabled={telegram}
            className="flex shrink-0 items-center gap-2 font-title text-[0.82rem] font-semibold tracking-[0.16em] text-text-light"
            aria-label={telegram ? 'KetKin' : t('Trang giới thiệu KetKin', 'KetKin home page')}
          >
            <img src="/favicon-32.png" alt="" width={20} height={20} className="rounded-[5px]" />
            KETKIN
          </button>
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {!telegram &&
              (view === 'landing' ? (
                <button
                  onClick={() => setView('app')}
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-primary-main px-3 py-1.5 text-[0.76rem] font-semibold text-[#04120c] transition hover:brightness-110"
                >
                  {t('Mở két', 'Open vault')} <ArrowRight size={13} />
                </button>
              ) : (
                <button
                  onClick={() => setView('landing')}
                  aria-label={t('Giới thiệu', 'About')}
                  title={t('Giới thiệu', 'About')}
                  className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[0.74rem] text-text-dark transition hover:bg-chip hover:text-text-light"
                >
                  <Info size={13} /> <span className="hidden sm:inline">{t('Giới thiệu', 'About')}</span>
                </button>
              ))}
            <button
              onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
              className="shrink-0 rounded-lg px-2 py-1.5 text-[0.72rem] font-semibold tracking-wide text-text-dark transition hover:bg-chip hover:text-text-light"
              title={lang === 'vi' ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
              aria-label={lang === 'vi' ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
              data-testid="lang-toggle"
            >
              {lang === 'vi' ? 'VI' : 'EN'}
            </button>
            <button
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-well-soft px-2.5 py-1.5 text-[0.76rem] text-text-main transition hover:bg-chip"
              title={theme === 'light' ? t('Đổi sang nền tối', 'Switch to dark background') : t('Đổi sang nền sáng', 'Switch to light background')}
              aria-label={theme === 'light' ? t('Đổi sang nền tối', 'Switch to dark background') : t('Đổi sang nền sáng', 'Switch to light background')}
              data-testid="theme-toggle"
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
              <span className="hidden sm:inline">{theme === 'light' ? t('Nền sáng', 'Light') : t('Nền tối', 'Dark')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* app vẫn gắn (ẩn) khi xem giới thiệu: két đang mở không bị khóa / mất nháp khi qua lại */}
      <div className={view === 'app' ? 'min-h-0 flex-1 overflow-hidden' : 'hidden'}>
        <AppProto lang={lang} />
      </div>
      {view === 'landing' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <Landing lang={lang} onOpenApp={() => setView('app')} />
        </div>
      )}
    </div>
  );
}
