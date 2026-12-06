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
- `nonce` sống `CHALLENGE_TTL_SECONDS` (mặc định 120 giây), dùng một lần, bị đốt cả khi
  chữ ký sai.

**Telegram chỉ dùng để chống tài khoản rác**: tạo tài khoản MỚI phải gửi kèm `initData`
còn mới của Telegram; mỗi người Telegram tạo tối đa `REGISTRATIONS_PER_TELEGRAM_USER_PER_DAY`
tài khoản/ngày. Bộ đếm chỉ nằm trong RAM, khóa bằng HMAC của ID; ID Telegram không được
ghi xuống đĩa và không lưu cạnh tài khoản. Đăng nhập về sau không cần Telegram.

## Kiểm thử

`scripts/test-auth.mjs` chạy 34 bước trên một server thử đang chạy: tạo tài khoản,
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
| GET | `/api/blobs/:blobId` | Bearer | Stream ciphertext file về. File đang **tạm khóa** (két vượt hạn mức gói) → 402 `LOCKED`. |
| DELETE | `/api/blobs/:blobId` | Bearer | Xóa mềm: chuyển vào `.trash`, tự dọn sau `BLOB_TRASH_SECONDS` (mặc định 3 ngày). Trash vẫn tính vào quota. |
| GET | `/api/account/storage` | Bearer | Gói đang dùng, hạn, hạn mức, đã dùng, file đang khóa, bảng giá (`products`), `payments` (đã mở bán chưa). |
| POST | `/api/billing/invoice` | Bearer | Body `{product}` → `{link, slug}` hóa đơn Telegram Stars. Chưa bật bán → 404 `PAYMENTS_DISABLED`. |
| POST | `/api/handoff?ttl=` | Bearer | Bản mã hóa dùng 1 lần (trang /dl: 10 phút; "Gửi tự hủy" /s: `ttl` = 3600 / 86400 / 604800 giây, giá trị khác → 400 `BAD_TTL`) → `{id, expiresIn}`. Tối đa 95 MB một bản; mỗi tài khoản giữ tối đa 300 MB bản chưa ai mở (`HANDOFF_MAX_ACCOUNT_BYTES`, vượt → 429 `ACCOUNT_FULL`), cả server 2 GB (`HANDOFF_MAX_TOTAL_BYTES`). |
| GET | `/api/handoff/:id` | — | Trả bản mã hóa đúng **1 lần** rồi xóa (2 người mở cùng lúc: 1 người nhận, người kia 404). Hết hạn / đã mở → 404. Khóa giải mã nằm sau # của link, không tới server. |
| POST | `/api/telegram/webhook` | bí mật webhook | Chỉ Telegram gọi: thanh toán, hoàn tiền, lệnh `/start` `/terms` `/paysupport`. |

`Bearer` = token từ `/api/auth/login` hoặc `/register`, hết hạn sau `SESSION_TTL_SECONDS`
(mặc định 24h) — app tự ký thử thách mới để lấy token khác, không hỏi lại người dùng.
Tài khoản đã xóa thì token cũ hết dùng được ngay, kể cả khi chưa hết hạn.

Vì sao xóa két cần chữ ký mới: token Bearer sống 24h, lộ token (log, máy bị mượn) thì
kẻ khác chỉ đọc được ciphertext — nhưng nếu chỉ cần token là xóa được thì mất sạch. Đòi
chữ ký mới buộc thao tác xóa phải đến từ người đang giữ 12 từ (hoặc máy đã mở két).

### Mô tả bot (tiếng Anh + tiếng Việt)

Dòng giới thiệu trên hồ sơ bot và đoạn "Bot này làm được gì?" (hiện khi mở chat lần đầu): bản tiếng
Anh là mặc định, bản tiếng Việt cho người dùng Telegram tiếng Việt. Sửa chữ trong
`scripts/telegram-webhook.mjs` (hàm `profileTexts`, dung lượng miễn phí lấy từ
`MAX_VAULT_BYTES_PER_USER`), rồi chạy trên VPS — chỉ cần `BOT_TOKEN`, không đụng webhook:

```bash
cd /opt/ketkin/app/server && node scripts/telegram-webhook.mjs profile
```

Sửa mô tả trong app Telegram (Edit bot) hay @BotFather chỉ đổi bản mặc định; chạy lại lệnh này sẽ ghi
đè cả hai bản.

