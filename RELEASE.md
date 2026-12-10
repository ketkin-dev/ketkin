# Phát hành KetKin sao cho kiểm tra được

KetKin mã hóa ngay trong trình duyệt, nên **ai kiểm soát mã JavaScript gửi tới người dùng
là người kiểm soát được két**. Nếu nhà phát triển bị ép (bởi kẻ xấu hay bởi một yêu cầu
pháp lý) phát hành một bản sửa đổi để lấy mật khẩu, thì mật mã tốt đến đâu cũng không cứu được.

Không có cách kỹ thuật nào ngăn *việc bị ép*. Mục tiêu của tài liệu này là làm cho việc đó
**không thể làm lén**:

1. Mỗi bản build có một **danh sách mã băm** và một **root hash** duy nhất.
2. Root hash được **công bố công khai, chỉ thêm không xóa**, trước khi bản đó lên máy chủ.
3. Giao diện được phát từ một **host tĩnh không biết ai đang tải**, nên không thể phát bản độc
   cho riêng một người mà không phát cho tất cả.
4. **Bất kỳ ai** cũng tự kiểm tra được bằng công cụ độc lập, không cần tin nhà phát triển.

Một bản sửa đổi bị ép phải hoặc được công bố (ai cũng thấy), hoặc phát lén (ai kiểm tra cũng bắt được).

---

## 1. Mỗi bản build tạo ra gì

`npm run build` (plugin `ketkin-release-manifest` trong `vite.config.ts`) làm thêm 3 việc sau khi Vite ghi `dist/`:

| Việc | Kết quả |
|---|---|
| Gắn `integrity="sha384-…"` (SRI) vào thẻ `<script>`/`<link>` JS, CSS trong `dist/index.html` | Trình duyệt **từ chối chạy** JS/CSS bị sửa → chỉ cần `index.html` đúng là toàn bộ mã chạy đúng |
| Ghi mã băm sha384 của các file JS **nạp sau** (phần két, trang `/dl`) vào `<meta name="ketkin-lazy">` trong `index.html` | `import()` của trình duyệt không kiểm SRI, nên trước khi nạp, `src/lib/lazyChunks.ts` chèn `<script type="module" integrity=…>` cho từng file theo đúng mã băm đó; sai 1 byte là trình duyệt chặn, app báo không tải được. Vẫn giữ: chỉ cần `index.html` đúng là toàn bộ mã chạy đúng |
| Dựng sẵn trang giới thiệu (tiếng Việt) vào `<div id="root">` + 1 đoạn script nội tuyến trong `<head>` (chọn nền sáng/tối, ẩn bản dựng sẵn khi không cần) | Đoạn script được cho chạy bằng đúng mã băm `'sha256-…'` trong CSP (`script-src`) — không có `'unsafe-inline'` |
| Chép đúng `index.html` đó (bỏ phần trang giới thiệu dựng sẵn) ra `dl.html`, `s.html` | Đường dẫn `/dl`, `/s` của app (dist/ có `404.html` nên Pages không còn trả `index.html` cho mọi đường dẫn) |
| Băm SHA-256 từng file trong `dist/` | `release/SHA256SUMS` (đúng định dạng `sha256sum -c`) |
| Gộp lại | `release/release-manifest.json` với `root = sha256(SHA256SUMS)` |

Root được in ra cuối lệnh build:

```
  ketkin release root: 664ec8c8…c6f6  (92 file → release/)
```

- **Tái lập được:** không có thời gian, tên máy hay đường dẫn tuyệt đối trong phần được băm.
  Cùng mã nguồn + cùng `package-lock.json` + cùng phiên bản Node thì ra cùng root.
  Phiên bản Node và Vite đã dùng được ghi ở `builtWith` trong manifest.
- **Manifest nằm ngoài `dist/`** vì nó không được đến từ chính máy chủ đang bị kiểm tra.
- Gắn số phiên bản và commit khi build bản phát hành:

  ```powershell
  $env:KETKIN_VERSION = "1.0.0"; $env:KETKIN_COMMIT = (git rev-parse HEAD); npm ci; npm run build
  ```

## 2. Công bố trước khi triển khai

Thứ tự bắt buộc: **công bố → chờ → triển khai**. Một bản đang chạy mà không có trong nhật ký
công khai là bản bị cài lén.

1. Commit `release/release-manifest.json` + `release/SHA256SUMS` vào kho mã **công khai**
   (`https://github.com/ketkin-dev/ketkin`; nên có thêm một bản sao ở nơi khác, ví dụ GitLab),
   gắn tag có chữ ký (`git tag -s v1.0.0`). Lịch sử git là nhật ký chỉ-thêm: viết lại lịch sử
   thì mọi bản sao (fork, mirror) đều thấy.
