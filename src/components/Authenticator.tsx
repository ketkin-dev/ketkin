/**
 * Màn "Mã 2 lớp" kiểu Google Authenticator: mọi mục tài khoản có khóa mã 2 lớp, mã đang chạy, vòng
 * đếm ngược, bấm để copy. Kèm phần nhập từ Google Authenticator (mã QR "Chuyển tài khoản" —
 * lib/otpMigration.ts): quét bằng camera Telegram, chọn ảnh chụp mã, hoặc dán link; và xuất ngược lại
 * sang app khác (mã QR chuyển của Google Authenticator, mã QR / link otpauth:// từng tài khoản —
 * lib/qrEncode.ts). Tất cả trên máy.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, Image as ImageIcon, Import, KeyRound, Loader2, QrCode, Search, Share2, ShieldCheck, X } from 'lucide-react';
import { formatCode, parseTotp, totpCode, totpSecondsLeft, totpUri, type TotpConfig } from '../lib/totp';
import { accountTitle, buildMigrationUris, isMigrationUri, MigrationError, parseMigrationUri, type MigrationBatch } from '../lib/otpMigration';
import { encodeQr, qrSvgPath, type QrEcc } from '../lib/qrEncode';
import { canUseCamera, decodeQrImage, startCameraScan, type CameraScan } from '../lib/qrImage';
import { tg } from '../lib/telegram';
import { TotpInput } from './Totp';

type T = (vi: string, en: string) => string;

export interface AuthEntry {
  id: string;
  title: string;
  user: string;
  uri: string;
}

export interface NewAuthAccount {
  title: string;
  user: string;
  uri: string;
}

/* ------------------------------- 1 dòng mã ------------------------------- */

function Ring({ left, period, low }: { left: number; period: number; low: boolean }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="12" cy="12" r={r} fill="none" strokeWidth="3" className="stroke-chip" />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - left / period)}
        className={low ? 'stroke-danger' : 'stroke-primary-main'}
      />
    </svg>
  );
}

