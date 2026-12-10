# KetKin — két kín mã hóa đầu-cuối

Két cá nhân mã hóa đầu-cuối, dùng trong Telegram (Mini App) và trên trình duyệt: https://ketkin.app.
Toàn bộ dữ liệu được mã hóa trên máy người dùng trước khi lưu; khóa không rời khỏi máy. Server
(`server/`) chỉ giữ bản đã mã hóa để dùng nhiều máy — không có nó app vẫn chạy một mình.

## Chạy thử

```bash
npm ci             # cài đúng theo package-lock.json
npm run dev        # http://localhost:5173
```

Build bản phát hành:

```bash
npm run build      # kết quả trong dist/
npm run preview     # xem thử bản build
```

> `dist/` không nằm trong kho — `npm run build` tạo ra. Muốn chạy phải mở qua http(s),
> không mở trực tiếp bằng cách bấm đôi vào `index.html` (trình duyệt chặn ES module
> và WebCrypto trên `file://`). Cách nhanh: `npx serve dist` hoặc `python3 -m http.server -d dist 8080`.

## Đưa lên hosting

Bản chất là site tĩnh: upload nội dung `dist/` lên bất kỳ static host nào
(nginx, Netlify, Vercel, Cloudflare Pages, S3, GitHub Pages...).

- **Bản chính thức** (`npm run build`): nối với `https://api.ketkin.app`, ghi trong
  `.env.production` (công khai). Đây là bản chạy ở https://ketkin.app; `release/` trong kho
  là danh sách mã băm của đúng bản này. Cấu hình Cloudflare Pages: RELEASE.md, mục 3.
- **Server của riêng bạn**: sửa `VITE_API_ORIGIN` trong `.env.production` (hoặc đặt biến môi
  trường cùng tên) thành gốc API của bạn (`https://host[:port]`, không đường dẫn — sai dạng
  thì build dừng). Domain này được thêm vào `connect-src` của CSP (ngoài nó chỉ có
  `https://api.pwnedpasswords.com` cho phần kiểm tra mật khẩu bị lộ — `src/lib/pwned.ts`); root
  hash đổi theo, nên công bố đúng root của bản mình triển khai.
- **Chỉ lưu trên máy, không server**: để trống `VITE_API_ORIGIN=` rồi build.
- Thử trên máy: tạo `.env.development.local` (đã bị `.gitignore`) với
  `VITE_API_ORIGIN=http://127.0.0.1:8799` rồi `npm run dev`.

Lưu ý bắt buộc: site phải chạy trên **https** (hoặc localhost). WebCrypto
(`crypto.subtle`) không hoạt động trên `http://` với tên miền thật.

Bản build hiện tại dùng đường dẫn gốc (`/assets/...`), nên phải đặt ở gốc tên miền.
Nếu muốn đặt trong thư mục con (ví dụ `example.com/ket/`), thêm `base: '/ket/'`
vào `vite.config.ts` rồi build lại.

## Cấu trúc

