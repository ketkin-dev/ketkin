import { createServer, defineConfig, loadEnv, version as viteVersion, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { FAQ } from './src/lib/faq'
import { PWNED_ORIGIN } from './src/lib/pwned'

/**
 * Content-Security-Policy cho bản build. App mã hóa ngay trong trình duyệt: script lạ
 * chạy được trong trang (XSS, thư viện bị chèn mã) là đọc được mọi thứ đã giải mã —
 * nên chỉ cho chạy script/style/font của chính app, không có nguồn bên thứ 3.
 *   img/media: data: + blob: — xem trước ảnh (data URL), video/thumbnail (blob URL)
 *   connect-src: chính app + đúng gốc API đồng bộ (VITE_API_ORIGIN) nếu có + api.pwnedpasswords.com
 *     (kiểm tra mật khẩu bị lộ, chỉ khi người dùng bấm; chỉ gửi 5 ký tự đầu mã băm — lib/pwned.ts)
 *   Telegram WebApp SDK: chép một bản cố định vào public/ (giữ script-src 'self'), đừng nạp
 *   từ telegram.org — mã nạp từ ngoài không nằm trong danh sách mã băm (RELEASE.md)
 * Chỉ gắn lúc build: bản dev của Vite cần script nội tuyến (React Refresh).
 * frame-ancestors không đặt được bằng thẻ meta — phải gửi bằng header ở chỗ host (README).
 * Bản build còn ghi CÙNG chính sách này (thêm frame-ancestors) vào deploy/_headers: header là lớp
 * thứ hai, có hiệu lực ngay từ byte đầu của trang; thẻ meta vẫn giữ vì nó nằm trong index.html
 * có mã băm công khai (header thì host sửa được mà không ai thấy).
 */
const FRAME_ANCESTORS = 'frame-ancestors https://web.telegram.org https://*.telegram.org'
/** Gốc API đồng bộ (https://host[:port]); sai dạng thì dừng build thay vì nới CSP. */
function apiOrigin(raw: string | undefined): string {
  if (!raw) return ''
  const u = new URL(raw)
  if (u.origin !== raw.replace(/\/$/, '') || !/^https?:$/.test(u.protocol)) {
    throw new Error(`VITE_API_ORIGIN phải là gốc dạng https://host[:port], không có đường dẫn: ${raw}`)
  }
  return u.origin
}

/**
 * Script nhỏ chạy NGAY trong <head>, trước khi trình duyệt vẽ phần thân (bản HTML dựng sẵn của
 * trang giới thiệu — xem prerenderLanding):
 *   - đặt nền sáng / tối đã chọn (mặc định của CSS là nền tối → không có bước này thì người dùng
 *     nền sáng thấy trang nháy tối). Trong Telegram để main.tsx tự chọn theo Telegram như cũ.
 *   - ẩn bản dựng sẵn (tiếng Việt, trang giới thiệu) khi người xem sẽ không thấy trang đó: mở trong
 *     Telegram, trang /dl /s, máy đã có két (vào thẳng két), đã chọn tiếng Anh.
 * Nội tuyến (khỏi thêm 1 lượt tải chặn vẽ), cho phép bằng ĐÚNG mã băm trong CSP — sửa 1 ký tự là
 * trình duyệt chặn. Không dùng dấu "\" trong chuỗi này (để mã băm dễ tự kiểm lại).
 */
const BOOT_JS =
  "(function(){var d=document.documentElement,tgm=/(^|[#&])tgWebApp/.test(location.hash),s=null;" +
  'try{s=window.localStorage}catch(e){}' +
  'function g(k){try{return s?s.getItem(k):null}catch(e){return null}}' +
  "if(!tgm){var t=g('ketkin.theme')==='dark'?'dark':'light';d.dataset.theme=t;d.style.colorScheme=t}" +
  "if(tgm||location.pathname!=='/'||g('ketkin.app.v1')||g('ketkin.lang')==='en')d.classList.add('kk-nopre')})()"
const BOOT_HASH = `'sha256-${createHash('sha256').update(BOOT_JS).digest('base64')}'`

function bootScript(): Plugin {
  return {
    name: 'ketkin-boot',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'script', children: BOOT_JS, injectTo: 'head' }],
  }
}

