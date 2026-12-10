# Két Kín — backend

Backend tối giản cho đúng 2 việc:

1. **Đăng nhập bằng chữ ký**: tài khoản là một khóa công khai Ed25519 mà app sinh từ
   12 từ của người dùng. Đăng nhập = ký một thử thách server cấp. Server không giữ ID
   Telegram, tên hay số điện thoại — không biết két nào của ai.
2. **Lưu/trả lại** vault đã mã hóa + file ciphertext, tra theo mã tài khoản
   (`accountId` = SHA-256 của khóa công khai).

Server **không bao giờ thấy** mật khẩu, seed phrase, DEK hay plaintext — chỉ nhận
và trả lại đúng những gì client đã mã hóa trước khi gửi lên. Không DB ngoài, không
module native phải compile — vault lưu thành file JSON phẳng, file lưu trực tiếp
xuống đĩa theo thư mục mỗi tài khoản. Đủ cho quy mô cá nhân/nhóm nhỏ; xem mục "Giới
hạn" ở cuối để biết khi nào cần đổi sang DB thật.

## Chạy thử

```bash
cp .env.example .env
# sửa .env: BOT_TOKEN (token thật từ @BotFather), SESSION_SECRET (chuỗi ngẫu nhiên dài),
# ALLOWED_ORIGIN (domain Mini App đã deploy), API_ORIGIN (domain của chính API này)
npm install
npm run dev        # http://localhost:8787
```

## Đăng nhập bằng khóa (ketkin-auth/1)

Cách dẫn khóa phía app (mọi bản app — web, Android — phải ra cùng một khóa):

```
bip39Seed  = BIP39 mnemonicToSeed(12 từ đã chuẩn hóa, passphrase rỗng)   // PBKDF2-SHA512, 2048 vòng
authSecret = HKDF-SHA256(ikm = bip39Seed, salt = "ketkin", info = "ketkin/auth-ed25519/v1", 32 byte)
publicKey  = Ed25519(authSecret)
accountId  = hex(SHA-256(publicKey))
```

Khóa đăng nhập tách hẳn khỏi khóa mở két (Argon2id + salt riêng): lộ khóa đăng nhập
không mở được két. Ví dụ kiểm tra (12 từ chuẩn BIP39 dùng để thử, KHÔNG dùng thật):
`abandon ×11 about` → `pub = P5ACRbqgTZ89KhjGYdC3sAcZZHw2SnSNogbbKdqW_vw`,
`accountId = a0e7ad3873044fcdca20a6a4a04b6137e6ba9845a683593869071bc7f1745351`.

Chuỗi được ký (UTF-8, mỗi dòng cách nhau `\n`, không có dòng trống cuối):

```
ketkin-auth/1
purpose: <login | register | delete>
audience: <API_ORIGIN, vd https://api.example.org>
nonce: <nonce từ /api/auth/challenge>
pub: <khóa công khai base64url, 43 ký tự>
```

- `purpose` gắn chữ ký với một việc: chữ ký đăng nhập không dùng được để xóa két.
- `audience` là origin API mà app đang gọi (app tự biết, KHÔNG lấy từ server): chữ ký xin
  cho một server giả không dùng lại được ở server thật.
- `nonce` sống `CHALLENGE_TTL_SECONDS` (mặc định 120 giây), dùng một lần. Server tự ký nonce
  (HMAC, khóa sinh mỗi lần khởi động), không giữ gì lúc cấp; khởi động lại thì nonce đang chờ hết hiệu lực.

**Telegram chỉ dùng để chống tài khoản rác**: tạo tài khoản MỚI phải gửi kèm `initData`
còn mới của Telegram; mỗi người Telegram tạo tối đa `REGISTRATIONS_PER_TELEGRAM_USER_PER_DAY`
tài khoản/ngày. Bộ đếm chỉ nằm trong RAM, khóa bằng HMAC của ID; ID Telegram không được
ghi xuống đĩa và không lưu cạnh tài khoản. Đăng nhập về sau không cần Telegram.

## Kiểm thử

`scripts/test-auth.mjs` chạy 36 bước trên một server thử đang chạy: tạo tài khoản,
đăng nhập, dùng lại nonce, sai mục đích, sai audience, chữ ký khóa khác, initData giả,
giới hạn tạo tài khoản, ghi két phải nêu `rev` gốc (thiếu → 428, cũ → 409, 2 lần ghi đua
nhau chỉ 1 lần qua), két/file/danh sách blob tách theo tài khoản, xóa két cần chữ ký mới,
token cũ hết hiệu lực sau khi xóa, trên đĩa không có ID Telegram.

