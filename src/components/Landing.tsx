import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CodeXml,
  FileLock2,
  FileText,
  FolderLock,
  Hash,
  Image,
  Import,
  KeyRound,
  Laptop,
  Link2,
  RefreshCw,
  Send,
  Server,
  ServerOff,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { LICENSE_NAME, SOURCE_URL } from '../lib/project';
import { reportStep } from '../lib/funnel';
import { takePrerenderScroll } from '../lib/prerender';
import { FAQ } from '../lib/faq';

/** Bot Telegram chính thức — mở Mini App bằng nút "Mở két" trong chat. */
export const BOT_URL = 'https://t.me/KetKinAppBot';
const RELEASE_URL = `${SOURCE_URL}/blob/main/RELEASE.md`;

/**
 * Vào web bằng link có nguồn (ketkin.app/?src=fb) thì nút mở Telegram mang nguồn theo dưới dạng
 * w_fb → số liệu tách được "mở web từ fb" (fb) và "từ web fb bấm sang Telegram" (w_fb), không
 * cộng trùng vào fb. Cùng luật tên với server (a-z0-9_, tối đa 24 ký tự kể cả "w_").
 * Vào web không có nguồn → "web": tách được người tới từ trang giới thiệu với người mở thẳng bot.
 */
function botLink(): string {
  // lúc build dựng sẵn HTML (src/prerender.tsx) không có location → link không nguồn
  const search = typeof location === 'undefined' ? '' : location.search;
  const src = (new URLSearchParams(search).get('src') || '').toLowerCase();
  return `${BOT_URL}?startapp=${/^[a-z0-9_]{1,22}$/.test(src) ? `w_${src}` : 'web'}`;
}

/**
 * Trang giới thiệu cho người mở ketkin.app bằng trình duyệt. Mọi câu ở đây phải đúng với
 * app + server đang chạy (xem README.md, server/README.md) — không hứa điều chưa làm.
 */
