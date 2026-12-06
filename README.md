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

> `dist/` trong gói này là bản build sẵn của v12. Muốn chạy phải mở qua http(s),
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
  thì build dừng). Domain này được thêm vào `connect-src` của CSP, và chỉ domain này; root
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
  App.tsx               thanh trên cùng (ngôn ngữ, sáng/tối) + trang giới thiệu / app
  index.css             toàn bộ CSS + biến màu cho light/dark
  components/
    Landing.tsx         trang giới thiệu (khách mở bằng trình duyệt lần đầu)
    AppProto.tsx        app két (danh sách, thư mục, hàng chờ, tìm, chọn, xuất, cài đặt...)
  lib/
    crypto.ts           Argon2id (+ PBKDF2 cũ để mở két cũ), AES-GCM, seed 12 từ
    vaultStore.ts       logic két: thư mục, item, file, khóa/mở, mật khẩu máy, xuất, xóa
    identity.ts         khóa đăng nhập Ed25519 sinh từ 12 từ (ketkin-auth/1)
    sync.ts             đồng bộ với server (chỉ bật khi build có VITE_API_ORIGIN)
    draftStore.ts       lưu nháp hàng chờ xuống IndexedDB
    telegram.ts         cầu nối tối thiểu với Telegram Mini App (thay cho telegram-web-app.js)
    theme.ts, i18n.ts, project.ts
public/                 favicon, tài nguyên tĩnh
deploy/_headers         header cho Cloudflare Pages (RELEASE.md, mục 3)
dist/                   bản build (không đưa vào git — tự build lại)
release/                danh sách mã băm của bản build gần nhất (RELEASE.md)
scripts/                verify-release.mjs, check-licenses.mjs
verify/                 trang kiểm tra mã băm độc lập (không nằm trong bản build)
server/                 backend Node: đăng nhập bằng chữ ký khóa sinh từ 12 từ, lưu vault/blob
                        đã mã hóa; scripts/ có test-auth, kiểm tra VPS, sao lưu (server/README.md)
.github/workflows/      verify-live.yml: mỗi 6 giờ so https://ketkin.app với mã nguồn
STATUS.md               nhật ký từng bản và những gì đã kiểm chứng
SECURITY.md             cách báo lỗ hổng bảo mật
```

## Dữ liệu nằm ở đâu

- Metadata (cây thư mục, tiêu đề, nội dung ghi chú/tài khoản, `wrapSeed`): **localStorage**, đã mã hóa.
- File và thumbnail: **IndexedDB**, mã hóa từng khối 2MB, mỗi file một khóa riêng.
- `wrapPw` (mật khẩu bọc DEK): **IndexedDB riêng** (`DeviceTrust`) — khác hẳn vị trí
  `wrapSeed`, không bao giờ được đồng bộ lên server.
- Khóa két (DEK): chỉ nằm trong RAM khi két đang mở. Khóa két / đóng tab / tự khóa là mất.

Vì vậy **gói zip này không chứa dữ liệu két của bạn** — dữ liệu nằm trong trình duyệt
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
- **Gói trả phí** (Telegram Stars, mặc định tắt): két đã trả tiền thì server lưu ID Telegram người
  trả cạnh mã tài khoản để hoàn tiền được — nội dung két vẫn không ai đọc được. Hết hạn chỉ tạm
  khóa phần vượt hạn mức, không xóa. Điều khoản + hoàn tiền: `docs/DIEU-KHOAN.md`; kỹ thuật:
  `server/README.md`, mục "Gói trả phí".
- Đồng bộ server đã thử đầy đủ trên máy (2 "máy" = 2 origin trình duyệt, server cục bộ);
  API thật đã chạy ở `https://api.ketkin.app` nhưng **chưa thử trong Telegram thật** trên
  điện thoại. Đó là bước trước khi mở cho người dùng thật.
- **Tương thích ngược**: két tạo bằng các bản trước (PBKDF2/wordlist cũ, hoặc `wrapPw` còn
  kẹt chung trong record) vẫn mở được bình thường bằng đúng mật khẩu/seed cũ — mở xong tự
  nâng cấp/dời chỗ ngầm, không cần làm gì, không mất dữ liệu.

## Kiểm thử

- Server: `server/scripts/test-auth.mjs` — đăng nhập, đồng bộ, xóa tài khoản, giới hạn, chống
  rollback (cách chạy: `server/README.md`, mục Kiểm thử). `server/scripts/test-billing.mjs` — gói,
  thanh toán Stars, khóa phần vượt hạn mức, hoàn tiền (tự chạy Bot API giả, không cần gì thêm).
- Bản phát hành: `npm run build` rồi `node scripts/verify-release.mjs --dir dist` (build lại phải
  ra đúng `release/`); GitHub Action `verify-live.yml` làm việc này và so cả https://ketkin.app.
- Giao diện: chưa có bộ kiểm thử tự động. Bộ script puppeteer cũ (viết cho giao diện v8–v12,
  không còn chạy được) đã gỡ ở v43; vẫn xem được trong lịch sử git.

## Nhật ký thay đổi

Xem `STATUS.md` — mỗi bản ghi rõ đã đổi gì và đã kiểm chứng những gì.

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