```bash
# server thử: dữ liệu riêng, token thử (không dùng .env thật)
PORT=8799 BOT_TOKEN=test-only SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") \
  ALLOWED_ORIGIN=http://localhost:5173 API_ORIGIN=http://127.0.0.1:8799 DATA_DIR=/tmp/ketkin-test node src/index.js &

BASE=http://127.0.0.1:8799 AUDIENCE=http://127.0.0.1:8799 BOT_TOKEN=test-only DATA_DIR=/tmp/ketkin-test \
  node scripts/test-auth.mjs
```

Các bài thử tự chạy server thử riêng (không cần gì thêm, không đụng dữ liệu thật):
`scripts/test-upload.mjs` — tải lên theo phần (gửi tiếp, đứt kết nối, 2 lượt cùng lúc, hạn mức,
ghép đúng từng byte, dọn phần dở); `scripts/test-cloudflare.mjs` — đọc IP thật sau Cloudflare,
không giả mạo được. `scripts/test-challenges.mjs` — thử thách đăng nhập và giới hạn
số lần gọi theo IP (không cần server; đặt `BOT_TOKEN`, `SESSION_SECRET`, `ALLOWED_ORIGIN` giả).

`scripts/make-test-initdata.js` vẫn sinh được initData giả lập (ký bằng `BOT_TOKEN`) để
thử `/api/auth/register` bằng tay.

## API

| Method | Path | Auth | Ghi chú |
|---|---|---|---|
| POST | `/api/auth/challenge` | — | Body `{purpose}` (`login`/`register`/`delete`) → `{nonce, expiresIn}`. |
| POST | `/api/auth/register` | — | Body `{pub, nonce, sig, initData}` → `{token, accountId, created}`. Tài khoản đã có → coi như đăng nhập (`created: false`). Quá giới hạn → 429 `REGISTRATION_LIMIT`. |
| POST | `/api/auth/login` | — | Body `{pub, nonce, sig}` → `{token, accountId}`. Chưa có tài khoản → 404 `ACCOUNT_NOT_FOUND`. |
| GET | `/api/vault` | Bearer | Trả `VaultRecord` đã lưu, hoặc 404 nếu chưa tạo két. |
| PUT | `/api/vault` | Bearer | Ghi bản két mới (client luôn gửi full object). Bắt buộc header `X-Ketkin-Base-Rev` = `rev` của bản client dựa vào (0 = chưa có két). Khác `rev` đang lưu → 409 `REV_CONFLICT` kèm `rev` hiện tại (máy khác vừa ghi — client tải về, gộp, ghi lại). Thiếu header → 428. `rev` mới phải lớn hơn gốc. Các lần ghi cùng tài khoản chạy lần lượt. |
| DELETE | `/api/vault` | Bearer + chữ ký mới | Xóa vault + backup + toàn bộ blob + chính tài khoản. Bắt buộc header `X-Ketkin-Proof: <nonce>.<sig>` (nonce xin với `purpose: delete`, ký bằng khóa của đúng tài khoản). Thiếu/sai → 401 `FRESH_PROOF_REQUIRED`. |
| GET | `/api/blobs` | Bearer | Danh sách blob của tài khoản `{now, blobs:[{id,size,at}]}` — client dùng để biết cần tải lên gì và dọn blob không còn mục nào trỏ tới (chỉ blob cũ hơn 1 ngày). |
| PUT | `/api/blobs/:blobId` | Bearer | Ghi ciphertext file (stream thẳng xuống đĩa). **Bất biến**: blobId đã tồn tại → 409 (sửa file = tạo blob mới). |
| GET | `/api/blobs/:blobId/upload` | Bearer | Tải lên theo phần: server đã nhận bao nhiêu byte `{offset, partMax}` (để gửi tiếp sau khi đứt mạng). Blob đã có → 409. |
| PUT | `/api/blobs/:blobId/upload?offset=N&total=T` | Bearer | Gửi 1 phần (≤ 16 MB; app gửi 8 MB) nối tiếp vào `.uploads/<blobId>`. Chưa đủ → `{offset}`; đủ T byte → thành blob (bất biến) `{ok, done, size}`. Lệch chỗ → 409 `OFFSET` kèm `offset`; đang nhận phần khác của file này → 409 `UPLOAD_BUSY`. Hạn mức + chỗ trống ổ tính cho cả phần còn lại ngay từ phần đầu; phần tải dở tính vào hạn mức, quá 24 giờ bị dọn. |
| GET | `/api/blobs/:blobId` | Bearer | Stream ciphertext file về. File đang **tạm khóa** (két vượt hạn mức) → 402 `LOCKED`. |
| DELETE | `/api/blobs/:blobId` | Bearer | Xóa mềm: chuyển vào `.trash`, tự dọn sau `BLOB_TRASH_SECONDS` (mặc định 3 ngày). Trash vẫn tính vào quota. |
| GET | `/api/account/storage` | Bearer | Hạn mức, đã dùng, file đang khóa. |
| POST | `/api/handoff?ttl=` | Bearer | Bản mã hóa dùng 1 lần (trang /dl: 10 phút; "Gửi tự hủy" /s: `ttl` = 3600 / 86400 / 604800 giây, giá trị khác → 400 `BAD_TTL`) → `{id, expiresIn}`. Tối đa 95 MB một bản; mỗi tài khoản giữ tối đa 300 MB bản chưa ai mở (`HANDOFF_MAX_ACCOUNT_BYTES`, vượt → 429 `ACCOUNT_FULL`), cả server 2 GB (`HANDOFF_MAX_TOTAL_BYTES`). |
| GET | `/api/handoff/:id` | — | Trả bản mã hóa đúng **1 lần** rồi xóa (2 người mở cùng lúc: 1 người nhận, người kia 404). Hết hạn / đã mở → 404. Khóa giải mã nằm sau # của link, không tới server. |

