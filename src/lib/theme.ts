import { telegramColorScheme } from './telegram';

export type Theme = 'light' | 'dark';

/** Giao diện đã chọn; chưa chọn bao giờ thì theo Telegram (nếu mở trong Telegram), không thì nền sáng. */
export function readTheme(): Theme {
  try {
    const saved = localStorage.getItem('ketkin.theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    /* máy chặn localStorage */
  }
  return telegramColorScheme() ?? 'light';
}
