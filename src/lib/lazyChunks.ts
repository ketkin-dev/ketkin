/**
 * Nạp các file JS tách riêng (phần két, trang /dl) CÓ KIỂM MÃ BĂM.
 *
 * index.html (mã băm công khai, RELEASE.md) gắn integrity (SRI) cho file JS chính → trình duyệt
 * từ chối file bị sửa. Nhưng import() của trình duyệt KHÔNG kiểm SRI, nên file nạp sau phải đi
 * đường khác: lúc build, vite.config.ts ghi mã băm của từng file đó vào
 *   <meta name="ketkin-lazy" content="/assets/a.js sha384-…|/assets/b.js sha384-…">
 * (nằm trong index.html → cũng được mã băm công khai bảo vệ). Trước khi import(), hàm dưới chèn
 * <script type="module" integrity="…"> cho TẤT CẢ các file đó cùng lúc: trình duyệt tải + kiểm mã
 * băm rồi giữ module trong bộ nhớ module của trang; import() sau đó dùng lại đúng module đã kiểm
 * (cùng URL), không tải lại. Sai mã băm → script lỗi → không nạp, app báo không tải được.
 * Các file được chèn trong cùng một lượt, trước khi chờ: file này import file kia thì trình duyệt
 * đã có sẵn mục đang tải (có kiểm) cho file kia, không tải bản thứ hai không kiểm.
 *
 * Bản dev (vite dev) không có thẻ meta → import() thẳng như thường.
 */
let ready: Promise<void> | null = null;

function table(): [src: string, integrity: string][] {
  const raw = document.querySelector('meta[name="ketkin-lazy"]')?.getAttribute('content') || '';
  return raw
    .split('|')
    .map((e) => e.trim().split(' '))
    .filter((p): p is [string, string] => p.length === 2 && p[0].startsWith('/') && p[1].startsWith('sha384-'));
}

export function verifiedChunks(): Promise<void> {
  ready ??= Promise.all(
    table().map(
      ([src, integrity]) =>
        new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.type = 'module';
          s.crossOrigin = 'anonymous';
          s.integrity = integrity;
          s.src = src;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error(`không nạp được ${src}`));
          document.head.appendChild(s);
        }),
    ),
  ).then(() => undefined);
  // lỗi (mạng, sai mã băm): trình duyệt nhớ module hỏng theo URL → muốn thử lại phải tải lại trang
  ready.catch(() => {
    ready = null;
  });
  return ready;
}
