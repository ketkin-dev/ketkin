/**
 * Câu hỏi thường gặp — MỘT nguồn cho cả trang giới thiệu (Landing.tsx) lẫn khối JSON-LD
 * FAQPage mà build gắn tĩnh vào index.html (vite.config.ts) để máy tìm kiếm đọc được không cần JS.
 * Mọi câu trả lời phải đúng với app + server đang chạy — không hứa điều chưa làm.
 * Không nhắc tính năng không công khai.
 */
export interface FaqItem {
  q: { vi: string; en: string };
  a: { vi: string; en: string };
}

export const FAQ: FaqItem[] = [
  {
    q: { vi: 'KetKin có miễn phí không?', en: 'Is KetKin free?' },
    a: {
      vi: 'Có. Mỗi tài khoản được 2GB miễn phí, mỗi file tối đa 300MB.',
      en: 'Yes. Every account gets 2GB for free, up to 300MB per file.',
    },
  },
  {
    q: { vi: 'Có phải cài thêm app không?', en: 'Do I need to install an app?' },
    a: {
      vi: 'Không. Mở @KetKinAppBot trong Telegram là dùng được ngay, trên điện thoại lẫn máy tính. Trên trình duyệt, vào ketkin.app. Tài khoản đồng bộ được tạo lần đầu qua Telegram (để chặn tài khoản rác); sau đó mở ở đâu cũng được bằng 12 từ khóa.',
      en: 'No. Open @KetKinAppBot in Telegram and start right away, on phone or computer. In a browser, go to ketkin.app. The sync account is created the first time through Telegram (to stop spam accounts); after that you can open it anywhere with your 12 words.',
    },
  },
  {
    q: { vi: 'Các bạn có xem được dữ liệu của tôi không?', en: 'Can you see my data?' },
    a: {
      vi: 'Không. Mọi thứ được mã hóa ngay trên máy bạn trước khi gửi đi. Server chỉ giữ bản đã mã hóa, không có mật khẩu, 12 từ khóa hay khóa két của bạn — nên không mở được, kể cả khi bị yêu cầu.',
      en: 'No. Everything is encrypted on your device before it is sent. The server only keeps the encrypted copy and never has your password, your 12 words or your vault key — so it cannot open it, even if asked to.',
    },
  },
  {
    q: { vi: 'Lưu được những gì?', en: 'What can I store?' },
    a: {
      vi: 'Ghi chú, tài khoản và mật khẩu, mã 2 lớp (2FA) như Google Authenticator, ảnh, video, tài liệu (PDF, Word…), xếp vào thư mục. Ảnh và video xem được ngay trong két.',
      en: 'Notes, accounts and passwords, 2FA codes like Google Authenticator, photos, videos, documents (PDF, Word…), organised in folders. Photos and videos can be viewed right inside the vault.',
    },
  },
  {
    q: { vi: 'Đang dùng trình duyệt / Google Authenticator, chuyển sang được không?', en: 'I use my browser / Google Authenticator — can I move over?' },
    a: {
      vi: 'Được. Mật khẩu: xuất file CSV từ Chrome, Edge, Firefox, Safari, Bitwarden, 1Password… rồi nhập vào KetKin. Mã 2 lớp: trong Google Authenticator chọn "Chuyển tài khoản → Xuất" rồi quét mã QR bằng KetKin. Mọi thứ được đọc ngay trên máy bạn. Muốn rời đi, mã 2 lớp xuất ngược sang Google Authenticator hoặc app khác được.',
      en: 'Yes. Passwords: export a CSV file from Chrome, Edge, Firefox, Safari, Bitwarden, 1Password… and import it into KetKin. 2FA codes: in Google Authenticator choose "Transfer accounts → Export" and scan the QR code with KetKin. Everything is read on your device. If you leave, your 2FA codes can be exported back to Google Authenticator or another app.',
    },
  },
  {
    q: { vi: 'Quên mật khẩu thì sao?', en: 'What if I forget my password?' },
    a: {
      vi: 'Bấm "Quên mật khẩu?", nhập 12 từ khóa rồi đặt mật khẩu mới. Két còn nguyên.',
      en: 'Tap "Forgot the password?", enter your 12 words and set a new password. Your vault stays intact.',
    },
  },
  {
    q: { vi: 'Mất điện thoại hoặc mất tài khoản Telegram thì sao?', en: 'What if I lose my phone or my Telegram account?' },
    a: {
      vi: 'Két vẫn còn trên server dưới dạng mã hóa. Trên máy mới (hoặc tài khoản Telegram mới, hoặc ketkin.app) chọn "Tôi đã có két" và nhập 12 từ khóa. Người nhặt được điện thoại không mở được két nếu không có mật khẩu.',
      en: 'Your vault is still on the server, encrypted. On a new device (or a new Telegram account, or ketkin.app) choose "I already have a vault" and enter your 12 words. Whoever finds your phone cannot open the vault without the password.',
    },
  },
  {
    q: { vi: 'Mất 12 từ khóa thì sao?', en: 'What if I lose my 12 words?' },
    a: {
      vi: 'Nếu còn một máy mở được bằng mật khẩu, mở ra và chuyển dữ liệu sang két mới ngay. Nếu mất cả 12 từ lẫn mọi máy mở được thì két mất vĩnh viễn — không ai khôi phục được, kể cả chúng tôi. Hãy chép 12 từ ra giấy và cất kỹ.',
      en: 'If a device can still open it with a password, open it and move your data to a new vault right away. If you lose both the 12 words and every device that can open it, the vault is gone for good — no one can recover it, not even us. Write the 12 words on paper and keep them safe.',
    },
  },
  {
    q: { vi: 'Dùng trên nhiều máy được không?', en: 'Can I use it on several devices?' },
    a: {
      vi: 'Được. Két được đồng bộ dưới dạng mã hóa. Máy mới mở bằng 12 từ khóa, rồi đặt mật khẩu riêng cho máy đó.',
      en: 'Yes. The vault syncs in encrypted form. A new device opens with the 12 words, then sets its own password.',
    },
  },
];