2. Đăng root ở **ít nhất một nơi thứ hai** mà nhà phát triển không tự xóa lặng lẽ được:
   GitHub Release, kênh Telegram công khai (tin nhắn có ngày giờ; `node scripts/release-note.mjs` in sẵn
   nội dung tin), hoặc nhật ký minh bạch Sigstore:

   ```powershell
   cosign sign-blob --yes --bundle release/SHA256SUMS.sigstore.json release/SHA256SUMS
   ```

   (ghi vào nhật ký Rekor công khai, có dấu thời gian, không ai xóa được — kể cả nhà phát triển)
3. Công bố kèm mã băm của chính hai công cụ kiểm tra (`verify/index.html`,
   `scripts/verify-release.mjs`) để người kiểm tra biết mình đang dùng bản công cụ chưa bị sửa.
4. Chờ một khoảng (ví dụ 24–48 giờ với bản thường) để người khác kịp build lại và so root, rồi
   mới triển khai lên host.

**Nên làm khi có nhiều người:** yêu cầu M-trong-N chữ ký (ví dụ 2 trong 3 người ở các nước
khác nhau) trước khi một bản được coi là hợp lệ. Ép một người thì dễ; ép đồng thời nhiều người
ở nhiều nơi thì khó hơn nhiều.

## 3. Tách giao diện ra host tĩnh

Hiện tại `server/` (Express) có thể phát luôn cả giao diện. **Đừng làm vậy khi chạy thật.**
Máy chủ API biết người dùng là ai (Telegram ID trong phiên) nên nó có thể phát mã độc cho đúng
một người. Tách thành hai nơi:

| | Giao diện (`dist/`) | API (`server/`) |
|---|---|---|
| Ví dụ địa chỉ | `https://app.ketkin.example` | `https://api.ketkin.example` |
| Loại host | CDN tĩnh: Cloudflare Pages, GitHub Pages, S3 + CloudFront… | VPS/máy chủ Node |
| Biết người dùng là ai? | **Không** — không cookie, không đăng nhập, không mã chạy phía server | Có (phiên đăng nhập) |
| Giữ gì | Đúng các file trong `SHA256SUMS`, không thêm gì | Chỉ ciphertext |

### Header cho host tĩnh

Bản dùng thật nằm ở `deploy/_headers` (Cloudflare Pages / Netlify; host khác cấu hình tương đương). Nó được
chép vào `dist/` **sau** khi build nên không nằm trong danh sách mã băm; host cũng không phát file này ra
ngoài, nên kiểm tra theo `--url` vẫn khớp. Tự build để đối chiếu thì **không** chép nó vào (`--dir` sẽ báo
file thừa). Nội dung:

```
/*
  Content-Security-Policy: <tự sinh khi build: đúng chính sách của thẻ meta>; frame-ancestors https://web.telegram.org https://*.telegram.org
  Strict-Transport-Security: max-age=63072000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  Cross-Origin-Opener-Policy: same-origin

/index.html
  Cache-Control: no-cache

/
  Cache-Control: no-cache

# --- tự sinh khi build (vite.config.ts) — KHÔNG sửa tay phần dưới ---
/assets/index-XXXXXXXX.js
  Cache-Control: public, max-age=31536000, immutable
… (mỗi file trong dist/assets/ một quy tắc)
```

- `dist/404.html` có mặt → Pages trả 404 thật cho đường dẫn chưa có file (không có nó, Pages coi
  là app một trang và trả `index.html` kèm 200). Đường dẫn app tự xử lý có bản sao riêng (`dl.html`, `s.html`).
- **Không** dùng `/assets/*`: thiếu `404.html` thì Pages trả `index.html` (200) cho đường dẫn chưa có file. Nếu ai đó
  hỏi tên file của bản sắp phát hành trước khi deploy xong, quy tắc `/assets/*` sẽ gắn immutable
  1 năm vào bản trả nhầm đó → bộ đệm Cloudflare giữ HTML thay JS, app hỏng ở vùng đó. `npm run build` tự viết lại phần dưới dòng đánh dấu với đúng các file có thật trong bản
  build; đường dẫn lạ giữ header mặc định của Pages (`max-age=0, must-revalidate`). Build dừng nếu
  tổng số quy tắc vượt 100 (giới hạn của Pages).

- `Strict-Transport-Security`: trình duyệt chỉ vào trang bằng HTTPS (đuôi `.app` vốn đã bắt buộc
  HTTPS sẵn trong trình duyệt; header này để chắc ăn khi đổi tên miền).
