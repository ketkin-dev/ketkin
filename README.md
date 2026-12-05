# Két Kín — bản v12

Két cá nhân mã hóa đầu-cuối, chạy hoàn toàn phía trình duyệt (không có backend).
Toàn bộ dữ liệu được mã hóa trên máy người dùng trước khi lưu; khóa không rời khỏi máy.

## Chạy thử

```bash
npm install        # hoặc: pnpm install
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
Không cần server, không cần database, không cần biến môi trường.

Lưu ý bắt buộc: site phải chạy trên **https** (hoặc localhost). WebCrypto
(`crypto.subtle`) không hoạt động trên `http://` với tên miền thật.

Bản build hiện tại dùng đường dẫn gốc (`/assets/...`), nên phải đặt ở gốc tên miền.
Nếu muốn đặt trong thư mục con (ví dụ `example.com/ket/`), thêm `base: '/ket/'`
vào `vite.config.ts` rồi build lại.

## Cấu trúc

```
src/
  main.tsx              điểm vào, set theme sáng/tối, polyfill cho máy cũ
  App.tsx               trang giới thiệu + gắn app
  index.css             toàn bộ CSS + biến màu cho light/dark
  components/
    AppProto.tsx        app két chính (danh sách, thư mục, hàng chờ, tìm, chọn, xuất...)
    VaultDemo.tsx       phần demo nhỏ trên trang giới thiệu
    InitDataDemo.tsx    phần minh họa dữ liệu Telegram gửi lên
    layout/, ui/        khối giao diện dùng lại
  lib/
    crypto.ts           PBKDF2, AES-GCM, seed 12 từ, wrap/unwrap DEK
    vaultStore.ts       toàn bộ logic két: thư mục, item, file, khóa/mở, xuất, xóa
    draftStore.ts       lưu nháp hàng chờ xuống IndexedDB
    demoData.ts         dữ liệu mẫu
public/                 favicon, tài nguyên tĩnh
dist/                   bản build (không đưa vào git — tự build lại)
release/                danh sách mã băm của bản build gần nhất (RELEASE.md)
scripts/                verify-release.mjs, check-licenses.mjs
verify/                 trang kiểm tra mã băm độc lập (không nằm trong bản build)
tests/                  script kiểm thử tự động (puppeteer)
STATUS.md               nhật ký từng bản và những gì đã kiểm chứng
server/                 backend Node riêng: đăng nhập bằng chữ ký khóa sinh từ 12 từ + lưu
                        vault/blob theo mã tài khoản (xem server/README.md) — CHƯA nối với frontend
```

## Dữ liệu nằm ở đâu

- Metadata (cây thư mục, tiêu đề, nội dung ghi chú/tài khoản, `wrapSeed`): **localStorage**, đã mã hóa.
- File và thumbnail: **IndexedDB**, mã hóa từng khối 2MB, mỗi file một khóa riêng.
- `wrapPw` (mật khẩu bọc DEK): **IndexedDB riêng** (`DeviceTrust`) — khác hẳn vị trí
  `wrapSeed`, cố tình không đi theo nếu sau này đồng bộ `localStorage` lên server.
- Khóa két (DEK): chỉ nằm trong RAM khi két đang mở. Khóa két / đóng tab / tự khóa là mất.

Vì vậy **gói zip này không chứa dữ liệu két của bạn** — dữ liệu nằm trong trình duyệt
trên máy bạn. Muốn mang dữ liệu sang máy khác: mở két → nút **Xuất** → chọn mục → tải về.
Không có đồng bộ nhiều máy; cũng không có cách khôi phục nếu mất cả mật khẩu và 12 từ seed.

## Bảo mật (đọc trước khi dùng thật)

