/**
 * Ngôn ngữ cho phần không phải React (lib/*.ts, hàm ngoài component): thông báo lỗi,
 * trang "góc nhìn server"… App.tsx gọi setLibLang() mỗi lần đổi ngôn ngữ.
 * Trong component thì dùng t() của component như cũ.
 */

export type Lang = 'vi' | 'en';

let current: Lang = 'vi';

export function setLibLang(lang: Lang): void {
  current = lang;
}

export function libLang(): Lang {
  return current;
}

/** Chọn câu theo ngôn ngữ đang dùng: tr('tiếng Việt', 'English'). */
export function tr(vi: string, en: string): string {
  return current === 'en' ? en : vi;
}
