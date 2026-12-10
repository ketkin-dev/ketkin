/**
 * Trang giới thiệu được dựng sẵn thành HTML lúc build (src/prerender.tsx, vite.config.ts) để chữ
 * hiện ngay khi JS chưa tải xong. main.tsx ghi lại chỗ người xem đã cuộn tới trên bản dựng sẵn
 * trước khi React thay nó; Landing cuộn lại đúng chỗ đó (1 lần).
 */
let scrollY = 0;

export function capturePrerenderScroll(): void {
  const el = document.querySelector('[data-prerender] [data-landing-scroll]');
  scrollY = el ? el.scrollTop : 0;
}

export function takePrerenderScroll(): number {
  const y = scrollY;
  scrollY = 0;
  return y;
}