- Dòng `Content-Security-Policy` do `npm run build` viết lại theo đúng chính sách của thẻ meta (cùng một
  nguồn trong `vite.config.ts`), thêm `frame-ancestors`. Header có hiệu lực ngay từ byte đầu; thẻ meta vẫn giữ
  vì nó nằm trong `index.html` có mã băm (header thì host sửa được mà không ai thấy).
- `frame-ancestors` không đặt được bằng thẻ meta, phải là header. App mở trong Telegram trên
  điện thoại (webview, không bị nhúng khung) và trên Telegram Web (bị nhúng khung).
- `Access-Control-Allow-Origin: *` là an toàn ở đây vì file đều công khai và host không có
  cookie; nó cho phép trang kiểm tra ở nơi khác tải file về để băm.
- `Cross-Origin-Opener-Policy: same-origin`: trang khác mở KetKin trong cửa sổ mới (hoặc KetKin
  mở trang khác) thì không giữ được tham chiếu `window.opener` sang nhau — chặn dò trạng thái
  cửa sổ (XS-Leak). Không bật COEP: dễ làm hỏng app trong Telegram mà KetKin không cần.
- `index.html` phải `no-cache` để bản sửa lỗi đến được ngay; `assets/*` có tên chứa mã băm nên cache vĩnh viễn.
- **Không bật** bất kỳ thứ gì làm host khác nhau giữa người dùng: không cookie, không A/B test,
  không "tối ưu" tự động sửa HTML/JS (Cloudflare: tắt Rocket Loader, Auto Minify, Email
  Obfuscation — chúng sửa file và làm sai mã băm).

### Cloudflare Pages (bản đang chạy: https://ketkin.app)

Pages nối thẳng vào kho GitHub công khai, build lại mỗi lần `main` đổi:

| Mục | Giá trị |
|---|---|
| Framework preset | None |
| Build command | `npm ci && npm run build && cp deploy/_headers dist/_headers` |
| Build output directory | `dist` |
| Biến môi trường | `NODE_VERSION=22.12.0`, `SKIP_DEPENDENCY_INSTALL=1` |

- Domain API nằm trong `.env.production` (công khai, có trong kho): ai chạy `npm ci && npm run build` cũng ra
  đúng bản đang chạy ở https://ketkin.app, cùng root với `release/` trong kho. Bản dev (`npm run dev`) đọc
  `.env.development.local` riêng trên máy, không bị ảnh hưởng.
- `SKIP_DEPENDENCY_INSTALL=1` + `npm ci`: cài đúng theo `package-lock.json` (lockfile duy nhất của kho —
  không để Pages tự chọn trình cài khác, ra thư viện khác, ra mã băm khác).
- Root in ở cuối nhật ký build của Pages phải trùng root trong `release/release-manifest.json` của commit đó.
- Đẩy thẳng lên `main`, đừng đẩy nhánh trước rồi mới gộp vào `main`: Pages dựng commit đó một lần cho nhánh
  (bản xem thử) rồi bỏ qua khi `main` trỏ tới cùng commit → ketkin.app vẫn chạy bản cũ. Commit rỗng
  (`--allow-empty`) cũng không làm Pages dựng lại. Sau mỗi lần đẩy, chạy `scripts/verify-release.mjs --url
  https://ketkin.app` để chắc bản mới đã lên.

### Khi nối API

- Build với `VITE_API_ORIGIN=https://api.ketkin.example`: `vite.config.ts` tự thêm đúng
  domain đó vào `connect-src` của CSP (`connect-src 'self' https://api.ketkin.example
  https://api.pwnedpasswords.com` — domain sau cho phần kiểm tra mật khẩu bị lộ, có sẵn ở mọi bản), và
  dừng build nếu giá trị không phải một gốc https/http sạch. Domain API nằm trong bản build
  → bản nối API có root khác bản không nối: công bố root kèm domain API đã dùng, để người
  build lại dùng đúng giá trị đó.
- `server/`: CORS chỉ cho phép đúng `https://app.ketkin.example`; phiên đăng nhập gửi bằng
  header (`Authorization`), không bằng cookie.
- Telegram SDK (`telegram-web-app.js`): **tự chép một bản cố định vào `public/`** thay vì nạp từ
  `telegram.org`. Nạp từ ngoài thì đoạn mã đó không nằm trong danh sách mã băm và Telegram
  (hoặc ai ép được Telegram) đổi được nó.

### Giữ initData ở phần `#` của địa chỉ