```
src/
  main.tsx              điểm vào: chọn nền sáng/tối trước khi vẽ, polyfill cho máy cũ
  App.tsx               chọn trang giới thiệu / app; phần két + trang /dl nạp sau (file JS riêng)
  index.css             toàn bộ CSS + biến màu cho light/dark
  components/
    Landing.tsx         trang giới thiệu (khách mở bằng trình duyệt lần đầu); ảnh app ở public/shots/
    TopBar.tsx          thanh trên cùng (dùng chung cho app và trang giới thiệu dựng sẵn)
    AppProto.tsx        app két (danh sách, thư mục, hàng chờ, tìm, chọn, xuất, cài đặt...)
    Totp.tsx            ô mã 2 lớp trong mục tài khoản: mã đang chạy, nhập / quét QR khóa
    Authenticator.tsx   màn "Mã 2 lớp" kiểu Authenticator: mọi mã, nhập từ / xuất sang Google Authenticator
    PwnedCheck.tsx      kiểm tra mật khẩu bị lộ (1 mục / cả két trong Cài đặt) + mật khẩu dùng lại
    PassGen.tsx         bảng tạo mật khẩu (cụm từ dễ nhớ / ký tự ngẫu nhiên) + ô đổi mật khẩu của mục
  prerender.tsx         dựng sẵn trang giới thiệu thành HTML lúc build (chạy trong Node, không vào bản phát hành)
  lib/
    lazyChunks.ts       nạp phần két / trang /dl (file JS riêng) có kiểm mã băm sha384
    funnel.ts           phễu đếm ẩn danh (nhẹ, trang giới thiệu dùng được không nạp phần két)
    faq.ts              câu hỏi thường gặp — dùng cho trang giới thiệu và khối JSON-LD FAQPage lúc build
    crypto.ts           Argon2id (+ PBKDF2 cũ để mở két cũ), AES-GCM, seed 12 từ
    vaultStore.ts       logic két: thư mục, item, file, khóa/mở, mật khẩu máy, xuất, xóa
    identity.ts         khóa đăng nhập Ed25519 sinh từ 12 từ (ketkin-auth/1)
    sync.ts             đồng bộ với server (chỉ bật khi build có VITE_API_ORIGIN)
    draftStore.ts       lưu nháp hàng chờ xuống IndexedDB
    totp.ts             mã 2 lớp TOTP (RFC 6238): đọc khóa base32 / link otpauth://, tính mã bằng WebCrypto
    pwned.ts            hỏi Pwned Passwords theo k-anonymity: chỉ gửi 5 ký tự đầu mã băm SHA-1
    passgen.ts          tạo mật khẩu trên máy: cụm từ tiếng Việt không dấu / tiếng Anh (BIP39), ký tự ngẫu nhiên
    otpMigration.ts     đọc / tạo mã QR chuyển tài khoản (otpauth-migration://) của Google Authenticator
    qrEncode.ts         tạo mã QR (xuất mã 2 lớp sang app khác), không cần thư viện
    qrImage.ts          đọc mã QR trong ảnh / từ camera: BarcodeDetector có sẵn, không có thì jsQR (tải khi cần)
    csvImport.ts        đọc file CSV mật khẩu xuất từ trình duyệt / app khác (Chrome, Bitwarden, 1Password…)
    telegram.ts         cầu nối tối thiểu với Telegram Mini App (thay cho telegram-web-app.js)
    theme.ts, i18n.ts, project.ts
public/                 favicon, tài nguyên tĩnh
deploy/_headers         header cho Cloudflare Pages (RELEASE.md, mục 3)
dist/                   bản build (không đưa vào git — tự build lại)
release/                danh sách mã băm của bản build gần nhất (RELEASE.md)
scripts/                verify-release.mjs, check-licenses.mjs, test-totp.mjs, test-pwned.mjs, test-passgen.mjs,
                        test-csv-import.mjs, test-otp-migration.mjs, test-qr-encode.mjs
verify/                 trang kiểm tra mã băm độc lập (không nằm trong bản build)
server/                 backend Node: đăng nhập bằng chữ ký khóa sinh từ 12 từ, lưu vault/blob
                        đã mã hóa; scripts/ có các bài kiểm thử (server/README.md)
.github/workflows/      verify-live.yml: mỗi giờ so https://ketkin.app với mã nguồn
STATUS.md               trạng thái hiện tại, tính năng, mốc chính
SECURITY.md             cách báo lỗ hổng bảo mật
```

## Dữ liệu nằm ở đâu

- Metadata (cây thư mục, tiêu đề, nội dung ghi chú/tài khoản, `wrapSeed`): **localStorage**, đã mã hóa.
- File và thumbnail: **IndexedDB**, mã hóa từng khối 2MB, mỗi file một khóa riêng.
- `wrapPw` (mật khẩu bọc DEK): **IndexedDB riêng** (`DeviceTrust`) — khác hẳn vị trí
  `wrapSeed`, không bao giờ được đồng bộ lên server.
- Khóa két (DEK): chỉ nằm trong RAM khi két đang mở. Khóa két / đóng tab / tự khóa là mất.

Vì vậy **kho mã này không chứa dữ liệu két của bạn** — dữ liệu nằm trong trình duyệt
trên máy bạn.

### Đồng bộ nhiều máy (khi build có `VITE_API_ORIGIN`)

- Gửi lên server **đúng bản trên đĩa**: phần đầu để mở bằng 12 từ (`wrapSeed`, salt, tham
  số Argon2id) + chỉ mục mã hóa nguyên khối + `rev`; và ciphertext từng file/thumbnail.
  Không bao giờ gửi: DEK, mật khẩu, `wrapPw`, 12 từ, bí mật đăng nhập.
