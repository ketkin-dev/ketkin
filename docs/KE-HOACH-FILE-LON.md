# Kế hoạch: file lớn + dung lượng theo gói (Object Storage, link tải tạm thời)

Trạng thái: **bản nháp, chưa làm**. Viết ngày 2026-12-05.

## Mục tiêu

- Hạn mức **theo gói** (miễn phí 5GB, gói trả phí 100GB / 500GB — xem `KE-HOACH-THUONG-MAI.md`); mỗi file **2GB** (sau này có thể hơn).
- Tải lên / tải về **từng đoạn**, mạng rớt thì **làm tiếp chỗ dở**, không làm lại từ đầu.
- Điện thoại (Telegram Android / iOS) **không văng app** vì hết bộ nhớ.
- **Không đổi lời hứa bảo mật:** file vẫn mã hóa trên máy người dùng trước khi gửi; server và
  kho lưu trữ chỉ thấy ciphertext, không ai có khóa — kể cả người vận hành.

## Vì sao bây giờ chưa làm được (hiện trạng)

| Chỗ | Hiện tại | Vướng gì với file lớn |
|---|---|---|
| Mã hóa (`vaultStore.ts` `sealChunks`) | khối 2MB, AES-GCM, AAD (blobId, số thứ tự, tổng số khối) | tốt — **giữ nguyên** |
| Lưu trên máy (IndexedDB) | cả file đã mã hóa = **1 bản ghi** | bản ghi 2GB: chậm, dễ lỗi, tốn RAM |
| Tải lên (`sync.ts` `uploadMissingBlobs`) | **1 lệnh PUT cả file** qua VPS | rớt mạng là làm lại từ đầu; VPS gánh hết băng thông |
| Tải về (`downloadBlob`) | `res.arrayBuffer()` **cả file vào RAM** | điện thoại văng app với file vài trăm MB |
| Giải mã (`decryptFile`) | gom cả file thành 1 Blob | như trên |
| Server (`blobStore.js`) | file nằm trên ổ VPS; hạn mức tính bằng cách **quét cả thư mục mỗi lần tải lên** | ổ VPS nhỏ; quét chậm dần khi nhiều file |
| Sao lưu | restic chép cả thư mục `data/` sang Storage Box | 10GB × N người: sao lưu to và chậm |
| CSP (`vite.config.ts`) | `connect-src` chỉ cho app + API | chưa cho gọi tới kho lưu trữ |

## Kiến trúc mới

```
máy người dùng ──(1) xin link tải lên──▶ api.ketkin.app (VPS)
     │                                       │ kiểm hạn mức, ký link 15 phút
     │◀──────────── link cho từng đoạn ──────┘
     │
     ├──(2) mã hóa đoạn 32MB ─ PUT thẳng ─▶ Object Storage (bucket riêng tư)
     │
     └──(3) báo xong (danh sách ETag) ──▶ VPS ─ ghép file, kiểm kích thước, ghi sổ hạn mức
```

Tải về: xin link đọc 15 phút → tải **từng đoạn bằng Range** → giải mã từng khối 2MB → ghi ra.

### Kho lưu trữ

- **Hetzner Object Storage**, vị trí Helsinki (`hel1`) cạnh VPS — cùng nhà cung cấp, không thêm
  bên nào thấy IP người dùng. (Phương án khác: Cloudflare R2 — không tính phí tải về, nhưng thêm
  Cloudflare thấy IP lúc tải file; không khuyên.)
- Bucket **riêng tư**, không bật truy cập công khai. Khóa truy cập bucket chỉ nằm trong
  `/etc/ketkin/server.env` trên VPS (giống BOT_TOKEN), không bao giờ tới trình duyệt.
- Tên object **ngẫu nhiên** (`b/<32 ký tự hex>`), không chứa ID tài khoản; bảng nối
  tài khoản → object nằm ở sổ trên VPS. Ai đọc được danh sách bucket cũng không biết file nào của ai.
- CORS của bucket: chỉ `https://ketkin.app`, phương thức `PUT`, `GET`, cho đọc header `ETag`.
- Quy tắc tự dọn (lifecycle): hủy lượt tải lên dở dang quá 2 ngày.

### Định dạng file mới "KKB2" (không cần đổi cách mã hóa)

- 16 byte đầu: `KKB2` + cờ (có AAD hay không) + kích thước khối.
- Sau đó các bản ghi **kích thước cố định**: `iv (12 byte) ‖ ciphertext (2MB + 16 byte tag)`;
  bản cuối ngắn hơn.
