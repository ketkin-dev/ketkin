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

// nền sáng là mặc định, khách đổi sang tối thì nhớ luôn cho lần sau
try {
  document.documentElement.dataset.theme = localStorage.getItem('ketkin.theme') === 'dark' ? 'dark' : 'light'
} catch {
  document.documentElement.dataset.theme = 'light'
}
import App from './App.tsx'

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