`Bearer` = token từ `/api/auth/login` hoặc `/register`, hết hạn sau `SESSION_TTL_SECONDS`
(mặc định 24h) — app tự ký thử thách mới để lấy token khác, không hỏi lại người dùng.
Tài khoản đã xóa thì token cũ hết dùng được ngay, kể cả khi chưa hết hạn.

Vì sao xóa két cần chữ ký mới: token Bearer sống 24h, lộ token (log, máy bị mượn) thì
kẻ khác chỉ đọc được ciphertext — nhưng nếu chỉ cần token là xóa được thì mất sạch. Đòi
chữ ký mới buộc thao tác xóa phải đến từ người đang giữ 12 từ (hoặc máy đã mở két).

### Sao lưu & khôi phục

- Mỗi lần `PUT /api/vault`, bản đang có được chép sang
  `data/vault-backups/<accountId>/<epoch>.json` — tối đa 1 bản mỗi
  `VAULT_BACKUP_INTERVAL_SECONDS` (mặc định 1h), giữ `VAULT_BACKUP_KEEP` bản mới nhất
  (mặc định 48 ≈ 2 ngày). Backup chỉ là ciphertext, như file gốc.
- Khôi phục thủ công (khi client ghi hỏng / bị ghi đè): dừng server, chép bản backup muốn
  dùng đè lên `data/vaults/<accountId>.json`, chạy lại server.
- Blob bị xóa nằm ở `data/blobs/<accountId>/.trash/<blobId>.<ms>`; khôi phục = đổi tên về
  `data/blobs/<accountId>/<blobId>` trước khi bị dọn.
- Tài khoản: `data/accounts/<accountId>.json` = `{pub, createdAt}`, không gì khác.
- `DELETE /api/vault` xóa luôn backup, trash và tài khoản — đó là chủ đích của "xóa két".
  Bản sao lưu ngoài server (nếu có) không sửa được từng phần: két đã xóa còn nằm trong đó
  tới khi bản cũ hết hạn, tối đa khoảng 5 tuần (vẫn chỉ là ciphertext).

### Biến môi trường (xem `.env.example`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `HOST` | 127.0.0.1 | địa chỉ lắng nghe; chỉ đổi thành `0.0.0.0` khi chạy trong container |
| `API_ORIGIN` | (theo request) | origin công khai của API, nằm trong chuỗi app ký — **đặt rõ khi deploy** |
| `CHALLENGE_TTL_SECONDS` | 120 | thử thách đăng nhập sống bao lâu |
| `INIT_DATA_MAX_AGE_SECONDS` | 3600 | initData (chỉ dùng lúc tạo tài khoản) cũ hơn → từ chối |
| `REGISTRATIONS_PER_TELEGRAM_USER_PER_DAY` | 3 | số tài khoản mới mỗi người Telegram/ngày |
| `VAULT_BACKUP_INTERVAL_SECONDS` | 3600 | khoảng cách tối thiểu giữa 2 bản backup |
| `VAULT_BACKUP_KEEP` | 48 | số bản backup giữ lại mỗi tài khoản |
| `BLOB_TRASH_SECONDS` | 259200 | thời gian blob đã xóa nằm trong trash |
| `MAX_VAULT_BYTES_PER_USER` | 2GB | hạn mức mỗi tài khoản |
| `MIN_FREE_DISK_BYTES` | 2GB | ổ đĩa còn ít hơn → từ chối tải lên (507 `SERVER_FULL`) |