export default function Landing({ lang, onOpenApp }: { lang: 'vi' | 'en'; onOpenApp: () => void }) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const bot = botLink();
  // phễu: mở trang giới thiệu / bấm sang Telegram — chỉ đếm số, mỗi máy 1 lần (lib/funnel.ts)
  useEffect(() => reportStep('web'), []);
  const toBot = () => reportStep('cta');
  // bản HTML dựng sẵn đã cuộn trước khi JS chạy xong → giữ đúng chỗ đang đọc khi React thay nó
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const y = takePrerenderScroll();
    if (y && scroller.current) scroller.current.scrollTop = y;
  }, []);

  return (
    <div ref={scroller} className="h-full overflow-y-auto" data-landing-scroll>
      {/* ---------------- đầu trang: nói nỗi lo trước, cách làm sau ---------------- */}
      <section className="relative overflow-hidden border-b border-line-soft">
        <div className="landing-glow pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid w-full max-w-[1120px] items-center gap-8 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-chip px-3 py-1 text-[0.72rem] font-medium tracking-wide text-primary-light">
              <ShieldCheck size={13} /> {t('Két riêng trong Telegram · mã hóa đầu-cuối', 'A private vault inside Telegram · end-to-end encrypted')}
            </div>
            <h1 className="font-title text-[clamp(1.9rem,5.6vw,3.2rem)] font-semibold leading-[1.1] text-text-light">
              {t('Ảnh, mật khẩu, giấy tờ riêng tư —', 'Private photos, passwords, documents —')}
              <br />
              <span className="accent-text">{t('cất ở nơi chỉ bạn mở được.', 'kept where only you can open them.')}</span>
            </h1>
            <p className="mt-5 max-w-xl text-[1rem] leading-relaxed text-text-main">
              {t(
                'Điện thoại bị mượn, bị mất, tài khoản cloud bị lộ — những thứ riêng tư nhất vẫn kín. KetKin khóa mọi thứ ngay trên máy bạn trước khi lưu: đến chúng tôi cũng không xem được.',
                'A borrowed phone, a lost phone, a leaked cloud account — your most private things stay private. KetKin locks everything on your device before it is stored: not even we can look inside.'
              )}
            </p>
            <ul className="mt-5 grid gap-2 text-[0.9rem] text-text-main">
              <Li ok>{t('Mở ngay trong Telegram, không cài thêm app', 'Opens right in Telegram, nothing to install')}</Li>
              <Li ok>{t('Miễn phí 2GB', '2GB free')}</Li>
              <Li ok>{t('Mất máy vẫn lấy lại được', 'Lose your phone, keep your vault')}</Li>
            </ul>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href={bot} onClick={toBot} target="_blank" rel="noopener noreferrer" className="btn btn-primary !px-5 !py-3">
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

          <Shot shot={SHOTS[0]} lang={lang} eager className="mx-auto w-full max-w-[240px] sm:max-w-[300px] lg:max-w-[320px]" />
        </div>
      </section>

      {/* ---------------- dùng để làm gì ---------------- */}
      <Block
        title={t('Cất gì vào két?', 'What goes in the vault?')}
        intro={t('Những thứ bạn không muốn ai thấy, kể cả khi họ cầm điện thoại của bạn.', 'The things you don’t want anyone to see — even if they are holding your phone.')}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Use icon={<Image size={16} />} title={t('Ảnh & video riêng', 'Private photos & videos')}>
            {t('Không nằm trong thư viện ảnh, không tự lên cloud. Xem ngay trong két.', 'Not in your photo gallery, not auto-uploaded to the cloud. View them inside the vault.')}
          </Use>
          <Use icon={<KeyRound size={16} />} title={t('Mật khẩu & tài khoản', 'Passwords & accounts')}>
            {t('Tài khoản ngân hàng, mạng xã hội, wifi — một chỗ, có nút sao chép.', 'Bank, social media, wifi logins — one place, with a copy button.')}
          </Use>
          <Use icon={<ShieldCheck size={16} />} title={t('Mã 2 lớp (2FA)', '2FA codes')}>
            {t(
              'Mã 6 số đổi mỗi 30 giây như Google Authenticator, tính ngay trên máy. Đổi điện thoại không mất mã — két mở được ở máy mới.',
              '6-digit codes that change every 30 seconds, like Google Authenticator, computed on your device. Switch phones without losing them — the vault opens on the new one.'
            )}
          </Use>
          <Use icon={<FileText size={16} />} title={t('Giấy tờ quan trọng', 'Important documents')}>
            {t('Ảnh CCCD, hộ chiếu, hợp đồng, sổ đỏ — mang theo mà không lo lộ.', 'ID cards, passports, contracts — carry them without worrying about leaks.')}
          </Use>
          <Use icon={<Link2 size={16} />} title={t('Gửi bằng link tự hủy', 'Send with self-destructing links')}>
            {t('Gửi mật khẩu hay file cho người khác qua link mở 1 lần rồi tự xóa.', 'Send a password or file through a link that opens once, then deletes itself.')}
          </Use>
          <Use icon={<Import size={16} />} title={t('Chuyển sang dễ dàng', 'Easy to move in')}>
            {t(
              'Nhập mật khẩu từ Chrome, Safari, Firefox, Bitwarden… (file CSV) và mã 2 lớp từ Google Authenticator. Muốn đi thì xuất mã 2 lớp sang app khác được.',
              'Import passwords from Chrome, Safari, Firefox, Bitwarden… (CSV file) and 2FA codes from Google Authenticator. Want to leave? Export your 2FA codes to another app.'
            )}
          </Use>
        </div>
      </Block>

      {/* ---------------- ảnh chụp app ---------------- */}
      <Block title={t('Bên trong KetKin', 'Inside KetKin')} intro={t('Ảnh chụp app thật, dữ liệu mẫu.', 'Real app screenshots, sample data.')}>
        <div className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
          {SHOTS.slice(1).map((s) => (
            <Shot key={s.name} shot={s} lang={lang} className="w-[64%] shrink-0 snap-center sm:mx-auto sm:w-full sm:max-w-[290px]" />
          ))}
        </div>
      </Block>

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
        <div className="panel panel-glow mb-3 p-4 sm:p-5">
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
              <Li ok>{t('Số lượt theo link giới thiệu và theo từng bước (mở trang, tạo két, quay lại hôm sau…) — chỉ là con số theo ngày, không biết ai', 'Counts per referral link and per step (page opened, vault created, came back the next day…) — just daily numbers, not who')}</Li>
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
            'Nói thẳng: như mọi dịch vụ mạng, server — và Cloudflare, lớp chống tấn công đứng trước server — vẫn thấy IP lúc bạn kết nối và biết két được ghi lúc nào (chỉ thấy bản đã mã hóa). Cần ẩn danh với cả người vận hành thì tự chạy server — mã nguồn mở hoàn toàn.',
            'To be clear: like any online service, the server — and Cloudflare, the anti-attack layer in front of it — still sees your IP while you are connected and knows when the vault is written (only ever the encrypted copy). If you need anonymity even from the operator, run your own server — the code is fully open source.'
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

      {/* ---------------- câu hỏi thường gặp (cùng nguồn với JSON-LD trong index.html) ---------------- */}
      <Block title={t('Câu hỏi thường gặp', 'Frequently asked questions')}>
        <div className="panel divide-y divide-line-soft overflow-hidden">
          {FAQ.map((f) => (
            <details key={f.q.vi} className="group">
              <summary className="flex min-h-[2.75rem] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[0.9rem] font-medium text-text-light [&::-webkit-details-marker]:hidden">
                {f.q[lang]}
                <ChevronDown size={16} className="shrink-0 text-text-dark transition group-open:rotate-180" />
              </summary>
              <p className="px-4 pb-4 text-[0.84rem] leading-relaxed text-text-dark">{f.a[lang]}</p>
            </details>
          ))}
        </div>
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
              {t('Miễn phí. Mỗi file tối đa 300MB, mỗi tài khoản 2GB.', 'Free. Up to 300MB per file and 2GB per account.')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <a href={bot} onClick={toBot} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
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

/**
 * Ảnh chụp app thật (két dữ liệu mẫu) ở public/shots/ — WebP, chụp khung điện thoại 390px.
 * Mỗi ảnh có 2 bản: giao diện tiếng Việt (`<tên>.webp`) và tiếng Anh (`<tên>-en.webp`), hiện theo ngôn ngữ đang chọn.
 * Không chụp màn cài đặt (có mục không công khai).
 */
interface ShotInfo {
  /** tên file trong public/shots/, không đuôi */
  name: string;
  w: number;
  h: number;
  vi: string;
  en: string;
}
const SHOTS: ShotInfo[] = [
  { name: 'vault', w: 780, h: 1500, vi: 'Két với thư mục và mục đã lưu', en: 'The vault with folders and saved items' },
  { name: 'password', w: 780, h: 1500, vi: 'Mở một tài khoản: sao chép mật khẩu bằng 1 chạm', en: 'An account entry: copy the password in one tap' },
  { name: 'server', w: 780, h: 1500, vi: 'Góc nhìn server: chỉ toàn dữ liệu đã mã hóa', en: 'Server view: nothing but encrypted data' },
  { name: 'unlock', w: 780, h: 1500, vi: 'Mở két bằng mật khẩu của riêng máy này', en: 'Unlock with this device’s own password' },
];

function Shot({ shot, lang, eager, className = '' }: { shot: ShotInfo; lang: 'vi' | 'en'; eager?: boolean; className?: string }) {
  const caption = lang === 'en' ? shot.en : shot.vi;
  return (
    <figure className={className}>
      <img
        src={`/shots/${shot.name}${lang === 'en' ? '-en' : ''}.webp`}
        alt={caption}
        width={shot.w}
        height={shot.h}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="h-auto w-full rounded-[1.6rem] border border-line shadow-[0_18px_50px_rgba(0,0,0,0.28)]"
      />
      <figcaption className="mt-2.5 text-center text-[0.76rem] leading-snug text-text-dark">{caption}</figcaption>
    </figure>
  );
}

function Use({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="panel p-4">
      <div className="mb-1.5 flex items-center gap-2 text-primary-main">{icon}</div>
      <div className="text-[0.9rem] font-semibold text-text-light">{title}</div>
      <p className="mt-1 text-[0.8rem] leading-relaxed text-text-dark">{children}</p>
    </div>
  );
}

function Block({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-[1120px] px-5 py-7 sm:px-8 sm:py-12">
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
