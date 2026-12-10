/**
 * Bảng tạo mật khẩu (lib/passgen.ts — chạy trên máy, không gửi đi đâu) và ô đổi mật khẩu của mục
 * tài khoản đã lưu.
 */
import { useState } from 'react';
import { Check, Copy, Dices, Eye, EyeOff, Minus, Plus, RefreshCw } from 'lucide-react';
import {
  generatePhrase,
  generateRandom,
  phraseBits,
  phraseDefault,
  randomBits,
  RANDOM_DEFAULT,
  strengthLevel,
  type PhraseLang,
  type PhraseOptions,
  type RandomOptions,
} from '../lib/passgen';
import { libLang } from '../lib/i18n';

type T = (vi: string, en: string) => string;
type Mode = 'phrase' | 'random';

// lựa chọn lần trước (chỉ kiểu + tùy chọn, không bao giờ là mật khẩu) — giữ trong RAM tới khi tải lại trang
const last: { mode: Mode; phrase: Record<PhraseLang, PhraseOptions>; random: RandomOptions } = {
  mode: 'phrase',
  phrase: { vi: phraseDefault('vi'), en: phraseDefault('en') },
  random: { ...RANDOM_DEFAULT },
};

function remember(mode: Mode, lang: PhraseLang, phrase: PhraseOptions, random: RandomOptions): void {
  last.mode = mode;
  last.phrase[lang] = phrase;
  last.random = random;
}

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  const btn = 'grid h-7 w-7 place-items-center rounded-md border border-line text-text-dark transition hover:text-text-light disabled:opacity-40';
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`${label} −`}>
        <Minus size={12} />
      </button>
      <span className="min-w-[2.2rem] text-center text-[0.78rem] tabular-nums text-text-light" aria-live="polite">
        {value}
      </span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${label} +`}>
        <Plus size={12} />
      </button>
      <span className="text-[0.72rem] text-text-dark">{label}</span>
    </div>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[0.72rem] text-text-dark">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--c-primary-main)]" />
      {children}
    </label>
  );
}

/** Bảng tạo mật khẩu: chọn kiểu, xem trước, tạo lại, copy, "Dùng mật khẩu này". */
export function PassGenPanel({ t, onUse, onCopy }: { t: T; onUse: (pw: string) => void; onCopy: (pw: string) => void }) {
  const lang: PhraseLang = libLang() === 'en' ? 'en' : 'vi';
  const [mode, setMode] = useState<Mode>(last.mode);
  const [phrase, setPhrase] = useState<PhraseOptions>(last.phrase[lang]);
  const [random, setRandom] = useState<RandomOptions>(last.random);
  const [pw, setPw] = useState(() => (last.mode === 'phrase' ? generatePhrase(last.phrase[lang], lang) : generateRandom(last.random)));

  function make(m: Mode, p: PhraseOptions, r: RandomOptions) {
    remember(m, lang, p, r);
    setPw(m === 'phrase' ? generatePhrase(p, lang) : generateRandom(r));
  }
  const setModeTo = (m: Mode) => {
    setMode(m);
    make(m, phrase, random);
  };
  const setP = (p: PhraseOptions) => {
    setPhrase(p);
    make('phrase', p, random);
  };
  const setR = (r: RandomOptions) => {
    setRandom(r);
    make('random', phrase, r);
  };

  const bits = mode === 'phrase' ? phraseBits(phrase, lang) : randomBits(random);
  const level = strengthLevel(bits);
  const levelText =
    level === 'very-strong' ? t('Rất mạnh', 'Very strong') : level === 'strong' ? t('Mạnh', 'Strong') : t('Khá — nên tăng thêm', 'Fair — consider more');
  const levelCls = level === 'fair' ? 'text-danger' : 'text-primary-light';

  return (
    <div className="rounded-xl border border-line bg-well-soft p-2.5" data-panel="passgen">
      <div className="mb-2 grid grid-cols-2 gap-1 rounded-lg border border-line bg-well p-1">
        {(['phrase', 'random'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setModeTo(m)}
            className={`rounded-md py-1.5 text-[0.72rem] transition ${mode === m ? 'bg-chip-strong text-text-light' : 'text-text-dark'}`}
          >
            {m === 'phrase' ? t('Dễ nhớ (cụm từ)', 'Memorable (words)') : t('Ký tự ngẫu nhiên', 'Random characters')}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 rounded-lg border border-line bg-well px-2.5 py-2">
        <span className="mono min-w-0 flex-1 break-all text-[0.86rem] text-text-light" data-generated>
          {pw}
        </span>
        <button
          type="button"
          onClick={() => make(mode, phrase, random)}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-text-dark transition hover:text-text-light"
          aria-label={t('Tạo mật khẩu khác', 'Generate another')}
          title={t('Tạo mật khẩu khác', 'Generate another')}
        >
          <RefreshCw size={14} />
        </button>
        <button
          type="button"
          onClick={() => onCopy(pw)}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-text-dark transition hover:text-text-light"
          aria-label={t('Copy mật khẩu', 'Copy password')}
          title={t('Copy mật khẩu', 'Copy password')}
        >
          <Copy size={14} />
        </button>
      </div>
      <div className={`mt-1 text-[0.68rem] ${levelCls}`}>
        {levelText} · ≈ {Math.round(bits)} bit
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {mode === 'phrase' ? (
          <>
            <Stepper value={phrase.words} min={3} max={8} label={t('từ', 'words')} onChange={(v) => setP({ ...phrase, words: v })} />
            <Toggle on={phrase.capitalize} onChange={(v) => setP({ ...phrase, capitalize: v })}>
              {t('Viết hoa chữ đầu', 'Capitalise')}
            </Toggle>
            <Toggle on={phrase.digits} onChange={(v) => setP({ ...phrase, digits: v })}>
              {t('Thêm 2 số', 'Add 2 digits')}
            </Toggle>
          </>
        ) : (
          <>
            <Stepper value={random.length} min={8} max={64} label={t('ký tự', 'characters')} onChange={(v) => setR({ ...random, length: v })} />
            <Toggle on={random.upper} onChange={(v) => setR({ ...random, upper: v })}>
              A–Z
            </Toggle>
            <Toggle on={random.digits} onChange={(v) => setR({ ...random, digits: v })}>
              2–9
            </Toggle>
            <Toggle on={random.symbols} onChange={(v) => setR({ ...random, symbols: v })}>
              !@#
            </Toggle>
          </>
        )}
      </div>

      <p className="mt-2 text-[0.66rem] leading-snug text-text-dark">
        {mode === 'phrase'
          ? t(
              'Từ được bốc ngẫu nhiên trên máy này nên vẫn mạnh mà dễ nhớ, dễ gõ tay. Két nhớ thay bạn — mỗi trang nên dùng một mật khẩu riêng.',
              'Words are picked at random on this device, so it is strong yet easy to remember and type. The vault remembers it for you — use a different password for every site.'
            )
          : t(
              'Không có ký tự dễ nhầm (0 O 1 l I). Hợp khi chỉ copy/dán, không cần gõ tay.',
              'No look-alike characters (0 O 1 l I). Best when you only copy and paste.'
            )}
      </p>

      <button
        type="button"
        onClick={() => onUse(pw)}
        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary-main px-3 py-2 text-[0.78rem] font-semibold text-[color:var(--c-on-primary)] transition hover:brightness-110"
      >
        <Check size={14} /> {t('Dùng mật khẩu này', 'Use this password')}
      </button>
    </div>
  );
}

/** Nút xúc xắc đặt trong ô mật khẩu (mở / đóng bảng tạo). */
export function PassGenButton({ open, onClick, t, className }: { open: boolean; onClick: () => void; t: T; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`grid h-8 w-8 place-items-center rounded-lg transition ${open ? 'text-primary-light' : 'text-text-dark/70 hover:text-text-light'} ${className ?? ''}`}
      aria-label={t('Tạo mật khẩu mạnh', 'Generate a strong password')}
      aria-expanded={open}
      title={t('Tạo mật khẩu mạnh', 'Generate a strong password')}
    >
      <Dices size={15} />
    </button>
  );
}

/** Ô đổi mật khẩu của mục đã lưu: gõ / tạo mật khẩu mới rồi Lưu. onSave trả false = lỗi, giữ ô mở. */
export function PasswordEditor({
  t,
  inputClass,
  onSave,
  onCancel,
  onCopy,
}: {
  t: T;
  inputClass: string;
  onSave: (pw: string) => Promise<boolean>;
  onCancel: () => void;
  onCopy: (pw: string) => void;
}) {
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const [gen, setGen] = useState(false);
  const [busy, setBusy] = useState(false);
  const btnCls = 'rounded-lg px-3 py-1.5 text-[0.76rem] font-semibold transition disabled:opacity-50';

  async function save() {
    if (!value.trim()) return;
    setBusy(true);
    try {
      await onSave(value.trim());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-panel="pass-edit">
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          className={`${inputClass} pr-20`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t('Mật khẩu mới', 'New password')}
          autoComplete="new-password"
          autoFocus
          data-lpignore="true"
          data-1p-ignore
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
          <PassGenButton open={gen} onClick={() => setGen((v) => !v)} t={t} />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            className="grid h-8 w-8 place-items-center rounded-lg text-text-dark/70 transition hover:text-text-light"
            aria-label={show ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}
          >
            {show ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
      </div>
      {gen && (
        <div className="mt-2">
          <PassGenPanel
            t={t}
            onCopy={onCopy}
            onUse={(pw) => {
              setValue(pw);
              setShow(true);
              setGen(false);
            }}
          />
        </div>
      )}
      <p className="mt-1.5 text-[0.66rem] leading-snug text-text-dark">
        {t(
          'Đổi trên trang web trước, rồi lưu ở đây. Mật khẩu cũ vẫn được giữ lại trong mục (dòng "Mật khẩu trước") phòng khi trang chưa đổi được.',
          'Change it on the website first, then save here. The old password is kept in the item ("Previous password") in case the site change did not go through.'
        )}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className={`${btnCls} text-text-dark hover:text-text-light`}>
          {t('Hủy', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={busy || !value.trim()}
          onClick={() => void save()}
          className={`${btnCls} bg-primary-main text-[color:var(--c-on-primary)] hover:brightness-110`}
        >
          {t('Lưu mật khẩu mới', 'Save new password')}
        </button>
      </div>
    </div>
  );
}
