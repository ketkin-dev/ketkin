import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock,
  Unlock,
  KeyRound,
  Dices,
  Send,
  EyeOff,
  Download,
  ServerCog,
  AlertTriangle,
  CheckCircle2,
  FolderLock,
} from 'lucide-react';
import {
  createVault,
  unlockWithPassword,
  unlockWithSeed,
  attackAttempt,
  generateSeed,
  b64ToHex,
  shortHex,
  type VaultBlob,
} from '../lib/crypto';
import { DEFAULT_NOTE_VI, DEFAULT_NOTE_EN, FOLDER_LABELS_VI, FOLDER_LABELS_EN } from '../lib/demoData';

const defaultNoteFor = (l: 'vi' | 'en') => (l === 'en' ? DEFAULT_NOTE_EN : DEFAULT_NOTE_VI);

const b64Len = (s: string) => {
  try {
    return atob(s).length;
  } catch {
    return 0;
  }
};

function Row({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'ok' | 'off' }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line-soft py-2 last:border-0">
      <span className="mono shrink-0 text-[0.68rem] uppercase tracking-wider text-text-dark">{label}</span>
      <span
        className={`mono break-all text-right text-[0.68rem] ${
          tone === 'ok' ? 'text-primary-light' : tone === 'off' ? 'text-danger/80' : 'text-text-main'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

export default function VaultDemo({ lang = 'vi' }: { lang?: 'vi' | 'en' }) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const [note, setNote] = useState(defaultNoteFor(lang));
  const prevLangRef = useRef(lang);

  useEffect(() => {
    if (lang !== prevLangRef.current) {
      const prevDefault = defaultNoteFor(prevLangRef.current);
      setNote((cur) => (cur === prevDefault ? defaultNoteFor(lang) : cur));
      prevLangRef.current = lang;
    }
  }, [lang]);
  const [password, setPassword] = useState('matkhau123');
  const [seed, setSeed] = useState<string[]>(() => generateSeed(12).split(' '));
  const [blob, setBlob] = useState<VaultBlob | null>(null);
  const [dekHex, setDekHex] = useState('');
  const [timing, setTiming] = useState(0);
  const [busy, setBusy] = useState('');
  const [pwTry, setPwTry] = useState('matkhau123');
  const [unlocked, setUnlocked] = useState<{ text: string; via: string } | null>(null);
  const [error, setError] = useState('');
  const [attack, setAttack] = useState<{ ok: boolean; error: string } | null>(null);
  const [showFolders, setShowFolders] = useState(false);

  const lock = async () => {
    setBusy(t('Đang băm mật khẩu bằng Argon2id + mã hóa trên máy…', 'Hashing the password with Argon2id + encrypting on-device…'));
    setError('');
    setUnlocked(null);
    setAttack(null);
    try {
      const r = await createVault(
        password,
        seed.join(' '),
        note,
        lang === 'en' ? FOLDER_LABELS_EN : FOLDER_LABELS_VI
      );
      setBlob(r.blob);
      setDekHex(r.dekHex);
      setTiming(r.timingMs);
      setPwTry(password);
    } catch (e) {
      setError(t('Trình duyệt không chạy được crypto ở đây.', 'This browser can’t run the crypto here.'));
    } finally {
      setBusy('');
    }
  };

  const openPw = async () => {
    if (!blob) return;
    setBusy(t('Thử mở bằng mật khẩu…', 'Trying to unlock with the password…'));
    setError('');
    try {
      const text = await unlockWithPassword(blob, pwTry);
      setUnlocked({ text, via: t('mật khẩu', 'password') });
    } catch {
      setUnlocked(null);
      setError(t('Sai mật khẩu → GCM báo mã xác thực không hợp lệ → không mở được.', 'Wrong password → GCM reports an invalid auth tag → can’t unlock.'));
    } finally {
      setBusy('');
    }
  };

  const openSeed = async () => {
    if (!blob) return;
    setBusy(t('Mở bằng 12 từ seed…', 'Unlocking with the 12-word seed…'));
    setError('');
    try {
      const text = await unlockWithSeed(blob, seed.join(' '));
      setUnlocked({ text, via: t('seed (12 từ)', 'seed (12 words)') });
    } catch {
      setUnlocked(null);
      setError(t('Seed không khớp.', 'Seed doesn’t match.'));
    } finally {
      setBusy('');
    }
  };

  const tryAttack = async () => {
    if (!blob) return;
    setBusy(t('Server thử mở một mình…', 'Server tries to unlock on its own…'));
    const r = await attackAttempt(blob, `doan-mo-${Math.random()}`);
    setAttack(r);
    setBusy('');
  };

  const exportFile = () => {
    if (!unlocked) return;
    const payload = {
      xuat_luc: new Date().toISOString(),
      ghi_chu: unlocked.text,
      thu_muc: blob?.folderNames.map((f) => f.plainLabel) ?? [],
      ghi_chu_ky_thuat: t(
        'File này được giải mã trên máy người dùng. Server không tạo file này.',
        'This file was decrypted on the user’s device. The server did not create this file.'
      ),
    };
    const b = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ket-xuat-ra.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const hexPreview = blob ? b64ToHex(blob.ciphertext) : '';

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* ------------------------- client ------------------------- */}
      <div className="panel panel-glow p-4 sm:p-5">
        <div className="mb-1 flex items-center gap-2">
          <Lock size={16} className="text-primary-main" />
          <h3 className="fs-subheading font-semibold">{t('Máy của mày (client)', 'Your device (client)')}</h3>
        </div>
        <p className="fs-small mb-4 text-text-dark">
          {t('Mọi thứ dưới đây xảy ra', 'Everything below happens')}{' '}
          <strong className="text-primary-light">{t('trong trình duyệt của mày', 'in your browser')}</strong>.{' '}
          {t('Không có byte plaintext nào đi ra mạng.', 'No plaintext byte ever goes out over the network.')}
        </p>

        <label className="mb-1 block text-[0.72rem] uppercase tracking-widest text-text-dark">
          {t('Nội dung cần giấu', 'Content to hide')}
        </label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={5}
          className="field mono mb-4 resize-y"
        />

        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[0.72rem] uppercase tracking-widest text-text-dark">
              {t('Mật khẩu (chìa số 1)', 'Password (key #1)')}
            </label>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field mono"
              placeholder={t('mật khẩu', 'password')}
            />
          </div>
          <div className="flex items-end">
            <button onClick={lock} disabled={!!busy} className="btn btn-primary w-full">
              <Lock size={15} /> {t('Khóa & gửi lên server', 'Lock & send to server')}
            </button>
          </div>
        </div>

        <div className="mb-2 flex items-center justify-between gap-2">
          <label className="text-[0.72rem] uppercase tracking-widest text-text-dark">
            {t('Seed 12 từ (chìa số 2 — chìa gốc)', '12-word seed (key #2 — root key)')}
          </label>
          <button
            onClick={() => setSeed(generateSeed(12).split(' '))}
            className="btn btn-ghost !px-2.5 !py-1.5 !text-[0.72rem]"
          >
            <Dices size={13} /> {t('Tạo mới', 'New')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-accent/25 bg-accent/[0.05] p-2.5 sm:grid-cols-3">
          {seed.map((w, i) => (
            <div key={`${w}-${i}`} className="mono flex items-baseline gap-1.5 text-[0.7rem]">
              <span className="text-text-dark">{String(i + 1).padStart(2, '0')}</span>
              <span className="text-accent-light">{w}</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[0.7rem] leading-relaxed text-text-dark">
          {t(
            'Seed này sinh trên máy, không gửi lên server. Chép ra giấy. (Chuẩn BIP39 — bộ 2048 từ.)',
            'This seed is generated on-device and never sent to the server. Write it on paper. (BIP39 standard — 2048-word list.)'
          )}
        </p>

        {busy && <div className="mt-3 mono text-[0.72rem] text-primary-main">{busy}</div>}
        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2.5 text-[0.78rem] text-danger">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}

        <AnimatePresence>
          {unlocked && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-3 rounded-lg border border-primary/40 bg-primary/10 p-3"
            >
              <div className="mb-1 flex items-center gap-2 text-[0.75rem] text-primary-light">
                <CheckCircle2 size={14} /> {t('Mở được bằng', 'Unlocked with')} {unlocked.via}
              </div>
              <pre className="mono whitespace-pre-wrap break-words text-[0.72rem] text-text-light">
                {unlocked.text}
              </pre>
              <button onClick={exportFile} className="btn btn-ghost mt-2 !py-1.5 !text-[0.72rem]">
                <Download size={13} /> {t('Xuất file đã giải mã', 'Export the decrypted file')}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ------------------------- server ------------------------- */}
      <div className="panel p-4 sm:p-5">
        <div className="mb-1 flex items-center gap-2">
          <ServerCog size={16} className="text-accent-main" />
          <h3 className="fs-subheading font-semibold">{t('Server nhận được gì', 'What the server receives')}</h3>
        </div>
        <p className="fs-small mb-4 text-text-dark">
          {t(
            'Toàn bộ những gì nằm trong database. Không có mật khẩu, không có seed, không có DEK, không có nội dung.',
            'Everything that sits in the database. No password, no seed, no DEK, no content.'
          )}
        </p>

        {!blob ? (
          <div className="rounded-lg border border-dashed border-line bg-chip-faint p-6 text-center text-[0.8rem] text-text-dark">
            {t('Bấm', 'Tap')} <span className="text-primary-light">{t('Khóa & gửi lên server', 'Lock & send to server')}</span>{' '}
            {t('bên trái để xem server nhận được cái gì.', 'on the left to see what the server receives.')}
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-line bg-well px-3 py-1">
              <Row label="salt" value={`${shortHex(b64ToHex(blob.salt), 12, 8)} · ${b64Len(blob.salt)}B`} />
              <Row
                label="salt_seed"
                value={`${shortHex(b64ToHex(blob.saltSeed), 12, 8)} · ${b64Len(blob.saltSeed)}B`}
              />
              <Row label="kdf" value={`${blob.kdf.algo} t=${blob.kdf.t} m=${blob.kdf.m}KB p=${blob.kdf.p}`} />
              <Row label="wrap_pw" value={`${shortHex(blob.wrapPw, 12, 8)}… · ${b64Len(blob.wrapPw)}B`} />
              <Row label="iv_pw" value={`${shortHex(blob.wrapPwIv, 10, 6)} · 12B`} />
              <Row label="wrap_seed" value={`${shortHex(blob.wrapSeed, 12, 8)}… · ${b64Len(blob.wrapSeed)}B`} />
              <Row label="iv_seed" value={`${shortHex(blob.wrapSeedIv, 10, 6)} · 12B`} />
              <Row label="ciphertext" value={`${b64Len(blob.ciphertext)}B`} />
              <Row label="plaintext" value={t('∅ không có', '∅ none')} tone="off" />
              <Row label={t('mật khẩu / seed', 'password / seed')} value={t('∅ không có', '∅ none')} tone="off" />
            </div>

            <div className="mt-3 rounded-lg border border-line bg-black/55 p-3">
              <div className="mb-1 text-[0.68rem] uppercase tracking-widest text-text-dark">
                {t('ciphertext (hex) — đọc thử xem', 'ciphertext (hex) — try reading it')}
              </div>
              <pre className="hexdump max-h-28 overflow-auto">
                {hexPreview
                  .slice(0, 512)
                  .match(/.{1,48}/g)
                  ?.map((line, i) => `${(i * 24).toString(16).padStart(6, '0')}  ${line}`)
                  .join('\n')}
              </pre>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button onClick={tryAttack} disabled={!!busy} className="btn btn-danger">
                <EyeOff size={14} /> {t('Server thử tự mở', 'Server tries to unlock itself')}
              </button>
              <button onClick={openPw} disabled={!!busy} className="btn btn-ghost">
                <Unlock size={14} /> {t('Mở bằng mật khẩu', 'Unlock with password')}
              </button>
              <button onClick={openSeed} disabled={!!busy} className="btn btn-ghost">
                <KeyRound size={14} /> {t('Mở bằng seed', 'Unlock with seed')}
              </button>
            </div>

            <div className="mt-3">
              <label className="mb-1 block text-[0.7rem] uppercase tracking-widest text-text-dark">
                {t('Mật khẩu để mở (thử sửa 1 ký tự xem sao)', 'Password to unlock with (try changing 1 character)')}
              </label>
              <input value={pwTry} onChange={(e) => setPwTry(e.target.value)} className="field mono" />
            </div>

            {attack && (
              <div className="mt-3 rounded-lg border border-danger/40 bg-danger/10 p-2.5 text-[0.78rem] text-danger">
                <strong>{t('Không mở được.', 'Could not unlock.')}</strong> {attack.error}
              </div>
            )}

            <div className="mt-3 rounded-lg border border-line bg-chip-faint p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[0.75rem] text-text-dark">
                  <FolderLock size={13} /> {t('Tên thư mục cũng bị mã hóa', 'Folder names are encrypted too')}
                </span>
                <button
                  onClick={() => setShowFolders((v) => !v)}
                  className="btn btn-ghost !px-2.5 !py-1 !text-[0.7rem]"
                >
                  {showFolders ? t('Xem như mày', 'View as you') : t('Xem như server', 'View as server')}
                </button>
              </div>
              <div className="space-y-1">
                {blob.folderNames.map((f) => (
                  <div key={f.plainLabel} className="mono break-all text-[0.7rem]">
                    <span className={showFolders ? 'text-text-dark' : 'text-primary-light'}>
                      {showFolders ? `${shortHex(f.cipher, 22, 6)}` : `📁 ${f.plainLabel}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2 text-[0.7rem] text-text-dark">
              <span className="tag">
                <Send size={11} /> {t(`khóa xong trong ${timing}ms`, `locked in ${timing}ms`)}
              </span>
              <span className="tag">
                {t('DEK trong RAM:', 'DEK in RAM:')} <span className="text-primary-light">{shortHex(dekHex, 8, 6)}</span>
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