### Header bảo mật ở chỗ host frontend

Bản build frontend đã tự chèn Content-Security-Policy dạng thẻ `<meta>` (xem
`vite.config.ts`), và ghi cùng chính sách đó vào `deploy/_headers` (bản dùng thật, xem
`../RELEASE.md`). Thẻ meta **không** đặt được `frame-ancestors`, nên host khác tối thiểu cần header, ví dụ:

```
Content-Security-Policy: frame-ancestors https://web.telegram.org https://*.telegram.org
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

Khi nối frontend với server này: thêm domain API vào `connect-src`. Telegram WebApp SDK nên
chép một bản cố định vào `public/` thay vì nạp từ telegram.org (để nó nằm trong danh sách mã băm).

**Đừng để server này phát luôn frontend.** Frontend đặt ở một host tĩnh riêng, không cookie,
không đăng nhập — để không ai phát được mã độc cho riêng một người dùng. Chi tiết, kèm bộ
header đầy đủ và cách công bố/kiểm tra mã băm mỗi bản build: `../RELEASE.md`.

## Giới hạn đã biết (chấp nhận được ở quy mô nhỏ, cần biết trước khi scale)

- **Lưu file JSON phẳng cho vault**: mỗi PUT ghi cả bản két, nhưng phải nêu `rev` gốc
  (`X-Ketkin-Base-Rev`) nên không đè mù lên thay đổi của máy khác; khóa ghi theo tài khoản
  nằm trong RAM của **một** tiến trình Node — chạy nhiều tiến trình/máy chủ thì phải chuyển
  sang DB có transaction (Postgres/SQLite). Bản trước vẫn lấy lại được từ `vault-backups`.
- **Gộp két nằm ở client**: mục có ở cả hai bản thì giữ bản sửa sau (theo giờ máy); dấu xóa
  giữ tối đa 5000 dấu gần nhất — máy bỏ không đồng bộ rất lâu có thể làm vài mục đã xóa cũ
  sống lại. 2 máy sửa CÙNG một mục cùng lúc thì bản sửa sau thắng, không trộn từng chữ.
- **Server trả bản két cũ (rollback)**: client đã tự phát hiện (từ schema 5) — `rev`
  nằm trong AAD của chỉ mục mã hóa, mỗi máy nhớ rev cao nhất từng thấy. Server không cần
  làm gì thêm, nhưng phải lưu nguyên vẹn `index` + `rev` client gửi lên. Giới hạn: máy
  mới (chưa có mốc) tin bản đầu tiên server đưa.
- **Metadata server còn thấy** (từ schema 5): khóa công khai đăng nhập, vaultId + phần
  đầu mở két, `rev` (số lần ghi), số blob, kích thước đã làm tròn (Padmé), thời điểm
  ghi/tải lên, IP. Cây thư mục, loại mục, thời gian, kích thước thật, liên kết mục↔blob
  đều nằm trong `index` mã hóa; id blob là chuỗi ngẫu nhiên.
- **Lúc tạo tài khoản server có thấy initData** (trong đó có ID Telegram) — code này không
  ghi nó xuống đĩa, nhưng một server bị sửa thì có thể ghi lại đúng lúc đó. Mã nguồn mở chỉ
  chứng minh code công bố, không chứng minh code đang chạy; người cần ẩn danh với cả nhà
  vận hành nên chạy server riêng.
- **Cloudflare đứng trước API** (như ở api.ketkin.app): HTTPS mở ở
  Cloudflare, nên Cloudflare thấy mọi thứ server thấy — IP, thời điểm, kích thước, bản két và file
  đã mã hóa, và initData (có ID Telegram) lúc tạo tài khoản. Nội dung két vẫn không đọc được (mã hóa
  trên máy người dùng). Đổi lại: giấu IP VPS, lọc DDoS. Ghi rõ trong `docs/DIEU-KHOAN.md` mục 2.