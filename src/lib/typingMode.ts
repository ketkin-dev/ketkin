/**
 * Chế độ "đang gõ" trên điện thoại: bàn phím chiếm nửa màn hình, nên khi con trỏ nằm trong ô chữ
 * thì đặt <html data-typing> để CSS ẩn các phần đánh dấu .hide-typing (thanh trên cùng, thanh
 * công cụ của két, nút dưới đáy, link phía dưới) và nới cao ô soạn (.typing-grow).
 *
 * - Chỉ bật trên màn cảm ứng (pointer: coarse); máy tính không đổi gì.
 * - Ô chữ nằm TRONG phần bị ẩn (ví dụ ô tìm kiếm trên thanh công cụ) thì không bật — không tự giấu
 *   chính ô đang gõ.
 * - Rời ô chữ: tắt sau 300 ms, để cú chạm vào nút (ví dụ "Thêm vào hàng chờ") xong trước khi bố
 *   cục giãn ra, không trượt sang nút khác.
 * - Android ẩn bàn phím bằng nút Back mà con trỏ vẫn nằm trong ô: thấy khung nhìn cao trở lại thì
 *   bỏ con trỏ khỏi ô, bố cục trở về bình thường.
 */

const TEXT_FIELD =
  'textarea, input:not([type]), input[type="text"], input[type="password"], input[type="search"], input[type="email"], input[type="url"], input[type="tel"]';

function typingField(el: Element | null): el is HTMLElement {
  return !!el && el instanceof HTMLElement && el.matches(TEXT_FIELD) && !el.closest('.hide-typing');
}

function viewHeight(): number {
  return Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity);
}

export function installTypingMode(): void {
  if (!window.matchMedia?.('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  let offTimer: number | undefined;
  let fullHeight = viewHeight();
  let keyboardSeen = false;

  const stop = () => {
    delete root.dataset.typing;
    keyboardSeen = false;
  };

  document.addEventListener('focusin', (e) => {
    const el = e.target as Element | null;
    if (!typingField(el)) return;
    window.clearTimeout(offTimer);
    if (root.dataset.typing === undefined) {
      root.dataset.typing = '';
      // bố cục vừa gọn lại: kéo ô đang gõ vào tầm nhìn
      requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
    }
  });

  document.addEventListener('focusout', () => {
    window.clearTimeout(offTimer);
    offTimer = window.setTimeout(() => {
      if (!typingField(document.activeElement)) stop();
    }, 300);
  });

  const onResize = () => {
    const h = viewHeight();
    if (root.dataset.typing === undefined) {
      fullHeight = h; // không gõ: chiều cao hiện tại là chiều cao "không bàn phím" (kể cả khi xoay màn)
      return;
    }
    if (h < fullHeight * 0.8) {
      keyboardSeen = true;
      // bàn phím vừa bật lên che mất ô: kéo ô vào phần còn nhìn thấy
      const el = document.activeElement;
      if (typingField(el)) requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
    } else if (keyboardSeen && h >= fullHeight * 0.9) {
      // bàn phím đã ẩn mà con trỏ còn trong ô
      const el = document.activeElement;
      if (typingField(el)) el.blur();
      stop();
    }
  };
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);
}
