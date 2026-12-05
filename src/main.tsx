import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// font tự lưu cùng app (không gọi Google Fonts): trang két không nạp tài nguyên từ bên thứ 3
import '@fontsource/be-vietnam-pro/300.css'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/700.css'
import './index.css'
import { readTheme } from './lib/theme'

// đặt giao diện trước khi vẽ lần đầu (khỏi nháy màu)
document.documentElement.dataset.theme = readTheme()
import App from './App.tsx'
import { installTypingMode } from './lib/typingMode'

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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
