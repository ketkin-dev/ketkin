# Két Kín - trang thái ban chay

## v59c (2026-12-06) — bỏ mục "Tự khóa két" trong Cài đặt
- Trùng với nút "tự khóa sau … phút" ở màn chính (bấm để đổi 2 → 5 → 10 phút → tắt), nên bỏ khỏi Cài đặt. Cài đặt đã lưu (`ketkin.autolock.v1`) giữ nguyên.

## v59b (2026-12-06) — hỏi chuyển vân tay / Face ID sang két phụ
- Vấn đề: bật vân tay ở két chính rồi mới tạo két phụ → bị ép quét vân tay vẫn mở két chính.
- Tạo két phụ khi vân tay đang mở két chính: hỏi ngay "Chuyển … sang két phụ?" (dùng luôn mật khẩu vừa gõ, không hỏi lại). Đồng ý → khóa vân tay mới cho két phụ, két chính bỏ lớp bọc vân tay, mở bằng mật khẩu. "Giữ ở két chính" → không đổi.
- Sau đó, mỗi lần mở Cài đặt két chính mà két phụ có + vân tay đang mở két chính: khung cảnh báo đỏ trong mục Két phụ + nút "Chuyển … sang két phụ" (gõ mật khẩu két phụ). Vẫn bật được từ trong két phụ như trước.
- vaultStore `enableDecoyBiometric(password, saveToken)`: mở DEK két phụ bằng mật khẩu (DECOY_DB), bọc bằng khóa ngẫu nhiên mới, cất khóa vào Telegram, ghi bioWrap két phụ, xóa bioWrap két chính. Sai mật khẩu → "Mật khẩu két phụ không đúng.", khóa vân tay không đổi.
- Không cần cập nhật server. Đã thử cục bộ (Telegram giả): cả 2 đường (ngay khi tạo / từ Cài đặt), sai mật khẩu báo lỗi, đúng → khóa đổi, khung cảnh báo biến mất, két chính hiện tắt vân tay; khóa → quét vân tay mở két phụ (rỗng). CHƯA thử trên điện thoại thật.

## v59 (2026-12-06) — két phụ (mật khẩu thứ hai, "két giả")
- Cài đặt → "Két phụ (mật khẩu thứ hai)" → Tạo két phụ (mật khẩu phải khác mật khẩu két chính). Màn mở két không đổi: gõ mật khẩu két chính → két chính; gõ mật khẩu thứ hai → két phụ. Dùng khi bị ép mở két ngay tại chỗ.
- Két phụ là két đầy đủ (thêm ghi chú / tài khoản / file, xem, tải, xuất, chọn, xóa, thư mục…) nhưng CHỈ nằm trên máy này: localStorage `ketkin.app.d1`, IndexedDB `ketkin.blobs.d1` (file + DeviceTrust), nháp `ketkin.drafts.d1`. vaultStore `switchSpace` đổi qua lại; lock() luôn về két chính.
- Không bao giờ chạm server (lib/sync.ts): startSync / syncNow bỏ qua, ensureSession ném lỗi (không đăng nhập, không tạo tài khoản, không dùng phiên của két chính), deleteRemoteAccount bỏ qua. Trông vẫn như thật: trạng thái "Đã đồng bộ" (mỗi lần ghi hiện "Đang đồng bộ…" rồi cập nhật giờ), có mã tài khoản (từ 12 từ ngẫu nhiên bị bỏ), Dung lượng = gói miễn phí với dung lượng của két phụ (bảng giá nhớ từ lần két chính hỏi server), mục Két phụ hiện như chưa tạo. Gửi tự hủy / Mở Chrome để tải / mua gói trong két phụ báo như mất mạng.
- Vân tay / Face ID: Telegram giữ 1 khóa → mở đúng 1 két, bật ở két nào thì mở két đó (bật ở két kia sẽ bỏ lớp bọc cũ). Cài đặt két chính gợi ý bật từ trong két phụ nếu sợ bị ép quét.
- Đổi mật khẩu không cho trùng mật khẩu két kia (câu báo không nói lộ). Xóa két phụ từ két chính: xóa sạch DB + khóa vân tay nếu đang thuộc két phụ. "Xóa tài khoản" trong két phụ chỉ xóa két phụ rồi về màn mở két; xóa két chính / "Quên hết" xóa luôn két phụ. Thứ tự doWipe đổi: xóa nháp trước resetVault.
- Giới hạn: người mở dữ liệu trình duyệt ra soi vẫn thấy có vùng dữ liệu thứ hai (không đọc được). 12 từ chỉ mở két chính; két phụ mất khi xóa dữ liệu app / đổi máy.
- Đã thử cục bộ (Telegram giả): trùng mật khẩu → chặn; tạo → mở bằng mật khẩu 2 ra két rỗng, Cài đặt trông bình thường, 0 lần gọi server; thêm ghi chú; két chính còn nguyên, không lẫn; bật vân tay trong két phụ → quét mở két phụ, két chính hiện "Bật" + gợi ý; gửi tự hủy trong két phụ báo lỗi mạng; xóa két phụ → sạch DB, khóa vân tay xóa. tải ảnh vào két phụ → lưu, có ảnh thu nhỏ, tải lại trang vẫn còn, mở ra giải mã đúng, 0 lần gọi server. CHƯA thử trên điện thoại thật.

## v58 (2026-12-06) — mở két bằng vân tay / Face ID (Telegram)
- Cài đặt → "Mở két bằng vân tay" / "Face ID" (chỉ hiện khi Telegram ≥ 7.2 báo máy có cảm biến). Bật: nhập mật khẩu máy này → Telegram xin quyền 1 lần → xong. Màn mở két có nút "Mở bằng …"; mở app là tự hiện hộp quét 1 lần (sau khi khóa tay / tự khóa thì phải bấm nút, không tự bật).
- Cách làm (lib/vaultStore.ts): khóa ngẫu nhiên 32 byte bọc DEK (AES-GCM, AAD 'bio'+vaultId) → `bioWrap` trong DeviceTrust (IndexedDB, chỉ máy này); khóa 32 byte cất vào kho sinh trắc học của Telegram (Keychain / Keystore, `web_app_biometry_update_token`), chỉ trả lại sau khi quét đúng (`web_app_biometry_request_auth`). Không gì gửi lên server. Phải có cả 2 nửa (IndexedDB + kho của máy) mới mở được.
- Bật cần mật khẩu máy này (lấy lại DEK thô, két đang mở chỉ giữ khóa không xuất được). Đổi mật khẩu / quên mật khẩu giữ nguyên vân tay (DEK không đổi). Tắt, "Quên máy này", "Quên hết" xóa cả bioWrap lẫn khóa trong Telegram. Xuất, xóa, gửi tự hủy vẫn hỏi mật khẩu.
- lib/telegram.ts: `biometry` (info / requestAccess / authenticate / setToken / clear / openSettings) theo đúng giao thức sự kiện của telegram-web-app.js. Ngoài Telegram (web ketkin.app) chưa có.
- Đã thử cục bộ bằng Telegram giả (stub TelegramWebviewProxy): mật khẩu sai → không cất khóa; bật → khóa 44 ký tự; khóa két → nút hiện, không tự quét; quét hỏng → báo, vẫn khóa; khóa bị thay → báo dùng mật khẩu, vẫn khóa; quét đúng → vào két; mở lại app → tự quét 1 lần; tắt → bioWrap + khóa Telegram bị xóa, mật khẩu còn nguyên. CHƯA thử trên điện thoại thật.

## v57 (2026-12-06) — Gửi tự hủy (CẦN cập nhật server VPS)
- Gửi tin / mục trong két cho người khác bằng link mở được ĐÚNG 1 LẦN, tự hủy sau 1 giờ / 1 ngày / 7 ngày nếu chưa ai mở. Người nhận không cần KetKin.
- Gửi: nút "+" → "Tin nhắn tự hủy" (gõ tin) hoặc Chọn → tích mục → "Gửi tự hủy" (hỏi mật khẩu két như Xuất). Tài khoản / ghi chú thành chữ, file giải mã rồi gói kèm (tối đa 90 MB). Mã hóa bằng khóa dùng 1 lần (lib/handoff.ts, cùng cách /dl), link `https://ketkin.app/s?lang=…#<id>.<khóa>`; nút "Chép link", "Gửi qua Telegram" (`tg.shareUrl` → hộp chia sẻ của Telegram).
- Nhận: trang /s (Handoff.tsx) xóa # khỏi thanh địa chỉ, CHỈ tải khi bấm "Mở (chỉ 1 lần)" (để Zalo / Facebook… xem trước link không làm mất lượt mở), hiện tin + nút chép, file + nút tải, nút "Dùng KetKin miễn phí" (?startapp=share để đếm).
- Server handoff.js: `?ttl=` (600 / 3600 / 86400 / 604800), lúc hết hạn lưu ở mtime file; GET đổi tên file (giành quyền đọc, nguyên tử) rồi xóa khi gửi xong → mở lần 2 hoặc người thứ 2 nhận 404. /dl không đổi (10 phút).
- Đã thử cục bộ: ttl sai → 400; 2 GET cùng lúc → 200 + 404, file bị xóa; /s không gọi API trước khi bấm Mở; tin nhắn và mục tài khoản giải mã đúng; mở lại → "đã được mở rồi hoặc đã hết hạn"; /dl vẫn chạy (đã chặn React StrictMode tải 2 lần).
- VPS đã cập nhật (7a43030). Người dùng đã thử trên điện thoại thật: tạo tin tự hủy, gửi qua Telegram, mở 1 lần đúng nội dung, mở lại báo hết hạn.

## v56d (2026-12-06) — stats.mjs / payments.mjs đọc đúng thư mục dữ liệu
- Trên VPS, /etc/ketkin/server.env không có DATA_DIR (systemd đặt riêng cho dịch vụ) → 2 script rơi về ./data (/opt/ketkin/app/server/data) — đọc nhầm chỗ: báo "chưa có lượt mở" dù dịch vụ đã ghi /opt/ketkin/data/stats/opens.json, số két cũng có thể sai. Giờ mặc định /opt/ketkin/data (KETKIN_DATA_DIR / DATA_DIR để đổi), stats.mjs in "Thư mục dữ liệu: …" ở đầu.
- Đã kiểm trên web thật: ketkin.app/?src=kiemtra_claude → server nhận (file 35 byte đúng 1 dòng kiemtra_claude). Cloudflare Web Analytics đang tự chèn beacon nhưng CSP chặn — nên tắt trong dashboard.

