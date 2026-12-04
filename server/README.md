# Két Kín — backend

Backend tối giản cho đúng 2 việc:

1. **Xác thực Telegram `initData`** ở server (bot token thật chỉ sống ở đây, không
   bao giờ nhúng vào Mini App chạy trên trình duyệt).
2. **Lưu/trả lại** vault đã mã hóa + file ciphertext, tra theo `telegram_id`.

Server **không bao giờ thấy** mật khẩu, seed phrase, DEK hay plaintext — chỉ nhận
và trả lại đúng những gì client đã mã hóa trước khi gửi lên. Không DB ngoài, không
module native phải compile — vault lưu thành file JSON phẳng, file lưu trực tiếp
xuống đĩa theo thư mục mỗi user. Đủ cho quy mô cá nhân/nhóm nhỏ; xem mục "Giới hạn"
ở cuối để biết khi nào cần đổi sang DB thật.

## Chạy thử

```bash
cp .env.example .env
# sửa .env: BOT_TOKEN (token thật từ @BotFather), SESSION_SECRET (chuỗi ngẫu nhiên dài),
# ALLOWED_ORIGIN (domain Mini App đã deploy, vd https://ketkin-x7k2.web.zaka.live)
npm install
npm run dev        # http://localhost:8787
```

## Test API bằng curl (không cần mở Telegram)

```bash
# 1) Sinh initData giả lập, ký đúng bằng BOT_TOKEN trong .env
node scripts/make-test-initdata.js 7290322358 > /tmp/initdata.txt

# 2) Đổi initData lấy session token
TOKEN=$(curl -s -X POST http://localhost:8787/api/auth/telegram \
  -H 'Content-Type: application/json' \
  -d "{\"initData\": \"$(cat /tmp/initdata.txt)\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

# 3) Chưa có két -> 404
curl -s http://localhost:8787/api/vault -H "Authorization: Bearer $TOKEN"

# 4) Tạo/ghi vault (ví dụ tối giản, thực tế client gửi đúng VaultRecord từ vaultStore.ts)
curl -s -X PUT http://localhost:8787/api/vault \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"schema":3,"vaultId":"abc","salt":"...","saltSeed":"...","wrapPw":{},"wrapSeed":{},"kdf":{},"folders":[],"items":[]}'

# 5) Đọc lại -> phải ra đúng record vừa ghi
curl -s http://localhost:8787/api/vault -H "Authorization: Bearer $TOKEN"

# 6) Upload 1 file ciphertext giả (binary bất kỳ) rồi đọc lại
echo "noi dung gia lap ciphertext" > /tmp/fake.bin
curl -s -X PUT http://localhost:8787/api/blobs/test.v1 \
  -H "Authorization: Bearer $TOKEN" --data-binary @/tmp/fake.bin
curl -s http://localhost:8787/api/blobs/test.v1 -H "Authorization: Bearer $TOKEN"
```

Trên Windows PowerShell thay bước (1)-(2) bằng:
```powershell
node scripts/make-test-initdata.js 7290322358 > initdata.txt
$body = @{ initData = (Get-Content initdata.txt -Raw).Trim() } | ConvertTo-Json
$resp = Invoke-RestMethod -Method Post -Uri http://localhost:8787/api/auth/telegram -ContentType 'application/json' -Body $body
$token = $resp.token
Invoke-RestMethod -Uri http://localhost:8787/api/vault -Headers @{ Authorization = "Bearer $token" }
```

## API

| Method | Path | Auth | Ghi chú |
|---|---|---|---|
| POST | `/api/auth/telegram` | — | Body `{initData}` → `{token, user}`. Verify HMAC + `auth_date` không quá cũ. |
| GET | `/api/vault` | Bearer | Trả `VaultRecord` đã lưu, hoặc 404 nếu chưa tạo két. |
| PUT | `/api/vault` | Bearer | Ghi đè toàn bộ `VaultRecord` (client luôn gửi full object). |
| DELETE | `/api/vault` | Bearer + initData mới | Xóa vault + backup + toàn bộ blob của user này. Bắt buộc header `X-Telegram-Init-Data` (initData ký ≤ `FRESH_INIT_DATA_MAX_AGE_SECONDS`, mặc định 10 phút, đúng user của token). Thiếu/cũ → 401 `FRESH_INIT_DATA_REQUIRED`; khác user → 403. |
| PUT | `/api/blobs/:blobId` | Bearer | Ghi ciphertext file (stream thẳng xuống đĩa). **Bất biến**: blobId đã tồn tại → 409 (sửa file = tạo blob mới). |
| GET | `/api/blobs/:blobId` | Bearer | Stream ciphertext file về. |
| DELETE | `/api/blobs/:blobId` | Bearer | Xóa mềm: chuyển vào `.trash`, tự dọn sau `BLOB_TRASH_SECONDS` (mặc định 3 ngày). Trash vẫn tính vào quota. |

`Bearer` = token lấy từ `/api/auth/telegram`, hết hạn sau `SESSION_TTL_SECONDS` (mặc
định 24h) — Mini App phải tự gửi lại `initData` để lấy token mới khi hết hạn (Telegram
WebApp SDK luôn có `initData` sẵn, không cần hỏi lại user). `initData` dùng để đăng nhập
không được cũ hơn `INIT_DATA_MAX_AGE_SECONDS` (mặc định 1h).

