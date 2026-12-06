import { useEffect, useState } from 'react';
import { Sun, Moon, ArrowRight, Info } from 'lucide-react';
import AppProto from './components/AppProto';
import Landing from './components/Landing';
import Handoff, { onHandoffPage } from './components/Handoff';
import { handoffLang } from './lib/handoff';
import { setLibLang } from './lib/i18n';
import { inTelegram as openedInTelegram, tg, tgStartParam } from './lib/telegram';
import { reportSource } from './lib/sync';
import { readTheme, type Theme } from './lib/theme';

type Lang = 'vi' | 'en';
type View = 'landing' | 'app';

/**
 * Mở trong Telegram (Mini App) → vào thẳng app. Telegram gửi initData qua #tgWebAppData.
 * KHÔNG đổi location.hash ở đâu cả: lib/sync.ts còn đọc initData ở đó lúc tạo tài khoản.
 */
function inTelegram(): boolean {
  return openedInTelegram;
}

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
  const [telegram] = useState(inTelegram);
  // thông báo lỗi trong lib/*.ts đọc ngôn ngữ từ đây; đặt ngay lúc render để con đọc đúng
  setLibLang(lang);
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);

  useEffect(() => {
    tg.start();
    // mở từ link quảng cáo: Telegram ?startapp=<nguồn>, web ?src=<nguồn> — chỉ đếm số (lib/sync.ts)
    const src = tgStartParam || (onHandoffPage ? '' : new URLSearchParams(location.search).get('src') || '');
    if (src) reportSource(src);
  }, []);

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

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden" style={{ paddingTop: 'var(--tg-top, 0px)' }}>
      <div className="hide-typing shrink-0 border-b border-line-soft bg-surface-deep">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <button
            onClick={() => setView('landing')}
            disabled={telegram}
            className="flex shrink-0 items-center gap-2 font-title text-[0.82rem] font-semibold tracking-[0.16em] text-text-light"
            aria-label={telegram ? 'KetKin' : t('Trang giới thiệu KetKin', 'KetKin home page')}
          >
            <img src="/brand/logo-transparent-512.png" alt="" width={24} height={24} />
            KETKIN
          </button>
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {!telegram &&
              !onHandoffPage &&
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
              onClick={() => {
                const next = theme === 'light' ? 'dark' : 'light';
                saveTheme(next);
                setTheme(next);
              }}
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

      {/* /dl: nhận file chuyển từ KetKin trên điện thoại — không mở két, không gắn app */}
      {onHandoffPage && <Handoff lang={lang} />}
      {/* app vẫn gắn (ẩn) khi xem giới thiệu: két đang mở không bị khóa / mất nháp khi qua lại */}
      {!onHandoffPage && (
        <div className={view === 'app' ? 'min-h-0 flex-1 overflow-hidden' : 'hidden'}>
          <AppProto lang={lang} />
        </div>
      )}
      {!onHandoffPage && view === 'landing' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <Landing lang={lang} onOpenApp={() => setView('app')} />
        </div>
      )}
    </div>
  );
}
