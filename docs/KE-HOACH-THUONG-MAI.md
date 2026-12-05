# Kế hoạch thương mại hóa KetKin: gói miễn phí 5GB + gói trả phí

Trạng thái: **bản nháp, chưa làm**. Viết ngày 2026-12-05. Cần làm xong phần kho lưu trữ mới
(`KE-HOACH-FILE-LON.md`, bước 0–3) trước, vì hạn mức theo gói dựa trên sổ hạn mức ở đó.

Các con số tiền dưới đây là **ước lượng để bàn**, phải kiểm lại lúc làm (tỷ giá Stars thay đổi
theo giá TON, giá Hetzner có thể đổi).

## 1. Nguyên tắc (không đổi khi bán)

- Gói nào cũng **mã hóa đầu-cuối như nhau**. Trả tiền chỉ mua **dung lượng**, không mua "bảo mật hơn".
- **Ghi chú, mật khẩu, danh sách thư mục không bao giờ bị khóa**, kể cả khi gói hết hạn — chúng
  nằm trong chỉ mục két (nhỏ), không tính vào phần bị khóa.
- **Hết hạn không mất dữ liệu** (yêu cầu của chủ dự án, xem mục 4).
- Mã nguồn vẫn AGPL-3.0, công khai. Ai cũng tự chạy server riêng được; thứ bán là **dịch vụ chạy
  sẵn** ở ketkin.app.

## 2. Các gói và giá đề xuất

Trong Telegram, hàng số (dịch vụ số) bán trong bot / Mini App phải thu bằng **Telegram Stars (⭐)**.
Giá đặt bằng Stars; người dùng mua Stars trong Telegram (qua App Store / Google Play nên đắt hơn).

| Gói | Dung lượng | Mỗi file tối đa | Tháng | Năm (trả 1 lần, ≈ 10 tháng) |
|---|---|---|---|---|
| **Miễn phí** | 5GB | 1GB | 0 | 0 |
| **Plus** | 100GB | 2GB | **200 ⭐** | **2.000 ⭐** |
| **Pro** | 500GB | 2GB (có thể 4GB sau) | **700 ⭐** | **7.000 ⭐** |

Quy ra tiền (ước lượng, xem mục 3):

| Gói | Người dùng trả (≈ $0,02/⭐ khi mua Stars) | Bạn nhận (≈ $0,01–0,014/⭐ sau phí) | Chi phí nếu dùng **đầy** dung lượng |
|---|---|---|---|
| Plus tháng | ≈ $4 (~100.000đ) | ≈ $2,0–2,8 | ≈ €0,5 + tải về |
| Pro tháng | ≈ $14 (~350.000đ) | ≈ $7,0–9,8 | ≈ €2,5 + tải về |

So sánh: Google One ở Việt Nam bán gói 100GB **1,99 US$/tháng**, 2TB **9,99 US$/tháng** — Plus đắt gấp
đôi gói 100GB của Google; bù lại mã hóa đầu-cuối (Google đọc được dữ liệu, KetKin thì không) và nằm
ngay trong Telegram. Giá cao thì ít người trả hơn — xem số liệu bán thử ở bước 5 rồi chỉnh.

**Chưa bán gói 1–2TB trong Telegram:** phí qua Stars (App Store / Google Play + Telegram) ăn gần
nửa giá, gói lớn mà khách dùng đầy là lỗ. Gói lớn để dành cho thanh toán ngoài Telegram (mục 7).

## 3. Chi phí và điểm hòa vốn (ước lượng)

Chi phí cố định hằng tháng:

| Khoản | Giá |
|---|---|
| VPS Hetzner (đang có) | ≈ €5–8 |
| Hetzner Object Storage: gói gốc gồm 1TB lưu + 1TB tải ra; vượt thì ≈ €0,0067/TB-giờ (≈ €5/TB/tháng) và €1/TB tải ra | ≈ €5–6,5 / TB |
| Storage Box (sao lưu chỉ mục két) | ≈ €4 |
| Tên miền, Cloudflare (miễn phí) | ≈ €1 |
| **Cộng lúc đầu** | **≈ €15–20 / tháng** |

- Người dùng thường chỉ dùng 20–40% dung lượng gói. Ví dụ 1.000 người miễn phí × trung bình 1,5GB
  = 1,5TB ≈ €8–10/tháng.