### Gói trả phí (Telegram Stars)

Mặc định **tắt** (`PAYMENTS_ENABLED=0`): mọi tài khoản dùng hạn mức `MAX_VAULT_BYTES_PER_USER`,
không có gì thay đổi. Bật thì:

- **Gói**: miễn phí (`MAX_VAULT_BYTES_PER_USER`), Plus (`PLAN_PLUS_BYTES`), Pro (`PLAN_PRO_BYTES`).
  Mỗi lần trả CỘNG thêm thời hạn cho đúng gói đó (tháng 30 ngày, năm 365 ngày) vào
  `data/plans/<acct>.json`; có nhiều gói còn hạn thì dùng gói cao nhất.
- **Thanh toán**: app gọi `/api/billing/invoice` → server tạo đơn (`data/orders/<payload>.json`, payload
  32 hex ngẫu nhiên — KHÔNG phải mã tài khoản) và gọi `createInvoiceLink` (XTR, gói tháng có
  `subscription_period` 30 ngày). Telegram gửi `pre_checkout_query` (server kiểm đơn, số Stars, loại
  tiền) rồi `successful_payment` → cộng thời hạn. Nhận trùng không cộng hai lần (theo mã giao dịch).
  Gói tháng tự gia hạn: mỗi kỳ Telegram gửi `successful_payment` mới cùng payload.
- **Hết hạn — khóa, không xóa**: file xếp theo lúc tải lên, cộng dồn tới hạn mức gói đang có thì mở
  được; phần sau đó (file > 256KB) bị khóa: `GET` trả 402 `LOCKED`, không tải thêm được (507
  `QUOTA_EXCEEDED`). Gia hạn hoặc xóa bớt là mở lại. Server không bao giờ tự xóa.
- **Quyền riêng tư**: tài khoản đã trả có `data/payments/<sha256(mã giao dịch)>.json` = mã giao dịch, **ID
  Telegram người trả**, mã tài khoản, gói, số Stars, thời điểm — Telegram cần ID + mã giao dịch để
  hoàn tiền. Tài khoản miễn phí không có gì mới. Xóa két: xóa gói + đơn, gỡ mã tài khoản khỏi bản ghi
  giao dịch (giữ lại để hoàn tiền / khiếu nại), gọi Telegram hủy gói tháng đang tự gia hạn.
- **Ổ đĩa**: còn dưới `MIN_FREE_DISK_BYTES` trống thì từ chối tải lên (507 `SERVER_FULL`) — bán gói
  lớn hơn dung lượng thật của máy thì người dùng gặp lỗi này.

Bật trên VPS (bằng root; bí mật tự sinh ngay trên server, không gửi đi đâu):

```bash
echo "TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 32)" >> /etc/ketkin/server.env
echo "PAYMENTS_ENABLED=1" >> /etc/ketkin/server.env
systemctl restart ketkin-api
cd /opt/ketkin/app/server && node scripts/telegram-webhook.mjs set    # webhook + lệnh /terms /paysupport
node scripts/telegram-webhook.mjs info                                # kiểm tra: url, lỗi gần nhất
```

Bot đang dùng webhook thì **không** dùng được getUpdates (bot không có code nào khác đọc tin).
Tắt bán: `PAYMENTS_ENABLED=0`, restart, `node scripts/telegram-webhook.mjs delete`.

Xem giao dịch / hoàn tiền (chạy trong `/opt/ketkin/app/server`; không in ID người dùng hay mã tài khoản):

```bash
node scripts/payments.mjs list                 # 30 giao dịch gần nhất + tổng Stars chưa hoàn
node scripts/payments.mjs refund <mã_giao_dịch>  # trả Stars về người trả + trừ thời hạn gói
```

Kiểm thử: `node scripts/test-billing.mjs` (48 bước, tự chạy Bot API giả + server thử, không đụng
dữ liệu thật): bảng giá, hóa đơn, bí mật webhook, kiểm đơn, trả tiền, nhận trùng, gia hạn, gói thử,
hết hạn → khóa đúng file, 402, xóa / gia hạn mở khóa, hoàn tiền, giao dịch lạ, lệnh bot, token không
lọt log, xóa két (hủy gói tháng, gỡ liên kết, không tạo lại gói).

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
  Bản sao lưu ngoài server (mục dưới) không sửa được từng phần: két đã xóa còn nằm trong đó
  tới khi bản cũ hết hạn, tối đa khoảng 5 tuần (vẫn chỉ là ciphertext).