- DEK 32 byte ngẫu nhiên cho mỗi két, được bọc 2 lần bằng Argon2id (t=2 m=19MB p=1), mỗi
  lần salt riêng:
  - Bọc bằng **seed phrase** chuẩn BIP39 (12/24 từ, bộ 2048 từ `@scure/bip39`, có checksum
    chống gõ sai) → `wrapSeed`. Đây là thứ (sau này) đồng bộ lên server.
  - Bọc bằng **mật khẩu** → `wrapPw`, nhưng lưu **riêng theo từng máy** (IndexedDB,
    `DeviceTrust`), **không bao giờ** nằm trong dữ liệu đồng bộ. Máy chưa từng "kích hoạt"
    (chưa đặt mật khẩu trên máy đó) thì mật khẩu không mở được — phải dùng seed trước.
  - Vì vậy: ai lấy được dữ liệu trên server + biết mật khẩu vẫn **không** mở được két từ
    máy khác — phải có đúng seed phrase. Mất máy thật (đã kích hoạt) + bị biết mật khẩu mới
    là bị lộ két trên đúng máy đó — đánh đổi này được báo rõ cho người dùng trong app.
- File: mỗi file có khóa AES-GCM 256 riêng, khóa này lại được bọc bằng DEK của két.
- Mọi thứ lưu xuống máy đều là ciphertext; mở khóa sai thì không đọc được gì.
- Đăng nhập server: tài khoản là khóa công khai Ed25519 sinh từ 12 từ (`src/lib/identity.ts`),
  đăng nhập bằng cách ký thử thách. Server không lưu ID Telegram; Telegram chỉ dùng để chống
  tạo tài khoản rác. Khóa đăng nhập tách khỏi khóa mở két. Chi tiết: `server/README.md`.
- Đây là bản demo/prototype: app chưa đồng bộ nhiều máy thật (có `server/` nhưng chưa nối
  `vaultStore.ts` vào). Trước khi mở cho người dùng thật: nối `vaultStore.ts` với `server/` để
  đồng bộ đúng phần `VaultRecord` (không có `wrapPw`), rồi thử trong Telegram thật.
- **Tương thích ngược**: két tạo bằng các bản trước (PBKDF2/wordlist cũ, hoặc `wrapPw` còn
  kẹt chung trong record) vẫn mở được bình thường bằng đúng mật khẩu/seed cũ — mở xong tự
  nâng cấp/dời chỗ ngầm, không cần làm gì, không mất dữ liệu.

## Kiểm thử

`tests/` có script kiểm thử tự động bằng puppeteer (`verify-v8` … `verify-v12`,
`test-*.mjs`). Chạy:

```bash
npm run preview -- --port 4173
node tests/verify-v12.mjs            # hoặc TEST_URL=https://... node tests/verify-v12.mjs
```

Cần `puppeteer-core` (đã có trong devDependencies) và một bản Chromium/Chrome.

## Nhật ký thay đổi

Xem `STATUS.md` — mỗi bản ghi rõ đã đổi gì và đã kiểm chứng những gì.

## Phát hành và kiểm tra

Mỗi bản build có danh sách mã băm và một root hash công bố được; ai cũng tự build lại
và so được. Xem `RELEASE.md`. Rà giấy phép thư viện: `npm run check:licenses`.

## Giấy phép

KetKin (cả app trong thư mục này và `server/`) là phần mềm tự do theo
**GNU Affero General Public License v3.0 only** (`AGPL-3.0-only`), xem file `LICENSE`.

Nói gọn: ai cũng được dùng, đọc, sửa và phân phối lại. Ai phát hành bản đã sửa —
kể cả chỉ chạy nó thành dịch vụ cho người khác dùng qua mạng — phải công khai mã nguồn
đã sửa theo cùng giấy phép. Không ai lấy được mã này để làm một bản đóng có cài cửa sau.

Thư viện bên thứ ba giữ giấy phép riêng của chúng (MIT, Apache-2.0, ISC, BSD, MPL-2.0…;
font theo SIL OFL 1.1) — đều là phần mềm tự do, tương thích AGPL-3.0.