- Máy mới: **Tôi đã có két** → nhập 12 từ → app đăng nhập bằng khóa sinh từ 12 từ, tải két
  về, mở bằng 12 từ rồi hỏi đặt mật khẩu riêng cho máy đó. File chỉ tải về (vẫn mã hóa)
  khi mở tới.
- Hai máy cùng sửa: mỗi lần ghi nêu `rev` gốc; máy khác đã ghi trước thì server trả 409,
  app tải bản mới, **gộp trên máy** (server không đọc được nên không gộp hộ) rồi ghi lại.
  Mục có ở cả hai bản → giữ bản sửa sau; mục đã xóa có "dấu xóa" trong chỉ mục mã hóa nên
  không sống lại; thư mục cha bị xóa ở máy kia → mục con ra gốc thay vì mất.
- Bản trên server không giải mã được với đúng `vaultId`/`rev` (bị sửa) → app báo lỗi,
  **không gộp, không ghi đè**.
- Xóa tài khoản (Cài đặt → Vùng nguy hiểm): xóa trên server trước bằng chữ ký mới, lỗi thì
  không xóa gì. Máy khác còn bản sao thì giữ bản đó nhưng **không tự tạo lại tài khoản**.
- Tài khoản mới phải tạo lần đầu từ trong Telegram (chống tài khoản rác); két vẫn dùng
  bình thường trên máy khi chưa có tài khoản.
- Không có cách khôi phục nếu mất cả mật khẩu và 12 từ seed — kể cả khi có server.

## Bảo mật (đọc trước khi dùng thật)

