import type { ReactNode } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CodeXml,
  FileLock2,
  FolderLock,
  Hash,
  KeyRound,
  Laptop,
  RefreshCw,
  Send,
  Server,
  ServerOff,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { LICENSE_NAME, SOURCE_URL } from '../lib/project';

/** Bot Telegram chính thức — mở Mini App bằng nút "Mở két" trong chat. */
export const BOT_URL = 'https://t.me/KetKinAppBot';
const RELEASE_URL = `${SOURCE_URL}/blob/main/RELEASE.md`;

/**
 * Trang giới thiệu cho người mở ketkin.app bằng trình duyệt. Mọi câu ở đây phải đúng với
 * app + server đang chạy (xem README.md, server/README.md) — không hứa điều chưa làm.
 */
export default function Landing({ lang, onOpenApp }: { lang: 'vi' | 'en'; onOpenApp: () => void }) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);

  return (
    <div className="h-full overflow-y-auto">
      {/* ---------------- đầu trang ---------------- */}
      <section className="relative overflow-hidden border-b border-line-soft">
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'radial-gradient(80% 70% at 70% 0%, rgba(var(--c-glow-rgb), 0.16) 0%, transparent 65%)' }}
        />
        <div className="relative mx-auto grid w-full max-w-[1120px] items-center gap-10 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-chip px-3 py-1 text-[0.72rem] font-medium tracking-wide text-primary-light">
              <ShieldCheck size={13} /> {t('Mã hóa đầu-cuối · trong Telegram và trên web', 'End-to-end encrypted · in Telegram and on the web')}
            </div>
            <h1 className="font-title text-[clamp(2rem,6vw,3.4rem)] font-semibold leading-[1.08] text-text-light">
              {t('Két kín của bạn.', 'Your private vault.')}
              <br />
              <span className="accent-text">{t('Chỉ bạn mở được.', 'Only you can open it.')}</span>
            </h1>
            <p className="mt-5 max-w-xl text-[1rem] leading-relaxed text-text-main">
              {t(
                'Ghi chú, mật khẩu, ảnh, video, tài liệu — mã hóa ngay trên máy bạn trước khi lưu. Server chỉ giữ bản đã mã hóa: chúng tôi không đọc được, kể cả khi bị yêu cầu.',
                'Notes, passwords, photos, videos, documents — encrypted on your device before they are stored. The server only keeps the encrypted copy: we cannot read it, even if asked to.'
              )}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href={BOT_URL} target="_blank" rel="noopener noreferrer" className="btn btn-primary !px-5 !py-3">
                <Send size={16} /> {t('Mở trong Telegram', 'Open in Telegram')}
              </a>
              <button onClick={onOpenApp} className="btn btn-ghost !px-5 !py-3">
                {t('Dùng ngay trên trình duyệt', 'Use it in the browser')} <ArrowRight size={16} />
              </button>
            </div>
            <p className="mt-4 flex items-center gap-1.5 text-[0.76rem] text-text-dark">
              <CodeXml size={13} />
              {t(`Mã nguồn mở (${LICENSE_NAME}) — ai cũng đọc và kiểm tra được.`, `Open source (${LICENSE_NAME}) — anyone can read and check it.`)}
            </p>
          </div>

          <div className="panel panel-glow p-4 sm:p-5">
            <div className="mb-3 flex items-center gap-2 border-b border-line-soft pb-2.5 text-[0.78rem] font-medium text-text-light">
              <Server size={14} className="text-primary-main" /> {t('Server nhận được gì từ két của bạn', 'What the server receives from your vault')}
            </div>
            <pre className="mono whitespace-pre-wrap break-words text-[0.72rem] leading-[1.7] text-text-dark">
              <Line k={t('tài khoản', 'account')} v={t('khóa công khai (sinh từ 12 từ)', 'public key (from the 12 words)')} />
              <Line k={t('chỉ mục két', 'vault index')} v={t('ciphertext AES-256-GCM', 'AES-256-GCM ciphertext')} />
              <Line k={t('khóa két', 'vault key')} v={t('đã bọc bằng 12 từ (Argon2id)', 'wrapped by the 12 words (Argon2id)')} />
              <Line k="file" v={t('ciphertext, cỡ đã làm tròn', 'ciphertext, size rounded up')} />
              <Line k={t('mật khẩu', 'password')} v="—" no />
              <Line k={t('12 từ', '12 words')} v="—" no />
              <Line k={t('tên file, nội dung', 'file names, content')} v="—" no />
              <Line k={t('ID Telegram, SĐT', 'Telegram ID, phone')} v="—" no />
            </pre>
            <p className="mt-3 rounded-lg border border-line bg-well-soft p-2.5 text-[0.74rem] leading-relaxed text-text-dark">
              {t('Đủ để', 'Enough to')} <span className="text-text-light">{t('trả lại két cho bạn', 'give your vault back to you')}</span>,{' '}
              {t('không đủ để', 'never enough to')} <span className="text-danger">{t('mở nó ra', 'open it')}</span>.
            </p>
          </div>
        </div>
      </section>

      {/* ---------------- cách hoạt động ---------------- */}
      <Block
        title={t('Cách hoạt động', 'How it works')}
        intro={t('Hai chìa: 12 từ là chìa gốc để cứu hộ, mật khẩu để mở nhanh hằng ngày trên từng máy.', 'Two keys: the 12 words are the root key for recovery, a password opens the vault quickly every day on each device.')}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Card n="1" icon={<KeyRound size={16} />} title={t('Tạo két, nhận 12 từ', 'Create a vault, get 12 words')}>
            {t(
              'App sinh 12 từ chuẩn BIP39 và một khóa két ngẫu nhiên 256-bit. Khóa két được bọc bằng 12 từ (Argon2id). Chép 12 từ ra giấy — đó là chìa gốc, chỉ bạn giữ.',
              'The app generates 12 standard BIP39 words and a random 256-bit vault key. The vault key is wrapped by the 12 words (Argon2id). Write the words on paper — they are the root key, and only you hold them.'
            )}
          </Card>
          <Card n="2" icon={<Smartphone size={16} />} title={t('Mật khẩu riêng cho từng máy', 'A separate password per device')}>
            {t(
              'Đặt mật khẩu để lần sau mở nhanh. Mật khẩu chỉ nằm trên máy đó, không bao giờ gửi đi — có mật khẩu mà không có máy của bạn thì vẫn không mở được.',
              'Set a password to unlock quickly next time. It stays on that device and is never sent anywhere — someone with the password but not your device still cannot open the vault.'
            )}
          </Card>
          <Card n="3" icon={<FileLock2 size={16} />} title={t('Mã hóa trước khi lưu', 'Encrypted before it is stored')}>
            {t(
              'Tên, ghi chú, cây thư mục nằm trong chỉ mục mã hóa AES-256-GCM. File cắt khối 2MB, mỗi file một khóa riêng. Ai sửa dù 1 byte, app phát hiện ngay.',
              'Names, notes and the folder tree live in an AES-256-GCM encrypted index. Files are cut into 2MB chunks, each file with its own key. If anyone changes even 1 byte, the app notices.'
            )}
          </Card>
          <Card n="4" icon={<RefreshCw size={16} />} title={t('Dùng trên nhiều máy', 'Use it on several devices')}>
            {t(
              'Chỉ bản mã hóa được đồng bộ. Máy mới mở bằng 12 từ rồi đặt mật khẩu riêng. Hai máy cùng sửa thì app gộp ngay trên máy — server không đọc được nên không gộp hộ.',
              'Only the encrypted copy is synced. A new device opens with the 12 words, then sets its own password. When two devices edit at once, the app merges on the device — the server can’t read the data, so it can’t merge it.'
            )}
          </Card>
        </div>
      </Block>

      {/* ---------------- server giữ gì ---------------- */}
      <Block title={t('Server giữ gì, không giữ gì', 'What the server keeps — and doesn’t')}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="panel p-4">
            <div className="mb-2.5 flex items-center gap-2 text-[0.88rem] font-semibold text-text-light">
              <Server size={15} className="text-primary-main" /> {t('Server giữ', 'The server keeps')}
            </div>
            <ul className="space-y-2 text-[0.82rem] leading-relaxed text-text-dark">
              <Li ok>{t('Khóa công khai đăng nhập — sinh từ 12 từ, không gắn với tên hay số điện thoại', 'A public sign-in key — derived from the 12 words, not tied to any name or phone number')}</Li>
              <Li ok>{t('Két đã mã hóa và lớp bọc khóa két bằng 12 từ', 'The encrypted vault and the vault key wrapped by the 12 words')}</Li>
              <Li ok>{t('File đã mã hóa, kích thước đã làm tròn', 'Encrypted files, with sizes rounded up')}</Li>
              <Li ok>{t('Số lần ghi và thời điểm ghi (để đồng bộ)', 'How many times and when the vault was written (for syncing)')}</Li>
              <Li ok>{t('Số lượt mở theo link giới thiệu (vd "fb: 120") — chỉ là con số, không biết ai mở', 'How many opens came from each referral link (e.g. "fb: 120") — just a number, not who opened it')}</Li>
            </ul>
          </div>
          <div className="panel p-4">
            <div className="mb-2.5 flex items-center gap-2 text-[0.88rem] font-semibold text-text-light">
              <ServerOff size={15} className="text-danger" /> {t('Server không bao giờ có', 'The server never has')}
            </div>
            <ul className="space-y-2 text-[0.82rem] leading-relaxed text-text-dark">
              <Li>{t('Mật khẩu, 12 từ, khóa két', 'Your password, the 12 words, the vault key')}</Li>
              <Li>{t('Tên file, tên thư mục, nội dung ghi chú và file', 'File names, folder names, note and file contents')}</Li>
              <Li>{t('ID Telegram, tên, số điện thoại — Telegram chỉ dùng lúc tạo tài khoản để chống spam, không lưu lại', 'Telegram ID, name, phone number — Telegram is only used when the account is created, to stop spam, and is not stored')}</Li>
              <Li>{t('Nhật ký truy cập — server không ghi IP của bạn', 'Access logs — the server does not log your IP')}</Li>
            </ul>
          </div>
        </div>
        <p className="mt-3 text-[0.76rem] leading-relaxed text-text-dark">
          {t(
            'Nói thẳng: như mọi dịch vụ mạng, server vẫn thấy IP lúc bạn kết nối và biết két được ghi lúc nào. Cần ẩn danh với cả người vận hành thì tự chạy server — mã nguồn mở hoàn toàn.',
            'To be clear: like any online service, the server still sees your IP while you are connected and knows when the vault is written. If you need anonymity even from the operator, run your own server — the code is fully open source.'
          )}
        </p>
      </Block>

      {/* ---------------- mất gì thì sao ---------------- */}
      <Block title={t('Mất gì thì sao?', 'What if you lose something?')}>
        <div className="panel overflow-hidden">
          {[
            {
              a: t('Mất tài khoản Telegram', 'Lose your Telegram account'),
              b: t('Két còn nguyên', 'Vault intact'),
              c: t('Mở bằng 12 từ ở ketkin.app hoặc tài khoản Telegram mới', 'Open with the 12 words at ketkin.app or a new Telegram account'),
              ok: true,
            },
            {
              a: t('Mất hoặc đổi điện thoại', 'Lose or replace your phone'),
              b: t('Két còn nguyên', 'Vault intact'),
              c: t('Máy mới: "Tôi đã có két" → nhập 12 từ', 'New device: "I already have a vault" → enter the 12 words'),
              ok: true,
            },
            {
              a: t('Quên mật khẩu', 'Forget the password'),
              b: t('Két còn nguyên', 'Vault intact'),
              c: t('"Quên mật khẩu?" → 12 từ → đặt mật khẩu mới', '"Forgot the password?" → 12 words → set a new password'),
              ok: true,
            },
            {
              a: t('Mất 12 từ, còn máy đã đặt mật khẩu', 'Lose the 12 words, still have a device with a password'),
              b: t('Còn trên máy đó', 'Still on that device'),
              c: t('Mở bằng mật khẩu, xuất dữ liệu sang két mới càng sớm càng tốt', 'Unlock with the password and move your data to a new vault as soon as possible'),
              ok: true,
            },
            {
              a: t('Mất 12 từ và không còn máy nào mở được', 'Lose the 12 words and every device that can open it'),
              b: t('Mất vĩnh viễn', 'Lost forever'),
              c: t('Không ai khôi phục được — kể cả chúng tôi', 'No one can recover it — not even us'),
              ok: false,
            },
          ].map((r) => (
            <div
              key={r.a}
              className={`grid gap-1 border-b border-line-soft px-4 py-3 text-[0.82rem] last:border-b-0 sm:grid-cols-[1.2fr_0.8fr_1.6fr] sm:gap-3 ${r.ok ? '' : 'bg-danger/[0.06]'}`}
            >
              <span className="font-medium text-text-light">{r.a}</span>
              <span className={r.ok ? 'text-primary-light' : 'font-semibold text-danger'}>{r.b}</span>
              <span className="text-text-dark">{r.c}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[0.8rem] leading-relaxed text-text-main">
          {t('Vì vậy: ', 'So: ')}
          <span className="gold-text font-semibold">{t('giữ 12 từ trên giấy, ở nơi an toàn.', 'keep the 12 words on paper, somewhere safe.')}</span>{' '}
          {t('Không có nút "khôi phục tài khoản" — đó chính là lý do không ai khác mở được két của bạn.', 'There is no "recover account" button — that is exactly why no one else can open your vault.')}
        </p>
      </Block>

      {/* ---------------- kiểm chứng ---------------- */}
      <Block
        title={t('Đừng tin lời, hãy kiểm tra', 'Don’t take our word for it — check')}
        intro={t('Một két "mã hóa" chỉ đáng tin khi ai cũng kiểm tra được nó làm đúng như nói.', 'An "encrypted" vault is only trustworthy if anyone can check that it does what it says.')}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="panel block p-4 transition hover:border-line-strong">
            <div className="mb-1.5 flex items-center gap-2 text-primary-main"><CodeXml size={16} /></div>
            <div className="text-[0.88rem] font-semibold text-text-light">{t(`Mã nguồn mở ${LICENSE_NAME}`, `Open source, ${LICENSE_NAME}`)}</div>
            <p className="mt-1 text-[0.78rem] leading-relaxed text-text-dark">
              {t('Toàn bộ app và server trên GitHub. Ai sửa rồi chạy cho người khác dùng cũng phải công khai mã đã sửa.', 'The whole app and server are on GitHub. Anyone who modifies it and runs it for others must publish their changes too.')}
            </p>
          </a>
          <a href={RELEASE_URL} target="_blank" rel="noopener noreferrer" className="panel block p-4 transition hover:border-line-strong">
            <div className="mb-1.5 flex items-center gap-2 text-primary-main"><Hash size={16} /></div>
            <div className="text-[0.88rem] font-semibold text-text-light">{t('Mã băm bản phát hành', 'Release hashes')}</div>
            <p className="mt-1 text-[0.78rem] leading-relaxed text-text-dark">
              {t('Mỗi bản build có một mã băm công bố. Tự build lại từ mã nguồn và so — trang đang chạy phải ra đúng mã đó.', 'Every build has a published hash. Rebuild from source and compare — the site being served must match it.')}
            </p>
          </a>
          <button onClick={onOpenApp} className="panel block p-4 text-left transition hover:border-line-strong">
            <div className="mb-1.5 flex items-center gap-2 text-primary-main"><FolderLock size={16} /></div>
            <div className="text-[0.88rem] font-semibold text-text-light">{t('Góc nhìn server, ngay trong app', 'Server view, right in the app')}</div>
            <p className="mt-1 text-[0.78rem] leading-relaxed text-text-dark">
              {t('Bấm "Xem góc nhìn server" dưới app để thấy đúng dữ liệu đã mã hóa được gửi đi.', 'Tap "View server-side data" under the app to see exactly the encrypted data that gets sent.')}
            </p>
          </button>
        </div>
      </Block>

      {/* ---------------- kêu gọi ---------------- */}
      <section className="mx-auto w-full max-w-[1120px] px-5 pb-12 sm:px-8">
        <div className="panel panel-glow flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <div className="font-title text-[1.15rem] font-semibold text-text-light">{t('Bắt đầu trong một phút', 'Get started in a minute')}</div>
            <p className="mt-1 text-[0.82rem] text-text-dark">
              {t('Miễn phí. Mỗi file tối đa 300MB, mỗi tài khoản 5GB.', 'Free. Up to 300MB per file and 5GB per account.')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <a href={BOT_URL} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
              <Send size={15} /> @KetKinAppBot
            </a>
            <button onClick={onOpenApp} className="btn btn-ghost">
              <Laptop size={15} /> {t('Mở trên trình duyệt', 'Open in the browser')}
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-line-soft">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-2 px-5 py-6 text-[0.74rem] text-text-dark sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span className="mono">KETKIN · ketkin.app</span>
          <span>{t('Mã hóa trên máy bạn. Chìa khóa do bạn giữ.', 'Encrypted on your device. You hold the key.')}</span>
          <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline decoration-line underline-offset-4 hover:text-text-light">
            {t(`Mã nguồn (${LICENSE_NAME})`, `Source code (${LICENSE_NAME})`)}
          </a>
        </div>
      </footer>
    </div>
  );
}

function Block({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-[1120px] px-5 py-10 sm:px-8 sm:py-12">
      <h2 className="font-title text-[clamp(1.35rem,3.4vw,1.9rem)] font-semibold text-text-light">{title}</h2>
      {intro && <p className="mt-2 max-w-3xl text-[0.92rem] leading-relaxed text-text-main">{intro}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Card({ n, icon, title, children }: { n: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="panel p-4">
      <div className="mb-2 flex items-center gap-2.5">
        <span className="mono grid h-6 w-6 place-items-center rounded-md border border-line bg-chip text-[0.7rem] text-primary-light">{n}</span>
        <span className="text-primary-main">{icon}</span>
        <span className="text-[0.9rem] font-semibold text-text-light">{title}</span>
      </div>
      <p className="text-[0.8rem] leading-relaxed text-text-dark">{children}</p>
    </div>
  );
}

function Li({ ok, children }: { ok?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      {ok ? (
        <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-primary-main" />
      ) : (
        <XCircle size={15} className="mt-0.5 shrink-0 text-danger" />
      )}
      <span>{children}</span>
    </li>
  );
}

function Line({ k, v, no }: { k: string; v: string; no?: boolean }) {
  return (
    <span className="flex justify-between gap-3 border-b border-dashed border-line-soft py-0.5 last:border-b-0">
      <span>{k}</span>
      <span className={no ? 'text-danger' : 'text-text-main'}>{no ? 'NULL' : v}</span>
    </span>
  );
}
