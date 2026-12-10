# Điều khoản dịch vụ và quyền riêng tư — KetKin

*Phiên bản 2026-12-10. English below.*

KetKin (https://ketkin.app, bot @KetKinAppBot) là két mã hóa đầu-cuối chạy trong Telegram. Mã
nguồn mở (AGPL-3.0): https://github.com/ketkin-dev/ketkin. Dùng KetKin nghĩa là bạn đồng ý các
điều dưới đây.

## 1. Dịch vụ

- Két được mã hóa ngay trên máy bạn. Server chỉ giữ dữ liệu đã mã hóa và **không ai — kể cả
  người vận hành — đọc được nội dung két**.
- **12 từ khôi phục là chìa duy nhất.** Mất 12 từ (và không còn máy nào đang mở két) thì không ai
  lấy lại được dữ liệu. Hãy cất 12 từ cẩn thận.
- KetKin miễn phí. Hạn mức dung lượng và giới hạn mỗi file ghi trong app (Cài đặt → Dung lượng).
  Két vượt hạn mức (ví dụ khi hạn mức thay đổi) thì phần vượt chỉ **tạm khóa**: vẫn nằm nguyên trên
  server, không tải về được, không tải thêm file mới được; ghi chú và file rất nhỏ không bị khóa.
  Xóa bớt file xuống dưới hạn mức là mở lại ngay.
- Dịch vụ đang trong giai đoạn đầu, chạy trên một máy chủ. Chúng tôi cố gắng giữ ổn định và
  sao lưu (bản sao lưu cũng đã mã hóa), nhưng **không cam kết thời gian hoạt động**. Nên giữ bản
  gốc của những file quan trọng ở nơi khác.

## 2. Quyền riêng tư

- **Nội dung két** (ghi chú, file, tên file, thư mục): mã hóa trên máy bạn, server không đọc được.
- **ID Telegram**: server không lưu. ID chỉ được dùng lúc tạo tài khoản để chống tạo hàng loạt,
  rồi bỏ đi.
- Server còn thấy một số thông tin kỹ thuật: dung lượng đã làm tròn, số file, thời điểm ghi, địa chỉ
  IP khi kết nối. Danh sách đầy đủ: `server/README.md`, mục "Giới hạn đã biết".
- **Cloudflare**: trang ketkin.app và API (api.ketkin.app) đi qua Cloudflare để chống tấn công làm
  sập dịch vụ (DDoS). Cloudflare thấy địa chỉ IP, thời điểm, kích thước mỗi lần kết nối, và — vì
  HTTPS được mở ở lớp của họ — thấy những gì app gửi lên server: két và file **đã mã hóa** (không đọc
  được), và dữ liệu Telegram (có ID Telegram) gửi kèm lúc tạo tài khoản. Cloudflare xử lý theo chính
  sách riêng tư của họ: https://www.cloudflare.com/privacypolicy/
- **Kiểm tra mật khẩu bị lộ** (chỉ khi bạn bấm — trong mục tài khoản hoặc Cài đặt): app băm
  mật khẩu (SHA-1) trên máy rồi gửi **5 ký tự đầu của mã băm** tới dịch vụ Pwned Passwords của Have
  I Been Pwned (api.pwnedpasswords.com); việc so khớp làm trên máy. Dịch vụ không nhận mật khẩu, tên
  đăng nhập, tên mục hay mã két, nhưng thấy địa chỉ IP và thời điểm như mọi kết nối mạng. Chính sách
  riêng tư của họ: https://haveibeenpwned.com/Privacy — không bấm thì không gửi gì.
- **Mã 2 lớp (2FA)**: khóa mã 2 lớp nằm trong mục tài khoản, mã hóa như mật khẩu — server không
  thấy. Mã 6 số tính trên máy, không cần mạng. Nhập từ Google Authenticator và xuất sang app khác
  (đọc / tạo mã QR, link `otpauth://`) đều làm trên máy, không gửi đi đâu. **Mã QR và link xuất chứa
  khóa chưa mã hóa**: ai thấy hoặc chụp được là tạo được mã của bạn — chỉ mở khi xung quanh không có ai,
  không chụp gửi ai, xóa ảnh chụp sau khi dùng.
- **Camera và ảnh** (chỉ khi bạn bấm quét / chọn ảnh mã QR): camera trong Telegram do Telegram mở,
  KetKin chỉ nhận chữ trong mã QR. Camera của trình duyệt (vd webcam) thì trình duyệt hỏi quyền trước;
  hình camera và ảnh bạn chọn được đọc trên máy, **không gửi đi, không lưu lại**. Không dùng micro, vị trí.
- **Nhập mật khẩu từ file CSV** (của trình duyệt / app quản lý mật khẩu khác): file đọc trên máy, không
  gửi đi; các mục được mã hóa rồi mới đồng bộ như mọi mục khác. File CSV xuất ra là mật khẩu **chưa mã
  hóa** — nên xóa file sau khi nhập xong.
- **Xóa két** (Cài đặt → Xóa két, cần 12 từ hoặc máy đang mở): xóa ngay két, file và tài khoản trên
  server; bản sao lưu đã mã hóa tự hết hạn trong khoảng 5 tuần.
- Chúng tôi không bán, không chia sẻ dữ liệu với bên thứ ba để quảng cáo. Không có công cụ theo dõi
  hay quảng cáo trong app.
- Cơ quan có thẩm quyền yêu cầu dữ liệu: chúng tôi chỉ có những gì liệt kê ở trên — nội dung két
  không giải mã được.

## 3. Không được dùng KetKin để

- lưu, phát tán nội dung trái pháp luật, đặc biệt nội dung xâm hại trẻ em;
- tấn công, làm quá tải, dò lỗ hổng trái phép trên server (báo lỗ hổng: xem `SECURITY.md`);
- tạo hàng loạt tài khoản, lách hạn mức, bán lại dịch vụ.

Vi phạm thì chúng tôi có thể khóa tài khoản. Chúng tôi không đọc được nội dung két nên không kiểm
duyệt nội dung; chỉ xử lý khi có căn cứ khác (ví dụ hành vi tấn công server).

## 4. Ngừng dịch vụ, trách nhiệm

- Nếu ngừng hẳn dịch vụ, chúng tôi báo trong app ít nhất **60 ngày** trước để bạn tải két về (app
  có xuất két).
- Dịch vụ miễn phí, cung cấp "như hiện có". Trong phạm vi luật cho phép, chúng tôi không chịu trách
  nhiệm về mất mát dữ liệu hay thiệt hại phát sinh từ việc dùng dịch vụ.
- Điều khoản có thể được sửa; bản mới đăng ở địa chỉ này, thay đổi quan trọng được báo trong app
  trước khi áp dụng.

## 5. Liên hệ

Bảo mật: `SECURITY.md`. Khác: mở issue trên GitHub (đừng đưa 12 từ, mật khẩu hay dữ liệu riêng
vào đó).

---

# Terms of service and privacy — KetKin

*Version 2026-12-10.*

KetKin (https://ketkin.app, bot @KetKinAppBot) is an end-to-end encrypted vault inside Telegram,
open source under AGPL-3.0 (https://github.com/ketkin-dev/ketkin). By using it you agree to the
following.

**1. Service.** Your vault is encrypted on your device; the server only stores ciphertext and
**nobody, including the operator, can read it**. **Your 12 recovery words are the only key** — if
you lose them (and no device still has the vault open), nobody can recover your data. KetKin is
free; the storage limit and the per-file limit are shown in the app (Settings → Storage). If a vault
is over the limit (for example after the limit changes), anything above it is only **temporarily
locked** — kept intact on the server, but it cannot be downloaded and no new files can be uploaded;
notes and very small files are never locked. Deleting files to get under the limit unlocks it
immediately. This is an early service on a single server: we keep encrypted backups and try to
stay up, but **we do not guarantee uptime**; keep originals of important files elsewhere.

**2. Privacy.** Vault contents (notes, files, names, folders) are encrypted on your device. **The
server does not store your Telegram ID** — it is used only when the account is created, to limit
mass sign-ups, then discarded. The server also sees technical metadata (rounded storage size, file
count, write times, IP addresses); the full list is in `server/README.md`, "Known limits".
**Cloudflare:** ketkin.app and the API (api.ketkin.app) run behind Cloudflare to absorb
denial-of-service attacks. Cloudflare sees IP addresses, times and sizes of connections and — since
HTTPS terminates at their edge — what the app sends to the server: the vault and files **already
encrypted** (unreadable), and the Telegram data (including the Telegram ID) sent once when an
account is created. Cloudflare's privacy policy applies: https://www.cloudflare.com/privacypolicy/
**Leaked password check** (only when you tap it — in an account item or in Settings): the app hashes
the password (SHA-1) on your device and sends **the first 5 characters of the hash** to Have I Been
Pwned's Pwned Passwords service (api.pwnedpasswords.com); the match is done on your device. The
service never receives the password, login, item name or vault code, but sees the IP address and
time like any connection. Their privacy policy: https://haveibeenpwned.com/Privacy — nothing is sent
unless you tap it. **2FA codes:** 2FA keys live inside account items, encrypted like passwords — the
server cannot see them; codes are computed on your device without network. Importing from Google
Authenticator and exporting to other apps (reading / drawing QR codes, `otpauth://` links) happen on
your device and nothing is sent anywhere. **Export QR codes and links contain the keys
unencrypted**: anyone who sees or photographs them can generate your codes — open them only in
private, never send them, and delete any screenshots afterwards. **Camera and pictures** (only when
you tap scan / pick a QR picture): the Telegram camera is opened by Telegram and KetKin only
receives the text in the QR code; a browser camera (e.g. a webcam) asks for your permission first;
camera frames and pictures are read on your device, **never uploaded or stored**. No microphone or
location is used. **CSV password import** (from a browser or another password manager): the file is
read on your device and never uploaded; items are encrypted before syncing like any other item. An
exported CSV holds passwords **unencrypted** — delete it after importing. **Deleting your vault**
removes the vault, files and account at once; encrypted backups expire within about 5 weeks. We do
not sell or share data for advertising and there are no trackers or ads. Requests from authorities
can only obtain what is listed here — vault contents cannot be decrypted.

**3. Do not use KetKin to** store or distribute illegal content (in particular child sexual abuse
material), attack, overload or probe the server without authorization (to report a vulnerability see
`SECURITY.md`), mass-create accounts, evade limits or resell the service. We may close accounts that
do. We cannot read vaults and do not moderate their contents; we act only on other evidence (such
as attacks on the server).

**4. Shutdown and liability.** If we ever shut the service down we will announce it in the app at
least **60 days** in advance so you can export your vault. The service is free and provided "as
is"; to the extent the law allows, we are not liable for data loss or damages arising from its use.
These terms may change; the new version is published here and material changes are announced in
the app first.

**5. Contact.** Security: `SECURITY.md`. Anything else: a GitHub issue (never post your 12 words,
passwords or private data there).