### Sao lưu ra ngoài server (Hetzner Storage Box)

Cài một lần, bằng root (`u123456` = tên đăng nhập Storage Box; trước đó bật **SSH support**
và **Snapshots tự động** cho Storage Box trên Hetzner console):

```bash
bash /opt/ketkin/app/server/scripts/setup-backup.sh u123456
```

- restic mã hóa thêm một lớp (mật khẩu ở `/etc/ketkin/restic-password`, chỉ root đọc), nên
  Storage Box không thấy cả tên file lẫn kích thước. Đăng nhập Storage Box bằng khóa SSH
  riêng (`/etc/ketkin/backup_ed25519`); mật khẩu Storage Box chỉ gõ một lần lúc cài, không lưu.
- `ketkin-backup.timer` chạy mỗi đêm ~03:30 UTC: sao lưu, giữ 7 bản ngày + 4 bản tuần,
  kiểm tra kho (đọc thử 2%). `scripts/audit-vps.sh` báo nếu quá 30 giờ không sao lưu được.
- **Cất `/etc/ketkin/restic-password` ra ngoài server** (trình quản lý mật khẩu). Mất server
  mà không có mật khẩu này thì bản sao lưu vô dụng.
- Server bị chiếm thì kẻ tấn công xóa được kho restic qua khóa SSH; snapshot tự động của
  Storage Box (bật trên console) thì không — đó là lớp giữ lại.
- Báo về (tùy chọn): ghi một địa chỉ kiểu healthchecks.io vào `/etc/ketkin/backup-ping-url`
  (`chmod 600`). Sao lưu xong gọi địa chỉ đó, hỏng gọi `<địa chỉ>/fail`; dịch vụ kia email khi
  hỏng hoặc khi quá hạn không thấy báo (VPS sập hẳn). Dịch vụ đó chỉ thấy IP của VPS và giờ chạy.

Kiểm tra / dùng:

```bash
bash /opt/ketkin/app/server/scripts/backup.sh snapshots      # các bản đã có
bash /opt/ketkin/app/server/scripts/backup.sh restore-test   # lấy bản mới nhất về thư mục tạm, so với dữ liệu thật
```

Khôi phục lên server mới: cài server như trên, chép mật khẩu restic vào
`/etc/ketkin/restic-password`, chạy `setup-backup.sh`. Thấy dữ liệu trống mà kho đã có bản cũ, nó
dừng lại (không sao lưu bản trống) và in đúng các lệnh khôi phục cần chạy.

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
| `MAX_VAULT_BYTES_PER_USER` | 2GB | hạn mức mỗi tài khoản (khi bật bán: hạn mức gói miễn phí) |
| `MIN_FREE_DISK_BYTES` | 2GB | ổ đĩa còn ít hơn → từ chối tải lên (507 `SERVER_FULL`) |
| `PAYMENTS_ENABLED` | 0 | `1` = bật gói trả phí Telegram Stars (mục "Gói trả phí") |
| `TELEGRAM_WEBHOOK_SECRET` | — | bí mật webhook, ≥ 32 ký tự, bắt buộc khi bật bán |
| `PLAN_PLUS_BYTES` / `PLAN_PRO_BYTES` | 100GB / 500GB | hạn mức gói |
| `PRICE_PLUS_MONTH` `PRICE_PLUS_YEAR` `PRICE_PRO_MONTH` `PRICE_PRO_YEAR` | 200 / 2000 / 700 / 7000 | giá (Stars), 0 = ẩn |
| `PAY_TEST_PRODUCT` | 0 | `1` = gói thử ẩn 1 Star = Plus 1 ngày |
| `SUPPORT_CONTACT` / `TERMS_URL` | — / docs/DIEU-KHOAN.md | ghi trong `/paysupport`, `/terms` |

### Header bảo mật ở chỗ host frontend

Bản build frontend đã tự chèn Content-Security-Policy dạng thẻ `<meta>` (xem
`vite.config.ts`). Thẻ meta **không** đặt được `frame-ancestors`, nên ở web server/CDN phục
vụ frontend cần thêm header, ví dụ:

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

### Kiểm tra nhanh VPS