Telegram mở Mini App với dữ liệu đăng nhập ở phần fragment: `https://app.ketkin.example/#tgWebAppData=…`.
Trình duyệt **không gửi phần sau `#` lên máy chủ**, nên host tĩnh không biết ai đang mở app.
Không chuyển nó sang query string (`?…`), không ghi nó vào cookie, không gửi nó tới host giao diện —
chỉ gửi tới API.

## 4. Kiểm tra (ai cũng làm được)

### Script dòng lệnh — `scripts/verify-release.mjs`

Chỉ cần Node ≥ 20, không cần cài thêm gì.

So app đang chạy với manifest lấy từ kho mã công khai:

```powershell
node scripts/verify-release.mjs --manifest https://raw.githubusercontent.com/ketkin-dev/ketkin/v1.0.0/release/release-manifest.json --root <root-đã-công-bố> --url https://app.ketkin.example
```

Tự build lại từ mã nguồn rồi so (chứng minh bản công bố đúng là build từ mã công khai):

```powershell
git checkout v1.0.0; npm ci; npm run build; node scripts/verify-release.mjs --dir dist --root <root-đã-công-bố>
```

Mã thoát `0` = khớp hoàn toàn, `1` = có sai lệch. Thêm `--verbose` để in từng file.

Hoặc dùng công cụ có sẵn của hệ điều hành, trong thư mục chứa `dist/`:

```powershell
Copy-Item release/SHA256SUMS dist/; Push-Location dist; sha256sum -c SHA256SUMS; Pop-Location
```

(`sha256sum` có sẵn trên Linux/macOS/Git Bash.)

### Trang kiểm tra — `verify/index.html`

Một file HTML duy nhất, không nạp gì từ ngoài. Lưu về máy và mở trực tiếp, hoặc đặt ở một host
**khác** host của app. Chọn manifest, nhập root đã công bố, rồi chọn:

- **App đang chạy:** nhập địa chỉ app; trang tải từng file và so mã băm.
- **Thư mục build trên máy:** chọn thư mục `dist` bạn tự build lại.

Đừng dùng bản trang kiểm tra do chính máy chủ app phát: máy chủ bị ép thì trang kiểm tra cũng bị sửa.

## 5. Giới hạn — nói thẳng

- **Kiểm tra chỉ chứng minh lần tải của chính người kiểm tra.** Host vẫn có thể phân biệt người
  dùng theo IP hay thời điểm. Host tĩnh không cookie làm việc này khó và dễ lộ hơn (phải đoán
  đúng IP), nhưng không làm nó bất khả thi. Càng nhiều người kiểm tra từ nhiều mạng thì càng khó qua mặt.
- **Người dùng bình thường không tự kiểm tra trong Telegram.** Webview của Telegram không cho xem
  mã nguồn hay chạy công cụ. Lớp bảo vệ ở đây là "có người khác đang kiểm tra", không phải mỗi
  người tự kiểm tra.
- **Không chống được việc mã nguồn công khai đã có sẵn lỗ hổng.** Cái đó cần người đọc mã (audit).
- **Font không có SRI.** Font nạp từ CSS; CSS có SRI nên địa chỉ font đúng, nhưng nội dung font chỉ
  được bảo vệ bởi việc kiểm tra mã băm ở trên. Font không chạy được mã.
- **Tầng mạnh hơn (làm sau):**
  - một tiện ích trình duyệt kiểm tra mã băm tự động mỗi lần tải, kiểu Code Verify của WhatsApp;
  - hoặc ứng dụng gốc (native) cài từ cửa hàng, có bản build tái lập.

  Cả hai đều cho phép kiểm tra **trên chính máy của từng người dùng**.

## Danh sách việc mỗi lần phát hành

- [ ] `npm ci` (đúng lockfile) với phiên bản Node đã ghi
- [ ] Build với `KETKIN_VERSION` và `KETKIN_COMMIT`, ghi lại root
- [ ] Build lần hai (hoặc người khác build) → root giống hệt
- [ ] Commit `release/` + tag có chữ ký, đẩy lên kho công khai
- [ ] Đăng root ở nơi thứ hai (Release / kênh công khai / `cosign sign-blob`). Tin dán lên kênh Telegram:
      `node scripts/release-note.mjs` in sẵn (root, commit, lệnh tự kiểm tra, mã băm công cụ kiểm tra).
      Chỉ cần khi root đổi. Người đăng tự dán từ tài khoản Telegram của mình — không để Action tự đăng
- [ ] Chờ thời gian công bố
- [ ] Triển khai `dist/` lên host tĩnh (chỉ đúng các file đó)
- [ ] `node scripts/verify-release.mjs --url <app> --root <root>` → khớp hoàn toàn
