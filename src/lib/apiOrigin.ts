/**
 * Gốc API đồng bộ — tách riêng để phần nhẹ (phễu đếm, trang giới thiệu) dùng được mà không nạp
 * lib/sync.ts (kéo theo két, mã hóa).
 */
function originOf(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : '';
  } catch {
    return '';
  }
}

/** Gốc API, vd https://api.example.org — cũng là "audience" ký trong mọi chữ ký đăng nhập. */
export const SYNC_ORIGIN = originOf(import.meta.env.VITE_API_ORIGIN);
