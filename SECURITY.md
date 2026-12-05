# Báo lỗ hổng bảo mật / Reporting a vulnerability

*English below.*

KetKin là két mã hóa đầu-cuối: một lỗi bảo mật có thể làm lộ dữ liệu của người dùng thật.
Cảm ơn bạn đã dành thời gian tìm và báo riêng.

## Cách báo

**Báo riêng, đừng mở issue công khai.** Dùng nút báo lỗ hổng riêng của GitHub:

👉 https://github.com/ketkin-dev/ketkin/security/advisories/new

Chỉ người báo và người duy trì dự án đọc được. Nên có:

- lỗi nằm ở đâu (file, hàm, endpoint) và ảnh hưởng gì;
- các bước tái hiện, hoặc đoạn mã thử (proof of concept);
- phiên bản: commit, hoặc root hash trong `release/release-manifest.json`.

Chúng tôi cố gắng trả lời trong **7 ngày**, cùng bạn thống nhất cách sửa và thời điểm công bố.
Bạn muốn thì tên bạn được ghi trong phần cảm ơn của bản sửa.

## Phạm vi

Đáng báo nhất:

- **Mã hóa phía máy người dùng** (`src/lib/crypto.ts`, `src/lib/vaultStore.ts`): lấy được nội
  dung két, khóa két, 12 từ hay mật khẩu mà không có chúng; dùng sai AES-GCM, Argon2id, nonce, AAD.
- **Đăng nhập và đồng bộ** (`server/`, `src/lib/sync.ts`): vào được tài khoản người khác, đọc /
  ghi / xóa két hay file của người khác, vượt giới hạn tạo tài khoản, làm server lộ ID Telegram.
- **Trang web**: XSS, vượt được Content-Security-Policy, cách nào khiến https://ketkin.app phát mã
  khác với mã nguồn mà công cụ kiểm tra mã băm (`scripts/verify-release.mjs`) không phát hiện.
- **Thanh toán** (`server/src/plans.js`, `server/src/routes/billing.js`, `server/src/routes/telegram.js`):
  lên gói mà không trả tiền, tải được file đang bị khóa, giả webhook Telegram, làm lộ ID Telegram
  của người trả cho người khác.
- **Hạ tầng của bản chính thức** (ketkin.app, api.ketkin.app): cấu hình sai làm lộ dữ liệu.

Đã biết, đã ghi trong tài liệu (không cần báo lại, trừ khi bạn tìm được cách khai thác tệ hơn
mô tả): danh sách metadata server còn thấy và các giới hạn trong `server/README.md` (mục "Giới
hạn đã biết" — trong đó: két trả phí được nối với ID Telegram người trả để hoàn tiền) và
`RELEASE.md` (mục "Giới hạn").

## Xin đừng

- thử trên két / tài khoản của người khác — hãy tự chạy server riêng (xem `server/README.md`)
  hoặc dùng tài khoản của chính bạn;
- tấn công từ chối dịch vụ, gửi spam, tạo hàng loạt tài khoản trên api.ketkin.app;
- lừa đảo / dò hỏi người dùng, người duy trì dự án hay nhà cung cấp hạ tầng.

Nghiên cứu thiện chí theo đúng các điều trên thì chúng tôi không truy cứu.

---

## English

KetKin is an end-to-end encrypted vault; a security bug can expose real users' data. Thank you
for reporting privately.

**Do not open a public issue.** Use GitHub's private vulnerability reporting:
https://github.com/ketkin-dev/ketkin/security/advisories/new — include where the bug is, its
impact, steps or a proof of concept, and the version (commit or the root hash from
`release/release-manifest.json`). We aim to reply within **7 days** and agree on a fix and a
disclosure date with you; you will be credited if you wish.

**Most wanted:** breaking the client-side encryption (`src/lib/crypto.ts`, `src/lib/vaultStore.ts`);
accessing, changing or deleting another account's vault or files, or leaking Telegram IDs
(`server/`, `src/lib/sync.ts`); getting a paid plan without paying, downloading locked files or
forging Telegram payment webhooks; XSS or CSP bypasses; any way for https://ketkin.app to serve code
that differs from the source without `scripts/verify-release.mjs` noticing; misconfiguration of
the official deployment that exposes data. Known limitations are documented in
`server/README.md` and `RELEASE.md` (including: paid vaults are linked to the payer's Telegram ID
so refunds are possible).

**Please don't** test against other people's vaults or accounts (run your own server instead),
run denial-of-service or mass sign-ups against api.ketkin.app, or social-engineer anyone.
Good-faith research within these rules will not be pursued.