/**
 * Dựng sẵn trang giới thiệu thành HTML (src/prerender.tsx) và gắn vào <div id="root">: chữ hiện
 * ngay khi JS chưa tải xong (mạng yếu), máy tìm kiếm đọc được toàn trang. main.tsx thay bản này
 * bằng app thật khi JS chạy. Kẹp giữa 2 dấu PRE_* để bản chép ra dl.html, s.html bỏ được nó.
 */
const PRE_START = '<!--prerender-->'
const PRE_END = '<!--/prerender-->'
const ROOT_EMPTY = '<div id="root"></div>'

function stripPrerender(html: string): string {
  const a = html.indexOf(PRE_START)
  const b = html.indexOf(PRE_END)
  return a < 0 || b < a ? html : html.slice(0, a) + html.slice(b + PRE_END.length)
}

function prerenderLanding(): Plugin {
  let root = ''
  return {
    name: 'ketkin-prerender',
    apply: 'build',
    configResolved(c) {
      root = c.root
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html) {
        if (!html.includes(ROOT_EMPTY)) throw new Error(`index.html thiếu ${ROOT_EMPTY}`)
        // một Vite phụ chỉ để nạp mã React trong Node (không đọc file cấu hình này → không lặp)
        const server = await createServer({
          root,
          configFile: false,
          logLevel: 'error',
          appType: 'custom',
          server: { middlewareMode: true, hmr: false, watch: null },
          plugins: [react()],
        })
        try {
          const mod = (await server.ssrLoadModule('/src/prerender.tsx')) as { render: () => string }
          const body = mod.render()
          // CSP style-src 'self' chặn thuộc tính style="" trong HTML → trang dựng sẵn mất kiểu đó, console báo lỗi
          if (/\sstyle="/.test(body)) throw new Error('Trang giới thiệu dựng sẵn có style="" nội tuyến — chuyển sang class CSS')
          return html.replace(ROOT_EMPTY, `<div id="root">${PRE_START}${body}${PRE_END}</div>`)
        } finally {
          await server.close()
        }
      },
    },
  }
}

const csp = (api: string) => [
  "default-src 'self'",
  `script-src 'self' ${BOOT_HASH}`,
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self'${api ? ` ${api}` : ''} ${PWNED_ORIGIN}`,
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
 * Khối JSON-LD FAQPage gắn TĨNH vào index.html (máy tìm kiếm đọc được không cần chạy JS), cùng
 * nguồn câu hỏi với trang giới thiệu (src/lib/faq.ts). Không phải script chạy được (type là dữ
 * liệu) nên CSP script-src 'self' không ảnh hưởng. Chỉ tiếng Việt — ngôn ngữ chính của trang.
 */
function faqJsonLd(): Plugin {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ.map((f) => ({
      '@type': 'Question',
      name: f.q.vi,
      acceptedAnswer: { '@type': 'Answer', text: f.a.vi },
    })),
  }
  // mọi "<" viết thành \u003c: nội dung không bao giờ đóng được thẻ <script> sớm
  const json = JSON.stringify(data).replace(/</g, '\\u003c')
  return {
    name: 'ketkin-faq-jsonld',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'script', attrs: { type: 'application/ld+json' }, children: json, injectTo: 'head' }],
  }
}

