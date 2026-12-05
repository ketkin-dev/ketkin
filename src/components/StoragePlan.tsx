import { useCallback, useEffect, useState } from 'react';
import { HardDrive, Lock, RefreshCw, Star } from 'lucide-react';
import * as Sync from '../lib/sync';
import { formatBytes } from '../lib/vaultStore';
import { tg } from '../lib/telegram';

/** Điều khoản dịch vụ + hoàn tiền (bản trong kho mã nguồn). */
const TERMS_URL = 'https://github.com/ketkin-dev/ketkin/blob/main/docs/DIEU-KHOAN.md';

type T = (vi: string, en: string) => string;

const PLAN_NAME: Record<Sync.PlanId, string> = { free: 'Miễn phí', plus: 'Plus', pro: 'Pro' };
const PLAN_NAME_EN: Record<Sync.PlanId, string> = { free: 'Free', plus: 'Plus', pro: 'Pro' };

function fmtDate(ms: number, lang: 'vi' | 'en'): string {
  return new Date(ms).toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtGb(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${Math.round(gb)}GB` : formatBytes(bytes);
}

/**
 * Cài đặt → Dung lượng: gói đang dùng, đã dùng / hạn mức, phần đang tạm khóa (hết hạn chưa
 * gia hạn), và nút mua bằng Telegram Stars. Server chưa bật bán thì chỉ hiện dung lượng.
 */
export default function StoragePlan({ t, lang }: { t: T; lang: 'vi' | 'en' }) {
  const [info, setInfo] = useState<Sync.StorageInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState('');
  // lưu MÃ thông báo, dịch lúc vẽ: t() đổi mỗi lần vẽ, không được làm phụ thuộc của load()
  const [note, setNote] = useState<'' | 'updating' | 'thanks' | 'pending' | 'opened'>('');
  const [err, setErr] = useState<'' | 'load' | 'invoice' | 'failed'>('');

  const load = useCallback(async () => {
    try {
      setInfo(await Sync.getStorage());
      setErr('');
    } catch {
      setErr('load');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    Sync.getStorage().then(
      (i) => alive && setInfo(i),
      () => alive && setErr('load')
    );
    return () => {
      alive = false;
    };
  }, []);

  async function buy(p: Sync.StorageProduct) {
    if (busy) return;
    setBusy(p.id);
    setNote('');
    setErr('');
    try {
      const { link, slug } = await Sync.createInvoice(p.id);
      if (slug && tg.canOpenInvoice()) {
        const status = await tg.openInvoice(slug);
        if (status === 'paid') {
          setNote('updating');
          // Telegram báo server qua webhook, có thể chậm vài giây
          const before = info?.until ?? 0;
          for (let i = 0; i < 6; i++) {
            await new Promise((r) => setTimeout(r, 1500));
            const next = await Sync.getStorage().catch(() => null);
            if (next && (next.until ?? 0) > before) {
              setInfo(next);
              break;
            }
          }
          setNote('thanks');
        } else if (status === 'pending') {
          setNote('pending');
        } else if (status === 'failed') {
          setErr('failed');
        }
      } else {
        // ngoài Telegram (trình duyệt): mở hóa đơn trong app Telegram
        window.open(link, '_blank', 'noopener,noreferrer');
        setNote('opened');
      }
    } catch {
      setErr('invoice');
    } finally {
      setBusy('');
    }
  }

  const noteText = {
    '': '',
    updating: t('Đã thanh toán — đang cập nhật gói…', 'Paid — updating your plan…'),
    thanks: t('Cảm ơn bạn! Gói đã được cập nhật.', 'Thank you! Your plan has been updated.'),
    pending: t('Telegram đang xử lý thanh toán — mở lại mục này sau ít phút.', 'Telegram is processing the payment — reopen this section in a few minutes.'),
    opened: t('Đã mở hóa đơn trong Telegram. Trả xong quay lại đây và bấm Làm mới.', 'The invoice opened in Telegram. After paying, come back and tap Refresh.'),
  }[note];
  const errText = {
    '': '',
    load: t('Chưa lấy được thông tin dung lượng — thử lại sau.', 'Could not load storage info — try again later.'),
    invoice: t('Chưa tạo được hóa đơn — thử lại sau.', 'Could not create the invoice — try again later.'),
    failed: t('Thanh toán không thành công.', 'The payment did not go through.'),
  }[err];

  if (info === undefined && !err) {
    return <p className="text-[0.68rem] text-text-dark">{t('Đang tải…', 'Loading…')}</p>;
  }
  if (!info) {
    return err ? (
      <p className="text-[0.68rem] leading-snug text-danger">{errText}</p>
    ) : (
      <p className="text-[0.68rem] leading-snug text-text-dark">
        {t('Server này chưa có thông tin dung lượng.', 'This server does not report storage yet.')}
      </p>
    );
  }

  const pct = info.quota > 0 ? Math.min(100, Math.round((info.used / info.quota) * 100)) : 0;
  const planName = lang === 'en' ? PLAN_NAME_EN[info.plan] : PLAN_NAME[info.plan];
  const byPlan = (['plus', 'pro'] as const)
    .map((plan) => ({ plan, items: info.products.filter((p) => p.plan === plan && p.period !== 'day') }))
    .filter((g) => g.items.length);
  const testProduct = info.products.find((p) => p.period === 'day');

  return (
    <div>
      <div className="rounded-xl border border-line bg-well-soft px-3 py-2.5 text-[0.72rem]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-text-dark">{t('Gói', 'Plan')}</span>
          <span className="font-semibold text-text-light">
            {planName}
            {info.until ? (
              <span className="font-normal text-text-dark"> · {t('tới', 'until')} {fmtDate(info.until, lang)}</span>
            ) : null}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-well" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full rounded-full ${pct >= 90 ? 'bg-danger' : 'bg-primary-main'}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-1 flex items-center justify-between gap-3 text-text-dark">
          <span>
            {formatBytes(info.used)} / {fmtGb(info.quota)}
          </span>
          <span>
            {t('mỗi file tối đa', 'max per file')} {fmtGb(info.maxFileBytes)}
          </span>
        </div>
      </div>

      {info.lockedBytes > 0 && (
        <p className="mt-2 flex gap-1.5 rounded-xl border border-danger/40 bg-danger/[0.07] px-3 py-2 text-[0.7rem] leading-snug text-danger">
          <Lock size={13} className="mt-0.5 shrink-0" />
          <span>
            {t(
              `${info.lockedCount} file (${formatBytes(info.lockedBytes)}) đang tạm khóa vì vượt hạn mức ${fmtGb(info.quota)}. Dữ liệu vẫn còn nguyên — gia hạn, hoặc xóa bớt file xuống dưới hạn mức, là mở lại được.`,
              `${info.lockedCount} file(s) (${formatBytes(info.lockedBytes)}) are temporarily locked because the vault is over the ${fmtGb(info.quota)} limit. Nothing is deleted — renew, or delete files to get under the limit, to unlock them.`
            )}
          </span>
        </p>
      )}

      {info.payments && byPlan.length > 0 && (
        <div className="mt-3 space-y-2">
          {byPlan.map(({ plan, items }) => (
            <div key={plan} className="rounded-xl border border-line px-3 py-2.5">
              <div className="mb-2 flex items-center justify-between gap-2 text-[0.76rem]">
                <span className="font-semibold text-text-light">
                  {plan === 'pro' ? 'Pro' : 'Plus'} · {fmtGb(items[0].bytes)}
                </span>
                {info.plans[plan] ? (
                  <span className="text-[0.68rem] text-primary-light">
                    {t('còn tới', 'active until')} {fmtDate(info.plans[plan]!, lang)}
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {items.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => void buy(p)}
                    disabled={!!busy}
                    className="flex flex-col items-center rounded-xl border border-primary/40 bg-primary/[0.1] px-2 py-2 text-[0.74rem] font-semibold text-primary-light transition hover:bg-primary/[0.18] disabled:opacity-60"
                  >
                    <span className="flex items-center gap-1">
                      <Star size={12} /> {p.stars.toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN')}
                    </span>
                    <span className="text-[0.64rem] font-normal text-text-dark">
                      {p.period === 'month' ? t('/ tháng, tự gia hạn', '/ month, auto-renews') : t('/ năm', '/ year')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {testProduct && (
            <button onClick={() => void buy(testProduct)} disabled={!!busy} className="vault-chip disabled:opacity-60">
              <Star size={12} /> {t('Gói thử: 1 ⭐ = Plus 1 ngày', 'Test: 1 ⭐ = Plus for 1 day')}
            </button>
          )}
          <p className="text-[0.66rem] leading-snug text-text-dark">
            {t(
              'Trả bằng Telegram Stars. Gói tháng tự gia hạn — hủy trong Telegram: Cài đặt → Ngôi sao (Stars) → gói đang đăng ký. Hết hạn mà chưa gia hạn thì không mất dữ liệu: phần vượt hạn mức miễn phí chỉ tạm khóa. Để hoàn tiền được, server lưu mã giao dịch và ID Telegram người trả cùng mã két này; nội dung két vẫn không ai đọc được.',
              'Paid with Telegram Stars. Monthly plans auto-renew — cancel in Telegram: Settings → Stars → your subscriptions. If a plan lapses nothing is deleted: anything above the free limit is only locked. To allow refunds, the server keeps the transaction ID and the payer’s Telegram ID with this vault code; the vault contents stay unreadable to everyone.'
            )}{' '}
            <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline decoration-line underline-offset-2">
              {t('Điều khoản & hoàn tiền', 'Terms & refunds')}
            </a>
          </p>
        </div>
      )}

      {noteText && <p className="mt-2 text-[0.68rem] leading-snug text-primary-light">{noteText}</p>}
      {errText && <p className="mt-2 text-[0.68rem] leading-snug text-danger">{errText}</p>}
      <button onClick={() => void load()} disabled={!!busy} className="vault-chip mt-2 disabled:opacity-60">
        <RefreshCw size={12} /> {t('Làm mới', 'Refresh')}
      </button>
      {!info.payments && (
        <p className="mt-1.5 flex items-center gap-1 text-[0.66rem] text-text-dark">
          <HardDrive size={11} /> {t('Gói trả phí chưa mở bán.', 'Paid plans are not on sale yet.')}
        </p>
      )}
    </div>
  );
}