Vì sao xóa két cần initData mới: token Bearer sống 24h, lộ token (log, máy bị mượn) thì
kẻ khác chỉ đọc được ciphertext — nhưng nếu chỉ cần token là xóa được thì mất sạch. Đòi
initData vừa ký buộc thao tác xóa phải đến từ chính Telegram của chủ két, ngay lúc đó.

### Sao lưu & khôi phục

- Mỗi lần `PUT /api/vault`, bản đang có được chép sang
  `data/vault-backups/<telegramId>/<epoch>.json` — tối đa 1 bản mỗi
  `VAULT_BACKUP_INTERVAL_SECONDS` (mặc định 1h), giữ `VAULT_BACKUP_KEEP` bản mới nhất
  (mặc định 48 ≈ 2 ngày). Backup chỉ là ciphertext, như file gốc.
- Khôi phục thủ công (khi client ghi hỏng / bị ghi đè): dừng server, chép bản backup muốn
  dùng đè lên `data/vaults/<telegramId>.json`, chạy lại server.
- Blob bị xóa nằm ở `data/blobs/<telegramId>/.trash/<blobId>.<ms>`; khôi phục = đổi tên về
  `data/blobs/<telegramId>/<blobId>` trước khi bị dọn.
- `DELETE /api/vault` xóa luôn backup và trash — đó là chủ đích của "xóa két".

### Biến môi trường mới (xem `.env.example`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `INIT_DATA_MAX_AGE_SECONDS` | 3600 | initData cũ hơn → không cho đăng nhập |
| `FRESH_INIT_DATA_MAX_AGE_SECONDS` | 600 | độ "mới" bắt buộc cho thao tác xóa két |
| `VAULT_BACKUP_INTERVAL_SECONDS` | 3600 | khoảng cách tối thiểu giữa 2 bản backup |
| `VAULT_BACKUP_KEEP` | 48 | số bản backup giữ lại mỗi user |
| `BLOB_TRASH_SECONDS` | 259200 | thời gian blob đã xóa nằm trong trash |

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

## Những gì CHƯA làm (nói thật)

- **Chưa nối với frontend**: `vaultStore.ts` hiện vẫn đọc/ghi `localStorage` +
  `IndexedDB` tại máy, chưa gọi API này. Cần sửa `vaultStore.ts` để sau khi mở/khóa
  két thì đồng bộ với `/api/vault` và `/api/blobs/*` thay vì (hoặc cùng với, để vẫn
  dùng được offline) lưu cục bộ — đây là việc tiếp theo, chưa làm trong lượt này.
- **Chưa deploy, chưa test với Telegram thật**: đã chạy test end-to-end trên máy local
  (initData tự ký bằng BOT_TOKEN: đăng nhập, initData quá hạn, backup, blob bất biến,
  trash, xóa két cần initData mới, rate-limit theo user) — tất cả đạt. Trước production
  vẫn cần thử trong Telegram thật.
- **HTTPS**: server này tự nó chạy HTTP thuần (`app.listen`), không tự có TLS. Khi
  deploy, đặt sau Nitro/nginx/Caddy/Cloudflare làm TLS termination, và nhớ bật
  `TRUST_PROXY=1` trong `.env` nếu làm vậy.

## Giới hạn đã biết (chấp nhận được ở quy mô nhỏ, cần biết trước khi scale)

- **Lưu file JSON phẳng cho vault**: PUT là ghi đè toàn bộ (last-write-wins), không
  khóa/transaction. 2 thiết bị cùng sửa két đồng thời có thể mất thay đổi của bên ghi
  trước. Vault 1 người dùng 1 lúc thì không sao; nếu cần đa thiết bị sửa đồng thời an
  toàn, phải thêm optimistic lock hoặc chuyển sang DB có transaction (Postgres/SQLite).
  Bản bị ghi đè vẫn lấy lại được từ `vault-backups` (theo giờ).
- **Server trả bản két cũ (rollback)**: client đã tự phát hiện (từ schema 5) — `rev`
  nằm trong AAD của chỉ mục mã hóa, mỗi máy nhớ rev cao nhất từng thấy. Server không cần
  làm gì thêm, nhưng phải lưu nguyên vẹn `index` + `rev` client gửi lên. Giới hạn: máy
  mới (chưa có mốc) tin bản đầu tiên server đưa.
- **Metadata server còn thấy** (từ schema 5): vaultId + phần đầu mở két, `rev` (số lần
  ghi), số blob, kích thước đã làm tròn (Padmé), thời điểm ghi/tải lên, IP. Cây thư
  mục, loại mục, thời gian, kích thước thật, liên kết mục↔blob đều nằm trong `index`
  mã hóa; id blob là chuỗi ngẫu nhiên.
- **Rate-limit trong RAM, 1 instance**: chạy nhiều instance phía sau load balancer thì
  mỗi instance có bucket riêng, rate-limit không còn chính xác (phải chuyển sang Redis).
- **Hạn mức dung lượng tính bằng quét thư mục** (`dirSize`) mỗi lần upload — chấp nhận
  được với vài trăm file/user, chậm dần nếu một user có hàng chục nghìn file.
- **Không audit log / không giám sát bất thường** (vd 1 IP gọi `/api/auth/telegram`
  liên tục với nhiều `telegram_id` khác nhau) — nên thêm logging có cấu trúc trước khi
  public rộng.