/**
 * Danh sách mã băm của mỗi bản build — để bất kỳ ai cũng kiểm tra được file đang được
 * phát cho người dùng có đúng là bản đã công bố hay không (xem RELEASE.md).
 *
 * Sau khi Vite ghi xong dist/:
 *   1. Gắn integrity="sha384-…" (SRI) vào thẻ <script>/<link> JS, CSS trong index.html:
 *      trình duyệt sẽ từ chối chạy JS/CSS bị sửa → chỉ cần index.html đúng là cả app đúng.
 *      Chép đúng bản đó ra dl.html, s.html (APP_PAGES).
 *   2. Băm SHA-256 từng file trong dist/ (đường dẫn kiểu /, xếp theo thứ tự byte),
 *      ghi release/SHA256SUMS (định dạng của `sha256sum -c`) và release/release-manifest.json.
 *   3. root = SHA-256 của nội dung SHA256SUMS — một chuỗi duy nhất đại diện cho cả bản
 *      phát hành, là thứ cần công bố công khai.
 * Không có thời gian, tên máy hay đường dẫn tuyệt đối trong phần được băm: cùng mã nguồn +
 * cùng lockfile + cùng phiên bản Node → cùng root. Manifest nằm ngoài dist/ vì nó không
 * được phép đến từ chính máy chủ đang bị kiểm tra.
 */
const RELEASE_DIR = 'release'
/**
 * Đường dẫn app tự xử lý (lib/handoff.ts: /dl nhận file, /s mở link tự hủy). dist/ có 404.html nên
 * Cloudflare Pages trả 404 thật cho đường dẫn lạ (không còn trả index.html kèm 200) → mỗi đường
 * dẫn này cần một bản index.html riêng: Pages phát /dl từ dl.html. Thêm đường dẫn mới thì thêm vào đây.
 */
const APP_PAGES = ['dl', 's']

const sha256hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const byteOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath, d.name)).split(sep).join('/'))
    .sort(byteOrder)
}

function releaseManifest(policy: string): Plugin {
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
      // 1b. file JS nạp sau (import() — phần két, trang /dl): import() không kiểm SRI, nên ghi mã băm
      //     của chúng vào thẻ meta; src/lib/lazyChunks.ts chèn <script integrity> trước khi import()
      const lazy = listFiles(outDir).filter((p) => p.startsWith('assets/') && /\.(?:js|css)$/.test(p) && !html.includes(`${base}${p}`))
      const lazyCss = lazy.filter((p) => p.endsWith('.css'))
      if (lazyCss.length) throw new Error(`CSS tách riêng chưa được kiểm mã băm khi nạp sau: ${lazyCss.join(', ')}`)
      const lazyMeta = lazy
        .map((p) => `${base}${p} sha384-${createHash('sha384').update(readFileSync(join(outDir, p))).digest('base64')}`)
        .join('|')
      const withMeta = html.replace('</head>', `  <meta name="ketkin-lazy" content="${lazyMeta}" />
  </head>`)
      writeFileSync(htmlPath, withMeta)
      // /dl, /s không phải trang giới thiệu: bỏ bản HTML dựng sẵn (nhẹ hơn, không nháy)
      for (const page of APP_PAGES) writeFileSync(join(outDir, `${page}.html`), stripPrerender(withMeta))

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
      // dòng CSP ở khối /* luôn viết lại theo đúng chính sách của thẻ meta (+ frame-ancestors)
      const cspLine = /^ {2}Content-Security-Policy: .*$/m
      const manualRaw = readFileSync(headersPath, 'utf8').replace(/\r\n/g, '\n').split(MARK)[0].trimEnd()
      if (!cspLine.test(manualRaw)) throw new Error('deploy/_headers thiếu dòng "  Content-Security-Policy:" trong khối /*')
      const manual = manualRaw.replace(cspLine, `  Content-Security-Policy: ${policy}; ${FRAME_ANCESTORS}`)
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
  plugins: (() => {
    const policy = csp(apiOrigin(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_ORIGIN))
    return [react(), cspMeta(policy), bootScript(), faqJsonLd(), prerenderLanding(), releaseManifest(policy)]
  })(),
  build: {
    // Vite tự chèn <link rel="modulepreload"> (không có integrity) cho file nạp sau — tắt: việc nạp
    // trước có kiểm mã băm do src/lib/lazyChunks.ts làm
    modulePreload: false,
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