- DEK 32 byte ngẫu nhiên cho mỗi két, được bọc 2 lần bằng Argon2id (t=2 m=19MB p=1), mỗi
  lần salt riêng:
  - Bọc bằng **seed phrase** chuẩn BIP39 (12/24 từ, bộ 2048 từ `@scure/bip39`, có checksum
    chống gõ sai) → `wrapSeed`. Đây là thứ được đồng bộ lên server.
  - Bọc bằng **mật khẩu** → `wrapPw`, nhưng lưu **riêng theo từng máy** (IndexedDB,
    `DeviceTrust`), **không bao giờ** nằm trong dữ liệu đồng bộ. Máy chưa từng "kích hoạt"
    (chưa đặt mật khẩu trên máy đó) thì mật khẩu không mở được — phải dùng seed trước.
  - Đổi mật khẩu (Cài đặt → Mật khẩu máy này) hoặc quên mật khẩu (màn mở khóa → "Quên mật
    khẩu?" → 12 từ): phải chứng minh lại bằng mật khẩu hiện tại hoặc 12 từ — két đang mở
    thôi chưa đủ. Chỉ bọc lại DEK cho máy này; dữ liệu, 12 từ, server và máy khác không đổi.
  - Vì vậy: ai lấy được dữ liệu trên server + biết mật khẩu vẫn **không** mở được két từ
    máy khác — phải có đúng seed phrase. Mất máy thật (đã kích hoạt) + bị biết mật khẩu mới
    là bị lộ két trên đúng máy đó — đánh đổi này được báo rõ cho người dùng trong app.
- File: mỗi file có khóa AES-GCM 256 riêng, khóa này lại được bọc bằng DEK của két.
- Mọi thứ lưu xuống máy đều là ciphertext; mở khóa sai thì không đọc được gì.
- Đăng nhập server: tài khoản là khóa công khai Ed25519 sinh từ 12 từ (`src/lib/identity.ts`),
  đăng nhập bằng cách ký thử thách. Server không lưu ID Telegram; Telegram chỉ dùng để chống
  tạo tài khoản rác. Khóa đăng nhập tách khỏi khóa mở két. Chi tiết: `server/README.md`.
- **Đếm link nguồn:** mở bằng `t.me/KetKinAppBot?startapp=<nguồn>` hoặc `ketkin.app/?src=<nguồn>` thì
  app báo server một lần (mỗi máy, mỗi nguồn); server chỉ cộng con số theo (nguồn, ngày), không lưu
  tài khoản, ID Telegram hay IP (`server/src/routes/stats.js`). Không có API đọc số liệu — chủ server
  xem bằng `node scripts/stats.mjs` trên VPS.
- **Phễu người dùng mới:** mở trang giới thiệu → bấm sang Telegram → vào app → tạo két → lưu món đầu
  tiên → quay lại hôm sau (D1). Mỗi bước app báo server một lần (mỗi máy), kèm nguồn đầu tiên đã nhớ; server cũng chỉ cộng
  con số theo (bước, nguồn, ngày). Không dùng Google Analytics hay dịch vụ đếm bên ngoài.
- Điều khoản dịch vụ và quyền riêng tư: `docs/DIEU-KHOAN.md`.
- **Tương thích ngược**: két tạo bằng các bản trước (PBKDF2/wordlist cũ, hoặc `wrapPw` còn
  kẹt chung trong record) vẫn mở được bình thường bằng đúng mật khẩu/seed cũ — mở xong tự
  nâng cấp/dời chỗ ngầm, không cần làm gì, không mất dữ liệu.

## Kiểm thử

- Server: `server/scripts/test-auth.mjs` — đăng nhập, đồng bộ, xóa tài khoản, giới hạn, chống
  rollback (cách chạy: `server/README.md`, mục Kiểm thử). `server/scripts/test-upload.mjs` — tải file lên theo phần. `server/scripts/test-cloudflare.mjs` — IP thật sau Cloudflare. `server/scripts/test-challenges.mjs` — thử thách đăng nhập, giới hạn theo IP.
- Mã 2 lớp: `node scripts/test-totp.mjs` (Node ≥ 23) — bộ số chuẩn RFC 6238 (SHA1/256/512) và các
  dạng khóa người dùng hay dán.
- Kiểm tra mật khẩu bị lộ: `node scripts/test-pwned.mjs` (dịch vụ giả, không gọi mạng; thêm `--live`
  để hỏi dịch vụ thật 1 lần với mật khẩu mẫu "password").
- Tạo mật khẩu: `node scripts/test-passgen.mjs` — danh sách từ (không trùng, không từ tục), chọn
  đều, đủ loại ký tự, độ mạnh mặc định ≥ 50 bit.
- Nhập CSV: `node scripts/test-csv-import.mjs` — tách CSV (ngoặc kép, xuống dòng trong ô, BOM,
  chấm phẩy), nhận đủ 8 kiểu file (Chrome, Firefox, Safari, Bitwarden, 1Password, LastPass, KeePass,
  Dashlane), mã 2 lớp, bỏ dòng trùng / không phải tài khoản.
- Nhập từ Google Authenticator: `node scripts/test-otp-migration.mjs` — mẫu công khai, nhiều mã QR,
  SHA256 / 8 số, bỏ HOTP / MD5 / khóa ngắn, dữ liệu hỏng, mã tính ra đúng RFC 6238.
- Xuất mã 2 lớp / tạo mã QR: `node scripts/test-qr-encode.mjs` — tạo mã QR mọi mức sửa lỗi × phiên bản
  1–40 rồi đọc lại bằng jsQR, link xuất Google Authenticator đọc lại đúng (nhiều mã QR, bỏ chu kỳ lạ).
- Bản phát hành: `npm run build` rồi `node scripts/verify-release.mjs --dir dist` (build lại phải
  ra đúng `release/`); GitHub Action `verify-live.yml` làm việc này và so cả https://ketkin.app.
- Giao diện: chưa có bộ kiểm thử tự động.

## Trạng thái

Xem `STATUS.md` — trạng thái hiện tại, tính năng và các mốc chính.

## Phát hành và kiểm tra

Mỗi bản build có danh sách mã băm và một root hash công bố được; ai cũng tự build lại
và so được. Xem `RELEASE.md`. Rà giấy phép thư viện: `npm run check:licenses`.

## Báo lỗ hổng bảo mật

Báo riêng qua GitHub, đừng mở issue công khai — xem `SECURITY.md`.

## Giấy phép

KetKin (cả app trong thư mục này và `server/`) là phần mềm tự do theo
**GNU Affero General Public License v3.0 only** (`AGPL-3.0-only`), xem file `LICENSE`.

Nói gọn: ai cũng được dùng, đọc, sửa và phân phối lại. Ai phát hành bản đã sửa —
kể cả chỉ chạy nó thành dịch vụ cho người khác dùng qua mạng — phải công khai mã nguồn
đã sửa theo cùng giấy phép. Không ai lấy được mã này để làm một bản đóng có cài cửa sau.

Thư viện bên thứ ba giữ giấy phép riêng của chúng (MIT, Apache-2.0, ISC, BSD, MPL-2.0…;
font theo SIL OFL 1.1) — đều là phần mềm tự do, tương thích AGPL-3.0.