## v56c (2026-12-06) — sửa đếm link ?startapp= + icon màn chờ
- Lỗi: bấm t.me/KetKinAppBot?startapp=… mở được app nhưng không được đếm. Telegram gửi tham số ở query (?tgWebAppStartParam=…) và trong initData (start_param), không ở #. `tgStartParam` (lib/telegram.ts) giờ đọc query → # → start_param trong tgWebAppData. Đã thử cục bộ cả 2 kiểu → 204, nhớ đúng nguồn.
- Main Mini App đã bật trong BotFather (https://ketkin.app/, Fullsize). Màn chờ: icon `public/brand/splash-icon.svg` (512×512, 1 path, chỉ lệnh M/L/C/Z — BotFather không đọc được bản có lệnh A/H/V), nền #f1ede2 / #070d0b, header #f7f4ec / #0a1210.

## v56b (2026-12-06) — ảnh xem trước khi chia sẻ link
- `public/og.png` 1200×630 (logo két nền trong + "KetKin", "Két riêng mã hóa đầu-cuối ngay trong Telegram", câu tiếng Anh, nhãn ketkin.app / Mã nguồn mở; font Space Grotesk + Be Vietnam Pro). Vẽ bằng Chrome headless từ một trang HTML tạm, không có trong repo.
- index.html thêm thẻ og:* (title, description 2 thứ tiếng, image 1200×630, locale vi_VN/en_US) + twitter:card summary_large_image.
- Telegram giữ bản xem trước cũ ("demo mã hóa & chống giả user_id" của trước v38): làm mới bằng @WebpageBot (gửi https://ketkin.app → "Update preview again"). Người dùng đã làm 1 lần, tiêu đề mới đã hiện; sau khi bản này lên cần làm lại để có ảnh.

## v56 (2026-12-06) — đếm người dùng và lượt mở theo link quảng cáo (CẦN cập nhật server VPS)
- Link nguồn: `t.me/KetKinAppBot?startapp=<nguồn>` (cần Main Mini App trong @BotFather) hoặc `ketkin.app/?src=<nguồn>`. App (`reportSource`, lib/sync.ts; `tgStartParam`, lib/telegram.ts) gửi `POST /api/stats/open` 1 lần mỗi nguồn mỗi máy (nhớ ở localStorage `ketkin.src.v1`).
- Server `server/src/routes/stats.js`: chỉ cộng số theo (nguồn, ngày) vào DATA_DIR/stats/opens.json, ghi mỗi phút + lúc tắt; không lưu tài khoản / ID Telegram / IP; tối đa 200 nguồn (dư → "khac"), giữ 400 ngày, 10 lần/phút/IP. Không có API đọc.
- `node scripts/stats.mjs [số ngày]` trên VPS: tổng số két, két mới, két có ghi trong N ngày (từ dữ liệu sẵn có: accounts/*.json createdAt, giờ sửa vaults/*.json) + bảng lượt mở theo nguồn.
- Trang giới thiệu (mục "Server giữ") + README + server/README ghi rõ việc đếm này.
- Đã thử cục bộ: 204/400/429 đúng, file ghi đúng, script in đúng với tài khoản giả; app gửi đúng 1 lần (đã chặn StrictMode gửi đôi), lần mở sau không gửi.

## v55c (2026-12-06) — trang /dl theo ngôn ngữ của két
- Người dùng xác nhận nút quay lại trên /dl hoạt động trên điện thoại.
- Chrome không chung localStorage với Telegram nên /dl luôn mở tiếng Việt. Giờ link là `/dl?lang=en|vi#<id>.<khóa>`; `handoffLang` (lib/handoff.ts) đọc lúc nạp trang, App.tsx dùng làm ngôn ngữ đầu, rồi Handoff.tsx xóa cả ?lang lẫn # khỏi thanh địa chỉ. Nút VI/EN trên /dl vẫn đổi được. Đã thử cục bộ: lang=en → tiếng Anh, lang=vi → tiếng Việt, địa chỉ còn lại /dl.

## v55b (2026-12-06) — trang /dl có nút quay lại Telegram
- Đã thử thật trên Android: "Mở Chrome để tải" → /dl giải mã + tải đủ 4 ảnh của thư mục 122. Server VPS đã cập nhật (8b63717).
- /dl thêm nút "Quay lại KetKin trong Telegram" (t.me/KetKinAppBot — Mini App vẫn mở sẵn vì web_app_open_link không đóng nó). Ẩn nút "Mở két" trên đầu trang /dl.
- Bỏ menu nhấn giữ ảnh của Telegram Android ("Open in… / Download / Copy Link" — "Open in…" với ảnh data: làm Telegram treo): mọi `<img>` không nhận chạm (`pointer-events: none`, `-webkit-touch-callout: none`, index.css); bấm vẫn tới phần tử bao ngoài. Ảnh phóng to: bấm vào khung bao để đổi vừa màn hình ↔ kích thước thật.

## v55 (2026-12-06) — tải file trên điện thoại (Telegram Android / iOS)
- Telegram điện thoại bỏ qua `<a download>` → bấm tải không ra file. Giờ giải mã xong hiện hộp "Lưu vào máy" với:
  - "Lưu / Chia sẻ…" (navigator.share với file) — chỉ hiện khi máy hỗ trợ (thường iPhone; WebView Android thường không có).
  - "Mở Chrome để tải" (iOS: Safari): `src/lib/handoff.ts` gói các file, mã hóa AES-256-GCM bằng khóa NGẪU NHIÊN DÙNG MỘT LẦN, gửi bản mã hóa lên `POST /api/handoff` (cần đăng nhập), rồi `web_app_open_link` (try_browser) mở `https://ketkin.app/dl#<id>.<khóa>`. Khóa sau dấu # không bao giờ tới server.
- Trang `/dl` (`src/components/Handoff.tsx`): xóa # khỏi thanh địa chỉ ngay, lấy bản mã hóa (`GET /api/handoff/:id`, không cần đăng nhập — id 128 bit), giải mã trên máy, xóa bản trên server (`DELETE`), nút "Tải tất cả" / từng file (tên ghép thư mục: "122 - ảnh.jpg").
- Server `server/src/routes/handoff.js`: lưu ở DATA_DIR/handoff, tự xóa sau 10 phút (HANDOFF_TTL_SECONDS), tối đa 95 MB / lần (Cloudflare), tổng 2 GB. Không tính vào hạn mức két.
- Đã thử cục bộ: POST không đăng nhập → 401; mã hóa 2 file → /dl giải mã đúng kích thước, xóa bản server, mở lại link → "đã hết hạn". CHƯA thử trên điện thoại thật.
- **Cần cập nhật server trên VPS** (lệnh trong server/README.md, mục "Cập nhật server").
- Xem ảnh phóng to: nút Back của Telegram / điện thoại giờ đóng ảnh (trước chỉ thu gọn mục đang xổ, ảnh vẫn đè). Nút ✕ đặt cố định, nền tối viền trắng, lùi theo --tg-top; thêm nút "Đóng ảnh" ở đáy. Back cũng đóng hộp "Lưu vào máy".

## v54h (2026-12-06) — nhớ thư mục lưu cả trên web (Chrome / Edge)
- Mở ketkin.app ngoài Telegram, trình duyệt có showDirectoryPicker (Chrome / Edge máy tính): xuất nhiều file (≥2, tính cả file ghi chú .txt) → lưu vào thư mục đã nhớ, tự tạo thư mục trùng tên (KetKin/122). Tải 1 file vẫn vào thẳng Downloads như cũ.
- Firefox / Safari / điện thoại: không đổi (tải rời từng file vào Downloads). Telegram Web (iframe): không bật.

## v54g (2026-12-06) — nhớ thư mục lưu, tải là lưu luôn (Telegram Desktop)
- Chọn thư mục lưu MỘT lần (vd. Downloads\KetKin — Windows không cho chọn thẳng Downloads/Desktop). Tay cầm thư mục nhớ trong IndexedDB riêng `ketkin-savedir` (`src/lib/saveDir.ts`), chỉ trên máy này.
- Các lần sau: giải mã xong là ghi thẳng vào đó, không hộp thoại. Xuất thư mục "122" → tự tạo KetKinR. Trùng tên file có sẵn → thêm " (2)".
- Mở lại Telegram: trình duyệt cần 1 cú bấm cho phép lại → hộp "Lưu vào máy" chỉ còn nút "Lưu vào "KetKin"" + "Đổi thư mục lưu…".
- Cài đặt có mục "Thư mục lưu file": xem / Đổi… / Bỏ.

## v54f (2026-12-06) — lưu thư mục khi Windows chặn Downloads
- Trình duyệt (WebView2 của Telegram Desktop) không cho web app chọn thẳng Downloads / Desktop / ổ đĩa ("Can't open this folder… contains system files").
- Hộp chọn giờ mở sẵn ở Downloads (startIn) và nhớ chỗ lần trước (id). Hộp "Lưu vào máy" ghi hướng dẫn: bấm "New folder", đặt tên đúng tên thư mục trong két, rồi chọn nó.
- Chọn thư mục đúng tên đó → lưu thẳng vào, không lồng 122/122. Chọn thư mục tên khác → tạo 122 bên trong như trước.

## v54e (2026-12-06) — cỡ biểu tượng trong dạng lưới
- Dạng lưới có nút cỡ biểu tượng (cạnh nút sắp xếp) mở menu như Windows: Biểu tượng lớn / trung bình / nhỏ. Mặc định trung bình (= cỡ cũ). Nhớ lựa chọn (localStorage `ketkin.tilesize.v1`).
- Ô tối thiểu — điện thoại: nhỏ 3.6rem, vừa 4.6rem, lớn 6.25rem; màn ≥640px: 4.75 / 6.25 / 9rem. Chữ tên đổi theo (0.66 / 0.72 / 0.82rem).

## v54d (2026-12-06) — lưu cả thư mục, nút toàn màn hình
- Telegram Desktop: xuất nhiều file → hộp "Lưu vào máy" chỉ còn 1 nút "Lưu thư mục "<tên>"…" (không liệt kê từng file). Chọn chỗ lưu một lần (showDirectoryPicker), app tạo thư mục đúng tên trong két (đường dẫn tính từ thư mục đang mở) rồi ghi hết file, ghi chú .txt cũng vào đó. Trùng tên với file có sẵn → thêm " (2)"… không ghi đè. Không có showDirectoryPicker thì vẫn liệt kê từng file với nút "Lưu…".
- Nút □ toàn màn hình ở đầu két (Telegram máy tính ≥ 8.0: web_app_request_fullscreen / exit). Lúc toàn màn hình app lùi xuống theo safe area của Telegram (biến CSS --tg-top trên khung gốc App.tsx); thường thì 0.

## v54c (2026-12-06) — tải file về máy trong Telegram Desktop
- Telegram Desktop (Windows, WebView2) lặng lẽ bỏ qua tải xuống kiểu `<a download>`: bấm "Giải mã & tải xuống" không ra file nào.
- Khi `tgWebAppPlatform=tdesktop` và có `showSaveFilePicker`: file giải mã xong chờ trong hộp "Lưu vào máy", bấm "Lưu…" mở hộp "Lưu thành…" của Windows để chọn chỗ lưu (cần cú bấm mới nên không mở thẳng). Hộp lưu bị chặn thì thử lại cách thường. Khóa két là xóa hàng chờ.
- Trình duyệt, Telegram điện thoại, Telegram Web: không đổi.
- Ảnh xem trước (hàng xổ + màn chi tiết) bấm được để phóng to toàn màn hình: bấm ảnh đổi vừa màn hình ↔ kích thước thật (cuộn được); đóng bằng ✕, Esc hoặc bấm nền. Khóa két là đóng luôn.

## v54b (2026-12-05) — sửa tận gốc lỗi bộ đệm /assets trả nhầm HTML
- Bỏ quy tắc `/assets/*` immutable trong `deploy/_headers`. `npm run build` tự ghi một quy tắc immutable cho từng file có thật trong `dist/assets/` (86 file, tổng 89/100 quy tắc; vượt 100 thì build dừng).
- Đường dẫn /assets/ chưa có file (hỏi trước khi deploy xong) giờ chỉ nhận header mặc định của Pages (max-age=0) → bộ đệm Cloudflare không giữ bản trả nhầm 1 năm nữa. Đóng mục "Còn mở" của v43b.
- Bản build không đổi (root d5dbd170…).

## v54 (2026-12-05) — két rộng theo cửa sổ, hàng đầu đứng yên, xem ảnh nhanh hơn
- Máy tính: khung két rộng tới 1240px (trước 900px) — phóng to cửa sổ Telegram thì két to theo.
- Hàng đầu (Mã hóa đầu-cuối · đồng bộ · cài đặt · khóa) nằm trong khung dính cùng ô tìm: cuộn danh sách không trôi mất.
- Lưới tự co: ô tối thiểu ~74px trên điện thoại (4 cột), ~100px trên màn rộng (nhiều cột). Chữ tên / dòng phụ nhỏ lại theo.
- Dòng chân gọn lại thành 1 dòng nhỏ: "Góc nhìn server · Mã nguồn mở (AGPL-3.0)" (câu đầy đủ "— ai cũng kiểm tra được" hiện khi rê chuột). Link mã nguồn vẫn ở mọi màn (AGPL §13).
- Xem nhanh ảnh: trước đây mỗi lần danh sách được đọc lại (đồng bộ nền…) thì lượt giải mã đang chạy bị hủy và chạy lại từ đầu → có lúc quay mãi. Giờ chỉ chạy lại khi đổi mục / đổi file. Trong lúc chờ hiện ảnh nhỏ (mờ) có sẵn + % giải mã với file nhiều khối. File tải lên từ máy khác vẫn phải tải bản mã hóa từ server lần đầu (lần sau có sẵn trên máy).

## v53 (2026-12-05) — màn két bố cục như bản mô phỏng
- Đầu két: nhãn "Mã hóa đầu-cuối", nút khóa két vuông bo ở góc phải (thay nút "Khóa" ở thanh 4 nút). Không lặp logo / chữ KetKin vì thanh trên cùng đã có.
- Dòng đếm: "N thư mục · N mục · tự khóa sau 5 phút" — chữ tự khóa bấm được, đổi 2 → 5 → 10 phút → tắt như nút "Tự khóa" cũ. Đồng bộ + cài đặt vẫn ở cuối dòng này.
- Ô tìm cả bề ngang. Hàng dưới: Danh sách | Lưới · sắp xếp · Chọn (xanh dương khi bật).
- Thanh 4 nút (Chọn / Xuất / Xóa / Khóa) bỏ: Xuất và Xóa chuyển vào thanh chọn (bấm Chọn → tick → Xuất / Xóa), vẫn hỏi mật khẩu mở két như cũ.
- Thanh 3 nút dưới đáy bỏ: thay bằng nút + nổi, mở bảng "Thêm vào két" (Tải file lên · Ghi chú · Tài khoản · Thư mục mới). Nút + ẩn khi đang chọn, đang soạn ghi chú hoặc đang tạo thư mục.
- Gọn thêm cho giống bản mô phỏng: đồng bộ + cài đặt chuyển lên hàng đầu cạnh nút khóa (dòng đếm chỉ còn chữ); nút sắp xếp chỉ còn biểu tượng (cách sắp xếp hiện khi rê chuột, nút sáng khi khác mặc định); thư mục ở lưới dùng biểu tượng đặc 2 tông; mục chưa có ảnh chỉ còn nhãn loại; giờ ở thẻ lưới: hôm nay chỉ giờ, ngày khác chỉ ngày.
- Bớt thông báo nổi: bỏ các dòng chỉ nhắc lại việc vừa thấy (bật/tắt chọn, đổi tự khóa, đã tạo thư mục, đã thêm vào hàng chờ, đã đổi tên, đã chuyển). Giữ cảnh báo khi chưa làm được và các thông báo quan trọng (đã xóa, đã xuất, đã khóa, đã gửi lên server, đổi mật khẩu, lỗi).
- Ô lưới: tên 1 dòng, dòng phụ "N mục" (thư mục) hoặc "cỡ / loại · giờ" (mục); mục chưa có ảnh có nhãn loại (GHI CHÚ, TÀI KHOẢN, JPG…) và nền theo loại.

## v52 (2026-12-05) — lưới thẻ vuông như bản mô phỏng (chỉ đổi ngoại hình)
- Dạng lưới: thẻ vuông lớn, 3 cột trên điện thoại (4–5 cột màn rộng). Ảnh phủ kín thẻ, mục khác hiện biểu tượng lớn giữa thẻ; tên và ngày ở dưới.
- Thư mục: cả thẻ là khối xanh thân két, tên thư mục màu xanh chanh (nền sáng: xanh lá đậm).
- Mục đã tick: viền xanh dương quanh thẻ. Mục đang xổ: viền xanh chanh. Nút ⋯ có nền tối để nổi trên ảnh.
- Ô tìm cao hơn, bo tròn hơn. Không đổi chữ, nút hay luồng: Xuất / Xóa / Xóa tài khoản vẫn hỏi mật khẩu.

## v51 (2026-12-05) — giao diện theo logo (chỉ đổi ngoại hình)
- Màu lấy theo logo nền trong (`public/brand/`). Nền tối: nền đêm gần đen, nút chính xanh chanh chữ xanh đậm, chữ màu kem. Nền sáng: nền ngà, chữ xanh đêm, nút chính xanh lá thân két.
- Logo thật thay ổ khóa ở màn chào / màn mở két và ở thanh trên. Khung két có bánh xe 3 chấu thật mờ ở góc trên phải (lặp tay quay của logo).
- Thư mục: biểu tượng trong khối xanh như thân két, hàng thư mục nền xanh nhạt — phân biệt rõ với file ở cả dạng danh sách lẫn lưới.
- Không đổi chữ, bố cục hay luồng: Xuất / Xóa / Xóa tài khoản vẫn hỏi mật khẩu mở két như trước. Nút Chọn và ô tích giữ màu xanh dương.

## v50 (2026-12-05) — dạng lưới làm được như dạng danh sách
- Bấm 1 ô ở dạng lưới: xổ ngay bên dưới (cả hàng) đúng phần xem nhanh của dạng danh sách; bấm lại ô, hoặc mũi tên ở đầu phần xổ, để thu gọn. Trước đây lưới nhảy sang màn chi tiết, không thu gọn được. Lưới dùng chung code với danh sách (renderRowHead / renderPeek / renderFolderRow) nên 2 dạng không lệch nhau nữa.
- Ô thư mục ở lưới có nút ⋯: xổ hàng thư mục (đổi tên, chuyển) như ở danh sách. Khi tìm kiếm, ô lưới hiện cả đường dẫn như danh sách.
- Chế độ Chọn có nút Đổi tên: tick đúng 1 mục hoặc 1 thư mục là đổi tên được, ở cả 2 dạng.
- Bật Chọn thì thu gọn mục đang xổ. File lớn (>40MB) trong phần xổ có nút Mở chi tiết để xem trước.
- Bỏ thanh tiêu đề "Két ×" ở màn két (trùng nút Khóa; trong thư mục đã có đường dẫn và nút Back của Telegram). Màn cài đặt / chi tiết vẫn giữ.

## v49 (2026-12-05) — ô tích ở dạng lưới
- Chế độ Chọn ở dạng lưới giờ có ô tích góc trên trái mỗi ô (như dạng danh sách); bấm vào ô là chọn / bỏ chọn, không mở mục. Thư mục: chọn cả thư mục và mọi thứ bên trong, chọn một phần thì ô tích hiện gạch ngang. Ô đã chọn tô xanh.

## v48c (2026-12-05) — rà soát an toàn trang web + API
- So mã: ketkin.app khớp hoàn toàn bản công bố; GitHub Actions ("Kiểm tra ketkin.app", "Canh dịch
  vụ") xanh hết; không issue nào mở.
- API từ bên ngoài: mọi đường cần đăng nhập trả 401 (cả token giả); webhook không bí mật 401;
  initData giả bị từ chối; thử ../ ra ngoài thư mục bị chặn; /.env, /data → 404; origin lạ không
  được CORS cho phép; http → https; TLS 1.1 bị từ chối; chỉ mở cổng 22/80/443 (8787, DB… đóng).
- npm audit: web + server 0 lỗ hổng. Kho git không có file bí mật (chỉ .env.production công khai,
  token trong lịch sử là token mẫu ghi rõ "khong_phai_token_that").
- Sửa: JSON hỏng trả 400 / quá lớn 413 thay vì 500, không ghi cả lỗi ra log (`server/src/index.js`).
- Sửa: thêm `Strict-Transport-Security` vào `deploy/_headers` (ketkin.app chưa có; đuôi .app vốn
  đã bắt buộc HTTPS trong trình duyệt nên rủi ro thấp). Không đổi bản build.
- ~~Còn mở: đường dẫn /assets/ lạ vẫn trả index.html kèm "immutable"~~ — đã sửa ở v54b.

## v48b (2026-12-05) — mô tả bot song ngữ
- `server/scripts/telegram-webhook.mjs profile`: đặt mô tả ngắn + "Bot này làm được gì?" cho bot —
  bản mặc định tiếng Anh, bản tiếng Việt (language_code vi). Dung lượng miễn phí lấy từ cấu hình.
  Kiểm độ dài (120 / 512 ký tự) trước khi gửi. Chỉ cần BOT_TOKEN.
- Thử với Bot API giả: 4 lệnh đặt + đọc lại bản tiếng Việt đúng. Chỉ đổi server, không đổi bản build.
- Tên bot đổi thành "KetKin.App" (trong app Telegram); username vẫn @KetKinAppBot.

## v48 (2026-12-05) — "Quên máy này" ngay ở màn mở khóa
- Màn mở khóa: máy đang có mật khẩu thì có thêm link "Quên máy này — lần sau mở bằng 12 từ" (hỏi xác
  nhận), không cần mở két trước. Không yếu hơn trước: màn này vốn đã có "Quên hết & tạo két mới".
  Khóa két xong app kiểm lại máy còn mật khẩu không để hiện / ẩn link cho đúng.
- Thử bản dev: link hiện → bấm → xác nhận → chuyển ô 12 từ, link ẩn; mở bằng 12 từ → đặt mật khẩu →
  khóa → link hiện lại.
- Root: `e34a954424eda84c6a77153ff3954451b5f095c662de72c1cbd2afc7769425d1`

## v47 (2026-12-05) — "Quên máy này"
- Cài đặt → Quên máy này (chỉ hiện khi máy đã có mật khẩu, hỏi xác nhận): khóa két, xóa DeviceTrust
  của máy (lớp bọc khóa két bằng mật khẩu + lớp bọc khóa đăng nhập), bỏ luôn wrapPw kiểu cũ nếu còn
  trong record. Két và file trên máy (đã mã hóa), bản trên server và máy khác giữ nguyên; từ giờ mở
  két trên máy này phải gõ 12 từ, mở xong được mời đặt mật khẩu mới. Dùng khi cho mượn / bán máy,
  nghi lộ mật khẩu.
- Màn mở khóa: máy không có mật khẩu thì mở sẵn ô 12 từ; câu báo lỗi / màn đặt mật khẩu không còn
  nói "chưa từng đặt mật khẩu".
- Thử trên bản dev (két thử mới): quên máy → 0 DeviceTrust, két còn, màn khóa ở ô 12 từ; mật khẩu cũ
  bị từ chối kèm hướng dẫn; 12 từ mở được → đặt mật khẩu mới → vào két; tải lại trang → về ô Mật khẩu.
- Chưa có: quên một máy KHÁC từ xa. Server không biết máy nào giữ bản két (đó là chủ đích), và
  bản két trên máy kia vẫn mở được bằng mật khẩu của máy đó khi không có mạng.
- Root: `cb5246df3ae23758ea1e195fe11f9811254f2294a9b1bb3db74c5b3cce06a862`

## v46 (2026-12-05) — miễn phí 5GB, chưa mở bán
- Quyết định: chưa bán gói trả phí; mọi người dùng gói miễn phí 5GB (VPS trống 33GB / 38GB).
  Server: `MAX_VAULT_BYTES_PER_USER=5368709120`, `PAYMENTS_ENABLED` vẫn tắt.
- Trang giới thiệu: "mỗi tài khoản 2GB" → 5GB.
- Root: `d3b60415dccb9df03021952b51d9b5b6a3466d6c07f4e8e3e4094912009c3caa`

## v45 (2026-12-05) — gói dung lượng + bán thử bằng Telegram Stars (mặc định TẮT)
- Server (`server/src/plans.js`, `routes/billing.js`, `routes/telegram.js`, `telegramBot.js`): gói
  miễn phí / Plus 100GB / Pro 500GB; giá Plus 200⭐/tháng, 2.000⭐/năm; Pro 700⭐/tháng, 7.000⭐/năm.
  Gói tháng là đăng ký Stars tự gia hạn 30 ngày, gói năm trả một lần; mỗi lần trả cộng dồn thời hạn.
  Webhook Telegram có bí mật; kiểm đơn trước khi trừ Stars; nhận trùng không cộng hai lần; hoàn tiền trừ
  lại đúng thời hạn; lệnh bot /start /terms /paysupport; gói thử ẩn 1⭐ = Plus 1 ngày (`PAY_TEST_PRODUCT`).
- Hết hạn: KHÔNG xóa. File xếp theo lúc tải lên, phần vượt hạn mức (file > 256KB) bị khóa — GET 402
  `LOCKED`, không tải thêm được; gia hạn / xóa bớt là mở lại. Ổ đĩa còn dưới `MIN_FREE_DISK_BYTES` →
  507 `SERVER_FULL`.
- Quyền riêng tư: chỉ két ĐÃ TRẢ mới có bản ghi nối két ↔ ID Telegram người trả (cần để hoàn tiền);
  payload hóa đơn ngẫu nhiên, không phải mã két. Xóa két: xóa gói + đơn, gỡ mã két khỏi bản ghi giao
  dịch, gọi Telegram hủy gói tháng đang tự gia hạn.
- App: Cài đặt → Dung lượng (gói, hạn, thanh dùng / hạn mức, cảnh báo file bị khóa, nút mua mở hóa đơn
  ngay trong Telegram qua `web_app_open_invoice`); mở file bị khóa báo rõ lý do thay vì "giải mã lỗi".
- Tài liệu: `docs/DIEU-KHOAN.md` (điều khoản, hoàn tiền 14 ngày, quyền riêng tư — bản nháp, vi + en,
  chưa qua luật sư), `docs/KE-HOACH-THUONG-MAI.md`, `docs/KE-HOACH-FILE-LON.md` (object storage, chưa làm);
  `server/README.md` mục "Gói trả phí"; `.env.example`; README, SECURITY.
- Công cụ: `server/scripts/telegram-webhook.mjs` (set / info / delete), `payments.mjs` (list / refund).
- Thử: `server/scripts/test-billing.mjs` 48/48 (Bot API giả); `test-auth.mjs` vẫn đúng hết khi tắt bán;
  bản dev với Telegram giả lập: mua gói thử → hóa đơn mở trong Telegram → trả → app hiện "Plus · tới …",
  100GB. Chưa thử: trả Stars thật, điện thoại thật, giao diện file bị khóa.
- Root: `b3dd222ea44b21edf8e2caed35e220a6f90226fc61e61c8be9f13883571d8e93`

## v44 (2026-12-05) — bàn phím mở thì nhường chỗ cho ô gõ
- Phản hồi khi thử trên điện thoại thật (Telegram Android): gõ ghi chú thì bàn phím chiếm nửa màn,
  phần còn lại bị thanh KETKIN, thanh công cụ két, "Xem góc nhìn server" và link mã nguồn chiếm
  gần hết — ô gõ chỉ thấy 1–2 dòng.
- `src/lib/typingMode.ts`: màn cảm ứng + con trỏ trong ô chữ → `<html data-typing>`; CSS ẩn các phần
  `.hide-typing` (thanh trên cùng, thanh công cụ két, nút dưới đáy, nút góc nhìn server, link mã
  nguồn) và nới ô soạn ghi chú lên 11rem (`.typing-grow`). Rời ô: trả lại sau 300 ms (cú chạm vào
  "Thêm vào hàng chờ" không bị trượt). Android ẩn bàn phím bằng nút Back mà ô vẫn giữ con trỏ:
  thấy khung nhìn cao lại thì bỏ con trỏ khỏi ô. Ô tìm kiếm nằm trong thanh công cụ nên không bật
  chế độ này. Máy tính không đổi gì.
- Thử trên khung 400×640 giả lập cảm ứng: mở ô soạn → bàn phím (thu còn 400×360) → chỉ còn tiêu đề
  "Két" + ô soạn; gõ, bấm "Thêm ghi chú vào hàng chờ" → vào hàng chờ đúng; bàn phím ẩn → bố cục trở lại,
  nháp còn nguyên.
- Root: `975522c4bbfc644fbaf791b40618760be8c42503653cba105ab92883e1d52912`

## v43b (2026-12-05) — kiểm tra tự động không còn làm hỏng bộ đệm Cloudflare
- Sự cố: đẩy v43 lên, job "So ketkin.app" trên GitHub tải `assets/index-Dn6WtDDG.js` lúc Cloudflare
  Pages chưa deploy xong. Pages trả index.html (HTTP 200) cho đường dẫn chưa có, kèm header
  `immutable` 1 năm của `/assets/*`, và bộ đệm Cloudflare ở vùng máy chủ GitHub giữ bản trả nhầm
  đó → 15 lần thử đều lệch (1407 byte thay vì 464202), người dùng ở vùng đó có thể nhận app hỏng.
  Từ Việt Nam (POP SIN) vẫn khớp 92/92. Xử lý: xóa bộ đệm đúng URL đó trên Cloudflare.
- `scripts/verify-release.mjs`: trang gốc chưa khớp index.html của manifest thì KHÔNG tải tiếp các
  file khác (không bao giờ hỏi tên file mới trước khi deploy xong); file nào bị trả index.html thì
  báo rõ "bộ đệm Cloudflare giữ bản trả nhầm — Purge địa chỉ này". Không đổi bản build (root v43 giữ nguyên).
- Còn lại: ai cố ý hỏi tên file mới (có sẵn trong manifest công khai) đúng lúc đang deploy vẫn làm
  được như trên. Hướng chặn: thêm `404.html` để đường dẫn lạ trả 404 + quy tắc bộ đệm Cloudflare
  không giữ 404 — cần thử trên Cloudflare trước khi làm.

## v43 (2026-12-05) — cầu nối Telegram, SECURITY.md, canh dịch vụ, dọn kho
- `src/lib/telegram.ts`: cầu nối tối thiểu với Telegram Mini App, KHÔNG chép telegram-web-app.js
  (128 KB, không ghi giấy phép, có đường cho web.telegram.org chèn CSS). Cùng giao thức gửi/nhận
  như file gốc, nhưng postMessage chỉ tới / chỉ nhận từ https://web.telegram.org và bỏ qua
  `set_custom_style`. Ngoài Telegram: không làm gì, không tạo `window.Telegram`.
  - `web_app_ready` + `expand`, tắt vuốt xuống để đóng (7.7+), màu thanh tiêu đề / nền theo giao diện.
  - Nút Back của Telegram = nút quay lại trong app (thu gọn mục xổ → thư mục cha → về két từ chi
    tiết / cài đặt); hỏi lại trước khi đóng khi đang gõ dở hoặc đang gửi.
  - Lần đầu mở trong Telegram: nền sáng/tối theo Telegram. Chỉ nhớ giao diện khi người dùng tự bấm
    đổi (trước đây lưu ngay lần đầu, nên không bao giờ theo Telegram được).
  - Thử: giả lập Telegram (proxy giả bắt sự kiện) trên bản dev và bản build có CSP: đủ sự kiện,
    Back về đúng màn, hỏi-khi-đóng bật/tắt theo nháp, không lỗi console; mở thường thì cầu nối tắt.
- `SECURITY.md` (vi + en): báo riêng qua GitHub private vulnerability reporting, phạm vi, điều cấm.
- `.github/workflows/uptime.yml`: mỗi 30 phút gọi api.ketkin.app/healthz + ketkin.app; hỏng 3 lần liền
  → mở issue, chạy lại → tự đóng.
- `backup.sh`: tùy chọn báo về (healthchecks.io…) qua `/etc/ketkin/backup-ping-url`; thành công / `/fail`.
  Đã thử với restic + curl giả: thành công, mã 3, backup hỏng, check hỏng, không có file.
- Dọn: gỡ `tests/` (38 script puppeteer cho giao diện v8–v12, trỏ cứng chromium Linux, không còn
  chạy — đã thử 3 cái đều lỗi) và `puppeteer-core`; README viết lại phần mở đầu, cấu trúc, kiểm thử.
  eslint: còn 12 cảnh báo cũ trong AppProto.tsx (setState trong effect, thiếu deps) — sửa cần
  kiểm thử giao diện, để sau.
- Root mới: `58108512261e3443edfa169c7e2e3db33c8ea97ef1c6d4f1607823ed307d4983` (92 file); build lại
  từ bản sao sạch ra cùng root.

## v42 (2026-12-05) — sao lưu ra ngoài server (Hetzner Storage Box)
- `server/scripts/setup-backup.sh <u123456>` (chạy một lần): cài restic, khóa SSH riêng gắn lên
  Storage Box (mật khẩu Storage Box chỉ gõ một lần, không lưu), mật khẩu restic ngẫu nhiên ở
  `/etc/ketkin/restic-password` (600), khởi tạo kho, cài `ketkin-backup.timer` (mỗi đêm `03:30 UTC,
  service có sandbox systemd), chạy bản đầu. Chạy lại an toàn. Máy mới + dữ liệu trống + kho đã có
  bản → dừng, không sao lưu bản trống, in lệnh khôi phục.
- `server/scripts/backup.sh`: `run` (sao lưu, giữ 7 ngày + 4 tuần, `check --read-data-subset=2%`,
  ghi mốc thành công), `snapshots`, `restore-test`, `restic <lệnh>`. Bỏ file `*.tmp`.
- `audit-vps.sh` thêm mục Sao lưu: timer bật, mốc thành công gần nhất (>30 giờ nhắc, >72 giờ báo
  sửa), quyền file mật khẩu.
- Két đã xóa còn trong bản sao lưu ngoài tối đa `5 tuần (ciphertext) — ghi trong server/README.md.
- Đã thử trên máy: luồng của backup.sh với restic giả (thành công / file biến mất giữa chừng /
  lỗi thật), cú pháp file cấu hình SSH.
- Chạy thật trên VPS (Storage Box BX11 ở Falkenstein, khác Helsinki của VPS): kho tạo xong, bản đầu
  lên, check không lỗi, restore-test lấy về đủ file; audit-vps 32 OK, 0 cần sửa. Snapshot tự động
  của Storage Box: mỗi ngày 05:00 UTC, giữ 7.
- Sửa: kho restic phải nằm trong thư mục nhà của Storage Box (đường dẫn tương đối), gốc / không ghi được.
- Mật khẩu restic lộ một lần trong ảnh chụp → đã thay bằng mật khẩu mới (restic key add/remove,
  khóa cũ đã gỡ). Bản kho cũ trong snapshot Storage Box hết hạn sau 7 ngày.

## v41 (2026-12-05) — canh gác tự động, kiểm tra VPS, bớt thư viện
- `.github/workflows/verify-live.yml`: mỗi 6 giờ + sau mỗi lần đẩy lên main + bấm tay.
  (1) build lại từ mã nguồn bằng `npm ci`, Node 22.12.0 → phải ra đúng `release/release-manifest.json`
  đã commit; (2) tải từng file từ https://ketkin.app → phải khớp danh sách đó. Sai thì job đỏ
  (GitHub gửi email) và mở issue "ketkin.app lệch mã băm". Action ghim theo SHA commit.
  Giới hạn: ai chiếm được tài khoản GitHub thì sửa được cả workflow — lớp độc lập vẫn là người
  dùng tự chạy `scripts/verify-release.mjs`.
- `server/scripts/audit-vps.sh`: kiểm tra VPS, chỉ đọc, không in bí mật (bản vá tự động, SSH,
  tường lửa, cổng mở, sandbox systemd, quyền file .env, TRUST_PROXY, quyền thư mục dữ liệu,
  user dịch vụ có sửa được mã không, mã server có bị sửa so với kho, access log Caddy, npm audit).
- Server: biến `HOST`, mặc định `127.0.0.1` — API chỉ nghe nội bộ, Caddy là cửa vào duy nhất
  (Caddy đã trỏ `127.0.0.1:8787`). Đã chạy test-auth trên máy: tất cả đúng; gọi qua địa chỉ LAN
  không vào được.
- Bỏ thư viện không dùng: framer-motion, @radix-ui/react-dialog, @radix-ui/react-slot,
  class-variance-authority, clsx, tailwind-merge (+ `src/lib/utils.ts`), bỏ `pnpm-lock.yaml`.
  Bản build không đổi một byte: root vẫn `507ed09a7bd4ad336a1190e0dd25acd74eb382cf993cbbe05c37ebbb1087ac5e`.

## v40 (2026-12-05) — trang giới thiệu thật
- Mở ketkin.app bằng trình duyệt lần đầu → trang giới thiệu; nút "Mở két" / "Dùng ngay trên
  trình duyệt" vào app, nút "Giới thiệu" quay lại (két đang mở không bị khóa khi qua lại).
  Mở trong Telegram, hoặc trình duyệt đã có két → vào thẳng app. Không đụng tới
  location.hash (sync.ts còn đọc initData ở đó).
- Nội dung viết theo đúng app + server đang chạy: cách hoạt động (12 từ, mật khẩu theo máy,
  mã hóa trước khi lưu, đồng bộ), server giữ gì / không giữ gì (không ID Telegram, không ghi
  IP; nói rõ server vẫn thấy IP lúc kết nối), bảng mất gì thì sao, cách tự kiểm chứng (mã
  nguồn, mã băm, góc nhìn server), giới hạn 300MB/file, 2GB/tài khoản. Có tiếng Anh.
- Logo trên thanh đầu; nút chính dùng màu chữ theo từng nền.
- Thử: nền sáng/tối, máy tính và điện thoại (375px), giả lập mở từ Telegram.
- Root mới: `507ed09a7bd4ad336a1190e0dd25acd74eb382cf993cbbe05c37ebbb1087ac5e` (92 file).

## v39 (2026-12-05) — nền tối theo màu logo
- Nền tối đổi từ đen + xanh bạc hà sang đúng bảng màu của logo: nền xanh rêu `#082c1d`,
  nút/nhấn xanh lá như thân két `#7cc45c`, chữ và viền màu kem như giấy/bản lề `#f0eac1`,
  nhấn phụ màu đồng thau. Các vệt sáng còn viết cứng màu bạc hà trong CSS giờ theo màu
  của từng nền (`--c-glow-rgb`). Nền sáng giữ nguyên. Màu khung app (manifest) `#082c1d`.
- Ảnh đại diện cho bot (@KetKinAppBot) làm từ chính icon của trang (đặt bằng /setuserpic trong BotFather).
- Rà lại toàn bộ trang (app, trang kiểm tra bản phát hành, tiêu đề, manifest): không còn
  chữ demo / thử nghiệm nào hiện cho người dùng.
- Build lại 2 lần cùng root; `verify-release` khớp.
- Root mới: `0eaefc9f6b278beda97f9fbcd1f3a51c5902075efd0c7478d7580dfa13d5adb2` (92 file).

## v38 (2026-12-05) — đổi / quên mật khẩu; bỏ phần demo
- Cài đặt → **Mật khẩu máy này**: đổi mật khẩu (nhập mật khẩu hiện tại, hoặc "Quên mật khẩu
  hiện tại? Dùng 12 từ"); máy chưa có mật khẩu thì "Đặt mật khẩu" bằng 12 từ.
- Màn mở khóa: **"Quên mật khẩu?"** → nhập 12 từ → đặt mật khẩu mới cho máy này (có thể bỏ
  qua để giữ mật khẩu cũ).
- `vaultStore.changeDevicePassword()`: két đang mở thôi chưa đủ, phải có mật khẩu hiện tại
  hoặc 12 từ; kiểm khóa mở ra đúng là khóa két đang mở rồi mới bọc lại; giữ khóa đăng nhập;
  xóa trắng khóa thô khỏi RAM sau khi dùng. `unlockWithSeed(..., {resetPassword})` cho luồng
  quên mật khẩu. Không có gì gửi lên server, máy khác giữ mật khẩu riêng.
- Bỏ trang "Demo kỹ thuật" (token bot giả, mô tả cũ không còn đúng) cùng InitDataDemo,
  VaultDemo, demoData, các khối ui/ không dùng, hàm demo trong crypto.ts; tiêu đề trang và
  các câu "bản demo" trong app đổi thành nội dung thật.
- Kiểm tra: 19/19 phép thử logic (sai mật khẩu / sai 12 từ bị từ chối, mật khẩu cũ hết tác
  dụng, két đang khóa không đổi được, khóa đăng nhập giữ nguyên, bản đồng bộ không chứa lớp
  bọc mật khẩu); thử bằng giao diện cả "Quên mật khẩu?" lẫn Cài đặt → Đổi mật khẩu (sai mật
  khẩu hiện tại bị báo lỗi, đúng thì đổi được, chỉ mật khẩu mới mở được két).
- tsc sạch; eslint không thêm lỗi mới. Build lại 2 lần cùng root; `verify-release` khớp.
- Root mới (bản chính thức, nối `https://api.ketkin.app`):
  `4ace5a66d9f097d8a44b77b7361a092cb220e7e188f3b328386edb1c7fcb79b2` (92 file).

## v37 (2026-12-05) — đưa lên hạ tầng thật: api.ketkin.app + ketkin.app
- API chạy trên VPS (Hetzner, Helsinki): Node 22 dưới systemd (user riêng, sandbox chặt,
  chỉ ghi được thư mục dữ liệu), Caddy làm HTTPS (Let's Encrypt) + HSTS, không ghi access
  log (không lưu IP người dùng), tường lửa chỉ mở 22/80/443, SSH chỉ nhận khóa.
- Kiểm từ bên ngoài: HTTPS hợp lệ; CORS chỉ nhận `https://ketkin.app`, origin khác bị từ
  chối; challenge chạy; `/api/vault` không token → 401; cổng 8787 không vào được từ ngoài.
  (Không chạy test-auth lên server thật để khỏi tạo tài khoản rác.)
- `.env.production` (công khai, được đưa vào git): `VITE_API_ORIGIN=https://api.ketkin.app`
  → `npm run build` mặc định ra đúng bản chính thức; ai build lại cũng ra cùng root.
- `deploy/_headers`: header cho Cloudflare Pages (`frame-ancestors` chỉ Telegram, nosniff,
  no-referrer, Permissions-Policy, cache). Chép vào `dist/` sau build nên không nằm trong
  danh sách mã băm. Cấu hình Pages ghi trong RELEASE.md, mục 3.
- Root mới (bản chính thức, nối `https://api.ketkin.app`):
  `6352eb639d4de3bc93a85d3b5980fa4a3550dc843b1dceb731cab4ea870dca8d` (92 file).
  Build lại 2 lần cùng root; `verify-release` khớp; CSP `connect-src 'self' https://api.ketkin.app`.
- Chưa làm: bật Cloudflare Pages + gắn domain, Mini App trong BotFather, thử trong Telegram
  thật trên điện thoại, sao lưu server.

## v36 (2026-12-05) — nối app với server: đồng bộ nhiều máy
- Bật khi build có `VITE_API_ORIGIN`; không có thì app y như cũ (chỉ lưu trên máy).
  CSP `connect-src` tự thêm đúng domain đó; giá trị sai dạng thì build dừng.
- `src/lib/sync.ts` mới:
  - đăng nhập bằng chữ ký (ketkin-auth/1), token chỉ trong RAM; chưa có tài khoản thì tạo
    bằng initData Telegram (SDK hoặc `#tgWebAppData`; bản dev cho phép initData thử);
  - đẩy: tải blob còn thiếu lên trước (dạng `KKB1`: iv + ciphertext các khối), rồi ghi két
    kèm `X-Ketkin-Base-Rev`; 409 → tải về, gộp, ghi lại;
  - kéo: sau khi mở két, khi quay lại app, mỗi 60 giây, khi có mạng lại; thử lại có giãn cách;
  - máy mới: "Tôi đã có két" + 12 từ → lấy két từ server → mở như thường;
  - file từ máy khác chỉ tải về khi mở (vẫn mã hóa, cất lại vào IndexedDB);
  - dọn blob không còn mục nào trỏ tới (cũ hơn 1 ngày, server còn giữ trong thùng rác);
  - máy từng đồng bộ mà tài khoản đã bị xóa → báo, KHÔNG tự tạo lại.
- `vaultStore.ts`:
  - chỉ mục mã hóa có thêm "dấu xóa" (`gone`, tối đa 5000) và nhãn sửa `m` cho từng
    thư mục/mục — dùng khi gộp; không lộ gì thêm (nằm trong khối mã hóa);
  - `integrateRemote()`: kiểm vaultId + giải mã với AAD(vaultId, rev); máy không có thay đổi
    chưa đẩy thì lấy nguyên bản server, có thì gộp; luôn giữ phần đầu két của máy; xóa
    ciphertext của file đã xóa ở máy khác;
  - ghi "rebase": thao tác dài (mã hóa file lớn) dựa trên bản đã cũ chỉ áp đúng phần nó đổi
    lên bản mới nhất — trước đây thao tác khác ghi xen giữa cũng bị đè mất;
  - mục mồ côi (thư mục cha bị xóa ở máy kia) ra gốc; vòng lặp thư mục bị bẻ;
  - `wrapPw`/salt mật khẩu cũ không bao giờ nằm trong bản gửi lên.
- Giao diện: nút trạng thái đồng bộ cạnh nút Cài đặt (bấm = đồng bộ ngay); Cài đặt có mục
  "Đồng bộ" (server, trạng thái, lỗi, nút đồng bộ ngay); xóa tài khoản xóa trên server trước
  (lỗi thì không xóa gì) và nói rõ trong hộp xác nhận.
- Server: `X-Ketkin-Base-Rev` bắt buộc (409 `REV_CONFLICT` / 428); khóa ghi theo tài khoản;
  `GET /api/blobs`; `ALLOWED_ORIGIN` nhận nhiều domain ngăn bằng dấu phẩy.
- Kiểm thử:
  - `server/scripts/test-auth.mjs`: 34/34 (thêm: thiếu rev gốc, rev cũ → 409, rev không
    tăng → 400, 2 lần ghi đua nhau đúng 1 lần qua, liệt kê blob tách theo tài khoản);
  - 2 "máy" (localhost:5173 và :5175) + server cục bộ:
    - A đẩy két cũ lên; B mở bằng 12 từ → lấy về, đặt mật khẩu riêng, thấy đúng nội dung;
    - A thêm ghi chú + ảnh → B tự hiện; ảnh tải về khi mở, giải mã đúng cả thumbnail;
    - A thêm "A2" + đổi tên, B thêm "B2" + xóa thư mục cùng lúc → cả 2 máy cùng 5 mục,
      thư mục đã xóa không sống lại;
    - B3 về giữa lúc A đang mã hóa file 12MB → A giữ cả hai; B mở file 12MB đúng từng byte;
    - sửa 1 ký tự chỉ mục trên đĩa server → báo lỗi toàn vẹn, không gộp, không ghi đè;
    - A xóa tài khoản → server trống hẳn; B báo "tài khoản đã bị xóa", không tạo lại;
    - máy mới nhập 12 từ sai checksum / không có két trên server → báo đúng lỗi;
  - trên đĩa server chỉ có phần đầu + chỉ mục mã hóa + blob `KKB1`, không tên/chữ rõ nào.
- Kiểm tra: tsc sạch, eslint không thêm lỗi, build mặc định ra root mới, `verify-release`
  khớp, giấy phép OK. Build có `VITE_API_ORIGIN` → CSP `connect-src 'self' <api>`.
- Root mới (build không nối server): `4bac80e7…eb71` (92 file).
- Chưa làm: VPS + HTTPS + domain, thử trong Telegram thật.

## v35 (2026-12-05) — dịch đầy đủ tiếng Anh
- Quét bằng TypeScript AST mọi chuỗi có dấu tiếng Việt không nằm trong `t()`: 170 chỗ.
  Đã dịch hết phần người dùng thấy; còn lại là bản tiếng Việt đã có bản tiếng Anh song
  song (nhãn sắp xếp, dữ liệu mẫu demo) hoặc nhãn nút "Chuyển sang tiếng Việt".
- `src/lib/i18n.ts` mới: `tr(vi, en)` cho phần ngoài React (lib/*.ts, hàm ngoài
  component); `App.tsx` gọi `setLibLang(lang)` mỗi lần render.
- Đã dịch:
  - màn két: hàng chờ, ô soạn ghi chú / tài khoản, tiêu đề nút, "(file rỗng)", xem trước
    file mới, ghi chú khi thay file;
  - hộp thoại chuyển thư mục, chuyển nhiều mục, rời trang khi đang gõ dở;
  - file `.txt` khi xuất ghi chú (tiêu đề, nhãn, tên file, định dạng ngày);
  - bảng "góc nhìn server" và trang JSON của nó; nhân tiện sửa cho đúng với thực tế
    (cây thư mục đã nằm trong chỉ mục mã hóa, file có khóa riêng, có khóa công khai
    đăng nhập) thay vì mô tả cũ;
  - mọi thông báo lỗi trong `vaultStore.ts`, `crypto.ts`, `draftStore.ts`.
- Kiểm tra trong trình duyệt ở chế độ English: màn mở két, két, ô soạn, hàng chờ, gửi,
  chuyển thư mục, chọn nhiều + chuyển, Cài đặt, bảng server, Demo kỹ thuật — không còn
  chữ tiếng Việt (trừ tên người trong initData mẫu). Chuyển lại tiếng Việt vẫn đúng.
- Root mới: `3224b90b…fc36` (92 file), `verify-release` khớp hoàn toàn.

## v34 (2026-12-05) — vá lỗ hổng trong công cụ build (npm audit fix)
- `npm audit fix` (không `--force`): 6 lỗ hổng (2 trung bình, 4 cao) trong công cụ build
  (`browserslist`, `brace-expansion`, `@babel/core`…) → 0. Chỉ đổi `package-lock.json`,
  không đổi khoảng phiên bản trong `package.json`. Nay dùng vite 8.4.1, react 19.2.6.
- Server: `npm audit` 0 lỗ hổng, không phải sửa.
- Kiểm tra: build sạch, build 2 lần ra cùng root, `verify-release` khớp 92/92, giấy phép
  vẫn đều tương thích AGPL, eslint không thêm lỗi mới, app chạy lại mở két và hiện đúng
  mã tài khoản, không lỗi console.
- Root mới: `b3e3d00f…fb6f` (92 file).

## v33 (2026-12-05) — đăng nhập bằng cặp khóa sinh từ 12 từ (ketkin-auth/1)
- Tài khoản server = khóa công khai Ed25519 sinh từ 12 từ; `accountId` = SHA-256 của nó.
  Dẫn khóa: BIP39 seed → HKDF-SHA256 ("ketkin", "ketkin/auth-ed25519/v1") → Ed25519.
  Tách hẳn khỏi khóa mở két (Argon2id + salt riêng). Thư viện mới: `@noble/curves` 1.9.7 (MIT).
- App (`src/lib/identity.ts`, `vaultStore.ts`):
  - mở két bằng 12 từ / tạo két → có khóa đăng nhập trong RAM, xóa trắng khi khóa két;
  - khóa đăng nhập được bọc bằng DEK và cất trong DeviceTrust của máy (`authWrap`, không
    đồng bộ), nên mở bằng mật khẩu vẫn ký được; máy cũ chưa có thì mở bằng 12 từ một lần;
  - `accountInfo()`, `signAuth()`; màn Cài đặt hiện "Mã tài khoản" (16 ký tự đầu);
  - trang "góc nhìn server" hiện `account_id`.
- Server:
  - `/api/auth/challenge`, `/register` (kèm initData — chỉ chống tài khoản rác, tối đa 3
    tài khoản/người Telegram/ngày, đếm trong RAM bằng HMAC, KHÔNG lưu ID Telegram),
    `/login`; bỏ `/api/auth/telegram`;
  - nonce 1 lần, 120 giây, gắn mục đích (login/register/delete); chuỗi ký có `audience`
    (`API_ORIGIN`) chống chuyển tiếp chữ ký sang server khác;
  - két, sao lưu, file lưu theo `accountId`; token của tài khoản đã xóa hết dùng ngay;
  - xóa két cần chữ ký "delete" mới (`X-Ketkin-Proof`) thay cho initData mới; xóa luôn tài khoản.
- Kiểm thử:
  - `server/scripts/test-auth.mjs`: 28/28 bước đúng (nonce dùng lại, sai mục đích, sai
    audience, khóa khác, initData giả, giới hạn đăng ký, tách dữ liệu theo tài khoản, xóa,
    không có ID Telegram trên đĩa);
  - app trên trình duyệt ký → server thật chấp nhận (đăng ký + đăng nhập);
  - khóa dẫn bằng `node:crypto` thuần (không noble) khớp từng byte với app, kể cả 12 từ
    gõ lệch hoa/thường, thừa dấu cách; ví dụ `abandon ×11 about` → `a0e7ad38…5351`;
  - két mới, két cũ (mở bằng 12 từ rồi bằng mật khẩu) đều ra đúng một mã tài khoản.
- Chưa làm: app chưa gọi server (bước "nối server" tiếp theo).
- Root mới: `daea34b5…604e` (92 file).

## v32 (2026-12-05) — bỏ giới hạn 3 dòng, bỏ copy 12 từ, màn Cài đặt
- Danh sách hiện hết thư mục và mục, không còn nút "+N mục" và không cuộn lồng bên
  trong. Giới hạn 3 dòng cũ để giữ nút "Tải file lên" ở gần; nay thanh nút dưới đã dính
  nên không cần. Bỏ luôn CSS `.vault-more`, `.vault-list-scroll` và state liên quan.
- Màn 12 từ: bỏ nút "Copy 12 từ". Clipboard có thể bị app khác, trình quản lý clipboard
  hoặc đồng bộ clipboard giữa các máy lưu lại; 12 từ chỉ nên chép tay ra giấy.
- Màn Cài đặt mới (nút bánh răng cạnh "Tự khóa" trên màn két):
  - Tự khóa: chọn 2 / 5 / 10 phút / Tắt;
  - Vùng nguy hiểm: "Xóa tài khoản" (chuyển khỏi màn két chính, vẫn hỏi mật khẩu).
  - Esc hoặc "Về két" để quay lại; tự khóa vẫn chạy khi đang ở màn này.
- eslint: còn 8 lỗi `set-state-in-effect` có sẵn (bớt 1 vì bỏ đoạn đo chiều cao danh sách).
- Kiểm thử ở 375px, sáng/tối: tạo két mới (không còn nút copy), 3 thư mục + 2 ghi chú
  hiện đủ, mở Cài đặt, đổi tự khóa → nhãn "Tự khóa 10′" cập nhật, hộp xác nhận xóa
  hiện đúng (đã bấm Hủy); không tràn ngang, không lỗi console.
- Root mới: `a4b47871…4d19` (92 file), `verify-release --dir dist` khớp hoàn toàn.

## v31 (2026-12-05) — hoàn thiện giao diện (rà soát màn hình điện thoại 375px, sáng/tối)
- Sửa tràn ngang: tên dài (thư mục/file) làm cả app rộng 549px trên màn 375px →
  lưới ngoài dùng `grid-cols-1` (= `minmax(0,1fr)`), khung điện thoại `min-w-0`.
- Thanh công cụ dính (tìm kiếm/Chọn/Xuất…): `-top-4` để không che dòng đầu; `z-20`
  để thanh nút dưới (`z-10`) không đè lên khi cuộn.
- Thanh trên cùng không còn xuống dòng ("KETKI/N", "V/I"): nhãn ngắn trên điện thoại.
- Ô mật khẩu khi tạo két / mở trên thiết bị mới: chữ gợi ý ngắn "Mật khẩu mới",
  thêm danh sách điều kiện cập nhật trực tiếp (8 ký tự, hoa + thường, ký tự đặc biệt).
- Danh sách: hiện loại file gọn (PDF, PNG…) thay vì MIME thô; đếm "3 thư mục · 5 mục";
  nút mở rộng ghi rõ "+N mục".
- Hàng chờ gửi: tiêu đề có bản dịch, không xuống dòng.
- Thêm tài khoản/mật khẩu: ô mật khẩu ẩn khi gõ (có nút mắt), không cho trình quản lý
  mật khẩu tự điền; con trỏ tự vào ô Tiêu đề.
- Kiểm thử: không tràn ngang ở 375px, sáng/tối, danh sách/lưới, mở chi tiết mục,
  gửi hàng chờ; không lỗi console.
- Root mới: `0da1c17f…76d2` (92 file), `verify-release --dir dist` khớp hoàn toàn.

## v30 (2026-12-04) — kho mã công khai trên GitHub, link mã nguồn trong app
- Kho mã: `https://github.com/ketkin-dev/ketkin` (bí danh `ketkin-dev`, email ẩn
  `…@users.noreply.github.com`). Chọn GitHub thay Codeberg.
- `src/lib/project.ts`: `SOURCE_URL`, `LICENSE_NAME`.
- Link "Mã nguồn mở (AGPL-3.0) — ai cũng kiểm tra được" (AGPL §13):
  - ngay dưới nút "Xem góc nhìn server", hiện ở mọi màn kể cả màn mở két;
  - "Mã nguồn (AGPL-3.0)" ở chân trang phần Demo kỹ thuật.
- RELEASE.md: ví dụ địa chỉ manifest trỏ tới kho GitHub; gợi ý thêm bản sao ở nơi khác.
- Root mới: `bef23d83…b6bd` (92 file).
- Kiểm thử trên bản build (4173):
  - link hiện ở màn mở két, mở tab mới, có `noopener noreferrer`;
  - không tràn ngang ở 562px, không lỗi CSP/SRI;
  - CLI `--url` khớp hoàn toàn.
- Lưu ý: eslint báo 9 lỗi `react-hooks/set-state-in-effect` có sẵn trong `AppProto.tsx`
  (không thuộc thay đổi này; tsc và build vẫn sạch).

## v29 (2026-12-04) — chuẩn bị mã nguồn mở (hướng F-Droid)
Quyết định: phát hành Android qua F-Droid + APK tự ký; giấy phép **AGPL-3.0-only** cho cả
app và server.
1. `package.json` (đổi tên `premium-template` → `ketkin`), `server/package.json` và hai
   `package-lock.json`: thêm `"license": "AGPL-3.0-only"`.
2. `scripts/check-licenses.mjs` (`npm run check:licenses`): rà giấy phép mọi gói trong
   lockfile, không cần mạng, thoát 1 nếu có gói ngoài danh sách tự do tương thích AGPL.
   Kết quả: app 329 gói (MIT 258, Apache-2.0 23, ISC 20, MPL-2.0 12, BSD 9, OFL-1.1 3…),
   server 71 gói — tất cả đều được.
3. `.gitignore`: thêm `dist/`, `.env*` (giữ `.env.example`), `server/data/`, file khóa
   (`*.pem *.key *.jks *.keystore`). `release/` được commit.
4. README: mục Giấy phép, Phát hành và kiểm tra; cấu trúc thư mục mới.
- Build lại: root không đổi (`664ec8c8…c6f6`) — đổi tên gói không ảnh hưởng bản build.
5. `LICENSE` và `server/LICENSE`: toàn văn AGPL-3.0 tải từ gnu.org (34.523 byte, SHA-256
   `0d96a4ff…abcb0`).
6. Git: cài Git for Windows 2.56.1 (bộ cài khớp SHA-256 công bố trên trang phát hành,
   chữ ký Authenticode hợp lệ); khởi tạo kho git nhánh `main`, commit đầu tiên.
- Chưa có:
  - kho mã công khai (GitHub/Codeberg — cần tài khoản của bạn);
  - link "Mã nguồn" trong app (AGPL §13 — thêm khi có địa chỉ kho).
- Để ý cho F-Droid sau này:
  - ~~hai lockfile~~ — đã bỏ `pnpm-lock.yaml` ở v41, chỉ còn `package-lock.json`;
  - công cụ build có file nhị phân dựng sẵn (rolldown, lightningcss…) — trình quét của
    F-Droid có thể bắt, cần xử lý ở bước đóng gói Android.

## v28 (2026-12-04) — mã băm mỗi bản build, công cụ kiểm tra độc lập (chống bị ép phát hành bản sửa)
Mục tiêu: nhà phát triển có bị ép phát hành bản JS sửa đổi thì cũng không làm lén được.
Chi tiết, header host, quy trình công bố và giới hạn: `RELEASE.md`.
1. **Plugin `ketkin-release-manifest`** (`vite.config.ts`, chạy sau mỗi `npm run build`):
   - gắn SRI `integrity="sha384-…"` cho JS/CSS trong `dist/index.html` → trình duyệt từ
     chối chạy JS/CSS bị sửa, chỉ cần index.html đúng là cả app đúng;
   - băm SHA-256 từng file `dist/` → `release/SHA256SUMS` (định dạng `sha256sum -c`) +
     `release/release-manifest.json`; `root = sha256(SHA256SUMS)` in ra cuối lệnh build;
   - không có thời gian/đường dẫn trong phần được băm; `KETKIN_VERSION`, `KETKIN_COMMIT`
     tùy chọn. Manifest để ngoài `dist/` (không được đến từ chính máy chủ bị kiểm tra).
2. **`scripts/verify-release.mjs`** (`npm run verify:release`): Node ≥ 20, không thư viện.
   `--url` (app đang chạy) hoặc `--dir` (bản tự build lại, báo cả file thừa), `--root`
   (giá trị công bố độc lập). Tự tính lại root, không tin trường root có sẵn. Thoát 0/1.
3. **`verify/index.html`**: trang kiểm tra một file, không nạp gì từ ngoài (CSP
   `default-src 'none'`); cùng 2 chế độ. Không nằm trong bản build — đặt ở host khác/lưu về máy.
4. Ghi chú: CSP comment + `server/README.md` — Telegram SDK nên chép bản cố định vào
   `public/` thay vì nạp từ telegram.org; không để server Express phát luôn frontend.
- Kiểm thử: build 3 lần + 1 lần ở thư mục khác → cùng root `664ec8c8…c6f6` (92 file).
  CLI `--dir`/`--url` với preview 4173 → khớp. Sửa 36 byte cuối JS + thêm file lạ → CLI
  báo SAI cả hai (thoát 1); trang kiểm tra báo SAI; **trình duyệt chặn JS bị sửa (SRI),
  app không chạy**. Manifest bị sửa 1 mã băm → root tự tính lệch → SAI. Manifest có BOM
  vẫn đọc được. Chế độ thư mục của trang (giả lập chọn thư mục): sạch → 92/92; index.html
  chèn script lạ + thêm sw.js → 2 chỗ SAI. Dựng lại bản sạch → app chạy bình thường. tsc,
  eslint sạch.
- Chưa có: kho mã công khai/tag có chữ ký/cosign (cần tài khoản của bạn); tiện ích trình
  duyệt hoặc app native để kiểm tra tự động trên máy từng người dùng; chưa thử nút chọn thư
  mục thật bằng tay (chỉ giả lập).

## v27 (2026-12-04) — đổi tên, kiểm tra 12 từ, cảnh báo không khôi phục
1. **Đổi tên** thư mục / file / ghi chú / tài khoản (`InlineName` trong AppProto):
   bút chì ✏️ cạnh tên → ô nhập tại chỗ; Enter lưu, Esc hủy, bấm ra ngoài là lưu.
   Chỗ có bút chì: phần xổ ra của mục, màn chi tiết, dòng thư mục (dạng danh sách),
   tên thư mục đang đứng trên đường dẫn. File: chỉ bôi đen phần tên, giữ đuôi.
   Cảnh báo (Enter lần nữa mới lưu): đổi đuôi file, trùng tên trong cùng thư mục
   (không phân biệt hoa/thường). Tên rỗng → không cho lưu.
   - `vaultStore.renameItem / renameFolder`: chỉ mã hóa lại đúng trường tên (AES-GCM
     + AAD gắn id mục/thư mục), rồi chỉ mục két mã hóa lại với rev mới. Nội dung file
     không bị giải mã/mã hóa lại. `cleanName`: NFC, bỏ ký tự điều khiển, gộp khoảng
     trắng, tối đa 120 ký tự. "Tạo lúc" giữ nguyên, ghi "Cập nhật" (cả thư mục).
   - Tải file về: mọi đường tải đều qua `safeName` (bỏ `\ / : * ? " < > |`, ký tự
     điều khiển, dấu chấm/cách cuối, tên dành riêng CON/PRN/…) — trước đây nút tải ở
     màn chi tiết dùng thẳng tên trong két.
2. **Kiểm tra 12 từ lúc tạo két**: tích "đã chép" → 12 từ bị ẩn, phải gõ đúng 3 từ ở
   vị trí ngẫu nhiên (crypto.getRandomValues) mới tạo két; sai thì báo đúng số thứ tự
   từ sai, có nút quay lại xem. Bỏ qua khác biệt hoa/thường và khoảng trắng thừa.
3. **Cảnh báo không khôi phục**: màn đặt mật khẩu ("Không có nút quên mật khẩu…") và
   hộp đỏ ở màn 12 từ (không ai khôi phục được két — kể cả nhà phát triển, kể cả khi
   có yêu cầu của cơ quan nào; mất 12 từ và không còn máy nào mở bằng mật khẩu = mất
   vĩnh viễn).
- Kiểm thử trên trình duyệt: đổi tên file (bôi đen "big", giữ ".bin") → trên đĩa
  không còn tên cũ/mới dạng rõ, tiêu đề có AAD, rev tăng, file 3MB vẫn giải mã đúng
  với tên mới; đổi đuôi → cảnh báo; để trống → chặn; Esc → giữ tên cũ; trùng tên
  ("SMALL.bin" với "small.bin") → cảnh báo; đổi tên thư mục từ dòng và có bút chì trên
  đường dẫn. Tạo két ở bản build (4173): 12 từ ẩn khi hỏi lại, sai từ số 8 → không
  tạo két, sửa (" Flush ") → tạo két schema 5, không lỗi console/CSP mới. tsc + build sạch.
- Chưa có: đổi tên ở dạng lưới (vào thư mục / mở mục để đổi), sửa nội dung ghi chú /
  tài khoản đã lưu.

## v26 (2026-12-04) — giờ tạo thư mục/mục, tự khóa
1. **Giờ tạo hiện ngay trong danh sách**: dòng phụ của thư mục, file, ghi chú, tài
   khoản có thêm `🕘 giờ:phút ngày/tháng` (khác năm nay thì thêm năm 2 số); dạng lưới
   hiện dưới tên icon. Rê chuột → tooltip như Windows: tên + "Tạo lúc" đầy đủ (+ "Cập
   nhật" nếu file đã thay). Dòng phụ dùng lưới `minmax(0,max-content) auto`: màn hẹp
   thì cắt chữ "…", giờ luôn còn nguyên, không đẩy khung két tràn ngang (đã đo 375px).
2. **Tự khóa**: mặc định 5 phút khi người dùng chưa chỉnh nút "Tự khóa"; giá trị lưu
   lạ (không phải 2/5/10/tắt) → về 5. Bộ đếm chạy ở mọi lúc két đang mở (thêm màn đặt
   mật khẩu máy mới và hộp hỏi rollback — trước đây 2 chỗ này không tự khóa). Thông
   báo "Đã tự khóa…" không còn bị "Đã khóa" ghi đè, và màn mở két giữ dòng nhắc "Két
   đã tự khóa lúc … vì 5 phút không thao tác" tới khi mở lại.
- Kiểm thử trên trình duyệt: danh sách/lưới ở 375px và màn rộng; mặc định 5′ khi
  chưa có cài đặt, "3" → 5′; đẩy đồng hồ trang +6 phút → két tự khóa, có thông báo và
  dòng nhắc. `tsc -b` + build sạch.

## v25 (2026-12-04) — clipboard tự xóa, giấu metadata, chống rollback
1. **Clipboard tự xóa** (`copySecret` trong AppProto): seed / tên đăng nhập / mật khẩu
   copy ra bị ghi đè bằng chuỗi rỗng sau 30 giây, và ngay khi khóa két. Trình duyệt chỉ
   cho ghi clipboard khi trang có focus — lỡ hẹn thì xóa ở lần focus / chạm / gõ phím kế
   tiếp. Chỉ so nội dung trước khi xóa nếu quyền đọc clipboard ĐÃ được cấp (không bật
   hộp hỏi quyền); không thì xóa luôn.
2. **Chỉ mục két mã hóa nguyên khối** (schema 5): cây thư mục, loại mục, thư mục cha,
   thời gian, kích thước thật, id blob, thumbnail… nằm hết trong 1 khối `index`
   (AES-GCM bằng DEK, AAD = vaultId + rev). Ngoài khối chỉ còn phần đầu để mở két.
   Két khóa thì `loadVault()` trả folders/items rỗng; `openIndex()` giải mã sau khi mở.
   Két cũ (chỉ mục dạng rõ) tự mã hóa nguyên khối ở lần mở đầu tiên.
3. **Đệm kích thước (Padmé, tối thiểu 4KB)** cho file, thumbnail và chỉ mục — server chỉ
   thấy kích thước đã làm tròn (tốn thêm tối đa ~12%; vd 5000B → 5120B, 3.0MB → 3.06MB).
   Kích thước thật nằm trong metadata mã hóa, lúc giải mã cắt phần đệm. Nháp (chỉ ở máy)
   không đệm. **Id blob ngẫu nhiên** (`b` + 32 hex) thay cho `<idMục>.v<n>` / `<blob>.t`
   — server không còn suy ra được file nào thay bao nhiêu lần, mục nào có thumbnail.
4. **Chống rollback**: mỗi lần ghi, `rev` tăng và nằm trong AAD của chỉ mục; máy lưu
   mốc rev cao nhất từng thấy (`ketkin.rev.<vaultId>`, không đồng bộ). Mở két ra bản
   cũ hơn mốc (kể cả bị hạ về định dạng dạng rõ) → cảnh báo trên màn mở két, người dùng
   chọn "Khóa lại" hoặc "Vẫn mở bản này" (ghi lại với rev mới). Sửa rev / sửa ciphertext
   / chuyển chỉ mục sang vaultId khác → báo dữ liệu bị sửa, không mở. Chỉ mục nay phủ cả
   việc **xóa/thêm mục** (AAD từng trường ở v23 không phát hiện được).
- Kiểm thử trên trình duyệt (dev): két mới — đĩa không còn id/loại/tên trường/id blob
  nào, chỉ mục đệm 4KB, file 5000B & 3MB lưu đã đệm và giải mã đúng từng byte, ảnh thật
  → thumbnail 2014B lưu 4096B, giải mã ra đúng 160×120; khóa → chỉ mục rỗng, mở lại đủ
  4 mục. Rollback (trả bản cũ) → chặn, chấp nhận → rev mới, lần sau không báo; sửa rev,
  lật 1 ký tự ciphertext, chuyển sang vaultId khác → đều bị từ chối; gỡ cờ AAD → vẫn kiểm
  bằng AAD; hạ về dạng rõ khi máy đã thấy v5 → cảnh báo; két dạng rõ thật trên máy chưa
  thấy v5 → tự chuyển, giữ đủ dữ liệu. Qua giao diện: hộp cảnh báo rollback hiện và "Vẫn
  mở" vào được két; copy → xóa đúng 30s (trang không focus thì xóa ở cú chạm kế tiếp);
  khóa két → xóa ngay. `tsc -b` + build sạch.
- Server vẫn còn thấy: vaultId + phần đầu mở két, thời điểm tạo két, số lần ghi (rev),
  số blob + kích thước đã làm tròn, thời điểm tải lên. Mốc rev nằm ở máy: máy mới / xóa
  dữ liệu trình duyệt thì chưa có mốc để so (lần mở đầu tiên tin bản server đưa).
- Sửa luôn cấu hình chạy thử trên máy: chạy Vite từ trong thư mục dự án (trước đây chạy từ
  thư mục cha nên Tailwind không quét thấy `src/` → trang dev mất hết style).

## v24 (2026-12-04) — server chống xóa/ghi đè bằng token + CSP + font tự host
1. **Xóa két cần initData mới**: `DELETE /api/vault` bắt header `X-Telegram-Init-Data`
   ký ≤ 10 phút và đúng user của token (thiếu/cũ → 401 `FRESH_INIT_DATA_REQUIRED`,
   khác user → 403). Lộ token 24h không còn đủ để xóa két. CORS cho phép header mới.
2. **Sao lưu két**: mỗi PUT chép bản đang có sang `data/vault-backups/<id>/`, tối đa
   1 bản/giờ, giữ 48 bản (cấu hình được). Hướng dẫn khôi phục trong `server/README.md`.
3. **Blob bất biến + thùng rác**: PUT blobId đã có → 409 (ghi bằng `link`, không có
   khe chạy đua); DELETE blob chuyển vào `.trash`, tự dọn sau 3 ngày (dọn lúc khởi động
   + mỗi giờ), trash tính vào quota; blobId bắt đầu bằng `.` bị từ chối.
4. `INIT_DATA_MAX_AGE_SECONDS` giảm xuống 3600 (1h); tắt header `x-powered-by`.
5. **Frontend — CSP**: bản build tự chèn thẻ meta CSP (`script/style/font/connect
   'self'`, ảnh/media thêm `data:`/`blob:`, `object-src 'none'`, `base-uri 'none'`,
   `form-action 'none'`). Chỉ áp cho build (dev của Vite cần script nội tuyến).
   `frame-ancestors` phải đặt bằng header ở chỗ host — mẫu trong `server/README.md`.
6. **Font tự host** (@fontsource) thay Google Fonts; font luôn là file riêng để giữ
   `font-src 'self'`; thêm `referrer: no-referrer`. Trang không còn gọi host bên ngoài.
- Kiểm thử: `tsc -b` + build sạch. Server e2e bằng node (initData tự ký): 24/24 đạt —
  initData 2h bị từ chối, backup giãn theo thời gian & giới hạn số bản, ghi đè blob →
  409 nội dung giữ nguyên, blob xóa nằm trong trash, xóa két: chỉ token → 401, initData
  20 phút → 401, user khác → 403, initData mới → 200 và xóa sạch két/backup/blob;
  `sweepTrash` xóa mục 4 ngày, giữ mục 1 giờ. Bản build chạy `vite preview`: tạo két,
  tải ảnh, thumbnail, xem trước, demo kỹ thuật — 0 vi phạm CSP; chèn thử `<script>`,
  `<style>` nội tuyến và ảnh ngoài đều bị chặn.
- `npm audit`: 6 cảnh báo ở postcss (công cụ build, không vào bản phát hành); server 0.
- **Còn lại**: clipboard không tự xóa; server vẫn thấy metadata (loại mục, kích thước,
  thời gian, cây thư mục); chưa chống rollback (cần manifest có MAC/số phiên bản);
  về lâu dài có thể thay initData-mới bằng "bằng chứng" dẫn từ khóa két cho thao tác
  ghi/xóa.

## v23 (2026-12-04) — vá bảo mật sau đợt rà soát toàn bộ cấu trúc
1. **Nháp chưa gửi giờ được mã hóa** (trước đó nằm dạng rõ trong IndexedDB, kể cả
   mật khẩu của mục "tài khoản" và nguyên file — và khóa két không xóa). Hàng chờ
   mã hóa thành 1 khối, file nháp mã hóa theo khối 2MB, đều bằng DEK + AAD
   (`vaultStore.sealDraftJson/sealDraftBlob`). Nháp cũ dạng rõ (v1) được đọc 1 lần
   lúc mở két rồi ghi đè ngay bằng bản mã hóa (v2). Lưu ý: IndexedDB ghi đè không
   đảm bảo xóa vật lý khỏi đĩa ngay — bản cũ có thể còn sót đến khi trình duyệt
   dọn (compaction).
2. **Khóa két xóa sạch dữ liệu đã giải mã khỏi state**: tên thư mục, hàng chờ, nội
   dung file đang xem (ảnh data URL, text), xem trước file thay thế, ô soạn ghi
   chú/tài khoản dở, hộp nhập mật khẩu xác nhận. Trước khi bỏ DEK thì ghi nốt nháp
   (đã mã hóa) để không mất thay đổi trong 400ms cuối; có chặn chạy chồng khi tự khóa.
3. **AAD cho AES-GCM** — mọi ciphertext gắn với đúng chỗ của nó:
   tên/ghi chú thư mục ↔ id thư mục; tiêu đề/nội dung ↔ id + loại mục; khóa file ↔
   (id mục, blobId); mỗi khối file ↔ (blobId, thứ tự, tổng số khối); thumbnail ↔
   blobId. Tráo tiêu đề giữa 2 mục, đảo/cắt khối, gỡ cờ AAD để ép đọc kiểu cũ → đều
   bị từ chối. Thêm kiểm **số khối** so với metadata đã mã hóa (bắt được file bị
   cắt cụt, kể cả file cũ chưa có AAD).
   - Tương thích ngược: cờ `a: 1` trên `Cipher`, `aad: 1` trên khối lưu trữ. Mỗi lần
     mở két, `upgradeToAad()` mã hóa lại phần metadata nhỏ còn ở dạng cũ. Nội dung
     file lớn KHÔNG mã hóa lại (tốn thời gian) — file cũ vẫn được kiểm số khối nhưng
     chưa chống đảo thứ tự khối; file tải lên/thay mới từ giờ có AAD đầy đủ.
   - Giới hạn còn lại: AAD không chống được *rollback/xóa* (server trả bản két cũ
     hơn, hoặc bỏ bớt mục) — cần thêm manifest có MAC, để làm khi nối server.
4. **Chuẩn hóa mật khẩu Unicode (NFC)**: cùng chữ có dấu, bàn phím khác nhau gõ ra
   NFC/NFD khác byte → trước đây có thể báo sai mật khẩu. Giờ luôn dẫn khóa từ NFC;
   két cũ dẫn từ dạng khác vẫn mở được (thử NFC → NFD → dạng thô), mở xong tự bọc
   lại bằng NFC.
5. **Server — rate-limit**: trước tính theo IP + đường dẫn đầy đủ nên mỗi blobId 1
   bộ đếm riêng (lách được). Giờ tính theo `telegramId` (chưa đăng nhập thì IP) +
   method + route mẫu (`/:blobId`).
6. Phụ: sửa lỗi `replaceFile` bọc *khóa rỗng* cho bản cũ của file chưa có khóa
   riêng (bản dự phòng không mở lại được) — `upgradeToAad` tự dọn chỗ hỏng cũ;
   khóa file import ở chế độ non-extractable.
- Kiểm thử: `tsc -b` + build sạch; test trên trình duyệt: (a) két mới — mọi trường
  có AAD, file 5MB/3 khối giải mã đúng từng byte, 5 kiểu phá (tráo tiêu đề ×2, gỡ
  cờ, cắt khối, đảo khối, hạ cấp khối) đều bị từ chối; (b) két dựng theo định dạng
  cũ (không AAD, mật khẩu NFD, wrapPw nằm trong record, lỗi khóa rỗng) — mở bằng
  NFC được, dời wrapPw sang DeviceTrust, nâng 10 trường lên AAD, lần 2 không đổi gì,
  file cũ bị cắt khối bị bắt, NFD/NFC đều mở, sai 1 ký tự bị từ chối, seed vẫn mở;
  (c) qua giao diện: nháp v1 dạng rõ → mở két → đĩa chỉ còn bản mã hóa, không còn
  chuỗi rõ nào; khóa → trang không còn dữ liệu giải mã, nháp vẫn còn (mã hóa); mở
  lại → 3 nháp hiện lại; gửi lên → vào két có AAD, kho nháp rỗng. Rate-limit test
  bằng node: 45 blobId khác nhau → chặn đúng 5.
- **Còn lại từ đợt rà soát** (chưa làm): token phiên 24h đủ để xóa/ghi đè két trên
  server (nên bắt initData mới khi xóa + giữ bản sao lưu + giảm
  INIT_DATA_MAX_AGE); chưa có Content-Security-Policy và đang tải Google Fonts;
  clipboard không tự xóa; server vẫn thấy loại mục / kích thước / thời gian / cây
  thư mục.

## v22 (2026-12-04) — nội dung mẫu trong "Demo kỹ thuật" tự đổi theo ngôn ngữ
Khách gửi ảnh khoanh vùng ô "Nội dung cần giấu" trong Demo kỹ thuật (panel
"Máy của mày") — ô này luôn hiện sẵn một đoạn mẫu *"Mật khẩu ngân hàng — đừng
để ai thấy dòng này..."* cố định tiếng Việt, dù đang ở chế độ EN — nhìn lạc
quẻ giữa một UI đang hiển thị tiếng Anh.
1. **`demoData.ts`**: tách `DEFAULT_NOTE` cũ thành `DEFAULT_NOTE_VI` /
   `DEFAULT_NOTE_EN` (nội dung dịch tương đương), và thêm `FOLDER_LABELS_VI` /
   `FOLDER_LABELS_EN` cho 3 tên thư mục demo ở panel "Server nhận được gì"
   (cùng mắc lỗi tương tự — tên thư mục "Mật khẩu ngân hàng" cũng cố định VI).
2. **`crypto.ts`**: `createVault()` nhận thêm tham số `folderLabels` (mặc
   định vẫn là bộ VI cũ, không phá vỡ hành vi nếu có chỗ gọi khác không
   truyền).
3. **`VaultDemo.tsx`**: ô "Nội dung cần giấu" giờ khởi tạo đúng theo ngôn ngữ
   đang chọn, và **tự đổi nội dung mẫu khi bấm chuyển EN/VI** — nhưng chỉ khi
   khách *chưa gõ sửa gì* (so sánh nội dung hiện tại với mẫu mặc định của
   ngôn ngữ trước đó; nếu khác, tức khách đã tự gõ, giữ nguyên, không ghi đè).
   Khi bấm "Khóa & gửi lên server" cũng truyền đúng bộ tên thư mục theo ngôn
   ngữ hiện tại.
- Giữ nguyên bố cục/thiết kế trang (không làm lại toàn bộ) vì vấn đề chỉ nằm
  ở nội dung mẫu cố định ngôn ngữ, không phải cấu trúc hiển thị.
- Đã `tsc -b` + `npm run build` sạch lỗi; test tay trên trình duyệt: mẫu VI
  hiện đúng đoạn "Mật khẩu ngân hàng..."; đổi EN → tự đổi thành "Bank
  password — don't let anyone see this line..."; khóa & gửi lên server ở chế
  độ EN → tên thư mục hiện "Client A / Bank password / ID documents" thay vì
  tiếng Việt; gõ sửa nội dung rồi đổi ngôn ngữ qua lại → nội dung đã gõ được
  giữ nguyên, không bị ghi đè.

## v21 (2026-12-04) — thêm tagline welcome, hiện thời gian tạo/cập nhật mục
1. **Thêm tagline "KetKin — Privacy Vault"** ở màn chào đầu tiên (welcome),
   dưới icon ổ khóa, trên tiêu đề "Két kín của bạn" — VI = "KetKin — Két riêng
   tư". Không lặp lại ở các màn khác.
2. **Hiện rõ thời gian tạo (và cập nhật nếu có) cho từng mục**, giống tooltip
   "Date created" của Windows Explorer trong ảnh khách gửi, nhưng làm theo
   kiểu phù hợp cảm ứng/di động: hiện ngay dưới tên mục, có nhãn rõ ràng
   ("Tạo: ..." / "Created: ...", và "Cập nhật: ..." / "Updated: ..." nếu file
   đã từng bị thay) thay vì chỉ một dòng ngày giờ không nhãn như trước — áp
   dụng ở cả màn chi tiết đầy đủ và panel xem nhanh (quick-peek) trong danh
   sách. Định dạng ngày giờ đổi theo ngôn ngữ đang chọn (trước đó luôn cố định
   `vi-VN` dù đang ở chế độ EN). Không đụng tới thư mục (thư mục chỉ có đếm số
   mục bên trong ở đầu màn, không có màn chi tiết riêng).
- Đã `npx tsc -b` + `npm run build` sạch lỗi; test tay: tạo ghi chú mới → mở
  chi tiết thấy "Tạo: ..." đúng giờ, đổi EN → hiện "Created: 12/4/2026,
  7:43:19 PM" đúng định dạng Mỹ; mở panel xem nhanh ở chế độ danh sách cũng
  thấy đúng dòng "Created: ...".

## v20 (2026-12-04) — dịch đầy đủ trang Demo kỹ thuật, sửa icon khóa, gọn màn mở két
Theo 7 ảnh góp ý trực tiếp của khách.
1. **Bỏ dòng phụ "Két tạo .../N mục/N thư mục"** dưới tiêu đề "Mở két" — thừa,
   không cần thiết ở màn đăng nhập.
2. **Nút đổi ngôn ngữ gọn hơn nữa**: bỏ hẳn icon (chữ "A" nhỏ cạnh EN/VI nhìn
   rối ở kích thước nhỏ), giờ chỉ còn chữ "EN"/"VI" phẳng.
3. **Seed trong "Demo kỹ thuật" đổi từ 24 từ → 12 từ** cho khớp với số từ thật
   sự dùng ở app người dùng (trước đó 2 chỗ ghi số từ khác nhau, gây hiểu lầm
   là hai cơ chế khác nhau).
4. **Dịch toàn bộ trang "Demo kỹ thuật"** (trước đó bấm EN không đổi gì ở trang
   này): `App.tsx` phần nội dung tĩnh (hero, 3 câu hỏi, bảng "mất gì thì sao",
   phần "server giữ/không giữ", khác gì bản thật), và truyền `lang` xuống 2
   component con `InitDataDemo` + `VaultDemo` — dịch toàn bộ nhãn, placeholder,
   nút bấm, thông báo busy/error trong cả hai.
5. **Icon khóa/mở trên thanh công cụ két**: code đã đúng là icon ổ khóa *mở*
   (`<Unlock>`) khi két đang mở, nhưng ở size 13px nhìn mờ như khóa *đóng* —
   tăng lên size 16 + strokeWidth 1.75 để thấy rõ phần khuyên khóa hở ra.
6. **Rà lại bản dịch tiếng Anh cho đúng ngữ cảnh**: phát hiện rất nhiều thông
   báo lỗi/toast/placeholder trong `AppProto.tsx` trước đó bị bỏ sót, luôn hiện
   tiếng Việt dù đang ở chế độ EN (vd: "Sai mật khẩu...", toast "Đã tạo két...",
   nhãn sắp xếp "Mặc định", panel đổi file, panel xem nhanh tài khoản, ô soạn
   ghi chú/tài khoản, hộp thoại xác nhận mật khẩu Xác nhận/Hủy...) — đã dịch
   hết các chỗ này. Còn lại chưa dịch (ít dùng hơn): panel debug "Góc nhìn
   server" và hộp thoại "Chuyển thư mục" — có thể dịch thêm sau nếu cần.
7. **Phông chữ đậm hơn ở màn Mở két**: tiêu đề "KetKin" trên đầu màn, nhãn
   "PASSWORD"/"12 WORDS" trong ô nhập, và tab đang chọn (Password/12 words)
   đổi từ font-medium/thường sang font-semibold.
8. **Thêm tagline "KetKin — Privacy Vault"** ở đúng màn chào đầu tiên
   ("welcome", trước khi tạo/mở két) — không lặp lại ở các màn khác (mở két,
   thanh công cụ két...) để đỡ dài dòng. Dịch cả 2 ngôn ngữ: VI = "KetKin —
   Két riêng tư", EN = "KetKin — Privacy Vault".
- Đã `npx tsc -b` + `npm run build` sạch lỗi; test tay trong trình duyệt: mở
  két sai mật khẩu → thông báo lỗi đúng tiếng Anh, trang Demo kỹ thuật đổi
  EN/VI đúng toàn bộ nội dung, seed hiện đúng 12 từ, icon khóa rõ ràng là mở.

## v19 (2026-12-04) — gọn chế độ lưới, nút X khóa két, mật khẩu mạnh hơn, cảnh báo xóa rõ hơn
1. **Chế độ xem lưới**: bỏ khung/nền/viền từng ô (lý do "chiếm diện tích quá
   nhiều") — giờ chỉ icon nhỏ + tên dưới, giống Windows Explorer thật; thêm cột
   (4→5→6 theo kích thước màn hình), bỏ dòng mô tả phụ (kích thước/loại) dưới
   tên để gọn hơn nữa.
2. **Khoảng cách đầu danh sách/lưới**: thêm margin-top giữa thanh công cụ
   sticky và nội dung — trước đó hàng đầu tiên nằm sát mép, nhìn như bị cắt.
3. **Bấm nút X ở góc phải đầu màn cũng khóa két** (trước đây chỉ là hình trang
   trí, không bấm được) — chỉ hoạt động ở màn két/chi tiết, các màn khác (tạo
   két, mở két…) vẫn là nút mờ không bấm được như cũ.
4. **Mật khẩu đặt mới phải mạnh hơn**: tối thiểu 8 ký tự (trước là 6), bắt buộc
   có cả chữ hoa lẫn chữ thường, và ít nhất 1 ký tự đặc biệt. Áp dụng khi tạo
   két mới và khi đặt mật khẩu riêng cho thiết bị mới — két cũ tạo trước quy
   định này vẫn mở bình thường bằng mật khẩu cũ, không bị khóa ngoài.
5. **Cảnh báo trước khi xóa tài khoản rõ hơn**: giải thích đúng lý do vì sao 12
   từ khóa không cứu được sau khi xóa — xóa là xóa chính dữ liệu trên máy, seed
   chỉ mở lại được khi dữ liệu còn tồn tại, không phải chỉ là mất chìa khóa.
6. **Nút đổi ngôn ngữ (EN/VI) gọn lại**: bỏ khung/nền pill, giờ chỉ là icon +
   chữ phẳng như một ghost-button, đỡ nặng mắt hơn so với nút đổi theme cạnh nó.
7. **Icon app chính thức**: dùng ảnh két xanh lá 3D người dùng gửi làm
   favicon/app icon — tạo `favicon-32.png`, `favicon-180.png`
   (apple-touch-icon), `icon-192.png`/`icon-512.png` + `site.webmanifest`
   (để lưu màn hình chính trên điện thoại hiện đúng icon này), xóa
   `favicon.svg` cũ không dùng nữa. Đã build thử, `dist/` có đủ các file icon.
8. **Tên thương hiệu chính thức: KetKin** — áp dụng cho cả hai ngôn ngữ (không
   phải chỉ English): đổi mọi chỗ hiển thị "Két Kín"/"KÉT KÍN" thành "KetKin"
   (nav bar, trang demo kỹ thuật, footer, tiêu đề modal, dòng đầu file ghi
   chú/tài khoản xuất ra, `<title>` trang, `site.webmanifest`). Tên gọi chung
   "két" (danh từ thường, ví dụ "Két kín của bạn", "0 mục đang mở") vẫn giữ
   nguyên — chỉ đổi những chỗ đang nhắc tên thương hiệu.
- Đã `npx tsc -b` sạch lỗi; test tay trong trình duyệt thật: thêm file, chuyển
  sang lưới (gọn, không cắt đầu), bấm X ở đầu màn → khóa két đúng, mở lại →
  bấm Xóa tài khoản → thấy đúng cảnh báo mới trước khi xác nhận.

## v18 (2026-12-04) — bỏ cuộn trang, kéo-thả file, nhớ chế độ xem, Esc đóng nhanh, chọn ngôn ngữ
1. **Bỏ hẳn thanh cuộn ở cấp trang** (lỗi "vùng xanh bị cắt" / thanh cuộn khó chịu
   ở ảnh người dùng gửi): đổi `App.tsx` + layout gốc của `AppProto.tsx` từ
   `calc(100dvh-Npx)`/`min-h-screen` kiểu tính tay sang chuỗi flexbox chuẩn
   (`h-dvh overflow-hidden` ở ngoài → `min-h-0 flex-1` lan xuống từng tầng →
   `overflow-y-auto` chỉ ở đúng vùng nội dung cuộn được). Đã test không còn
   `document.documentElement.scrollHeight > clientHeight` ở welcome/seed/vault,
   cả 1440×900 lẫn 375×812, có và không có panel server.
2. **Bỏ khối giới thiệu marketing** ("Đây là những gì người dùng nhìn thấy…")
   khỏi màn làm việc chính — không còn chiếm chỗ phía trên khung két trên desktop.
3. **Nhớ chế độ xem list/grid**: `viewMode` lưu `localStorage`
   (`ketkin.viewmode.v1`), mở lại trang vẫn đúng chế độ đã chọn lần trước.
4. **Kéo-thả file trực tiếp vào vùng két**: thả file từ máy vào bất kỳ đâu trong
   màn két (không chỉ nút "Tải file lên") là vào thẳng hàng chờ, có viền chấm +
   lớp phủ "Thả file vào đây…" khi đang kéo ngang qua.
5. **Phím Esc đóng nhanh**: đang ở màn chi tiết → Esc về lại két; đang xổ panel
   xem nhanh (quick-peek) tại chỗ → Esc thu gọn lại.
6. **Chọn ngôn ngữ Tiếng Việt / English**: nút đổi ngôn ngữ ở góc phải thanh
   điều hướng (`App.tsx`, cạnh nút đổi theme), lưu `localStorage`
   (`ketkin.lang`), truyền xuống `AppProto` qua prop `lang`. Đã dịch các màn
   chính người dùng thật sự dùng hằng ngày: welcome/tạo két/12 từ khóa/mở
   két/đặt mật khẩu máy mới, toàn bộ thanh công cụ + trạng thái rỗng + các nút
   hành động trong két, và màn chi tiết mục. Trang "Demo kỹ thuật" (giới thiệu
   kỹ thuật, không phải luồng dùng hằng ngày) và vài nhãn phụ (ví dụ nhãn chế độ
   sắp xếp, phần mô tả sâu trong panel "Góc nhìn server") vẫn giữ tiếng Việt —
   có thể dịch thêm sau nếu cần.
- Sửa kèm: `vite.config.ts` bật `server.watch.usePolling` — watcher gốc của
  Windows thỉnh thoảng báo lỗi `EBUSY` khi scan thư mục và làm chết hẳn tiến
  trình `vite dev`; polling tránh được lỗi đó, không ảnh hưởng gì đến app.
- Đã `npx tsc -b` và `npm run build` sạch lỗi; test tay trong `npm run dev` ở
  cả 1440×900 và 375×812: tạo két mới, mở/khóa két, kéo-thả file vào hàng chờ,
  gửi lên "server" giả, mở panel xem nhanh rồi Esc, mở màn chi tiết rồi Esc,
  đổi EN↔VI rồi tải lại trang (vẫn giữ đúng ngôn ngữ) — mọi thứ chạy đúng.

## v17 (2026-12-04) — sửa giao diện theo góp ý trực tiếp (đã build & test thật)
1. Màn "12 từ khóa dự phòng" (tạo két mới): giảm khoảng cách/kích thước để vừa
   khít màn hình trên cả desktop lẫn điện thoại (375×812), không cần cuộn.
2. Ô mật khẩu mở két + ô xác nhận thao tác nhạy cảm (xuất/xóa): thêm
   `autoComplete="off"` + `data-lpignore`/`data-1p-ignore` — trình duyệt/trình
   quản lý mật khẩu không còn tự gợi ý/điền sẵn mật khẩu két.
3. Breadcrumb + thanh thao tác (Chọn/Xuất/Xóa/Khóa) trong màn két: `sticky top-0`
   — cuộn danh sách dài hay xổ panel xem nhanh không còn đẩy mất thanh này nữa.
4. Breadcrumb: chữ đậm hơn (`font-medium`, mục đang đứng `font-semibold`).
5. Thêm chế độ xem dạng **lưới** (icon/thumbnail to + tên, kiểu trình quản lý
   file) — nút bật/tắt cạnh nút sắp xếp. Bấm thư mục vẫn vào như cũ; bấm file/ghi
   chú/tài khoản mở thẳng màn chi tiết.
6. Vùng làm việc (duyệt két / xem chi tiết) rộng hơn hẳn trên desktop — từ khung
   "điện thoại" 400px lên 760px; màn tạo két/mở két vẫn giữ khung hẹp cho gọn.
7. **"Góc nhìn server"**: trước đây bị ép hiện sẵn trên desktop (`lg:block`), giờ
   ẩn mặc định ở MỌI kích thước, bật bằng nút "Xem góc nhìn server" — đây là panel
   để chứng minh/soi dữ liệu, không cần hiện sẵn khi dùng két thật hằng ngày. Khi
   ẩn, khung két dùng full chiều rộng (900px cho màn làm việc) thay vì chừa chỗ
   trống cho panel.
- Đã `npx tsc -b` sạch lỗi, test tay trong `npm run dev` ở cả kích thước desktop
  (1440px) và mobile (375px): tạo két, thêm thư mục/ghi chú, chuyển list↔grid,
  cuộn kiểm tra sticky — mọi thứ chạy đúng.

## v16 (2026-12-04) — tách wrapPw ra khỏi dữ liệu đồng bộ, khóa theo từng thiết bị
Theo yêu cầu: máy mới/lạ phải bắt buộc mở bằng seed, mật khẩu không tự đủ — đúng
nghĩa "biết gì (mật khẩu) + có gì (thiết bị đã kích hoạt)", không phải chỉ chặn ở UI.
1. **`wrapPw` không còn nằm trong `VaultRecord`** (thứ sẽ đồng bộ lên server sau
   này) — chỉ còn `wrapSeed`/`saltSeed`/`seedKdf`. Server có bị lộ DB thì biết mật
   khẩu cũng không mở được két từ máy khác — phải có đúng 12 từ seed.
2. **`wrapPw` sống trong `DeviceTrust`** — object store mới `device_trust` trong
   cùng IndexedDB với file (`ketkin.blobs.v1`, bump version 1→2), khóa theo
   `vaultId`, KHÔNG BAO GIỜ rời khỏi máy đó.
3. **Luồng mở két**:
   - Mật khẩu: máy có `DeviceTrust` cho đúng két này → mở bình thường. Máy không
     có → `unlockWithPassword` ném `DeviceNotTrustedError`, UI báo rõ "bấm 12 từ
     khóa trước".
   - Seed: luôn mở được (đúng seed). Mở xong: máy hoàn toàn mới (chưa có mật khẩu
     nào) → chuyển màn `deviceTrust` hỏi đặt mật khẩu riêng cho máy này (có thể bỏ
     qua, vẫn vào két được, lần sau lại cần seed).
4. **Tương thích ngược với két schema cũ** (v13–v15, `wrapPw` còn kẹt trong
   `VaultRecord`): mở bằng mật khẩu hoặc seed đều thành công như trước, xong tự
   dời `wrapPw` sang `DeviceTrust` của đúng máy đang mở (nâng luôn PBKDF2→Argon2id
   nếu mở bằng mật khẩu; dời nguyên trạng nếu mở bằng seed, chờ lần gõ mật khẩu
   mới nâng tiếp). Không mất dữ liệu, không bắt người dùng làm gì thêm.
5. [AppProto.tsx](../src/components/AppProto.tsx): màn `deviceTrust` mới (đặt/bỏ
   qua mật khẩu cho máy), thông báo riêng khi mật khẩu bị chặn vì máy chưa kích hoạt.
- **Đánh đổi đã nói rõ với người dùng trong UI**: bỏ qua đặt mật khẩu cho máy mới
  thì lần sau mở lại máy đó vẫn phải dùng seed — không phải lỗi, là thiết kế.
- **Chưa làm**: chưa build/test được (không có Node.js ở đây). Bắt buộc test đủ:
  (a) tạo két mới, mở lại bằng mật khẩu trên đúng máy đó; (b) xóa IndexedDB (giả
  lập "máy mới") → mật khẩu phải bị chặn đúng thông báo, seed vẫn mở được, sau đó
  đặt mật khẩu mới cho "máy" này; (c) két giả lập schema cũ (wrapPw kẹt trong
  VaultRecord) mở bằng mật khẩu/seed vẫn vào được và tự dời đúng sang DeviceTrust.
  Phần đồng bộ server (`server/`) vẫn chưa nối — khi nối, `PUT /api/vault` chỉ
  nên nhận đúng phần `VaultRecord` (không có `wrapPw`), còn `DeviceTrust` không
  bao giờ được gửi lên server.

## v15 (2026-12-04) — sửa lỗi vỡ tương thích v13 (nghiêm trọng) + 1 lỗ hổng tự gây ra
Theo phản hồi review: v13 (nâng Argon2id) làm két tạo bằng code cũ (PBKDF2 + wordlist
cũ) **không mở được nữa** — nếu đã có ai tạo két thật trên bản deploy cũ thì mất dữ
liệu vĩnh viễn, không cứu được. Đây là lỗi thật, không phải lựa chọn chấp nhận được.
1. **Khôi phục nhánh legacy** trong `crypto.ts`: `legacyKekFromPassword` (PBKDF2
   600.000 vòng, nguyên bản cũ) + `legacyKekFromSeed` (SHA-256 không salt, nguyên bản
   cũ) — giữ lại y nguyên để két cũ unwrap đúng ciphertext đã mã hóa bằng nó.
2. **`vaultStore.ts` tự nhận diện bản cũ/mới theo field**: thiếu `pwKdf` → thử mở bằng
   PBKDF2 cũ; thiếu `seedKdf`/`saltSeed` → thử mở bằng SHA-256 cũ. Mở đúng mật khẩu/seed
   là vào được bình thường, không cần biết két đang ở lớp khóa nào.
3. **Tự nâng cấp ngầm sau khi mở thành công bằng lớp cũ**: bọc lại DEK bằng Argon2id với
   salt mới, lưu lại — người dùng không phải làm gì, không phải đổi mật khẩu, seed phrase
   gốc giữ nguyên (chỉ nâng lớp khóa bọc DEK, không convert được wordlist cũ sang BIP39 —
   seed cũ vẫn là seed cũ, đúng như giới hạn đã biết trước).
4. Mật khẩu và seed nâng cấp **độc lập nhau** (`pwKdf`/`seedKdf` riêng): dùng yếu tố nào
   thì yếu tố đó được nâng; yếu tố còn lại ở lớp cũ tới lần sau dùng tới mới nâng.
5. **Tự sửa 1 lỗ hổng do chính refactor v13 gây ra**: lúc gộp code dùng chung `crypto.ts`,
   vô tình đổi DEK từ non-extractable (bản gốc) sang extractable — nghĩa là nếu trang có
   lỗ hổng XSS, kẻ tấn công export được DEK thô qua WebCrypto thay vì chỉ dùng được nó
   qua CryptoKey. Đã tách riêng `importDekKey` (luôn non-extractable) khỏi `importRawKey`
   (vẫn extractable, dùng cho khóa file — hành vi gốc, không đổi) để khôi phục đúng mức
   bảo vệ cũ.
- **Vẫn đúng và giữ nguyên** (không đổi so với v13): vault MỚI tạo từ giờ luôn ở Argon2id
  + BIP39 ngay từ đầu, không qua nhánh legacy.
- **Chưa làm**: chưa build/test được (không có Node.js ở đây) — bắt buộc test lại đủ 3
  trường hợp trước khi deploy: (a) két mới tạo mở bình thường, (b) két "giả lập cũ" (tự
  tạo 1 record thiếu `pwKdf`/`seedKdf`/`saltSeed`, mã hóa bằng PBKDF2/SHA-256 cũ) mở được
  bằng mật khẩu/seed cũ và tự nâng cấp đúng, (c) sau khi nâng cấp thì mở lại bằng chính
  mật khẩu/seed đó vẫn vào được (không bị kẹt giữa 2 lớp).

## v14 (2026-12-04) — backend: verify initData + lưu vault/blob theo telegram_id
Theo yêu cầu: dựng backend theo đúng kiến trúc đã thống nhất (DEK sinh/giải mã trong
Mini App bằng WebCrypto, server chỉ giữ ciphertext, không có backdoor).
- Thư mục mới `server/` — Node + Express, 3 phụ thuộc duy nhất (`express`, `cors`,
  `dotenv`) để giảm rủi ro cài lệch version khi không có máy Node để tự build/test.
- `POST /api/auth/telegram`: verify `initData` bằng `BOT_TOKEN` THẬT ở server (trước
  đây `DEMO_BOT_TOKEN` nằm trong code client — lỗi đã nêu ở lần trước). Cấp session
  token tự chế (HMAC, không cần lib JWT) để gọi các API sau, không liên quan gì tới
  mật khẩu/seed mở két.
- `GET/PUT/DELETE /api/vault`: lưu/trả/xóa `VaultRecord` theo `telegram_id`, file JSON
  phẳng trên đĩa (không DB ngoài, không module native phải compile).
- `PUT/GET/DELETE /api/blobs/:blobId`: upload/tải/xóa file ciphertext, stream thẳng
  xuống đĩa (không buffer nguyên file 300MB vào RAM), giới hạn 1 file + tổng dung
  lượng mỗi user, chặn path traversal ở blobId.
- Rate-limit tự chế trong RAM cho mọi route (không phụ thuộc Redis — phù hợp 1 instance).
- `server/scripts/make-test-initdata.js`: sinh initData giả lập ký đúng thuật toán để
  test bằng curl mà không cần mở Telegram thật. Hướng dẫn test đầy đủ trong
  `server/README.md`.
- **Chưa làm**: chưa nối `vaultStore.ts` với API này (client vẫn chỉ dùng
  localStorage/IndexedDB) — là bước tiếp theo. Chưa build/test được (máy này không có
  Node.js) — phải tự chạy `npm install` trong `server/` rồi test theo hướng dẫn README
  trước khi deploy.

## v13 (2026-12-04) — nâng KDF lên Argon2id + seed chuẩn BIP39
Theo yêu cầu: nâng cấp trước khi làm backend / Mini App thật.
1. **KDF: PBKDF2-SHA256 600k vòng → Argon2id** (`@noble/hashes/argon2`, pure JS không WASM
   để tránh vướng CSP trong WebView Telegram). Tham số t=2, m=19456 KiB (~19MB), p=1,
   theo khuyến nghị OWASP Password Storage Cheat Sheet (mức cân bằng cho máy di động).
2. **Seed phrase: wordlist tự chế → chuẩn BIP39** (`@scure/bip39`, bộ 2048 từ tiếng Anh).
   `generateSeed(12|24)` sinh mnemonic chuẩn; `isValidSeedPhrase()` kiểm checksum, bắt lỗi
   gõ sai trước khi thử mở két (trước đây gõ sai chỉ báo "seed không khớp" chung).
3. **Salt riêng cho mật khẩu và seed** (`salt` / `saltSeed`) — trước đây seed hash domain cố
   định không có salt riêng theo két.
4. **Gộp code crypto**: `vaultStore.ts` không tự cài lại PBKDF2/AES-GCM nữa, import thẳng từ
   `crypto.ts` (tránh 2 chỗ cài đặt lệch nhau theo thời gian — rủi ro thật khi sửa bảo mật).
5. `demoData.ts` bỏ wordlist tự chế (`WORDS`/`makeSeed`), trang demo (`VaultDemo.tsx`) dùng
   luôn `generateSeed()` từ `crypto.ts` nên hiển thị đúng seed BIP39 thật, không phải giả lập.
- **Vỡ tương thích ngược**: đổi hẳn thuật toán KDF + thêm field `saltSeed`/`kdf` vào schema →
  két tạo bằng bản v12 trở về trước **không mở được** bằng bản này. Phải xóa dữ liệu két cũ
  (nút "Xóa tài khoản" trong app, hoặc xóa site data của trình duyệt) trước khi test bản mới.
- **Chưa làm** (nói thật, để làm tiếp): chưa build/test được trên máy này (không có Node.js) —
  cần chạy `npm install && npm run build` + `npm run dev` rồi thử tạo két / mở bằng seed / sai
  mật khẩu trên máy có Node trước khi deploy. Argon2id chạy pure JS trên main thread (không
  Web Worker) → có thể làm UI đứng ~vài trăm ms lúc tạo két/mở két trên điện thoại yếu, nên cân
  nhắc đưa vào Web Worker ở bản sau nếu thấy giật trên thiết bị thật.

## Phiên ban hien tai (2026-12-03, ban 4)
- URL: https://ketkin-x7k2.web.zaka.live
- Bundle: `index-B8TyJBz5.js`
- Ban 4 (thay doi so voi ban 3):
  1. **Xuat file dung dinh dang goc**: video ra `.mp4`, anh ra `.jpg/.png`, pdf ra `.pdf` — khong con boc tat ca thanh 1 file `.txt`. Chi `note` / `credential` moi ra `.txt` (giu duong dan thu muc). Danh sach xuat hien nhan dinh dang that (`mp4 · 10.6 KB`). Nhieu file -> trinh duyet hoi cho tai nhieu file.
  2. **Nut "Ghi chú" nam ngang hang voi "Tải file lên"** (bo the nhap van ban rieng o duoi): bam vao moi hien o soan (tieu de + noi dung). Bam "Thêm ghi chú vào hàng chờ" -> ghi chu thanh 1 dong trong hang cho nhu file.
  3. **Mot nut gui duy nhat** cho ca file + ghi chu: "Gửi N mục lên server"; chua bam thi khong co gi len server.
  4. Hang cho: bo tung muc bang X, dem "N file · M ghi chú"; canh bao khi khoa ket / roi thu muc / roi trang neu con hang cho hoac con dang go ghi chu.
- Test: `test-note-queue-export.mjs` (moi) + `test-send-guard.mjs`, `test-export-tree.mjs`, `test-folders.mjs` — pass het, khong loi console.

## Đã có
- Tạo két: DEK 32B trong RAM, bọc bằng KEK từ mật khẩu (PBKDF2 600k) + KEK từ seed 12 từ.
- Cây thư mục lồng nhau không giới hạn cấp (`folders[]` với `parentId`, tên mã hóa AES-GCM).
- Item 3 loại: `note`, `credential`, `file`; mỗi item thuộc 1 thư mục.
- Upload mọi loại file (không set `accept`), nhiều file một lần. File cắt khối 2MB, mã hóa từng khối AES-GCM bằng DEK → lưu IndexedDB (`ketkin.blobs.v1`). Metadata (mime, size, parts) cũng mã hóa.
- Xem lại: giải mã trong RAM → blob URL tạm (revoke trễ 3s để tránh lỗi console). Ảnh/video/audio/text preview; loại khác thì tải xuống.
- Xóa thư mục cha → xóa đệ quy cả cây + toàn bộ blob liên quan.
- Xuất dữ liệu: file giữ đúng định dạng gốc; note/credential ra .txt kèm đường dẫn thư mục (chỉ mục đã chọn).
- Panel "server nhìn thấy gì": folders (name_enc, parent_id), items (title_enc, body_enc, size/chunks cho file).

## Giới hạn của bản demo (nói thật với khách)
- Dữ liệu nằm trong máy người dùng: metadata ở localStorage, file ở IndexedDB. Chưa đồng bộ nhiều máy.
- Giới hạn 300MB/file (`MAX_FILE_SIZE`).
- Token Telegram trên trang demo vẫn là token giả; chưa có backend verify initData.
- PBKDF2 (chưa phải Argon2id), seed là bộ từ rút gọn (chưa phải BIP39 chuẩn).

## Test
- `test-folders.mjs`: tạo 3 cấp thư mục → upload png/mp4/txt → kiểm tra ảnh `naturalWidth>0`, video `readyState>=2`, text đúng, server view không lộ plaintext, khóa/mở bằng seed, xóa đệ quy. Chạy: `npx vite preview --port 4173` rồi `node test-folders.mjs` (hoặc `TEST_URL=https://... node test-folders.mjs`).
- Lưu ý: Chromium trong sandbox không ra internet trực tiếp → test live phải chạy local trên đúng bundle đã deploy.

## v5 (2026-12-03)
- Danh sách gọn: mặc định 3 dòng (thư mục + file tính chung), nút "Xổ ra N mục còn lại" / "Thu gọn danh sách"; reset về 3 dòng khi khóa/mở lại.
- Thumbnail: sinh ngay trên máy (160px WebP q0.6 cho ảnh, frame đầu cho video), mã hóa, lưu thành blob riêng `${blobId}.t`, giải mã lazy trong danh sách.
- Per-file key: mỗi file 1 khóa AES-GCM 256 ngẫu nhiên, bọc bằng DEK của két (`key_wrap_enc`); server chỉ thấy ciphertext của khóa.
- replaceFile: thay đúng 1 file, giữ nguyên tên + vị trí, version +1, giữ bản cũ (`prev`) 24h rồi purgeExpired dọn.
- Test: test-thumb-replace.mjs (7 mục → 3 dòng + xổ ra, thumbnail thật, thay 1 file v2, 2 file khác không đụng, khóa/mở lại) + test-folders.mjs đều ALL_OK.

## v6 (2026-12-03) — nút Xuất dữ liệu lên thanh trên
- Nút "Xuất" (kèm icon download) chuyển lên hàng trên cùng, cạnh mắt (ẩn/mở danh sách) và "Khóa"; màn hình hẹp (<430px) chỉ hiện icon cho gọn, không tràn hàng.
- Bấm Xuất → màn chọn: mỗi thư mục/file có ô tích, tick thư mục cha chọn cả cây bên trong, tick một phần thì thư mục cha ở trạng thái nửa chọn; có "Đã chọn N mục", nút "Chọn tất cả trong thư mục hiện tại" và nút Xuất N mục.
- Khi mở từ trong thư mục con: thư mục hiện tại tự bung ra, các thư mục khác vẫn đóng.
- Bỏ nút Xuất trùng ở khối dưới (trước đây nằm cạnh "Tải file lên") để không có 2 nút cùng chức năng.
- Test: test-export-tree.mjs + test-note-queue-export.mjs pass, không lỗi console. Đã deploy bản index-9f8bB2yG.js.

## v7 (2026-12-03) — nút Chọn riêng + Xóa đỏ + bỏ câu giải thích
- Hàng trên cùng đúng 4 nút: **Chọn / Xuất / Xóa / Khóa** (đã bỏ con mắt từ v6, không còn nút "Thoát" — bấm Chọn lần nữa là tắt chế độ chọn, nhãn đổi thành "Bỏ chọn").
- `Chọn`: bật ô tích ngay tại danh sách đang mở, không nhảy màn khác.
- `Xuất` / `Xóa`: chỉ tác động đúng các mục đã tick; cả hai đều bắt nhập mật khẩu mở két (`askAuth` → `V.verifyPassword`), sai mật khẩu thì không xuất/không xóa gì. Chưa tick gì thì chỉ hiện toast nhắc, không mở hộp thoại.
- `Xóa` luôn màu đỏ (border/text `danger`), đậm hơn khi có mục được tick.
- Bỏ hết các câu giải thích dài: dòng hướng dẫn trong khối chế độ chọn, "Hàng chờ trống. Bấm…", "File và ghi chú đều nằm trong hàng chờ…", "Ảnh, video, PDF… đều tải lên được. File được cắt khối 2MB…". Khối hàng chờ giờ chỉ còn tiêu đề + nút gửi (kèm cảnh báo "còn N mục chưa gửi" khi thật sự cần).
- Test: `test-choose-button.mjs` — 13 mục pass hết (4 nút đúng tên, tick tại chỗ, chưa tick thì không xuất, xuất .mp4/.png đúng định dạng, sai mật khẩu chặn cả xuất và xóa, xóa đúng mục/thư mục), không lỗi console.
- Bundle deploy: `index-CjSW4gnu.js`.

## v8 (2026-12-03) — thiết kế lại thanh nút + khối thay file (theo phản hồi của khách)
Thay đổi so với v7:
1. **Xuất** = nút nền đặc xanh (giống nút hành động chính "Tải file lên"), không còn viền rỗng.
2. **Chọn** = nút trung tính; bấm vào mới đổi **xanh dương** + nhãn đổi thành **"Xong"** để thoát chế độ chọn. Ô tích trong danh sách cũng xanh dương.
3. **Xóa** = chỉ chữ + icon đỏ, **không nền, không viền** (đậm/đậm hơn khi có mục được tick, kèm số mục).
4. **Khóa** = icon ổ khóa đang mở khi két đang mở; bấm mới đóng két (về màn "Mở két").
5. 4 nút xếp **lưới 4 cột đều nhau**, nhãn không xuống dòng trên máy hẹp.
6. Khối hành động dưới cùng (Thư mục mới / Tải file lên / Ghi chú) **ghim đáy khung**, có đường phân cách + nền mờ; toast hiển thị dạng viên thuốc phía trên nên không che nút.
7. **Thay file** trong màn chi tiết: nút "Chọn file mới" → thẻ chờ hiện tên/dung lượng + nút **"Gửi lên server"** ngay dưới; chưa bấm thì chưa gửi gì. Thay xong **giữ nguyên tên + vị trí**, version +1.
8. Nền sáng (mặc định): thẻ hàng trắng, viền mảnh, bóng nhẹ → dễ đọc hơn. Nền tối giữ nguyên.
9. Bỏ chữ "999 file còn lại" (sai số) → "Các mục khác trong thư mục không bị đọc lại, không bị tải lên lại, không đổi vị trí".
10. Desktop: khung điện thoại co theo chiều cao màn hình (`calc(100dvh-360px)`, 500–640px) nên không bị cắt đáy.

- Kiểm chứng: `verify-v8.mjs` — 11 mục pass (thứ tự 4 nút, Xuất nền đặc, Chọn chỉ xanh khi bật, Xóa chỉ chữ đỏ, upload+gửi, thẻ chờ thay file, thay xong v2 giữ vị trí, 3 file khác nguyên, bấm Khóa → về màn mở két), **0 lỗi console**.
- Ảnh so sánh: `output/ket-kin-v8-1-danh-sach.png`, `-2-che-do-chon.png`, `-3-thay-file.png`.
- Deploy: https://ketkin-x7k2.web.zaka.live — bundle `index-Cba3NSss.js` / `index-DsykLj7e.css` (curl 200, hash khớp bản build local).
- Lưu ý: Chromium trong sandbox không ra internet nên test live phải chạy `TEST_URL=https://... node verify-v8.mjs` trên máy có mạng.

## v9 (2026-12-03) — bấm hàng là xổ tại chỗ (accordion), không nhảy màn
Theo phản hồi của khách ("chỗ mũi tên đó: bấm nó xổ ra, bấm lần nữa thu gọn lại, khỏi chuyển sang trang khác"):
1. Bấm vào hàng (file/ghi chú/tài khoản) → **xổ ngay dưới hàng** một panel xem nhanh: ảnh/video/audio/text xem trước được, note hiện nội dung, tài khoản chỉ hiện user + che mật khẩu. Kèm lưới thông tin (dung lượng, định dạng, tạo lúc, phiên bản) và 2 nút **Mở chi tiết / Tải xuống**.
2. Bấm lần nữa → **thu gọn**. Chỉ 1 hàng mở tại một thời điểm (mở hàng khác thì hàng cũ tự đóng).
3. Mũi tên `>` xoay 90° khi mở, về lại khi đóng. Không còn chuyển màn khi bấm hàng.
4. Màn chi tiết đầy đủ (Đổi file / Giải mã & tải xuống / Xóa mục) vẫn còn, chỉ vào bằng nút **Mở chi tiết** trong panel.
5. Tự đóng panel khi: đổi thư mục, khóa két, vào màn chi tiết, đổi màn hình.
6. Hàng thư mục vẫn bấm để đi vào như cũ (không đổi hành vi).
7. CSS: `.row-card.is-open { flex-direction: column; align-items: stretch }`, panel có `border-t`, ảnh/video `max-h-220px`, text `max-h-160px` cuộn được.

- Kiểm chứng: `verify-v9.mjs` — 9 mục pass (xổ tại chỗ + vẫn ở danh sách, mũi tên xoay, ảnh 900px render, bấm lần 2 thu gọn, mở hàng khác tự đóng hàng cũ, "Mở chi tiết" vẫn vào màn chi tiết, quay lại thì panel đóng, ghi chú hiện nội dung trong panel, khóa/mở lại không còn hàng xổ), **0 lỗi console**. `verify-v8.mjs` vẫn pass 11 mục sau khi cập nhật bước bấm hàng → "Mở chi tiết".
- Ảnh: `output/ket-kin-v9-xo-tai-cho.png`, `output/ket-kin-v9-xo-tai-cho-toi.png`.
- Deploy: https://ketkin-x7k2.web.zaka.live — bundle `index-BjxVEWNp.js` / `index-CpIkK2Xo.css` (curl 200, JS live có `quick-peek` + "Mở chi tiết" → đúng bản v9).
- Test cũ `test-select-actions.mjs` / `test-choose-button.mjs` còn kỳ vọng chuỗi "Đã chọn 0 mục" của bản v7 (đã bỏ từ v8) → fail sẵn từ trước, không liên quan v9.

## v10 (2026-12-03) — bỏ badge, mũi tên chỉ còn icon, xổ ra tối đa 10 dòng
Theo phản hồi của khách (2 ảnh): ảnh 1 = viên "KÉT ĐANG MỞ", ảnh 2 = chữ cạnh mũi tên.
1. **Bỏ hẳn viên badge** "KÉT ĐANG MỞ" / "đang chọn" ở thanh trên — chỉ còn dòng đếm "N thư mục · M mục đang mở".
2. **Nút xổ ra / thu gọn chỉ còn mũi tên** (bỏ chữ "Xổ ra N mục còn lại" / "Thu gọn danh sách"), kích thước 32×26px, canh giữa; mũi tên xoay 180° khi xổ ra. Nút nằm **ngoài** khung cuộn nên luôn bấm được, không bị cuốn đi.
3. **Xổ ra tối đa 10 dòng**: `useLayoutEffect` đo chiều cao thật của 10 hàng đầu rồi đặt `max-height` → nhiều hơn 10 hàng thì danh sách tự cuộn bên trong (`.vault-list-scroll`, thanh cuộn mảnh). Thu gọn thì bỏ `max-height`, reset `scrollTop`.
4. Mặc định vẫn là 3 dòng như cũ.

- Kiểm chứng: `verify-v10.mjs` — 7 mục pass (không còn badge, mặc định 3 dòng, nút chỉ có icon, xổ 12 hàng nhưng khung = 10 hàng 674px và scrollH 810px, cuộn được bên trong, thu gọn về 3 dòng + bỏ khung cuộn + mũi tên về lại), 0 lỗi console. `verify-v9.mjs` (9 mục) + `verify-v8.mjs` (11 mục) vẫn pass — riêng verify-v8 đã đổi selector cũ "Xổ ra" → `.vault-more`.
- Ảnh: `output/ket-kin-v10-gon.png`, `output/ket-kin-v10-xo-ra-cuon.png`, `output/ket-kin-v10-xo-ra-cuon-toi.png`.
- Deploy: https://ketkin-x7k2.web.zaka.live — bundle `index-D6cG2qN_.js` / `index-BxzykXS0.css` (khớp bản build local, JS live có `vault-list-scroll`).

## v11 (2026-12-03) — 4 việc dùng hằng ngày + nút Xóa tài khoản
Theo yêu cầu khách ("ok làm đi, mấy cái nào cần làm thì làm, và thêm nút XÓA tài khoản"):
1. **Nháp chưa gửi không mất**: hàng chờ (file + ghi chú + tài khoản) ghi xuống IndexedDB (`ketkin.drafts.v1`, lưu thẳng blob, chưa mã hóa — có ghi rõ trên UI). Mở lại trang → mở két → tự khôi phục, toast "Đã khôi phục N mục nháp". Gửi xong / bỏ hết / xóa két / xóa tài khoản → dọn sạch. Chỉ ghi sau khi đã đọc nháp cũ (`draftsReady`) để không tự xóa nháp lúc mới mở trang.
2. **Tự khóa két**: chip cạnh dòng đếm, bấm đổi 2′ → 5′ → 10′ → tắt (mặc định 5′, lưu `ketkin.autolock.v1`). Đếm theo mốc thao tác cuối, kiểm tra mỗi 5s → tab ẩn/treo máy vẫn khóa đúng. Khóa xong DEK xóa khỏi RAM như nút Khóa.
3. **Tìm + sắp xếp**: ô "Tìm theo tên…" (bỏ dấu tiếng Việt: gõ `anh` ra `Ảnh`), lọc ngay trong thư mục đang mở; nút sắp xếp xoay vòng Mặc định → Mới nhất → Cũ nhất → Tên A→Z → Tên Z→A → Lớn trước → Nhỏ trước. Đang tìm / đang sắp xếp thì xổ hết danh sách (bỏ giới hạn 3 dòng). Đổi thư mục hoặc khóa két thì reset từ khóa tìm.
4. **Chọn nhiều rồi Di chuyển**: trong chế độ Chọn có chip "Di chuyển tới…" → hộp chọn thư mục đích (bỏ chính thư mục đang tick + con của nó). `V.moveItem()` mới trong store (chỉ đổi `parentId`, không mã hóa lại). Thư mục con của thư mục đã tick đi theo cha, không chuyển 2 lần.
5. **Nút Xóa tài khoản** (đỏ, cuối màn két): hỏi mật khẩu mở két → `V.resetVault()` + xóa IndexedDB blobs + xóa nháp + reset state → về màn tạo két. Sai mật khẩu thì không xóa gì.

- Kiểm chứng: `verify-v11.mjs` 17 mục pass (nháp sống qua tải lại, gửi xong dọn nháp, tìm có dấu/không dấu, 4 kiểu sắp xếp, di chuyển 1 mục sang thư mục khác, xóa tài khoản sai/đúng mật khẩu + reload, tự khóa 5′→10′→tắt và tự khóa thật), 0 lỗi console. `verify-v10.mjs`, `verify-v9.mjs`, `verify-v8.mjs` vẫn pass (đã cập nhật 2 test cũ bỏ bước "Mở chi tiết" — nút này bỏ từ bản đổi bố cục panel).
- Ảnh: `ket-kin-v11-danh-sach.png`, `ket-kin-v11-chon-di-chuyen.png`, `ket-kin-v11-hop-di-chuyen.png`, `ket-kin-v11-toi.png`.
- Deploy: https://ketkin-x7k2.web.zaka.live — bundle `index-GyXrxmdv.js` / `index-CY2BicDt.css` (live khớp bản build local).

## v12 (2026-12-03) — màu ô nhập, bỏ tiêu đề thừa, tìm cả két, xóa là mất luôn
Theo phản hồi khách (1 ảnh khoanh ô nhập + 3 yêu cầu):
1. **Ô nhập dùng màu mặc định, không đổi màu**: bỏ `focus:bg-*` / `bg-scrim` trong `inputCls`, giờ mọi ô (tìm kiếm, tên thư mục, ghi chú, tài khoản) nền theo `--c-field-bg` của theme, focus chỉ đổi viền — không nhảy màu.
2. **Bỏ tiêu đề "Thư mục con trong Két"** + đoạn mô tả dưới nó: khung tạo thư mục chỉ còn ô nhập + Tạo/Hủy.
3. **Ô tìm kiếm tìm CẢ KÉT** (trước chỉ lọc thư mục đang mở): khớp tên thư mục, tên file/ghi chú/tài khoản, nội dung ghi chú, tên đăng nhập; bỏ dấu tiếng Việt; kết quả hiện kèm đường dẫn (`Anh`, `Anh / Video`), dòng đếm "N kết quả trong cả két".
4. **Xóa là mất luôn**: không có thùng rác 30 ngày, không giữ bản chờ; hộp xác nhận nói rõ "Xóa là mất luôn, không khôi phục được", phải nhập mật khẩu mở két mới xóa.
- Kiểm chứng: `verify-v12.mjs` 13 mục pass (màu ô nhập light+dark + focus không đổi màu; tìm xuyên thư mục theo tiêu đề/nội dung/không dấu; kết quả kèm đường dẫn; bấm kết quả nhảy đúng thư mục; hộp xóa đòi mật khẩu + nói rõ mất luôn; xóa xong tải lại mục mất hẳn), 0 lỗi console. `verify-v8/v9/v10/v11` vẫn pass.
- Ảnh: `output/ket-kin-v12-danh-sach.png`, `ket-kin-v12-tim-ca-ket.png`, `ket-kin-v12-hop-xoa.png`, `ket-kin-v12-o-nhap.png`, `ket-kin-v12-toi.png`.
- Deploy: bundle `index-D_MYpzVp.js` / `index-Gp_6p3Ex.css` — live khớp bản build local (curl 200, JS live có chuỗi mới).
