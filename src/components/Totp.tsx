/**
 * Mã 2 lớp (TOTP) trong mục tài khoản: ô hiện mã đang chạy + ô nhập khóa (dán / quét QR).
 * Tính mã ở lib/totp.ts — hoàn toàn trên máy.
 */
import { useEffect, useMemo, useState } from 'react';
import { Copy, QrCode, ShieldCheck } from 'lucide-react';
import { formatCode, parseTotp, totpCode, totpSecondsLeft, totpUri } from '../lib/totp';
import { tg } from '../lib/telegram';

type T = (vi: string, en: string) => string;

/** Mã đang chạy, đổi mỗi chu kỳ, thanh đếm ngược; bấm để copy. */
export function TotpCode({ uri, t, onCopy }: { uri: string; t: T; onCopy: (code: string) => void }) {
  const cfg = useMemo(() => parseTotp(uri), [uri]);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const step = cfg ? Math.floor(now / 1000 / cfg.period) : 0;
  useEffect(() => {
    if (!cfg) return;
    let live = true;
    // tính theo đầu chu kỳ hiện tại (không theo `now`) → chỉ tính lại khi sang chu kỳ mới
    void totpCode(cfg, step * cfg.period * 1000).then((c) => {
      if (live) setCode(c);
    });
    return () => {
      live = false;
    };
  }, [cfg, step]);

  if (!cfg) {
    return (
      <div className="rounded-xl border border-danger/40 bg-well px-3.5 py-3 text-[0.8rem] text-danger">
        {t('Khóa mã 2 lớp đã lưu không đọc được.', 'The saved 2FA key cannot be read.')}
      </div>
    );
  }
  const left = totpSecondsLeft(cfg, now);
  const low = left <= 5;
  return (
    <button
      type="button"
      onClick={() => code && onCopy(code)}
      className="group flex w-full items-center gap-3 rounded-xl border border-line bg-well px-3.5 py-3 text-left transition hover:border-primary/40"
      aria-label={t(`Mã 2 lớp ${code}, còn ${left} giây — bấm để copy`, `2FA code ${code}, ${left} s left — tap to copy`)}
    >
      <ShieldCheck size={16} className="shrink-0 text-primary-main" />
      <span className={`mono flex-1 text-[1.35rem] font-semibold tracking-[0.12em] tabular-nums ${low ? 'text-danger' : 'text-text-light'}`}>
        {code ? formatCode(code) : '··· ···'}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className={`text-[0.7rem] tabular-nums ${low ? 'text-danger' : 'text-text-dark'}`}>{left}s</span>
        <span className="h-1 w-12 overflow-hidden rounded-full bg-chip">
          <span
            className={`block h-full rounded-full ${low ? 'bg-danger' : 'bg-primary-main'}`}
            style={{ width: `${(left / cfg.period) * 100}%` }}
          />
        </span>
      </span>
      <Copy size={14} className="shrink-0 text-text-dark group-hover:text-text-light" />
    </button>
  );
}

/**
 * Ô nhập khóa: dán khóa base32 hoặc link otpauth://; trên Telegram điện thoại có nút quét QR.
 * Báo ngay nếu không phải khóa hợp lệ. Giá trị đưa ra ngoài vẫn là chữ người dùng nhập — lúc lưu
 * mới chuẩn hóa (totpUri).
 */
