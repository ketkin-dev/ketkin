import { useEffect, useState } from 'react';
import { Download, Loader2, ShieldCheck, AlertTriangle, Check, ArrowLeft } from 'lucide-react';
import { openHandoff, parseHandoffHash, type HandoffFile } from '../lib/handoff';
import { dropHandoff, fetchHandoff } from '../lib/sync';
import { BOT_URL } from './Landing';

/**
 * Trang /dl — mở trong Chrome / Safari từ KetKin trên điện thoại (Telegram không cho web app tải
 * file về máy). Link dạng /dl#<id>.<khóa>: lấy bản mã hóa theo id, giải mã bằng khóa sau dấu #
 * (không bao giờ gửi lên server), rồi tải file về máy như một trang web bình thường.
 */

/** Đang ở trang /dl (App.tsx chọn trang theo cái này). */
export const onHandoffPage = location.pathname === '/dl';

// đọc link MỘT lần lúc nạp trang, rồi xóa khóa khỏi thanh địa chỉ / lịch sử trình duyệt.
// CHỈ ở /dl: trang chính trong Telegram còn cần #tgWebAppData (lib/sync.ts).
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

export default function Handoff({ lang }: { lang: 'vi' | 'en' }) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const [files, setFiles] = useState<HandoffFile[] | null>(null);
  const [err, setErr] = useState(link ? '' : 'bad');
  const [saved, setSaved] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!link) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchHandoff(link.id);
        const out = await openHandoff(data, link.key);
        if (cancelled) return;
        dropHandoff(link.id); // đã có trong máy → xóa bản trên server ngay
        setFiles(out);
      } catch (e) {
        if (!cancelled) setErr((e as { status?: number })?.status === 404 ? 'expired' : 'bad');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveAll = async () => {
    if (!files) return;
    for (let i = 0; i < files.length; i++) {
      saveOne(files[i]);
      setSaved((s) => new Set(s).add(i));
      // giãn nhịp để trình duyệt không chặn loạt tải xuống
      if (i < files.length - 1) await new Promise((r) => setTimeout(r, 600));
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-md px-4 py-6">
        <h1 className="mb-1 font-title text-[1.4rem] font-semibold text-text-light">{t('Tải file từ KetKin', 'Download from KetKin')}</h1>
        <p className="mb-4 flex items-start gap-1.5 text-[0.78rem] leading-snug text-text-dark">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-primary-light" />
          {t(
            'Giải mã ngay trên điện thoại này bằng khóa dùng một lần. Server chỉ giữ bản mã hóa và đã xóa nó.',
            'Decrypted on this phone with a one-time key. The server only held an encrypted copy and has deleted it.'
          )}
        </p>

        {err ? (
          <div className="flex items-start gap-2 rounded-xl border border-line bg-well px-3 py-3 text-[0.82rem] text-text-main">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
            {err === 'expired'
              ? t(
                  'Link đã hết hạn (quá 10 phút) hoặc đã dùng. Quay lại KetKin trong Telegram và bấm tải lại.',
                  'This link has expired (over 10 minutes) or was already used. Go back to KetKin in Telegram and download again.'
                )
              : t('Link không đúng hoặc đã bị sửa. Quay lại KetKin trong Telegram và bấm tải lại.', 'This link is invalid or was altered. Go back to KetKin in Telegram and download again.')}
          </div>
        ) : !files ? (
          <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-4 text-[0.82rem] text-text-dark">
            <Loader2 size={15} className="animate-spin" /> {t('Đang tải và giải mã…', 'Downloading and decrypting…')}
          </div>
        ) : (
          <>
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
            <p className="mt-4 text-[0.74rem] leading-snug text-text-dark">
              {t(
                'File nằm trong thư mục Download (Tải về) của điện thoại.',
                "Files go to your phone's Download folder."
              )}
            </p>
          </>
        )}

        {/* về lại Telegram: KetKin vẫn mở sẵn ở đó (mở trình duyệt không đóng Mini App) */}
        <a
          href={BOT_URL}
          className="kk-pill-btn mt-5 h-auto w-full justify-center py-3 text-[0.9rem] no-underline"
        >
          <ArrowLeft size={17} /> {t('Quay lại KetKin trong Telegram', 'Back to KetKin in Telegram')}
        </a>
      </div>
    </div>
  );
}
