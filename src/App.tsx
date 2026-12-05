import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import AppProto from './components/AppProto';
import { setLibLang } from './lib/i18n';

type Theme = 'light' | 'dark';
type Lang = 'vi' | 'en';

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
          <span className="shrink-0 font-title text-[0.82rem] font-semibold tracking-[0.16em] text-text-light">
            KETKIN
          </span>
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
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

      <div className="min-h-0 flex-1 overflow-hidden">
        <AppProto lang={lang} />
      </div>
    </div>
  );
}
