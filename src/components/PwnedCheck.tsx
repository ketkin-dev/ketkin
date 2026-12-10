/**
 * Kiểm tra mật khẩu đã lộ (lib/pwned.ts — chỉ gửi 5 ký tự đầu mã băm SHA-1, chỉ khi người dùng bấm)
 * và mật khẩu dùng lại ở nhiều mục (so trên máy, không gửi gì).
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PwnedError, pwnedCount } from '../lib/pwned';

type T = (vi: string, en: string) => string;

function errText(e: unknown, t: T): string {
  if (e instanceof PwnedError && e.kind === 'rate')
    return t('Dịch vụ kiểm tra đang bận — thử lại sau ít phút.', 'The checking service is busy — try again in a few minutes.');
  if (e instanceof PwnedError && e.kind === 'server')
    return t('Dịch vụ kiểm tra đang lỗi — thử lại sau.', 'The checking service has a problem — try again later.');
  return t('Không kết nối được dịch vụ kiểm tra — xem lại mạng.', 'Could not reach the checking service — check your connection.');
}

function times(n: number, t: T): string {
  return n.toLocaleString(t('vi-VN', 'en-US'));
}

/** Câu giải thích gửi gì đi — dùng chung cho 2 chỗ. */
export function PwnedPrivacyNote({ t }: { t: T }) {
  return (
    <>
      {t(
        'Máy bạn băm mật khẩu rồi chỉ gửi 5 ký tự đầu của mã băm tới Have I Been Pwned — dịch vụ không biết mật khẩu, tên đăng nhập hay bạn là ai; việc so khớp làm trên máy.',
        'Your device hashes the password and sends only the first 5 characters of the hash to Have I Been Pwned — the service never learns the password, the login or who you are; the match is done on your device.'
      )}
    </>
  );
}

