import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// font tự lưu cùng app (không gọi Google Fonts): trang két không nạp tài nguyên từ bên thứ 3.
// Chỉ các độ đậm có dùng (không có 300); JetBrains Mono chỉ lấy bộ chữ Latin + tiếng Việt (bỏ
// cyrillic, greek). Trình duyệt chỉ tải đúng phần chữ trang cần, nhưng mỗi file thừa vẫn là một
// file trong bản phát hành và một quy tắc trong deploy/_headers (Pages giới hạn 100).
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-ext-400.css'
import '@fontsource/jetbrains-mono/vietnamese-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import '@fontsource/jetbrains-mono/latin-ext-500.css'
import '@fontsource/jetbrains-mono/vietnamese-500.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import '@fontsource/jetbrains-mono/latin-ext-700.css'
import '@fontsource/jetbrains-mono/vietnamese-700.css'
import './index.css'
import { readTheme } from './lib/theme'

// đặt giao diện trước khi vẽ lần đầu (khỏi nháy màu)
document.documentElement.dataset.theme = readTheme()
import App from './App.tsx'
import { installTypingMode } from './lib/typingMode'
import { capturePrerenderScroll } from './lib/prerender'

// điện thoại: bàn phím mở thì gọn bố cục để ô đang gõ rộng hơn
installTypingMode()

// Safari < 17.4 / Chrome < 119 vẫn chạy được (Telegram Mini App trên máy cũ)
if (typeof Promise.withResolvers !== 'function') {
  Object.assign(Promise, {
    withResolvers<T>() {
      let resolve!: (v: T | PromiseLike<T>) => void
      let reject!: (e: unknown) => void
      const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
      })
      return { promise, resolve, reject }
    },
  })
}

// #root có thể đang chứa bản HTML dựng sẵn của trang giới thiệu (vite.config.ts): React thay nó;
// nhớ chỗ người xem đã cuộn tới để Landing cuộn lại đúng chỗ
capturePrerenderScroll()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