export function TotpInput({
  value,
  onChange,
  t,
  className,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  t: T;
  className: string;
  autoFocus?: boolean;
}) {
  const bad = value.trim() !== '' && !parseTotp(value);
  const canScan = tg.canScanQr();
  return (
    <div>
      <div className="relative">
        <input
          className={`${className} ${canScan ? 'pr-11' : ''} ${bad ? 'border-danger/60' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('Mã 2 lớp (không bắt buộc) — dán khóa hoặc link otpauth://', '2FA key (optional) — paste the key or otpauth:// link')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus={autoFocus}
          data-lpignore="true"
          data-1p-ignore
        />
        {canScan && (
          <button
            type="button"
            onClick={() => {
              void tg.scanQr(t('Quét mã QR mã 2 lớp', 'Scan the 2FA QR code')).then((v) => {
                if (v) onChange(v);
              });
            }}
            className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-text-dark/80 transition hover:text-text-light"
            aria-label={t('Quét mã QR', 'Scan QR code')}
            title={t('Quét mã QR', 'Scan QR code')}
          >
            <QrCode size={16} />
          </button>
        )}
      </div>
      {bad && (
        <p className="mt-1 text-[0.72rem] text-danger">
          {t(
            'Không phải khóa mã 2 lớp: cần khóa chữ A–Z và số 2–7 (thường 16–32 ký tự) hoặc link otpauth://totp/…',
            'Not a 2FA key: expected letters A–Z and digits 2–7 (usually 16–32 characters) or an otpauth://totp/… link'
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Ô "Mã 2 lớp" ở màn chi tiết tài khoản: có khóa → hiện mã + nút đổi / xóa; chưa có → nút thêm.
 * onSave nhận otpauth://… đã chuẩn hóa, hoặc '' để xóa khóa.
 */
export function TotpField({
  uri,
  t,
  inputClass,
  onCopy,
  onSave,
}: {
  uri: string;
  t: T;
  inputClass: string;
  onCopy: (code: string) => void;
  onSave: (uri: string) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'remove'>('view');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(next: string) {
    setBusy(true);
    try {
      if (await onSave(next)) {
        setMode('view');
        setDraft('');
      }
    } finally {
      setBusy(false);
    }
  }

  const linkCls = 'text-[0.72rem] text-text-dark underline-offset-2 transition hover:text-text-light hover:underline disabled:opacity-50';
  const btnCls = 'rounded-lg px-3 py-1.5 text-[0.76rem] font-semibold transition disabled:opacity-50';

  if (mode === 'edit') {
    const cfg = parseTotp(draft);
    return (
      <div>
        <TotpInput value={draft} onChange={setDraft} t={t} className={inputClass} autoFocus />
        <div className="mt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode('view');
              setDraft('');
            }}
            className={`${btnCls} text-text-dark hover:text-text-light`}
          >
            {t('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={busy || !cfg}
            onClick={() => cfg && void save(totpUri(cfg))}
            className={`${btnCls} bg-primary-main text-[color:var(--c-on-primary)] hover:brightness-110`}
          >
            {t('Lưu khóa', 'Save key')}
          </button>
        </div>
      </div>
    );
  }

  if (!uri) {
    return (
      <button
        type="button"
        onClick={() => setMode('edit')}
        className="flex w-full items-center gap-2 rounded-xl border border-dashed border-line px-3.5 py-3 text-left text-[0.8rem] text-text-dark transition hover:border-primary/40 hover:text-text-light"
      >
        <ShieldCheck size={15} className="shrink-0" />
        {t('Thêm mã 2 lớp — dán khóa hoặc quét QR lúc bật xác thực 2 bước', 'Add 2FA — paste the key or scan the QR when turning on 2-step verification')}
      </button>
    );
  }

  return (
    <div>
      <TotpCode uri={uri} t={t} onCopy={onCopy} />
      {mode === 'remove' ? (
        <div className="mt-2 rounded-xl border border-danger/40 bg-well px-3.5 py-2.5">
          <p className="text-[0.74rem] leading-relaxed text-text-light">
            {t(
              'Xóa khóa mã 2 lớp khỏi mục này? Nếu không còn lưu khóa ở nơi khác, bạn có thể không đăng nhập được trang đó nữa.',
              'Remove the 2FA key from this item? If it is not saved anywhere else, you may be locked out of that site.'
            )}
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setMode('view')} className={`${btnCls} text-text-dark hover:text-text-light`}>
              {t('Giữ lại', 'Keep')}
            </button>
            <button type="button" disabled={busy} onClick={() => void save('')} className={`${btnCls} border border-danger/40 bg-danger/10 text-danger hover:bg-danger/20`}>
              {t('Xóa khóa', 'Remove key')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 flex justify-end gap-3">
          <button type="button" onClick={() => setMode('edit')} className={linkCls}>
            {t('Đổi khóa', 'Change key')}
          </button>
          <button type="button" onClick={() => setMode('remove')} className={linkCls}>
            {t('Xóa', 'Remove')}
          </button>
        </div>
      )}
    </div>
  );
}