function CodeRow({ e, now, t, onCopy, onOpen }: { e: AuthEntry; now: number; t: T; onCopy: (code: string) => void; onOpen: () => void }) {
  const cfg = useMemo(() => parseTotp(e.uri), [e.uri]);
  const [code, setCode] = useState('');
  const step = cfg ? Math.floor(now / 1000 / cfg.period) : 0;
  useEffect(() => {
    if (!cfg) return;
    let live = true;
    void totpCode(cfg, step * cfg.period * 1000).then((c) => {
      if (live) setCode(c);
    });
    return () => {
      live = false;
    };
  }, [cfg, step]);

  const left = cfg ? totpSecondsLeft(cfg, now) : 0;
  const low = left <= 5;
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line bg-well transition hover:border-primary/40" data-auth-row>
      <button
        type="button"
        disabled={!cfg || !code}
        onClick={() => onCopy(code)}
        className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left"
        aria-label={t(`${e.title}: mã ${code}, còn ${left} giây — bấm để copy`, `${e.title}: code ${code}, ${left} s left — tap to copy`)}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.8rem] font-semibold text-text-light">{e.title}</span>
          {e.user && <span className="mono block truncate text-[0.66rem] text-text-dark">{e.user}</span>}
          {cfg ? (
            <span className={`mono mt-0.5 block text-[1.45rem] font-semibold leading-tight tracking-[0.12em] tabular-nums ${low ? 'text-danger' : 'text-primary-light'}`} data-code>
              {code ? formatCode(code) : '··· ···'}
            </span>
          ) : (
            <span className="mt-0.5 block text-[0.72rem] text-danger">{t('Khóa không đọc được', 'Key cannot be read')}</span>
          )}
        </span>
        {cfg && (
          <span className="flex shrink-0 flex-col items-center gap-0.5">
            <Ring left={left} period={cfg.period} low={low} />
            <span className={`text-[0.6rem] tabular-nums ${low ? 'text-danger' : 'text-text-dark'}`}>{left}s</span>
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-9 shrink-0 items-center justify-center self-stretch rounded-r-xl text-text-dark transition hover:text-text-light"
        aria-label={t(`Mở mục ${e.title}`, `Open item ${e.title}`)}
        title={t('Mở mục trong két', 'Open the item in the vault')}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

/* ------------------------- nhập từ Google Authenticator ------------------------- */

interface Found {
  cfg: TotpConfig;
  title: string;
  user: string;
  exists: boolean;
}

function ImportView({
  t,
  existing,
  folderLabel,
  onBack,
  onDone,
  onSave,
}: {
  t: T;
  existing: Set<string>;
  folderLabel: string;
  onBack: () => void;
  /** lưu xong → về danh sách mã */
  onDone: () => void;
  onSave: (list: NewAuthAccount[]) => Promise<boolean>;
}) {
  // mã QR đã đọc: khóa `${batchId}:${batchIndex}`; ref chạy song song để camera Telegram (gọi liên tục)
  // biết ngay đã đủ mã chưa mà không chờ React vẽ lại
  const [batches, setBatches] = useState<Map<string, MigrationBatch>>(() => new Map());
  const batchesRef = useRef(batches);
  const [singles, setSingles] = useState<TotpConfig[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const imgInput = useRef<HTMLInputElement>(null);
  // Telegram điện thoại: camera của Telegram; nơi khác (máy tính, trình duyệt): camera trong trang
  const canScan = tg.canScanQr();
  const canWebCam = !canScan && canUseCamera();
  const [cam, setCam] = useState<'off' | 'starting' | 'on'>('off');
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanRef = useRef<CameraScan | null>(null);

  // rời màn / đóng bảng → tắt camera
  useEffect(
    () => () => {
      scanRef.current?.stop();
      scanRef.current = null;
    },
    []
  );

  function stopCam() {
    scanRef.current?.stop();
    scanRef.current = null;
    setCam('off');
  }

  async function startCam() {
    const v = videoRef.current;
    if (!v || cam !== 'off') return;
    setCam('starting');
    setMsg(null);
    try {
      scanRef.current = await startCameraScan(v, (text) => {
        const done = addText(text);
        if (done) {
          scanRef.current = null;
          setCam('off');
        }
        return done;
      });
      setCam('on');
    } catch (e) {
      scanRef.current = null;
      setCam('off');
      const name = e instanceof DOMException ? e.name : '';
      setMsg({
        ok: false,
        text:
          name === 'NotAllowedError' || name === 'SecurityError'
            ? t('Chưa được phép dùng camera — cho phép trong trình duyệt rồi thử lại.', 'Camera access was not allowed — allow it in the browser and try again.')
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? t('Máy này không có camera.', 'This device has no camera.')
              : t('Không mở được camera — dùng cách chọn ảnh hoặc dán link.', 'Could not open the camera — choose a picture or paste the link instead.'),
      });
    }
  }

  function missingOf(m: Map<string, MigrationBatch>): { id: number; size: number; missing: number[] }[] {
    const groups = new Map<number, { size: number; have: Set<number> }>();
    for (const b of m.values()) {
      const g = groups.get(b.batchId) ?? { size: b.batchSize, have: new Set<number>() };
      g.have.add(b.batchIndex);
      groups.set(b.batchId, g);
    }
    return [...groups.entries()].map(([id, g]) => ({
      id,
      size: g.size,
      missing: Array.from({ length: g.size }, (_, i) => i).filter((i) => !g.have.has(i)),
    }));
  }

  /** Nhận 1 chuỗi đọc được (QR / dán). Trả true nếu mọi lần xuất đã đủ mã QR. */
  function addText(raw: string): boolean {
    const s = raw.trim();
    if (!s) return false;
    if (isMigrationUri(s)) {
      try {
        const b = parseMigrationUri(s);
        const key = `${b.batchId}:${b.batchIndex}`;
        const isNew = !batchesRef.current.has(key);
        if (isNew) {
          const next = new Map(batchesRef.current);
          next.set(key, b);
          batchesRef.current = next;
          setBatches(next);
        }
        const groups = missingOf(batchesRef.current);
        const g = groups.find((x) => x.id === b.batchId);
        const done = groups.every((x) => x.missing.length === 0);
        if (isNew || done) {
          setMsg({
            ok: true,
            text:
              b.batchSize > 1
                ? t(
                    `Đã đọc mã QR ${b.batchIndex + 1}/${b.batchSize}${g && g.missing.length ? ` — còn mã ${g.missing.map((i) => i + 1).join(', ')}` : ' — đủ rồi'}.`,
                    `Read QR code ${b.batchIndex + 1}/${b.batchSize}${g && g.missing.length ? ` — still need ${g.missing.map((i) => i + 1).join(', ')}` : ' — all done'}.`
                  )
                : t(`Đã đọc ${b.accounts.length} tài khoản.`, `Read ${b.accounts.length} account(s).`),
          });
        }
        return done;
      } catch (e) {
        setMsg({
          ok: false,
          text:
            e instanceof MigrationError
              ? t('Mã QR xuất của Google Authenticator bị hỏng — quét lại.', 'The Google Authenticator export QR is damaged — scan it again.')
              : String(e),
        });
        return false;
      }
    }
    const cfg = parseTotp(s);
    if (cfg && /^otpauth:\/\//i.test(s)) {
      setSingles((prev) => (prev.some((p) => p.secret === cfg.secret) ? prev : [...prev, cfg]));
      setMsg({ ok: true, text: t('Đã đọc 1 tài khoản.', 'Read 1 account.') });
      return missingOf(batchesRef.current).every((x) => x.missing.length === 0);
    }
    if (cfg) {
      setMsg({
        ok: false,
        text: t(
          'Đây là khóa thiết lập của 1 tài khoản — quay lại, bấm "Thêm mã bằng khóa" để đặt tên rồi lưu.',
          'This is a setup key for one account — go back and tap "Add a code with a key" to name and save it.'
        ),
      });
      return false;
    }
    setMsg({
      ok: false,
      text: t(
        'Đây không phải mã QR xuất của Google Authenticator (otpauth-migration://) hay mã 2 lớp (otpauth://totp/…).',
        'This is not a Google Authenticator export QR (otpauth-migration://) or a 2FA QR (otpauth://totp/…).'
      ),
    });
    return false;
  }

  async function onImages(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    let n = 0;
    try {
      for (const f of Array.from(files)) {
        for (const text of await decodeQrImage(f)) {
          addText(text);
          n++;
        }
      }
      if (!n) setMsg({ ok: false, text: t('Không thấy mã QR nào trong ảnh — chụp rõ, đủ cả mã.', 'No QR code found in the image — make sure the whole code is sharp.') });
    } catch {
      setMsg({ ok: false, text: t('Không mở được ảnh này.', 'Could not open this image.') });
    } finally {
      setBusy(false);
      if (imgInput.current) imgInput.current.value = '';
    }
  }

  const groups = missingOf(batches);
  const skipped = [...batches.values()].flatMap((b) => b.skipped);
  const found: Found[] = useMemo(() => {
    const seen = new Set<string>();
    const out: Found[] = [];
    const ordered = [...batches.values()].sort((a, b) => a.batchId - b.batchId || a.batchIndex - b.batchIndex);
    for (const cfg of [...ordered.flatMap((b) => b.accounts), ...singles]) {
      if (seen.has(cfg.secret)) continue;
      seen.add(cfg.secret);
      out.push({ cfg, ...accountTitle(cfg), exists: existing.has(cfg.secret) });
    }
    return out;
  }, [batches, singles, existing]);
  const fresh = found.filter((f) => !f.exists);

  async function save() {
    setBusy(true);
    try {
      const ok = await onSave(fresh.map((f) => ({ title: f.title || t('Mã 2 lớp', '2FA code'), user: f.user, uri: totpUri(f.cfg) })));
      if (ok) onDone();
    } finally {
      setBusy(false);
    }
  }

  const stepCls = 'flex gap-2 text-[0.74rem] leading-snug text-text-light';
  const optBtn =
    'flex w-full items-center gap-2.5 rounded-xl border border-line bg-well px-3.5 py-3 text-left text-[0.8rem] font-semibold text-text-light transition hover:border-primary/40 disabled:opacity-50';

  return (
    <div data-panel="auth-import">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={onBack} className="kk-icon-btn" aria-label={t('Quay lại', 'Back')}>
          <ChevronLeft size={16} />
        </button>
        <h2 className="font-title text-[1.15rem] font-semibold text-text-light">{t('Nhập từ Google Authenticator', 'Import from Google Authenticator')}</h2>
      </div>

      <div className="mb-3 space-y-1.5 rounded-xl border border-line bg-well-soft px-3 py-2.5">
        <div className={stepCls}>
          <span className="font-semibold text-primary-light">1.</span>
          <span>
            {t(
              'Mở Google Authenticator → bấm ☰ hoặc ⋮ → Chuyển tài khoản → Xuất tài khoản → chọn tài khoản → Tiếp theo. App hiện 1 hoặc vài mã QR.',
              'Open Google Authenticator → tap ☰ or ⋮ → Transfer accounts → Export accounts → pick accounts → Next. It shows one or more QR codes.'
            )}
          </span>
        </div>
        <div className={stepCls}>
          <span className="font-semibold text-primary-light">2.</span>
          <span>
            {t('Đưa mã QR vào KetKin bằng 1 trong các cách dưới. Nhiều mã thì đọc lần lượt từng mã.', 'Get the QR code(s) into KetKin with one of the options below. Several codes: read them one by one.')}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        <input ref={imgInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onImages(e.target.files)} />
        <button type="button" disabled={busy} className={optBtn} onClick={() => imgInput.current?.click()}>
          {busy ? <Loader2 size={18} className="shrink-0 animate-spin" /> : <ImageIcon size={18} className="shrink-0 text-primary-main" />}
          <span className="min-w-0 flex-1">
            {t('Chọn ảnh chụp mã QR', 'Choose a picture of the QR code')}
            <span className="block text-[0.68rem] font-normal text-text-dark">
              {t(
                'Cùng 1 điện thoại: chụp màn hình lúc Google Authenticator hiện mã QR (iPhone: nút sườn + tăng âm lượng) rồi chọn ảnh đó. Chọn được nhiều ảnh. Ảnh đọc trên máy này, không gửi đi.',
                'Same phone: take a screenshot while Google Authenticator shows the QR code (iPhone: side button + volume up), then pick it. Several pictures are fine. Read on this device, never uploaded.'
              )}
            </span>
          </span>
        </button>
        {canScan && (
          <button
            type="button"
            disabled={busy}
            className={optBtn}
            onClick={() => void tg.scanQrMany(t('Quét mã QR xuất từ Google Authenticator', 'Scan the Google Authenticator export QR'), addText)}
          >
            <QrCode size={18} className="shrink-0 text-primary-main" />
            <span className="min-w-0 flex-1">
              {t('Quét mã QR bằng camera', 'Scan the QR code with the camera')}
              <span className="block text-[0.68rem] font-normal text-text-dark">
                {t('Khi Google Authenticator ở máy khác (điện thoại cũ, máy tính bảng).', 'When Google Authenticator is on another device (old phone, tablet).')}
              </span>
            </span>
          </button>
        )}
        {canWebCam && (
          <div>
            <button type="button" disabled={busy || cam === 'starting'} className={optBtn} onClick={() => (cam === 'off' ? void startCam() : stopCam())}>
              {cam === 'starting' ? <Loader2 size={18} className="shrink-0 animate-spin" /> : <Camera size={18} className="shrink-0 text-primary-main" />}
              <span className="min-w-0 flex-1">
                {cam === 'on' ? t('Tắt camera', 'Turn the camera off') : t('Quét bằng camera của máy này', 'Scan with this device’s camera')}
                <span className="block text-[0.68rem] font-normal text-text-dark">
                  {t(
                    'Vd mở KetKin trên máy tính, đưa màn hình điện thoại có mã QR trước webcam (Android hay chặn chụp màn hình mã này).',
                    'E.g. open KetKin on a computer and hold the phone showing the QR code up to the webcam (Android often blocks screenshots of it).'
                  )}
                </span>
              </span>
            </button>
            <video
              ref={videoRef}
              muted
              playsInline
              className={`mt-2 w-full rounded-xl border border-line bg-black object-cover ${cam === 'off' ? 'hidden' : ''}`}
              style={{ aspectRatio: '4 / 3' }}
              aria-label={t('Hình camera — đưa mã QR vào giữa', 'Camera view — center the QR code')}
            />
          </div>
        )}
        <div className="rounded-xl border border-line bg-well px-3 py-2.5">
          <div className="mb-1.5 text-[0.74rem] font-semibold text-text-light">{t('Hoặc dán link xuất (otpauth-migration://…)', 'Or paste the export link (otpauth-migration://…)')}</div>
          <textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            rows={2}
            spellCheck={false}
            autoComplete="off"
            placeholder="otpauth-migration://offline?data=…"
            className="mono w-full resize-none rounded-lg border border-line bg-surface-deep px-2.5 py-2 text-[0.7rem] text-text-light outline-none focus:border-primary/50"
            data-lpignore="true"
            data-1p-ignore
          />
          <button
            type="button"
            disabled={!paste.trim()}
            onClick={() => {
              for (const line of paste.split(/\s+/)) addText(line);
              setPaste('');
            }}
            className="vault-chip mt-1.5 disabled:opacity-50"
          >
            {t('Đọc link', 'Read link')}
          </button>
        </div>
      </div>

      {msg && (
        <p className={`mt-2 text-[0.74rem] leading-snug ${msg.ok ? 'text-primary-light' : 'text-danger'}`} role="status">
          {msg.text}
        </p>
      )}

      {(found.length > 0 || skipped.length > 0) && (
        <div className="mt-3">
          {groups.some((g) => g.missing.length > 0) && (
            <p className="mb-2 flex items-start gap-1.5 text-[0.72rem] leading-snug text-danger">
              <AlertTriangle size={13} className="mt-px shrink-0" />
              {groups
                .filter((g) => g.missing.length)
                .map((g) =>
                  t(
                    `Lần xuất có ${g.size} mã QR — còn thiếu mã ${g.missing.map((i) => i + 1).join(', ')}. Đọc nốt, hoặc lưu trước phần đã có.`,
                    `This export has ${g.size} QR codes — still missing ${g.missing.map((i) => i + 1).join(', ')}. Read them, or save what you have now.`
                  )
                )
                .join(' ')}
            </p>
          )}
          <div className="mb-1.5 text-[0.76rem] font-semibold text-text-light">
            {t(`${fresh.length} tài khoản mới`, `${fresh.length} new account(s)`)}
            {found.length > fresh.length && (
              <span className="font-normal text-text-dark">
                {' '}
                · {t(`${found.length - fresh.length} đã có trong két`, `${found.length - fresh.length} already in the vault`)}
              </span>
            )}
          </div>
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {found.map((f) => (
              <div key={f.cfg.secret} className={`flex items-center gap-2 rounded-lg border border-line bg-well px-2 py-1.5 ${f.exists ? 'opacity-50' : ''}`}>
                <ShieldCheck size={12} className="shrink-0 text-primary-light" />
                <span className="min-w-0 flex-1 truncate text-[0.76rem] text-text-light">{f.title || t('Mã 2 lớp', '2FA code')}</span>
                <span className="mono max-w-[45%] truncate text-[0.66rem] text-text-dark">{f.exists ? t('đã có', 'exists') : f.user}</span>
              </div>
            ))}
          </div>
          {skipped.length > 0 && (
            <p className="mt-1.5 text-[0.68rem] leading-snug text-text-dark">
              {t(
                `Bỏ qua ${skipped.length} tài khoản KetKin chưa hỗ trợ (mã theo bộ đếm HOTP hoặc thuật toán MD5): ${skipped.join(', ')} — giữ chúng trong Google Authenticator.`,
                `Skipped ${skipped.length} account(s) KetKin does not support (counter-based HOTP or MD5): ${skipped.join(', ')} — keep them in Google Authenticator.`
              )}
            </p>
          )}
          <p className="mt-2 text-[0.68rem] leading-snug text-text-dark">
            {t(
              `Mỗi tài khoản thành 1 mục trong ${folderLabel}, khóa mã hóa như mật khẩu. Đừng xóa tài khoản trong Google Authenticator cho tới khi đăng nhập thử được bằng mã trong KetKin.`,
              `Each account becomes an item in ${folderLabel}, its key encrypted like a password. Don't remove the accounts from Google Authenticator until you have signed in with a KetKin code.`
            )}
          </p>
          <p className="mt-1 flex items-start gap-1.5 text-[0.68rem] leading-snug text-danger">
            <AlertTriangle size={12} className="mt-px shrink-0" />
            {t(
              'Mã QR xuất chứa khóa của mọi tài khoản đã chọn — không gửi cho ai, xóa ảnh chụp sau khi nhập xong.',
              'The export QR holds the keys of every selected account — never share it, and delete any pictures of it after importing.'
            )}
          </p>
          <button type="button" disabled={busy || fresh.length === 0} onClick={() => void save()} className="kk-sheet-btn is-primary mt-3 w-full disabled:opacity-50">
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Import size={18} />}{' '}
            {fresh.length ? t(`Lưu ${fresh.length} mã vào két`, `Save ${fresh.length} code(s) to the vault`) : t('Không có tài khoản mới', 'No new accounts')}
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------- thêm 1 mã bằng khóa thiết lập (như "Nhập khóa") ------------------- */

function AddOneView({
  t,
  inputClass,
  existing,
  onBack,
  onDone,
  onSave,
}: {
  t: T;
  inputClass: string;
  existing: Set<string>;
  onBack: () => void;
  onDone: () => void;
  onSave: (list: NewAuthAccount[]) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [user, setUser] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const cfg = parseTotp(key);
  const dup = !!cfg && existing.has(cfg.secret);
  // link otpauth:// đã có tên → điền sẵn nếu người dùng chưa gõ
  const fromLink = cfg ? accountTitle(cfg) : { title: '', user: '' };
  const title = name.trim() || fromLink.title;

  async function save() {
    if (!cfg || dup || !title) return;
    setBusy(true);
    try {
      if (await onSave([{ title, user: user.trim() || (name.trim() ? '' : fromLink.user), uri: totpUri(cfg) }])) onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-panel="auth-add-one">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={onBack} className="kk-icon-btn" aria-label={t('Quay lại', 'Back')}>
          <ChevronLeft size={16} />
        </button>
        <h2 className="font-title text-[1.15rem] font-semibold text-text-light">{t('Thêm mã bằng khóa', 'Add a code with a key')}</h2>
      </div>
      <p className="mb-3 text-[0.72rem] leading-snug text-text-dark">
        {t(
          'Lúc bật xác thực 2 bước, trang web hiện mã QR và thường có dòng "Không quét được? Nhập khóa này" — một chuỗi chữ A–Z và số 2–7. Dán chuỗi đó (hoặc link otpauth://) vào đây.',
          'When you turn on 2-step verification, the site shows a QR code and usually a "Can\'t scan? Enter this key" line — letters A–Z and digits 2–7. Paste that key (or an otpauth:// link) here.'
        )}
      </p>
      <input
        className={`${inputClass} mb-2`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={fromLink.title || t('Tên — vd Facebook, Ngân hàng…', 'Name — e.g. Facebook, Bank…')}
        maxLength={200}
      />
      <input
        className={`${inputClass} mb-2`}
        value={user}
        onChange={(e) => setUser(e.target.value)}
        placeholder={fromLink.user || t('Tài khoản (không bắt buộc) — email / số điện thoại', 'Account (optional) — email / phone')}
        autoComplete="off"
      />
      <TotpInput value={key} onChange={setKey} t={t} className={inputClass} />
      {dup && <p className="mt-1 text-[0.72rem] text-danger">{t('Khóa này đã có trong két.', 'This key is already in the vault.')}</p>}
      {cfg && !dup && !title && <p className="mt-1 text-[0.72rem] text-danger">{t('Đặt tên để biết mã của trang nào.', 'Give it a name so you know which site it is for.')}</p>}
      <button type="button" disabled={busy || !cfg || dup || !title} onClick={() => void save()} className="kk-sheet-btn is-primary mt-3 w-full disabled:opacity-50">
        {busy ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />} {t('Lưu mã 2 lớp', 'Save 2FA code')}
      </button>
    </div>
  );
}

/* ------------------------- xuất sang app khác (mã QR / link) ------------------------- */

function QrSvg({ text, ecc, label, t }: { text: string; ecc: QrEcc; label: string; t: T }) {
  const qr = useMemo(() => {
    try {
      return encodeQr(text, ecc);
    } catch {
      return null;
    }
  }, [text, ecc]);
  if (!qr) return <p className="text-[0.72rem] text-danger">{t('Dữ liệu quá dài cho 1 mã QR.', 'Too much data for one QR code.')}</p>;
  const n = qr.size + 8;
  // nền trắng, ô đen ở mọi giao diện (sáng / tối): app quét cần tương phản chuẩn
  return (
    <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} className="mx-auto block w-full max-w-[17rem] rounded-xl" shapeRendering="crispEdges" data-export-qr>
      <rect width={n} height={n} fill="#fff" />
      <path d={qrSvgPath(qr)} fill="#000" />
    </svg>
  );
}

interface ExportRow extends AuthEntry {
  cfg: TotpConfig;
}

/** Tên xuất: tên mục KetKin (người dùng thấy) làm issuer, tên đăng nhập làm tài khoản. */
function exportNames(r: ExportRow): { issuer: string; name: string } {
  return { issuer: r.title || r.cfg.issuer || 'KetKin', name: r.user };
}
function oneUri(r: ExportRow): string {
  const { issuer, name } = exportNames(r);
  return totpUri({ ...r.cfg, issuer, label: name ? `${issuer}:${name}` : issuer });
}

function ExportView({ entries, t, onBack, onCopyText }: { entries: AuthEntry[]; t: T; onBack: () => void; onCopyText: (text: string) => void }) {
  const rows = useMemo(
    () =>
      entries
        .map((e) => ({ ...e, cfg: parseTotp(e.uri) }))
        .filter((r): r is ExportRow => !!r.cfg)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [entries]
  );
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [showPick, setShowPick] = useState(false);
  const [kind, setKind] = useState<'ga' | 'one'>('ga');
  const [revealed, setRevealed] = useState(false);
  const [page, setPage] = useState(0);
  const [openOne, setOpenOne] = useState<string | null>(null);

  const sel = useMemo(() => rows.filter((r) => picked.has(r.id)), [rows, picked]);
  const ga = useMemo(() => buildMigrationUris(sel.map((r) => ({ cfg: r.cfg, ...exportNames(r) }))), [sel]);
  const pageIdx = Math.min(page, Math.max(0, ga.uris.length - 1));

  function toggle(id: string) {
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    setPage(0);
  }

  const tabCls = (on: boolean) =>
    `flex-1 rounded-lg px-2 py-1.5 text-[0.74rem] font-semibold transition ${on ? 'bg-chip-strong text-primary-light' : 'text-text-dark hover:text-text-light'}`;

  return (
    <div data-panel="auth-export">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={onBack} className="kk-icon-btn" aria-label={t('Quay lại', 'Back')}>
          <ChevronLeft size={16} />
        </button>
        <h2 className="font-title text-[1.15rem] font-semibold text-text-light">{t('Xuất sang app khác', 'Export to another app')}</h2>
      </div>

      <p className="mb-3 flex items-start gap-1.5 rounded-xl border border-line bg-well-soft px-3 py-2.5 text-[0.72rem] leading-snug text-danger">
        <AlertTriangle size={14} className="mt-px shrink-0" />
        {t(
          'Mã QR và link xuất chứa khóa của tài khoản, không mã hóa: ai thấy hoặc chụp được là tạo được mã của bạn. Chỉ mở khi xung quanh không có ai; không chụp màn hình gửi ai.',
          'Export QR codes and links contain the account keys, unencrypted: anyone who sees or photographs them can generate your codes. Open them only in private; never send screenshots.'
        )}
      </p>

      <div className="mb-2 rounded-xl border border-line bg-well px-3 py-2">
        <button type="button" onClick={() => setShowPick((v) => !v)} className="flex w-full items-center gap-2 text-left text-[0.76rem] text-text-light" aria-expanded={showPick}>
          <ShieldCheck size={14} className="shrink-0 text-primary-light" />
          <span className="flex-1">
            {t('Tài khoản xuất', 'Accounts to export')}: <b>{sel.length}</b>/{rows.length}
          </span>
          <span className="text-[0.7rem] font-semibold text-primary-light">{showPick ? t('Xong', 'Done') : t('Chọn', 'Choose')}</span>
        </button>
        {showPick && (
          <div className="mt-2">
            <div className="mb-1.5 flex gap-1.5">
              <button type="button" className="vault-chip" onClick={() => setPicked(new Set(rows.map((r) => r.id)))}>
                {t('Chọn hết', 'All')}
              </button>
              <button type="button" className="vault-chip" onClick={() => setPicked(new Set())}>
                {t('Bỏ hết', 'None')}
              </button>
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {rows.map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-[0.76rem] text-text-light hover:bg-well-soft">
                  <input type="checkbox" className="pick-box" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                  <span className="min-w-0 flex-1 truncate">{r.title || t('Mã 2 lớp', '2FA code')}</span>
                  {r.user && <span className="mono max-w-[45%] truncate text-[0.66rem] text-text-dark">{r.user}</span>}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mb-3 flex gap-1 rounded-xl border border-line bg-well p-1" role="tablist">
        <button type="button" role="tab" aria-selected={kind === 'ga'} className={tabCls(kind === 'ga')} onClick={() => setKind('ga')}>
          {t('Sang Google Authenticator', 'To Google Authenticator')}
        </button>
        <button type="button" role="tab" aria-selected={kind === 'one'} className={tabCls(kind === 'one')} onClick={() => setKind('one')}>
          {t('Từng mã — mọi app', 'One by one — any app')}
        </button>
      </div>

      {kind === 'ga' ? (
        <p className="mb-2 text-[0.72rem] leading-snug text-text-dark">
          {t(
            'Trên máy kia: Google Authenticator → ☰ hoặc ⋮ → Chuyển tài khoản → Nhập tài khoản → quét lần lượt từng mã QR dưới đây. App nào đọc được mã chuyển của Google Authenticator cũng quét được.',
            'On the other device: Google Authenticator → ☰ or ⋮ → Transfer accounts → Import accounts → scan each QR code below in turn. Any app that reads Google Authenticator transfer codes works too.'
          )}
        </p>
      ) : (
        <p className="mb-2 text-[0.72rem] leading-snug text-text-dark">
          {t(
            'Mỗi tài khoản 1 mã QR chuẩn (otpauth://) — mọi app mã 2 lớp đều quét được: Thêm tài khoản → Quét mã QR. Hoặc copy link để dán vào app nhận link otpauth://.',
            'One standard QR code (otpauth://) per account — every 2FA app can scan it: Add account → Scan QR code. Or copy the link into an app that accepts otpauth:// links.'
          )}
        </p>
      )}

      {sel.length === 0 ? (
        <p className="py-3 text-center text-[0.76rem] text-text-dark">{t('Chưa chọn tài khoản nào.', 'No account selected.')}</p>
      ) : !revealed ? (
        <button type="button" onClick={() => setRevealed(true)} className="kk-sheet-btn is-primary w-full" data-export-reveal>
          <Eye size={18} /> {t('Hiện mã QR', 'Show QR codes')}
        </button>
      ) : kind === 'ga' ? (
        <div>
          {ga.uris.length > 0 && (
            <>
              <QrSvg text={ga.uris[pageIdx]} ecc="L" t={t} label={t(`Mã QR chuyển tài khoản ${pageIdx + 1}/${ga.uris.length}`, `Transfer QR code ${pageIdx + 1}/${ga.uris.length}`)} />
              <div className="mt-2 flex items-center justify-center gap-3">
                <button type="button" className="kk-icon-btn disabled:opacity-30" disabled={pageIdx === 0} onClick={() => setPage(pageIdx - 1)} aria-label={t('Mã trước', 'Previous code')}>
                  <ChevronLeft size={16} />
                </button>
                <span className="text-[0.8rem] font-semibold tabular-nums text-text-light" data-export-page>
                  {t(`Mã ${pageIdx + 1}/${ga.uris.length}`, `Code ${pageIdx + 1}/${ga.uris.length}`)}
                </span>
                <button
                  type="button"
                  className="kk-icon-btn disabled:opacity-30"
                  disabled={pageIdx >= ga.uris.length - 1}
                  onClick={() => setPage(pageIdx + 1)}
                  aria-label={t('Mã sau', 'Next code')}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </>
          )}
          {ga.skipped.length > 0 && (
            <p className="mt-2 text-[0.68rem] leading-snug text-danger">
              {t(
                `${ga.skipped.length} tài khoản không chuyển kiểu này được (chu kỳ khác 30 giây hoặc số chữ số lạ): ${ga.skipped.join(', ')} — dùng "Từng mã".`,
                `${ga.skipped.length} account(s) can't be transferred this way (period other than 30 s or unusual digit count): ${ga.skipped.join(', ')} — use "One by one".`
              )}
            </p>
          )}
        </div>
      ) : (
        <div>
          <div className="max-h-[50vh] space-y-1 overflow-y-auto">
            {sel.map((r) => (
              <div key={r.id} className="rounded-lg border border-line bg-well px-2.5 py-1.5" data-export-one>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.76rem] text-text-light">{r.title || t('Mã 2 lớp', '2FA code')}</span>
                    {r.user && <span className="mono block truncate text-[0.64rem] text-text-dark">{r.user}</span>}
                  </span>
                  <button type="button" className="vault-chip" onClick={() => setOpenOne(openOne === r.id ? null : r.id)} aria-expanded={openOne === r.id}>
                    <QrCode size={12} /> {openOne === r.id ? t('Ẩn', 'Hide') : 'QR'}
                  </button>
                  <button type="button" className="vault-chip" onClick={() => onCopyText(oneUri(r))} aria-label={t(`Copy link của ${r.title}`, `Copy link for ${r.title}`)}>
                    <Copy size={12} /> {t('Link', 'Link')}
                  </button>
                </div>
                {openOne === r.id && (
                  <div className="mt-2">
                    <QrSvg text={oneUri(r)} ecc="M" t={t} label={t(`Mã QR của ${r.title}`, `QR code for ${r.title}`)} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <button type="button" className="kk-sheet-btn mt-2 w-full" onClick={() => onCopyText(sel.map(oneUri).join('\n'))}>
            <Copy size={16} /> {t(`Copy cả ${sel.length} link (mỗi dòng 1 link)`, `Copy all ${sel.length} links (one per line)`)}
          </button>
        </div>
      )}

      {revealed && sel.length > 0 && (
        <button type="button" onClick={() => setRevealed(false)} className="vault-chip mx-auto mt-2 flex">
          <EyeOff size={12} /> {t('Ẩn mã QR', 'Hide QR codes')}
        </button>
      )}

      <p className="mt-3 text-[0.68rem] leading-snug text-text-dark">
        {t(
          'App kia cần quét màn hình này bằng máy khác (vd mở ketkin.app trên máy tính, quét bằng điện thoại mới). Mã trong KetKin vẫn giữ nguyên — xóa ở KetKin chỉ sau khi đăng nhập thử được bằng app mới.',
          'The other app has to scan this screen from another device (e.g. open ketkin.app on a computer and scan with the new phone). The codes stay in KetKin — remove them only after signing in with the new app works.'
        )}
      </p>
    </div>
  );
}

/* --------------------------------- màn chính --------------------------------- */

export function AuthenticatorSheet({
  entries,
  t,
  inputClass,
  folderLabel,
  onCopy,
  onCopyText,
  onOpen,
  onClose,
  onSave,
}: {
  entries: AuthEntry[];
  t: T;
  inputClass: string;
  /** "két" / "thư mục đang mở" — nơi mục mới được lưu */
  folderLabel: string;
  onCopy: (code: string) => void;
  /** copy link xuất (clipboard tự xóa như mật khẩu) */
  onCopyText: (text: string) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onSave: (list: NewAuthAccount[]) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<'list' | 'import' | 'add' | 'export'>('list');
  const [q, setQ] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (mode !== 'list') return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  const existing = useMemo(() => new Set(entries.map((e) => parseTotp(e.uri)?.secret).filter((s): s is string => !!s)), [entries]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return entries
      .filter((e) => !needle || e.title.toLowerCase().includes(needle) || e.user.toLowerCase().includes(needle))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [entries, q]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" data-panel="authenticator">
      <button onClick={onClose} aria-label={t('Đóng', 'Close')} className="absolute inset-0 bg-[color:var(--c-scrim)]" />
      <div className="kk-sheet relative m-2.5 flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-[1.75rem]">
        <div className="overflow-y-auto px-4 pb-3.5 pt-2.5">
          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-chip-strong" />
          <div className="mt-3" />
          {mode === 'import' ? (
            <ImportView t={t} existing={existing} folderLabel={folderLabel} onBack={() => setMode('list')} onDone={() => setMode('list')} onSave={onSave} />
          ) : mode === 'export' ? (
            <ExportView entries={entries} t={t} onBack={() => setMode('list')} onCopyText={onCopyText} />
          ) : mode === 'add' ? (
            <AddOneView t={t} inputClass={inputClass} existing={existing} onBack={() => setMode('list')} onDone={() => setMode('list')} onSave={onSave} />
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <h2 className="flex-1 font-title text-[1.2rem] font-semibold text-text-light">
                  {t('Mã 2 lớp', '2FA codes')} <span className="text-[0.8rem] font-normal text-text-dark">· {entries.length}</span>
                </h2>
                <button type="button" onClick={onClose} className="kk-icon-btn" aria-label={t('Đóng', 'Close')}>
                  <X size={16} />
                </button>
              </div>
              {entries.length > 5 && (
                <label className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-2">
                  <Search size={14} className="shrink-0 text-text-dark" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t('Tìm tài khoản…', 'Search accounts…')}
                    className="min-w-0 flex-1 bg-transparent text-[0.8rem] text-text-light outline-none"
                  />
                </label>
              )}
              {entries.length === 0 ? (
                <p className="mb-2 rounded-xl border border-dashed border-line px-3.5 py-4 text-center text-[0.76rem] leading-relaxed text-text-dark">
                  {t(
                    'Chưa có mã 2 lớp nào. Chuyển hết từ Google Authenticator sang, hoặc thêm từng mã bằng khóa trang web cấp — xem mã ngay tại đây, không cần mở app khác.',
                    'No 2FA codes yet. Move everything over from Google Authenticator, or add codes one by one with the key a site gives you — then read them right here.'
                  )}
                </p>
              ) : (
                <>
                  <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                    {t('Bấm vào mã để copy. Mã tính ngay trên máy, không cần mạng.', 'Tap a code to copy it. Codes are computed on this device, no network needed.')}
                  </p>
                  <div className="space-y-1.5">
                    {shown.map((e) => (
                      <CodeRow key={e.id} e={e} now={now} t={t} onCopy={onCopy} onOpen={() => onOpen(e.id)} />
                    ))}
                    {shown.length === 0 && <p className="py-4 text-center text-[0.76rem] text-text-dark">{t('Không có tài khoản khớp.', 'No matching account.')}</p>}
                  </div>
                </>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => setMode('import')} className="kk-sheet-btn">
                  <Import size={18} /> {t('Nhập từ Google Authenticator', 'Import from Google Authenticator')}
                </button>
                <button type="button" onClick={() => setMode('add')} className="kk-sheet-btn">
                  <KeyRound size={18} /> {t('Thêm mã bằng khóa', 'Add a code with a key')}
                </button>
              </div>
              {entries.length > 0 && (
                <button type="button" onClick={() => setMode('export')} className="vault-chip mx-auto mt-2.5 flex" data-open-export>
                  <Share2 size={12} /> {t('Xuất sang app khác (Google Authenticator…)', 'Export to another app (Google Authenticator…)')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