- **Hòa vốn** cỡ **8–12 người trả Plus/Pro** (tùy tỷ giá Stars).
- Ví dụ: 2.000 người dùng, 3% trả phí (60 người, nửa Plus nửa Pro) ≈ 27.000 ⭐/tháng ≈ $270–380
  nhận về, chi phí ≈ €30–40.

## 4. Hết hạn mà chưa gia hạn: khóa phần vượt, không xóa

Theo yêu cầu: **không mất dữ liệu**, chỉ không mở được phần vượt hạn mức miễn phí.

- Hết hạn → tài khoản về hạn mức **5GB**. Server không đọc được file (mã hóa), nên khóa theo
  thứ tự **tải lên**: các file cũ nhất cộng dồn tới 5GB vẫn mở bình thường; file mới hơn phần đó
  bị **khóa** (vẫn nằm nguyên trên kho, không tải về được, không đổi tên đổi chỗ được).
- Ghi chú, mật khẩu, thư mục: luôn dùng được (mục 1).
- File bị khóa vẫn **xóa được**. Xóa bớt xuống dưới 5GB → phần còn lại tự mở khóa.
- Không tải thêm file khi đang vượt 5GB.
- Gia hạn (tháng hoặc năm) → mở khóa ngay lập tức, không phải tải lại gì.
- Trong app: thanh dung lượng báo rõ "x GB đang bị khóa — gia hạn hoặc xóa bớt để mở"; trên file
  bị khóa có ổ khóa + nút "Gia hạn".
- **Nhắc trước khi hết hạn** 7 ngày và 1 ngày: hiện trong app khi mở két. Nhắn qua bot Telegram
  chỉ khi người dùng tự bật (xem mục 5 về quyền riêng tư).

Chi phí của cách này: dữ liệu bị khóa vẫn chiếm chỗ trên kho mãi. Với giá ≈ €5/TB/tháng thì nhỏ,
nhưng nên quyết luôn có giới hạn thời gian hay không (mục 9).

## 5. Thanh toán bằng Telegram Stars và quyền riêng tư

Luồng mua:

1. Trong app bấm **Nâng cấp** → chọn gói + tháng/năm.
2. App xin server một **hóa đơn**. Server tạo **mã đơn ngẫu nhiên** (không phải ID tài khoản), ghi
   tạm "mã đơn → tài khoản" và gọi Bot API `createInvoiceLink` (đơn vị `XTR`).
   - Gói **tháng** = hóa đơn **định kỳ** (`subscription_period` 30 ngày — theo tài liệu Telegram đây
     là chu kỳ duy nhất được phép), Telegram tự trừ Stars mỗi tháng.
   - Gói **năm** = thanh toán **một lần** cho 365 ngày (Stars chưa có định kỳ theo năm).
3. App mở hóa đơn bằng `web_app_open_invoice` (thêm vào cầu nối `src/lib/telegram.ts`).
4. Telegram gửi về server: `pre_checkout_query` (server trả lời trong 10 giây) rồi `successful_payment`
   → server cộng hạn cho tài khoản theo mã đơn, xóa bản ghi tạm.
5. Gia hạn định kỳ, hủy, hoàn tiền (`refundStarPayment`) cũng đi qua đường này.

**Việc mới phía server:** bot phải **nhận tin từ Telegram** (webhook `POST /api/telegram/webhook`,
kiểm header bí mật `X-Telegram-Bot-Api-Secret-Token`). Hiện server chỉ dùng BOT_TOKEN để kiểm
initData, chưa nhận tin nào.

**Quyền riêng tư — phải nói thật với người dùng:**

- Người **không mua** gì: không đổi so với bây giờ.
- Người **đã mua**: server biết tài khoản này đã trả tiền, gói gì, ngày nào; Telegram gửi kèm ID
  Telegram của người trả. Hoàn tiền cần ID đó + mã giao dịch, nên phải giữ lại → **với tài khoản trả
  phí, server nối được tài khoản két ↔ ID Telegram**. Nội dung két thì vẫn không ai đọc được.
- Giảm thiểu: lưu thông tin thanh toán ở bảng riêng, tối thiểu, xóa sau thời hạn hoàn tiền / thuế
  bắt buộc; ghi rõ trong Chính sách quyền riêng tư và `SECURITY.md`.
