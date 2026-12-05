import { defineConfig, loadEnv, version as viteVersion, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

/**
 * Content-Security-Policy cho bản build. App mã hóa ngay trong trình duyệt: script lạ
 * chạy được trong trang (XSS, thư viện bị chèn mã) là đọc được mọi thứ đã giải mã —
 * nên chỉ cho chạy script/style/font của chính app, không có nguồn bên thứ 3.
 *   img/media: data: + blob: — xem trước ảnh (data URL), video/thumbnail (blob URL)
 *   connect-src: chính app + đúng gốc API đồng bộ (VITE_API_ORIGIN) nếu có — không gì khác
 *   Telegram WebApp SDK: chép một bản cố định vào public/ (giữ script-src 'self'), đừng nạp
 *   từ telegram.org — mã nạp từ ngoài không nằm trong danh sách mã băm (RELEASE.md)
 * Chỉ gắn lúc build: bản dev của Vite cần script nội tuyến (React Refresh).
 * frame-ancestors không đặt được bằng thẻ meta — phải gửi bằng header ở chỗ host (README).
 */
/** Gốc API đồng bộ (https://host[:port]); sai dạng thì dừng build thay vì nới CSP. */
function apiOrigin(raw: string | undefined): string {
  if (!raw) return ''
  const u = new URL(raw)
  if (u.origin !== raw.replace(/\/$/, '') || !/^https?:$/.test(u.protocol)) {
    throw new Error(`VITE_API_ORIGIN phải là gốc dạng https://host[:port], không có đường dẫn: ${raw}`)
  }
  return u.origin
}

const csp = (api: string) => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self'${api ? ` ${api}` : ''}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

function cspMeta(policy: string): Plugin {
  return {
    name: 'ketkin-csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  }
}

/**
 * Danh sách mã băm của mỗi bản build — để bất kỳ ai cũng kiểm tra được file đang được
 * phát cho người dùng có đúng là bản đã công bố hay không (xem RELEASE.md).
 *
 * Sau khi Vite ghi xong dist/:
 *   1. Gắn integrity="sha384-…" (SRI) vào thẻ <script>/<link> JS, CSS trong index.html:
 *      trình duyệt sẽ từ chối chạy JS/CSS bị sửa → chỉ cần index.html đúng là cả app đúng.
 *   2. Băm SHA-256 từng file trong dist/ (đường dẫn kiểu /, xếp theo thứ tự byte),
 *      ghi release/SHA256SUMS (định dạng của `sha256sum -c`) và release/release-manifest.json.
 *   3. root = SHA-256 của nội dung SHA256SUMS — một chuỗi duy nhất đại diện cho cả bản
 *      phát hành, là thứ cần công bố công khai.
 * Không có thời gian, tên máy hay đường dẫn tuyệt đối trong phần được băm: cùng mã nguồn +
 * cùng lockfile + cùng phiên bản Node → cùng root. Manifest nằm ngoài dist/ vì nó không
 * được phép đến từ chính máy chủ đang bị kiểm tra.
 */
const RELEASE_DIR = 'release'

const sha256hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const byteOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath, d.name)).split(sep).join('/'))
    .sort(byteOrder)
}

function releaseManifest(): Plugin {
  let root = ''
  let outDir = ''
  let base = '/'
  return {
    name: 'ketkin-release-manifest',
    apply: 'build',
    configResolved(c) {
      root = c.root
      outDir = resolve(c.root, c.build.outDir)
      base = c.base
    },
    closeBundle() {
      // 1. SRI cho JS/CSS mà index.html nạp
      const htmlPath = join(outDir, 'index.html')
      const html = readFileSync(htmlPath, 'utf8').replace(/<(?:script|link)\b[^>]*>/g, (tag) => {
        if (/\bintegrity=/.test(tag)) return tag
        const m = /\b(?:src|href)="([^"]+\.(?:js|css))"/.exec(tag)
        if (!m || !m[1].startsWith(base)) return tag
        const file = readFileSync(join(outDir, m[1].slice(base.length))) // thiếu file → build lỗi
        const sri = 'sha384-' + createHash('sha384').update(file).digest('base64')
        return tag.replace(/\s*\/?>$/, (end) => ` integrity="${sri}"${end}`)
      })
      writeFileSync(htmlPath, html)

      // 2-3. băm từng file, SHA256SUMS, root
      const files = listFiles(outDir).map((path) => {
        const buf = readFileSync(join(outDir, path))
        return { path, sha256: sha256hex(buf), bytes: buf.length }
      })
      const sums = files.map((f) => `${f.sha256}  ${f.path}\n`).join('')
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
      const manifest = {
        format: 'ketkin-release/1',
        app: 'ketkin',
        version: process.env.KETKIN_VERSION ?? pkg.version,
        commit: process.env.KETKIN_COMMIT ?? null,
        // root = sha256(SHA256SUMS); các trường trên không nằm trong phần được băm
        root: sha256hex(sums),
        builtWith: { node: process.versions.node, vite: viteVersion },
        files,
      }
      const dir = join(root, RELEASE_DIR)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'SHA256SUMS'), sums)
      writeFileSync(join(dir, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
      console.log(`\n  ketkin release root: ${manifest.root}  (${files.length} file → ${RELEASE_DIR}/)\n`)

      // 4. deploy/_headers: immutable 1 năm CHỈ cho đúng các file có trong bản build này.
      //    Đường dẫn /assets/ chưa có file giữ header mặc định của Pages (max-age=0,
      //    must-revalidate) → bộ đệm Cloudflare không giữ được bản trả nhầm (index.html)
      //    nếu ai đó hỏi tên file mới trước khi deploy xong. Cloudflare chạy `npm run build`
      //    rồi mới `cp deploy/_headers dist/_headers` nên danh sách luôn khớp bản đang phát.
      const headersPath = join(root, 'deploy', '_headers')
      const MARK = '# --- tự sinh khi build (vite.config.ts) — KHÔNG sửa tay phần dưới ---'
      const manual = readFileSync(headersPath, 'utf8').replace(/\r\n/g, '\n').split(MARK)[0].trimEnd()
      const assetPaths = files.map((f) => f.path).filter((p) => p.startsWith('assets/'))
      // Cloudflare Pages nhận tối đa 100 quy tắc trong _headers — vượt thì phần sau bị bỏ qua
      const rules = manual.split('\n').filter((l) => l.startsWith('/')).length + assetPaths.length
      if (rules > 100) {
        throw new Error(`deploy/_headers sẽ có ${rules} quy tắc, Cloudflare Pages chỉ nhận 100 — gộp bớt file trong assets/`)
      }
      const generated = assetPaths
        .map((p) => `${base}${p}\n  Cache-Control: public, max-age=31536000, immutable\n`)
        .join('\n')
      writeFileSync(headersPath, `${manual}\n\n${MARK}\n${generated}`)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), cspMeta(csp(apiOrigin(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_ORIGIN))), releaseManifest()],
  build: {
    // font luôn là file riêng (không nhúng data: URL) để giữ font-src 'self' chặt
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined),
  },
  server: {
    watch: {
      // scandir trên Windows thỉnh thoảng bị khóa tạm (EBUSY) và làm chết hẳn tiến trình dev —
      // chuyển sang polling để watcher không crash toàn bộ server khi gặp lỗi đó.
      usePolling: true,
      interval: 300,
    },
  },
}))