/** Nút nhỏ dưới ô mật khẩu của 1 mục. */
export function PwnedItemCheck({ password, t }: { password: string; t: T }) {
  const [state, setState] = useState<{ kind: 'idle' | 'busy' } | { kind: 'done'; n: number } | { kind: 'error'; msg: string }>({
    kind: 'idle',
  });
  if (!password) return null;

  async function run() {
    setState({ kind: 'busy' });
    try {
      setState({ kind: 'done', n: await pwnedCount(password) });
    } catch (e) {
      setState({ kind: 'error', msg: errText(e, t) });
    }
  }

  if (state.kind === 'done') {
    return state.n > 0 ? (
      <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-danger/30 bg-danger/[0.06] px-2.5 py-1.5 text-[0.72rem] leading-snug text-danger">
        <ShieldAlert size={13} className="mt-px shrink-0" />
        <span>
          {t(
            `Mật khẩu này đã lộ ${times(state.n, t)} lần trong các vụ rò rỉ dữ liệu. Nên đổi mật khẩu trên trang đó, và ở mọi nơi đang dùng chung.`,
            `This password has appeared ${times(state.n, t)} times in data breaches. Change it on that site, and anywhere else you reuse it.`
          )}
        </span>
      </div>
    ) : (
      <div className="mt-1.5 flex items-center gap-1.5 text-[0.72rem] text-primary-light">
        <ShieldCheck size={13} className="shrink-0" />
        {t('Không thấy trong các vụ lộ dữ liệu đã biết.', 'Not found in known data breaches.')}
      </div>
    );
  }

  return (
    <div className="mt-1.5">
      <button
        type="button"
        disabled={state.kind === 'busy'}
        onClick={() => void run()}
        className="flex items-center gap-1.5 text-[0.72rem] text-text-dark underline-offset-2 transition hover:text-text-light hover:underline disabled:opacity-60"
        title={t(
          'Chỉ gửi 5 ký tự đầu mã băm SHA-1 của mật khẩu tới Have I Been Pwned',
          'Sends only the first 5 characters of the password’s SHA-1 hash to Have I Been Pwned'
        )}
      >
        {state.kind === 'busy' ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
        {t('Kiểm tra mật khẩu này có bị lộ không', 'Check if this password was leaked')}
      </button>
      {state.kind === 'error' && <p className="mt-1 text-[0.7rem] text-danger">{state.msg}</p>}
    </div>
  );
}

export interface CredForCheck {
  id: string;
  title: string;
  pass: string;
}

type VaultResult = { leaked: { id: string; title: string; n: number }[]; failed: number };

/** Mục "Kiểm tra mật khẩu" trong Cài đặt: cả két. */
export function PwnedVaultCheck({
  creds,
  t,
  onOpen,
}: {
  creds: CredForCheck[];
  t: T;
  onOpen: (id: string) => void;
}) {
  const withPass = useMemo(() => creds.filter((c) => c.pass), [creds]);
  // dùng lại: cùng 1 mật khẩu ở ≥ 2 mục — so trên máy
  const reused = useMemo(() => {
    const by = new Map<string, CredForCheck[]>();
    for (const c of withPass) by.set(c.pass, [...(by.get(c.pass) ?? []), c]);
    return [...by.values()].filter((g) => g.length > 1);
  }, [withPass]);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<VaultResult | null>(null);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    setResult(null);
    // mỗi mật khẩu khác nhau hỏi 1 lần
    const unique = [...new Set(withPass.map((c) => c.pass))];
    setProgress({ done: 0, total: unique.length });
    const counts = new Map<string, number>();
    let failed = 0;
    let lastErr: unknown = null;
    let next = 0;
    let done = 0;
    async function worker() {
      while (next < unique.length) {
        const pw = unique[next++];
        try {
          counts.set(pw, await pwnedCount(pw));
        } catch (e) {
          failed++;
          lastErr = e;
        }
        setProgress({ done: ++done, total: unique.length });
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, unique.length) }, worker));
    if (failed === unique.length && unique.length > 0) {
      setError(errText(lastErr, t));
    } else {
      const leaked = withPass
        .filter((c) => (counts.get(c.pass) ?? 0) > 0)
        .map((c) => ({ id: c.id, title: c.title, n: counts.get(c.pass) ?? 0 }))
        .sort((a, b) => b.n - a.n);
      setResult({ leaked, failed });
    }
    setBusy(false);
  }

  const itemBtn = 'max-w-full truncate rounded-md border border-line bg-well px-2 py-0.5 text-[0.7rem] text-text-light transition hover:border-primary/40';

  return (
    <div>
      <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
        <PwnedPrivacyNote t={t} />
      </p>

      {withPass.length === 0 ? (
        <p className="text-[0.7rem] text-text-dark">{t('Két chưa có mục tài khoản nào có mật khẩu.', 'The vault has no account items with a password yet.')}</p>
      ) : (
        <button type="button" disabled={busy} onClick={() => void run()} className="vault-chip disabled:opacity-60">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}{' '}
          {busy
            ? t(`Đang kiểm tra ${progress.done}/${progress.total}…`, `Checking ${progress.done}/${progress.total}…`)
            : result
              ? t('Kiểm tra lại', 'Check again')
              : t(`Kiểm tra ${withPass.length} mật khẩu`, `Check ${withPass.length} password(s)`)}
        </button>
      )}

      {error && <p className="mt-1.5 text-[0.68rem] leading-snug text-danger">{error}</p>}

      {result && (
        <div className="mt-2" data-pwned-result>
          {result.leaked.length === 0 ? (
            <div className="flex items-center gap-1.5 text-[0.72rem] text-primary-light">
              <ShieldCheck size={13} className="shrink-0" />
              {t('Không mật khẩu nào nằm trong các vụ lộ dữ liệu đã biết.', 'No password was found in known data breaches.')}
            </div>
          ) : (
            <div className="rounded-xl border border-danger/30 bg-danger/[0.05] px-3 py-2">
              <div className="mb-1.5 flex items-center gap-1.5 text-[0.74rem] font-semibold text-danger">
                <ShieldAlert size={13} className="shrink-0" />
                {t(`${result.leaked.length} mục dùng mật khẩu đã lộ — nên đổi`, `${result.leaked.length} item(s) use a leaked password — change them`)}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.leaked.map((l) => (
                  <button key={l.id} type="button" onClick={() => onOpen(l.id)} className={itemBtn} title={t(`Lộ ${times(l.n, t)} lần`, `Seen ${times(l.n, t)} times`)}>
                    {l.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          {result.failed > 0 && (
            <p className="mt-1.5 text-[0.68rem] text-danger">
              {t(`${result.failed} mật khẩu chưa kiểm tra được (lỗi mạng) — bấm Kiểm tra lại.`, `${result.failed} password(s) could not be checked (network error) — tap Check again.`)}
            </p>
          )}
        </div>
      )}

      {reused.length > 0 && (
        <div className="mt-2 rounded-xl border border-line bg-well-soft px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[0.74rem] font-semibold text-text-light">
            <AlertTriangle size={13} className="shrink-0 text-danger" />
            {t(`${reused.length} mật khẩu dùng lại ở nhiều mục`, `${reused.length} password(s) reused across items`)}
          </div>
          <p className="mb-1.5 text-[0.68rem] leading-snug text-text-dark">
            {t(
              'Một trang bị lộ là kẻ xấu thử ngay mật khẩu đó ở trang khác. So trên máy này, không gửi đi đâu.',
              'When one site leaks, attackers try that password on other sites. Compared on this device, nothing is sent.'
            )}
          </p>
          <div className="space-y-1">
            {reused.map((g, i) => (
              <div key={i} className="flex flex-wrap gap-1.5">
                {g.map((c) => (
                  <button key={c.id} type="button" onClick={() => onOpen(c.id)} className={itemBtn}>
                    {c.title}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
