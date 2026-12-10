import { Sun, Moon, ArrowRight, Info } from 'lucide-react';
import type { Theme } from '../lib/theme';

/**
 * Thanh trên cùng (logo, Mở két / Giới thiệu, ngôn ngữ, sáng/tối). Dùng chung cho App và bản HTML
 * dựng sẵn của trang giới thiệu (src/prerender.tsx) — hai bên phải ra cùng một khung, không thì
 * trang nháy khi React thay bản dựng sẵn.
 */
export default function TopBar({
  lang,
  theme,
  view,
  telegram,
  handoff,
  onView,
  onToggleLang,
  onToggleTheme,
}: {
  lang: 'vi' | 'en';
  theme: Theme;
  view: 'landing' | 'app';
  telegram: boolean;
  /** trang /dl, /s: không có nút qua lại giới thiệu / két */
  handoff: boolean;
  onView: (v: 'landing' | 'app') => void;
  onToggleLang: () => void;
  onToggleTheme: () => void;
}) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  return (
    <div className="hide-typing shrink-0 border-b border-line-soft bg-surface-deep">
      <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        <button
          onClick={() => onView('landing')}
          disabled={telegram}
          className="tap-44 flex shrink-0 items-center gap-2 font-title text-[0.82rem] font-semibold tracking-[0.16em] text-text-light"
          aria-label={telegram ? 'KetKin' : t('Trang giới thiệu KetKin', 'KetKin home page')}
        >
          <img src="/brand/logo-96.webp" alt="" width={24} height={24} />
          KETKIN
        </button>
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          {!telegram &&
            !handoff &&
            (view === 'landing' ? (
              <button
                onClick={() => onView('app')}
                className="tap-44 flex shrink-0 items-center gap-1 rounded-xl bg-primary-main px-3 py-1.5 text-[0.76rem] font-semibold text-[#04120c] transition hover:brightness-110"
              >
                {t('Mở két', 'Open vault')} <ArrowRight size={13} />
              </button>
            ) : (
              <button
                onClick={() => onView('landing')}
                aria-label={t('Giới thiệu', 'About')}
                title={t('Giới thiệu', 'About')}
                className="tap-44 flex shrink-0 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[0.74rem] text-text-dark transition hover:bg-chip hover:text-text-light"
              >
                <Info size={13} /> <span className="hidden sm:inline">{t('Giới thiệu', 'About')}</span>
              </button>
            ))}
          <button
            onClick={onToggleLang}
            className="tap-44 shrink-0 rounded-lg px-2 py-1.5 text-[0.72rem] font-semibold tracking-wide text-text-dark transition hover:bg-chip hover:text-text-light"
            title={lang === 'vi' ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
            aria-label={lang === 'vi' ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
            data-testid="lang-toggle"
          >
            {lang === 'vi' ? 'VI' : 'EN'}
          </button>
          <button
            onClick={onToggleTheme}
            className="tap-44 flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-line bg-well-soft px-2.5 py-1.5 text-[0.76rem] text-text-main transition hover:bg-chip"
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
  );
}
