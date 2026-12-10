/**
 * Dựng sẵn trang giới thiệu (tiếng Việt, nền sáng) thành HTML lúc build — vite.config.ts gắn kết
 * quả vào <div id="root"> của index.html. Chữ hiện ngay khi JS chưa tải xong, máy tìm kiếm đọc
 * được toàn trang. Khi JS chạy, main.tsx thay bản này bằng app thật (cùng khung, cùng chữ).
 * Chỉ chạy trong Node lúc build, không nằm trong bản phát hành.
 */
import { renderToString } from 'react-dom/server';
import Landing from './components/Landing';
import TopBar from './components/TopBar';
import { FRAME_CLASS, PANE_CLASS } from './lib/frame';

const noop = () => {};

export function render(): string {
  return renderToString(
    <div className={FRAME_CLASS} data-prerender="">
      <TopBar lang="vi" theme="light" view="landing" telegram={false} handoff={false} onView={noop} onToggleLang={noop} onToggleTheme={noop} />
      <div className={PANE_CLASS}>
        <Landing lang="vi" onOpenApp={noop} />
      </div>
    </div>,
  );
}