- Sau này: **phiếu nạp ẩn danh** — mua phiếu (mã ngẫu nhiên) rồi tự nhập vào két, server không nối
  được người trả với tài khoản (cần thiết kế riêng, có thể dùng chữ ký mù).

## 6. Pháp lý và giấy tờ (cần người có chuyên môn ở Việt Nam)

Tôi không phải luật sư / kế toán — các điểm dưới đây là **danh sách cần hỏi**, không phải tư vấn:

- **Đăng ký kinh doanh** (hộ kinh doanh hoặc công ty) và **kê khai thuế** cho doanh thu dịch vụ số
  (tiền về dạng TON/USD qua Fragment).
- **Điều khoản dịch vụ**, **Chính sách quyền riêng tư**, **Chính sách hoàn tiền** (bằng tiếng Việt
  và tiếng Anh), trang **liên hệ**.
- **Bảo vệ dữ liệu cá nhân** (Nghị định 13/2023) và các quy định về lưu trữ / cung cấp thông tin
  khi cơ quan chức năng yêu cầu. Với mã hóa đầu-cuối, **nội dung két không ai mở được — kể cả khi
  bị yêu cầu**; nhưng thông tin thanh toán, IP, thời điểm, dung lượng thì server có. Cần luật sư xem
  KetKin phải đáp ứng những gì và có nên đặt pháp nhân / server ở đâu.
- Telegram có điều khoản riêng cho người bán bằng Stars — đọc và tuân thủ.

## 7. Sau này: thanh toán ngoài Telegram

ketkin.app mở bằng trình duyệt (không qua Telegram) được nhận thẻ / chuyển khoản. Phí thấp hơn
Stars nhiều (≈ 3–5%), nên đây là chỗ bán **gói lớn (1–2TB)** và giá năm rẻ hơn. Làm sau khi Stars
chạy ổn, cùng sổ gói trên server.

## 8. Các bước làm

| # | Bước | Xong khi | Ước lượng |
|---|---|---|---|
| 0 | Hoàn thành `KE-HOACH-FILE-LON.md` bước 0–3 (kho lưu trữ mới, sổ hạn mức) | file lớn lên / xuống ổn định | 2–3 tuần |
| 1 | **Gói trên server**: sổ tài khoản có gói, ngày hết hạn, hạn mức; khóa / mở khóa phần vượt theo mục 4; kiểm thử tự động | test: hết hạn → khóa đúng file, xóa bớt → mở, gia hạn → mở hết | 3–4 ngày |
| 2 | **Stars**: webhook bot, hóa đơn tháng (định kỳ) và năm (một lần), gia hạn, hủy, hoàn tiền; thử bằng **môi trường thử của Telegram** (test server) trước khi bán thật | mua / gia hạn / hoàn tiền chạy trên môi trường thử | 3–4 ngày |
| 3 | **Giao diện**: thanh dung lượng, màn Nâng cấp, ổ khóa trên file bị khóa, nhắc hết hạn, lịch sử thanh toán, khôi phục gói trên máy khác | thử trên điện thoại thật | 3–4 ngày |
| 4 | **Giấy tờ**: Điều khoản, Quyền riêng tư, Hoàn tiền (mục 6); cập nhật trang giới thiệu, `SECURITY.md` | luật sư / kế toán đã xem | tùy bên ngoài |
| 5 | **Mở bán thử**: giá thử cho nhóm nhỏ, theo dõi tỷ lệ trả phí, chi phí, lỗi thanh toán 4–8 tuần | đủ số liệu để chốt giá | 1–2 tháng |
| 6 | Sau này: thanh toán ngoài Telegram + gói lớn; phiếu nạp ẩn danh | — | — |

## 9. Cần bạn quyết

1. **Giá**: Plus 100GB = 200 ⭐/tháng, Pro 500GB = 700 ⭐/tháng, năm = 10 tháng — đồng ý hay chỉnh?
2. **File bị khóa giữ bao lâu**: giữ **mãi** (đúng ý bạn, tốn ít tiền lưu trữ) hay giữ mãi **trừ khi**
   tài khoản bỏ không hoạt động ≥ 2 năm và đã nhắc nhiều lần?
3. **Ai đứng tên bán**: cá nhân / hộ kinh doanh / công ty — quyết định này kéo theo thuế và điều khoản.
4. **Nhắc hết hạn qua bot Telegram**: cho người dùng tự bật (khuyên) hay không làm?
