import { useEffect, useState } from 'react';
import { Download, Loader2, ShieldCheck, AlertTriangle, Check, ArrowLeft, Flame, Copy, Eye } from 'lucide-react';
import { onHandoffPage, openHandoff, parseHandoffHash, type HandoffFile } from '../lib/handoff';
import { dropHandoff, fetchHandoff } from '../lib/sync';
import { BOT_URL } from './Landing';

/**
 * 2 trang nhận bản mã hóa dùng một lần (lib/handoff.ts):
 *
 *  - /dl#<id>.<khóa> — mở trong Chrome / Safari từ KetKin trên điện thoại (Telegram không cho web app
 *    tải file về máy). Tự tải + giải mã ngay.
 *  - /s#<id>.<khóa>  — "Gửi tự hủy": người khác gửi cho bạn. CHỈ tải khi bấm "Mở" (để công cụ xem
 *    trước link của Zalo / Facebook… không làm mất lượt mở duy nhất). Server xóa ngay khi gửi đi.
 *
 * Khóa nằm sau dấu # nên không bao giờ tới server; giải mã ngay trên máy người mở.
 */

const isShare = location.pathname === '/s';

// đọc link MỘT lần lúc nạp trang, rồi xóa khóa khỏi thanh địa chỉ / lịch sử trình duyệt.
// CHỈ ở /dl, /s: trang chính trong Telegram còn cần #tgWebAppData (lib/sync.ts).
const link = onHandoffPage ? parseHandoffHash(location.hash) : null;
if (onHandoffPage && (location.hash || location.search)) history.replaceState(null, '', location.pathname);

