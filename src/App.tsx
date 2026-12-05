import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ShieldQuestion,
  Vault,
  ServerOff,
  Server,
  KeyRound,
  Smartphone,
  Info,
  FolderLock,
  LockKeyhole,
  MessageSquareX,
  Sun,
  Moon,
} from 'lucide-react';
import { Section } from './components/layout/Section';
import InitDataDemo from './components/InitDataDemo';
import VaultDemo from './components/VaultDemo';
import AppProto from './components/AppProto';
import { LICENSE_NAME, SOURCE_URL } from './lib/project';
import { setLibLang } from './lib/i18n';

function Reveal({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({ n, text }: { n: string; text: string }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="mono rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[0.7rem] text-primary-light">
        {n}
      </span>
      <span className="text-[0.72rem] uppercase tracking-[0.22em] text-text-dark">{text}</span>
    </div>
  );
}

type Theme = 'light' | 'dark';
type Lang = 'vi' | 'en';

function readLang(): Lang {
  try {
    return localStorage.getItem('ketkin.lang') === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

function readTheme(): Theme {
  try {
    return localStorage.getItem('ketkin.theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
  try {
    localStorage.setItem('ketkin.theme', t);
  } catch {
    /* máy chặn localStorage thì thôi */
  }
}

export default function App() {
  const [view, setView] = useState<'app' | 'tech'>(() =>
    typeof window !== 'undefined' && window.location.hash === '#ky-thuat' ? 'tech' : 'app'
  );
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [lang, setLang] = useState<Lang>(readLang);
  // thông báo lỗi trong lib/*.ts đọc ngôn ngữ từ đây; đặt ngay lúc render để con đọc đúng
  setLibLang(lang);
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('ketkin.lang', lang);
    } catch {
      /* máy chặn localStorage thì thôi */
    }
  }, [lang]);

  return (
    <div
      className={
        view === 'app'
          ? 'relative flex h-dvh flex-col overflow-hidden'
          : 'relative min-h-screen'
      }
    >
      <div className="shrink-0 border-b border-line-soft bg-surface-deep">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <span className="shrink-0 font-title text-[0.82rem] font-semibold tracking-[0.16em] text-text-light">
            KETKIN
          </span>
          {/* màn hẹp (điện thoại, Telegram): nhãn ngắn, không xuống dòng */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-well-soft p-1">
            <button
              onClick={() => setView('app')}
              className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[0.76rem] transition sm:px-3 ${
                view === 'app' ? 'bg-primary-main/15 text-primary-light' : 'text-text-dark hover:text-text-light'
              }`}
            >
              <span className="sm:hidden">{t('Người dùng', 'User')}</span>
              <span className="hidden sm:inline">{t('App — người dùng', 'App — user view')}</span>
            </button>
            <button
              onClick={() => setView('tech')}
              className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[0.76rem] transition sm:px-3 ${
                view === 'tech' ? 'bg-chip-strong text-text-light' : 'text-text-dark hover:text-text-light'
              }`}
            >
              <span className="sm:hidden">{t('Kỹ thuật', 'Tech')}</span>
              <span className="hidden sm:inline">{t('Demo kỹ thuật', 'Technical demo')}</span>
            </button>
          </div>
          <button
            onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
            className="shrink-0 rounded-lg px-2 py-1.5 text-[0.72rem] font-semibold tracking-wide text-text-dark transition hover:bg-chip hover:text-text-light"
            title={lang === 'vi' ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
            aria-label={lang === 'vi' ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
            data-testid="lang-toggle"
          >
            {lang === 'vi' ? 'VI' : 'EN'}
          </button>
          <button
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-well-soft px-2.5 py-1.5 text-[0.76rem] text-text-main transition hover:bg-chip"
            title={theme === 'light' ? t('Đổi sang nền tối', 'Switch to dark background') : t('Đổi sang nền sáng', 'Switch to light background')}
            aria-label={theme === 'light' ? t('Đổi sang nền tối', 'Switch to dark background') : t('Đổi sang nền sáng', 'Switch to light background')}
            data-testid="theme-toggle"
          >
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            <span className="hidden sm:inline">{theme === 'light' ? t('Nền sáng', 'Light') : t('Nền tối', 'Dark')}</span>
          </button>
          </div>
        </div>
      </div>

      {view === 'app' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <AppProto lang={lang} />
        </div>
      ) : (
        <>
      {/* ---------------- header ---------------- */}
      <header
        className="sticky top-0 z-40 border-b border-line-soft bg-surface-deep/85 backdrop-blur-md"
        style={{ paddingInline: 'clamp(1rem, 5vw, 3rem)' }}
      >
        <div className="mx-auto flex w-full max-w-[var(--container-max)] items-center justify-between gap-3 py-3">
          <a href="#top" className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg border border-primary/40 bg-primary/10">
              <LockKeyhole size={16} className="text-primary-main" />
            </span>
            <span className="font-title text-[0.98rem] font-semibold tracking-tight text-text-light">
              KETKIN
            </span>
            <span className="tag hidden sm:inline-flex">demo</span>
          </a>
          <nav className="flex items-center gap-1 text-[0.78rem]">
            <a href="#gia-id" className="rounded-md px-2.5 py-1.5 text-text-dark transition hover:bg-chip hover:text-text-light">
              {t('Giả user_id', 'Fake user_id')}
            </a>
            <a href="#ket" className="rounded-md px-2.5 py-1.5 text-text-dark transition hover:bg-chip hover:text-text-light">
              {t('Mã hóa', 'Encryption')}
            </a>
            <a href="#mat-gi" className="rounded-md px-2.5 py-1.5 text-text-dark transition hover:bg-chip hover:text-text-light">
              {t('Mất gì thì sao', 'What happens if you lose it')}
            </a>
          </nav>
        </div>
      </header>

      {/* ---------------- hero ---------------- */}
      <div id="top" className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 grain" />
        <Section className="relative !pb-10 !pt-12 sm:!pt-16">
          <div className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.85fr]">
            <div>
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.07] px-3 py-1">
                <span className="blink-dot" />
                <span className="mono text-[0.68rem] uppercase tracking-[0.18em] text-primary-light">
                  {t('demo chạy thật · không phải hình vẽ', 'a real working demo · not a mockup')}
                </span>
              </div>
              <h1 className="fs-hero font-semibold">
                {t('Mất Telegram', 'Lose Telegram,')}
                <br />
                <span className="text-text-dark">{t('không mất dữ liệu.', 'not your data.')}</span>
                <br />
                <span className="accent-text">{t('Mất seed là mất hết.', 'Lose the seed, lose everything.')}</span>
              </h1>
              <p className="fs-body mt-5 max-w-xl leading-relaxed text-text-main/80">
                {t('Hai câu hỏi mày đang lăn tăn, làm thành hai cái demo bấm được:', 'Two questions you’ve probably wondered about, turned into two clickable demos:')}{' '}
                <strong className="text-text-light">{t('giả user_id Telegram có qua được không', 'can a Telegram user_id be faked')}</strong>,{' '}
                {t('và', 'and')} <strong className="text-text-light">{t('mã hóa thì server nhìn thấy cái gì', 'what the server actually sees with encryption')}</strong>.{' '}
                {t('Bấm thử từng nút, đọc kết quả bằng mắt.', 'Click each button and read the result yourself.')}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a href="#gia-id" className="btn btn-primary">
                  <ShieldQuestion size={16} /> {t('Thử giả user_id', 'Try faking user_id')}
                </a>
                <a href="#ket" className="btn btn-ghost">
                  <Vault size={16} /> {t('Xem két mã hóa', 'See the encrypted vault')}
                </a>
              </div>
            </div>

            <Reveal delay={0.1}>
              <div className="panel panel-glow p-4">
                <div className="mb-3 flex items-center gap-2 border-b border-line-soft pb-2">
                  <span className="h-2 w-2 rounded-full bg-danger/70" />
                  <span className="h-2 w-2 rounded-full bg-accent/70" />
                  <span className="h-2 w-2 rounded-full bg-primary/70" />
                  <span className="mono ml-2 text-[0.66rem] text-text-dark">server.log</span>
                </div>
                <pre className="mono whitespace-pre-wrap break-words text-[0.7rem] leading-relaxed text-text-dark">
{`POST /api/vault
  verify initData ....... `}<span className="text-primary-light">OK</span>{`
  user_id ............... 7290322358
store:
  salt ................. `}<span className="text-text-main">16 bytes</span>{`
  wrap_pw .............. `}<span className="text-text-main">48 bytes</span>{`
  wrap_seed ............ `}<span className="text-text-main">48 bytes</span>{`
  ciphertext ........... `}<span className="text-text-main">112 bytes</span>{`
  plaintext ............ `}<span className="text-danger">NULL</span>{`
  password ............. `}<span className="text-danger">NULL</span>{`
  seed ................. `}<span className="text-danger">NULL</span>{`
  dek .................. `}<span className="text-danger">NULL</span>
                </pre>
                <div className="mt-3 rounded-md border border-line bg-well p-2.5 text-[0.72rem] text-text-dark">
                  {t('Server giữ đủ thứ để', 'The server keeps enough to')}{' '}
                  <span className="text-text-main">{t('trả lại cho mày', 'hand it back to you')}</span>,{' '}
                  {t('không giữ thứ gì để', 'but nothing to')}{' '}
                  <span className="text-danger">{t('mở nó ra', 'open it')}</span>.
                </div>
              </div>
            </Reveal>
          </div>
        </Section>
      </div>

      {/* ---------------- 1. fake user id ---------------- */}
      <Section id="gia-id" className="!pt-6">
        <Reveal>
          <Eyebrow n="01" text={t('câu hỏi 1', 'question 1')} />
          <h2 className="fs-display max-w-3xl font-semibold">
            {t('Có giả được', 'Can a')} <span className="accent-text">user_id Telegram</span> {t('không?', 'be faked?')}
          </h2>
          <p className="fs-body mt-3 max-w-3xl leading-relaxed text-text-main/80">
            {t('Không. Vì mỗi request Mini App gửi kèm một chuỗi', 'No. Because every Mini App request carries a')}{' '}
            <span className="mono text-primary-light">initData</span>{' '}
            {t('có chữ ký tính bằng', 'string signed with the')} <span className="mono">bot_token</span>{' '}
            {t('— thứ chỉ bot của mày giữ. Sửa user_id thì chữ ký lệch ngay. Dưới đây là thuật toán thật, chạy ngay trong trình duyệt:', '— something only your bot holds. Change the user_id and the signature breaks immediately. Below is the real algorithm, running right in your browser:')}
          </p>
        </Reveal>

        <div className="mt-6">
          <InitDataDemo lang={lang} />
        </div>

        <Reveal delay={0.05}>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              {
                icon: <KeyRound size={15} />,
                t: t('Chìa nằm ở server', 'The key lives on the server'),
                d: t('bot_token không gửi xuống client. Không có nó thì không ký lại được.', 'bot_token is never sent to the client. Without it, no one can re-sign anything.'),
              },
              {
                icon: <Smartphone size={15} />,
                t: t('Verify mọi request', 'Verifies every request'),
                d: t('Không phải verify 1 lần lúc mở app — mỗi API call đều phải check lại.', 'Not just a one-time check at launch — every API call is checked again.'),
              },
              {
                icon: <MessageSquareX size={15} />,
                t: t('Chat không zero-knowledge', 'Chat is not zero-knowledge'),
                d: t('Gõ nội dung vào khung chat bot = nội dung đi qua server bot. Chỉ nhập trong Mini App mới kín.', 'Typing into the bot chat means the content passes through the bot server. Only input inside the Mini App stays private.'),
              },
            ].map((c) => (
              <div key={c.t} className="panel p-3.5">
                <div className="mb-1.5 flex items-center gap-2 text-primary-main">{c.icon}</div>
                <div className="text-[0.85rem] font-medium text-text-light">{c.t}</div>
                <p className="mt-1 text-[0.78rem] leading-relaxed text-text-dark">{c.d}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </Section>

      {/* ---------------- 2. vault ---------------- */}
      <Section id="ket" className="!pt-4">
        <Reveal>
          <Eyebrow n="02" text={t('câu hỏi 2', 'question 2')} />
          <h2 className="fs-display max-w-3xl font-semibold">
            {t('Mã hóa trông thế nào', 'What encryption looks like')} <span className="accent-text">{t('bằng mắt', 'to the naked eye')}</span>
          </h2>
          <p className="fs-body mt-3 max-w-3xl leading-relaxed text-text-main/80">
            {t(
              'Gõ nội dung, bấm khóa → xem server nhận được gì. Rồi thử mở bằng mật khẩu sai, và mở bằng seed. Đây là đúng mô hình 2 chìa:',
              'Type some content, tap lock → see what the server receives. Then try unlocking with the wrong password, and with the seed. This is the real two-key model:'
            )}{' '}
            <span className="text-primary-light">{t('mật khẩu để dùng hằng ngày', 'a password for everyday use')}</span>,{' '}
            <span className="gold-text">{t('seed để cứu hộ', 'a seed for recovery')}</span>.
          </p>
        </Reveal>

        <div className="mt-6">
          <VaultDemo lang={lang} />
        </div>
      </Section>

      {/* ---------------- 3. what if lost ---------------- */}
      <Section id="mat-gi" className="!pt-4">
        <Reveal>
          <Eyebrow n="03" text={t('trả lời thẳng câu mày hỏi', 'a straight answer to your question')} />
          <h2 className="fs-display max-w-3xl font-semibold">{t('Mất cái gì thì mất cái gì?', 'Lose what, and what stays?')}</h2>
          <p className="fs-body mt-3 max-w-3xl leading-relaxed text-text-main/80">
            {t('Telegram', 'Telegram')} <strong className="text-text-light">{t('không có "khóa an toàn"', 'has no "safety key"')}</strong>{' '}
            {t('nào để lấy lại két của mày. Nó chỉ là cửa vào. Chìa gốc là seed.', 'to get your vault back. It’s only the doorway. The root key is the seed.')}
          </p>
        </Reveal>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Reveal>
            <div className="panel overflow-hidden">
              <div className="grid grid-cols-[1.1fr_1fr_1fr] gap-2 border-b border-line bg-chip-faint px-3 py-2 text-[0.7rem] uppercase tracking-wider text-text-dark">
                <span>{t('Tình huống', 'Situation')}</span>
                <span>{t('Dữ liệu', 'Data')}</span>
                <span>{t('Mở bằng', 'Unlock with')}</span>
              </div>
              {[
                [t('Mất acc Telegram', 'Lose Telegram account'), t('Còn', 'Intact'), t('seed + mật khẩu', 'seed + password')],
                [t('Đổi máy mới', 'Switch to a new device'), t('Còn', 'Intact'), t('seed hoặc mật khẩu', 'seed or password')],
                [t('Quên mật khẩu', 'Forget the password'), t('Còn', 'Intact'), t('seed', 'seed')],
                [t('Mất seed + quên mật khẩu', 'Lose the seed + forget the password'), t('Mất vĩnh viễn', 'Lost forever'), t('không ai cứu được', 'no one can recover it')],
              ].map(([a, b, c], i) => (
                <div
                  key={a}
                  className={`grid grid-cols-[1.1fr_1fr_1fr] items-start gap-2 px-3 py-3 text-[0.78rem] ${
                    i === 3 ? 'bg-danger/[0.06]' : ''
                  }`}
                >
                  <span className="text-text-main">{a}</span>
                  <span className={b === t('Còn', 'Intact') ? 'text-primary-light' : 'text-danger'}>{b}</span>
                  <span className="mono text-[0.72rem] text-text-dark">{c}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[0.74rem] leading-relaxed text-text-dark">
              {t('Đây là lý do câu bán đúng là:', 'That’s why the accurate pitch is:')}{' '}
              <em className="text-text-main">
                {t('"Mất Telegram không mất dữ liệu — miễn còn seed."', '"Lose Telegram, not your data — as long as you still have the seed."')}
              </em>
            </p>
          </Reveal>

          <Reveal delay={0.05}>
            <div className="grid gap-3">
              <div className="panel panel-glow p-4">
                <div className="mb-2 flex items-center gap-2 text-primary-main">
                  <Server size={15} />
                  <span className="text-[0.85rem] font-medium text-text-light">{t('Server giữ', 'The server keeps')}</span>
                </div>
                <ul className="space-y-1.5 text-[0.78rem] leading-relaxed text-text-dark">
                  <li>• {t('salt, IV, ciphertext, 2 blob khóa đã bọc', 'salt, IV, ciphertext, 2 wrapped key blobs')}</li>
                  <li>• {t('tên thư mục / tiêu đề —', 'folder names / titles —')} <span className="text-text-main">{t('cũng là ciphertext', 'also ciphertext')}</span></li>
                  <li>• {t('log thao tác (không log nội dung, không log IP thô)', 'action logs (no content logged, no raw IP logged)')}</li>
                </ul>
              </div>
              <div className="panel panel-danger p-4">
                <div className="mb-2 flex items-center gap-2 text-danger">
                  <ServerOff size={15} />
                  <span className="text-[0.85rem] font-medium text-text-light">{t('Server không giữ / không làm được', 'The server does not keep / cannot do')}</span>
                </div>
                <ul className="space-y-1.5 text-[0.78rem] leading-relaxed text-text-dark">
                  <li>• {t('mật khẩu, seed, DEK, plaintext', 'password, seed, DEK, plaintext')}</li>
                  <li>• {t('mở két hộ mày', 'unlock the vault for you')}</li>
                  <li>• {t('đọc tên thư mục, đọc file đã upload', 'read folder names, read uploaded files')}</li>
                  <li>• {t('khôi phục khi mày mất seed', 'recover anything if you lose the seed')}</li>
                </ul>
              </div>
              <div className="panel p-4">
                <div className="mb-2 flex items-center gap-2 text-accent-main">
                  <FolderLock size={15} />
                  <span className="text-[0.85rem] font-medium text-text-light">{t('File / ảnh', 'Files / photos')}</span>
                </div>
                <p className="text-[0.78rem] leading-relaxed text-text-dark">
                  {t('Bắt buộc mã hóa', 'Must be encrypted')} <span className="text-text-main">{t('trên máy mày trước khi upload', 'on your device before upload')}</span>.{' '}
                  {t(
                    'Không thì file thật vẫn nằm trên server — dán nhãn "mã hóa" là nói dối, và đây là chỗ dễ bị tố nhất.',
                    'Otherwise the real file still sits on the server — calling it "encrypted" would be a lie, and this is the easiest claim to catch.'
                  )}
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </Section>

      {/* ---------------- 4. honesty ---------------- */}
      <Section className="!pt-4">
        <Reveal>
          <div className="panel p-4 sm:p-6">
            <div className="mb-3 flex items-center gap-2 text-accent-main">
              <Info size={16} />
              <h3 className="fs-subheading font-semibold text-text-light">{t('Bản demo này khác bản thật ở đâu', 'Where this demo differs from the real thing')}</h3>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <ul className="space-y-1.5 text-[0.8rem] leading-relaxed text-text-dark">
                <li>• {t('Crypto là thật (Web Crypto: AES-GCM, HMAC-SHA256, Argon2id, seed BIP39 chuẩn 2048 từ).', 'The crypto is real (Web Crypto: AES-GCM, HMAC-SHA256, Argon2id, standard 2048-word BIP39 seed).')}</li>
                <li>• {t('"Server" ở đây là mô phỏng ngay trong máy — cùng thuật toán, chưa có backend thật.', 'The "server" here is simulated right on your device — same algorithms, no real backend yet.')}</li>
                <li>• {t('bot_token trên trang là token giả để minh họa.', 'The bot_token on this page is a fake token for illustration.')}</li>
              </ul>
              <ul className="space-y-1.5 text-[0.8rem] leading-relaxed text-text-dark">
                <li>• {t('Bản thật: verify initData ở server (không phải bot_token trong trình duyệt).', 'In production: initData is verified on the server (not with bot_token in the browser).')}</li>
                <li>• {t('Bản thật: rate-limit, khóa 15 phút sau 5 lần sai mật khẩu.', 'In production: rate-limiting, a 15-minute lockout after 5 wrong password attempts.')}</li>
                <li>• {t('Upload file: mã hóa client-side rồi mới đẩy lên storage.', 'File upload: encrypted client-side before being pushed to storage.')}</li>
              </ul>
            </div>
          </div>
        </Reveal>
      </Section>

      {/* ---------------- footer ---------------- */}
      <footer className="border-t border-line-soft" style={{ paddingInline: 'clamp(1rem, 5vw, 3rem)' }}>
        <div className="mx-auto flex w-full max-w-[var(--container-max)] flex-col gap-2 py-7 text-[0.74rem] text-text-dark sm:flex-row sm:items-center sm:justify-between">
          <span className="mono">{t('KETKIN · demo mã hóa phía client', 'KETKIN · client-side encryption demo')}</span>
          <span>{t('Chạy hoàn toàn trong trình duyệt. Không có dữ liệu nào được gửi đi.', 'Runs entirely in the browser. No data is ever sent out.')}</span>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-line underline-offset-4 hover:text-text-light"
          >
            {t(`Mã nguồn (${LICENSE_NAME})`, `Source code (${LICENSE_NAME})`)}
          </a>
        </div>
      </footer>
        </>
      )}
    </div>
  );
}