`scripts/audit-vps.sh` chỉ đọc, không sửa gì, không in bí mật (từ file môi trường chỉ đọc
TRUST_PROXY và API_ORIGIN; khóa SSH chỉ đếm số lượng):

```bash
sudo bash /opt/ketkin/app/server/scripts/audit-vps.sh
```

Mỗi dòng `[SỬA]` kèm cách sửa. Đường dẫn khác mặc định thì đặt `KETKIN_SERVICE`,
`KETKIN_APP_DIR`, `KETKIN_DATA_DIR`, `KETKIN_ENV_FILE`, `KETKIN_USER`.

### Cập nhật server

Mã server thuộc `root`, user `ketkin` của dịch vụ chỉ đọc được (systemd cũng chặn ghi). Cập nhật
bằng root; `--ignore-scripts` vì không thư viện nào của server cần chạy script lúc cài:

```bash
cd /opt/ketkin/app && git fetch origin && git reset --hard origin/main && cd server && npm ci --omit=dev --ignore-scripts && systemctl restart ketkin-api && sleep 2 && curl -s http://127.0.0.1:8787/healthz
```

### Đếm lượt mở theo link nguồn (quảng cáo)

Mỗi nơi quảng cáo dùng một link riêng: `https://t.me/KetKinAppBot?startapp=fb` (mở thẳng Mini App,
cần đã đặt Main Mini App trong @BotFather) hoặc `https://ketkin.app/?src=fb` (trên web). Tên nguồn:
chữ thường a-z, số, `_`, tối đa 24 ký tự.

App gửi `POST /api/stats/open {"src":"fb"}` **một lần cho mỗi nguồn trên mỗi máy**. Server chỉ cộng
1 vào `DATA_DIR/stats/opens.json` theo (nguồn, ngày) — không lưu tài khoản, ID Telegram, IP hay giờ.
Tối đa 200 nguồn (quá thì gộp vào `khac`), giữ 400 ngày, ghi xuống đĩa mỗi phút. Không có API đọc
số liệu; xem trên VPS bằng root:

```bash
cd /opt/ketkin/app/server && node scripts/stats.mjs      # 7 ngày; thêm số (vd 30) để xem 30 ngày
```

## Những gì CHƯA làm (nói thật)

- **Chưa deploy, chưa test với Telegram thật**: đã chạy `scripts/test-auth.mjs` (34 bước)
  trên máy local, và đã thử app (`src/lib/sync.ts`) với 2 "máy" (2 origin trình duyệt) qua
  server cục bộ: lấy két về máy mới, gộp khi 2 máy cùng sửa, tải file theo yêu cầu, phát
  hiện bản két bị sửa trên server, xóa tài khoản. Trước production vẫn cần thử trong Telegram
  thật trên VPS có HTTPS.
- **HTTPS**: server này tự nó chạy HTTP thuần (`app.listen`), không tự có TLS. Khi
  deploy, đặt sau Nitro/nginx/Caddy/Cloudflare làm TLS termination, và nhớ bật
  `TRUST_PROXY=1` trong `.env` nếu làm vậy.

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
- **Thử thách, bộ đếm và rate-limit nằm trong RAM, 1 instance**: chạy nhiều instance phía
  sau load balancer thì phải chuyển sang kho chung (Redis); khởi động lại server thì các
  nonce đang chờ mất (app chỉ việc xin nonce mới).
- **Hạn mức dung lượng tính bằng quét thư mục** (`dirSize`) mỗi lần upload — chấp nhận
  được với vài trăm file/tài khoản, chậm dần nếu một tài khoản có hàng chục nghìn file.
- **Két trả phí nối với ID Telegram**: để hoàn tiền được, `data/payments/` giữ ID Telegram người
  trả cạnh mã tài khoản. Người cần ẩn danh với cả nhà vận hành: dùng gói miễn phí hoặc server riêng.
- **Gói lớn nằm trên cùng ổ đĩa VPS**: bán Plus/Pro nhiều hơn dung lượng thật thì người dùng gặp
  507 `SERVER_FULL`. Bán thử nhỏ thì được; bán rộng cần object storage (`docs/KE-HOACH-FILE-LON.md`).
- **Không audit log / không giám sát bất thường** (vd 1 IP xin thử thách liên tục) — nên
  thêm logging có cấu trúc (không ghi khóa công khai cạnh IP) trước khi public rộng.