- Vì kích thước cố định nên biết ngay khối thứ *i* nằm ở byte nào → tải **bất kỳ đoạn nào** bằng
  Range, không cần phần đầu chứa danh sách IV như KKB1. (Sau này còn mở đường xem video không
  cần tải hết.)
- Tổng số khối vẫn lấy từ **metadata đã mã hóa** (`meta.parts`) như hiện nay → file bị cắt
  bớt / chèn thêm / đảo khối vẫn bị phát hiện (AAD + đếm khối).
- **Chuyển file cũ không cần khóa:** KKB1 → KKB2 chỉ là xếp lại ciphertext + IV, server tự làm được.

### API mới trên VPS

| Lệnh | Việc |
|---|---|
| `POST /api/uploads` `{blobId, size}` | kiểm blobId chưa có, kiểm hạn mức (giữ chỗ `size`), tạo multipart upload, trả `uploadId` |
| `POST /api/uploads/:id/parts` `{from, to}` | trả link ký sẵn cho các đoạn (mỗi lần ≤ 10 đoạn, sống 15 phút; ký kèm đúng `Content-Length`) |
| `GET /api/uploads/:id` | các đoạn đã nhận (để làm tiếp sau khi rớt mạng / đóng app) |
| `POST /api/uploads/:id/complete` `{etags}` | ghép file, **kiểm kích thước thật = đã khai**, ghi sổ; sai thì xóa |
| `DELETE /api/uploads/:id` | hủy, trả lại chỗ trong hạn mức |
| `GET /api/blobs/:id/url` | link đọc 15 phút |
| `DELETE /api/blobs/:id` | xóa mềm (ghi ngày xóa vào sổ; xóa thật sau 3 ngày như bây giờ) |

- **Sổ hạn mức** mỗi tài khoản (dung lượng đã dùng + đang giữ chỗ + thùng rác) lưu trên VPS, ghi
  nguyên tử; đối chiếu với danh sách object thật mỗi đêm. Bỏ việc quét thư mục mỗi lần tải lên.
- **Trần chung cho cả server** (vd 80% gói Object Storage): chạm trần thì từ chối tải lên mới, ghi
  chú nhỏ vẫn lưu được.
- **Chống lạm dụng:** giới hạn GB tải lên / ngày / tài khoản; giữ giới hạn tạo tài khoản hiện có.
- Endpoint cũ `PUT/GET /api/blobs/:id` giữ lại cho file nhỏ và file cũ cho tới khi chuyển xong.

### Phía trình duyệt

- **IndexedDB theo khối**: mỗi khối 2MB một bản ghi (`blobId#i`) thay vì cả file một bản ghi.
- **Bộ đệm có giới hạn** (vd 500MB): file đã tải lên server xong thì máy được xóa bản cục bộ cũ
  nhất khi đầy; mở lại thì tải về theo đoạn.
- **Tải lên:** đọc file gốc theo đoạn 32MB (`File.slice`) → mã hóa 16 khối → PUT → nhớ đoạn đã xong
  vào IndexedDB → đoạn tiếp. RAM lúc nào cũng chỉ ~2 đoạn (~64MB), dù file 2GB.
- **Hàng chờ gửi** hiện tiến độ theo %, có nút tạm dừng / hủy; mở lại app thì làm tiếp.
- **Tải về + lưu ra máy:** giải mã từng đoạn rồi ghép thành Blob từ nhiều mảnh nhỏ (Chromium —
  máy tính, Android, Telegram Android — tự đẩy Blob lớn xuống đĩa). iOS (WebView của Telegram)
  giữ Blob trong RAM → cần đo thực tế; nếu không ổn thì với file quá ngưỡng trên iOS, hướng dẫn
  mở két bằng Safari để tải.
- **CSP:** thêm đúng gốc của bucket vào `connect-src` (trong `vite.config.ts`); đổi này làm đổi
  mã gốc bản build như mọi lần.

### Sao lưu

File không còn nằm trên VPS nên restic không chép nữa. Phương án (cần chọn — xem "Cần bạn quyết"):

- **A. Khóa chống xóa của Object Storage** (versioning + Object Lock 7 ngày): kể cả kẻ chiếm
  VPS có khóa bucket cũng không xóa hẳn được file trong 7 ngày. Rẻ, không thêm máy.
- **B. Chép thêm mỗi đêm sang Storage Box** (rclone, dữ liệu đã mã hóa sẵn): có bản thứ hai ở
  chỗ khác, nhưng Storage Box phải đủ lớn (10GB × số người).
