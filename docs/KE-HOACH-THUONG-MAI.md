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
chạy ổn, cùng sổ gói trên server. Tài khoản KetKin là 12 từ, nên gói mua ở đâu (web, Stars) cũng
dùng được ở mọi nơi (Telegram, web, app).

Ghi chú tư vấn ngày 2026-12-06 — tìm hiểu qua báo chí và trang chính sách, **chưa phải ý kiến
pháp lý**; kiểm tra lại văn bản gốc và hỏi luật sư / kế toán trước khi mở bán.

### 7.1 Kênh thanh toán trên web

| Kênh | Hợp với | Ghi chú |
|---|---|---|
| **Chuyển khoản qua mã VietQR** (payOS, SePay, Casso…) | Khách Việt Nam — quen nhất, phí rẻ nhất | Khách quét mã, chuyển khoản kèm **mã đơn ngẫu nhiên**; ngân hàng báo về server qua webhook → tự kích hoạt gói. Thường dùng được với tài khoản cá nhân; điều kiện / phí xem trên trang từng bên |
| **Ví / cổng nội địa** (VNPay, MoMo, ZaloPay) | Khách Việt không muốn chuyển khoản | Thường đòi đăng ký kinh doanh (hộ kinh doanh / công ty) |
| **Thẻ quốc tế qua bên bán hộ — Merchant of Record** (Paddle, Lemon Squeezy, Polar, Dodo…) | Khách nước ngoài | **Stripe không mở tài khoản cho người bán ở Việt Nam.** Bên bán hộ đứng tên bán, lo thuế VAT/GST từng nước, chuyển tiền về Việt Nam; phí ≈ 5% trở lên. Mỗi bên duyệt loại sản phẩm khác nhau — hỏi trước họ có nhận dịch vụ lưu trữ mã hóa không |
| **Cổng thanh toán tổng hợp xuyên biên giới** (Xsolla, PayerMax, Payssion, Paymentwall, dLocal…) | Khi đã có khách ở nhiều nước | Gom ví / chuyển khoản / thẻ từng nước (GCash, PromptPay, Pix, ShopeePay, PayPal…) vào một trang → tỷ lệ mua thành công cao. Thường đòi đăng ký kinh doanh, KYC, có khi doanh số tối thiểu và giữ lại một phần tiền (rolling reserve); phí 3–10%. Nhiều bên chuyên khách game. **Tắt kênh crypto và "Russian Bank Card"** (thẻ Nga đang bị trừng phạt — rủi ro uy tín) |

### 7.2 Quy định của nền tảng

- **Trong Telegram Mini App**: hàng số (gói dung lượng, Pro) bán bằng **Stars**. Trong Mini App
  **không** hiện nút chuyển khoản / thẻ, **không** dẫn link sang trang mua trên web. Trang mua web
  tách hẳn (vd ketkin.app/mua), khách tự vào. (Kiểm tra lại điều khoản Bot / Stars của Telegram.)
- **App Android trên CH Play — mô hình "chỉ dùng" (consumption-only)**: app không bán gì, khách mua
  ở web rồi đăng nhập để dùng (như Netflix). Bắt buộc trong app:
  - không nút "Mua gói" / "Nâng cấp", không hiện giá;
  - **không dẫn ra trang thanh toán ngoài** — kể cả link hay chữ "vào ketkin.app để mua" (Google cấm
    "lái" sang cách trả khác; chỉ vài nước như Ấn Độ, Mỹ có ngoại lệ, Việt Nam không);
  - hết dung lượng chỉ báo trung tính "Đã dùng hết dung lượng của gói"; được hiện gói hiện tại + hạn.
  - Đọc lại trang Payments policy trong Play Console trước khi nộp app.
- **iOS (App Store)** khắt khe hơn: mô hình "không bán trong app" chỉ cho một số loại app (báo,
  nhạc, phim…). App lưu trữ như KetKin nhiều khả năng vẫn bị đòi mua trong app qua Apple (phí
  15–30%). Tính khi làm bản iOS.

### 7.3 Tiền mã hóa (crypto)

- **Cá nhân** sở hữu / mua bán crypto: không bị cấm. Từ 1/1/2026 Luật Công nghiệp công nghệ số công
  nhận tài sản mã hóa là **tài sản**; Nghị quyết 05/2025/NQ-CP thí điểm **sàn được cấp phép**, thanh
  toán trong giao dịch đó cũng phải bằng **tiền đồng**.
- **Dùng crypto để trả tiền hàng hóa / dịch vụ**: vẫn **không được phép** — crypto không phải
  phương tiện thanh toán. Không có giấy phép nào cho người bán hàng nhận crypto.
