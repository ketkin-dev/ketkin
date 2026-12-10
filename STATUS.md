# KetKin — trạng thái

Cập nhật: 2026-12-10.

KetKin đang chạy ở https://ketkin.app và trong Telegram (@KetKinAppBot), chuẩn bị ra mắt.
Miễn phí: mỗi tài khoản 2GB, mỗi file tối đa 300MB.

## Tính năng

- Mã hóa đầu-cuối trên máy người dùng; server chỉ giữ bản đã mã hóa. 12 từ khóa để khôi phục.
- Ghi chú, tài khoản và mật khẩu, ảnh, video, tài liệu; thư mục, tìm kiếm, dạng danh sách / lưới.
- Mã 2 lớp (2FA): mã 6 số như Google Authenticator; thêm bằng khóa, quét mã QR, nhập từ Google
  Authenticator; xuất sang app khác.
- Mật khẩu: tạo mật khẩu mạnh, kiểm tra mật khẩu bị lộ (Have I Been Pwned, k-anonymity, chỉ khi
  bấm), nhập từ file CSV của trình duyệt / app quản lý mật khẩu khác.
- Đồng bộ nhiều máy; mở két bằng vân tay / Face ID (trong Telegram); tự khóa.
- Gửi tự hủy: gửi mục trong két qua link chỉ mở được 1 lần; chưa ai mở thì tự hủy sau thời hạn chọn.
- Tiếng Việt và tiếng Anh.

## Kiểm chứng

- Bản phát hành: mỗi bản build có danh sách mã băm trong `release/`; ai cũng build lại và so được
  (`RELEASE.md`). GitHub Action `verify-live.yml` so bản đang chạy ở https://ketkin.app.
- Kiểm thử: xem mục "Kiểm thử" trong `README.md` (app) và `server/README.md` (server).

## Mốc chính

| Ngày | Thay đổi |
|---|---|
| 2026-12-09 | Gói miễn phí 2GB |
| 2026-12-08 | Mã 2 lớp: màn riêng, nhập từ / xuất sang Google Authenticator, đọc mã QR từ ảnh và camera |
| 2026-12-08 | Nhập mật khẩu từ CSV, tạo mật khẩu mạnh, kiểm tra mật khẩu bị lộ |
| 2026-12-08 | Tải file lớn theo phần; trang giới thiệu có ảnh app thật và câu hỏi thường gặp |
| 2026-12-06 | Mở két bằng vân tay / Face ID; gửi tự hủy; tải file về trên điện thoại |
| 2026-12-05 | Đưa lên https://ketkin.app và https://api.ketkin.app; đồng bộ nhiều máy; tiếng Anh đầy đủ |
| 2026-12-04 | Mã nguồn mở (AGPL-3.0); mã băm cho mỗi bản build; đăng nhập bằng khóa sinh từ 12 từ |
| 2026-12-04 | Argon2id + 12 từ chuẩn BIP39 |