function saveOne(f: HandoffFile) {
  const url = URL.createObjectURL(f.blob);
  const a = document.createElement('a');
  a.href = url;
  // điện thoại tải vào 1 thư mục Download phẳng: ghép thư mục trong két vào tên (122 - ảnh.jpg)
  a.download = (f.dir ? `${f.dir.replace(/\//g, ' - ')} - ` : '') + f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const fmt = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

type Got = { files: HandoffFile[]; msg: string };

// server chỉ trả bản mã hóa MỘT lần → tải đúng 1 lần mỗi lần nạp trang (React dev chạy effect 2 lần;
// lần 2 dùng lại kết quả lần 1 thay vì gọi server và nhận 404)
let loading: Promise<Got> | null = null;
const loadOnce = (l: { id: string; key: string }) => (loading ??= fetchHandoff(l.id).then((d) => openHandoff(d, l.key)));

export default function Handoff({ lang }: { lang: 'vi' | 'en' }) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const [got, setGot] = useState<Got | null>(null);
  const [err, setErr] = useState(link ? '' : 'bad');
  // /s: chưa bấm "Mở" thì chưa tải gì
  const [opening, setOpening] = useState(!isShare);
  const [saved, setSaved] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!link || !opening) return;
    let cancelled = false;
    (async () => {
      try {
        const out = await loadOnce(link);
        if (cancelled) return;
        dropHandoff(link.id); // server đã tự xóa khi gửi; gọi thêm cho chắc (bản server cũ)
        setGot(out);
      } catch (e) {
        if (!cancelled) setErr((e as { status?: number })?.status === 404 ? 'expired' : 'bad');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [opening]);

  const files = got?.files ?? [];
  const saveAll = async () => {
    for (let i = 0; i < files.length; i++) {
      saveOne(files[i]);
      setSaved((s) => new Set(s).add(i));
      // giãn nhịp để trình duyệt không chặn loạt tải xuống
      if (i < files.length - 1) await new Promise((r) => setTimeout(r, 600));
    }
  };
  const copyMsg = async () => {
    try {
      await navigator.clipboard.writeText(got?.msg ?? '');
      setCopied(true);
    } catch {
      /* trình duyệt chặn clipboard: vẫn chọn chữ bằng tay được */
    }
  };

  const expiredText = isShare
    ? t(
        'Link này đã được mở rồi hoặc đã hết hạn — nội dung đã tự hủy. Nhờ người gửi tạo link mới.',
        'This link was already opened or has expired — the content has self-destructed. Ask the sender for a new link.'
      )
    : t(
        'Link đã hết hạn (quá 10 phút) hoặc đã dùng. Quay lại KetKin trong Telegram và bấm tải lại.',
        'This link has expired (over 10 minutes) or was already used. Go back to KetKin in Telegram and download again.'
      );
  const badText = isShare
    ? t('Link không đúng hoặc bị thiếu một phần. Nhờ người gửi gửi lại nguyên link.', 'This link is invalid or incomplete. Ask the sender to send the full link again.')
    : t('Link không đúng hoặc đã bị sửa. Quay lại KetKin trong Telegram và bấm tải lại.', 'This link is invalid or was altered. Go back to KetKin in Telegram and download again.');

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-md px-4 py-6">
        <h1 className="mb-1 flex items-center gap-2 font-title text-[1.4rem] font-semibold text-text-light">
          {isShare && <Flame size={22} className="text-danger" />}
          {isShare ? t('Tin nhắn tự hủy', 'Self-destructing message') : t('Tải file từ KetKin', 'Download from KetKin')}
        </h1>
        <p className="mb-4 flex items-start gap-1.5 text-[0.78rem] leading-snug text-text-dark">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-primary-light" />
          {isShare
            ? t(
                'Ai đó gửi bạn nội dung qua KetKin. Nội dung mã hóa đầu-cuối, chỉ giải mã trên máy này — và chỉ xem được MỘT lần.',
                'Someone sent you something via KetKin. It is end-to-end encrypted, decrypted only on this device — and can be viewed ONCE.'
              )
            : t(
                'Giải mã ngay trên điện thoại này bằng khóa dùng một lần. Server chỉ giữ bản mã hóa và đã xóa nó.',
                'Decrypted on this phone with a one-time key. The server only held an encrypted copy and has deleted it.'
              )}
        </p>

        {err ? (
          <div className="flex items-start gap-2 rounded-xl border border-line bg-well px-3 py-3 text-[0.82rem] text-text-main">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
            {err === 'expired' ? expiredText : badText}
          </div>
        ) : !opening ? (
          <div className="rounded-xl border border-line bg-well px-3 py-4">
            <p className="mb-3 text-[0.84rem] leading-snug text-text-main">
              {t(
                'Bấm "Mở" khi bạn sẵn sàng đọc. Mở xong, nội dung bị xóa khỏi server ngay — tải lại trang hay mở link lần nữa đều không còn.',
                'Tap "Open" when you are ready to read. Once opened, it is deleted from the server — reloading or opening the link again will show nothing.'
              )}
            </p>
            <button onClick={() => setOpening(true)} className="kk-pill-btn kk-sel-export h-auto w-full justify-center py-3 text-[0.92rem]">
              <Eye size={17} /> {t('Mở (chỉ 1 lần)', 'Open (once only)')}
            </button>
          </div>
        ) : !got ? (
          <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-4 text-[0.82rem] text-text-dark">
            <Loader2 size={15} className="animate-spin" /> {t('Đang tải và giải mã…', 'Downloading and decrypting…')}
          </div>
        ) : (
          <>
            {isShare && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-[color:var(--c-danger-line)] bg-[color:var(--c-danger-tint)] px-3 py-2.5 text-[0.78rem] leading-snug text-text-main">
                <Flame size={15} className="mt-0.5 shrink-0 text-danger" />
                {t(
                  'Đã xóa khỏi server. Đóng trang này là mất — chép hoặc tải những gì cần ngay bây giờ.',
                  'Deleted from the server. Closing this page loses it — copy or download what you need now.'
                )}
              </div>
            )}
            {got.msg && (
              <div className="mb-3 rounded-xl border border-line bg-well p-3">
                <pre className="mb-2 max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-words font-body text-[0.86rem] leading-relaxed text-text-light select-text">
                  {got.msg}
                </pre>
                <button onClick={() => void copyMsg()} className="kk-pill-btn">
                  {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? t('Đã chép', 'Copied') : t('Chép nội dung', 'Copy text')}
                </button>
              </div>
            )}
            {files.length > 1 && (
              <button onClick={() => void saveAll()} className="kk-pill-btn kk-sel-export mb-3 h-auto w-full justify-center py-3 text-[0.92rem]">
                <Download size={17} /> {t(`Tải tất cả (${files.length} file)`, `Download all (${files.length} files)`)}
              </button>
            )}
            <div className="flex flex-col gap-2">
              {files.map((f, i) => (
                <div key={i} className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[0.84rem] font-medium text-text-light">{f.name}</div>
                    <div className="truncate text-[0.7rem] text-text-dark">
                      {f.dir ? `${f.dir} · ` : ''}
                      {fmt(f.blob.size)}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      saveOne(f);
                      setSaved((s) => new Set(s).add(i));
                    }}
                    className={`kk-pill-btn shrink-0 ${files.length === 1 ? 'kk-sel-export' : ''}`}
                  >
                    {saved.has(i) ? <Check size={15} /> : <Download size={15} />} {saved.has(i) ? t('Đã tải', 'Saved') : t('Tải', 'Save')}
                  </button>
                </div>
              ))}
            </div>
            {files.length > 0 && (
              <p className="mt-4 text-[0.74rem] leading-snug text-text-dark">
                {t('Trên điện thoại, file nằm trong thư mục Download (Tải về).', "On a phone, files go to the Download folder.")}
              </p>
            )}
          </>
        )}

        {isShare ? (
          // người nhận chưa chắc có KetKin: mời dùng thử (link có nguồn "share" để đếm)
          <div className="mt-6 rounded-xl border border-line px-3 py-3 text-center">
            <p className="mb-2.5 text-[0.8rem] leading-snug text-text-dark">
              {t(
                'Muốn cất ghi chú, mật khẩu, ảnh riêng tư hay gửi tin tự hủy như thế này?',
                'Want to keep private notes, passwords and photos — or send self-destructing messages like this?'
              )}
            </p>
            <a href={`${BOT_URL}?startapp=share`} className="kk-pill-btn kk-sel-export h-auto w-full justify-center py-3 text-[0.9rem] no-underline">
              <ShieldCheck size={17} /> {t('Dùng KetKin miễn phí', 'Try KetKin for free')}
            </a>
          </div>
        ) : (
          // về lại Telegram: KetKin vẫn mở sẵn ở đó (mở trình duyệt không đóng Mini App)
          <a href={BOT_URL} className="kk-pill-btn mt-5 h-auto w-full justify-center py-3 text-[0.9rem] no-underline">
            <ArrowLeft size={17} /> {t('Quay lại KetKin trong Telegram', 'Back to KetKin in Telegram')}
          </a>
        )}
      </div>
    </div>
  );
}