- **KetKin tự nhận crypto** (ví thủ công hay cổng crypto qua API đều như nhau): **không làm**. Người
  bán là mình → rủi ro phạt hành chính về phương tiện thanh toán không hợp pháp, cộng rủi ro thuế /
  phòng chống rửa tiền khi đổi ra tiền đồng.
- **Qua bên bán hộ (MoR) có nhận crypto**: rủi ro **thấp hơn nhiều**, vì khách trả crypto cho bên
  bán hộ (công ty nước ngoài, theo luật nước họ), còn mình nhận **tiền thường** như tiền bản quyền
  phần mềm. Điều kiện:
  1. Hợp đồng ghi rõ họ là **"Merchant of Record" / "reseller"**, hóa đơn gửi khách mang tên họ.
     Ghi mình là "merchant" → chỉ là cổng xử lý thanh toán → như tự nhận crypto → không dùng.
  2. Nhận tiền về bằng **tiền thường** (chuyển khoản quốc tế / Payoneer), **không** nhận về dạng crypto.
  3. **Tắt crypto cho khách ở Việt Nam** (nhiều bên cho chọn kênh theo nước); trang bán tiếng Việt
     không quảng cáo "trả bằng USDT".
  4. Khai thuế khoản nhận từ bên bán hộ như thu nhập bán phần mềm / dịch vụ ra nước ngoài.
  5. Paddle, Lemon Squeezy hiện **không** nhận crypto; bên có crypto thường nhỏ hơn / chuyên game →
     kiểm tra họ có thật là MoR và có nhận người bán ở Việt Nam không. Nhờ luật sư xem điều khoản
     "ai là người bán" trước khi ký.
- Khách có crypto muốn mua hợp pháp: tự bán ra tiền đồng trên sàn được cấp phép rồi trả bằng VietQR / thẻ.
- Pháp nhân ở nước cho phép nhận crypto (vd Singapore) bán cho khách nước ngoài: chỉ đáng tính khi
  đã có doanh thu lớn từ nước ngoài (kéo theo kế toán, thuế, chuyển tiền về Việt Nam).

### 7.4 Quyền riêng tư khi nhận chuyển khoản

Chuyển khoản lộ **họ tên thật + số tài khoản** người trả — còn nhiều hơn ID Telegram. Giữ đúng tinh
thần KetKin (cùng nguyên tắc mục 5):

- Nội dung chuyển khoản dùng **mã đơn ngẫu nhiên**, không dùng mã tài khoản.
- Server chỉ lưu "mã đơn → tài khoản → hạn gói"; bỏ tên / số tài khoản người trả trong dữ liệu
  webhook, chỉ giữ những gì luật thuế bắt buộc, xóa sau thời hạn hoàn tiền / thuế.
- Làm cùng lúc việc xóa ID Telegram khỏi hồ sơ thanh toán Stars (`server/src/plans.js` đang lưu
  `{charge, user, acct}` trong `data/payments/`).

### 7.5 Thứ tự đề xuất

1. Stars trong Telegram (mục 5).
2. **VietQR (payOS / SePay)** trên web cho khách Việt.
3. **Một bên bán hộ** cho thẻ quốc tế khi có khách nước ngoài.
4. Cổng tổng hợp nhiều nước (tắt crypto, thẻ Nga) khi đã có khách ở nhiều nước.
5. App Android (CH Play) dạng "chỉ dùng" bằng Capacitor khi đã có vài trăm người dùng thật; iOS sau cùng.

Nguồn đã xem (2026-12-06):
[Google Play — Payments policy](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en) ·
[Google Play — Payments](https://play.google.com/about/monetization-ads/payments) ·
[Telegram Stars](https://telegram.org/blog/telegram-stars) ·
[Stars ToS](https://telegram.org/tos/stars) ·
[Dodo — MoR ở Việt Nam](https://dodopayments.com/blogs/merchant-of-record-vietnam) ·
[Polar — supported countries](https://polar.sh/docs/merchant-of-record/supported-countries.md) ·
[RMIT — Luật hóa tài sản mã hóa](https://www.rmit.edu.vn/vi/tin-tuc/tat-ca-tin-tuc/2025/jul/luat-hoa-tai-san-ma-hoa-buoc-ngoat-cho-tuong-lai-so-cua-viet-nam) ·
[Finhay — Luật tiền điện tử 2026](https://www.finhay.com.vn/en/luat-tien-dien-tu-viet-nam) ·
[Nghị quyết 05/2025/NQ-CP](https://thuvienphapluat.vn/van-ban/Tien-te-Ngan-hang/Resolution-05-2025-NQ-CP-pilot-implementation-of-crypto-asset-market-676472.aspx)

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
5. **Kênh ngoài Telegram** (mục 7): VietQR bên nào (payOS / SePay), bên bán hộ nào cho thẻ quốc tế,
   có nhận crypto qua bên bán hộ hay không (chỉ khi đúng điều kiện mục 7.3).