- Chỉ mục két (vault JSON) **vẫn** sao lưu bằng restic như bây giờ.

## Các bước làm

| # | Bước | Xong khi | Ước lượng |
|---|---|---|---|
| 0 | **Thử nghiệm**: tạo bucket thử; kiểm CORS, link ký sẵn multipart từ trình duyệt, ký kèm Content-Length, đọc được ETag, Object Lock. Đo RAM Telegram Android + iOS với file 1GB (tải lên, tải về, lưu ra máy) | có bảng kết quả từng điểm; chốt phương án | 1–2 ngày |
| 1 | Định dạng KKB2 + IndexedDB theo khối + bộ đệm có giới hạn (vẫn dùng server cũ) | file cũ vẫn mở được; file 300MB mới không còn nằm trọn trong RAM | 2–3 ngày |
| 2 | Server: thư viện S3, sổ hạn mức, API uploads / url / xóa mềm, dọn lượt dở, trần chung, kiểm thử tự động | test chạy với bucket thử: đủ hạn mức, sai kích thước, link hết hạn, blobId trùng, hủy giữa chừng | 3–4 ngày |
| 3 | Trình duyệt: tải lên / tải về theo đoạn qua link ký sẵn, làm tiếp sau rớt mạng, tiến độ, tạm dừng / hủy | file 2GB lên và xuống được trên máy tính; tắt mạng giữa chừng rồi bật lại vẫn xong | 3–4 ngày |
| 4 | Lưu file lớn ra máy theo từng nền tảng (theo kết quả bước 0) | Telegram Android + máy tính lưu được 2GB; iOS có đường đi rõ ràng | 1–3 ngày |
| 5 | Chuyển file cũ KKB1 sang Object Storage (script phía server); sao lưu theo phương án đã chọn; cập nhật `audit-vps.sh`, `server/README.md`, `SECURITY.md` (giới hạn đã biết) | không còn blob trên ổ VPS; khôi phục thử được 1 file từ bản sao lưu | 1–2 ngày |
| 6 | Mở dần: nâng `MAX_BLOB_BYTES` = 2GB, hạn mức theo gói (miễn phí 5GB), đổi chữ trang giới thiệu; theo dõi 1–2 tuần | không lỗi lạ, chi phí đúng dự tính | — |

Tổng cỡ **2–3 tuần làm**, chưa tính thời gian thử trên điện thoại thật của bạn.

Mỗi bước là một nhánh + bản build riêng (mã gốc mới, kiểm tra tự động như hiện nay). Bước 1 có
ích ngay cả khi dừng lại ở đó (đỡ tốn RAM với file 300MB hiện tại).

## Rủi ro và cách xử lý

| Rủi ro | Xử lý |
|---|---|
| Link ký sẵn bị lộ | sống 15 phút, chỉ ghi được **một đoạn** của **một** lượt tải; kích thước ký cứng; server kiểm lại tổng khi ghép |
| Ghi đè / phá file người khác | tên object ngẫu nhiên do server cấp; file đã xong là bất biến (như 409 hiện nay) |
| Người dùng tải lên rồi bỏ dở chiếm chỗ | giữ chỗ hết hạn sau 2 ngày + lifecycle hủy multipart dở |
| Lạm dụng 10GB miễn phí làm chỗ chứa đồ | giới hạn GB/ngày, giới hạn tạo tài khoản, trần chung cả server |
| Lộ thêm thông tin | kho lưu trữ (Hetzner) thấy IP + kích thước + thời điểm tải — bằng đúng những gì VPS thấy bây giờ; ghi rõ vào `SECURITY.md` |
| Telegram iOS không lưu được file rất lớn | bước 0 đo trước; có đường thay thế (Safari) trước khi hứa 2GB |
| Chi phí tăng | trần chung cả server; xem hóa đơn Hetzner hằng tháng ở bước 6 |

## Cần bạn quyết

1. **Kho lưu trữ:** Hetzner Object Storage (khuyên) hay Cloudflare R2?
2. **Sao lưu file:** A (khóa chống xóa 7 ngày, khuyên) hay B (thêm bản chép sang Storage Box)?
3. **Giới hạn mở đầu:** mỗi file 2GB — hay thận trọng hơn (1GB) rồi nâng?
4. **Trần chung cả server** lúc đầu: bao nhiêu (gắn với ngân sách hằng tháng bạn chấp nhận)?
