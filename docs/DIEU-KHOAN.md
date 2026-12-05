# Điều khoản dịch vụ, hoàn tiền và quyền riêng tư — KetKin

*Phiên bản 2026-12-05 · giai đoạn bán thử. English below.*

KetKin (https://ketkin.app, bot @KetKinAppBot) là két mã hóa đầu-cuối chạy trong Telegram. Mã
nguồn mở (AGPL-3.0): https://github.com/ketkin-dev/ketkin. Dùng KetKin nghĩa là bạn đồng ý các
điều dưới đây.

## 1. Dịch vụ

- Két được mã hóa ngay trên máy bạn. Server chỉ giữ dữ liệu đã mã hóa và **không ai — kể cả
  người vận hành — đọc được nội dung két**.
- **12 từ khôi phục là chìa duy nhất.** Mất 12 từ (và không còn máy nào đang mở két) thì không ai
  lấy lại được dữ liệu, kể cả khi bạn đang trả tiền. Hãy cất 12 từ cẩn thận.
- Gói miễn phí có hạn mức dung lượng ghi trong app (Cài đặt → Dung lượng). Gói trả phí tăng hạn
  mức. Giới hạn mỗi file cũng ghi ở đó.
- Dịch vụ đang trong giai đoạn bán thử, chạy trên một máy chủ. Chúng tôi cố gắng giữ ổn định và
  sao lưu (bản sao lưu cũng đã mã hóa), nhưng **không cam kết thời gian hoạt động**. Nên giữ bản
  gốc của những file quan trọng ở nơi khác.

## 2. Gói trả phí và thanh toán

- Trả bằng **Telegram Stars** ngay trong Telegram. Giá hiện tại ghi trong app trước khi bạn bấm trả.
- **Gói tháng tự gia hạn** mỗi 30 ngày cho tới khi bạn hủy. Hủy trong Telegram: Cài đặt → Ngôi sao
  (Stars) → chọn gói đang đăng ký → Hủy. Hủy thì gói vẫn dùng tới hết kỳ đã trả.
- **Gói năm** trả một lần cho 365 ngày, không tự gia hạn.
- Trả thêm khi gói còn hạn thì thời hạn được **cộng dồn**, không mất ngày nào.
- Xóa két trong app thì gói tháng đang tự gia hạn được hủy luôn. Thời hạn còn lại không đổi ra tiền.
- Chúng tôi có thể đổi giá cho lần mua / kỳ gia hạn sau; giá mới hiện trong app trước khi áp dụng.
  Telegram báo trước cho gói đang đăng ký theo cách của Telegram.

## 3. Khi hết hạn

**Hết hạn mà chưa gia hạn thì không mất dữ liệu.** Két trở về hạn mức miễn phí:

- file nằm trong hạn mức miễn phí (tính từ file tải lên sớm nhất) dùng bình thường;
- phần vượt hạn mức bị **tạm khóa**: vẫn nằm nguyên trên server, không tải về được, không tải thêm
  file mới được; ghi chú và file rất nhỏ không bị khóa;
- gia hạn, hoặc xóa bớt file xuống dưới hạn mức, là mở lại ngay.

Chúng tôi không tự xóa phần bị khóa. Nếu sau này cần dọn dữ liệu bỏ quá lâu, sẽ báo trong app và
cho ít nhất **90 ngày** để gia hạn hoặc tải về trước.

## 4. Hoàn tiền

- Trong **14 ngày** kể từ lần trả (lần mua đầu hoặc một kỳ gia hạn), bạn được hoàn đủ số Stars
  của lần trả đó, không cần nêu lý do. Mỗi người được hoàn theo cách này tối đa một lần cho mỗi gói.
- Lỗi do phía chúng tôi (trừ tiền mà gói không lên, trừ hai lần, dịch vụ ngừng hẳn) thì hoàn kể cả
  sau 14 ngày.
- Cách yêu cầu: nhắn **/paysupport** cho @KetKinAppBot, gửi mã giao dịch (có trong tin nhắn biên
  nhận của Telegram) và vấn đề gặp phải. Chúng tôi trả lời trong vòng 7 ngày.
- Stars được trả về tài khoản Telegram đã trả. Gói bị trừ đúng thời hạn của lần trả được hoàn; nếu
  két đang vượt hạn mức thì phần vượt bị tạm khóa như mục 3.
- Thanh toán do Telegram xử lý. Vấn đề về Stars (mua Stars, khiếu nại với Telegram) theo điều khoản
  của Telegram: https://telegram.org/tos/stars

## 5. Quyền riêng tư

- **Nội dung két** (ghi chú, file, tên file, thư mục): mã hóa trên máy bạn, server không đọc được.
- **Tài khoản miễn phí**: server không lưu ID Telegram của bạn. ID chỉ được dùng lúc tạo tài khoản
  để chống tạo hàng loạt, rồi bỏ đi.
- **Khi bạn trả tiền**: để hoàn tiền và xử lý khiếu nại được, server lưu **mã giao dịch, ID
  Telegram người trả, gói, số Stars, thời điểm**, kèm mã két đã mua gói. Vậy là với két trả phí, người
  vận hành biết ID Telegram nào sở hữu két đó (vẫn không đọc được nội dung). Ai cần ẩn danh cả với
  người vận hành thì nên dùng gói miễn phí hoặc tự chạy server riêng (mã nguồn mở).
- Server còn thấy một số thông tin kỹ thuật: dung lượng đã làm tròn, số file, thời điểm ghi, địa chỉ
  IP khi kết nối. Danh sách đầy đủ: `server/README.md`, mục "Giới hạn đã biết".
- **Xóa két** (Cài đặt → Xóa két, cần 12 từ hoặc máy đang mở): xóa ngay két, file, bản ghi gói và
  tài khoản trên server; bản sao lưu đã mã hóa tự hết hạn trong khoảng 5 tuần. Bản ghi giao dịch
  được giữ lại (Telegram cần để hoàn tiền / khiếu nại) nhưng **xóa liên kết tới két**.
- Chúng tôi không bán, không chia sẻ dữ liệu với bên thứ ba để quảng cáo. Không có công cụ theo dõi
  hay quảng cáo trong app. Thanh toán đi qua Telegram, theo chính sách riêng tư của Telegram.
- Cơ quan có thẩm quyền yêu cầu dữ liệu: chúng tôi chỉ có những gì liệt kê ở trên — nội dung két
  không giải mã được.

## 6. Không được dùng KetKin để

- lưu, phát tán nội dung trái pháp luật, đặc biệt nội dung xâm hại trẻ em;
- tấn công, làm quá tải, dò lỗ hổng trái phép trên server (báo lỗ hổng: xem `SECURITY.md`);
- tạo hàng loạt tài khoản, lách hạn mức, bán lại dịch vụ.

Vi phạm thì chúng tôi có thể khóa tài khoản. Chúng tôi không đọc được nội dung két nên không kiểm
duyệt nội dung; chỉ xử lý khi có căn cứ khác (ví dụ hành vi tấn công server).

## 7. Ngừng dịch vụ, trách nhiệm

- Nếu ngừng hẳn dịch vụ, chúng tôi báo trong app và qua bot ít nhất **60 ngày** trước để bạn tải
  két về (app có xuất két), và hoàn Stars cho thời hạn trả phí chưa dùng.
- Dịch vụ cung cấp "như hiện có". Trong phạm vi luật cho phép, trách nhiệm của chúng tôi với mỗi
  người dùng không vượt quá số Stars người đó đã trả trong 12 tháng gần nhất.
- Điều khoản có thể được sửa; bản mới đăng ở địa chỉ này, thay đổi quan trọng được báo trong app
  trước khi áp dụng. Lịch sử sửa đổi xem trên GitHub.

## 8. Liên hệ

Thanh toán: nhắn **/paysupport** cho @KetKinAppBot. Bảo mật: `SECURITY.md`. Khác: mở issue trên
GitHub (đừng đưa 12 từ, mật khẩu hay dữ liệu riêng vào đó).

---

# Terms of service, refunds and privacy — KetKin

*Version 2026-12-05 · trial sales period.*

KetKin (https://ketkin.app, bot @KetKinAppBot) is an end-to-end encrypted vault inside Telegram,
open source under AGPL-3.0 (https://github.com/ketkin-dev/ketkin). By using it you agree to the
following.

**1. Service.** Your vault is encrypted on your device; the server only stores ciphertext and
**nobody, including the operator, can read it**. **Your 12 recovery words are the only key** — if
you lose them (and no device still has the vault open), nobody can recover your data, paid plan or
not. The free plan's storage limit and the per-file limit are shown in the app (Settings →
Storage). This is a trial period on a single server: we keep encrypted backups and try to stay up,
but **we do not guarantee uptime**; keep originals of important files elsewhere.

**2. Paid plans.** Paid with **Telegram Stars** inside Telegram; the current price is shown before
you pay. **Monthly plans auto-renew** every 30 days until cancelled (Telegram: Settings → Stars →
your subscription → Cancel); you keep the plan until the paid period ends. **Yearly plans** are a
one-time payment for 365 days. Paying while a plan is active **adds** the time. Deleting your vault
cancels any auto-renewing plan; remaining time is not paid out. Prices may change for future
purchases and renewals; new prices are shown in the app first.

**3. When a plan lapses, nothing is deleted.** The vault falls back to the free limit: files within
the free limit (oldest uploads first) work normally; anything above it is **temporarily locked** —
kept intact on the server, but it cannot be downloaded and no new files can be uploaded; notes and
very small files are never locked. Renewing, or deleting files to get under the limit, unlocks it
immediately. We do not delete locked data; should long-abandoned data ever need cleaning up, we
will announce it in the app with at least **90 days** to renew or download first.

**4. Refunds.** Within **14 days** of a payment (first purchase or a renewal) you get the Stars of
that payment back, no questions asked — once per plan per person. If the fault is ours (charged but
no plan, charged twice, service shut down) we refund after 14 days too. To ask, send **/paysupport**
to @KetKinAppBot with the transaction ID from Telegram's receipt message; we reply within 7 days.
Stars return to the paying Telegram account and the plan loses that payment's period (anything over
the limit is then locked as in section 3). Payments are processed by Telegram; Stars themselves are
governed by https://telegram.org/tos/stars

**5. Privacy.** Vault contents (notes, files, names, folders) are encrypted on your device. **Free
accounts:** the server does not store your Telegram ID — it is used only when the account is
created, to limit mass sign-ups, then discarded. **Paid accounts:** to handle refunds and disputes
the server stores **the transaction ID, the payer's Telegram ID, the plan, the amount and the time**
together with the vault code that bought the plan — so for paid vaults the operator knows which
Telegram ID owns the vault (still without being able to read it). If you need anonymity even from
the operator, use the free plan or run your own server. The server also sees technical metadata
(rounded storage size, file count, write times, IP addresses); the full list is in
`server/README.md`, "Known limits". **Deleting your vault** removes the vault, files, plan record and
account at once; encrypted backups expire within about 5 weeks. Payment records are kept (Telegram
needs them for refunds and disputes) but **unlinked from the vault**. We do not sell or share data
for advertising and there are no trackers or ads. Requests from authorities can only obtain what is
listed here — vault contents cannot be decrypted.

**6. Do not use KetKin to** store or distribute illegal content (in particular child sexual abuse
material), attack, overload or probe the server without authorization (to report a vulnerability see
`SECURITY.md`), mass-create accounts, evade limits or resell the service. We may close accounts that
do. We cannot read vaults and do not moderate their contents; we act only on other evidence (such
as attacks on the server).

**7. Shutdown and liability.** If we ever shut the service down we will announce it in the app and
through the bot at least **60 days** in advance so you can export your vault, and refund Stars for
unused paid time. The service is provided "as is"; to the extent the law allows, our liability to
any user is limited to the Stars that user paid in the previous 12 months. These terms may change;
the new version is published here and material changes are announced in the app first. History is
on GitHub.

**8. Contact.** Payments: **/paysupport** to @KetKinAppBot. Security: `SECURITY.md`. Anything else:
a GitHub issue (never post your 12 words, passwords or private data there).
