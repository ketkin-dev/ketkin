import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  Maximize2,
  Minimize2,
  HardDrive,
  Import,
  ArrowRight,
  ArrowUpDown,
  ChevronLeft,
  Check,
  ChevronRight,
  CheckSquare,
  Clock,
  Cloud,
  CloudOff,
  CodeXml,
  Copy,
  Download,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  Flame,
  Film,
  FingerprintPattern,
  Folder,
  FolderInput,
  FolderPlus,
  FolderUp,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  LockKeyhole,
  Music,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  ScanFace,
  Search,
  Send,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import * as V from '../lib/vaultStore';
import { LICENSE_NAME, SOURCE_URL } from '../lib/project';
import { tr } from '../lib/i18n';
import * as D from '../lib/draftStore';
import { MAX_FOLDER_FILES, TooManyFiles, canPickFolder, fromDrop, fromFolderInput, type PickedFile } from '../lib/folderPick';
import * as Sync from '../lib/sync';
import { biometry, inTelegram, tg, tgPlatform, type BioType } from '../lib/telegram';
import { canWrite, forgetSaveDir, loadSaveDir, storeSaveDir } from '../lib/saveDir';
import { sealHandoff, type HandoffFile } from '../lib/handoff';
import StoragePlan from './StoragePlan';
import { TotpField, TotpInput } from './Totp';
import { PwnedItemCheck, PwnedVaultCheck } from './PwnedCheck';
import { PassGenButton, PassGenPanel, PasswordEditor } from './PassGen';
import { AuthenticatorSheet, type AuthEntry, type NewAuthAccount } from './Authenticator';
import { CsvImportError, credKey, importCsv, type CsvImportResult } from '../lib/csvImport';
import { parseTotp, totpUri } from '../lib/totp';

type Screen = 'welcome' | 'create' | 'seed' | 'unlock' | 'deviceTrust' | 'vault' | 'detail' | 'settings';

interface Decoded extends V.VaultItem {
  titleText: string;
  bodyText: string;
}

interface FolderNode {
  id: string;
  parentId: string | null;
  name: string;
  note: string;
  createdAt: number;
  updatedAt?: number;
}
interface CredBody {
  user: string;
  pass: string;
  note: string;
  /** khóa mã 2 lớp dạng otpauth://totp/… ('' = chưa có) */
  totp: string;
  /** trường lạ do bản mới hơn ghi — giữ nguyên khi lưu lại */
  extra: Record<string, unknown>;
}

/** Hàng chờ: file đã chọn + ghi chú đã thêm — chưa mã hóa, chưa lên server. */
type PendingItem =
  | { kind: 'file'; key: string; file: File; dir?: string } // dir: đường dẫn thư mục khi tải cả thư mục
  | { kind: 'note'; key: string; title: string; body: string }
  | { kind: 'cred'; key: string; title: string; user: string; pass: string; note: string; totp?: string };

/** Dòng hiển thị hàng chờ: file của một thư mục vừa tải gộp lại thành 1 dòng thư mục (theo tên thư mục ngoài cùng). */
type PendingRow =
  | { kind: 'item'; p: PendingItem }
  | { kind: 'dir'; name: string; keys: string[]; files: number; bytes: number };

function pendingRows(list: PendingItem[]): PendingRow[] {
  const rows: PendingRow[] = [];
  const dirs = new Map<string, Extract<PendingRow, { kind: 'dir' }>>();
  for (const p of list) {
    if (p.kind !== 'file' || !p.dir) {
      rows.push({ kind: 'item', p });
      continue;
    }
    const top = p.dir.split('/')[0];
    let row = dirs.get(top);
    if (!row) {
      row = { kind: 'dir', name: top, keys: [], files: 0, bytes: 0 };
      dirs.set(top, row);
      rows.push(row);
    }
    row.keys.push(p.key);
    row.files += 1;
    row.bytes += p.file.size;
  }
  return rows;
}

function pendingName(p: PendingItem): string {
  if (p.kind === 'file') return p.dir ? `${p.dir}/${p.file.name}` : p.file.name;
  if (p.kind === 'cred') return p.title || p.user || tr('Tài khoản', 'Account');
  return p.title || tr('Ghi chú', 'Note');
}

function pendingBodyText(p: PendingItem): string {
  if (p.kind === 'note') return p.body;
  if (p.kind === 'cred')
    return credJson({ user: p.user, pass: p.pass, note: p.note, totp: p.totp ?? '', extra: {} });
  return '';
}

/** Nội dung mục tài khoản (trước khi mã hóa): JSON {user, pass, note, totp?}. */
function credJson(b: CredBody): string {
  return JSON.stringify({
    ...b.extra,
    user: b.user,
    pass: b.pass,
    note: b.note,
    ...(b.totp ? { totp: b.totp } : {}),
  });
}

function parseBody(type: V.ItemType, body: string): CredBody {
  const empty = { user: '', pass: '', note: '', totp: '', extra: {} };
  if (type === 'note') return { ...empty, note: body };
  if (type === 'file') return empty;
  try {
    const p = JSON.parse(body) as unknown;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return { ...empty, note: body };
    const { user, pass, note, totp, ...extra } = p as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return { user: str(user), pass: str(pass), note: str(note), totp: str(totp), extra };
  } catch {
    return { ...empty, note: body };
  }
}

function parseFileMeta(type: V.ItemType, body: string): { mime: string; size: number } {
  if (type !== 'file') return { mime: '', size: 0 };
  try {
    const p = JSON.parse(body) as { mime?: string; size?: number };
    return { mime: p.mime ?? '', size: p.size ?? 0 };
  } catch {
    return { mime: '', size: 0 };
  }
}

/** Bỏ dấu tiếng Việt để gõ "anh" vẫn ra "Ảnh", "dang" ra "Đăng". */
function normText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase();
}

type SortMode = 'default' | 'new' | 'old' | 'name-asc' | 'name-desc' | 'size-desc' | 'size-asc';
const SORT_CYCLE: SortMode[] = [
  'default',
  'new',
  'old',
  'name-asc',
  'name-desc',
  'size-desc',
  'size-asc',
];
const SORT_LABEL: Record<'vi' | 'en', Record<SortMode, string>> = {
  vi: {
    default: 'Mặc định',
    new: 'Mới nhất',
    old: 'Cũ nhất',
    'name-asc': 'Tên A→Z',
    'name-desc': 'Tên Z→A',
    'size-desc': 'Lớn trước',
    'size-asc': 'Nhỏ trước',
  },
  en: {
    default: 'Default',
    new: 'Newest',
    old: 'Oldest',
    'name-asc': 'Name A→Z',
    'name-desc': 'Name Z→A',
    'size-desc': 'Largest first',
    'size-asc': 'Smallest first',
  },
};

const AUTO_LOCK_KEY = 'ketkin.autolock.v1';
const AUTO_LOCK_STEPS = [2, 5, 10, 0];
const VIEW_MODE_KEY = 'ketkin.viewmode.v1';
const TILE_SIZE_KEY = 'ketkin.tilesize.v1';
type TileSize = 'l' | 'm' | 's';
/** mật khẩu / seed đã copy bị xóa khỏi clipboard sau bấy nhiêu ms */
const CLIP_CLEAR_MS = 30_000;

// ô nhập: nền theo theme, focus chỉ đổi viền — không đổi màu nền (nền tối ở theme sáng là lỗi cũ)
const inputCls =
  'w-full rounded-xl border border-line bg-[color:var(--c-field-bg)] px-3.5 py-3 text-[0.9rem] text-text-light outline-none transition placeholder:text-text-dark/70 focus:border-primary/50';

const btnPrimary =
  'flex w-full items-center justify-center gap-2 rounded-xl bg-primary-main px-4 py-3 text-[0.9rem] font-semibold text-[#04120c] transition hover:brightness-110 disabled:opacity-40';

const btnGhost =
  'flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-chip-faint px-4 py-3 text-[0.88rem] font-medium text-text-light transition hover:bg-chip';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1.5 block text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-text-dark">
        {label}
      </span>
      {children}
    </label>
  );
}

/** Loại file dễ đọc: "PDF", "PNG"… từ đuôi tên file; không có đuôi thì lấy phần sau "/" của MIME. */
function kindLabel(name: string, mime: string): string {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1];
  if (ext) return ext.toUpperCase();
  const sub = mime.split('/')[1]?.split(/[;+.]/)[0];
  return sub ? sub.toUpperCase().slice(0, 8) : 'FILE';
}

/** Ba điều kiện của mật khẩu mới, tích xanh dần khi gõ (cùng quy tắc với passwordIssue). */
function PwRules({ value, t }: { value: string; t: (vi: string, en: string) => string }) {
  const rules: [boolean, string][] = [
    [value.length >= 8, t('Từ 8 ký tự', '8+ characters')],
    [/[a-z]/.test(value) && /[A-Z]/.test(value), t('Chữ hoa và thường', 'Upper & lowercase')],
    [/[^A-Za-z0-9]/.test(value), t('Ký tự đặc biệt', 'A special character')],
  ];
  return (
    <ul className="-mt-1.5 mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[0.68rem]" aria-live="polite">
      {rules.map(([ok, label]) => (
        <li key={label} className={`flex items-center gap-1 ${ok ? 'text-primary-light' : 'text-text-dark/70'}`}>
          {ok ? <Check size={11} /> : <span className="mx-[3px] h-1 w-1 rounded-full bg-current" />}
          {label}
        </li>
      ))}
    </ul>
  );
}

function PhoneHeader({
  title,
  onBack,
  onClose,
  closeTitle,
}: {
  title: string;
  onBack?: () => void;
  onClose?: () => void;
  closeTitle?: string;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
      <button
        onClick={onBack}
        className={`grid h-7 w-7 place-items-center rounded-lg text-text-dark transition ${
          onBack ? 'hover:bg-chip-strong hover:text-text-light' : 'opacity-0'
        }`}
      >
        <ChevronLeft size={16} />
      </button>
      <div className="flex-1 truncate text-center text-[0.82rem] font-semibold text-text-light">
        {title}
      </div>
      <button
        onClick={onClose}
        title={closeTitle}
        aria-label={closeTitle}
        className={`grid h-7 w-7 place-items-center rounded-lg text-text-dark/60 transition ${
          onClose ? 'hover:bg-chip-strong hover:text-text-light' : 'opacity-0'
        }`}
      >
        <X size={15} />
      </button>
    </div>
  );
}

function ItemIcon({ type, mime, size = 16 }: { type: V.ItemType; mime?: string; size?: number }) {
  if (type === 'note') return <FileText size={size} className="text-accent-main" />;
  if (type === 'credential') return <KeyRound size={size} className="text-primary-main" />;
  const kind = V.fileKind(mime ?? '', '');
  if (kind === 'image') return <ImageIcon size={size} className="text-[#7ec8ff]" />;
  if (kind === 'video') return <Film size={size} className="text-[#c79bff]" />;
  if (kind === 'audio') return <Music size={size} className="text-[#ffb37e]" />;
  if (kind === 'text') return <FileText size={size} className="text-accent-main" />;
  return <FileIcon size={size} className="text-text-dark" />;
}

/**
 * Thumbnail trong danh sách: giải mã đúng thumbnail của file đó trong RAM.
 * 1000 ảnh không mở = không giải mã gì; chỉ ảnh trong vùng nhìn mới bị đụng tới.
 */
/**
 * Cache ảnh thumbnail dạng data URL (không dùng blob URL) — khóa két lúc nào cũng xoá được
 * mà không làm <img> đang hiện bị mất ảnh giữa chừng.
 */
const thumbCache = new Map<string, string>();
function purgeThumbCache() {
  thumbCache.clear();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result ?? ''));
    fr.onerror = () => rej(fr.error ?? new Error(tr('đọc ảnh lỗi', 'could not read the image')));
    fr.readAsDataURL(blob);
  });
}

function thumbKey(item: V.VaultItem) {
  return `${item.id}:${item.version ?? 1}`;
}

function Thumb({ item, mime, big = false, fill = false }: { item: V.VaultItem; mime: string; big?: boolean; fill?: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!item.thumb) return;
    let alive = true;
    const key = thumbKey(item);
    const hit = thumbCache.get(key);
    if (hit) {
      setUrl(hit);
      return;
    }
    V.decryptThumb(item)
      .then(async (blob) => {
        if (!blob) return;
        const cached = thumbCache.get(key);
        if (cached) {
          if (alive) setUrl(cached);
          return;
        }
        const u = await blobToDataUrl(blob);
        thumbCache.set(key, u);
        if (alive) setUrl(u);
      })
      .catch(() => {
        /* thumbnail hỏng thì hiện icon, không vỡ danh sách */
      });
    return () => {
      alive = false;
    };
  }, [item]);

  if (fill) {
    return url ? (
      <img src={url} alt="" className="h-full w-full object-cover" />
    ) : (
      <ItemIcon type={item.type} mime={mime} size={30} />
    );
  }
  if (!url) {
    return (
      <div
        className={`grid shrink-0 place-items-center rounded-xl border border-line-soft bg-well ${
          big ? 'h-14 w-14' : 'h-10 w-10'
        }`}
      >
        <ItemIcon type={item.type} mime={mime} size={big ? 24 : 17} />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt=""
      className={`shrink-0 rounded-lg border border-line object-cover ${
        big ? 'h-14 w-14 rounded-xl' : 'h-9 w-9'
      }`}
    />
  );
}

/**
 * Xem ảnh toàn màn hình. Bấm ảnh: vừa màn hình ↔ kích thước thật (cuộn để xem từng phần).
 * Đóng: nút ✕, phím Esc, hoặc bấm vào nền tối. Vẽ thẳng vào <body> để không bị khung két cắt.
 */
function ImageZoom({ src, alt, closeLabel, onClose }: { src: string; alt: string; closeLabel: string; onClose: () => void }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const closeOnBackdrop = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={alt} className="fixed inset-0 z-[70] bg-black/90">
      <div className="h-full w-full overflow-auto" onClick={closeOnBackdrop}>
        <div className="flex min-h-full w-max min-w-full p-3" onClick={closeOnBackdrop}>
          {/* bấm vào khung bao (ảnh không nhận chạm — index.css): đổi vừa màn hình ↔ kích thước thật */}
          <div onClick={() => setFull((f) => !f)} className={`m-auto ${full ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}>
            <img
              src={src}
              alt={alt}
              className={`select-none ${full ? 'max-w-none' : 'max-h-[calc(100vh-1.5rem)] max-w-[calc(100vw-1.5rem)] object-contain'}`}
            />
          </div>
        </div>
      </div>
      {/* ✕ góc trên + nút Đóng dưới đáy: điện thoại nào cũng thấy ít nhất một nút (kể cả khi
          thanh của Telegram đè lên mép trên). Back của Telegram / điện thoại cũng đóng ảnh. */}
      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        style={{ top: 'calc(var(--tg-top, 0px) + 0.75rem)' }}
        className="fixed right-3 z-[71] grid h-11 w-11 place-items-center rounded-full bg-black/70 text-white ring-1 ring-white/40 hover:bg-black/85"
      >
        <X size={22} />
      </button>
      <button
        type="button"
        onClick={onClose}
        className="fixed bottom-5 left-1/2 z-[71] -translate-x-1/2 rounded-full bg-black/70 px-5 py-2.5 text-[0.86rem] font-medium text-white ring-1 ring-white/40 hover:bg-black/85"
      >
        {closeLabel}
      </button>
    </div>,
    document.body
  );
}

/**
 * Tên có nút ✏️ để đổi ngay tại chỗ: Enter lưu, Esc hủy, bấm ra ngoài là lưu.
 * File: chỉ bôi đen phần tên (giữ đuôi). Đổi đuôi hoặc trùng tên → cảnh báo, Enter
 * lần nữa mới lưu. Lưu = onSave() (vaultStore mã hóa lại trường tên trước khi ghi).
 */
function InlineName({
  value,
  isFile = false,
  siblings = [],
  startEditing = false,
  onSave,
  onDone,
  t,
  className = '',
}: {
  value: string;
  isFile?: boolean;
  siblings?: string[];
  startEditing?: boolean;
  onSave: (name: string) => Promise<void>;
  onDone?: () => void;
  t: (vi: string, en: string) => string;
  className?: string;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(value);
  const [warn, setWarn] = useState('');
  const [ackFor, setAckFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlur = useRef(false);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const dot = isFile ? value.lastIndexOf('.') : -1;
    el.setSelectionRange(0, dot > 0 ? dot : value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const extOf = (s: string) => {
    const i = s.lastIndexOf('.');
    return i > 0 ? s.slice(i + 1).toLowerCase() : '';
  };

  function finish() {
    setEditing(false);
    setWarn('');
    setAckFor(null);
    onDone?.();
  }

  function cancel() {
    skipBlur.current = true;
    setDraft(value);
    finish();
  }

  async function commit() {
    if (saving) return;
    let clean: string;
    try {
      clean = V.cleanName(draft);
    } catch {
      setWarn(t('Tên không được để trống.', 'The name cannot be empty.'));
      return;
    }
    if (clean === value) return finish();

    const warnings: string[] = [];
    const before = extOf(value);
    const after = extOf(clean);
    if (isFile && before !== after) {
      warnings.push(
        t(
          `Đổi đuôi ${before ? '.' + before : '(không đuôi)'} → ${after ? '.' + after : '(không đuôi)'} có thể làm file không xem trước được.`,
          `Changing the extension ${before ? '.' + before : '(none)'} → ${after ? '.' + after : '(none)'} may stop the preview from working.`
        )
      );
    }
    const lower = clean.toLocaleLowerCase();
    if (siblings.some((s) => s.normalize('NFC').toLocaleLowerCase() === lower)) {
      warnings.push(t('Thư mục này đã có mục cùng tên.', 'This folder already has an item with that name.'));
    }
    if (warnings.length && ackFor !== clean) {
      setWarn(`${warnings.join(' ')} ${t('Nhấn Enter lần nữa để vẫn lưu.', 'Press Enter again to save anyway.')}`);
      setAckFor(clean);
      return;
    }

    setSaving(true);
    try {
      await onSave(clean);
      skipBlur.current = true;
      finish();
    } catch {
      setWarn(t('Không đổi được tên. Thử lại.', 'Could not rename. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <div className={`flex min-w-0 items-center gap-1 ${className}`}>
        <span className="truncate">{value}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setDraft(value);
            setEditing(true);
          }}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-text-dark/50 transition hover:bg-chip hover:text-text-light"
          title={t('Đổi tên', 'Rename')}
          aria-label={t('Đổi tên', 'Rename')}
        >
          <Pencil size={12} />
        </button>
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1">
        <input
          ref={inputRef}
          value={draft}
          maxLength={V.NAME_MAX}
          disabled={saving}
          onChange={(e) => {
            setDraft(e.target.value);
            setWarn('');
            setAckFor(null);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              void commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
          onBlur={() => {
            // đang hiện cảnh báo thì không tự lưu khi bấm ra ngoài — chờ người dùng quyết
            if (skipBlur.current || ackFor !== null) {
              skipBlur.current = false;
              return;
            }
            void commit();
          }}
          aria-label={t('Tên mới', 'New name')}
          className="min-w-0 flex-1 rounded-lg border border-primary/50 bg-well px-2 py-1 text-[0.84rem] font-semibold text-text-light outline-none"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void commit()}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-primary-main transition hover:bg-primary/10"
          title={t('Lưu tên (Enter)', 'Save name (Enter)')}
          aria-label={t('Lưu tên', 'Save name')}
        >
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={14} />}
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={cancel}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-text-dark transition hover:bg-chip"
          title={t('Hủy (Esc)', 'Cancel (Esc)')}
          aria-label={t('Hủy', 'Cancel')}
        >
          <X size={13} />
        </button>
      </div>
      {warn && <div className="mt-1 text-[0.68rem] leading-snug text-danger">{warn}</div>}
    </div>
  );
}

export default function AppProto({ lang = 'vi' }: { lang?: 'vi' | 'en' }) {
  // t(vi, en): chuỗi hiển thị theo ngôn ngữ đang chọn — mặc định tiếng Việt
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  /** Lỗi khi mở / giải mã 1 file → câu cho người dùng. */
  const fileErrorText = (e: unknown) =>
    Sync.isLockedError(e)
      ? t(
          'File này đang tạm khóa vì két vượt hạn mức của gói hiện tại. Dữ liệu vẫn còn nguyên — gia hạn hoặc xóa bớt file (Cài đặt → Dung lượng) là mở lại được.',
          'This file is temporarily locked because the vault is over your current plan’s limit. Nothing is deleted — renew or delete some files (Settings → Storage) to unlock it.'
        )
      : t('Không giải mã được file này (dữ liệu có thể đã bị sửa).', 'Could not decrypt this file (the data may have been altered).');
  /** Tooltip khi rê chuột (như Windows): tên + giờ tạo đầy đủ (+ giờ cập nhật nếu có). */
  const whenTip = (name: string, created: number, updated?: number) =>
    [
      name,
      ...(created ? [`${t('Tạo lúc', 'Created')}: ${new Date(created).toLocaleString(t('vi-VN', 'en-US'))}`] : []),
      ...(updated && updated !== created
        ? [`${t('Cập nhật', 'Updated')}: ${new Date(updated).toLocaleString(t('vi-VN', 'en-US'))}`]
        : []),
    ].join('\n');
  /** giờ:phút ngày/tháng — gọn để vừa màn điện thoại; khác năm nay thì thêm năm 2 số. Đầy đủ xem ở tooltip. */
  const shortWhen = (ts: number) => {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    const day = `${p(d.getDate())}/${p(d.getMonth() + 1)}`;
    const yr = d.getFullYear() === new Date().getFullYear() ? '' : `/${String(d.getFullYear()).slice(2)}`;
    return `${p(d.getHours())}:${p(d.getMinutes())} ${day}${yr}`;
  };
  /** giờ gọn cho thẻ lưới: hôm nay chỉ hiện giờ, ngày khác chỉ hiện ngày (đủ cả 2 ở chú thích khi rê chuột) */
  const tileWhen = (ts: number) => {
    const d = new Date(ts);
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return `${p(d.getHours())}:${p(d.getMinutes())}`;
    const yr = d.getFullYear() === now.getFullYear() ? '' : `/${String(d.getFullYear()).slice(2)}`;
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}${yr}`;
  };
  const [meta, setMeta] = useState<V.VaultRecord | null>(() => V.loadVault());
  /** mở két ra bản cũ hơn bản máy này đã thấy — chờ người dùng quyết */
  const [rollback, setRollback] = useState<{ got: number; seen: number } | null>(null);
  /** thời điểm két tự khóa vì không thao tác — nhắc trên màn mở két (thông báo nổi chỉ hiện 2,4 giây) */
  const [autoLockedAt, setAutoLockedAt] = useState<number | null>(null);
  const [screen, setScreen] = useState<Screen>(() => (V.loadVault() ? 'unlock' : 'welcome'));
  const [folders, setFolders] = useState<FolderNode[]>([]);
  const [decoded, setDecoded] = useState<Decoded[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [serverJson, setServerJson] = useState('{}');
  /** trạng thái đồng bộ server ('off' = bản build không nối server) */
  const sync = useSyncExternalStore(Sync.subscribe, Sync.getStatus);

  // create
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [seed, setSeed] = useState('');
  const [seedSaved, setSeedSaved] = useState(false);
  /** vị trí 3 từ (0-11) đang hỏi lại; null = đang xem 12 từ */
  const [seedQuiz, setSeedQuiz] = useState<number[] | null>(null);
  const [quizAns, setQuizAns] = useState<string[]>([]);

  // unlock
  const [unlockMode, setUnlockMode] = useState<'pw' | 'seed'>('pw');
  const [unlockPw, setUnlockPw] = useState('');
  const [unlockSeed, setUnlockSeed] = useState('');
  // vân tay / Face ID (Telegram): loại cảm biến khi máy này mở két được bằng nó, null = không
  const [bioUnlock, setBioUnlock] = useState<BioType | null>(null);
  /** chỉ tự hiện hộp quét 1 lần mỗi lần mở app (không hiện lại sau khi khóa tay / tự khóa) */
  const bioAutoTried = useRef(false);
  // Cài đặt → vân tay / Face ID. null = máy / Telegram không hỗ trợ
  // on: vân tay mở két đang mở; decoy: (ở két chính) vân tay đang mở két phụ
  const [bioDevice, setBioDevice] = useState<{ type: BioType; on: boolean; decoy: boolean } | null>(null);
  const [bioPwOpen, setBioPwOpen] = useState(false);
  /** bật vân tay cho két nào (chỉ két chính có lựa chọn két phụ) */
  const [bioTarget, setBioTarget] = useState<'main' | 'decoy'>('main');
  const [bioPw, setBioPw] = useState('');
  const [bioErr, setBioErr] = useState('');
  const [bioBusy, setBioBusy] = useState(false);
  // Cài đặt → két phụ (mật khẩu thứ hai). decoyHas: máy có két phụ (luôn false khi đang ở két phụ)
  const [decoyHas, setDecoyHas] = useState(false);
  const [decoyOpen, setDecoyOpen] = useState(false);
  const [decoyPw, setDecoyPw] = useState('');
  const [decoyPw2, setDecoyPw2] = useState('');
  const [decoyErr, setDecoyErr] = useState('');
  const [decoyBusy, setDecoyBusy] = useState(false);
  const [decoyDelAsk, setDecoyDelAsk] = useState(false);
  // vân tay đang mở két chính → hỏi chuyển sang két phụ (bị ép quét thì ra két phụ)
  const [bioSwitchOpen, setBioSwitchOpen] = useState(false);
  const [bioSwitchPw, setBioSwitchPw] = useState('');
  const [bioSwitchErr, setBioSwitchErr] = useState('');
  /** mật khẩu két phụ vừa tạo — để chuyển vân tay ngay mà không hỏi lại; xóa khi xong / khóa két */
  const createdDecoyPw = useRef('');

  // đặt mật khẩu cho máy này (sau khi mở bằng seed trên máy chưa từng đặt mật khẩu)
  const [devicePw, setDevicePw] = useState('');
  const [devicePw2, setDevicePw2] = useState('');
  /** "Quên mật khẩu": mở bằng 12 từ rồi đặt mật khẩu mới cho máy đã có mật khẩu */
  const [pwReset, setPwReset] = useState(false);

  // Cài đặt → mật khẩu máy này (đổi / đặt). null = chưa biết máy có mật khẩu chưa.
  const [deviceHasPw, setDeviceHasPw] = useState<boolean | null>(null);
  const [cpOpen, setCpOpen] = useState(false);
  const [forgetAsk, setForgetAsk] = useState(false);
  // máy chưa có (hoặc vừa quên) mật khẩu: màn mở khóa mở sẵn ô 12 từ
  useEffect(() => {
    const id = V.loadVault()?.vaultId;
    if (!id) return;
    V.hasDeviceTrust(id).then(
      (has) => {
        setDeviceHasPw(has);
        if (!has) setUnlockMode('seed');
      },
      () => {}
    );
  }, []);
  const [cpMode, setCpMode] = useState<'pw' | 'seed'>('pw');
  const [cpCur, setCpCur] = useState('');
  const [cpSeed, setCpSeed] = useState('');
  const [cpNew, setCpNew] = useState('');
  const [cpNew2, setCpNew2] = useState('');
  const [cpErr, setCpErr] = useState('');
  const [cpBusy, setCpBusy] = useState(false);

  // add
  const [addType, setAddType] = useState<'note' | 'credential'>('note');
  const [fUser, setFUser] = useState('');
  const [fPass, setFPass] = useState('');
  const [fTotp, setFTotp] = useState('');
  const [showFPass, setShowFPass] = useState(false);
  const [fGenOpen, setFGenOpen] = useState(false); // bảng tạo mật khẩu trong ô soạn
  const [editPassId, setEditPassId] = useState<string | null>(null); // mục đang đổi mật khẩu (ô xổ)

  // folder
  const [currentFolder, setCurrentFolder] = useState<string | null>(null);
  const [showNewFolder, setShowNewFolder] = useState(false);
  // bảng "Thêm vào két" mở từ nút + nổi
  const [addSheet, setAddSheet] = useState(false);
  // "Gửi tự hủy": ids = các mục két gửi kèm ([] = chỉ lời nhắn); link = đã tạo xong
  const [share, setShare] = useState<{ ids: string[]; link: string } | null>(null);
  const [shareMsg, setShareMsg] = useState('');
  const [shareTtl, setShareTtl] = useState(86400);
  // toàn màn hình của Telegram trên máy tính (nút □ ở đầu két)
  const [isFull, setIsFull] = useState(() => tg.isFullscreen());
  useEffect(() => tg.onFullscreenChanged(setIsFull), []);
  // ảnh đang phóng to toàn màn hình (xem nhanh ở hàng xổ hoặc màn chi tiết)
  const [zoomImg, setZoomImg] = useState<{ src: string; alt: string } | null>(null);
  const closeZoom = useCallback(() => setZoomImg(null), []);
  // Telegram Desktop bỏ qua tải xuống kiểu <a download> → file đã giải mã chờ người dùng bấm "Lưu vào máy…"
  const [pendingSaves, setPendingSaves] = useState<{ id: number; blob: Blob; name: string; dir: string; saved: boolean }[]>([]);
  const saveSeq = useRef(0);
  // tên thư mục đang xuất (để lưu ra máy đúng tên đó); '' = nhiều mục rời
  const [saveFolderName, setSaveFolderName] = useState('');
  const [folderName, setFolderName] = useState('');
  // gọn danh sách: chỉ hiện 3 dòng, mũi tên xổ ra phần còn lại (xổ ra tối đa 10 dòng, hơn thì cuộn)
  // chuyển thư mục: chọn 1 thư mục khác làm cha (hoặc về gốc két)
  const [moveSrc, setMoveSrc] = useState<FolderNode | null>(null);
  const [moveDest, setMoveDest] = useState<string>('root');
  const fileInput = useRef<HTMLInputElement | null>(null);
  const csvInput = useRef<HTMLInputElement | null>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  // nhập mật khẩu từ CSV: kết quả đọc file, chờ người dùng xem lại rồi đưa vào hàng chờ
  /** màn "Mã 2 lớp" kiểu Authenticator (mọi mục có khóa mã 2 lớp + nhập từ Google Authenticator) */
  const [authOpen, setAuthOpen] = useState(false);
  const [csvPreview, setCsvPreview] = useState<
    (CsvImportResult & { fileName: string; dupInVault: number; fresh: CsvImportResult['creds'] }) | null
  >(null);

  // tìm theo tên + sắp xếp trong thư mục đang mở
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  // xem danh sách kiểu hàng dọc (mặc định) hoặc dạng lưới ô vuông như trình quản lý file
  // — nhớ lựa chọn này giữa các lần mở lại trang
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    const raw = localStorage.getItem(VIEW_MODE_KEY);
    return raw === 'grid' ? 'grid' : 'list';
  });
  useEffect(() => {
    localStorage.setItem(VIEW_MODE_KEY, viewMode);
  }, [viewMode]);
  // cỡ ô trong dạng lưới, như "Biểu tượng lớn / trung bình / nhỏ" của Windows — mặc định trung bình
  const [tileSize, setTileSize] = useState<TileSize>(() => {
    const raw = localStorage.getItem(TILE_SIZE_KEY);
    return raw === 'l' || raw === 's' ? raw : 'm';
  });
  const [sizeMenu, setSizeMenu] = useState(false);
  const tileText = tileSize === 's' ? 'text-[0.66rem]' : tileSize === 'l' ? 'text-[0.82rem]' : 'text-[0.72rem]';
  useEffect(() => {
    localStorage.setItem(TILE_SIZE_KEY, tileSize);
  }, [tileSize]);
  // tự khóa két sau N phút không thao tác (0 = tắt)
  const [autoLockMin, setAutoLockMin] = useState<number>(() => {
    const raw = localStorage.getItem(AUTO_LOCK_KEY);
    // mặc định 5 phút; chỉ nhận đúng các mức có trên nút (2 / 5 / 10 / tắt) — giá trị lạ → 5
    if (raw === null) return 5;
    const n = Number(raw);
    return AUTO_LOCK_STEPS.includes(n) ? n : 5;
  });
  const lastActRef = useRef(Date.now());
  // chuyển nhiều mục đã tick sang thư mục khác
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkDest, setBulkDest] = useState('root');
  // nháp đã ghi xuống máy: đánh dấu file nào đã lưu blob để khỏi ghi lại
  const persistedFiles = useRef<Set<string>>(new Set());
  // chỉ ghi/xóa nháp SAU KHI đã đọc lại nháp cũ — tránh việc mới mở trang (hàng chờ rỗng)
  // là xóa sạch nháp của lần trước
  const draftsReady = useRef(false);

  // hàng chờ: file đã chọn + ghi chú đã thêm, bấm "Gửi N mục lên server" mới mã hóa & lưu
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [uploadPct, setUploadPct] = useState(0);
  // kéo file từ máy thả vào vùng két để thêm vào hàng chờ, không cần bấm "Tải file lên"
  const [isDragOver, setIsDragOver] = useState(false);

  // ô soạn ghi chú mở ra từ nút "Ghi chú" (cạnh nút Tải file lên)
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteTitle, setNoteTitle] = useState('');

  // chặn rời đi khi còn file/văn bản chưa bấm gửi
  const [leaveAsk, setLeaveAsk] = useState<null | { run: () => void }>(null);

  // xổ tại chỗ: bấm hàng trong danh sách là mở nhanh ngay dưới hàng đó, bấm lần nữa thu gọn
  // — không nhảy sang màn chi tiết nữa
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // mục cần xổ ra ngay sau khi đổi thư mục / đổi màn (mở từ Cài đặt — revealItem)
  const revealAfterMove = useRef<string | null>(null);
  const [peekUrl, setPeekUrl] = useState('');
  const [peekText, setPeekText] = useState('');
  const [peekLoading, setPeekLoading] = useState('');
  const [peekKind, setPeekKind] = useState<'image' | 'video' | 'audio' | 'text' | 'other'>('other');
  const [peekBig, setPeekBig] = useState(false);
  // đổi file ngay trong panel xổ ra (giống màn chi tiết, không cần nhảy trang)
  const [peekReplace, setPeekReplace] = useState<{
    file: File;
    url: string;
    kind: 'image' | 'video' | 'audio' | 'text' | 'other';
    text: string;
  } | null>(null);
  const [peekReplacing, setPeekReplacing] = useState(false);
  const [peekReplacePct, setPeekReplacePct] = useState(0);
  const peekReplaceInputRef = useRef<HTMLInputElement | null>(null);

  // detail + export
  const [active, setActive] = useState<Decoded | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  // hộp thoại nhập mật khẩu cho các thao tác nhạy cảm (xuất / xóa)
  const [auth, setAuth] = useState<{ title: string; desc: string; run: () => Promise<void> } | null>(
    null
  );
  const [authPw, setAuthPw] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [fileUrl, setFileUrl] = useState('');
  const [fileText, setFileText] = useState('');
  const [fileLoading, setFileLoading] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [replacePct, setReplacePct] = useState(0);
  // file mới đã chọn nhưng CHƯA gửi: chờ bấm "Gửi lên server" mới mã hóa & thay
  const [stagedReplace, setStagedReplace] = useState<File | null>(null);
  // xem trước file mới (đọc thẳng trên máy, chưa lên server): ảnh/video/audio/text hiện ngay
  const [stagedPreview, setStagedPreview] = useState<{
    url: string;
    kind: 'image' | 'video' | 'audio' | 'text' | 'other';
    text: string;
  } | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  /** bỏ file mới đang chờ + thu hồi URL xem trước */
  const clearStaged = useCallback(() => {
    setStagedReplace(null);
    setStagedPreview((p) => {
      if (p?.url) URL.revokeObjectURL(p.url);
      return null;
    });
  }, []);

  /** bỏ file mới đang chờ trong panel xổ ra */
  const clearPeekReplace = useCallback(() => {
    setPeekReplace((p) => {
      if (p?.url) URL.revokeObjectURL(p.url);
      return null;
    });
  }, []);

  // đổi mục / rời màn chi tiết thì bỏ file mới đang chờ (chưa gửi thì chưa có gì thay đổi)
  useEffect(() => {
    clearStaged();
  }, [active?.id, screen, clearStaged]);

  const refresh = useCallback(async (rec?: V.VaultRecord | null) => {
    const record = rec ?? V.loadVault();
    if (!record) return;
    setFolders(await V.readFolderNames(record));
    const out: Decoded[] = [];
    for (const it of record.items) {
      try {
        const r = await V.readItem(it);
        out.push({ ...it, titleText: r.title, bodyText: r.body });
      } catch {
        /* bỏ qua mục hỏng */
      }
    }
    setMeta(record);
    setDecoded(out);
    setServerJson(V.serverView());
  }, []);

  useEffect(() => {
    setServerJson(V.serverView());
  }, [screen, meta, showServer]);

  // két vừa đổi do bản từ máy khác (đồng bộ nền) → đọc lại danh sách
  useEffect(
    () =>
      Sync.onRemoteChange((kind) => {
        void refresh();
        if (kind === 'merged') setToast(tr('Đã gộp thay đổi từ máy khác.', 'Merged changes from another device.'));
      }),
    [refresh]
  );

  /* ------------------------------- đổi tên ------------------------------- */
  /** thư mục đang đổi tên ngay trên dòng của nó (bút chì ở danh sách) */
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  // mục vừa bấm "Đổi tên" ở chế độ chọn: phần xổ mở ra với ô tên đang sửa sẵn
  const [renamePeekId, setRenamePeekId] = useState<string | null>(null);

  /** tên các mục khác cùng thư mục — chỉ để cảnh báo trùng tên, không chặn */
  const siblingTitles = (d: { id: string; parentId: string | null }) =>
    decoded.filter((x) => x.parentId === d.parentId && x.id !== d.id).map((x) => x.titleText);

  const siblingFolderNames = (id: string) => {
    const parent = folders.find((f) => f.id === id)?.parentId ?? null;
    return folders.filter((f) => f.parentId === parent && f.id !== id).map((f) => f.name);
  };

  async function renameItemTo(id: string, name: string) {
    const rec = await V.renameItem(id, name);
    await refresh(rec);
    const it = rec.items.find((x) => x.id === id);
    setActive((a) => (a && a.id === id ? { ...a, titleText: V.cleanName(name), updatedAt: it?.updatedAt } : a));
  }

  /** Thêm / đổi / xóa khóa mã 2 lớp của mục tài khoản (uri '' = xóa). */
  async function saveCredTotp(id: string, b: CredBody, uri: string): Promise<boolean> {
    const body = credJson({ ...b, totp: uri });
    try {
      const rec = await V.updateItemBody(id, body);
      await refresh(rec);
      const it = rec.items.find((x) => x.id === id);
      setActive((a) => (a && a.id === id ? { ...a, bodyText: body, updatedAt: it?.updatedAt } : a));
      setToast(uri ? tr('Đã lưu khóa mã 2 lớp.', '2FA key saved.') : tr('Đã xóa khóa mã 2 lớp.', '2FA key removed.'));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  /** Đổi mật khẩu của mục tài khoản; giữ lại 1 mật khẩu trước (phòng trang web chưa đổi được). */
  async function saveCredPass(id: string, b: CredBody, pass: string): Promise<boolean> {
    if (pass === b.pass) return true;
    // chưa có mật khẩu (mục chỉ có mã 2 lớp) thì không có gì để giữ lại
    const body = credJson({ ...b, pass, extra: b.pass ? { ...b.extra, prevPass: b.pass, prevPassAt: Date.now() } : b.extra });
    try {
      const rec = await V.updateItemBody(id, body);
      await refresh(rec);
      setToast(tr('Đã lưu mật khẩu mới.', 'New password saved.'));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function renameFolderTo(id: string, name: string) {
    const rec = await V.renameFolder(id, name);
    await refresh(rec);
  }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  /*
   * Clipboard tự xóa: mật khẩu / seed chép ra ngoài sẽ bị ghi đè bằng chuỗi rỗng sau
   * CLIP_CLEAR_MS, và ngay khi khóa két. Chỉ so nội dung trước khi xóa khi trình duyệt
   * đã cấp quyền đọc clipboard (không bật hộp hỏi quyền); không đọc được thì vẫn xóa.
   * Trình duyệt chỉ cho ghi clipboard khi trang đang được focus — lỡ hẹn lúc trang ở
   * nền thì xóa ngay khi người dùng quay lại.
   */
  const clipSecret = useRef('');
  const clipDue = useRef(0);
  const clipTimer = useRef<number | null>(null);

  const clearClipboard = useCallback(async (force = false) => {
    const secret = clipSecret.current;
    if (!secret) return;
    if (!force && Date.now() < clipDue.current) return;
    try {
      let same = true;
      try {
        const st = await navigator.permissions?.query({ name: 'clipboard-read' as PermissionName });
        if (st?.state === 'granted') same = (await navigator.clipboard.readText()) === secret;
      } catch {
        /* không hỏi được quyền đọc → coi như vẫn là thứ mình đã chép */
      }
      if (same) await navigator.clipboard.writeText('');
      clipSecret.current = '';
      if (clipTimer.current) window.clearTimeout(clipTimer.current);
      clipTimer.current = null;
    } catch {
      /* trang không có focus → thử lại khi quay lại trang */
    }
  }, []);

  useEffect(() => {
    // lỡ hẹn xóa (trang mất focus) → thử lại ngay lần trang có focus / người dùng chạm, gõ phím
    const retry = () => {
      if (clipSecret.current && document.visibilityState === 'visible') void clearClipboard();
    };
    const evs: [EventTarget, string][] = [
      [window, 'focus'],
      [document, 'visibilitychange'],
      [window, 'pointerdown'],
      [window, 'keydown'],
    ];
    for (const [el, ev] of evs) el.addEventListener(ev, retry, { capture: true, passive: true });
    return () => {
      for (const [el, ev] of evs) el.removeEventListener(ev, retry, { capture: true });
    };
  }, [clearClipboard]);

  const copySecret = useCallback(
    async (text: string, msg: string) => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        setToast(t('Không copy được — trình duyệt chặn clipboard.', 'Could not copy — the browser blocked the clipboard.'));
        return;
      }
      clipSecret.current = text;
      clipDue.current = Date.now() + CLIP_CLEAR_MS;
      if (clipTimer.current) window.clearTimeout(clipTimer.current);
      clipTimer.current = window.setTimeout(() => void clearClipboard(), CLIP_CLEAR_MS);
      setToast(
        `${msg} ${t(`Clipboard tự xóa sau ${CLIP_CLEAR_MS / 1000} giây.`, `Clipboard clears in ${CLIP_CLEAR_MS / 1000} seconds.`)}`
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearClipboard, lang]
  );

  /* ------------------ tự khóa két sau N phút không thao tác ------------------ */
  useEffect(() => {
    localStorage.setItem(AUTO_LOCK_KEY, String(autoLockMin));
  }, [autoLockMin]);

  useEffect(() => {
    // mọi lúc khóa két đang nằm trong RAM: trong két, xem chi tiết, chờ đặt mật khẩu máy mới,
    // hoặc đang hỏi có mở bản két cũ hơn không
    const unlocked =
      screen === 'vault' || screen === 'detail' || screen === 'settings' || screen === 'deviceTrust' || !!rollback;
    if (!unlocked || !autoLockMin) return;
    lastActRef.current = Date.now();
    const bump = () => {
      lastActRef.current = Date.now();
    };
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    // kiểm tra mỗi 5 giây: tab bị ẩn / treo máy vẫn khóa đúng lúc, không phụ thuộc setTimeout dài
    const id = window.setInterval(() => {
      if (Date.now() - lastActRef.current >= autoLockMin * 60000) {
        // đợi khóa xong rồi mới báo — không thì thông báo "Đã khóa" của doLock ghi đè lên
        void doLock().then(() => {
          setAutoLockedAt(Date.now());
          setToast(
            t(
              `Đã tự khóa sau ${autoLockMin} phút không thao tác.`,
              `Auto-locked after ${autoLockMin} minute(s) of inactivity.`
            )
          );
        });
      }
    }, 5000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(id);
    };
  }, [screen, autoLockMin, rollback]);

  /* ------------- nháp chưa gửi: ghi xuống máy (đã mã hóa) để đóng tab không mất ------------- */
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const lockingRef = useRef(false);

  async function persistDrafts(list: PendingItem[]) {
    if (!draftsReady.current || !V.isUnlocked()) return;
    try {
    const entries: D.DraftEntry[] = [];
    for (const p of list) {
      if (p.kind === 'file') {
        if (!persistedFiles.current.has(p.key)) {
          try {
            await D.putBlob(p.key, await V.sealDraftBlob(p.key, p.file));
            persistedFiles.current.add(p.key);
          } catch {
            /* máy hết chỗ / két vừa khóa thì nháp file này không lưu được, thôi */
          }
        }
        entries.push({
          kind: 'file',
          file: {
            key: p.key,
            name: p.file.name,
            type: p.file.type,
            size: p.file.size,
            lastModified: p.file.lastModified,
            ...(p.dir ? { dir: p.dir } : {}),
          },
        });
      } else if (p.kind === 'cred') {
        entries.push({
          kind: 'cred',
          key: p.key,
          title: p.title,
          user: p.user,
          pass: p.pass,
          note: p.note,
          ...(p.totp ? { totp: p.totp } : {}),
        });
      } else {
        entries.push({ kind: 'note', key: p.key, title: p.title, body: p.body });
      }
    }
    // dọn blob của mục vừa bị bỏ khỏi hàng chờ
    const keep = new Set(entries.filter((e) => e.kind === 'file').map((e) => e.file.key));
    for (const k of [...persistedFiles.current]) {
      if (!keep.has(k)) {
        persistedFiles.current.delete(k);
        await D.delBlob(k);
      }
    }
    if (!entries.length) {
      await D.clearAll();
      return;
    }
    await D.saveQueue({ v: 2, savedAt: Date.now(), sealed: await V.sealDraftJson(entries) });
    } catch {
      /* két khóa giữa chừng: lần mở sau sẽ ghi lại */
    }
  }

  useEffect(() => {
    if (!meta || !draftsReady.current) return;
    // debounce: gõ thêm hay bỏ 1 mục liên tục thì chỉ ghi một lần
    const timer = window.setTimeout(() => void persistDrafts(pending), 400);
    return () => window.clearTimeout(timer);
  }, [pending, meta]);

  /* ----------------------- giải mã file khi mở chi tiết ---------------------- */
  useEffect(() => {
    if (screen !== 'detail' || !active || active.type !== 'file') return;
    let revoked = '';
    let cancelled = false;
    (async () => {
      setFileLoading(t('Đang giải mã trên máy bạn…', 'Decrypting on your device…'));
      setFileUrl('');
      setFileText('');
      try {
        const { blob, meta: fm } = await V.decryptFile(active, (d, t2) => {
          if (!cancelled)
            setFileLoading(
              t(
                `Đang giải mã trên máy bạn… ${Math.round((d / t2) * 100)}%`,
                `Decrypting on your device… ${Math.round((d / t2) * 100)}%`
              )
            );
        });
        if (cancelled) return;
        const kind = V.fileKind(fm.mime, active.titleText);
        if (kind === 'text') {
          setFileText((await blob.text()).slice(0, 200000));
        } else if (kind === 'image') {
          // ảnh: dùng data URL để khóa két / đổi trang lúc nào cũng không làm <img> mất ảnh giữa chừng
          if (!cancelled) setFileUrl(await blobToDataUrl(blob));
        } else if (kind !== 'other') {
          revoked = URL.createObjectURL(blob);
          setFileUrl(revoked);
        }
      } catch (e) {
        if (!cancelled) setError(fileErrorText(e));
      }
      if (!cancelled) setFileLoading('');
    })();
    return () => {
      cancelled = true;
      // trễ 3s: để trình duyệt nhả <video>/<img> trước khi thu hồi URL
      if (revoked) setTimeout(() => URL.revokeObjectURL(revoked), 3000);
    };
  }, [screen, active]);

  /* ------------- giải mã nhanh cho hàng đang xổ tại chỗ (không đổi màn) ------------- */
  const expandedItem = useMemo(
    () => (expandedId ? decoded.find((d) => d.id === expandedId) ?? null : null),
    [decoded, expandedId]
  );

  // chỉ chạy lại khi đổi mục / đổi file, không phải mỗi lần danh sách được đọc lại
  const expandedRef = useRef(expandedItem);
  expandedRef.current = expandedItem;
  const peekKey = expandedItem ? `${expandedItem.id}|${expandedItem.blobId ?? ''}|${expandedItem.updatedAt ?? ''}|${expandedItem.bodyText}` : '';

  useEffect(() => {
    const expandedItem = expandedRef.current;
    setPeekUrl('');
    setPeekText('');
    setPeekLoading('');
    setPeekKind('other');
    setPeekBig(false);
    if (!expandedItem || expandedItem.type !== 'file') return;
    const fm = parseFileMeta(expandedItem.type, expandedItem.bodyText);
    const kind = V.fileKind(fm.mime, expandedItem.titleText);
    setPeekKind(kind);
    if (kind === 'other') return;
    // file quá lớn thì không giải mã cả file chỉ để xem cho vui — để màn chi tiết lo
    if (fm.size > 40 * 1024 * 1024) {
      setPeekKind('other');
      setPeekBig(true);
      return;
    }
    let revoked = '';
    let cancelled = false;
    (async () => {
      setPeekLoading(tr('Đang giải mã trên máy bạn…', 'Decrypting on your device…'));
      try {
        const { blob, meta: pm } = await V.decryptFile(expandedItem, (d, n) => {
          if (!cancelled && n > 1)
            setPeekLoading(tr(`Đang giải mã trên máy bạn… ${Math.round((d / n) * 100)}%`, `Decrypting on your device… ${Math.round((d / n) * 100)}%`));
        });
        if (cancelled) return;
        const k = V.fileKind(pm.mime, expandedItem.titleText);
        setPeekKind(k);
        if (k === 'text') setPeekText((await blob.text()).slice(0, 8000));
        else if (k === 'image') setPeekUrl(await blobToDataUrl(blob));
        else {
          revoked = URL.createObjectURL(blob);
          setPeekUrl(revoked);
        }
      } catch (e) {
        // file tạm khóa (vượt hạn mức gói) thì nói rõ; mục hỏng thì im lặng, không làm vỡ danh sách
        if (!cancelled && Sync.isLockedError(e)) {
          setPeekKind('text');
          setPeekText(
            tr(
              '🔒 File đang tạm khóa: két vượt hạn mức của gói hiện tại. Gia hạn hoặc xóa bớt file (Cài đặt → Dung lượng) để mở lại — dữ liệu vẫn còn nguyên.',
              '🔒 File temporarily locked: the vault is over your plan’s limit. Renew or delete some files (Settings → Storage) to unlock it — nothing is deleted.'
            )
          );
        }
      }
      if (!cancelled) setPeekLoading('');
    })();
    return () => {
      cancelled = true;
      if (revoked) setTimeout(() => URL.revokeObjectURL(revoked), 3000);
    };
  }, [peekKey]);

  // đổi thư mục / đổi màn / khóa két → thu gọn hết (trừ mục vừa được mở từ Cài đặt)
  useEffect(() => {
    setExpandedId(revealAfterMove.current);
    revealAfterMove.current = null;
  }, [currentFolder, screen]);

  // đổi hàng đang xổ / đổi màn → bỏ file mới đang chờ (chưa gửi thì chưa có gì thay đổi)
  useEffect(() => {
    clearPeekReplace();
  }, [expandedId, clearPeekReplace]);

  // bấm Esc để đóng nhanh: màn chi tiết → về két; panel xổ tại chỗ đang mở → thu gọn
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (authOpen) {
        setAuthOpen(false);
      } else if (screen === 'detail') {
        setActive(null);
        setScreen('vault');
      } else if (screen === 'settings') {
        setScreen('vault');
      } else if (expandedId) {
        setExpandedId(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, expandedId, authOpen]);

  /* --------------------------------- helpers -------------------------------- */
  const folderPath = useMemo(() => {
    const chain: { id: string | null; name: string }[] = [{ id: null, name: t('Két', 'Vault') }];
    let cur = currentFolder;
    let guard = 0;
    const stack: { id: string; name: string }[] = [];
    while (cur && guard++ < 50) {
      const f = folders.find((x) => x.id === cur);
      if (!f) break;
      stack.unshift({ id: f.id, name: f.name });
      cur = f.parentId;
    }
    return [...chain, ...stack];
  }, [currentFolder, folders, lang]);

  const subFolders = useMemo(
    () =>
      folders
        .filter((f) => f.parentId === currentFolder)
        .sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    [folders, currentFolder]
  );

  // đích có thể chuyển tới: mọi thư mục trừ chính nó, con của nó, và cha hiện tại
  const moveTargets = useMemo(() => {
    if (!moveSrc) return [] as { id: string; path: string }[];
    const banned = new Set<string>([moveSrc.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of folders) {
        if (f.parentId && banned.has(f.parentId) && !banned.has(f.id)) {
          banned.add(f.id);
          grew = true;
        }
      }
    }
    const pathOf = (f: FolderNode): string => {
      const chain = [f.name];
      let cur = f.parentId;
      let guard = 0;
      while (cur && guard++ < 20) {
        const p = folders.find((x) => x.id === cur);
        if (!p) break;
        chain.unshift(p.name);
        cur = p.parentId;
      }
      return chain.join(' / ');
    };
    return folders
      .filter((f) => !banned.has(f.id) && f.id !== moveSrc.parentId)
      .map((f) => ({ id: f.id, path: pathOf(f) }))
      .sort((a, b) => a.path.localeCompare(b.path, 'vi'));
  }, [folders, moveSrc]);

  // đích cho "di chuyển nhiều mục": bỏ chính các thư mục đang tick + mọi thư mục con của chúng
  const bulkTargets = useMemo(() => {
    const pickedFolders = picked.filter((id) => folders.some((f) => f.id === id));
    const banned = new Set(pickedFolders);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of folders) {
        if (f.parentId && banned.has(f.parentId) && !banned.has(f.id)) {
          banned.add(f.id);
          grew = true;
        }
      }
    }
    const pathOf = (f: FolderNode): string => {
      const chain = [f.name];
      let cur = f.parentId;
      let guard = 0;
      while (cur && guard++ < 20) {
        const p = folders.find((x) => x.id === cur);
        if (!p) break;
        chain.unshift(p.name);
        cur = p.parentId;
      }
      return chain.join(' / ');
    };
    return folders
      .filter((f) => !banned.has(f.id))
      .map((f) => ({ id: f.id, path: pathOf(f) }))
      .sort((a, b) => a.path.localeCompare(b.path, 'vi'));
  }, [folders, picked]);

  useEffect(() => {
    // đổi thư mục không làm mất file/ghi chú đang chờ — chỉ đóng ô soạn ghi chú
    // và bỏ từ khóa tìm của thư mục cũ (khỏi vào thư mục mới lại trắng danh sách)
    setQuery('');
    setNoteDraft('');
    setNoteTitle('');
    setNoteOpen(false);
    setLeaveAsk(null);
  }, [currentFolder]);

  const currentItems = useMemo(
    () => decoded.filter((d) => d.parentId === currentFolder),
    [decoded, currentFolder]
  );

  /* --------------------------------- tìm kiếm -------------------------------- */
  // Gõ không dấu vẫn ra ("anh" → "Ảnh"), và tìm trong CẢ KÉT chứ không riêng thư mục đang mở:
  // khớp tên thư mục, tên file/ghi chú/tài khoản, nội dung ghi chú, tên đăng nhập.
  const q = normText(query.trim());

  // đường dẫn đầy đủ của từng thư mục — để kết quả tìm kiếm biết mục đó nằm ở đâu
  const folderPaths = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of folders) {
      const chain = [f.name];
      let cur = f.parentId;
      let guard = 0;
      while (cur && guard++ < 20) {
        const p = folders.find((x) => x.id === cur);
        if (!p) break;
        chain.unshift(p.name);
        cur = p.parentId;
      }
      m.set(f.id, chain.join(' / '));
    }
    return m;
  }, [folders]);

  const hitFolders = useMemo(
    () => (q ? folders.filter((f) => normText(f.name).includes(q)) : []),
    [folders, q]
  );

  const hitItems = useMemo(() => {
    if (!q) return [] as Decoded[];
    return decoded.filter((d) => {
      const b = parseBody(d.type, d.bodyText);
      return normText(`${d.titleText} ${b.note} ${b.user}`).includes(q);
    });
  }, [decoded, q]);

  // mục tài khoản cho phần kiểm tra mật khẩu bị lộ / dùng lại (Cài đặt)
  const credsForCheck = useMemo(
    () =>
      decoded
        .filter((d) => d.type === 'credential')
        .map((d) => ({ id: d.id, title: d.titleText, pass: parseBody(d.type, d.bodyText).pass })),
    [decoded]
  );

  // mục tài khoản có khóa mã 2 lớp — cho màn "Mã 2 lớp"
  const authEntries = useMemo<AuthEntry[]>(
    () =>
      decoded
        .filter((d) => d.type === 'credential')
        .map((d) => {
          const b = parseBody(d.type, d.bodyText);
          return { id: d.id, title: d.titleText, user: b.user, uri: b.totp };
        })
        .filter((e) => e.uri),
    [decoded]
  );

  /** Lưu các tài khoản nhập từ Google Authenticator: mỗi tài khoản 1 mục (chỉ có khóa mã 2 lớp). */
  async function saveAuthAccounts(list: NewAuthAccount[]): Promise<boolean> {
    try {
      const rec = await V.addItems(
        list.map((a) => ({
          type: 'credential' as const,
          title: a.title,
          body: credJson({ user: a.user, pass: '', note: '', totp: a.uri, extra: {} }),
        })),
        currentFolder
      );
      await refresh(rec);
      Sync.reportStep('item');
      setToast(t(`Đã lưu ${list.length} mã 2 lớp vào két.`, `Saved ${list.length} 2FA code(s) to the vault.`));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  /** Từ Cài đặt / màn Mã 2 lớp mở thẳng 1 mục: về đúng thư mục của nó, xổ mục ra. */
  function revealItem(id: string) {
    const d = decoded.find((x) => x.id === id);
    if (!d) return;
    setQuery('');
    setError('');
    setShowPass(false);
    // đổi thư mục / màn → hiệu ứng thu gọn chạy rồi mới xổ mục; không đổi gì thì xổ luôn
    if ((d.parentId ?? null) !== currentFolder || screen !== 'vault') revealAfterMove.current = id;
    else setExpandedId(id);
    setCurrentFolder(d.parentId ?? null);
    setScreen('vault');
    setTimeout(() => {
      document.querySelector('[data-panel="quick-peek"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 120);
  }

  const pathOfItem = (d: Decoded): string =>
    (d.parentId && folderPaths.get(d.parentId)) || tr('Két', 'Vault');

  // ---- sắp xếp: mặc định = thư mục A→Z, mục mới nhất trước (như cũ) ----
  const visibleFolders = useMemo(() => {
    if (q) {
      return [...hitFolders].sort((a, b) =>
        (folderPaths.get(a.id) ?? a.name).localeCompare(folderPaths.get(b.id) ?? b.name, 'vi')
      );
    }
    const list = subFolders;
    if (sortMode === 'default') return list;
    const dir = sortMode === 'old' || sortMode === 'name-asc' || sortMode === 'size-asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortMode === 'size-desc' || sortMode === 'size-asc') {
        return (countIn(a.id) - countIn(b.id)) * dir;
      }
      if (sortMode === 'name-asc' || sortMode === 'name-desc') {
        return a.name.localeCompare(b.name, 'vi') * dir;
      }
      return (a.createdAt - b.createdAt) * dir;
    });
  }, [subFolders, q, sortMode, hitFolders, folderPaths]);

  const visibleItems = useMemo(() => {
    const list = q ? [...hitItems].sort((a, b) => b.createdAt - a.createdAt) : currentItems;
    if (q || sortMode === 'default') return list;
    const dir = sortMode === 'old' || sortMode === 'name-asc' || sortMode === 'size-asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortMode === 'size-desc' || sortMode === 'size-asc') {
        const sa = parseFileMeta(a.type, a.bodyText).size;
        const sb = parseFileMeta(b.type, b.bodyText).size;
        return (sa - sb) * dir;
      }
      if (sortMode === 'name-asc' || sortMode === 'name-desc') {
        return a.titleText.localeCompare(b.titleText, 'vi') * dir;
      }
      return (a.createdAt - b.createdAt) * dir;
    });
  }, [currentItems, q, sortMode, hitItems]);

  function countIn(folderId: string): number {
    let n = 0;
    const stack = [folderId];
    while (stack.length) {
      const cur = stack.pop() as string;
      n += decoded.filter((d) => d.parentId === cur).length;
      for (const f of folders) if (f.parentId === cur) stack.push(f.id);
    }
    return n;
  }

  const hasTextDraft =
    addType === 'credential' ? !!(fUser.trim() || fPass.trim() || fTotp.trim()) : !!noteDraft.trim();
  const unsentCount = pending.length + (hasTextDraft ? 1 : 0);
  const pendingBytes = pending.reduce(
    (s, p) => s + (p.kind === 'file' ? p.file.size : new Blob([pendingBodyText(p)]).size),
    0
  );
  const sendLabel = pending.length
    ? t(`Gửi ${pending.length} mục lên server`, `Send ${pending.length} item(s) to the server`)
    : t('Chưa có gì trong hàng chờ', 'Nothing in the queue yet');

  // chặn đóng tab / tải lại khi đang gõ dở chữ chưa đưa vào hàng chờ
  // (hàng chờ thì đã lưu nháp xuống máy, đóng tab vẫn còn)
  useEffect(() => {
    if (!hasTextDraft) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasTextDraft]);

  function guardLeave(run: () => void) {
    if (hasTextDraft && !busy) {
      setLeaveAsk({ run });
      return;
    }
    run();
  }

  function goUp() {
    if (!currentFolder) return;
    const f = folders.find((x) => x.id === currentFolder);
    guardLeave(() => setCurrentFolder(f?.parentId ?? null));
  }

  /* --------------------------------- actions -------------------------------- */
  // đặt mật khẩu mới (tạo két lần đầu / đặt mật khẩu riêng cho máy) phải đủ mạnh:
  // tối thiểu 8 ký tự, có cả chữ hoa lẫn chữ thường, và ít nhất 1 ký tự đặc biệt.
  // Mật khẩu cũ tạo trước quy định này vẫn mở két bình thường — chỉ áp dụng khi ĐẶT MỚI.
  function passwordIssue(candidate: string): string | null {
    if (candidate.length < 8)
      return t('Mật khẩu phải từ 8 ký tự.', 'Password must be at least 8 characters.');
    if (!/[a-z]/.test(candidate) || !/[A-Z]/.test(candidate))
      return t(
        'Mật khẩu phải có cả chữ hoa và chữ thường.',
        'Password must include both uppercase and lowercase letters.'
      );
    if (!/[^A-Za-z0-9]/.test(candidate))
      return t(
        'Mật khẩu phải có ít nhất 1 ký tự đặc biệt.',
        'Password must include at least 1 special character.'
      );
    return null;
  }

  async function doCreate() {
    const issue = passwordIssue(pw);
    if (issue) return setError(issue);
    if (pw !== pw2) return setError(t('Hai lần nhập mật khẩu không khớp.', 'The two passwords don’t match.'));
    setError('');
    setSeed(V.generateSeed());
    setSeedSaved(false);
    setSeedQuiz(null);
    setQuizAns([]);
    setScreen('seed');
  }

  /** Ẩn 12 từ, hỏi lại 3 từ ở vị trí ngẫu nhiên (khác nhau, xếp tăng dần). */
  function startSeedQuiz() {
    const pos = new Set<number>();
    const rnd = new Uint32Array(1);
    while (pos.size < 3) {
      crypto.getRandomValues(rnd);
      pos.add(rnd[0] % 12);
    }
    setSeedQuiz([...pos].sort((a, b) => a - b));
    setQuizAns(['', '', '']);
    setError('');
  }

  function checkSeedQuiz() {
    if (!seedQuiz || busy) return;
    const words = seed.split(' ');
    const norm = (w: string) => w.normalize('NFKC').trim().toLowerCase();
    const wrong = seedQuiz.filter((pos, k) => norm(quizAns[k] ?? '') !== norm(words[pos] ?? ''));
    if (wrong.length) {
      setError(
        t(
          `Từ số ${wrong.map((p) => p + 1).join(', ')} chưa đúng. Xem lại bản đã chép — nếu chép sai, bấm “Quay lại xem 12 từ” để chép lại.`,
          `Word #${wrong.map((p) => p + 1).join(', #')} is not right. Check your copy — if it’s wrong, tap “Back to the 12 words” and write them again.`
        )
      );
      return;
    }
    void finishCreate();
  }

  async function finishCreate() {
    setBusy(t('Đang tạo khóa trên máy bạn…', 'Generating the key on your device…'));
    setError('');
    try {
      const rec = await V.createVault(pw, seed);
      Sync.reportStep('vault'); // phễu: chỉ đếm số, không biết là ai (lib/sync.ts)
      // két mới thì không mang nháp của lần trước sang
      persistedFiles.current.clear();
      void D.clearAll();
      draftsReady.current = true;
      setPending([]);
      await refresh(rec);
      // đồng bộ ngay từ két mới (như lúc mở két — enterVault): không thì két chỉ nằm trên máy này
      // tới lần mở két sau, mất máy trước đó là mất hết những gì đã cất
      Sync.startSync();
      setCurrentFolder(null);
      setScreen('vault');
      setToast(t('Đã tạo két. Khóa chỉ nằm trên máy bạn.', 'Vault created. The key stays only on your device.'));
      setPw('');
      setPw2('');
      setSeed('');
    } catch {
      setError(t('Không tạo được két. Thử lại.', 'Could not create the vault. Try again.'));
    }
    setBusy('');
  }

  /** Mở lại két → lấy hàng chờ đã lưu tạm trên máy từ lần trước. */
  async function restoreDrafts() {
    const rec = await D.readQueue();
    let items: D.DraftEntry[] = [];
    if (rec?.v === 2) {
      try {
        items = await V.openDraftJson<D.DraftEntry[]>(rec.sealed);
      } catch {
        // không giải mã được (nháp của két khác / bị sửa) → bỏ, không để rác
        await D.clearAll();
      }
    } else if (rec?.v === 1) {
      items = rec.items;
    }
    if (!items.length) {
      draftsReady.current = true;
      return;
    }
    const out: PendingItem[] = [];
    for (const e of items) {
      if (e.kind === 'file') {
        const stored = await D.getBlob(e.file.key);
        if (!stored) continue;
        let blob: Blob;
        try {
          if (stored instanceof Blob) {
            // nháp cũ dạng rõ → ghi đè ngay bằng bản mã hóa
            blob = stored;
            await D.putBlob(e.file.key, await V.sealDraftBlob(e.file.key, stored));
          } else {
            blob = await V.openDraftBlob(e.file.key, stored, e.file.type);
          }
        } catch {
          continue;
        }
        persistedFiles.current.add(e.file.key);
        out.push({
          kind: 'file',
          key: e.file.key,
          file: new File([blob], e.file.name, {
            type: e.file.type,
            lastModified: e.file.lastModified,
          }),
          ...(e.file.dir ? { dir: e.file.dir } : {}),
        });
      } else if (e.kind === 'cred') {
        out.push({
          kind: 'cred',
          key: e.key,
          title: e.title,
          user: e.user,
          pass: e.pass,
          note: e.note,
          ...(e.totp ? { totp: e.totp } : {}),
        });
      } else {
        out.push({ kind: 'note', key: e.key, title: e.title, body: e.body });
      }
    }
    if (rec?.v === 1) {
      // hàng chờ cũ dạng rõ → ghi đè ngay bằng bản mã hóa
      try {
        await D.saveQueue({ v: 2, savedAt: Date.now(), sealed: await V.sealDraftJson(items) });
      } catch {
        /* lần ghi nháp kế tiếp sẽ ghi lại */
      }
    }
    draftsReady.current = true;
    if (!out.length) return;
    setPending((prev) => (prev.length ? prev : out));
    setToast(
      t(
        `Đã khôi phục ${out.length} mục nháp chưa gửi từ lần trước.`,
        `Restored ${out.length} unsent draft item(s) from last time.`
      )
    );
  }

  /**
   * Sau khi có DEK: giải mã chỉ mục (kiểm toàn vẹn + chống lùi phiên bản), dọn bản cũ,
   * nâng cấp AAD rồi vào két. acceptRollback = người dùng đã đồng ý mở bản cũ hơn.
   */
  async function enterVault(acceptRollback: boolean) {
    await V.openIndex({ acceptRollback });
    setRollback(null);
    setAutoLockedAt(null);
    await V.purgeExpired();
    await V.upgradeToAad();
    // chỉ mục đã mở + kiểm toàn vẹn → đồng bộ nền với server (nếu bản build có nối server)
    Sync.startSync();

    // Mở bằng seed trên máy chưa từng đặt mật khẩu -> hỏi đặt mật khẩu cho máy
    // này trước khi vào két (không bắt buộc, có thể bỏ qua).
    if (V.needsDevicePassword()) {
      setScreen('deviceTrust');
      return;
    }

    await refresh();
    await restoreDrafts();
    setCurrentFolder(null);
    setScreen('vault');
  }

  async function resolveRollback(open: boolean) {
    if (!open) {
      V.lock();
      setRollback(null);
      setMeta(V.loadVault());
      return;
    }
    setBusy(t('Đang mở bản két này…', 'Opening this vault version…'));
    try {
      await enterVault(true);
    } catch {
      V.lock();
      setRollback(null);
      setError(t('Không mở được két. Thử lại.', 'Could not open the vault. Try again.'));
    }
    setBusy('');
  }

  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const bioName = (type: BioType) => (type === 'face' ? 'Face ID' : type === 'finger' ? t('vân tay', 'fingerprint') : t('vân tay / Face ID', 'biometrics'));

  /** Lỗi mở két cần người dùng quyết (bản két cũ hơn) hoặc két hỏng — true = đã xử lý xong. */
  function unlockBlocked(e: unknown): boolean {
    if (e instanceof V.VaultRollbackError) {
      // DEK vẫn trong RAM — chờ người dùng chọn mở bản này hay khóa lại
      setRollback({ got: e.got, seen: e.seen });
      return true;
    }
    if (e instanceof V.VaultTamperedError) {
      V.lock();
      setError(
        t(
          'Mật khẩu/seed đúng nhưng chỉ mục két không qua kiểm tra toàn vẹn — dữ liệu két đã bị sửa hoặc hỏng. Két chưa được mở.',
          'Password/seed is correct but the vault index failed its integrity check — the vault data was altered or corrupted. The vault was not opened.'
        )
      );
      return true;
    }
    return false;
  }

  /** Mở két bằng vân tay / Face ID: Telegram quét xong trả khóa đã cất trong máy. */
  async function doBioUnlock() {
    const rec = meta;
    if (!rec || busy || rollback) return;
    setError('');
    const token = await biometry.authenticate(t('Mở két KetKin', 'Unlock your KetKin vault'));
    if (!token) {
      setError(t('Chưa quét được. Thử lại hoặc nhập mật khẩu.', 'The scan did not succeed. Try again or enter the password.'));
      return;
    }
    setBusy(t('Đang mở két…', 'Unlocking…'));
    try {
      await V.unlockWithBiometric(rec, token); // có thể là két phụ
      setMeta(V.loadVault());
      await enterVault(false);
    } catch (e) {
      if (!unlockBlocked(e)) {
        V.lock();
        setError(
          t(
            `Không mở được bằng ${bioName(bioUnlock ?? 'unknown')} — hãy nhập mật khẩu. Nếu lần sau vẫn lỗi: Cài đặt → tắt rồi bật lại.`,
            `Could not unlock with ${bioName(bioUnlock ?? 'unknown')} — enter the password. If it keeps failing: Settings → turn it off and on again.`
          )
        );
      }
    }
    setBusy('');
  }

  // màn mở khóa: máy này mở được bằng vân tay / Face ID không (két đã bật + Telegram còn giữ khóa)
  useEffect(() => {
    if (screen !== 'unlock' || !meta) return;
    let gone = false;
    void (async () => {
      const has = await V.anyBiometricUnlock().catch(() => false);
      const info = has ? await biometry.info() : null;
      const ready = !!info?.available && info.accessGranted && info.tokenSaved;
      if (gone) return;
      setBioUnlock(ready && info ? info.type : null);
      if (ready && !bioAutoTried.current) {
        bioAutoTried.current = true;
        void doBioUnlock();
      }
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy lại khi đổi màn / đổi két
  }, [screen, meta?.vaultId]);

  async function doUnlock() {
    let rec = meta;
    if (!rec) {
      // máy chưa có két: tìm két gắn với 12 từ này trên server rồi mở như thường
      if (unlockMode !== 'seed' || !Sync.syncEnabled()) {
        setError(
          t(
            'Máy này chưa có két. Tạo két mới — hoặc mở bằng 12 từ trên bản app có nối server.',
            'There is no vault on this device. Create one — or unlock with the 12 words in a build connected to a server.'
          )
        );
        return;
      }
      if (!V.isValidSeedPhrase(unlockSeed)) {
        setError(t('Seed không đúng. Kiểm tra lại thứ tự và chính tả.', 'The seed is incorrect. Check the order and spelling.'));
        return;
      }
      setBusy(t('Đang tìm két của bạn trên server…', 'Looking for your vault on the server…'));
      setError('');
      try {
        rec = await Sync.restoreFromServer(unlockSeed);
      } catch {
        setBusy('');
        setError(t('Không kết nối được server. Thử lại.', 'Cannot reach the server. Try again.'));
        return;
      }
      if (!rec) {
        setBusy('');
        setError(
          t(
            'Server không có két nào gắn với 12 từ này. Kiểm tra lại 12 từ, hoặc tạo két mới.',
            'The server has no vault for these 12 words. Check the words, or create a new vault.'
          )
        );
        return;
      }
      setMeta(rec);
    }
    setBusy(
      unlockMode === 'pw'
        ? t('Đang tính khóa từ mật khẩu…', 'Deriving the key from your password…')
        : t('Đang tính khóa từ seed…', 'Deriving the key from the seed…')
    );
    setError('');
    try {
      if (unlockMode === 'pw') {
        V.beginPasswordAttempt();
        try {
          await V.unlockWithPassword(rec, unlockPw);
        } catch (e) {
          // không mở được két chính: có thể là mật khẩu của két phụ
          if (e instanceof V.VaultRollbackError || !(await V.unlockDecoy(unlockPw))) throw e;
          setMeta(V.loadVault());
        } finally {
          // đúng két nào hay sai đều tốn cùng thời gian (xem padPasswordAttempt)
          await V.padPasswordAttempt(unlockPw);
        }
      } else await V.unlockWithSeed(rec, unlockSeed, { resetPassword: pwReset });
      setUnlockPw('');
      setUnlockSeed('');
      await enterVault(false);
    } catch (e) {
      if (unlockBlocked(e)) {
        /* đã báo */
      } else if (unlockMode === 'pw' && e instanceof V.DeviceNotTrustedError) {
        setError(
          t(
            'Máy này chưa có mật khẩu (chưa đặt, hoặc đã bấm "Quên máy này") — bấm "12 từ khóa" ở trên để mở, xong đặt mật khẩu mới cho máy này.',
            'This device has no password (never set, or "Forget this device" was used) — tap "12 words" above to unlock, then set a new password for this device.'
          )
        );
      } else {
        setError(
          unlockMode === 'pw'
            ? t('Sai mật khẩu. Thử lại hoặc mở bằng 12 từ khóa.', 'Wrong password. Try again or unlock with the 12 words.')
            : t('Seed không đúng. Kiểm tra lại thứ tự và chính tả.', 'The seed is incorrect. Check the order and spelling.')
        );
      }
    }
    setBusy('');
  }

  /** Sau khi mở két bằng seed trên máy mới: đặt mật khẩu riêng cho máy này để lần sau không cần gõ lại seed. */
  async function finishDeviceTrust() {
    if (!meta) return;
    const issue = passwordIssue(devicePw);
    if (issue) return setError(issue);
    if (devicePw !== devicePw2) return setError(t('Hai lần nhập mật khẩu không khớp.', 'The two passwords don’t match.'));
    setBusy(t('Đang đặt mật khẩu cho máy này…', 'Setting the password for this device…'));
    setError('');
    try {
      await V.setDevicePassword(meta.vaultId, devicePw);
      setDevicePw('');
      setDevicePw2('');
      if (pwReset) {
        setPwReset(false);
        setToast(t('Đã đổi mật khẩu cho máy này. Mật khẩu cũ không mở được két nữa.', 'Password changed for this device. The old password no longer opens the vault.'));
      }
      await refresh();
      await restoreDrafts();
      setCurrentFolder(null);
      setScreen('vault');
    } catch {
      setError(t('Không đặt được mật khẩu. Thử lại.', 'Could not set the password. Try again.'));
    }
    setBusy('');
  }

  /** Bỏ qua đặt mật khẩu cho máy này — vẫn vào két được, lần sau phải dùng lại seed. */
  async function skipDeviceTrust() {
    V.skipDevicePassword();
    setDevicePw('');
    setDevicePw2('');
    setPwReset(false);
    setError('');
    await refresh();
    await restoreDrafts();
    setCurrentFolder(null);
    setScreen('vault');
  }

  function resetChangePw() {
    setCpOpen(false);
    setCpCur('');
    setCpSeed('');
    setCpNew('');
    setCpNew2('');
    setCpErr('');
  }

  /** Mở trang Cài đặt: hỏi trước máy này đã có mật khẩu chưa (đổi hay đặt mới). */
  function resetBio() {
    setBioPwOpen(false);
    setBioTarget('main');
    setBioPw('');
    setBioErr('');
  }

  function resetDecoy() {
    setDecoyOpen(false);
    setDecoyPw('');
    setDecoyPw2('');
    setDecoyErr('');
    setDecoyDelAsk(false);
    setBioSwitchOpen(false);
    setBioSwitchPw('');
    setBioSwitchErr('');
    createdDecoyPw.current = '';
  }

  function openSettings() {
    resetChangePw();
    resetBio();
    resetDecoy();
    setDecoyHas(!V.isDecoy() && V.hasDecoy());
    setBioDevice(null);
    const bioVault = meta?.vaultId;
    if (bioVault)
      void (async () => {
        const info = await biometry.info();
        if (!info?.available) return;
        const has = await V.hasBiometricUnlock(bioVault).catch(() => false);
        const dec = await V.decoyHasBiometric().catch(() => false);
        const ok = info.accessGranted && info.tokenSaved;
        setBioDevice({ type: info.type, on: has && ok, decoy: dec && ok });
      })();
    setForgetAsk(false);
    setDeviceHasPw(null);
    if (meta) void V.hasDeviceTrust(meta.vaultId).then((has) => {
      setDeviceHasPw(has);
      setCpMode(has ? 'pw' : 'seed');
    });
    setScreen('settings');
  }

  /** Cài đặt → đổi (hoặc đặt) mật khẩu máy này; chứng minh lại bằng mật khẩu hiện tại hoặc 12 từ. */
  async function doChangePw() {
    const rec = V.loadVault() ?? meta;
    if (!rec || cpBusy) return;
    const proofPw = cpMode === 'pw';
    if (proofPw && !cpCur) return setCpErr(t('Nhập mật khẩu hiện tại.', 'Enter the current password.'));
    if (!proofPw && !V.isValidSeedPhrase(cpSeed))
      return setCpErr(t('12 từ không đúng. Kiểm tra lại thứ tự và chính tả.', 'The 12 words are incorrect. Check the order and spelling.'));
    const issue = passwordIssue(cpNew);
    if (issue) return setCpErr(issue);
    if (cpNew !== cpNew2) return setCpErr(t('Hai lần nhập mật khẩu mới không khớp.', 'The two new passwords don’t match.'));
    if (proofPw && cpNew === cpCur) return setCpErr(t('Mật khẩu mới phải khác mật khẩu hiện tại.', 'The new password must differ from the current one.'));
    setCpErr('');
    setCpBusy(true);
    try {
      // 2 két (chính / phụ) không được trùng mật khẩu — câu báo không nói lộ là có két kia
      if (await V.opensOtherVault(cpNew)) {
        setCpErr(t('Không dùng được mật khẩu này. Chọn mật khẩu khác.', 'This password cannot be used. Choose another one.'));
        setCpBusy(false);
        return;
      }
      await V.changeDevicePassword(rec, proofPw ? { password: cpCur } : { seed: cpSeed }, cpNew);
      const had = deviceHasPw;
      resetChangePw();
      setDeviceHasPw(true);
      setCpMode('pw');
      setToast(
        had
          ? t('Đã đổi mật khẩu cho máy này. Máy khác vẫn dùng mật khẩu riêng của chúng.', 'Password changed for this device. Other devices keep their own passwords.')
          : t('Đã đặt mật khẩu cho máy này.', 'Password set for this device.')
      );
    } catch (e) {
      setCpErr(e instanceof V.WrongProofError ? e.message : t('Không đổi được mật khẩu. Thử lại.', 'Could not change the password. Try again.'));
    }
    setCpBusy(false);
  }

  /** Cài đặt → bật mở két bằng vân tay / Face ID (cần mật khẩu máy này để lấy lại khóa két). */
  async function doBioOn() {
    const rec = V.loadVault() ?? meta;
    if (!rec || bioBusy || !bioDevice) return;
    const toDecoy = bioTarget === 'decoy';
    if (!bioPw) return setBioErr(toDecoy ? t('Nhập mật khẩu két phụ.', 'Enter the second vault’s password.') : t('Nhập mật khẩu máy này.', 'Enter this device’s password.'));
    setBioBusy(true);
    setBioErr('');
    try {
      const info = await biometry.info();
      if (!info?.available) throw new Error(t('Máy này không dùng được vân tay / Face ID trong Telegram.', 'Biometrics are not available in Telegram on this device.'));
      if (!info.accessGranted) {
        if (info.accessRequested) {
          biometry.openSettings();
          throw new Error(
            t(
              `Trước đây bạn đã không cho KetKin dùng ${bioName(info.type)}. Bật lại quyền trong cài đặt vừa mở rồi thử lại.`,
              `You previously did not allow KetKin to use ${bioName(info.type)}. Allow it in the settings that just opened, then try again.`
            )
          );
        }
        if (!(await biometry.requestAccess(t('Mở két KetKin nhanh, không cần gõ mật khẩu', 'Unlock KetKin quickly without typing the password'))))
          throw new Error(t(`Chưa được phép dùng ${bioName(info.type)}.`, `Permission to use ${bioName(info.type)} was not granted.`));
      }
      if (toDecoy) await V.enableDecoyBiometric(bioPw, (token) => biometry.setToken(token));
      else await V.enableBiometricUnlock(rec, bioPw, (token) => biometry.setToken(token));
      setBioDevice({ ...bioDevice, on: !toDecoy, decoy: toDecoy });
      resetBio();
      setBioSwitchOpen(false);
      createdDecoyPw.current = '';
      setToast(
        toDecoy
          ? t(`Đã bật: ${bioName(bioDevice.type)} mở két phụ. Két chính mở bằng mật khẩu.`, `On: ${bioName(bioDevice.type)} opens the second vault. Open the main vault with its password.`)
          : t(`Đã bật mở két bằng ${bioName(bioDevice.type)} trên máy này.`, `${bioName(bioDevice.type)} unlock is on for this device.`)
      );
    } catch (e) {
      setBioErr(
        e instanceof V.WrongProofError
          ? toDecoy
            ? t('Mật khẩu két phụ không đúng.', 'Wrong password for the second vault.')
            : t('Mật khẩu không đúng.', 'Incorrect password.')
          : e instanceof Error
            ? e.message
            : t('Không bật được. Thử lại.', 'Could not turn it on. Try again.')
      );
    }
    setBioBusy(false);
  }

  async function doBioOff() {
    const vaultId = (V.loadVault() ?? meta)?.vaultId;
    if (!vaultId || bioBusy || !bioDevice) return;
    setBioBusy(true);
    try {
      await V.disableBiometricUnlock(vaultId);
      await V.disableDecoyBiometric();
      void biometry.clear();
      setBioDevice({ ...bioDevice, on: false, decoy: false });
      setBioUnlock(null);
      setToast(t(`Đã tắt mở két bằng ${bioName(bioDevice.type)}.`, `${bioName(bioDevice.type)} unlock is off.`));
    } catch {
      setBioErr(t('Không tắt được. Thử lại.', 'Could not turn it off. Try again.'));
    }
    setBioBusy(false);
  }

  /** Cài đặt → tạo két phụ: mật khẩu thứ hai mở một két riêng, chỉ trên máy này. */
  async function doCreateDecoy() {
    const rec = V.loadVault() ?? meta;
    if (!rec || decoyBusy) return;
    const issue = passwordIssue(decoyPw);
    if (issue) return setDecoyErr(issue);
    if (decoyPw !== decoyPw2) return setDecoyErr(t('Hai lần nhập mật khẩu không khớp.', 'The two passwords don’t match.'));
    setDecoyBusy(true);
    setDecoyErr('');
    try {
      // đang ở két phụ: trông như thật nhưng không tạo gì (không có két phụ lồng trong két phụ)
      if (V.isDecoy()) throw new Error(t('Không tạo được két phụ lúc này. Thử lại sau.', 'Could not create the second vault right now. Try again later.'));
      if (await V.verifyPassword(rec, decoyPw))
        throw new Error(t('Phải khác mật khẩu mở két chính.', 'It must differ from the password of your main vault.'));
      await V.createDecoy(decoyPw);
      const pw = decoyPw;
      resetDecoy();
      setDecoyHas(true);
      if (bioDevice?.on) {
        // vân tay đang mở két chính: hỏi ngay có chuyển sang két phụ không
        createdDecoyPw.current = pw;
        setBioSwitchOpen(true);
        return setDecoyBusy(false);
      }
      setToast(
        t(
          'Đã tạo két phụ. Khóa két rồi gõ mật khẩu thứ hai để vào két phụ và thêm vài thứ vô hại.',
          'Second vault created. Lock, then type the second password to enter it and add a few harmless things.'
        )
      );
    } catch (e) {
      setDecoyErr(e instanceof Error ? e.message : t('Không tạo được két phụ. Thử lại.', 'Could not create the second vault. Try again.'));
    }
    setDecoyBusy(false);
  }

  /** Chuyển vân tay / Face ID từ két chính sang két phụ (cần mật khẩu két phụ). */
  async function doSwitchBio() {
    if (decoyBusy || !bioDevice) return;
    const pw = createdDecoyPw.current || bioSwitchPw;
    if (!pw) return setBioSwitchErr(t('Nhập mật khẩu két phụ.', 'Enter the second vault’s password.'));
    setDecoyBusy(true);
    setBioSwitchErr('');
    try {
      await V.enableDecoyBiometric(pw, (token) => biometry.setToken(token));
      createdDecoyPw.current = '';
      setBioSwitchOpen(false);
      setBioSwitchPw('');
      setBioDevice({ ...bioDevice, on: false, decoy: true });
      setToast(
        t(
          `Đã chuyển: giờ ${bioName(bioDevice.type)} mở két phụ. Két chính mở bằng mật khẩu.`,
          `Done: ${bioName(bioDevice.type)} now opens the second vault. Open the main vault with its password.`
        )
      );
    } catch (e) {
      setBioSwitchErr(
        e instanceof V.WrongProofError
          ? t('Mật khẩu két phụ không đúng.', 'Wrong password for the second vault.')
          : e instanceof Error
            ? e.message
            : t('Không chuyển được. Thử lại.', 'Could not switch. Try again.')
      );
    }
    setDecoyBusy(false);
  }

  async function doDeleteDecoy() {
    if (decoyBusy || V.isDecoy()) return;
    setDecoyBusy(true);
    try {
      const mainId = (V.loadVault() ?? meta)?.vaultId;
      await V.deleteDecoy();
      // vân tay đang trỏ vào két phụ vừa xóa → bỏ khóa trong Telegram
      if (mainId && !(await V.hasBiometricUnlock(mainId).catch(() => false))) {
        void biometry.clear();
        if (bioDevice) setBioDevice({ ...bioDevice, on: false, decoy: false });
      } else if (bioDevice) setBioDevice({ ...bioDevice, decoy: false });
      resetDecoy();
      setDecoyHas(false);
      setToast(t('Đã xóa két phụ trên máy này.', 'The second vault was deleted from this device.'));
    } catch {
      setDecoyErr(t('Không xóa được két phụ. Thử lại.', 'Could not delete the second vault. Try again.'));
    }
    setDecoyBusy(false);
  }

  /** Cài đặt → Quên máy này: khóa két, bỏ mật khẩu của máy; lần sau phải mở bằng 12 từ. */
  async function doForgetDevice() {
    const vaultId = (V.loadVault() ?? meta)?.vaultId;
    if (!vaultId) return;
    setForgetAsk(false);
    if (V.isDecoy()) {
      // két phụ: chỉ khóa (két chính và mật khẩu của nó giữ nguyên), câu báo như thường
      await doLock();
      setToast(t('Đã quên máy này. Lần sau mở két ở đây phải gõ 12 từ.', 'This device was forgotten. Unlocking here now needs the 12 words.'));
      return;
    }
    await doLock();
    try {
      await V.forgetThisDevice(vaultId);
      void biometry.clear();
      setBioUnlock(null);
      setDeviceHasPw(false);
      setUnlockMode('seed');
      setToast(t('Đã quên máy này. Lần sau mở két ở đây phải gõ 12 từ.', 'This device was forgotten. Unlocking here now needs the 12 words.'));
    } catch {
      setToast(t('Đã khóa két nhưng chưa bỏ được mật khẩu của máy này — mở lại và thử lần nữa.', 'Locked, but the password could not be removed from this device — unlock and try again.'));
    }
  }

  /** Màn mở khóa → Quên máy này: như trong Cài đặt nhưng két đang khóa sẵn. */
  async function doForgetOnLock() {
    const vaultId = meta?.vaultId;
    if (!vaultId || busy) return;
    if (
      !confirm(
        t(
          'Bỏ mật khẩu đã lưu trên máy này? Két vẫn còn nguyên, nhưng từ giờ mở két ở đây phải gõ 12 từ.',
          'Remove the password saved on this device? Your vault stays intact, but unlocking here will need the 12 words from now on.'
        )
      )
    )
      return;
    try {
      await V.forgetThisDevice(vaultId);
      void biometry.clear();
      setBioUnlock(null);
      setDeviceHasPw(false);
      setUnlockMode('seed');
      setUnlockPw('');
      setError('');
      setToast(t('Đã quên máy này. Lần sau mở két ở đây phải gõ 12 từ.', 'This device was forgotten. Unlocking here now needs the 12 words.'));
    } catch {
      setError(t('Chưa bỏ được mật khẩu của máy này. Thử lại.', 'Could not remove the password from this device. Try again.'));
    }
  }

  async function doLock() {
    // tự khóa kiểm tra mỗi 5s: đang khóa dở (ghi nháp file lớn) thì không chạy chồng lần 2
    if (lockingRef.current) return;
    lockingRef.current = true;
    try {
      // ghi nốt nháp (đã mã hóa) trước khi bỏ DEK — thay đổi trong 400ms cuối không bị mất
      await persistDrafts(pendingRef.current);
    } finally {
      lockingRef.current = false;
    }
    Sync.stopSync();
    V.lock();
    setAuthOpen(false);
    // vừa khóa (tay hoặc tự khóa): không tự bật hộp quét vân tay / Face ID — người dùng tự bấm
    bioAutoTried.current = true;
    createdDecoyPw.current = '';
    setRollback(null);
    resetChangePw();
    setPwReset(false);
    void clearClipboard(true);
    draftsReady.current = false;
    setMeta(V.loadVault());
    purgeThumbCache();
    // xóa mọi thứ đã giải mã khỏi state: tên thư mục, nháp, nội dung file, ô soạn dở
    persistedFiles.current.clear();
    setPending([]);
    setPendingSaves([]);
    setZoomImg(null);
    setShare(null);
    setShareMsg('');
    setFolders([]);
    setFileUrl('');
    setFileText('');
    setPeekUrl('');
    setPeekText('');
    setExpandedId(null);
    clearStaged();
    clearPeekReplace();
    setNoteOpen(false);
    setNoteDraft('');
    setNoteTitle('');
    setFUser('');
    setFPass('');
    setFTotp('');
    setFGenOpen(false);
    setShowPass(false);
    setAuth(null);
    setAuthPw('');
    setMoveSrc(null);
    setBulkMoveOpen(false);
    setRenamingFolder(null);
    setQuery('');
    setSortMode('default');
    setSelectMode(false);
    setPicked([]);
    setDecoded([]);
    setActive(null);
    setScreen('unlock');
    setToast(t('Đã khóa. DEK đã xóa khỏi RAM.', 'Locked. The key has been cleared from memory.'));
    // màn mở khóa cần biết máy có mật khẩu không (nút "Quên máy này")
    const lockedId = V.loadVault()?.vaultId;
    if (lockedId) setDeviceHasPw(await V.hasDeviceTrust(lockedId).catch(() => null));
  }

  async function doCreateFolder() {
    if (!folderName.trim()) return setError(t('Cần đặt tên thư mục.', 'Enter a folder name.'));
    setError('');
    try {
      const rec = await V.createFolder(folderName.trim(), currentFolder);
      await refresh(rec);
      setFolderName('');
      setShowNewFolder(false);
    } catch {
      setError(t('Không tạo được thư mục.', 'Could not create the folder.'));
    }
  }

  async function doMoveFolder() {
    if (!moveSrc) return;
    setError('');
    try {
      const rec = await V.moveFolder(moveSrc.id, moveDest === 'root' ? null : moveDest);
      await refresh(rec);
      setMoveSrc(null);
      setMoveDest('root');
    } catch (e) {
      setMoveSrc(null);
      setError(e instanceof Error ? e.message : t('Không chuyển được thư mục.', 'Could not move the folder.'));
    }
  }

  function addFilesToPending(list: (File | PickedFile)[]) {
    const files: PickedFile[] = list.map((x) => (x instanceof File ? { file: x, dir: '' } : x));
    if (!files.length) return;
    setError('');
    const tooBig = files.filter((f) => f.file.size > V.MAX_FILE_SIZE);
    const ok = files.filter((f) => f.file.size <= V.MAX_FILE_SIZE);
    if (tooBig.length) {
      setError(
        t(
          `${tooBig.length} file vượt ${V.formatBytes(V.MAX_FILE_SIZE)} — mỗi file tối đa chừng đó.`,
          `${tooBig.length} file(s) exceed ${V.formatBytes(V.MAX_FILE_SIZE)} — each file can be at most that size.`
        )
      );
    }
    if (ok.length) {
      setPending((prev) => {
        const sig = (p: { file: File; dir?: string }) => `${p.dir ?? ''}/${p.file.name}:${p.file.size}:${p.file.lastModified}`;
        const seen = new Set(prev.flatMap((p) => (p.kind === 'file' ? [sig(p)] : [])));
        const add: PendingItem[] = ok
          .map(({ file: f, dir }) => ({
            kind: 'file' as const,
            key: `f-${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
            file: f,
            ...(dir ? { dir } : {}),
          }))
          .filter((p) => !seen.has(sig(p)));
        return [...prev, ...add];
      });
    }
  }

  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    addFilesToPending(files);
  }

  function tooManyFilesError(n?: number) {
    setError(
      t(
        `Thư mục có ${n ? `${n} file` : 'quá nhiều file'} — mỗi lần thêm tối đa ${MAX_FOLDER_FILES} file. Chia nhỏ thư mục rồi thêm từng phần.`,
        `The folder has ${n ? `${n} files` : 'too many files'} — at most ${MAX_FOLDER_FILES} files per upload. Split it up and add it in parts.`
      )
    );
  }

  // tải cả thư mục: giữ đường dẫn từng file để lúc gửi tạo lại đúng cây thư mục trong két
  function onPickFolder(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = fromFolderInput(e.target.files ?? []);
    e.target.value = '';
    if (picked.length > MAX_FOLDER_FILES) return tooManyFilesError(picked.length);
    addFilesToPending(picked);
  }

  // kéo-thả file trực tiếp vào vùng két — cùng hàng chờ với nút "Tải file lên"
  function onVaultDragOver(e: React.DragEvent) {
    if (selectMode) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setIsDragOver(true);
  }
  function onVaultDragLeave(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
  }
  function onVaultDrop(e: React.DragEvent) {
    if (selectMode) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setIsDragOver(false);
    const plain = Array.from(e.dataTransfer.files ?? []);
    // có thư mục trong đồ thả → đi hết cây thư mục (phải đọc ngay trong sự kiện, trước await)
    fromDrop(e.dataTransfer)
      .then((picked) => addFilesToPending(picked ?? plain))
      .catch((err) =>
        err instanceof TooManyFiles
          ? tooManyFilesError()
          : setError(t('Không đọc được thư mục vừa thả. Thử nút "Tải cả thư mục".', 'Could not read the dropped folder. Try the "Upload a whole folder" button.'))
      );
  }

  function removePending(key: string | string[]) {
    const drop = new Set(Array.isArray(key) ? key : [key]);
    setPending((prev) => prev.filter((p) => !drop.has(p.key)));
  }

  // một dòng trong hàng chờ: file lẻ / ghi chú / tài khoản
  const pendingItemRow = (p: PendingItem) => (
    <div
      key={p.key}
      className="flex items-center gap-2 rounded-lg border border-line bg-well px-2 py-1.5"
    >
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-chip text-text-dark">
        {p.kind === 'file' ? (
          <FileIcon size={12} />
        ) : p.kind === 'cred' ? (
          <KeyRound size={12} />
        ) : (
          <FileText size={12} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[0.78rem] text-text-light">
          {p.kind === 'file' ? p.file.name : pendingName(p)}
        </div>
        <div className="mono truncate text-[0.66rem] text-text-dark">
          {p.kind === 'file'
            ? `${p.dir ? `${p.dir}/ · ` : ''}${V.formatBytes(p.file.size)} · ${kindLabel(p.file.name, p.file.type)}`
            : p.kind === 'cred'
              ? `${t('tài khoản', 'account')} · ${p.user || t('chưa có tên đăng nhập', 'no login yet')}${p.totp ? ` · ${t('có mã 2 lớp', '2FA')}` : ''}`
              : `${t('ghi chú', 'note')} · ${p.body.length} ${t('ký tự', 'characters')}`}
        </div>
      </div>
      <button
        onClick={() => removePending(p.key)}
        className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-text-dark/60 transition hover:bg-danger/10 hover:text-danger"
        title={t('Bỏ khỏi hàng chờ', 'Remove from the queue')}
      >
        <X size={12} />
      </button>
    </div>
  );

  /** Chọn file CSV mật khẩu (Chrome, Bitwarden…) → đọc trên máy → bảng xem trước. */
  async function onPickCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > 20 * 1024 * 1024) {
      setError(t('File CSV quá lớn (trên 20 MB) — có đúng là file mật khẩu không?', 'The CSV file is too large (over 20 MB) — is it really a password export?'));
      return;
    }
    try {
      const r = importCsv(await file.text(), {
        site: t('Trang', 'Site'),
        badTotp: t('Mã 2 lớp (không đọc được)', '2FA (unreadable)'),
      });
      // bỏ mục đã có trong két (cùng tên, tên đăng nhập, mật khẩu) và đang nằm trong hàng chờ
      const have = new Set<string>();
      for (const d of decoded) {
        if (d.type !== 'credential') continue;
        const b = parseBody(d.type, d.bodyText);
        have.add(credKey(d.titleText, b.user, b.pass));
      }
      for (const p of pending) if (p.kind === 'cred') have.add(credKey(p.title, p.user, p.pass));
      const fresh = r.creds.filter((c) => !have.has(credKey(c.title, c.user, c.pass)));
      setCsvPreview({ ...r, fileName: file.name, dupInVault: r.creds.length - fresh.length, fresh });
    } catch (err) {
      if (err instanceof CsvImportError && err.kind === 'no-columns')
        setError(
          t(
            'Không thấy cột mật khẩu trong file. Cần file CSV xuất từ trình duyệt / app quản lý mật khẩu (dòng đầu có tên cột như name, url, username, password).',
            'No password column found. Use a CSV exported from a browser / password manager (first line with column names like name, url, username, password).'
          )
        );
      else if (err instanceof CsvImportError && err.kind === 'too-big')
        setError(t('File có quá 10 000 dòng — chia nhỏ rồi nhập từng phần.', 'The file has more than 10,000 rows — split it and import in parts.'));
      else if (err instanceof CsvImportError)
        setError(t('File CSV trống.', 'The CSV file is empty.'));
      else setError(t('Không đọc được file này.', 'Could not read this file.'));
    }
  }

  /** Bảng xem trước → đưa các tài khoản mới vào hàng chờ (chưa lên server, như thêm tay). */
  function addCsvToQueue() {
    if (!csvPreview) return;
    const stamp = Date.now();
    const items: PendingItem[] = csvPreview.fresh.map((c, i) => ({
      kind: 'cred',
      key: `c-${stamp}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      title: c.title,
      user: c.user,
      pass: c.pass,
      note: c.note,
      ...(c.totp ? { totp: c.totp } : {}),
    }));
    setPending((prev) => [...prev, ...items]);
    setCsvPreview(null);
    setToast(
      t(
        `Đã đưa ${items.length} tài khoản vào hàng chờ — bấm "Gửi" để mã hóa & lưu.`,
        `${items.length} account(s) added to the queue — tap "Send" to encrypt & save.`
      )
    );
  }

  /** Nút trong ô soạn: đưa ghi chú / tài khoản vào hàng chờ y như file, chưa lên server. */
  function addComposerToQueue() {
    setError('');
    const key = `${addType === 'credential' ? 'c' : 'n'}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;

    if (addType === 'credential') {
      const user = fUser.trim();
      const pass = fPass.trim();
      if (!user) return setError(t('Cần tên đăng nhập.', 'Enter a username.'));
      let totp = '';
      if (fTotp.trim()) {
        const cfg = parseTotp(fTotp);
        if (!cfg) return setError(t('Khóa mã 2 lớp không hợp lệ — sửa lại hoặc xóa ô đó.', 'Invalid 2FA key — fix it or clear that field.'));
        totp = totpUri(cfg);
      }
      const title = noteTitle.trim() || user;
      setPending((prev) => [
        ...prev,
        { kind: 'cred', key, title, user, pass, note: noteDraft.trim(), ...(totp ? { totp } : {}) },
      ]);
      setFUser('');
      setFPass('');
      setFTotp('');
      setFGenOpen(false);
      setNoteDraft('');
      setNoteTitle('');
      setNoteOpen(false);
      return;
    }

    const body = noteDraft.trim();
    if (!body) return setError(t('Ghi chú trống — nhập nội dung rồi bấm thêm.', 'Empty note — type something before adding it.'));
    const title =
      noteTitle.trim() ||
      body.split('\n')[0].slice(0, 40) ||
      t(`Ghi chú ${new Date().toLocaleDateString('vi-VN')}`, `Note ${new Date().toLocaleDateString('en-US')}`);
    setPending((prev) => [...prev, { kind: 'note', key, title, body }]);
    setNoteDraft('');
    setNoteTitle('');
    setNoteOpen(false);
  }

  /**
   * Gửi lên server: mọi thứ đang nằm trong hàng chờ (file + ghi chú).
   * Ô soạn ghi chú còn chữ thì gom luôn vào đợt gửi này.
   * Chỉ gửi cái mới. File đã lưu trong thư mục KHÔNG bị gửi lại, không bị ghi đè.
   */
  async function doSendAll() {
    const draftBody = addType === 'note' ? noteDraft.trim() : '';
    const extra: PendingItem[] = draftBody
      ? [
          {
            kind: 'note',
            key: `n-draft-${Date.now()}`,
            title:
              noteTitle.trim() ||
              draftBody.split('\n')[0].slice(0, 40) ||
              t(`Ghi chú ${new Date().toLocaleDateString('vi-VN')}`, `Note ${new Date().toLocaleDateString('en-US')}`),
            body: draftBody,
          },
        ]
      : [];
    const queue = [...pending, ...extra];
    if (!queue.length) return setError(t('Hàng chờ trống — chọn file hoặc thêm ghi chú trước.', 'Queue is empty — choose a file or add a note first.'));
    if (busy) return;
    setError('');

    let last: V.VaultRecord | null = null;
    const failed: string[] = [];
    // mục chữ (ghi chú / tài khoản) liền nhau gom lại ghi két 1 lần — nhập vài trăm tài khoản từ CSV
    // không phải ghi lại cả két sau từng mục
    let batch: { p: PendingItem; idx: number }[] = [];
    const flush = async () => {
      if (!batch.length) return;
      const cur = batch;
      batch = [];
      try {
        last = await V.addItems(
          cur.map(({ p }) =>
            p.kind === 'cred'
              ? { type: 'credential' as const, title: p.title, body: pendingBodyText(p) }
              : { type: 'note' as const, title: p.kind === 'note' ? p.title : '', body: p.kind === 'note' ? p.body : '' }
          ),
          currentFolder,
          (d) => {
            const at = cur[d - 1];
            setBusy(t(`Đang mã hóa ${at.idx + 1}/${queue.length}: "${pendingName(at.p)}" …`, `Encrypting ${at.idx + 1}/${queue.length}: "${pendingName(at.p)}" …`));
          }
        );
      } catch {
        for (const { p } of cur) failed.push(pendingName(p));
      }
    };
    // tải cả thư mục: theo đường dẫn của file, dùng lại thư mục trùng tên đã có hoặc tạo mới,
    // tính từ thư mục đang mở — gửi lại phần lỗi sau đó không sinh thư mục trùng
    const dirIds = new Map<string, string | null>();
    let known: { id: string; parentId: string | null; name: string }[] | null = null;
    const folderFor = async (dir: string | undefined): Promise<string | null> => {
      if (!dir) return currentFolder;
      const meta = V.loadVault();
      const list = known ?? (known = meta ? await V.readFolderNames(meta) : []);
      let parent = currentFolder;
      let path = '';
      for (const seg of dir.split('/')) {
        path = path ? `${path}/${seg}` : seg;
        const cached = dirIds.get(path);
        if (cached !== undefined) {
          parent = cached;
          continue;
        }
        const name = V.cleanName(seg);
        let f = list.find((x) => x.parentId === parent && x.name === name);
        if (!f) {
          setBusy(t(`Đang tạo thư mục "${path}" …`, `Creating folder "${path}" …`));
          const rec = await V.createFolder(name, parent);
          last = rec;
          f = { id: rec.folders[rec.folders.length - 1].id, parentId: parent, name };
          list.push(f);
        }
        dirIds.set(path, f.id);
        parent = f.id;
      }
      return parent;
    };
    for (let idx = 0; idx < queue.length; idx++) {
      const p = queue[idx];
      const name = pendingName(p);
      if (p.kind !== 'file') {
        batch.push({ p, idx });
        continue;
      }
      await flush();
      try {
        if (p.kind === 'file') {
          setBusy(t(`Đang mã hóa ${idx + 1}/${queue.length}: "${name}" … 0%`, `Encrypting ${idx + 1}/${queue.length}: "${name}" … 0%`));
          const parentId = await folderFor(p.dir);
          last = await V.addFile(p.file, parentId, p.file.type, (d, t2) => {
            const pct = Math.round((d / t2) * 100);
            setUploadPct(pct);
            setBusy(
              t(
                `Đang mã hóa ${idx + 1}/${queue.length}: "${name}" … ${pct}%  (${d}/${t2} khối)`,
                `Encrypting ${idx + 1}/${queue.length}: "${name}" … ${pct}%  (${d}/${t2} chunks)`
              )
            );
          });
        }
      } catch {
        failed.push(name);
      }
    }
    await flush();

    if (last) await refresh(last);
    const doneCount = queue.length - failed.length;
    if (doneCount > 0) Sync.reportStep('item'); // phễu: món đầu tiên (mỗi máy báo 1 lần)
    const failedKeys = new Set(queue.filter((p) => failed.includes(pendingName(p))).map((p) => p.key));
    setPending((prev) => prev.filter((p) => failedKeys.has(p.key)));
    if (draftBody && failed.length < queue.length) {
      setNoteDraft('');
      setNoteTitle('');
      setNoteOpen(false);
    }
    setBusy('');
    setUploadPct(0);

    if (failed.length) {
      setError(
        t(
          `Không lưu được: ${failed.join(', ')}. Bộ nhớ trình duyệt có thể đã đầy.`,
          `Could not save: ${failed.join(', ')}. The browser's storage may be full.`
        )
      );
    } else {
      // gửi xong sạch hàng chờ → dọn luôn nháp đã lưu tạm
      persistedFiles.current.clear();
      void D.clearAll();
      setToast(t(`Đã mã hóa & gửi lên server ${doneCount} mục.`, `Encrypted & sent ${doneCount} item(s) to the server.`));
    }
  }

  function doDelete(id: string, kind: 'item' | 'folder') {
    askAuth(
      kind === 'folder' ? t('Xác nhận xóa thư mục', 'Confirm folder deletion') : t('Xác nhận xóa mục', 'Confirm item deletion'),
      kind === 'folder'
        ? t(
            'Nhập mật khẩu mở két để xóa thư mục này cùng toàn bộ thư mục con và mọi thứ bên trong. Xóa là mất luôn.',
            'Enter the vault password to delete this folder along with every subfolder and everything inside it. Deleting is permanent.'
          )
        : t(
            'Nhập mật khẩu mở két để xóa mục này. Xóa là mất luôn, không khôi phục được.',
            'Enter the vault password to delete this item. Deleting is permanent and cannot be undone.'
          ),
      async () => {
        if (kind === 'folder') {
          const rec = await V.deleteFolder(id);
          await refresh(rec);
          setToast(t('Đã xóa thư mục và nội dung bên trong.', 'Folder and its contents deleted.'));
          return;
        }
        const rec = await V.deleteItem(id);
        await refresh(rec);
        setActive(null);
        setScreen('vault');
        setToast(t('Đã xóa mục.', 'Item deleted.'));
      }
    );
  }

  function askDownloadActive() {
    if (!active || active.type !== 'file') return;
    askAuth(
      t('Xác nhận xuất file', 'Confirm file export'),
      t(
        'Nhập mật khẩu mở két để giải mã và tải file này về máy bạn.',
        'Enter the vault password to decrypt and download this file to your device.'
      ),
      async () => {
        await doDownloadActive();
      }
    );
  }

  /** tải 1 mục ngay từ hàng đang xổ (vẫn hỏi mật khẩu như mọi thao tác lộ dữ liệu) */
  function askDownloadItem(d: Decoded) {
    if (d.type !== 'file') return;
    askAuth(
      t('Xác nhận xuất file', 'Confirm file export'),
      t(
        'Nhập mật khẩu mở két để giải mã và tải file này về máy bạn.',
        'Enter the vault password to decrypt and download this file to your device.'
      ),
      async () => {
        const { blob, name } = await V.decryptFile(d);
        setSaveFolderName('');
        if (downloadBlob(blob, name)) setToast(t('Đã giải mã và tải xuống trên máy bạn.', 'Decrypted and downloaded to your device.'));
      }
    );
  }

  async function doDownloadActive() {
    if (!active || active.type !== 'file') return;
    const { blob, name } = await V.decryptFile(active);
    setSaveFolderName('');
    if (downloadBlob(blob, name)) setToast(t('Đã giải mã và tải xuống trên máy bạn.', 'Decrypted and downloaded to your device.'));
  }

  /** Thay đúng 1 file: chỉ file này bị mã hóa & tải lại, các file khác trong thư mục không đụng tới. */
  function stageReplace(file: File) {
    if (!active || active.type !== 'file') return;
    if (file.size > V.MAX_FILE_SIZE) {
      setError(
        t(
          `File vượt ${V.formatBytes(V.MAX_FILE_SIZE)} — mỗi file tối đa chừng đó.`,
          `File exceeds ${V.formatBytes(V.MAX_FILE_SIZE)} — each file can be at most that size.`
        )
      );
      return;
    }
    setError('');
    // xem trước ngay từ file trên máy — chưa mã hóa, chưa lên server
    const kind = V.fileKind(file.type, file.name);
    const url = kind === 'other' ? '' : URL.createObjectURL(file);
    setStagedPreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return { url, kind, text: '' };
    });
    if (kind === 'text') {
      void file.text().then((t) => {
        setStagedPreview((p) =>
          p && p.url === url ? { ...p, text: t.slice(0, 200000) } : p
        );
      });
    }
    setStagedReplace(file);
  }

  async function doReplaceFile(file: File) {
    if (!active || active.type !== 'file' || replacing) return;
    if (file.size > V.MAX_FILE_SIZE) {
      setError(
        t(
          `File vượt ${V.formatBytes(V.MAX_FILE_SIZE)} — mỗi file tối đa chừng đó.`,
          `File exceeds ${V.formatBytes(V.MAX_FILE_SIZE)} — each file can be at most that size.`
        )
      );
      return;
    }
    setError('');
    setReplacing(true);
    setReplacePct(0);
    try {
      const rec = await V.replaceFile(active.id, file, (d, t2) => {
        setReplacePct(Math.round((d / t2) * 100));
      });
      await refresh(rec);
      const it = rec.items.find((i) => i.id === active.id);
      if (it) {
        const r = await V.readItem(it);
        setActive({ ...it, titleText: r.title, bodyText: r.body });
      }
      clearStaged();
      setToast(
        t(
          `Đã thay file (v${it?.version ?? 2}). Chỉ file này đổi — các mục khác giữ nguyên.`,
          `File replaced (v${it?.version ?? 2}). Only this file changed — other items are untouched.`
        )
      );
    } catch {
      setError(t('Không thay được file. Bản cũ vẫn còn nguyên, thử lại.', 'Could not replace the file. The old version is unchanged — try again.'));
    } finally {
      setReplacing(false);
      setReplacePct(0);
    }
  }

  /** chọn file mới ngay trong panel xổ ra — chỉ xem trước trên máy, chưa mã hóa, chưa gửi */
  function stagePeekReplace(d: Decoded, file: File) {
    if (d.type !== 'file') return;
    if (file.size > V.MAX_FILE_SIZE) {
      setError(
        t(
          `File vượt ${V.formatBytes(V.MAX_FILE_SIZE)} — mỗi file tối đa chừng đó.`,
          `File exceeds ${V.formatBytes(V.MAX_FILE_SIZE)} — each file can be at most that size.`
        )
      );
      return;
    }
    setError('');
    const kind = V.fileKind(file.type, file.name);
    const url = kind === 'other' ? '' : URL.createObjectURL(file);
    setPeekReplace((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return { file, url, kind, text: '' };
    });
    if (kind === 'text') {
      void file.text().then((t) => {
        setPeekReplace((p) => (p && p.url === url ? { ...p, text: t.slice(0, 200000) } : p));
      });
    }
  }

  /** gửi file mới lên server: chỉ mã hóa lại đúng file này, giữ nguyên vị trí + tên */
  async function doPeekReplace(d: Decoded, file: File) {
    if (d.type !== 'file' || peekReplacing) return;
    if (file.size > V.MAX_FILE_SIZE) {
      setError(
        t(
          `File vượt ${V.formatBytes(V.MAX_FILE_SIZE)} — mỗi file tối đa chừng đó.`,
          `File exceeds ${V.formatBytes(V.MAX_FILE_SIZE)} — each file can be at most that size.`
        )
      );
      return;
    }
    setError('');
    setPeekReplacing(true);
    setPeekReplacePct(0);
    try {
      const rec = await V.replaceFile(d.id, file, (done, total) => {
        setPeekReplacePct(Math.round((done / total) * 100));
      });
      await refresh(rec);
      clearPeekReplace();
      const it = rec.items.find((i) => i.id === d.id);
      setToast(
        t(
          `Đã thay file (v${it?.version ?? 2}). Chỉ file này đổi — các mục khác giữ nguyên.`,
          `File replaced (v${it?.version ?? 2}). Only this file changed — other items are untouched.`
        )
      );
    } catch {
      setError(t('Không thay được file. Bản cũ vẫn còn nguyên, thử lại.', 'Could not replace the file. The old version is unchanged — try again.'));
    } finally {
      setPeekReplacing(false);
      setPeekReplacePct(0);
    }
  }

  function folderOf(id: string | null): string {
    if (!id) return '';
    const chain: string[] = [];
    let cur: string | null = id;
    let guard = 0;
    while (cur && guard++ < 50) {
      const f = folders.find((x) => x.id === cur);
      if (!f) break;
      chain.unshift(f.name);
      cur = f.parentId;
    }
    return chain.join('/');
  }

  /* ---- cây thư mục cho màn xuất dữ liệu ---- */
  // mọi mục nằm trong 1 thư mục, tính cả các thư mục con bên trong
  function allItemsUnder(folderId: string): string[] {
    const out: string[] = [];
    const walk = (id: string) => {
      decoded.forEach((d) => {
        if (d.parentId === id) out.push(d.id);
      });
      folders.forEach((f) => {
        if (f.parentId === id) walk(f.id);
      });
    };
    walk(folderId);
    return out;
  }
  function pickItems(ids: string[]) {
    if (!ids.length) return;
    setPicked((p) => {
      const all = ids.every((id) => p.includes(id));
      return all ? p.filter((x) => !ids.includes(x)) : [...new Set([...p, ...ids])];
    });
  }
  // mọi thư mục con bên trong 1 thư mục (tính cả chính nó)
  function allFoldersUnder(folderId: string): string[] {
    const out: string[] = [folderId];
    const walk = (id: string) => {
      folders.forEach((f) => {
        if (f.parentId === id) {
          out.push(f.id);
          walk(f.id);
        }
      });
    };
    walk(folderId);
    return out;
  }
  // tick thư mục = tick chính nó + mọi thứ bên trong (file, ghi chú, thư mục con)
  function idsOfFolder(folderId: string): string[] {
    return [...allFoldersUnder(folderId), ...allItemsUnder(folderId)];
  }
  const allIds = [...folders.map((f) => f.id), ...decoded.map((d) => d.id)];
  const pickedItems = decoded.filter((d) => picked.includes(d.id));
  const pickedFolderIds = picked.filter((id) => folders.some((f) => f.id === id));

  const MIME_EXT: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'application/zip': 'zip',
  };

  /** Tên file hợp lệ trên Windows/macOS/Android: bỏ ký tự cấm & ký tự điều khiển, dấu chấm/cách cuối, tên dành riêng. */
  function safeName(n: string): string {
    // eslint-disable-next-line no-control-regex
    let s = (n || 'item').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '_').trim().replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = '_' + s;
    return s.slice(0, 180) || 'item';
  }

  function ensureExt(name: string, mime: string): string {
    if (/\.[a-z0-9]{1,8}$/i.test(name)) return name;
    const ext = MIME_EXT[mime] || (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '');
    return `${name}.${ext || 'bin'}`;
  }

  /**
   * Telegram Desktop (Windows) chạy app trong WebView2 và lặng lẽ bỏ qua tải xuống kiểu <a download>:
   * file giải mã xong không đi đâu cả. Ở đó dùng hộp "Lưu thành…" của hệ điều hành
   * (showSaveFilePicker) — phải mở từ một cú bấm mới nên file chờ trong hộp "Lưu vào máy".
   */
  const useSavePicker = tgPlatform === 'tdesktop' && 'showSaveFilePicker' in window;
  // Chrome / Edge trên máy tính (mở ketkin.app ngoài Telegram): tải 1 file vẫn vào thẳng Downloads,
  // còn xuất nhiều file thì lưu vào thư mục đã nhớ, giữ cây thư mục như trong két.
  // Không bật trong Telegram Web (khung iframe khác gốc: trình duyệt cấm hộp chọn thư mục).
  const webFolderSave = !inTelegram && 'showDirectoryPicker' in window;
  // Telegram trên điện thoại cũng bỏ qua <a download>: dùng bảng Chia sẻ của máy (nếu có)
  // hoặc chuyển bản mã hóa sang Chrome / Safari để tải (lib/handoff.ts)
  const mobileTg = inTelegram && /^(android|android_x|ios)$/.test(tgPlatform);
  const isIos = tgPlatform === 'ios';
  const folderPickOk = canPickFolder(mobileTg);
  const canShareFiles = (() => {
    try {
      return mobileTg && typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] });
    } catch {
      return false;
    }
  })();

  /** true = đã tải xuống ngay; false = đang chờ người dùng bấm "Lưu vào máy…" */
  function downloadBlob(blob: Blob, filename: string, dir = '', batch = false): boolean {
    if (useSavePicker || mobileTg || (webFolderSave && batch)) {
      const id = ++saveSeq.current;
      setPendingSaves((q) => [...q, { id, blob, name: safeName(filename), dir, saved: false }]);
      return false;
    }
    anchorDownload(blob, filename);
    return true;
  }

  const canSaveToFolder = (useSavePicker || webFolderSave) && 'showDirectoryPicker' in window;

  // thư mục lưu đã nhớ (chọn 1 lần) + đã được phép ghi trong lần mở app này chưa
  const [saveDir, setSaveDir] = useState<FileSystemDirectoryHandle | null>(null);
  const [saveDirReady, setSaveDirReady] = useState(false);
  const savingRef = useRef(false);
  useEffect(() => {
    if (!canSaveToFolder) return;
    void loadSaveDir().then(async (h) => {
      if (!h) return;
      setSaveDir(h);
      setSaveDirReady(await canWrite(h, false));
    });
  }, [canSaveToFolder]);

  async function writeBlob(handle: FileSystemFileHandle, blob: Blob) {
    const w = await (handle as FileSystemFileHandle & { createWritable: () => Promise<FileSystemWritableFileStream> }).createWritable();
    await w.write(blob);
    await w.close();
  }

  /**
   * Ghi các file đang chờ vào thư mục root, giữ cây thư mục như trong két (xuất "122" → root/122/…).
   * root đúng tên "122" thì ghi thẳng vào, không lồng 122/122. Trùng tên file có sẵn → thêm " (2)"…
   */
  async function writeItems(root: FileSystemDirectoryHandle, todo: typeof pendingSaves): Promise<number[]> {
    const done: number[] = [];
    for (const p of todo) {
      try {
        let dir = root;
        const segs = p.dir.split('/').filter(Boolean);
        if (saveFolderName && root.name === safeName(saveFolderName) && segs[0] === saveFolderName) segs.shift();
        for (const seg of segs) dir = await dir.getDirectoryHandle(safeName(seg), { create: true });
        const m = /^(.*?)(\.[^.]*)?$/.exec(p.name);
        let name = p.name;
        for (let n = 2; n < 1000; n++) {
          try {
            await dir.getFileHandle(name); // đã có file tên này → thử tên khác
            name = `${m?.[1] ?? p.name} (${n})${m?.[2] ?? ''}`;
          } catch {
            break;
          }
        }
        await writeBlob(await dir.getFileHandle(name, { create: true }), p.blob);
        done.push(p.id);
      } catch {
        /* để lại trong hàng chờ */
      }
    }
    return done;
  }

  // đã có thư mục + quyền ghi → file giải mã xong là lưu luôn, không hỏi gì
  useEffect(() => {
    if (!saveDir || !saveDirReady || savingRef.current) return;
    const todo = pendingSaves.filter((p) => !p.saved);
    if (!todo.length) return;
    savingRef.current = true;
    void writeItems(saveDir, todo).then((done) => {
      savingRef.current = false;
      const ok = done.length;
      if (ok < todo.length) {
        setPendingSaves((q) => q.map((x) => (done.includes(x.id) ? { ...x, saved: true } : x)));
        // thư mục bị xóa / mất quyền → hỏi lại bằng hộp "Lưu vào máy"
        setSaveDirReady(false);
        setError(t(`Lưu được ${ok}/${todo.length} file vào "${saveDir.name}". Bấm lưu lại hoặc đổi thư mục.`, `Saved ${ok}/${todo.length} files into "${saveDir.name}". Save again or pick another folder.`));
        return;
      }
      setPendingSaves((q) => {
        const rest = q.filter((x) => !x.saved && !done.includes(x.id));
        if (!rest.length)
          setToast(
            saveFolderName
              ? t(`Đã lưu thư mục "${saveFolderName}" vào "${saveDir.name}".`, `Saved folder "${saveFolderName}" into "${saveDir.name}".`)
              : t(`Đã lưu vào "${saveDir.name}".`, `Saved into "${saveDir.name}".`)
          );
        return rest;
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSaves, saveDir, saveDirReady]);

  /** Bấm "Lưu vào …": xin lại quyền ghi vào thư mục đã nhớ (cần cú bấm) — được là lưu luôn. */
  async function allowSaveDir() {
    if (!saveDir) return pickSaveDir();
    if (await canWrite(saveDir, true)) setSaveDirReady(true);
    else setError(t('Chưa được phép ghi vào thư mục đó — chọn thư mục khác.', 'No permission to write to that folder — pick another one.'));
  }

  /** Chọn (đổi) thư mục lưu — mở sẵn ở Downloads, nhớ cho các lần sau. */
  async function pickSaveDir() {
    type DirPicker = (o: { mode: 'readwrite'; startIn: 'downloads'; id: string }) => Promise<FileSystemDirectoryHandle>;
    try {
      // Trình duyệt không cho chọn thẳng Downloads / Desktop / ổ đĩa ("contains system files")
      // → hướng dẫn tạo thư mục con (vd. KetKin) ở hộp "Lưu vào máy"
      const h = await (window as unknown as { showDirectoryPicker: DirPicker }).showDirectoryPicker({
        mode: 'readwrite',
        startIn: 'downloads',
        id: 'ketkin-export',
      });
      await storeSaveDir(h);
      setSaveDir(h);
      setSaveDirReady(true);
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') setError(t('Không mở được hộp chọn thư mục.', 'Could not open the folder picker.'));
    }
  }

  async function resetSaveDir() {
    await forgetSaveDir();
    setSaveDir(null);
    setSaveDirReady(false);
  }

  /** Điện thoại: mở bảng Chia sẻ của máy với các file đang chờ ("Lưu ảnh", "Lưu vào Tệp"…). */
  async function shareFiles() {
    const todo = pendingSaves.filter((p) => !p.saved);
    const files = todo.map((p) => new File([p.blob], p.name, { type: p.blob.type || 'application/octet-stream' }));
    try {
      if (!navigator.canShare?.({ files })) throw new Error('cannot share');
      await navigator.share({ files });
      setPendingSaves([]);
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return; // đóng bảng chia sẻ
      setError(t('Máy không chia sẻ được các file này — bấm "Mở trình duyệt để tải".', 'This phone cannot share these files — use "Open in browser to download".'));
    }
  }

  /**
   * Điện thoại: mã hóa các file bằng khóa dùng một lần, gửi bản mã hóa lên server (tự xóa sau
   * 10 phút) rồi mở ketkin.app/dl#id.khóa bằng Chrome / Safari — trang đó giải mã và tải về máy.
   */
  async function handoffToBrowser() {
    const todo = pendingSaves.filter((p) => !p.saved);
    if (!todo.length) return;
    setError('');
    try {
      setBusy(t('Đang mã hóa để chuyển sang trình duyệt…', 'Encrypting for the browser…'));
      const { body, key } = await sealHandoff(
        todo.map((p) => ({ name: p.name, dir: p.dir, mime: p.blob.type || 'application/octet-stream', blob: p.blob }))
      );
      setBusy(t('Đang gửi bản mã hóa…', 'Sending the encrypted copy…'));
      const id = await Sync.uploadHandoff(body);
      tg.openLink(`${location.origin}/dl?lang=${lang}#${id}.${key}`, isIos ? 'safari' : 'chrome');
      setPendingSaves([]);
      setToast(t('Đã mở trình duyệt — tải file ở đó (link dùng được 10 phút).', 'Opened the browser — download there (link works for 10 minutes).'));
    } catch (e) {
      const status = (e as { status?: number })?.status;
      setError(
        (e as { code?: string })?.code === 'ACCOUNT_FULL'
          ? t('Bạn đang có quá nhiều file chờ người nhận mở (tối đa 300 MB). Đợi link được mở hoặc hết hạn rồi thử lại.', 'You have too many files waiting to be opened (max 300 MB). Wait until links are opened or expire, then try again.')
          : status === 413
          ? t('Quá lớn để chuyển một lần (tối đa ~95 MB) — chọn ít file hơn.', 'Too large to send at once (max ~95 MB) — pick fewer files.')
          : t('Không chuyển được sang trình duyệt. Kiểm tra mạng rồi thử lại.', 'Could not send to the browser. Check the connection and try again.')
      );
    } finally {
      setBusy('');
    }
  }

  async function saveWithPicker(id: number) {
    const p = pendingSaves.find((x) => x.id === id);
    if (!p) return;
    type Picker = (o: { suggestedName: string }) => Promise<FileSystemFileHandle>;
    try {
      const handle = await (window as unknown as { showSaveFilePicker: Picker }).showSaveFilePicker({ suggestedName: p.name });
      await writeBlob(handle, p.blob);
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return; // người dùng bấm Hủy
      anchorDownload(p.blob, p.name); // hộp lưu bị chặn: thử cách thường
    }
    setPendingSaves((q) => q.map((x) => (x.id === id ? { ...x, saved: true } : x)));
  }

  function anchorDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // tên trong két không cấm ký tự nào (đã mã hóa) — chỉ lọc lúc ghi ra ổ đĩa của máy
    a.download = safeName(filename);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // trễ để trình duyệt kịp đọc blob rồi mới thu hồi
    setTimeout(() => URL.revokeObjectURL(url), 6000);
  }

  // "Đổi tên" ở chế độ chọn: chỉ khi đã tick đúng 1 mục, hoặc đúng 1 thư mục (kèm mọi thứ bên trong),
  // và nó đang hiện trong danh sách
  function renamePickTarget(): { kind: 'item' | 'folder'; id: string } | null {
    if (!picked.length) return null;
    if (picked.length === 1 && visibleItems.some((d) => d.id === picked[0])) return { kind: 'item', id: picked[0] };
    const set = new Set(picked);
    const top = visibleFolders.find((f) => {
      const ids = idsOfFolder(f.id);
      return ids.length === set.size && ids.every((id) => set.has(id));
    });
    return top ? { kind: 'folder', id: top.id } : null;
  }
  function renamePicked() {
    const target = renamePickTarget();
    if (!target) return;
    stopSelect();
    if (target.kind === 'item') {
      setRenamePeekId(target.id);
      setExpandedId(target.id);
      setTimeout(() => {
        document.querySelector('[data-panel="quick-peek"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 80);
    } else {
      setRenamingFolder(target.id);
      // dạng lưới: xổ hàng thư mục để hiện ô sửa tên
      if (viewMode === 'grid') setExpandedId(target.id);
    }
  }

  // bật chế độ chọn để xuất ngay tại danh sách đang mở — không nhảy sang màn khác
  function startSelect() {
    setError('');
    setPicked([]);
    setExpandedId(null); // đang chọn thì bấm vào mục là chọn, ở cả 2 dạng xem
    setSelectMode(true);
  }

  function stopSelect() {
    setSelectMode(false);
    setPicked([]);
    setError('');
  }

  /* ---------- tìm + sắp xếp + tự khóa: nút nhỏ trên đầu danh sách ---------- */
  function cycleSort() {
    const i = SORT_CYCLE.indexOf(sortMode);
    const next = SORT_CYCLE[(i + 1) % SORT_CYCLE.length];
    setSortMode(next);
    setToast(t(`Sắp xếp: ${SORT_LABEL.vi[next]}`, `Sort: ${SORT_LABEL.en[next]}`));
  }

  function cycleAutoLock() {
    const i = AUTO_LOCK_STEPS.indexOf(autoLockMin);
    const next = AUTO_LOCK_STEPS[(i + 1) % AUTO_LOCK_STEPS.length];
    setAutoLockMin(next);
  }

  /* ---------- chuyển nhiều mục đã tick sang thư mục khác ---------- */
  function openBulkMove() {
    if (!picked.length) {
      setToast(t('Tick ít nhất 1 mục rồi bấm Di chuyển.', 'Tick at least 1 item, then tap Move.'));
      return;
    }
    setBulkDest('root');
    setBulkMoveOpen(true);
  }

  async function doBulkMove() {
    if (!picked.length) return;
    const dest = bulkDest === 'root' ? null : bulkDest;
    const pickedFolders = picked.filter((id) => folders.some((f) => f.id === id));
    // thư mục con của một thư mục đã tick thì đi theo thư mục cha, khỏi chuyển 2 lần
    const topFolders = pickedFolders.filter((id) => {
      let cur = folders.find((f) => f.id === id)?.parentId ?? null;
      let guard = 0;
      while (cur && guard++ < 50) {
        if (pickedFolders.includes(cur)) return false;
        cur = folders.find((f) => f.id === cur)?.parentId ?? null;
      }
      return true;
    });
    const pickedItemIds = picked.filter((id) => decoded.some((d) => d.id === id));
    setBulkMoveOpen(false);
    setBusy(t('Đang chuyển…', 'Moving…'));
    setError('');
    try {
      let rec: V.VaultRecord | null = meta;
      for (const id of topFolders) rec = await V.moveFolder(id, dest);
      for (const id of pickedItemIds) rec = await V.moveItem(id, dest);
      await refresh(rec ?? V.loadVault());
      setSelectMode(false);
      setPicked([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Không chuyển được.', 'Could not move.'));
    }
    setBusy('');
  }

  /* ---------- xóa tài khoản: xóa sạch két + mọi dữ liệu trên máy ---------- */
  function askWipe() {
    askAuth(
      t('Xóa tài khoản', 'Delete account'),
      Sync.syncEnabled()
        ? t(
            'Toàn bộ két, thư mục, file, ghi chú và nháp chưa gửi sẽ bị xóa vĩnh viễn — trên máy này VÀ trên server (kèm tài khoản đồng bộ). Máy khác đang giữ bản sao thì bản đó vẫn còn trên máy đó. Đã xóa thì 12 từ cũng không khôi phục lại được: cái bị xóa là chính dữ liệu, không phải chỉ là chìa khóa.',
            'The vault, its folders, files, notes and any unsent drafts will be permanently deleted — on this device AND on the server (with the sync account). Another device that still holds a copy keeps that copy. Once deleted, the 12 words cannot bring it back: the data itself is erased, not just the key.'
          )
        : t(
            'Toàn bộ két, thư mục, file, ghi chú và nháp chưa gửi trên máy này sẽ bị xóa vĩnh viễn khỏi máy này. 12 từ khóa chỉ cứu được két khi dữ liệu còn tồn tại ở đâu đó — một khi bấm xóa ở đây, cái bị xóa là chính dữ liệu đó, không phải chỉ là chìa khóa, nên seed cũng không khôi phục lại được.',
            'The vault, its folders, files, notes and any unsent drafts on this device will be permanently deleted from this device. The 12 words can only restore the vault while the data still exists somewhere — deleting it here erases the data itself, not just the key, so the seed cannot bring it back either.'
          ),
      doWipe
    );
  }

  async function doWipe() {
    if (Sync.syncEnabled()) {
      // xóa trên server trước (cần chữ ký "delete" mới) — lỗi thì dừng, chưa xóa gì trên máy
      setBusy(t('Đang xóa tài khoản trên server…', 'Deleting the account on the server…'));
      try {
        await Sync.deleteRemoteAccount();
      } catch {
        throw new Error(
          t(
            'Không xóa được dữ liệu trên server (mất mạng?). Chưa xóa gì — thử lại.',
            'Could not delete the data on the server (offline?). Nothing was deleted — try again.'
          )
        );
      } finally {
        setBusy('');
      }
    }
    Sync.stopSync();
    const wasDecoy = V.isDecoy();
    await D.clearAll(); // nháp của két đang mở (két phụ có hàng nháp riêng)
    V.resetVault(); // két phụ: chỉ xóa két phụ, két chính còn nguyên
    purgeThumbCache();
    persistedFiles.current.clear();
    if (wasDecoy) {
      setDecoded([]);
      setFolders([]);
      setPending([]);
      setCurrentFolder(null);
      setActive(null);
      setMeta(V.loadVault());
      setScreen('unlock');
      setToast(t('Đã xóa tài khoản và toàn bộ dữ liệu trên máy này.', 'Account and all data on this device have been deleted.'));
      return;
    }
    setMeta(null);
    setDecoded([]);
    setFolders([]);
    setPending([]);
    setCurrentFolder(null);
    setQuery('');
    setSortMode('default');
    setSelectMode(false);
    setPicked([]);
    setActive(null);
    setScreen('welcome');
    setToast(t('Đã xóa tài khoản và toàn bộ dữ liệu trên máy này.', 'Account and all data on this device have been deleted.'));
  }

  /* ---------- xác nhận bằng mật khẩu trước khi xuất / xóa ---------- */
  function askAuth(title: string, desc: string, run: () => Promise<void>) {
    setAuthPw('');
    setAuthErr('');
    setAuthBusy(false);
    setAuth({ title, desc, run });
  }

  async function confirmAuth() {
    if (!auth || !meta || authBusy) return;
    setAuthBusy(true);
    setAuthErr('');
    const ok = await V.verifyPassword(meta, authPw);
    if (!ok) {
      setAuthErr(t('Mật khẩu không đúng. Thử lại.', 'Incorrect password. Try again.'));
      setAuthBusy(false);
      return;
    }
    const run = auth.run;
    setAuth(null);
    setAuthPw('');
    setAuthBusy(false);
    try {
      await run();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Không thực hiện được.', 'Could not complete this action.'));
    }
  }

  function askExport() {
    if (!pickedItems.length) {
      setError(t('Chọn ít nhất 1 mục để xuất.', 'Choose at least 1 item to export.'));
      return;
    }
    setError('');
    askAuth(
      t('Xác nhận xuất dữ liệu', 'Confirm data export'),
      t(
        `Nhập mật khẩu mở két để xuất ${pickedItems.length} mục. File được giải mã ngay trên máy bạn — server không nhận được bản này.`,
        `Enter the vault password to export ${pickedItems.length} item(s). Files are decrypted right on your device — the server never receives this copy.`
      ),
      doExport
    );
  }

  /** "Gửi tự hủy" các mục đã tick: hỏi mật khẩu như Xuất (dữ liệu rời khỏi két) rồi mở hộp gửi. */
  function askShare() {
    if (!pickedItems.length) {
      setToast(t('Tick ít nhất 1 mục rồi bấm Gửi tự hủy.', 'Tick at least 1 item, then tap Self-destruct send.'));
      return;
    }
    setError('');
    const ids = pickedItems.map((d) => d.id);
    askAuth(
      t('Xác nhận gửi tự hủy', 'Confirm self-destruct send'),
      t(
        `Nhập mật khẩu mở két để gửi ${ids.length} mục cho người khác qua link tự hủy.`,
        `Enter the vault password to send ${ids.length} item(s) to someone via a self-destructing link.`
      ),
      async () => openShare(ids)
    );
  }

  function openShare(ids: string[]) {
    setError('');
    setShareMsg('');
    setShareTtl(86400);
    setShare({ ids, link: '' });
  }

  /**
   * Gói lời nhắn + các mục đã chọn (ghi chú / tài khoản thành chữ, file giữ nguyên), mã hóa bằng khóa
   * NGẪU NHIÊN dùng một lần (lib/handoff.ts), gửi bản mã hóa lên server (tự xóa khi được mở hoặc hết
   * hạn) → link ketkin.app/s#id.khóa. Khóa nằm sau # nên server không bao giờ có.
   */
  async function createShare() {
    if (!share || share.link || busy) return;
    const rows = decoded.filter((d) => share.ids.includes(d.id));
    const files = rows.filter((r) => r.type === 'file');
    const parts: string[] = [];
    if (shareMsg.trim()) parts.push(shareMsg.trim());
    for (const r of rows.filter((x) => x.type !== 'file')) {
      const b = parseBody(r.type, r.bodyText);
      const lines = [r.titleText];
      if (r.type === 'credential') {
        if (b.user) lines.push(`${t('Đăng nhập', 'Login')}: ${b.user}`);
        if (b.pass) lines.push(`${t('Mật khẩu', 'Password')}: ${b.pass}`);
      }
      if (b.note) lines.push(b.note);
      parts.push(lines.join('\n'));
    }
    const msg = parts.join('\n\n———\n\n');
    if (!msg && !files.length) {
      setError(t('Viết nội dung hoặc chọn mục để gửi.', 'Write something or pick items to send.'));
      return;
    }
    setError('');
    try {
      const out: HandoffFile[] = [];
      for (let i = 0; i < files.length; i++) {
        const r = files[i];
        setBusy(t(`Đang giải mã file ${i + 1}/${files.length}…`, `Decrypting file ${i + 1}/${files.length}…`));
        const { blob, meta, name } = await V.decryptFile(r);
        out.push({ name: safeName(ensureExt(name || r.titleText, meta.mime)), dir: '', mime: meta.mime || blob.type || 'application/octet-stream', blob });
      }
      if (out.reduce((n, f) => n + f.blob.size, 0) > 90 * 1024 * 1024) throw Object.assign(new Error('too large'), { status: 413 });
      setBusy(t('Đang mã hóa…', 'Encrypting…'));
      const { body, key } = await sealHandoff(out, msg);
      setBusy(t('Đang gửi bản mã hóa…', 'Sending the encrypted copy…'));
      const id = await Sync.uploadHandoff(body, shareTtl);
      setShare({ ids: share.ids, link: `${location.origin}/s?lang=${lang}#${id}.${key}` });
    } catch (e) {
      const status = (e as { status?: number })?.status;
      setError(
        (e as { code?: string })?.code === 'ACCOUNT_FULL'
          ? t('Bạn đang có quá nhiều file chờ người nhận mở (tối đa 300 MB). Đợi link được mở hoặc hết hạn rồi thử lại.', 'You have too many files waiting to be opened (max 300 MB). Wait until links are opened or expire, then try again.')
          : status === 413
          ? t('Quá lớn để gửi một lần (tối đa ~90 MB) — chọn ít file hơn.', 'Too large to send at once (max ~90 MB) — pick fewer files.')
          : t('Không tạo được link. Kiểm tra mạng rồi thử lại.', 'Could not create the link. Check the connection and try again.')
      );
    } finally {
      setBusy('');
    }
  }

  async function copyShareLink() {
    if (!share?.link) return;
    try {
      await navigator.clipboard.writeText(share.link);
      setToast(t('Đã chép link.', 'Link copied.'));
    } catch {
      setToast(t('Không chép được — giữ vào ô link để chép tay.', 'Could not copy — long-press the link to copy it.'));
    }
  }

  function closeShare() {
    if (share?.link) {
      setSelectMode(false);
      setPicked([]);
    }
    setShare(null);
  }

  function askDeletePicked() {
    const items = picked.filter((id) => decoded.some((d) => d.id === id));
    const nf = pickedFolderIds.length;
    const ni = items.length;
    if (!nf && !ni) return;
    const what = t(
      [nf ? `${nf} thư mục` : '', ni ? `${ni} mục` : ''].filter(Boolean).join(' + '),
      [nf ? `${nf} folder(s)` : '', ni ? `${ni} item(s)` : ''].filter(Boolean).join(' + ')
    );
    askAuth(
      t('Xác nhận xóa', 'Confirm deletion'),
      t(
        `Nhập mật khẩu mở két để xóa ${what}. Xóa là mất luôn, không khôi phục được.`,
        `Enter the vault password to delete ${what}. Deleting is permanent and cannot be undone.`
      ),
      doDeletePicked
    );
  }

  async function doDeletePicked() {
    const foldersPicked = pickedFolderIds.filter((id) => {
      let cur = meta?.folders.find((f) => f.id === id)?.parentId ?? null;
      while (cur) {
        if (pickedFolderIds.includes(cur)) return false;
        cur = meta?.folders.find((f) => f.id === cur)?.parentId ?? null;
      }
      return true;
    });
    const itemsPicked = picked.filter((id) => decoded.some((d) => d.id === id));
    setBusy(t('Đang xóa…', 'Deleting…'));
    let rec: V.VaultRecord | null = meta;
    for (const id of foldersPicked) rec = await V.deleteFolder(id);
    for (const id of itemsPicked) rec = await V.deleteItem(id);
    await refresh(rec ?? V.loadVault());
    setBusy('');
    setSelectMode(false);
    setPicked([]);
    setToast(t(`Đã xóa ${picked.length} mục.`, `Deleted ${picked.length} item(s).`));
  }

  async function doExport() {
    const rows = decoded.filter((d) => picked.includes(d.id));
    if (!rows.length) return setError(t('Chọn ít nhất 1 mục để xuất.', 'Choose at least 1 item to export.'));
    setError('');

    const files = rows.filter((r) => r.type === 'file');
    const texts = rows.filter((r) => r.type !== 'file');

    // đường dẫn thư mục tính từ chỗ đang mở: xuất thư mục "122" → lưu ra máy thành 122/…
    const base = folderOf(currentFolder);
    const relDir = (id: string | null) => {
      const p = folderOf(id);
      if (!base) return p;
      return p === base ? '' : p.startsWith(`${base}/`) ? p.slice(base.length + 1) : p;
    };
    const tops = folders.filter((f) => pickedFolderIds.includes(f.id) && f.parentId === currentFolder);
    const oneFolder = tops.length === 1 && rows.every((r) => relDir(r.parentId).split('/')[0] === tops[0].name) ? tops[0].name : '';
    setSaveFolderName(oneFolder);
    // nhiều file (kể cả file ghi chú .txt) → lưu theo thư mục thay vì tải rời từng file
    const batch = files.length + (texts.length ? 1 : 0) > 1;

    // 1) file: giải mã rồi tải xuống đúng định dạng gốc (video .mp4, ảnh .jpg…) — không bọc .txt
    let okFile = 0;
    const failed: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const r = files[i];
      setBusy(
        t(
          `Đang giải mã file ${i + 1}/${files.length}: "${r.titleText}" …`,
          `Decrypting file ${i + 1}/${files.length}: "${r.titleText}" …`
        )
      );
      try {
        const { blob, meta, name } = await V.decryptFile(r);
        const filename = safeName(ensureExt(name || r.titleText, meta.mime));
        downloadBlob(blob, filename, relDir(r.parentId), batch);
        okFile++;
      } catch {
        failed.push(r.titleText);
      }
      // giãn nhịp để trình duyệt không chặn loạt tải xuống (hộp "Lưu vào máy" thì không cần)
      if (!useSavePicker && !mobileTg && !(webFolderSave && batch)) await new Promise((res) => setTimeout(res, 700));
    }

    // 2) ghi chú / tài khoản: gom thành 1 file .txt, giữ đường dẫn thư mục
    if (texts.length) {
      setBusy(t('Đang kết xuất ghi chú…', 'Exporting notes…'));
      const lines: string[] = [
        t('KETKIN — GHI CHÚ & TÀI KHOẢN', 'KETKIN — NOTES & ACCOUNTS'),
        `${t('Ngày', 'Date')}: ${new Date().toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}`,
        `${t('Số mục', 'Items')}: ${texts.length}`,
        '',
      ];
      texts.forEach((r, i) => {
        const dir = folderOf(r.parentId);
        const b = parseBody(r.type, r.bodyText);
        lines.push(`${i + 1}. [${r.type === 'credential' ? t('Tài khoản', 'Account') : t('Ghi chú', 'Note')}] ${dir ? `${dir}/` : ''}${r.titleText}`);
        if (r.type === 'credential') {
          lines.push(`   ${t('Đăng nhập', 'Login')}: ${b.user}`);
          lines.push(`   ${t('Mật khẩu', 'Password')}: ${b.pass}`);
          if (b.totp) lines.push(`   ${t('Mã 2 lớp (khóa)', '2FA key')}: ${b.totp}`);
        }
        if (b.note) lines.push(`   ${t('Nội dung', 'Content')}: ${b.note}`);
        lines.push('');
      });
      if (files.length) {
        lines.push(
          t(
            `— Kèm ${files.length} file gốc đã tải xuống cùng định dạng ban đầu:`,
            `— Plus ${files.length} original file(s), downloaded in their original format:`
          )
        );
        files.forEach((r) => lines.push(`   • ${folderOf(r.parentId) ? `${folderOf(r.parentId)}/` : ''}${r.titleText}`));
        lines.push('');
      }
      lines.push(
        t(
          '— File này được giải mã và tạo ngay trên máy bạn. Server không nhận được bản này.',
          '— This file was decrypted and created on your device. The server never receives it.'
        )
      );
      downloadBlob(
        new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }),
        `${t('ket-kin-ghi-chu', 'ketkin-notes')}-${new Date().toISOString().slice(0, 10)}.txt`,
        oneFolder,
        batch
      );
    }

    setBusy('');
    if (failed.length) {
      setError(t(`Không giải mã được: ${failed.join(', ')}.`, `Could not decrypt: ${failed.join(', ')}.`));
    } else {
      const parts = [
        okFile ? t(`${okFile} file (giữ định dạng gốc)`, `${okFile} file(s) (original format)`) : '',
        texts.length ? t(`${texts.length} ghi chú (.txt)`, `${texts.length} note(s) (.txt)`) : '',
      ].filter(Boolean);
      setToast(t(`Đã xuất: ${parts.join(' + ')}.`, `Exported: ${parts.join(' + ')}.`));
      setSelectMode(false);
      setPicked([]);
    }
  }

  const credActive = active ? parseBody(active.type, active.bodyText) : null;
  const activeMeta = active ? parseFileMeta(active.type, active.bodyText) : null;
  const activeKind =
    active && active.type === 'file' ? V.fileKind(activeMeta?.mime ?? '', active.titleText) : 'other';

  // có file mới đang chờ → khung xem trước hiện luôn file mới (đọc trên máy, chưa gửi)
  const viewKind = stagedPreview ? stagedPreview.kind : activeKind;
  const viewUrl = stagedPreview ? stagedPreview.url : fileUrl;
  const viewText = stagedPreview ? stagedPreview.text : fileText;

  /* ---------------------------------- view ---------------------------------- */
  // 2 màn "làm việc" (duyệt két / xem chi tiết) cần vùng rộng trên desktop — các màn
  // đăng nhập/tạo két thì giữ khung hẹp kiểu điện thoại cho gọn.
  const isWorkScreen = screen === 'vault' || screen === 'detail' || screen === 'settings';
  // mã tài khoản (từ khóa đăng nhập đang trong RAM) — chỉ tính khi mở màn Cài đặt
  const account = screen === 'settings' ? V.accountInfo() : null;
  const syncUploadPct = sync.upload ? Math.floor((sync.upload.done / Math.max(1, sync.upload.total)) * 100) : null;
  const syncLabel =
    sync.state === 'syncing'
      ? syncUploadPct !== null
        ? t(`Đang tải file lên ${syncUploadPct}%…`, `Uploading file ${syncUploadPct}%…`)
        : t('Đang đồng bộ…', 'Syncing…')
      : sync.state === 'offline'
        ? t('Mất kết nối', 'Offline')
        : sync.state === 'error'
          ? t('Lỗi đồng bộ', 'Sync error')
          : sync.state === 'needs-telegram'
            ? t('Cần mở trong Telegram', 'Open in Telegram')
            : sync.lastSyncAt
              ? t(`Đã đồng bộ ${shortWhen(sync.lastSyncAt)}`, `Synced ${shortWhen(sync.lastSyncAt)}`)
              : t('Chờ đồng bộ', 'Waiting to sync');
  const syncOk = sync.state === 'idle' || sync.state === 'syncing';

  const headerTitle =
    screen === 'vault'
      ? folderPath[folderPath.length - 1].name
      : screen === 'settings'
        ? t('Cài đặt', 'Settings')
        : 'KetKin';

  const backAction =
    screen === 'vault'
      ? currentFolder
        ? goUp
        : undefined
      : screen === 'welcome' || screen === 'unlock' || screen === 'seed' || screen === 'deviceTrust'
        ? undefined
        : () => setScreen(screen === 'detail' ? 'vault' : 'vault');

  // nút Back trên thanh tiêu đề Telegram: làm đúng như nút quay lại trong app
  // (thu gọn mục đang xổ → về thư mục cha / về két từ chi tiết, cài đặt)
  const tgBack = zoomImg
    ? closeZoom // đang xem ảnh phóng to: Back đóng ảnh trước
    : authOpen
    ? () => setAuthOpen(false) // màn "Mã 2 lớp"
    : share
    ? () => setShare(null) // hộp "Gửi tự hủy"
    : pendingSaves.some((p) => !p.saved) && !(saveDir && saveDirReady)
      ? () => setPendingSaves([]) // hộp "Lưu vào máy"
      : expandedId
    ? () => setExpandedId(null)
    : screen === 'detail' || screen === 'settings' || (screen === 'vault' && currentFolder)
      ? backAction
      : undefined;
  const tgBackRef = useRef(tgBack);
  useEffect(() => {
    tgBackRef.current = tgBack;
  });
  useEffect(() => tg.onBackButton(() => tgBackRef.current?.()), []);
  const tgBackVisible = !!tgBack;
  useEffect(() => {
    tg.setBackButton(tgBackVisible);
  }, [tgBackVisible]);
  // đang gõ dở chưa đưa vào hàng chờ / đang gửi → Telegram hỏi lại trước khi đóng app
  useEffect(() => {
    tg.setClosingConfirmation(hasTextDraft || !!busy);
  }, [hasTextDraft, busy]);

  // hàng thư mục ở dạng danh sách — dạng lưới dùng lại khi bấm ⋯ trên ô thư mục
  function renderFolderRow(f: FolderNode) {
    return (
      <div
        key={f.id}
        data-row="folder"
        className={`row-card group px-1 ${
          selectMode && idsOfFolder(f.id).some((id) => picked.includes(id))
            ? 'is-picked'
            : ''
        }`}
      >
        {selectMode &&
          (() => {
            const ids = idsOfFolder(f.id);
            const inner = ids.length - 1;
            const all = ids.every((id) => picked.includes(id));
            const some = !all && ids.some((id) => picked.includes(id));
            return (
              <label className="ml-1.5 grid shrink-0 place-items-center">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = some;
                  }}
                  onChange={() => pickItems(ids)}
                  className="pick-box disabled:opacity-30"
                  title={
                    inner
                      ? t(`Chọn cả thư mục này (${inner} mục bên trong)`, `Select this whole folder (${inner} items inside)`)
                      : t('Chọn thư mục này', 'Select this folder')
                  }
                />
              </label>
            );
          })()}
        {renamingFolder === f.id ? (
          <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5">
            <div className="folder-badge grid h-10 w-10 shrink-0 place-items-center">
              <Folder size={18} className="text-accent-main" />
            </div>
            <InlineName
              value={f.name}
              startEditing
              siblings={siblingFolderNames(f.id)}
              t={t}
              onSave={(name) => renameFolderTo(f.id, name)}
              onDone={() => setRenamingFolder(null)}
            />
          </div>
        ) : (
        <button
          onClick={() => {
            guardLeave(() => {
              setCurrentFolder(f.id);
              setQuery(''); // vào thư mục thì bỏ lọc để thấy nội dung bên trong
              setError('');
            });
          }}
          className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 text-left"
          title={whenTip(f.name, f.createdAt, f.updatedAt)}
        >
          <div className="folder-badge grid h-10 w-10 shrink-0 place-items-center">
            <Folder size={18} className="text-accent-main" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[0.86rem] font-medium text-text-light">
              {f.name}
            </div>
            <div className="grid min-w-0 grid-cols-[minmax(0,max-content)_auto] items-center gap-1.5 text-[0.68rem] text-text-dark">
              <span className="truncate">
                {q
                  ? folderPaths.get(f.id) ?? t('Két', 'Vault')
                  : t(`${countIn(f.id)} mục`, `${countIn(f.id)} item(s)`)}
              </span>
              {f.createdAt > 0 && (
                <span className="mono flex items-center gap-1 whitespace-nowrap text-text-dark/70">
                  <span aria-hidden>·</span>
                  <Clock size={10} className="shrink-0" />
                  {shortWhen(f.createdAt)}
                </span>
              )}
            </div>
          </div>
          <ChevronRight size={14} className="text-text-dark/50" />
        </button>
        )}
        {renamingFolder !== f.id && (
          <button
            onClick={() => setRenamingFolder(f.id)}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-text-dark/40 transition hover:bg-primary/10 hover:text-primary-light"
            title={t('Đổi tên thư mục', 'Rename folder')}
            aria-label={t('Đổi tên thư mục', 'Rename folder')}
          >
            <Pencil size={12} />
          </button>
        )}
        <button
          onClick={() => {
            setMoveSrc(f);
            setMoveDest('root');
            setError('');
          }}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-text-dark/40 transition hover:bg-primary/10 hover:text-primary-light"
          title={t('Chuyển thư mục này vào thư mục khác', 'Move this folder into another folder')}
        >
          <FolderInput size={13} />
        </button>
      </div>
    );
  }
  // bấm vào 1 mục: xổ ngay tại chỗ, bấm lần nữa thu gọn — dùng chung cho danh sách và lưới
  function toggleExpand(d: Decoded, open: boolean) {
    if (selectMode) {
      pickItems([d.id]);
      return;
    }
    setError('');
    setShowPass(false);
    setEditPassId(null);
    setExpandedId(open ? null : d.id);
    if (!open)
      setTimeout(() => {
        document
          .querySelector('[data-panel="quick-peek"]')
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 80);
  }
  // đầu hàng của 1 mục (biểu tượng, tên, cỡ, giờ, mũi tên xổ / thu gọn)
  function renderRowHead(d: Decoded, open: boolean) {
    const b = parseBody(d.type, d.bodyText);
    const fm = parseFileMeta(d.type, d.bodyText);
    return (
      <button
        onClick={() => toggleExpand(d, open)}
        aria-expanded={open}
        title={whenTip(d.titleText, d.createdAt, d.updatedAt)}
        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 text-left"
      >
        {d.type === 'file' && d.thumb ? (
          <Thumb item={d} mime={fm.mime} />
        ) : (
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line-soft bg-well">
            <ItemIcon type={d.type} mime={fm.mime} size={17} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[0.86rem] font-medium text-text-light">
            {d.titleText}
          </div>
          <div className="mono grid min-w-0 grid-cols-[minmax(0,max-content)_auto] items-center gap-1.5 text-[0.7rem] text-text-dark">
            <span className="min-w-0 truncate">
              {q && (
                <span className="text-text-dark/60">
                  {pathOfItem(d)} ·{' '}
                </span>
              )}
              {d.type === 'note'
                ? b.note.slice(0, 40) || t('Ghi chú', 'Note')
                : d.type === 'credential'
                  ? [b.user || (b.pass ? t('tài khoản', 'account') : ''), b.pass && '••••••••', b.totp && t('mã 2 lớp', '2FA')].filter(Boolean).join(' · ') ||
                    t('tài khoản', 'account')
                  : `${V.formatBytes(fm.size)} · ${kindLabel(d.titleText, fm.mime)}${
                      (d.version ?? 1) > 1 ? ` · v${d.version}` : ''
                    }`}
            </span>
            {d.createdAt > 0 && (
              <span className="flex items-center gap-1 whitespace-nowrap text-text-dark/70">
                <span aria-hidden>·</span>
                <Clock size={10} className="shrink-0" />
                {shortWhen(d.createdAt)}
              </span>
            )}
          </div>
        </div>
        <ChevronRight
          size={14}
          data-arrow="row"
          className={`shrink-0 text-text-dark/50 transition-transform ${
            open ? 'rotate-90' : ''
          }`}
        />
      </button>
    );
  }
  // phần xổ tại chỗ: bố cục như màn chi tiết — đầu mục, xem trước lớn, đổi file ngay tại chỗ
  function renderPeek(d: Decoded) {
    const b = parseBody(d.type, d.bodyText);
    const fm = parseFileMeta(d.type, d.bodyText);
    return (
      <div
        data-panel="quick-peek"
        className="w-full border-t border-line-soft px-3 pb-3 pt-3"
      >
        <div className="mb-3 flex items-center gap-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-well">
            <ItemIcon type={d.type} mime={fm.mime} size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <InlineName
              value={d.titleText}
              key={renamePeekId === d.id ? 'rename' : 'view'}
              startEditing={renamePeekId === d.id}
              onDone={() => setRenamePeekId(null)}
              isFile={d.type === 'file'}
              siblings={siblingTitles(d)}
              t={t}
              className="text-[0.86rem] font-semibold text-text-light"
              onSave={(name) => renameItemTo(d.id, name)}
            />
            <div className="mono truncate text-[0.68rem] text-text-dark">
              {t('Tạo', 'Created')}: {new Date(d.createdAt).toLocaleString(t('vi-VN', 'en-US'))}
              {d.type === 'file' && ` · ${V.formatBytes(fm.size)}`}
              {d.type === 'file' &&
                (d.version ?? 1) > 1 &&
                ` · v${d.version}`}
            </div>
            {d.updatedAt && d.updatedAt !== d.createdAt && (
              <div className="mono truncate text-[0.68rem] text-text-dark">
                {t('Cập nhật', 'Updated')}: {new Date(d.updatedAt).toLocaleString(t('vi-VN', 'en-US'))}
              </div>
            )}
          </div>
        </div>

        {d.type === 'file' ? (
          <>
            {peekReplace && (
              <div className="mb-2 flex items-center gap-1.5 rounded-xl border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] px-2.5 py-2 text-[0.68rem] font-medium text-[color:var(--c-blue)]">
                <Eye size={12} className="shrink-0" />
                {t('Đang xem trước file mới — chưa gửi lên server', 'Previewing the new file — not sent to server yet')}
              </div>
            )}

            {peekLoading && peekKind === 'image' && d.type === 'file' && d.thumb ? (
              // ảnh nhỏ đã có sẵn hiện ngay (mờ) trong lúc tải + giải mã bản đầy đủ
              <div className="relative grid h-[210px] place-items-center overflow-hidden rounded-xl border border-line bg-well">
                <div className="absolute inset-0 scale-105 opacity-70 blur-[3px]">
                  <Thumb item={d} mime={parseFileMeta(d.type, d.bodyText).mime} fill />
                </div>
                <div className="relative flex items-center gap-2 rounded-full bg-surface-deep/85 px-3 py-1.5 text-[0.74rem] text-text-light">
                  <Loader2 size={13} className="animate-spin" />
                  {peekLoading}
                </div>
              </div>
            ) : peekLoading ? (
              <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-4 text-[0.76rem] text-text-dark">
                <Loader2 size={13} className="animate-spin" />
                {peekLoading}
              </div>
            ) : null}

            {!peekLoading &&
              (peekReplace ? peekReplace.kind : peekKind) ===
                'image' &&
              (peekReplace ? peekReplace.url : peekUrl) && (
<button
                  type="button"
                  onClick={() => setZoomImg({ src: peekReplace ? peekReplace.url : peekUrl, alt: peekReplace?.file.name ?? d.titleText })}
                  title={t('Bấm để phóng to', 'Click to enlarge')}
                  className="group relative block w-full cursor-zoom-in"
                >
                  <img
                    src={peekReplace ? peekReplace.url : peekUrl}
                    alt={peekReplace?.file.name ?? d.titleText}
                    className="max-h-[210px] w-full rounded-xl border border-line object-contain"
                  />
                  <span className="pointer-events-none absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white opacity-80 transition group-hover:opacity-100">
                    <Maximize2 size={15} />
                  </span>
                </button>
              )}

            {!peekLoading &&
              (peekReplace ? peekReplace.kind : peekKind) ===
                'video' &&
              (peekReplace ? peekReplace.url : peekUrl) && (
                <video
                  src={peekReplace ? peekReplace.url : peekUrl}
                  controls
                  playsInline
                  className="max-h-[210px] w-full rounded-xl border border-line bg-black"
                />
              )}

            {!peekLoading &&
              (peekReplace ? peekReplace.kind : peekKind) === 'audio' &&
              (peekReplace ? peekReplace.url : peekUrl) && (
                <audio
                  src={peekReplace ? peekReplace.url : peekUrl}
                  controls
                  className="w-full"
                />
              )}

            {!peekLoading &&
              (peekReplace ? peekReplace.kind : peekKind) === 'text' && (
                <pre className="mono max-h-[260px] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-well p-3 text-[0.72rem] leading-relaxed text-text-main">
                  {(peekReplace ? peekReplace.text : peekText) ||
                    t('(file rỗng)', '(empty file)')}
                </pre>
              )}

            {!peekLoading &&
              (peekReplace ? peekReplace.kind : peekKind) === 'other' && (
                <div className="rounded-xl border border-line bg-well px-3 py-6 text-center text-[0.74rem] leading-relaxed text-text-dark">
                  {peekReplace
                    ? t(
                        'File mới chưa xem trước được — bấm Gửi lên server rồi tải xuống để xem.',
                        'The new file can’t be previewed yet — tap Send to server, then download it to view.'
                      )
                    : peekBig
                      ? t('File lớn — mở chi tiết để xem trước.', 'Large file — open details to preview it.')
                      : t('Không xem trước được loại file này.', 'This file type can’t be previewed.')}
                  {!peekReplace && peekBig && (
                    <button
                      onClick={() => {
                        setError('');
                        setShowPass(false);
                        setActive(d);
                        setScreen('detail');
                      }}
                      className={`${btnGhost} mx-auto mt-3`}
                    >
                      <Eye size={14} /> {t('Mở chi tiết', 'Open details')}
                    </button>
                  )}
                </div>
              )}

            {/* đổi file ngay trong panel: chọn → xem trước → gửi lên server */}
            <div className="mt-3 rounded-2xl border border-line-soft bg-chip-faint p-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-text-dark">
                  {t('Đổi file', 'Replace file')}
                </span>
                <span className="text-[0.64rem] text-text-dark/70">
                  {t('giữ nguyên vị trí', 'keeps its location')}
                </span>
              </div>

              <button
                className={`${btnGhost} w-full`}
                onClick={() => peekReplaceInputRef.current?.click()}
                disabled={peekReplacing || !!peekLoading}
              >
                <Upload size={15} />
                {peekReplacing ? t('Đang mã hóa & gửi…', 'Encrypting & sending…') : t('Chọn file mới', 'Choose a new file')}
              </button>
              <input
                ref={peekReplaceInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) stagePeekReplace(d, f);
                }}
              />

              {peekReplace && !peekReplacing && (
                <div className="mt-2 rounded-xl border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] p-2.5">
                  <div className="flex items-center gap-2">
                    <FileIcon
                      size={14}
                      className="shrink-0 text-[color:var(--c-blue)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[0.78rem] font-medium text-text-light">
                        {peekReplace.file.name}
                      </div>
                      <div className="mono text-[0.64rem] text-text-dark">
                        {V.formatBytes(peekReplace.file.size)} · {t('chưa gửi lên server', 'not sent to server yet')}
                      </div>
                    </div>
                    <button
                      onClick={clearPeekReplace}
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-text-dark/60 transition hover:bg-danger/10 hover:text-danger"
                      title={t('Bỏ file vừa chọn', 'Remove the chosen file')}
                    >
                      <X size={12} />
                    </button>
                  </div>
                  <button
                    onClick={() => doPeekReplace(d, peekReplace.file)}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary-main px-3 py-2.5 text-[0.82rem] font-semibold text-[color:var(--c-on-primary)] transition hover:brightness-110"
                  >
                    <Upload size={14} /> {t('Gửi lên server', 'Send to server')}
                  </button>
                </div>
              )}

              {peekReplacing && (
                <div className="mt-2 rounded-xl border border-line-soft bg-well p-2.5">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[0.72rem] text-text-dark">
                    <Loader2 size={12} className="animate-spin" />{' '}
                    {t('Đang mã hóa & gửi bản mới…', 'Encrypting & sending the new version…')} {peekReplacePct}%
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-chip-strong">
                    <div
                      className="h-full bg-primary-main transition-all"
                      style={{ width: `${peekReplacePct}%` }}
                    />
                  </div>
                </div>
              )}

              <p className="mt-2 text-[0.66rem] leading-relaxed text-text-dark/70">
                {t(
                  'Chỉ mã hóa lại đúng file này. Các mục khác trong thư mục không bị đọc lại, không bị tải lên lại, không đổi vị trí.',
                  'Only this file is re-encrypted. Other items in the folder are not re-read, not re-uploaded, and keep their location.'
                )}
              </p>
            </div>
          </>
        ) : d.type === 'credential' ? (
          <div>
            <div className="mb-1 text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-text-dark/70">
              {t('Tên đăng nhập', 'Username')}
            </div>
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-2.5">
              <span className="mono min-w-0 flex-1 truncate text-[0.8rem] text-text-light">
                {b.user || '—'}
              </span>
              <button
                onClick={() => {
                  void copySecret(b.user, t('Đã copy.', 'Copied.'));
                }}
                className="text-text-dark transition hover:text-text-light"
              >
                <Copy size={13} />
              </button>
            </div>
            <div className="mb-1 text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-text-dark/70">
              {t('Mật khẩu', 'Password')}
            </div>
            {editPassId === d.id ? (
              <PasswordEditor
                t={t}
                inputClass={inputCls}
                onCopy={(pw) => void copySecret(pw, t('Đã copy mật khẩu.', 'Password copied.'))}
                onCancel={() => setEditPassId(null)}
                onSave={async (pw) => {
                  const ok = await saveCredPass(d.id, b, pw);
                  if (ok) setEditPassId(null);
                  return ok;
                }}
              />
            ) : (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-2.5">
                  <span className="mono min-w-0 flex-1 truncate text-[0.8rem] text-text-light">
                    {!b.pass ? (
                      <span className="font-sans text-text-dark">{t('Chưa có — bấm bút chì để thêm', 'None — tap the pencil to add one')}</span>
                    ) : showPass ? (
                      b.pass
                    ) : (
                      '•'.repeat(Math.min(b.pass.length, 12))
                    )}
                  </span>
                  {b.pass && (
                  <>
                  <button
                    onClick={() => setShowPass((s) => !s)}
                    className="text-text-dark transition hover:text-text-light"
                    aria-label={showPass ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}
                  >
                    {showPass ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                  <button
                    onClick={() => {
                      void copySecret(b.pass, t('Đã copy mật khẩu.', 'Password copied.'));
                    }}
                    className="text-text-dark transition hover:text-text-light"
                    aria-label={t('Copy mật khẩu', 'Copy password')}
                  >
                    <Copy size={13} />
                  </button>
                  </>
                  )}
                  <button
                    onClick={() => setEditPassId(d.id)}
                    className="text-text-dark transition hover:text-text-light"
                    aria-label={t('Đổi mật khẩu', 'Change password')}
                    title={t('Đổi mật khẩu', 'Change password')}
                  >
                    <Pencil size={13} />
                  </button>
                </div>
                {typeof b.extra.prevPass === 'string' && b.extra.prevPass && (
                  <div className="mt-1.5 flex items-center gap-2 text-[0.7rem] text-text-dark">
                    <span className="min-w-0 flex-1 truncate">
                      {t('Mật khẩu trước', 'Previous password')}
                      {typeof b.extra.prevPassAt === 'number' &&
                        ` (${t('đổi lúc', 'changed')} ${new Date(b.extra.prevPassAt).toLocaleString(t('vi-VN', 'en-US'))})`}
                      :{' '}
                      <span className="mono text-text-light">
                        {showPass ? b.extra.prevPass : '•'.repeat(Math.min(b.extra.prevPass.length, 12))}
                      </span>
                    </span>
                    <button
                      onClick={() => {
                        void copySecret(String(b.extra.prevPass), t('Đã copy mật khẩu trước.', 'Previous password copied.'));
                      }}
                      className="text-text-dark transition hover:text-text-light"
                      aria-label={t('Copy mật khẩu trước', 'Copy previous password')}
                    >
                      <Copy size={12} />
                    </button>
                  </div>
                )}
                <PwnedItemCheck key={`pwned-${d.id}-${d.updatedAt ?? 0}`} password={b.pass} t={t} />
              </>
            )}
            <div className="mb-1 mt-2 text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-text-dark/70">
              {t('Mã 2 lớp', '2FA code')}
            </div>
            <TotpField
              key={`totp-${d.id}`}
              uri={b.totp}
              t={t}
              inputClass={inputCls}
              onCopy={(c) => void copySecret(c, t('Đã copy mã 2 lớp.', '2FA code copied.'))}
              onSave={(uri) => saveCredTotp(d.id, b, uri)}
            />
            {b.note && (
              <div className="mt-2 whitespace-pre-wrap rounded-xl border border-line bg-well px-3 py-2.5 text-[0.78rem] leading-relaxed text-text-light">
                {b.note}
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-[200px] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-well px-3 py-2.5 text-[0.78rem] leading-relaxed text-text-light">
            {b.note || t('Ghi chú trống', 'Empty note')}
          </div>
        )}

        {d.type === 'file' && (
          <>
            <button
              onClick={() => askDownloadItem(d)}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary-main px-4 py-2.5 text-[0.84rem] font-semibold text-[color:var(--c-on-primary)] shadow-[0_10px_24px_-16px_var(--c-primary-glow-strong)] transition hover:brightness-110"
            >
              <Download size={15} /> {t('Giải mã & tải xuống', 'Decrypt & download')}
            </button>
            <p className="mt-2 text-[0.66rem] leading-relaxed text-text-dark/70">
              {t(
                'File được giải mã trong RAM ngay trên máy bạn. Bản rõ không được ghi xuống đĩa của bất kỳ ai khác.',
                'The file is decrypted in RAM right on your device. The plain copy is never written to anyone else’s disk.'
              )}
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="relative mx-auto flex h-full w-full max-w-[1400px] flex-col px-3 py-3 sm:px-6 sm:py-4">
      <div
        // grid-cols-1 = minmax(0,1fr): không để tên file/thư mục dài đẩy khung két rộng quá màn hình
        className={`grid min-h-0 flex-1 grid-cols-1 items-stretch gap-6 ${
          showServer
            ? isWorkScreen
              ? 'lg:grid-cols-[760px_1fr]'
              : 'lg:grid-cols-[400px_1fr]'
            : 'lg:grid-cols-1'
        }`}
      >
        {/* ---------------------------- phone ---------------------------- */}
        <div
          className={`mx-auto flex h-full min-h-0 w-full min-w-0 flex-col ${
            isWorkScreen ? (showServer ? 'max-w-[760px]' : 'max-w-[1240px]') : 'max-w-[400px]'
          }`}
        >
          <div className="flex min-h-0 flex-1 flex-col rounded-[2.4rem] border border-line bg-surface-dark p-2.5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] max-lg:rounded-none max-lg:border-0 max-lg:bg-transparent max-lg:p-0 max-lg:shadow-none">
            <div className="kk-wheel relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[1.9rem] border border-line bg-surface-deep max-lg:rounded-none max-lg:border-0">
              {/* màn két không cần thanh tiêu đề: đã có nút Khóa, đường dẫn thư mục và nút Back của Telegram */}
              {screen !== 'vault' && (
                <PhoneHeader
                  title={headerTitle}
                  onBack={backAction}
                  onClose={isWorkScreen ? () => guardLeave(doLock) : undefined}
                  closeTitle={t('Khóa két', 'Lock vault')}
                />
              )}

              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                {/* welcome */}
                {screen === 'welcome' && (
                  <div className="flex h-full flex-col justify-center">
                    <div className="mb-6 flex justify-center">
                      <img src="/brand/logo-256.webp" alt="" width={112} height={112} className="h-28 w-28 drop-shadow-[0_14px_18px_rgba(0,0,0,0.45)]" />
                    </div>
                    <p className="mb-1.5 text-center text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-primary-light">
                      {t('KetKin — Két riêng tư', 'KetKin — Privacy Vault')}
                    </p>
                    <h2 className="mb-2 text-center font-title text-[1.15rem] font-semibold text-text-light">
                      {t('Két kín của bạn', 'Your private vault')}
                    </h2>
                    <p className="mb-7 text-center text-[0.82rem] leading-relaxed text-text-dark">
                      {t(
                        'Ghi chú, mật khẩu, ảnh, video, tài liệu — mã hóa ngay trên máy.',
                        'Notes, passwords, photos, videos, documents — encrypted right on your device.'
                      )}
                      <br />
                      {t(
                        'Chúng tôi không đọc được, kể cả khi bạn yêu cầu.',
                        'We cannot read it, even if you ask us to.'
                      )}
                    </p>
                    <button
                      className={btnPrimary}
                      onClick={() => {
                        setScreen('create');
                        setError('');
                      }}
                    >
                      {t('Tạo két mới', 'Create a new vault')} <ArrowRight size={16} />
                    </button>
                    <button
                      className={`${btnGhost} mt-2`}
                      onClick={() => {
                        setScreen('unlock');
                        setUnlockMode('seed');
                        setError('');
                      }}
                    >
                      {t('Tôi đã có két', 'I already have a vault')}
                    </button>
                    <p className="mt-6 text-center text-[0.7rem] leading-relaxed text-text-dark/70">
                      {t(
                        'Khóa gốc do bạn giữ. Không có khóa thì không ai mở được.',
                        'You hold the root key. Without it, no one can open the vault.'
                      )}
                    </p>
                  </div>
                )}

                {/* create password */}
                {screen === 'create' && (
                  <div>
                    <h2 className="mb-1 font-title text-[1.05rem] font-semibold text-text-light">
                      {t('Đặt mật khẩu mở két', 'Set a vault password')}
                    </h2>
                    <p className="mb-5 text-[0.78rem] leading-relaxed text-text-dark">
                      {t(
                        'Mật khẩu này ở lại trên máy bạn. Server không nhận được nó.',
                        'This password stays on your device. The server never receives it.'
                      )}
                    </p>
                    <Field label={t('Mật khẩu', 'Password')}>
                      <input
                        className={inputCls}
                        type="password"
                        value={pw}
                        onChange={(e) => setPw(e.target.value)}
                        placeholder={t('Mật khẩu mới', 'New password')}
                        autoComplete="new-password"
                      />
                    </Field>
                    <PwRules value={pw} t={t} />
                    <Field label={t('Nhập lại mật khẩu', 'Confirm password')}>
                      <input
                        className={inputCls}
                        type="password"
                        value={pw2}
                        onChange={(e) => setPw2(e.target.value)}
                        placeholder={t('Nhập lại', 'Retype it')}
                        autoComplete="new-password"
                      />
                    </Field>
                    {error && <p className="mb-3 text-[0.78rem] text-danger">{error}</p>}
                    <button className={btnPrimary} onClick={doCreate}>
                      {t('Tiếp tục', 'Continue')} <ArrowRight size={16} />
                    </button>
                    <p className="mt-4 text-[0.7rem] leading-relaxed text-text-dark/70">
                      {t(
                        'Quên mật khẩu vẫn mở được bằng 12 từ khóa ở bước sau.',
                        'If you forget the password, the 12 recovery words in the next step still unlock it.'
                      )}
                    </p>
                    <p className="mt-2 flex items-start gap-1.5 text-[0.7rem] leading-relaxed text-text-dark/80">
                      <ShieldAlert size={12} className="mt-0.5 shrink-0 text-danger" />
                      {t(
                        'Mất cả mật khẩu lẫn 12 từ thì không ai mở được két, kể cả chúng tôi.',
                        'Lose both the password and the 12 words and no one can open the vault, not even us.'
                      )}
                    </p>
                  </div>
                )}

                {/* seed */}
                {screen === 'seed' && !seedQuiz && (
                  <div>
                    <h2 className="mb-1 font-title text-[1rem] font-semibold text-text-light">
                      {t('12 từ khóa dự phòng', '12 backup recovery words')}
                    </h2>
                    <p className="mb-2.5 text-[0.74rem] leading-snug text-text-dark">
                      {t(
                        'Chép ra giấy và cất nơi khác. Mất Telegram vẫn mở được két bằng 12 từ này.',
                        'Write these on paper and store them elsewhere. Even without Telegram, these 12 words still unlock the vault.'
                      )}
                    </p>
                    <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-xl border border-line bg-well p-2">
                      {seed.split(' ').map((w, i) => (
                        <div
                          key={`${w}-${i}`}
                          className="rounded-lg border border-line-soft bg-chip-faint px-1.5 py-1 text-center"
                        >
                          <span className="mono mr-1 text-[0.58rem] text-text-dark">{i + 1}</span>
                          <span className="mono text-[0.7rem] text-text-light">{w}</span>
                        </div>
                      ))}
                    </div>
                    {/* Cố ý không có nút copy: clipboard có thể bị app khác, trình quản lý clipboard
                        hay đồng bộ clipboard giữa các máy lưu lại — 12 từ chỉ nên chép tay ra giấy. */}

                    <div className="mb-2.5 rounded-xl border border-danger/25 bg-danger/[0.06] p-2.5">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.72rem] font-medium text-danger">
                        <ShieldAlert size={13} /> {t('Đây là chìa khóa duy nhất', 'This is the only key')}
                      </div>
                      <p className="text-[0.68rem] leading-snug text-text-dark">
                        {t(
                          'Mất 12 từ và không còn máy nào mở được bằng mật khẩu = mất dữ liệu vĩnh viễn. Không ai khôi phục được két — kể cả nhà phát triển, kể cả khi có yêu cầu của cơ quan nào — vì không ai khác giữ mật khẩu, 12 từ hay khóa két.',
                          'Losing the 12 words with no device left that opens with your password means permanent data loss. No one can recover the vault — not the developers, not on any authority’s request — because no one else holds your password, the 12 words or the vault key.'
                        )}
                      </p>
                    </div>

                    <label className="mb-2.5 flex cursor-pointer items-start gap-2.5 text-[0.76rem] text-text-main">
                      <input
                        type="checkbox"
                        checked={seedSaved}
                        onChange={(e) => setSeedSaved(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#3ddc97]"
                      />
                      {t('Tôi đã chép 12 từ ra giấy', "I've written the 12 words on paper")}
                    </label>

                    {error && <p className="mb-2 text-[0.78rem] text-danger">{error}</p>}
                    <button
                      className={btnPrimary}
                      disabled={!seedSaved || !!busy}
                      onClick={startSeedQuiz}
                    >
                      {t('Tiếp: kiểm tra 3 từ', 'Next: check 3 words')} <ArrowRight size={16} />
                    </button>
                  </div>
                )}

                {/* kiểm tra lại 12 từ: gõ 3 từ ở vị trí ngẫu nhiên, 12 từ bị ẩn */}
                {screen === 'seed' && seedQuiz && (
                  <div>
                    <h2 className="mb-1 font-title text-[1rem] font-semibold text-text-light">
                      {t('Kiểm tra bản đã chép', 'Check your written copy')}
                    </h2>
                    <p className="mb-3 text-[0.74rem] leading-snug text-text-dark">
                      {t(
                        'Nhìn vào giấy bạn vừa chép và gõ đúng các từ dưới đây. Bước này để chắc chắn bạn còn mở được két khi mất máy.',
                        'Look at the paper you just wrote on and type the words below. This makes sure you can still open the vault if you lose this device.'
                      )}
                    </p>
                    {seedQuiz.map((pos, k) => (
                      <Field key={pos} label={t(`Từ số ${pos + 1}`, `Word #${pos + 1}`)}>
                        <input
                          className={`${inputCls} mono`}
                          value={quizAns[k] ?? ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            setQuizAns((a) => a.map((x, j) => (j === k ? v : x)));
                            setError('');
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && checkSeedQuiz()}
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          data-lpignore="true"
                          data-1p-ignore
                        />
                      </Field>
                    ))}
                    {error && <p className="mb-2 text-[0.78rem] text-danger">{error}</p>}
                    <button
                      className={btnPrimary}
                      disabled={quizAns.some((a) => !a.trim()) || !!busy}
                      onClick={checkSeedQuiz}
                    >
                      {busy ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
                      {busy || t('Vào két', 'Enter the vault')}
                    </button>
                    <button
                      className="mt-3 w-full text-center text-[0.72rem] text-text-dark/80 underline decoration-white/20 underline-offset-4"
                      disabled={!!busy}
                      onClick={() => {
                        setSeedQuiz(null);
                        setError('');
                      }}
                    >
                      {t('Quay lại xem 12 từ', 'Back to the 12 words')}
                    </button>
                  </div>
                )}

                {/* unlock */}
                {screen === 'unlock' && (
                  <div>
                    <div className="mb-5 flex justify-center">
                      <img src="/brand/logo-256.webp" alt="" width={104} height={104} className="h-[6.5rem] w-[6.5rem] drop-shadow-[0_14px_18px_rgba(0,0,0,0.45)]" />
                    </div>
                    <h2 className="mb-5 text-center font-title text-[1.05rem] font-semibold text-text-light">
                      {t('Mở két', 'Unlock vault')}
                    </h2>

                    {bioUnlock && (
                      <>
                        <button className={`${btnPrimary} mb-2`} disabled={!!busy || !!rollback} onClick={() => void doBioUnlock()}>
                          {bioUnlock === 'face' ? <ScanFace size={17} /> : <FingerprintPattern size={17} />}
                          {t(`Mở bằng ${bioName(bioUnlock)}`, `Unlock with ${bioName(bioUnlock)}`)}
                        </button>
                        <p className="mb-4 text-center text-[0.7rem] text-text-dark">{t('hoặc', 'or')}</p>
                      </>
                    )}

                    <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-line bg-well-soft p-1">
                      <button
                        onClick={() => {
                          setUnlockMode('pw');
                          setPwReset(false);
                          setError('');
                        }}
                        className={`rounded-lg py-2 text-[0.78rem] font-medium transition ${
                          unlockMode === 'pw' ? 'bg-chip-strong font-semibold text-text-light' : 'text-text-dark'
                        }`}
                      >
                        {t('Mật khẩu', 'Password')}
                      </button>
                      <button
                        onClick={() => {
                          setUnlockMode('seed');
                          setError('');
                        }}
                        className={`rounded-lg py-2 text-[0.78rem] font-medium transition ${
                          unlockMode === 'seed' ? 'bg-chip-strong font-semibold text-text-light' : 'text-text-dark'
                        }`}
                      >
                        {t('12 từ khóa', '12 words')}
                      </button>
                    </div>

                    {unlockMode === 'pw' ? (
                      <Field label={t('Mật khẩu', 'Password')}>
                        <input
                          className={inputCls}
                          type="password"
                          value={unlockPw}
                          onChange={(e) => setUnlockPw(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && doUnlock()}
                          placeholder={t('Nhập mật khẩu', 'Enter password')}
                          autoComplete="off"
                          data-lpignore="true"
                          data-1p-ignore
                        />
                        {meta && (
                          <button
                            type="button"
                            className="mt-1.5 text-[0.72rem] text-text-dark underline decoration-white/20 underline-offset-4 hover:text-text-light"
                            onClick={() => {
                              setUnlockMode('seed');
                              setPwReset(true);
                              setUnlockPw('');
                              setError('');
                            }}
                          >
                            {t('Quên mật khẩu?', 'Forgot the password?')}
                          </button>
                        )}
                      </Field>
                    ) : (
                      <Field label={t('12 từ khóa', '12 words')}>
                        {pwReset && (
                          <p className="mb-2 text-[0.74rem] leading-snug text-text-dark">
                            {t(
                              'Nhập 12 từ để mở két, rồi đặt mật khẩu mới cho máy này. Mật khẩu cũ sẽ hết tác dụng.',
                              'Enter the 12 words to unlock, then set a new password for this device. The old password will stop working.'
                            )}
                          </p>
                        )}
                        <textarea
                          className={`${inputCls} h-24 resize-none`}
                          value={unlockSeed}
                          onChange={(e) => setUnlockSeed(e.target.value)}
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          data-lpignore="true"
                          data-1p-ignore
                          placeholder={t('từ 1 từ 2 từ 3 …', 'word 1 word 2 word 3 …')}
                        />
                      </Field>
                    )}

                    {autoLockedAt && !error && !rollback && (
                      <div className="mb-3 flex items-center gap-2 rounded-lg border border-line bg-well-soft px-3 py-2 text-[0.74rem] text-text-dark">
                        <Timer size={13} className="shrink-0" />
                        {t(
                          `Két đã tự khóa lúc ${shortWhen(autoLockedAt)} vì ${autoLockMin} phút không thao tác.`,
                          `The vault auto-locked at ${shortWhen(autoLockedAt)} after ${autoLockMin} minute(s) of inactivity.`
                        )}
                      </div>
                    )}

                    {error && (
                      <div className="mb-3 rounded-lg border border-danger/25 bg-danger/[0.06] px-3 py-2 text-[0.76rem] text-danger">
                        {error}
                      </div>
                    )}

                    {rollback && (
                      <div className="mb-3 rounded-lg border border-danger/25 bg-danger/[0.06] px-3 py-2.5 text-[0.76rem] text-text-light">
                        <div className="mb-1 font-semibold text-danger">
                          {t('Két này cũ hơn bản máy bạn đã thấy', 'This vault is older than the one this device has seen')}
                        </div>
                        <div className="mb-2.5 text-text-dark">
                          {rollback.got === 0
                            ? t(
                                `Máy này đã thấy két ở phiên bản ${rollback.seen} (chỉ mục mã hóa nguyên khối), nhưng dữ liệu hiện tại lại ở định dạng cũ — có thể bị hạ cấp hoặc khôi phục từ bản sao lưu cũ.`,
                                `This device has seen version ${rollback.seen} (fully encrypted index), but the stored data is in the old format — it may have been downgraded or restored from an old backup.`
                              )
                            : t(
                                `Dữ liệu đang ở phiên bản ${rollback.got}, máy này đã thấy phiên bản ${rollback.seen}. Có thể ai đó (hoặc server) đã trả về bản cũ — những gì thêm/sửa sau đó sẽ không có. Nếu chính bạn vừa khôi phục bản sao lưu thì mở bình thường.`,
                                `The data is at version ${rollback.got}, but this device has seen version ${rollback.seen}. Someone (or the server) may have served an older copy — anything added or changed since then will be missing. If you just restored a backup yourself, open it normally.`
                              )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button className={`${btnGhost} !py-2`} disabled={!!busy} onClick={() => void resolveRollback(false)}>
                            {t('Khóa lại', 'Lock again')}
                          </button>
                          <button className={`${btnPrimary} !py-2`} disabled={!!busy} onClick={() => void resolveRollback(true)}>
                            {t('Vẫn mở bản này', 'Open this version')}
                          </button>
                        </div>
                      </div>
                    )}

                    <button className={btnPrimary} disabled={!!busy || !!rollback} onClick={doUnlock}>                      {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                      {busy || t('Mở két', 'Unlock')}
                    </button>

                    {meta && deviceHasPw && (
                      <button
                        className="mt-4 w-full text-center text-[0.72rem] text-text-dark/70 underline decoration-white/20 underline-offset-4"
                        disabled={!!busy}
                        onClick={() => void doForgetOnLock()}
                      >
                        {t('Quên máy này — lần sau mở bằng 12 từ', 'Forget this device — unlock with the 12 words next time')}
                      </button>
                    )}

                    <button
                      className="mt-4 w-full text-center text-[0.72rem] text-text-dark/70 underline decoration-white/20 underline-offset-4"
                      onClick={() => {
                        guardLeave(() => {
                          if (confirm(t('Xóa két trên máy này? Không thể hoàn tác nếu không có seed.', 'Delete the vault on this device? Cannot be undone without the seed.'))) {
                            V.resetVault();
                            void biometry.clear();
                            setBioUnlock(null);
                            purgeThumbCache();
                            void D.clearAll();
                            persistedFiles.current.clear();
                            setPending([]);
                            setMeta(null);
                            setDecoded([]);
                            setFolders([]);
                            setCurrentFolder(null);
                            setScreen('welcome');
                          }
                        });
                      }}
                    >
                      {t('Quên hết & tạo két mới trên máy này', 'Forget everything & create a new vault on this device')}
                    </button>
                  </div>
                )}

                {/* đặt mật khẩu cho máy này — sau khi mở bằng seed trên máy chưa từng đặt mật khẩu */}
                {screen === 'deviceTrust' && (
                  <div>
                    <div className="mb-5 flex justify-center">
                      <div className="grid h-14 w-14 place-items-center rounded-2xl border border-primary/25 bg-primary/[0.08]">
                        <KeyRound size={24} className="text-primary-main" />
                      </div>
                    </div>
                    <h2 className="mb-1 text-center font-title text-[1.05rem] font-semibold text-text-light">
                      {pwReset
                        ? t('Đặt mật khẩu mới cho máy này', 'Set a new password for this device')
                        : t('Đặt mật khẩu cho máy này', 'Set a password for this device')}
                    </h2>
                    <p className="mb-5 text-center text-[0.78rem] leading-relaxed text-text-dark">
                      {pwReset
                        ? t(
                            'Két đã mở bằng 12 từ. Mật khẩu mới thay mật khẩu cũ trên máy này — mật khẩu cũ không mở được két nữa. Máy khác giữ mật khẩu riêng của chúng; dữ liệu và 12 từ không đổi.',
                            'The vault is open with the 12 words. The new password replaces the old one on this device — the old one will no longer open the vault. Other devices keep their own passwords; your data and 12 words stay the same.'
                          )
                        : t(
                            'Máy này chưa có mật khẩu. Đặt 1 mật khẩu riêng cho máy này để lần sau không cần gõ lại 12 từ khóa — mật khẩu này chỉ lưu trên máy, không gửi đi đâu, và máy khác sẽ không tự dùng được nó.',
                            'This device has no password. Set one just for this device so you won’t need to retype the 12 words next time — it stays on this device only, is never sent anywhere, and other devices can’t use it automatically.'
                          )}
                    </p>
                    <Field label={t('Mật khẩu cho máy này', 'Password for this device')}>
                      <input
                        className={inputCls}
                        type="password"
                        value={devicePw}
                        onChange={(e) => setDevicePw(e.target.value)}
                        placeholder={t('Mật khẩu mới', 'New password')}
                        autoComplete="new-password"
                      />
                    </Field>
                    <PwRules value={devicePw} t={t} />
                    <Field label={t('Nhập lại mật khẩu', 'Confirm password')}>
                      <input
                        className={inputCls}
                        type="password"
                        value={devicePw2}
                        onChange={(e) => setDevicePw2(e.target.value)}
                        placeholder={t('Nhập lại', 'Retype it')}
                        autoComplete="new-password"
                      />
                    </Field>
                    {error && <p className="mb-3 text-[0.78rem] text-danger">{error}</p>}
                    <button className={btnPrimary} disabled={!!busy} onClick={finishDeviceTrust}>
                      {busy ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
                      {busy || t('Đặt mật khẩu & vào két', 'Set password & enter vault')}
                    </button>
                    <button
                      className="mt-4 w-full text-center text-[0.72rem] text-text-dark/70 underline decoration-white/20 underline-offset-4"
                      onClick={skipDeviceTrust}
                    >
                      {pwReset
                        ? t('Bỏ qua — giữ mật khẩu cũ', 'Skip — keep the old password')
                        : t('Bỏ qua — lần sau vẫn mở bằng 12 từ khóa', 'Skip — you can still unlock with the 12 words next time')}
                    </button>
                  </div>
                )}

                {/* vault = file manager */}
                {screen === 'vault' && (
                  <div
                    className={`relative flex min-h-full flex-col ${
                      isDragOver ? 'rounded-2xl outline-dashed outline-2 outline-primary-main' : ''
                    }`}
                    onDragOver={onVaultDragOver}
                    onDragLeave={onVaultDragLeave}
                    onDrop={onVaultDrop}
                  >
                    {isDragOver && (
                      <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl bg-primary-main/10">
                        <div className="flex items-center gap-2 rounded-xl bg-surface-deep px-4 py-2.5 text-[0.84rem] font-semibold text-primary-light shadow-lg">
                          <Upload size={16} /> {t('Thả file hoặc thư mục vào đây để thêm vào hàng chờ', 'Drop files or folders here to add them to the queue')}
                        </div>
                      </div>
                    )}
                    {/* breadcrumb + thanh thao tác: cố định ở đầu khi cuộn, không bị đẩy lên.
                        -top-4 bù đúng lề trong py-4 của khung cuộn: top-0 làm thanh này trượt xuống
                        16px và che mép trên của mục đầu danh sách */}
                    <div className="hide-typing sticky -top-4 z-20 -mx-4 -mt-4 bg-surface-deep px-4 pb-1 pt-4">
                    {/* đầu két: nhãn mã hóa — bên phải đồng bộ, cài đặt, khóa. Nằm trong khung dính: cuộn vẫn đứng yên */}
                    {/* điện thoại hẹp (320–375px, Telegram thêm nút toàn màn hình): nhãn co lại có "…" thay vì đẩy nút khóa ra ngoài */}
                    <div className="mb-3 flex items-center gap-1.5 min-[400px]:gap-2">
                      <span className="kk-e2e-pill min-w-0 overflow-hidden text-ellipsis" title={t('Mã hóa đầu-cuối', 'End-to-end encrypted')}>
                        {/* tiếng Anh dài hơn: có thêm nút 2FA thì điện thoại < 430px cắt mất chữ → viết gọn */}
                        {lang === 'en' ? (
                          <>
                            <span className="min-[430px]:hidden">E2E encrypted</span>
                            <span className="hidden min-[430px]:inline">End-to-end encrypted</span>
                          </>
                        ) : (
                          'Mã hóa đầu-cuối'
                        )}
                      </span>
                      <div className="flex-1" />
                      {sync.state !== 'off' && (
                        <button
                          onClick={() => void Sync.syncNow()}
                          className={`kk-icon-btn ${syncOk ? '' : 'text-danger'}`}
                          title={`${t('Đồng bộ', 'Sync')}: ${syncLabel}`}
                          aria-label={`${t('Đồng bộ', 'Sync')}: ${syncLabel}`}
                        >
                          {sync.state === 'syncing' && syncUploadPct !== null ? (
                            <span className="text-[0.68rem] font-semibold tabular-nums">{syncUploadPct}%</span>
                          ) : sync.state === 'syncing' ? (
                            <RefreshCw size={16} className="animate-spin" />
                          ) : syncOk ? (
                            <Cloud size={16} />
                          ) : (
                            <CloudOff size={16} />
                          )}
                        </button>
                      )}
                      {tg.canFullscreen() && (
                        <button
                          onClick={() => tg.setFullscreen(!isFull)}
                          className="kk-icon-btn"
                          title={isFull ? t('Thoát toàn màn hình', 'Exit full screen') : t('Toàn màn hình', 'Full screen')}
                          aria-label={isFull ? t('Thoát toàn màn hình', 'Exit full screen') : t('Toàn màn hình', 'Full screen')}
                        >
                          {isFull ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                        </button>
                      )}
                      <button
                        onClick={() => setAuthOpen(true)}
                        className="kk-icon-btn flex flex-col items-center justify-center gap-0.5"
                        title="2FA (Google Authenticator)"
                        aria-label="2FA (Google Authenticator)"
                        data-open-authenticator
                      >
                        {/* chữ dưới biểu tượng, giữ khổ vuông như các nút bên cạnh — màn 320–360px vẫn đủ chỗ */}
                        <ShieldCheck size={14} />
                        <span className="text-[0.62rem] font-bold leading-none tracking-wide">2FA</span>
                      </button>
                      <button
                        onClick={() => guardLeave(openSettings)}
                        className="kk-icon-btn"
                        title={t('Cài đặt', 'Settings')}
                        aria-label={t('Cài đặt', 'Settings')}
                      >
                        <Settings size={16} />
                      </button>
                      <button
                        onClick={() => guardLeave(doLock)}
                        className="kk-lock-btn"
                        title={t('Khóa két — mở lại phải nhập mật khẩu hoặc 12 từ', 'Lock vault — reopening needs the password or 12 words')}
                        aria-label={t('Khóa két', 'Lock vault')}
                      >
                        <Lock size={18} strokeWidth={1.8} />
                      </button>
                    </div>
                    {/* breadcrumb: chỉ hiện khi đang ở trong thư mục con */}
                    <div
                      className={`mb-3 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[0.76rem] font-medium ${
                        folderPath.length <= 1 ? 'hidden' : ''
                      }`}
                    >
                      {folderPath.map((p, i) => (
                        <span key={p.id ?? 'root'} className="flex items-center gap-1">
                          {i > 0 && <ChevronRight size={11} className="text-text-dark/50" />}
                          {i === folderPath.length - 1 && p.id ? (
                            <InlineName
                              key={p.id}
                              value={p.name}
                              siblings={siblingFolderNames(p.id)}
                              t={t}
                              className="max-w-[220px] font-semibold text-text-light"
                              onSave={(name) => renameFolderTo(p.id as string, name)}
                            />
                          ) : (
                            <button
                              onClick={() => guardLeave(() => setCurrentFolder(p.id))}
                              className={
                                i === folderPath.length - 1
                                  ? 'max-w-[110px] truncate font-semibold text-text-light'
                                  : 'max-w-[90px] truncate text-text-dark hover:text-text-light'
                              }
                            >
                              {p.name}
                            </button>
                          )}
                        </span>
                      ))}
                    </div>

                    {/* dòng đếm như bản mô phỏng: "1 thư mục · 2 mục · tự khóa sau 5 phút" — bấm chữ tự khóa để đổi 2 → 5 → 10 phút → tắt */}
                    <div className="mb-2.5 flex items-center justify-between gap-2 text-[0.76rem] leading-relaxed text-text-dark">
                      <span className="min-w-0">
                        {q
                          ? t(
                              `${visibleFolders.length + visibleItems.length} kết quả trong cả két`,
                              `${visibleFolders.length + visibleItems.length} results across the vault`
                            )
                          : t(
                              `${subFolders.length} thư mục · ${currentItems.length} mục`,
                              `${subFolders.length} folders · ${currentItems.length} items here`
                            )}
                        {' · '}
                        <button
                          onClick={cycleAutoLock}
                          className="kk-autolock"
                          title={t('Tự khóa két khi không thao tác. Bấm để đổi: 2 → 5 → 10 phút → tắt.', 'Auto-lock the vault when idle. Click to cycle: 2 → 5 → 10 min → off.')}
                        >
                          {autoLockMin
                            ? t(`tự khóa sau ${autoLockMin} phút`, `auto-lock after ${autoLockMin} min`)
                            : t('tự khóa: tắt', 'auto-lock: off')}
                        </button>
                      </span>
                    </div>

                    {/* ô tìm: cả bề ngang như bản mô phỏng */}
                    <div className="relative mb-3">
                      <Search
                        size={16}
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-dark/70"
                      />
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t('Tìm trong két…', 'Search the vault…')}
                        aria-label={t('Tìm theo tên', 'Search by name')}
                        className="h-[2.9rem] w-full rounded-[0.9rem] border border-line bg-[var(--c-field-bg)] pl-10 pr-9 text-[0.86rem] text-text-light outline-none placeholder:text-text-dark/60 focus:border-primary/50"
                      />
                      {query && (
                        <button
                          onClick={() => setQuery('')}
                          className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-text-dark/60 transition hover:bg-chip hover:text-text-light"
                          title={t('Xóa ô tìm', 'Clear search')}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>

                    {/* Danh sách | Lưới · sắp xếp · Chọn (xanh dương khi bật; Xuất / Xóa nằm trong thanh chọn) */}
                    <div className="mb-3 flex items-center gap-1.5">
                      <div role="group" aria-label={t('Kiểu xem', 'View')} className="kk-seg">
                        {(['list', 'grid'] as const).map((m) => (
                          <button
                            key={m}
                            onClick={() => {
                              // dạng danh sách không xổ thư mục: bỏ thư mục đang xổ, mục đang xổ thì giữ
                              if (m === 'list' && expandedId && folders.some((f) => f.id === expandedId)) setExpandedId(null);
                              setViewMode(m);
                            }}
                            aria-pressed={viewMode === m}
                            className={`kk-seg-btn ${viewMode === m ? 'is-on' : ''}`}
                          >
                            {m === 'list' ? t('Danh sách', 'List') : t('Lưới', 'Grid')}
                          </button>
                        ))}
                      </div>
                      {viewMode === 'grid' && (
                        <div className="relative ml-auto">
                          <button
                            onClick={() => setSizeMenu((v) => !v)}
                            className={`kk-pill-btn kk-pill-icon ${sizeMenu ? 'is-on' : ''}`}
                            aria-haspopup="menu"
                            aria-expanded={sizeMenu}
                            title={t('Cỡ biểu tượng', 'Icon size')}
                            aria-label={t('Cỡ biểu tượng', 'Icon size')}
                          >
                            <LayoutGrid size={16} />
                          </button>
                          {sizeMenu && (
                            <>
                              <button
                                aria-hidden
                                tabIndex={-1}
                                onClick={() => setSizeMenu(false)}
                                className="fixed inset-0 z-30 cursor-default"
                              />
                              <div role="menu" className="kk-menu absolute right-0 top-full z-40 mt-1.5 w-52 p-1.5">
                                {(
                                  [
                                    ['l', t('Biểu tượng lớn', 'Large icons')],
                                    ['m', t('Biểu tượng trung bình', 'Medium icons')],
                                    ['s', t('Biểu tượng nhỏ', 'Small icons')],
                                  ] as const
                                ).map(([k, label]) => (
                                  <button
                                    key={k}
                                    role="menuitemradio"
                                    aria-checked={tileSize === k}
                                    onClick={() => {
                                      setTileSize(k);
                                      setSizeMenu(false);
                                    }}
                                    className={`kk-menu-item ${tileSize === k ? 'is-on' : ''}`}
                                  >
                                    <span className="grid w-4 place-items-center">{tileSize === k && <Check size={14} />}</span>
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      <button
                        onClick={cycleSort}
                        className={`kk-pill-btn kk-pill-icon ${viewMode === 'grid' ? '' : 'ml-auto'} ${sortMode !== 'default' ? 'is-on' : ''}`}
                        title={`${t('Sắp xếp', 'Sort')}: ${SORT_LABEL[lang][sortMode]} — ${t('bấm để đổi', 'click to change')}`}
                        aria-label={`${t('Sắp xếp', 'Sort')}: ${SORT_LABEL[lang][sortMode]}`}
                      >
                        <ArrowUpDown size={16} />
                      </button>
                      <button
                        onClick={() => {
                          if (selectMode) {
                            stopSelect();
                          } else {
                            startSelect();
                          }
                        }}
                        className={`kk-pill-btn ${selectMode ? 'is-selecting' : ''}`}
                        title={
                          selectMode
                            ? t('Bấm lần nữa để tắt chế độ chọn, bỏ hết ô đã tick', 'Click again to turn off selection and clear ticks')
                            : t('Bật ô tích để chọn mục cần xuất / xóa', 'Turn on checkboxes to pick items to export / delete')
                        }
                      >
                        {selectMode ? t('Xong', 'Done') : t('Chọn', 'Select')}
                      </button>
                    </div>
                    </div>

                    {/* chế độ chọn: đếm số mục đã tick + chọn nhanh */}
                    {selectMode && (
                      <div className="mb-3 rounded-2xl border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] p-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--c-blue)] px-2.5 py-1 text-[0.68rem] font-semibold text-white">
                            <CheckSquare size={11} /> {t(`${picked.length} mục đã chọn`, `${picked.length} selected`)}
                          </span>
                          <button
                            onClick={() => {
                              if (!pickedItems.length) {
                                setToast(t('Tick ít nhất 1 mục rồi bấm Xuất.', 'Tick at least 1 item, then click Export.'));
                                return;
                              }
                              if (!busy) askExport();
                            }}
                            disabled={!!busy}
                            className="kk-sel-export disabled:cursor-not-allowed disabled:opacity-50"
                            title={t('Xuất các mục đã tick (cần mật khẩu mở két)', 'Export ticked items (vault password required)')}
                          >
                            <Download size={12} /> {t('Xuất', 'Export')}
                            {pickedItems.length ? <span className="count">{pickedItems.length}</span> : null}
                          </button>
                          <button
                            onClick={() => {
                              if (!busy) askShare();
                            }}
                            disabled={!!busy}
                            className="inline-flex items-center gap-1 rounded-full border border-[color:var(--c-danger-line)] bg-[color:var(--c-danger-tint)] px-2.5 py-1 text-[0.68rem] font-semibold text-danger transition hover:brightness-110 disabled:opacity-40"
                            title={t('Gửi các mục đã tick qua link chỉ mở được 1 lần', 'Send ticked items via a link that opens only once')}
                          >
                            <Flame size={11} /> {t('Gửi tự hủy', 'Self-destruct send')}
                          </button>
                          {currentFolder && (
                            <button
                              onClick={() => pickItems(idsOfFolder(currentFolder))}
                              className="rounded-full border border-line bg-surface-main/40 px-2.5 py-1 text-[0.68rem] text-text-main transition hover:border-[color:var(--c-blue-line)] hover:text-text-light"
                            >
                              {t('Cả thư mục đang mở', 'Whole open folder')}
                            </button>
                          )}
                          <button
                            onClick={() =>
                              setPicked((p) => (p.length === allIds.length ? [] : allIds))
                            }
                            className="rounded-full border border-line bg-surface-main/40 px-2.5 py-1 text-[0.68rem] text-text-main transition hover:border-[color:var(--c-blue-line)] hover:text-text-light"
                          >
                            {picked.length === allIds.length && allIds.length > 0
                              ? t('Bỏ chọn tất cả', 'Deselect all')
                              : t('Chọn tất cả', 'Select all')}
                          </button>
                          <button
                            onClick={openBulkMove}
                            className="inline-flex items-center gap-1 rounded-full border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] px-2.5 py-1 text-[0.68rem] font-semibold text-[color:var(--c-blue)] transition hover:brightness-110"
                            title={t('Chuyển các mục đã tick sang thư mục khác', 'Move ticked items to another folder')}
                          >
                            <FolderInput size={11} /> {t('Di chuyển tới…', 'Move to…')}
                          </button>
                          <button
                            onClick={renamePicked}
                            disabled={!renamePickTarget()}
                            className="inline-flex items-center gap-1 rounded-full border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] px-2.5 py-1 text-[0.68rem] font-semibold text-[color:var(--c-blue)] transition hover:brightness-110 disabled:opacity-40"
                            title={t('Tick đúng 1 mục hoặc 1 thư mục để đổi tên', 'Tick exactly 1 item or folder to rename it')}
                          >
                            <Pencil size={11} /> {t('Đổi tên', 'Rename')}
                          </button>
                          <button
                            onClick={() => {
                              if (!picked.length) {
                                setToast(t('Tick ít nhất 1 mục rồi bấm Xóa.', 'Tick at least 1 item, then click Delete.'));
                                return;
                              }
                              if (!busy) askDeletePicked();
                            }}
                            disabled={!!busy}
                            className="kk-sel-delete disabled:cursor-not-allowed disabled:opacity-50"
                            title={t('Xóa mục đã tick (cần mật khẩu mở két)', 'Delete ticked items (vault password required)')}
                          >
                            <Trash2 size={12} /> {t('Xóa', 'Delete')}
                            {picked.length ? <span className="count">{picked.length}</span> : null}
                          </button>
                        </div>
                      </div>
                    )}

                    {visibleFolders.length === 0 && visibleItems.length === 0 && (
                      <div className="mt-2 rounded-xl border border-dashed border-line px-4 py-8 text-center">
                        {q ? (
                          <>
                            <Search size={22} className="mx-auto mb-2 text-text-dark/60" />
                            <p className="text-[0.8rem] text-text-dark">
                              {t(`Không tìm thấy "${query.trim()}" trong cả két.`, `No match for "${query.trim()}" in the vault.`)}
                            </p>
                            <button
                              onClick={() => setQuery('')}
                              className="mt-2 text-[0.72rem] text-text-dark/70 underline decoration-white/20 underline-offset-4"
                            >
                              {t('Xóa ô tìm', 'Clear search')}
                            </button>
                          </>
                        ) : (
                          <>
                            <Folder size={22} className="mx-auto mb-2 text-text-dark/60" />
                            <p className="text-[0.8rem] text-text-dark">{t('Thư mục đang trống.', 'This folder is empty.')}</p>
                            <p className="mt-1 text-[0.72rem] text-text-dark/60">
                              {t('Tạo thư mục con (ví dụ "Video tháng 11") hoặc tải file lên.', 'Create a subfolder (e.g. "November videos") or upload a file.')}
                            </p>
                          </>
                        )}
                      </div>
                    )}

                    {viewMode === 'list' && (
                    <div className="mt-2 space-y-1.5">
                      {/* folders first */}
                      {visibleFolders.map((f) => renderFolderRow(f))}

                      {/* items */}
                      {visibleItems.map((d) => {
                        const open = expandedId === d.id;
                        return (
                          <div
                            key={d.id}
                            data-row="item"
                            data-open={open ? '1' : '0'}
                            className={`row-card px-1 ${open ? 'is-open' : ''} ${
                              selectMode && picked.includes(d.id) ? 'is-picked' : ''
                            }`}
                          >
                            <div className="flex w-full min-w-0 items-center gap-1">
                              {selectMode && (
                                <input
                                  type="checkbox"
                                  checked={picked.includes(d.id)}
                                  onChange={() => pickItems([d.id])}
                                  className="pick-box ml-2"
                                  title={t('Chọn mục này', 'Select this item')}
                                />
                              )}
                              {renderRowHead(d, open)}
                            </div>

                            {open && renderPeek(d)}
                          </div>
                        );
                      })}

                    </div>
                    )}

                    {/* dạng lưới: icon nhỏ + tên dưới, gọn như Windows Explorer — không khung/nền để đỡ chiếm chỗ */}
                    {viewMode === 'grid' && (
                      // grid-flow-row-dense: phần xổ chiếm cả hàng ngay dưới ô vừa bấm, các ô sau lấp chỗ trống phía trên
                      <div data-size={tileSize} className="kk-grid mt-2 grid grid-flow-row-dense gap-x-2 gap-y-2.5">
                        {visibleFolders.map((f) => {
                          // chế độ chọn: bấm vào ô là chọn / bỏ chọn cả thư mục (như ô tích ở dạng danh sách)
                          const ids = selectMode ? idsOfFolder(f.id) : [];
                          const inner = ids.length - 1;
                          const all = selectMode && ids.every((id) => picked.includes(id));
                          const some = selectMode && !all && ids.some((id) => picked.includes(id));
                          const open = !selectMode && expandedId === f.id;
                          return (
                            <Fragment key={f.id}>
                              <div className={`grid-tile ${all || some ? 'is-picked' : ''} ${open ? 'is-open' : ''}`}>
                                <button
                                  onClick={() => {
                                    if (selectMode) {
                                      pickItems(ids);
                                      return;
                                    }
                                    guardLeave(() => {
                                      setCurrentFolder(f.id);
                                      setQuery('');
                                      setError('');
                                    });
                                  }}
                                  className="flex w-full flex-col items-stretch gap-1 text-left"
                                  title={whenTip(f.name, f.createdAt, f.updatedAt)}
                                >
                                  <div className="kk-sq folder-badge grid place-items-center">
                                    <svg aria-hidden="true" className="kk-folder-ico" viewBox="0 0 24 24">
                                      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="#7DBF4A" />
                                      <path d="M3 10.2a1.6 1.6 0 0 1 1.6-1.6h14.8a1.6 1.6 0 0 1 1.6 1.6V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="#C4F08A" />
                                    </svg>
                                  </div>
                                  <div className={`kk-folder-name mt-1 w-full truncate ${tileText} font-semibold leading-tight`}>
                                    {f.name}
                                  </div>
                                  {q && (
                                    <div className="w-full truncate text-[0.56rem] leading-none text-text-dark/60">
                                      {folderPaths.get(f.id) ?? t('Két', 'Vault')}
                                    </div>
                                  )}
                                  <div className="text-[0.62rem] leading-none text-text-dark/80">
                                    {t(`${countIn(f.id)} mục`, `${countIn(f.id)} item(s)`)}
                                  </div>
                                </button>
                                {selectMode ? (
                                  <input
                                    type="checkbox"
                                    checked={all}
                                    ref={(el) => {
                                      if (el) el.indeterminate = some;
                                    }}
                                    onChange={() => pickItems(ids)}
                                    className="pick-box grid-tile-box"
                                    title={
                                      inner
                                        ? t(`Chọn cả thư mục này (${inner} mục bên trong)`, `Select this whole folder (${inner} items inside)`)
                                        : t('Chọn thư mục này', 'Select this folder')
                                    }
                                  />
                                ) : (
                                  // như 2 nút bút chì / chuyển ở dạng danh sách: bấm để xổ hàng thư mục bên dưới
                                  <button
                                    onClick={() => setExpandedId(open ? null : f.id)}
                                    aria-expanded={open}
                                    className="grid-tile-more"
                                    title={t('Đổi tên, chuyển thư mục', 'Rename, move folder')}
                                    aria-label={t('Đổi tên, chuyển thư mục', 'Rename, move folder')}
                                  >
                                    <MoreHorizontal size={13} />
                                  </button>
                                )}
                              </div>
                              {open && <div className="col-span-full">{renderFolderRow(f)}</div>}
                            </Fragment>
                          );
                        })}
                        {visibleItems.map((d) => {
                          const fm = parseFileMeta(d.type, d.bodyText);
                          const isPicked = selectMode && picked.includes(d.id);
                          const open = expandedId === d.id;
                          return (
                            <Fragment key={d.id}>
                              <div className={`grid-tile ${isPicked ? 'is-picked' : ''} ${open ? 'is-open' : ''}`}>
                                <button
                                  onClick={() => toggleExpand(d, open)}
                                  aria-expanded={open}
                                  className="flex w-full flex-col items-stretch gap-1 text-left"
                                  title={whenTip(d.titleText, d.createdAt, d.updatedAt)}
                                >
                                  <div className="kk-sq grid place-items-center overflow-hidden" data-kind={d.type}>
                                    {d.type === 'file' && d.thumb ? (
                                      <Thumb item={d} mime={fm.mime} fill />
                                    ) : (
                                      <span className="kk-sq-label">
                                        {d.type === 'file'
                                          ? kindLabel(d.titleText, fm.mime)
                                          : d.type === 'credential'
                                            ? t('TÀI KHOẢN', 'ACCOUNT')
                                            : t('GHI CHÚ', 'NOTE')}
                                      </span>
                                    )}
                                  </div>
                                  <div className={`mt-1 w-full truncate ${tileText} font-medium leading-tight text-text-light`}>
                                    {d.titleText}
                                  </div>
                                  {q && (
                                    <div className="w-full truncate text-[0.56rem] leading-none text-text-dark/60">{pathOfItem(d)}</div>
                                  )}
                                  <div className="truncate text-[0.62rem] leading-none text-text-dark/80">
                                    {d.type === 'file'
                                      ? V.formatBytes(fm.size)
                                      : d.type === 'credential'
                                        ? t('Tài khoản', 'Account')
                                        : t('Ghi chú', 'Note')}
                                    {d.createdAt > 0 && <> · {tileWhen(d.createdAt)}</>}
                                  </div>
                                </button>
                                {selectMode && (
                                  <input
                                    type="checkbox"
                                    checked={isPicked}
                                    onChange={() => pickItems([d.id])}
                                    className="pick-box grid-tile-box"
                                    title={t('Chọn mục này', 'Select this item')}
                                  />
                                )}
                              </div>
                              {/* xổ tại chỗ y như dạng danh sách: hàng đầu mục (bấm để thu gọn) + phần xem nhanh */}
                              {open && (
                                <div data-row="item" data-open="1" className="row-card is-open col-span-full px-1">
                                  <div className="flex w-full min-w-0 items-center gap-1">{renderRowHead(d, true)}</div>
                                  {renderPeek(d)}
                                </div>
                              )}
                            </Fragment>
                          );
                        })}
                      </div>
                    )}

                    {/* new folder inline */}
                    {showNewFolder && (
                      <div className="mt-3 rounded-xl border border-primary/25 bg-primary/[0.04] p-3">
                        <input
                          className={inputCls}
                          value={folderName}
                          autoFocus
                          onChange={(e) => setFolderName(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && doCreateFolder()}
                          placeholder={t('Ví dụ: Video tháng 11', 'E.g.: November videos')}
                        />
                        <div className="mt-2 flex gap-2">
                          <button
                            className="flex-1 rounded-lg bg-primary-main py-2 text-[0.8rem] font-semibold text-[#04120c]"
                            onClick={doCreateFolder}
                          >
                            {t('Tạo', 'Create')}
                          </button>
                          <button
                            className="rounded-lg border border-line px-3 py-2 text-[0.8rem] text-text-dark"
                            onClick={() => {
                              setShowNewFolder(false);
                              setFolderName('');
                            }}
                          >
                            {t('Hủy', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    {error && (
                      <p className="mt-3 rounded-lg border border-danger/25 bg-danger/[0.06] px-3 py-2 text-[0.74rem] text-danger">
                        {error}
                      </p>
                    )}

                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={onPickFiles}
                    />
                    <input
                      ref={(el) => {
                        folderInput.current = el;
                        // React chưa có kiểu cho thuộc tính này — gắn tay
                        el?.setAttribute('webkitdirectory', '');
                      }}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={onPickFolder}
                    />
                    <input
                      ref={csvInput}
                      type="file"
                      accept=".csv,text/csv,text/comma-separated-values,text/plain"
                      className="hidden"
                      onChange={(e) => void onPickCsv(e)}
                    />

                    {/* ô soạn ghi chú — mở ra từ nút "Ghi chú" cạnh nút Tải file lên */}
                    {noteOpen && !selectMode && (
                      <div
                        id="note-composer"
                        className="mt-2 rounded-xl border border-line bg-well-soft p-3"
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[0.72rem] uppercase tracking-[0.12em] text-text-dark">
                            {addType === 'credential' ? <KeyRound size={12} /> : <FileText size={12} />}{' '}
                            {addType === 'credential' ? t('Tài khoản mới', 'New account') : t('Ghi chú mới', 'New note')}
                          </span>
                          <button
                            onClick={() => {
                              setNoteOpen(false);
                              setNoteDraft('');
                              setNoteTitle('');
                              setFUser('');
                              setFPass('');
                              setFTotp('');
                              setFGenOpen(false);
                            }}
                            className="grid h-6 w-6 place-items-center rounded-md text-text-dark/60 transition hover:bg-chip-strong hover:text-text-light"
                            title={t('Đóng ô soạn', 'Close the editor')}
                          >
                            <X size={12} />
                          </button>
                        </div>
                        <div className="mb-2 grid grid-cols-2 gap-1 rounded-lg border border-line bg-well p-1">
                          {(['note', 'credential'] as const).map((ty) => (
                            <button
                              key={ty}
                              onClick={() => {
                                setAddType(ty);
                                setError('');
                              }}
                              className={`rounded-md py-1.5 text-[0.74rem] transition ${
                                addType === ty ? 'bg-chip-strong text-text-light' : 'text-text-dark'
                              }`}
                            >
                              {ty === 'note' ? t('Ghi chú', 'Note') : t('Tài khoản / mật khẩu', 'Account / password')}
                            </button>
                          ))}
                        </div>
                        <input
                          key={addType}
                          autoFocus={addType === 'credential'}
                          className={`${inputCls} mb-2`}
                          value={noteTitle}
                          onChange={(e) => setNoteTitle(e.target.value)}
                          placeholder={
                            addType === 'credential'
                              ? t('Tiêu đề (ví dụ: Facebook)', 'Title (e.g. Facebook)')
                              : t('Tiêu đề (không bắt buộc)', 'Title (optional)')
                          }
                        />
                        {addType === 'credential' && (
                          <>
                            <input
                              className={`${inputCls} mb-2`}
                              value={fUser}
                              onChange={(e) => setFUser(e.target.value)}
                              placeholder={t('Tên đăng nhập — email / số điện thoại', 'Username — email / phone number')}
                            />
                            {/* che mật khẩu khi gõ (người bên cạnh, quay màn hình); bấm mắt để xem lại */}
                            <div className="relative mb-2">
                              <input
                                type={showFPass ? 'text' : 'password'}
                                className={`${inputCls} pr-20`}
                                value={fPass}
                                onChange={(e) => setFPass(e.target.value)}
                                placeholder={t('Mật khẩu (không bắt buộc)', 'Password (optional)')}
                                autoComplete="off"
                                data-lpignore="true"
                                data-1p-ignore
                              />
                              <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
                                <PassGenButton open={fGenOpen} onClick={() => setFGenOpen((v) => !v)} t={t} />
                                <button
                                  type="button"
                                  onClick={() => setShowFPass((v) => !v)}
                                  className="grid h-8 w-8 place-items-center rounded-lg text-text-dark/70 transition hover:text-text-light"
                                  aria-label={showFPass ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}
                                  title={showFPass ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}
                                >
                                  {showFPass ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                              </div>
                            </div>
                            {fGenOpen && (
                              <div className="mb-2">
                                <PassGenPanel
                                  t={t}
                                  onCopy={(pw) => void copySecret(pw, t('Đã copy mật khẩu.', 'Password copied.'))}
                                  onUse={(pw) => {
                                    setFPass(pw);
                                    setShowFPass(true);
                                    setFGenOpen(false);
                                  }}
                                />
                              </div>
                            )}
                            <div className="mb-2">
                              <TotpInput value={fTotp} onChange={setFTotp} t={t} className={inputCls} />
                            </div>
                          </>
                        )}
                        <textarea
                          autoFocus={addType !== 'credential'}
                          className={`${inputCls} typing-grow h-24 resize-none`}
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder={
                            addType === 'credential'
                              ? t('Ghi chú thêm (không bắt buộc) — mã hóa trước khi lưu…', 'Extra note (optional) — encrypted before saving…')
                              : t('Đánh hoặc dán nội dung — thông tin khách, mã đơn…', 'Type or paste content — customer info, order code…')
                          }
                        />
                        <button
                          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/[0.12] px-3 py-2.5 text-[0.82rem] font-semibold text-primary-light transition hover:bg-primary/[0.2]"
                          onClick={addComposerToQueue}
                        >
                          <Plus size={15} />{' '}
                          {addType === 'credential'
                            ? t('Thêm tài khoản vào hàng chờ', 'Add account to the queue')
                            : t('Thêm ghi chú vào hàng chờ', 'Add note to the queue')}
                        </button>
                      </div>
                    )}

                    {/* hàng chờ: chỉ hiện khi có thứ chưa gửi */}
                    {(pending.length > 0 || busy) && (
                    <div
                      id="send-box"
                      className={`mt-3 rounded-xl border p-3 ${
                        pending.length > 0
                          ? 'border-accent/45 bg-accent/[0.06]'
                          : 'border-line bg-chip-faint'
                      }`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 text-[0.72rem] uppercase tracking-[0.12em] text-text-dark">
                          <Upload size={12} className="shrink-0" />
                          <span className="truncate">{t('Hàng chờ gửi', 'Upload queue')}</span>
                        </span>
                        {pending.length > 0 && (
                          <span className="shrink-0 whitespace-nowrap rounded-full bg-accent/15 px-2 py-0.5 text-[0.66rem] font-medium text-accent-light">
                            {t(`${pending.length} mục chưa gửi`, `${pending.length} not sent`)}
                          </span>
                        )}
                      </div>

                      {pending.length > 0 ? (
                        <>
                          <div className="mb-1 flex items-center justify-between text-[0.7rem] text-text-dark">
                            <span className="text-text-light">
                              {pending.filter((p) => p.kind === 'file').length} file ·{' '}
                              {pending.filter((p) => p.kind === 'note').length} {t('ghi chú', 'note(s)')}
                              {pending.some((p) => p.kind === 'cred') && (
                                <>
                                  {' '}
                                  · {pending.filter((p) => p.kind === 'cred').length} {t('tài khoản', 'account(s)')}
                                </>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="mono">{V.formatBytes(pendingBytes)}</span>
                              <button
                                onClick={() => setPending([])}
                                disabled={!!busy}
                                className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-danger/80 transition hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                                title={t('Bỏ hết khỏi hàng chờ', 'Remove everything from the queue')}
                              >
                                <Trash2 size={11} /> {t('Xóa tất cả', 'Clear all')}
                              </button>
                            </span>
                          </div>
                          <div className="max-h-44 space-y-1 overflow-y-auto">
                            {pendingRows(pending).map((row) =>
                              row.kind === 'dir' ? (
                                <div
                                  key={`dir-${row.name}`}
                                  className="flex items-center gap-2 rounded-lg border border-line bg-well px-2 py-1.5"
                                >
                                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-chip text-primary-light">
                                    <Folder size={12} />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-[0.78rem] text-text-light">{row.name}</div>
                                    <div className="mono truncate text-[0.66rem] text-text-dark">
                                      {t('thư mục', 'folder')} · {row.files} file · {V.formatBytes(row.bytes)}
                                    </div>
                                  </div>
                                  <button
                                    onClick={() => removePending(row.keys)}
                                    className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-text-dark/60 transition hover:bg-danger/10 hover:text-danger"
                                    title={t('Bỏ cả thư mục khỏi hàng chờ', 'Remove the whole folder from the queue')}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              ) : (
                                pendingItemRow(row.p)
                              )
                            )}
                          </div>
                        </>
                      ) : (
                        null
                      )}

                      <button
                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary-main px-3 py-2.5 text-[0.84rem] font-semibold text-[#04120c] transition hover:brightness-110 disabled:opacity-50"
                        disabled={!!busy || pending.length === 0}
                        onClick={doSendAll}
                      >
                        {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                        {busy || sendLabel}
                      </button>

                      {!!busy && (
                        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-chip-strong">
                          <div
                            className="h-full bg-primary-main transition-all"
                            style={{ width: `${uploadPct}%` }}
                          />
                        </div>
                      )}

                      {unsentCount > 0 && (
                        <p className="mt-1 text-[0.66rem] leading-relaxed text-accent-light/80">
                          {pending.length > 0 && (
                            <>{t(`Đã lưu nháp ${pending.length} mục xuống máy — đóng tab mở lại vẫn còn. `, `${pending.length} items saved as a local draft — still here after closing the tab. `)}</>
                          )}
                          {hasTextDraft && <>{t('Chữ đang gõ dở thì chưa lưu.', 'Unfinished typed text is not saved yet.')}</>}
                        </p>
                      )}
                    </div>
                    )}

                    {/* nút + nổi như bản mô phỏng: mở bảng "Thêm vào két" (Tải file lên · Ghi chú · Tài khoản · Thư mục mới) */}
                    {!selectMode && !noteOpen && !showNewFolder && (
                      <div className="hide-typing pointer-events-none sticky bottom-4 z-10 mt-auto flex justify-end pt-4">
                        <button
                          onClick={() => {
                            setAddSheet(true);
                            setError('');
                          }}
                          className="kk-fab pointer-events-auto"
                          title={t('Thêm vào két', 'Add to vault')}
                          aria-label={t('Thêm vào két', 'Add to vault')}
                        >
                          <Plus size={24} strokeWidth={2} />
                        </button>
                      </div>
                    )}
                    {zoomImg && <ImageZoom src={zoomImg.src} alt={zoomImg.alt} closeLabel={t('Đóng ảnh', 'Close image')} onClose={closeZoom} />}
                    {pendingSaves.some((p) => !p.saved) && !(saveDir && saveDirReady) && (
                      <div className="fixed inset-0 z-50 flex items-end justify-center">
                        <button
                          onClick={() => setPendingSaves([])}
                          aria-label={t('Đóng', 'Close')}
                          className="absolute inset-0 bg-[color:var(--c-scrim)]"
                        />
                        <div className="kk-sheet relative m-2.5 w-full max-w-md rounded-[1.75rem] px-4 pb-3.5 pt-2.5">
                          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-chip-strong" />
                          <h2 className="mx-1 mb-1 mt-3.5 font-title text-[1.3rem] font-semibold text-text-light">
                            {t('Lưu vào máy', 'Save to your computer')}
                          </h2>
                          {mobileTg ? (
                            <>
                              <p className="mx-1 mb-3 text-[0.78rem] leading-snug text-text-dark">
                                {t(
                                  `Đã giải mã ${pendingSaves.filter((p) => !p.saved).length} file trên máy bạn.`,
                                  `Decrypted ${pendingSaves.filter((p) => !p.saved).length} file(s) on your device.`
                                )}
                              </p>
                              {canShareFiles && (
                                <button
                                  onClick={() => void shareFiles()}
                                  disabled={!!busy}
                                  className="kk-pill-btn kk-sel-export mb-2 h-auto w-full justify-center py-3 text-[0.9rem]"
                                >
                                  <Download size={17} /> {t('Lưu / Chia sẻ…', 'Save / Share…')}
                                </button>
                              )}
                              <button
                                onClick={() => void handoffToBrowser()}
                                disabled={!!busy}
                                className={`kk-pill-btn h-auto w-full justify-center py-3 text-[0.9rem] ${canShareFiles ? '' : 'kk-sel-export'}`}
                              >
                                <ExternalLink size={17} /> {isIos ? t('Mở Safari để tải', 'Open Safari to download') : t('Mở Chrome để tải', 'Open Chrome to download')}
                              </button>
                              <p className="mx-1 mt-2 text-[0.7rem] leading-snug text-text-dark">
                                {busy ||
                                  t(
                                    'Trình duyệt nhận bản mã hóa bằng khóa dùng một lần và giải mã ngay trên điện thoại. Server không đọc được, bản đó tự xóa sau 10 phút.',
                                    'The browser receives a copy encrypted with a one-time key and decrypts it on your phone. The server cannot read it; it is deleted after 10 minutes.'
                                  )}
                              </p>
                            </>
                          ) : canSaveToFolder && saveDir ? (
                            <>
                              <p className="mx-1 mb-3 text-[0.78rem] leading-snug text-text-dark">
                                {t('Đã giải mã trên máy bạn.', 'Decrypted on your device.')}
                              </p>
                              <button
                                onClick={() => void allowSaveDir()}
                                className="kk-pill-btn kk-sel-export h-auto w-full justify-center py-3 text-[0.9rem]"
                              >
                                <Download size={17} />
                                {t(`Lưu vào "${saveDir.name}"`, `Save to "${saveDir.name}"`)}
                              </button>
                              <button onClick={() => void pickSaveDir()} className="mx-auto mt-2 block text-[0.74rem] text-text-dark underline underline-offset-2 hover:text-text-light">
                                {t('Đổi thư mục lưu…', 'Change save folder…')}
                              </button>
                            </>
                          ) : canSaveToFolder ? (
                            <>
                              <p className="mx-1 mb-3 text-[0.78rem] leading-snug text-text-dark">
                                {t(
                                  'Đã giải mã trên máy bạn. Chọn thư mục lưu MỘT lần — các lần sau bấm tải là lưu luôn vào đó.',
                                  'Decrypted on your device. Pick a save folder ONCE — after that, downloads go straight into it.'
                                )}
                              </p>
                              <p className="mx-1 mb-3 rounded-xl border border-line bg-well px-3 py-2 text-[0.74rem] leading-snug text-text-main">
                                {t(
                                  'Hộp chọn mở ở Downloads: bấm "New folder" (Thư mục mới), đặt tên ví dụ "KetKin" rồi bấm "Select folder". Windows không cho chọn thẳng Downloads hay Desktop.',
                                  "The picker opens in Downloads: click 'New folder', name it e.g. 'KetKin', then 'Select folder'. Downloads or Desktop itself can't be chosen."
                                )}
                              </p>
                              <button
                                onClick={() => void pickSaveDir()}
                                className="kk-pill-btn kk-sel-export h-auto w-full justify-center py-3 text-[0.9rem]"
                              >
                                <FolderOpen size={17} />
                                {t('Chọn thư mục lưu…', 'Choose save folder…')}
                              </button>
                            </>
                          ) : (
                            <>
                              <p className="mx-1 mb-3 text-[0.78rem] leading-snug text-text-dark">
                                {t(
                                  'Đã giải mã trên máy bạn. Bấm "Lưu…" để chọn thư mục lưu file.',
                                  'Decrypted on your device. Press "Save…" to choose where to put the file.'
                                )}
                              </p>
                              <div className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
                                {pendingSaves.map((p) => (
                                  <div key={p.id} className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-[0.8rem] font-medium text-text-light">{p.name}</div>
                                      <div className="text-[0.68rem] text-text-dark">{V.formatBytes(p.blob.size)}</div>
                                    </div>
                                    {p.saved ? (
                                      <span className="flex items-center gap-1 text-[0.76rem] text-text-dark">
                                        <Check size={14} /> {t('Đã lưu', 'Saved')}
                                      </span>
                                    ) : (
                                      <button onClick={() => void saveWithPicker(p.id)} className="kk-pill-btn kk-sel-export shrink-0">
                                        <Download size={15} /> {t('Lưu…', 'Save…')}
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </>
                          )}
                          <button onClick={() => setPendingSaves([])} className="kk-pill-btn mt-3 w-full justify-center">
                            {canSaveToFolder ? t('Hủy', 'Cancel') : t('Xong', 'Done')}
                          </button>
                        </div>
                      </div>
                    )}
                    {/* "Gửi tự hủy": soạn → chọn thời hạn → tạo link → chép / gửi qua Telegram */}
                    {share && (
                      <div className="fixed inset-0 z-50 flex items-end justify-center">
                        <button onClick={closeShare} aria-label={t('Đóng', 'Close')} className="absolute inset-0 bg-[color:var(--c-scrim)]" />
                        <div className="kk-sheet relative m-2.5 max-h-[92vh] w-full max-w-md overflow-y-auto rounded-[1.75rem] px-4 pb-3.5 pt-2.5">
                          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-chip-strong" />
                          <h2 className="mx-1 mb-1 mt-3.5 flex items-center gap-2 font-title text-[1.3rem] font-semibold text-text-light">
                            <Flame size={20} className="text-danger" />
                            {share.link ? t('Link đã sẵn sàng', 'Your link is ready') : t('Gửi tự hủy', 'Self-destruct send')}
                          </h2>
                          {!share.link ? (
                            <>
                              <p className="mx-1 mb-3 text-[0.78rem] leading-snug text-text-dark">
                                {t(
                                  'Người nhận mở được MỘT lần, mở xong là xóa. Mã hóa ngay trên máy bạn — server không đọc được.',
                                  'The recipient can open it ONCE, then it is deleted. Encrypted on your device — the server cannot read it.'
                                )}
                              </p>
                              {share.ids.length > 0 && (
                                <div className="mb-2.5 rounded-xl border border-line bg-well px-3 py-2 text-[0.78rem] text-text-main">
                                  <div className="mb-0.5 text-[0.7rem] text-text-dark">{t(`Gửi kèm ${share.ids.length} mục`, `Sending ${share.ids.length} item(s)`)}</div>
                                  <div className="truncate">
                                    {decoded
                                      .filter((d) => share.ids.includes(d.id))
                                      .map((d) => d.titleText)
                                      .join(', ')}
                                  </div>
                                </div>
                              )}
                              <textarea
                                value={shareMsg}
                                onChange={(e) => setShareMsg(e.target.value.slice(0, 20000))}
                                placeholder={
                                  share.ids.length
                                    ? t('Lời nhắn kèm (không bắt buộc)', 'Add a message (optional)')
                                    : t('Viết nội dung cần gửi — mật khẩu, mã, địa chỉ…', 'Write what you want to send — a password, a code, an address…')
                                }
                                className={`${inputCls} mb-2.5 ${share.ids.length ? 'h-20' : 'h-32'} resize-none`}
                              />
                              <div className="mx-1 mb-1 text-[0.72rem] text-text-dark">{t('Tự hủy nếu chưa ai mở sau', 'Self-destructs if unopened after')}</div>
                              <div className="mb-3 grid grid-cols-3 gap-1.5">
                                {([[3600, '1 giờ', '1 hour'], [86400, '1 ngày', '1 day'], [604800, '7 ngày', '7 days']] as const).map(([sec, vi, en]) => (
                                  <button
                                    key={sec}
                                    onClick={() => setShareTtl(sec)}
                                    className={`h-9 rounded-xl border text-[0.8rem] transition ${
                                      shareTtl === sec
                                        ? 'border-[color:var(--c-danger-line)] bg-[color:var(--c-danger-tint)] font-semibold text-danger'
                                        : 'border-line text-text-main hover:text-text-light'
                                    }`}
                                  >
                                    {t(vi, en)}
                                  </button>
                                ))}
                              </div>
                              {error && <p className="mb-2 text-[0.78rem] text-danger">{error}</p>}
                              <button
                                onClick={() => void createShare()}
                                disabled={!!busy || (!shareMsg.trim() && !share.ids.length)}
                                className="kk-pill-btn kk-sel-export h-auto w-full justify-center py-3 text-[0.92rem] disabled:opacity-50"
                              >
                                {busy ? <Loader2 size={17} className="animate-spin" /> : <Flame size={17} />}{' '}
                                {busy || t('Tạo link tự hủy', 'Create self-destruct link')}
                              </button>
                            </>
                          ) : (
                            <>
                              <p className="mx-1 mb-3 text-[0.78rem] leading-snug text-text-dark">
                                {t(
                                  `Gửi link này cho đúng người. Mở được 1 lần; tự hủy sau ${shareTtl === 3600 ? '1 giờ' : shareTtl === 86400 ? '1 ngày' : '7 ngày'} nếu chưa ai mở. Ai có link đều mở được — đừng đăng công khai.`,
                                  `Send this link to the right person only. It opens once; it self-destructs after ${shareTtl === 3600 ? '1 hour' : shareTtl === 86400 ? '1 day' : '7 days'} if unopened. Anyone with the link can open it — don't post it publicly.`
                                )}
                              </p>
                              <div className="mono mb-2.5 select-all break-all rounded-xl border border-line bg-well px-3 py-2 text-[0.72rem] text-text-main">{share.link}</div>
                              <div className="grid grid-cols-2 gap-2">
                                <button onClick={() => void copyShareLink()} className="kk-pill-btn h-auto justify-center py-3 text-[0.86rem]">
                                  <Copy size={16} /> {t('Chép link', 'Copy link')}
                                </button>
                                <button
                                  onClick={() => tg.shareUrl(share.link, t('🔥 Tin nhắn tự hủy — chỉ mở được 1 lần', '🔥 Self-destructing message — opens once'))}
                                  className="kk-pill-btn kk-sel-export h-auto justify-center py-3 text-[0.86rem]"
                                >
                                  <Send size={16} /> {t('Gửi qua Telegram', 'Send via Telegram')}
                                </button>
                              </div>
                            </>
                          )}
                          <button onClick={closeShare} className="mt-2 h-11 w-full rounded-xl text-[0.86rem] text-text-dark transition hover:text-text-light">
                            {share.link ? t('Xong', 'Done') : t('Hủy', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    {authOpen && (
                      <AuthenticatorSheet
                        entries={authEntries}
                        t={t}
                        inputClass={inputCls}
                        folderLabel={currentFolder ? t('thư mục đang mở', 'the open folder') : t('két', 'the vault')}
                        onCopy={(c) => void copySecret(c, t('Đã copy mã 2 lớp.', '2FA code copied.'))}
                        onCopyText={(s) => void copySecret(s, t('Đã copy link (chứa khóa — đừng gửi cho ai).', 'Link copied (it holds the key — never send it).'))}
                        onOpen={(id) => {
                          setAuthOpen(false);
                          revealItem(id);
                        }}
                        onClose={() => setAuthOpen(false)}
                        onSave={saveAuthAccounts}
                      />
                    )}

                    {csvPreview && (
                      <div className="fixed inset-0 z-50 flex items-end justify-center" data-panel="csv-import">
                        <button
                          onClick={() => setCsvPreview(null)}
                          aria-label={t('Đóng', 'Close')}
                          className="absolute inset-0 bg-[color:var(--c-scrim)]"
                        />
                        <div className="kk-sheet relative m-2.5 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-[1.75rem] px-4 pb-3.5 pt-2.5">
                          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-chip-strong" />
                          <h2 className="mx-1 mb-1 mt-3.5 font-title text-[1.2rem] font-semibold text-text-light">
                            {t('Nhập mật khẩu', 'Import passwords')}
                          </h2>
                          <p className="mx-1 mb-3 truncate text-[0.72rem] text-text-dark">
                            {csvPreview.fileName} · {csvPreview.source === 'CSV' ? t('CSV', 'CSV') : csvPreview.source}
                          </p>
                          <div className="mb-2 rounded-xl border border-line bg-well px-3 py-2.5 text-[0.8rem] leading-relaxed text-text-light">
                            <div className="font-semibold">
                              {t(`${csvPreview.fresh.length} tài khoản mới`, `${csvPreview.fresh.length} new account(s)`)}
                            </div>
                            {(csvPreview.dupInVault > 0 || csvPreview.duplicatesInFile > 0 || csvPreview.skipped > 0) && (
                              <div className="text-[0.72rem] text-text-dark">
                                {[
                                  csvPreview.dupInVault > 0 && t(`${csvPreview.dupInVault} đã có trong két`, `${csvPreview.dupInVault} already in the vault`),
                                  csvPreview.duplicatesInFile > 0 && t(`${csvPreview.duplicatesInFile} trùng trong file`, `${csvPreview.duplicatesInFile} duplicated in the file`),
                                  csvPreview.skipped > 0 && t(`${csvPreview.skipped} dòng bỏ qua (không phải tài khoản)`, `${csvPreview.skipped} row(s) skipped (not logins)`),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>
                          {csvPreview.fresh.length > 0 && (
                            <div className="mb-2 max-h-40 space-y-1 overflow-y-auto">
                              {csvPreview.fresh.slice(0, 50).map((c, i) => (
                                <div key={i} className="flex items-center gap-2 rounded-lg border border-line bg-well px-2 py-1.5">
                                  <KeyRound size={12} className="shrink-0 text-text-dark" />
                                  <span className="min-w-0 flex-1 truncate text-[0.76rem] text-text-light">{c.title}</span>
                                  <span className="mono max-w-[45%] truncate text-[0.66rem] text-text-dark">{c.user}</span>
                                  {c.totp && <ShieldCheck size={12} className="shrink-0 text-primary-light" aria-label={t('có mã 2 lớp', 'has 2FA')} />}
                                </div>
                              ))}
                              {csvPreview.fresh.length > 50 && (
                                <div className="px-2 text-[0.7rem] text-text-dark">
                                  {t(`… và ${csvPreview.fresh.length - 50} mục nữa`, `… and ${csvPreview.fresh.length - 50} more`)}
                                </div>
                              )}
                            </div>
                          )}
                          <p className="mb-1 text-[0.68rem] leading-snug text-text-dark">
                            {t(
                              `File được đọc ngay trên máy này, không gửi đi đâu. Tài khoản vào hàng chờ, bấm "Gửi" mới mã hóa & lưu vào ${currentFolder ? 'thư mục đang mở' : 'két'}.`,
                              `The file is read on this device and never uploaded. Accounts go to the queue; tap "Send" to encrypt & save them into ${currentFolder ? 'the open folder' : 'the vault'}.`
                            )}
                          </p>
                          <p className="mb-3 flex items-start gap-1.5 text-[0.68rem] leading-snug text-danger">
                            <AlertTriangle size={12} className="mt-px shrink-0" />
                            {t(
                              'File CSV chứa mật khẩu ở dạng chữ thường, ai mở cũng đọc được — nhập xong hãy xóa file (cả trong Thùng rác / Tải xuống).',
                              'The CSV file holds passwords in plain text that anyone can read — delete it after importing (also from Trash / Downloads).'
                            )}
                          </p>
                          <button
                            onClick={addCsvToQueue}
                            disabled={csvPreview.fresh.length === 0}
                            className="kk-sheet-btn is-primary w-full disabled:opacity-50"
                          >
                            <Import size={18} />{' '}
                            {csvPreview.fresh.length
                              ? t(`Đưa ${csvPreview.fresh.length} tài khoản vào hàng chờ`, `Add ${csvPreview.fresh.length} account(s) to the queue`)
                              : t('Không có tài khoản mới', 'No new accounts')}
                          </button>
                          <button
                            onClick={() => setCsvPreview(null)}
                            className="mt-2 h-11 w-full rounded-xl text-[0.86rem] text-text-dark transition hover:text-text-light"
                          >
                            {t('Hủy', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    {addSheet && (
                      <div className="fixed inset-0 z-50 flex items-end justify-center">
                        <button
                          onClick={() => setAddSheet(false)}
                          aria-label={t('Đóng bảng thêm', 'Close')}
                          className="absolute inset-0 bg-[color:var(--c-scrim)]"
                        />
                        <div className="kk-sheet relative m-2.5 w-full max-w-md rounded-[1.75rem] px-4 pb-3.5 pt-2.5">
                          <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-chip-strong" />
                          <h2 className="mx-1 mb-3 mt-3.5 font-title text-[1.3rem] font-semibold text-text-light">
                            {t('Thêm vào két', 'Add to vault')}
                          </h2>
                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              onClick={() => {
                                setAddSheet(false);
                                fileInput.current?.click();
                              }}
                              className="kk-sheet-btn is-primary"
                            >
                              <Upload size={18} /> {t('Tải file lên', 'Upload file')}
                            </button>
                            <button
                              onClick={() => {
                                setAddSheet(false);
                                setAddType('note');
                                setNoteOpen(true);
                                setError('');
                                setTimeout(() => document.getElementById('note-composer')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
                              }}
                              className="kk-sheet-btn"
                            >
                              <FileText size={18} /> {t('Ghi chú', 'Note')}
                            </button>
                            <button
                              onClick={() => {
                                setAddSheet(false);
                                setAddType('credential');
                                setNoteOpen(true);
                                setError('');
                                setTimeout(() => document.getElementById('note-composer')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
                              }}
                              className="kk-sheet-btn"
                            >
                              <KeyRound size={18} /> {t('Tài khoản', 'Account')}
                            </button>
                            <button
                              onClick={() => {
                                setAddSheet(false);
                                setShowNewFolder(true);
                                setError('');
                              }}
                              className="kk-sheet-btn"
                            >
                              <FolderPlus size={18} /> {t('Thư mục mới', 'New folder')}
                            </button>
                          </div>
                          {folderPickOk && (
                            <button
                              onClick={() => {
                                setAddSheet(false);
                                folderInput.current?.click();
                              }}
                              className="kk-sheet-btn mt-2.5 w-full"
                            >
                              <FolderUp size={18} /> {t('Tải cả thư mục', 'Upload a whole folder')}
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setAddSheet(false);
                              openShare([]);
                            }}
                            className="kk-sheet-btn mt-2.5 w-full"
                          >
                            <Flame size={18} className="text-danger" /> {t('Tin nhắn tự hủy', 'Self-destructing message')}
                          </button>
                          <button
                            onClick={() => {
                              setAddSheet(false);
                              csvInput.current?.click();
                            }}
                            className="kk-sheet-btn mt-2.5 w-full"
                          >
                            <Import size={18} /> {t('Nhập mật khẩu từ trình duyệt (CSV)', 'Import passwords from a browser (CSV)')}
                          </button>
                          <button
                            onClick={() => setAddSheet(false)}
                            className="mt-2 h-11 w-full rounded-xl text-[0.86rem] text-text-dark transition hover:text-text-light"
                          >
                            {t('Đóng', 'Close')}
                          </button>
                        </div>
                      </div>
                    )}

                  </div>
                )}

                {/* cài đặt: tự khóa + vùng nguy hiểm. "Xóa tài khoản" để ở đây cho xa màn két
                    chính — một lần bấm nhầm là mất sạch dữ liệu trên máy. */}
                {screen === 'settings' && (
                  <div>
                    <section className="mb-5">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                        <KeyRound size={14} /> {t('Mã tài khoản', 'Account code')}
                      </div>
                      {account ? (
                        <>
                          <div
                            className="mono mb-1.5 w-fit select-all rounded-lg border border-line bg-well px-2.5 py-1.5 text-[0.78rem] tracking-wide text-text-light"
                            title={account.accountId}
                          >
                            {account.fingerprint}
                          </div>
                          <p className="text-[0.68rem] leading-snug text-text-dark">
                            {t(
                              'Sinh từ 12 từ của bạn. Server chỉ biết mã này để nhận ra két — không biết bạn là ai trên Telegram. Cùng 12 từ thì máy nào cũng ra đúng mã này.',
                              'Derived from your 12 words. The server only knows this code to recognise the vault — not who you are on Telegram. The same 12 words give the same code on any device.'
                            )}
                          </p>
                        </>
                      ) : (
                        <p className="text-[0.68rem] leading-snug text-text-dark">
                          {t(
                            'Máy này chưa có khóa đăng nhập. Khóa két rồi mở lại bằng 12 từ một lần để tạo.',
                            'This device has no sign-in key yet. Lock the vault and open it once with the 12 words to create it.'
                          )}
                        </p>
                      )}
                    </section>

                    <section className="mb-5">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                        {sync.state === 'off' ? <CloudOff size={14} /> : <Cloud size={14} />} {t('Đồng bộ', 'Sync')}
                      </div>
                      {sync.state === 'off' ? (
                        <p className="text-[0.68rem] leading-snug text-text-dark">
                          {t(
                            'Bản app này chưa nối server: két chỉ nằm trên máy này. Mất máy mà không có bản nào khác thì 12 từ cũng không cứu được dữ liệu.',
                            'This build is not connected to a server: the vault lives only on this device. If the device is lost and no other copy exists, the 12 words cannot bring the data back.'
                          )}
                        </p>
                      ) : (
                        <>
                          <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                            {t(
                              'Két được mã hóa trên máy rồi mới gửi lên. Server chỉ giữ bản mã hóa; máy khác mở bằng 12 từ.',
                              'The vault is encrypted on this device before it is uploaded. The server only keeps the encrypted copy; another device opens it with the 12 words.'
                            )}
                          </p>
                          <div className="rounded-xl border border-line bg-well-soft px-3 py-2 text-[0.72rem]">
                            <div className="flex items-center justify-between gap-3">
                              <span className="shrink-0 text-text-dark">{t('Server', 'Server')}</span>
                              <span className="min-w-0 truncate font-mono text-text-light">{Sync.SYNC_ORIGIN.replace(/^https?:\/\//, '')}</span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-3">
                              <span className="shrink-0 text-text-dark">{t('Trạng thái', 'Status')}</span>
                              <span className={syncOk ? 'text-primary-light' : 'text-danger'}>{syncLabel}</span>
                            </div>
                          </div>
                          {sync.error && <p className="mt-1.5 text-[0.68rem] leading-snug text-danger">{sync.error}</p>}
                          <button
                            onClick={() => void Sync.syncNow()}
                            disabled={sync.state === 'syncing'}
                            className="vault-chip mt-2 disabled:opacity-60"
                          >
                            <RefreshCw size={12} className={sync.state === 'syncing' ? 'animate-spin' : ''} /> {t('Đồng bộ ngay', 'Sync now')}
                          </button>
                        </>
                      )}
                    </section>

                    {sync.state !== 'off' && (
                      <section className="mb-5">
                        <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                          <HardDrive size={14} /> {t('Dung lượng', 'Storage')}
                        </div>
                        <StoragePlan t={t} lang={lang === 'en' ? 'en' : 'vi'} />
                      </section>
                    )}

                    {canSaveToFolder && (
                      <section className="mb-5">
                        <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                          <FolderOpen size={14} /> {t('Thư mục lưu file', 'Save folder')}
                        </div>
                        <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                          {t(
                            'File giải mã / xuất ra được lưu thẳng vào thư mục này trên máy tính.',
                            'Decrypted / exported files are saved straight into this folder on your computer.'
                          )}
                        </p>
                        <div className="flex items-center gap-2">
                          <div className="min-w-0 flex-1 truncate rounded-xl border border-line bg-well px-3 py-2 text-[0.8rem] text-text-light">
                            {saveDir ? saveDir.name : t('Chưa chọn — hỏi ở lần tải đầu tiên', 'Not set — asked on first download')}
                          </div>
                          <button onClick={() => void pickSaveDir()} className="kk-pill-btn shrink-0">
                            {saveDir ? t('Đổi…', 'Change…') : t('Chọn…', 'Choose…')}
                          </button>
                          {saveDir && (
                            <button onClick={() => void resetSaveDir()} className="kk-pill-btn shrink-0" title={t('Quên thư mục này', 'Forget this folder')}>
                              {t('Bỏ', 'Clear')}
                            </button>
                          )}
                        </div>
                      </section>
                    )}

                    <section className="mb-5">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                        <ShieldCheck size={14} /> {t('Kiểm tra mật khẩu bị lộ', 'Leaked password check')}
                      </div>
                      <PwnedVaultCheck creds={credsForCheck} t={t} onOpen={revealItem} />
                    </section>

                    <section className="mb-5">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                        <Lock size={14} /> {t('Mật khẩu máy này', 'This device’s password')}
                      </div>
                      <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                        {deviceHasPw === false
                          ? t(
                              'Máy này chưa có mật khẩu — mỗi lần mở két phải gõ 12 từ. Đặt mật khẩu để lần sau mở nhanh hơn.',
                              'This device has no password yet — every unlock needs the 12 words. Set one to unlock faster next time.'
                            )
                          : t(
                              'Chỉ dùng để mở két trên máy này, không gửi đi đâu. Đổi ở đây không ảnh hưởng máy khác, dữ liệu hay 12 từ.',
                              'Only unlocks the vault on this device and is never sent anywhere. Changing it here does not affect other devices, your data or the 12 words.'
                            )}
                      </p>
                      {!cpOpen ? (
                        <button
                          className="vault-chip disabled:opacity-60"
                          disabled={deviceHasPw === null}
                          onClick={() => {
                            setCpOpen(true);
                            setCpErr('');
                          }}
                        >
                          <KeyRound size={12} /> {deviceHasPw === false ? t('Đặt mật khẩu', 'Set a password') : t('Đổi mật khẩu', 'Change password')}
                        </button>
                      ) : (
                        <div className="rounded-xl border border-line bg-well-soft p-3">
                          {cpMode === 'pw' ? (
                            <Field label={t('Mật khẩu hiện tại', 'Current password')}>
                              <input
                                className={inputCls}
                                type="password"
                                value={cpCur}
                                onChange={(e) => setCpCur(e.target.value)}
                                autoComplete="current-password"
                                data-lpignore="true"
                                data-1p-ignore
                              />
                              <button
                                type="button"
                                className="mt-1.5 text-[0.7rem] text-text-dark underline decoration-white/20 underline-offset-4 hover:text-text-light"
                                onClick={() => {
                                  setCpMode('seed');
                                  setCpCur('');
                                  setCpErr('');
                                }}
                              >
                                {t('Quên mật khẩu hiện tại? Dùng 12 từ', 'Forgot the current password? Use the 12 words')}
                              </button>
                            </Field>
                          ) : (
                            <Field label={t('12 từ khóa (để xác nhận là bạn)', '12 words (to confirm it’s you)')}>
                              <textarea
                                className={`${inputCls} h-20 resize-none`}
                                value={cpSeed}
                                onChange={(e) => setCpSeed(e.target.value)}
                                autoComplete="off"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                data-lpignore="true"
                                data-1p-ignore
                                placeholder={t('từ 1 từ 2 từ 3 …', 'word 1 word 2 word 3 …')}
                              />
                              {deviceHasPw && (
                                <button
                                  type="button"
                                  className="mt-1.5 text-[0.7rem] text-text-dark underline decoration-white/20 underline-offset-4 hover:text-text-light"
                                  onClick={() => {
                                    setCpMode('pw');
                                    setCpSeed('');
                                    setCpErr('');
                                  }}
                                >
                                  {t('Dùng mật khẩu hiện tại', 'Use the current password')}
                                </button>
                              )}
                            </Field>
                          )}
                          <Field label={t('Mật khẩu mới', 'New password')}>
                            <input
                              className={inputCls}
                              type="password"
                              value={cpNew}
                              onChange={(e) => setCpNew(e.target.value)}
                              autoComplete="new-password"
                            />
                          </Field>
                          <PwRules value={cpNew} t={t} />
                          <Field label={t('Nhập lại mật khẩu mới', 'Confirm the new password')}>
                            <input
                              className={inputCls}
                              type="password"
                              value={cpNew2}
                              onChange={(e) => setCpNew2(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && void doChangePw()}
                              autoComplete="new-password"
                            />
                          </Field>
                          {cpErr && <p className="mb-2 text-[0.74rem] text-danger">{cpErr}</p>}
                          <div className="grid grid-cols-2 gap-2">
                            <button className={`${btnGhost} !py-2`} disabled={cpBusy} onClick={resetChangePw}>
                              {t('Hủy', 'Cancel')}
                            </button>
                            <button className={`${btnPrimary} !py-2`} disabled={cpBusy} onClick={() => void doChangePw()}>
                              {cpBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                              {cpBusy ? t('Đang lưu…', 'Saving…') : t('Lưu mật khẩu', 'Save password')}
                            </button>
                          </div>
                        </div>
                      )}
                    </section>

                    {bioDevice && (
                      <section className="mb-5">
                        <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                          {bioDevice.type === 'face' ? <ScanFace size={14} /> : <FingerprintPattern size={14} />}{' '}
                          {t(`Mở két bằng ${bioName(bioDevice.type)}`, `Unlock with ${bioName(bioDevice.type)}`)}
                        </div>
                        <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                          {bioDevice.on || bioDevice.decoy
                            ? t(
                                `Đang bật trên máy này. Xuất, xóa và gửi tự hủy vẫn hỏi mật khẩu. Tắt đi thì mở két lại bằng mật khẩu như cũ.`,
                                `On for this device. Export, delete and self-destruct send still ask for the password. Turn it off to go back to the password.`
                              )
                            : t(
                                `Mở két trên máy này bằng ${bioName(bioDevice.type)} thay vì gõ mật khẩu. Khóa mở két được cất trong vùng bảo mật của điện thoại, chỉ lấy ra được khi quét đúng ${bioName(bioDevice.type)} của máy — không gửi đi đâu, máy khác không bị ảnh hưởng.`,
                                `Unlock the vault on this device with ${bioName(bioDevice.type)} instead of typing the password. The unlock key is kept in the phone's secure storage and only released after a successful ${bioName(bioDevice.type)} scan — it is never sent anywhere and other devices are not affected.`
                              )}
                        </p>
                        {(() => {
                          const anyOn = bioDevice.on || bioDevice.decoy;
                          const chip = (lit: boolean) =>
                            `flex min-w-[5.5rem] items-center justify-center gap-1 rounded-xl border px-3 py-1.5 text-[0.76rem] transition disabled:opacity-60 ${
                              lit
                                ? 'border-primary-main font-semibold text-primary-light shadow-[inset_0_0_0_1px_var(--c-primary-main)]'
                                : 'border-line bg-chip-faint font-medium text-text-dark hover:text-text-light'
                            }`;
                          const ask = (target: 'main' | 'decoy') => {
                            setBioTarget(target);
                            setBioPw('');
                            setBioErr('');
                            setBioPwOpen(true);
                          };
                          return (
                            <>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  role="switch"
                                  aria-checked={anyOn}
                                  className={chip(anyOn)}
                                  disabled={bioBusy}
                                  onClick={() => (anyOn ? void doBioOff() : ask('main'))}
                                >
                                  {bioDevice.type === 'face' ? <ScanFace size={12} /> : <FingerprintPattern size={12} />}{' '}
                                  {anyOn ? t('Bật', 'On') : t('Tắt', 'Off')}
                                </button>
                                {/* chỉ két chính biết có két phụ: chọn két mà vân tay mở */}
                                {decoyHas && (
                                  <>
                                    <button
                                      role="radio"
                                      aria-checked={bioDevice.decoy}
                                      className={chip(bioDevice.decoy)}
                                      disabled={bioBusy}
                                      onClick={() => !bioDevice.decoy && ask('decoy')}
                                    >
                                      {bioDevice.decoy && <Check size={12} />} {t('Két phụ', 'Second')}
                                    </button>
                                    <button
                                      role="radio"
                                      aria-checked={bioDevice.on}
                                      className={chip(bioDevice.on)}
                                      disabled={bioBusy}
                                      onClick={() => !bioDevice.on && ask('main')}
                                    >
                                      {bioDevice.on && <Check size={12} />} {t('Két chính', 'Main')}
                                    </button>
                                  </>
                                )}
                              </div>
                              {bioPwOpen &&
                                (bioTarget === 'main' && deviceHasPw === false ? (
                                  <p className="mt-2 text-[0.68rem] leading-snug text-text-dark">
                                    {t('Đặt mật khẩu cho máy này trước (mục ở trên).', 'Set a password for this device first (section above).')}
                                  </p>
                                ) : (
                                  <div className="mt-2 rounded-xl border border-line bg-well-soft p-3">
                                    <Field
                                      label={
                                        bioTarget === 'decoy'
                                          ? t('Mật khẩu két phụ', 'Second vault password')
                                          : t('Mật khẩu máy này (để xác nhận là bạn)', 'This device’s password (to confirm it’s you)')
                                      }
                                    >
                                      <input
                                        className={inputCls}
                                        type="password"
                                        value={bioPw}
                                        onChange={(e) => setBioPw(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && void doBioOn()}
                                        autoComplete="off"
                                        data-lpignore="true"
                                        data-1p-ignore
                                      />
                                    </Field>
                                    {bioErr && <p className="mb-2 text-[0.74rem] text-danger">{bioErr}</p>}
                                    <div className="grid grid-cols-2 gap-2">
                                      <button className={`${btnGhost} !py-2`} disabled={bioBusy} onClick={resetBio}>
                                        {t('Hủy', 'Cancel')}
                                      </button>
                                      <button className={`${btnPrimary} !py-2`} disabled={bioBusy} onClick={() => void doBioOn()}>
                                        {bioBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                        {bioBusy ? t('Đang bật…', 'Turning on…') : t('Bật', 'Turn on')}
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              {!bioPwOpen && bioErr && <p className="mt-1.5 text-[0.74rem] text-danger">{bioErr}</p>}
                              {decoyHas && (
                                <p className="mt-2 text-[0.68rem] leading-snug text-text-dark">
                                  {t(
                                    `Chọn két mà ${bioName(bioDevice.type)} mở — mỗi lúc chỉ 1 két. Sợ bị ép quét thì để ở két phụ.`,
                                    `Choose which vault ${bioName(bioDevice.type)} opens — one at a time. Worried about being forced to scan? Keep it on the second vault.`
                                  )}
                                </p>
                              )}
                            </>
                          );
                        })()}
                      </section>
                    )}

                    <section className="mb-5">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                        <LockKeyhole size={14} /> {t('Két phụ (mật khẩu thứ hai)', 'Second vault (second password)')}
                      </div>
                      <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                        {decoyHas
                          ? t(
                              'Máy này đã có két phụ. Gõ mật khẩu thứ hai ở màn mở két để vào. Két phụ chỉ nằm trên máy này, không đồng bộ.',
                              'This device has a second vault. Type the second password on the unlock screen to enter it. It stays on this device only and is not synced.'
                            )
                          : t(
                              'Gõ mật khẩu thứ hai ở màn mở két sẽ mở một két riêng — bỏ vào đó vài thứ vô hại. Bị ép mở két thì gõ mật khẩu này. Màn mở két không có dấu hiệu gì cho biết có két phụ. Két phụ chỉ nằm trên máy này, không đồng bộ.',
                              'Typing a second password on the unlock screen opens a separate vault — put a few harmless things in it. If you are forced to open the vault, type this password. Nothing on the unlock screen shows that a second vault exists. It stays on this device only and is not synced.'
                            )}
                      </p>
                      {decoyHas ? (
                        !decoyDelAsk ? (
                          <button className="vault-chip" onClick={() => setDecoyDelAsk(true)}>
                            <Trash2 size={12} /> {t('Xóa két phụ', 'Delete the second vault')}
                          </button>
                        ) : (
                          <div className="rounded-xl border border-danger/25 bg-danger/[0.04] p-3">
                            <p className="mb-2 text-[0.72rem] leading-snug text-text-light">
                              {t(
                                'Xóa két phụ và mọi thứ trong đó trên máy này? Két chính không bị ảnh hưởng.',
                                'Delete the second vault and everything in it on this device? Your main vault is not affected.'
                              )}
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              <button className={`${btnGhost} !py-2`} disabled={decoyBusy} onClick={() => setDecoyDelAsk(false)}>
                                {t('Hủy', 'Cancel')}
                              </button>
                              <button className={`${btnPrimary} !py-2`} disabled={decoyBusy} onClick={() => void doDeleteDecoy()}>
                                {decoyBusy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {t('Xóa', 'Delete')}
                              </button>
                            </div>
                          </div>
                        )
                      ) : !decoyOpen ? (
                        <button
                          className="vault-chip"
                          onClick={() => {
                            setDecoyOpen(true);
                            setDecoyErr('');
                          }}
                        >
                          <Plus size={12} /> {t('Tạo két phụ', 'Create a second vault')}
                        </button>
                      ) : (
                        <div className="rounded-xl border border-line bg-well-soft p-3">
                          <Field label={t('Mật khẩu thứ hai', 'Second password')}>
                            <input
                              className={inputCls}
                              type="password"
                              value={decoyPw}
                              onChange={(e) => setDecoyPw(e.target.value)}
                              autoComplete="new-password"
                              data-lpignore="true"
                              data-1p-ignore
                            />
                          </Field>
                          <PwRules value={decoyPw} t={t} />
                          <Field label={t('Nhập lại mật khẩu thứ hai', 'Confirm the second password')}>
                            <input
                              className={inputCls}
                              type="password"
                              value={decoyPw2}
                              onChange={(e) => setDecoyPw2(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && void doCreateDecoy()}
                              autoComplete="new-password"
                              data-lpignore="true"
                              data-1p-ignore
                            />
                          </Field>
                          {decoyErr && <p className="mb-2 text-[0.74rem] text-danger">{decoyErr}</p>}
                          <div className="grid grid-cols-2 gap-2">
                            <button className={`${btnGhost} !py-2`} disabled={decoyBusy} onClick={resetDecoy}>
                              {t('Hủy', 'Cancel')}
                            </button>
                            <button className={`${btnPrimary} !py-2`} disabled={decoyBusy} onClick={() => void doCreateDecoy()}>
                              {decoyBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                              {decoyBusy ? t('Đang tạo…', 'Creating…') : t('Tạo két phụ', 'Create')}
                            </button>
                          </div>
                        </div>
                      )}
                      {decoyHas && decoyErr && <p className="mt-1.5 text-[0.74rem] text-danger">{decoyErr}</p>}
                      {decoyHas && bioDevice?.on && (
                        <div className="mt-2.5 rounded-xl border border-[color:var(--c-danger-line)] bg-[color:var(--c-danger-tint)] p-3">
                          <p className="mb-2 flex items-start gap-1.5 text-[0.72rem] leading-snug text-text-light">
                            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-danger" />
                            {t(
                              `${cap(bioName(bioDevice.type))} đang mở KÉT CHÍNH. Bị ép quét ${bioName(bioDevice.type)} thì két chính sẽ lộ. Chuyển sang mở két phụ? Két chính vẫn mở bằng mật khẩu như thường.`,
                              `${cap(bioName(bioDevice.type))} currently opens your MAIN vault. If you are forced to scan, the main vault is exposed. Switch it to open the second vault? The main vault still opens with its password.`
                            )}
                          </p>
                          {!bioSwitchOpen ? (
                            <button
                              className="vault-chip"
                              onClick={() => {
                                setBioSwitchOpen(true);
                                setBioSwitchErr('');
                              }}
                            >
                              {bioDevice.type === 'face' ? <ScanFace size={12} /> : <FingerprintPattern size={12} />}{' '}
                              {t(`Chuyển ${bioName(bioDevice.type)} sang két phụ`, `Switch ${bioName(bioDevice.type)} to the second vault`)}
                            </button>
                          ) : (
                            <>
                              {!createdDecoyPw.current && (
                                <Field label={t('Mật khẩu két phụ', 'Second vault password')}>
                                  <input
                                    className={inputCls}
                                    type="password"
                                    value={bioSwitchPw}
                                    onChange={(e) => setBioSwitchPw(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && void doSwitchBio()}
                                    autoComplete="off"
                                    data-lpignore="true"
                                    data-1p-ignore
                                  />
                                </Field>
                              )}
                              {bioSwitchErr && <p className="mb-2 text-[0.74rem] text-danger">{bioSwitchErr}</p>}
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  className={`${btnGhost} !py-2`}
                                  disabled={decoyBusy}
                                  onClick={() => {
                                    setBioSwitchOpen(false);
                                    setBioSwitchPw('');
                                    setBioSwitchErr('');
                                    createdDecoyPw.current = '';
                                  }}
                                >
                                  {t('Giữ ở két chính', 'Keep on main vault')}
                                </button>
                                <button className={`${btnPrimary} !py-2`} disabled={decoyBusy} onClick={() => void doSwitchBio()}>
                                  {decoyBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                                  {t('Chuyển sang két phụ', 'Switch')}
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </section>

                    {deviceHasPw && (
                      <section className="mb-5">
                        <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-text-light">
                          <LockKeyhole size={14} /> {t('Quên máy này', 'Forget this device')}
                        </div>
                        <p className="mb-2 text-[0.68rem] leading-snug text-text-dark">
                          {t(
                            'Bỏ mật khẩu đã lưu trên máy này và khóa két. Từ giờ mở két ở đây phải gõ 12 từ (mở xong đặt lại mật khẩu được). Két và file vẫn còn nguyên, trên máy (đã mã hóa) lẫn trên server; máy khác không bị ảnh hưởng. Dùng khi cho mượn, bán máy, hay nghi người khác biết mật khẩu.',
                            'Removes the password saved on this device and locks the vault. From now on, unlocking here needs the 12 words (you can set a new password afterwards). Your vault and files stay intact, on this device (encrypted) and on the server; other devices are not affected. Use it when lending or selling the device, or if someone may know the password.'
                          )}
                        </p>
                        {!forgetAsk ? (
                          <button className="vault-chip" onClick={() => setForgetAsk(true)}>
                            <LockKeyhole size={12} /> {t('Quên máy này', 'Forget this device')}
                          </button>
                        ) : (
                          <div className="rounded-xl border border-line bg-well-soft p-3">
                            <p className="mb-2.5 text-[0.74rem] leading-snug text-text-light">
                              {t(
                                'Chắc chắn? Bạn cần có 12 từ để mở lại két trên máy này.',
                                'Are you sure? You will need the 12 words to unlock the vault on this device again.'
                              )}
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              <button className={`${btnGhost} !py-2`} onClick={() => setForgetAsk(false)}>
                                {t('Hủy', 'Cancel')}
                              </button>
                              <button className={`${btnPrimary} !py-2`} onClick={() => void doForgetDevice()}>
                                <LockKeyhole size={14} /> {t('Quên máy này', 'Forget this device')}
                              </button>
                            </div>
                          </div>
                        )}
                      </section>
                    )}

                    <section className="rounded-xl border border-danger/25 bg-danger/[0.04] p-3">
                      <div className="mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-danger">
                        <ShieldAlert size={14} /> {t('Vùng nguy hiểm', 'Danger zone')}
                      </div>
                      <p className="mb-2.5 text-[0.68rem] leading-snug text-text-dark">
                        {sync.state === 'off'
                          ? t('Xóa két, thư mục, file, ghi chú và nháp trên máy này. Không khôi phục được.', 'Deletes the vault, folders, files, notes and drafts on this device. Cannot be undone.')
                          : t('Xóa két, thư mục, file, ghi chú và nháp trên máy này và trên server. Không khôi phục được.', 'Deletes the vault, folders, files, notes and drafts on this device and on the server. Cannot be undone.')}
                      </p>
                      <button
                        onClick={askWipe}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-danger/25 bg-danger/[0.05] px-3 py-2.5 text-[0.78rem] font-semibold text-danger transition hover:bg-danger/[0.12]"
                        title={t('Xóa vĩnh viễn két và mọi dữ liệu trên máy này', 'Permanently delete the vault and all data on this device')}
                      >
                        <Trash2 size={14} /> {t('Xóa tài khoản', 'Delete account')}
                      </button>
                    </section>

                    <button className={`${btnGhost} mt-4`} onClick={() => setScreen('vault')}>
                      {t('Về két', 'Back to vault')}
                    </button>
                  </div>
                )}

                {/* detail */}
                {screen === 'detail' && active && (
                  <div>
                    <div className="mb-4 flex items-center gap-2.5">
                      <div className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-well">
                        <ItemIcon
                          type={active.type}
                          mime={activeMeta?.mime}
                          size={17}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <InlineName
                          key={active.id}
                          value={active.titleText}
                          isFile={active.type === 'file'}
                          siblings={siblingTitles(active)}
                          t={t}
                          className="text-[0.92rem] font-semibold text-text-light"
                          onSave={(name) => renameItemTo(active.id, name)}
                        />
                        <div className="text-[0.7rem] text-text-dark">
                          {t('Tạo', 'Created')}: {new Date(active.createdAt).toLocaleString(t('vi-VN', 'en-US'))}
                          {active.type === 'file' && ` · ${V.formatBytes(activeMeta?.size ?? 0)}`}
                        </div>
                        {active.updatedAt && active.updatedAt !== active.createdAt && (
                          <div className="text-[0.7rem] text-text-dark">
                            {t('Cập nhật', 'Updated')}: {new Date(active.updatedAt).toLocaleString(t('vi-VN', 'en-US'))}
                          </div>
                        )}
                      </div>
                    </div>

                    {active.type === 'credential' && credActive && (
                      <>
                        <Field label={t('Tên đăng nhập', 'Username')}>
                          <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3.5 py-3">
                            <span className="mono flex-1 truncate text-[0.86rem] text-text-light">
                              {credActive.user || '—'}
                            </span>
                            <button
                              onClick={() => {
                                void copySecret(credActive.user, t('Đã copy.', 'Copied.'));
                              }}
                              className="text-text-dark hover:text-text-light"
                            >
                              <Copy size={14} />
                            </button>
                          </div>
                        </Field>
                        <Field label={t('Mật khẩu', 'Password')}>
                          <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3.5 py-3">
                            <span className="mono flex-1 truncate text-[0.86rem] text-text-light">
                              {showPass
                                ? credActive.pass
                                : '•'.repeat(Math.min(credActive.pass.length, 12))}
                            </span>
                            <button
                              onClick={() => setShowPass((s) => !s)}
                              className="text-text-dark hover:text-text-light"
                            >
                              {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                            <button
                              onClick={() => {
                                void copySecret(credActive.pass, t('Đã copy mật khẩu.', 'Password copied.'));
                              }}
                              className="text-text-dark hover:text-text-light"
                            >
                              <Copy size={14} />
                            </button>
                          </div>
                        </Field>
                        <Field label={t('Mã 2 lớp', '2FA code')}>
                          <TotpField
                            key={active.id}
                            uri={credActive.totp}
                            t={t}
                            inputClass={inputCls}
                            onCopy={(c) => void copySecret(c, t('Đã copy mã 2 lớp.', '2FA code copied.'))}
                            onSave={(uri) => saveCredTotp(active.id, credActive, uri)}
                          />
                        </Field>
                      </>
                    )}

                    {credActive?.note && active.type !== 'file' && (
                      <Field label={active.type === 'note' ? t('Nội dung', 'Content') : t('Ghi chú', 'Note')}>
                        <div className="whitespace-pre-wrap rounded-xl border border-line bg-well px-3.5 py-3 text-[0.86rem] leading-relaxed text-text-light">
                          {credActive.note}
                        </div>
                      </Field>
                    )}

                    {active.type === 'file' && (
                      <div className="mb-4">
                        {zoomImg && <ImageZoom src={zoomImg.src} alt={zoomImg.alt} closeLabel={t('Đóng ảnh', 'Close image')} onClose={closeZoom} />}
                        {fileLoading && (
                          <div className="flex items-center gap-2 rounded-xl border border-line bg-well px-3 py-4 text-[0.78rem] text-text-dark">
                            <Loader2 size={14} className="animate-spin" /> {fileLoading}
                          </div>
                        )}

                        {stagedPreview && (
                          <div className="mb-2 flex items-center gap-1.5 rounded-xl border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] px-2.5 py-2 text-[0.68rem] font-medium text-[color:var(--c-blue)]">
                            <Eye size={12} className="shrink-0" />
                            {t('Đang xem trước file mới — chưa gửi lên server', 'Previewing the new file — not sent to the server yet')}
                          </div>
                        )}

                        {!fileLoading && viewKind === 'image' && viewUrl && (
<button
                  type="button"
                  onClick={() => setZoomImg({ src: viewUrl, alt: stagedReplace?.name ?? active.titleText })}
                  title={t('Bấm để phóng to', 'Click to enlarge')}
                  className="group relative block w-full cursor-zoom-in"
                >
                  <img
                    src={viewUrl}
                    alt={stagedReplace?.name ?? active.titleText}
                    className="max-h-[320px] w-full rounded-xl border border-line object-contain"
                  />
                  <span className="pointer-events-none absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white opacity-80 transition group-hover:opacity-100">
                    <Maximize2 size={15} />
                  </span>
                </button>
                        )}

                        {!fileLoading && viewKind === 'video' && viewUrl && (
                          <video
                            src={viewUrl}
                            controls
                            playsInline
                            className="max-h-[320px] w-full rounded-xl border border-line bg-black"
                          />
                        )}

                        {!fileLoading && viewKind === 'audio' && viewUrl && (
                          <audio src={viewUrl} controls className="w-full" />
                        )}

                        {!fileLoading && viewKind === 'text' && (
                          <pre className="mono max-h-[300px] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-well p-3 text-[0.74rem] leading-relaxed text-text-main">
                            {viewText || t('(file rỗng)', '(empty file)')}
                          </pre>
                        )}

                        {!fileLoading && viewKind === 'other' && (
                          <div className="rounded-xl border border-line bg-well px-3 py-6 text-center text-[0.78rem] text-text-dark">
                            {stagedPreview
                              ? t(
                                  'File mới chưa xem trước được — gửi lên server rồi tải xuống để xem.',
                                  'The new file can’t be previewed yet — send it to the server, then download it to view.'
                                )
                              : t(
                                  'Không xem trước được loại file này — bấm tải xuống bên dưới.',
                                  'This file type can’t be previewed — tap download below.'
                                )}
                          </div>
                        )}

                        {/* đổi file: chọn file mới → hiện nút "Gửi lên server" như các chỗ khác */}
                        <div className="mt-3 rounded-2xl border border-line-soft bg-chip-faint p-2.5">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-text-dark">
                              {t('Đổi file', 'Replace file')}
                            </span>
                            <span className="text-[0.64rem] text-text-dark/70">
                              {t('giữ nguyên vị trí', 'keeps its location')}
                            </span>
                          </div>

                          <button
                            className={`${btnGhost} w-full`}
                            onClick={() => replaceInputRef.current?.click()}
                            disabled={replacing || !!fileLoading}
                          >
                            <Upload size={15} />
                            {replacing ? t('Đang mã hóa & gửi…', 'Encrypting & sending…') : t('Chọn file mới', 'Choose a new file')}
                          </button>
                          <input
                            ref={replaceInputRef}
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) stageReplace(f);
                            }}
                          />

                          {stagedReplace && !replacing && (
                            <div className="mt-2 rounded-xl border border-[color:var(--c-blue-line)] bg-[color:var(--c-blue-tint)] p-2.5">
                              <div className="flex items-center gap-2">
                                <FileIcon
                                  size={14}
                                  className="shrink-0 text-[color:var(--c-blue)]"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[0.78rem] font-medium text-text-light">
                                    {stagedReplace.name}
                                  </div>
                                  <div className="mono text-[0.64rem] text-text-dark">
                                    {V.formatBytes(stagedReplace.size)} · {t('chưa gửi lên server', 'not sent to server yet')}
                                  </div>
                                </div>
                                <button
                                  onClick={clearStaged}
                                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-text-dark/60 transition hover:bg-danger/10 hover:text-danger"
                                  title={t('Bỏ file vừa chọn', 'Remove the chosen file')}
                                >
                                  <X size={12} />
                                </button>
                              </div>
                              <button
                                onClick={() => doReplaceFile(stagedReplace)}
                                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary-main px-3 py-2.5 text-[0.82rem] font-semibold text-[color:var(--c-on-primary)] transition hover:brightness-110"
                              >
                                <Upload size={14} /> {t('Gửi lên server', 'Send to server')}
                              </button>
                            </div>
                          )}

                          {replacing && (
                            <div className="mt-2 rounded-xl border border-line-soft bg-well p-2.5">
                              <div className="mb-1.5 flex items-center gap-1.5 text-[0.72rem] text-text-dark">
                                <Loader2 size={12} className="animate-spin" />{' '}
                                {t('Đang mã hóa & gửi bản mới…', 'Encrypting & sending the new version…')} {replacePct}%
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-chip-strong">
                                <div
                                  className="h-full bg-primary-main transition-all"
                                  style={{ width: `${replacePct}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <p className="mt-2 text-[0.66rem] leading-relaxed text-text-dark/70">
                            {t(
                              'Chỉ mã hóa lại đúng file này. Các mục khác trong thư mục không bị đọc lại, không bị tải lên lại, không đổi vị trí.',
                              'Only this file is re-encrypted. Other items in the folder are not re-read, not re-uploaded and do not move.'
                            )}
                          </p>
                        </div>

                        <button
                          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary-main px-4 py-2.5 text-[0.84rem] font-semibold text-[color:var(--c-on-primary)] shadow-[0_10px_24px_-16px_var(--c-primary-glow-strong)] transition hover:brightness-110"
                          onClick={askDownloadActive}
                        >
                          <Download size={15} /> {t('Giải mã & tải xuống', 'Decrypt & download')}
                        </button>
                        <p className="mt-2 text-[0.68rem] leading-relaxed text-text-dark/70">
                          {t(
                            'File được giải mã trong RAM ngay trên máy bạn. Bản rõ không được ghi xuống đĩa của bất kỳ ai khác.',
                            'The file is decrypted in RAM right on your device. The plaintext is never written to anyone else’s disk.'
                          )}
                        </p>
                      </div>
                    )}

                    <button
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-transparent bg-transparent px-4 py-2.5 text-[0.82rem] font-medium text-danger transition hover:bg-[color:var(--c-danger-tint)]"
                      onClick={() => doDelete(active.id, 'item')}
                    >
                      <Trash2 size={14} /> {t('Xóa mục này', 'Delete this item')}
                    </button>
                    <button className={`${btnGhost} mt-2`} onClick={() => setScreen('vault')}>
                      {t('Đóng', 'Close')}
                    </button>
                  </div>
                )}

              </div>

              {/* hộp thoại nhập mật khẩu cho xuất / xóa */}
              {auth && (
                <div className="absolute inset-0 z-30 grid place-items-center bg-scrim px-4 backdrop-blur-sm">
                  <div className="w-full max-w-[320px] rounded-2xl border border-line bg-surface-main p-4 text-left">
                    <div className="mb-2 flex items-start gap-2">
                      <LockKeyhole size={16} className="mt-0.5 shrink-0 text-primary-main" />
                      <div className="min-w-0">
                        <p className="text-[0.86rem] font-semibold text-text-light">{auth.title}</p>
                        <p className="mt-1 text-[0.72rem] leading-relaxed text-text-dark">
                          {auth.desc}
                        </p>
                      </div>
                    </div>
                    <input
                      type="password"
                      autoFocus
                      value={authPw}
                      onChange={(e) => {
                        setAuthPw(e.target.value);
                        setAuthErr('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && authPw && !authBusy) void confirmAuth();
                        if (e.key === 'Escape') setAuth(null);
                      }}
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore
                      placeholder={t('Mật khẩu mở két', 'Vault password')}
                      className="mt-2 w-full rounded-xl border border-line bg-well px-3 py-2.5 text-[0.8rem] text-text-light outline-none placeholder:text-text-dark/60 focus:border-primary/50"
                    />
                    {authErr && <p className="mt-2 text-[0.7rem] text-danger">{authErr}</p>}
                    <div className="mt-3 flex gap-2">
                      <button
                        onClick={() => void confirmAuth()}
                        disabled={!authPw || authBusy}
                        className={`flex-1 rounded-xl px-3 py-2 text-[0.78rem] font-semibold transition ${
                          authPw && !authBusy
                            ? 'bg-primary-main text-[#04120c] hover:brightness-110'
                            : 'cursor-not-allowed bg-chip text-text-dark/60'
                        }`}
                      >
                        {authBusy ? t('Đang kiểm tra…', 'Checking…') : t('Xác nhận', 'Confirm')}
                      </button>
                      <button
                        onClick={() => setAuth(null)}
                        className="rounded-xl border border-line px-3 py-2 text-[0.78rem] text-text-dark transition hover:text-text-light"
                      >
                        {t('Hủy', 'Cancel')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* busy overlay */}
              {busy && (
                <div className="absolute inset-0 z-20 grid place-items-center bg-scrim backdrop-blur-sm">
                  <div className="mx-6 w-full max-w-[280px] rounded-2xl border border-primary/25 bg-surface-main px-4 py-5 text-center">
                    <Loader2 size={22} className="mx-auto mb-3 animate-spin text-primary-main" />
                    <p className="text-[0.78rem] leading-relaxed text-primary-light">{busy}</p>
                  </div>
                </div>
              )}

              {/* toast */}
              {toast && (
                <div
                  className={`pointer-events-none absolute inset-x-4 flex justify-center ${
                    screen === 'vault' ? 'bottom-24' : 'bottom-4'
                  }`}
                >
                  <div className="max-w-[92%] rounded-full border border-primary/30 bg-surface-dark/95 px-3.5 py-1.5 text-center text-[0.72rem] font-medium text-primary-mist shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur">
                    {toast}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* dòng chân gọn: góc nhìn server · mã nguồn mở (AGPL-3.0 §13: luôn chỉ tới mã nguồn, ở mọi màn) */}
          <div className="hide-typing mx-auto mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[0.66rem] text-text-dark/80">
            <button
              onClick={() => setShowServer((v) => !v)}
              className="flex items-center gap-1 transition hover:text-text-light"
              title={t('Xem server đang giữ gì của bạn (chỉ bản mã hóa)', 'See what the server holds for you (encrypted data only)')}
            >
              <Server size={11} /> {showServer ? t('Ẩn góc nhìn server', 'Hide server view') : t('Góc nhìn server', 'Server view')}
            </button>
            <span aria-hidden className="text-text-dark/40">·</span>
            <a
              href={SOURCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 underline decoration-line underline-offset-4 transition hover:text-text-light"
              title={t(`Mã nguồn mở (${LICENSE_NAME}) — ai cũng kiểm tra được`, `Open source (${LICENSE_NAME}) — anyone can check it`)}
            >
              <CodeXml size={11} />
              {t(`Mã nguồn mở (${LICENSE_NAME})`, `Open source (${LICENSE_NAME})`)}
            </a>
          </div>

          <p className="mt-3 hidden text-center text-[0.7rem] text-text-dark/70 lg:block">
            {t(
              'Mọi thứ được mã hóa trên máy này trước khi lưu. Server chỉ giữ bản mã hóa để bạn dùng nhiều máy — không đọc được gì.',
              'Everything is encrypted on this device before it is stored. The server only keeps the encrypted copy so you can use several devices — it cannot read any of it.'
            )}
          </p>
        </div>

        {/* ---------------------------- server panel: ẩn mặc định, bật bằng nút ở trên ---------------------------- */}
        <div className={showServer ? 'min-h-0 overflow-y-auto' : 'hidden'}>
          <div className="panel p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server size={16} className="text-accent-main" />
                <h3 className="text-[0.92rem] font-semibold text-text-light">
                  {t('Góc nhìn server — toàn bộ dữ liệu nhận được', 'Server-side view — everything the server receives')}
                </h3>
              </div>
              <button
                onClick={() => setServerJson(V.serverView())}
                className="rounded-lg border border-line px-2.5 py-1 text-[0.7rem] text-text-dark transition hover:text-text-light"
              >
                {t('Làm mới', 'Refresh')}
              </button>
            </div>

            <p className="mb-3 text-[0.76rem] leading-relaxed text-text-dark">
              {t(
                'Không có tên thư mục, không có tên file, không có nội dung, không có mật khẩu, không có seed, không có DEK. Chỉ có ciphertext, kích thước đã làm tròn, lớp bọc khóa két bằng 12 từ và khóa công khai đăng nhập.',
                'No folder names, no file names, no content, no password, no seed, no DEK. Only ciphertext, rounded-up sizes, the vault key wrapped by the 12 words, and the public sign-in key.'
              )}
            </p>

            <pre
              data-server-view
              className="mono max-h-[420px] overflow-auto rounded-xl border border-line bg-scrim p-3 text-[0.68rem] leading-relaxed text-text-dark"
            >
              {serverJson}
            </pre>

            <div className="mt-3 rounded-xl border border-danger/20 bg-danger/[0.05] p-3 text-[0.74rem] leading-relaxed text-text-dark">
              <span className="font-medium text-danger">{t('Bị sửa là biết:', 'Tampering is detected:')}</span>{' '}
              {t(
                'ai sửa dù 1 ký tự trong chỉ mục két đã lưu (kể cả server) thì lần mở sau két báo dữ liệu bị sửa và không mở bản đó. File cũng vậy: 1 byte bị sửa trong 1 khối là khối đó không giải mã được.',
                'if anyone (the server included) changes even 1 character of the stored vault index, the next unlock reports tampering and refuses that copy. Files too: 1 changed byte in a chunk and that chunk no longer decrypts.'
              )}
            </div>
          </div>

          <div className="panel mt-4 p-4 sm:p-5">
            <h3 className="mb-2 flex items-center gap-2 text-[0.9rem] font-semibold text-text-light">
              <ShieldCheck size={15} className="text-primary-main" /> {t('Điều gì xảy ra ở mỗi bước', 'What happens at each step')}
            </h3>
            <ul className="space-y-2 text-[0.78rem] leading-relaxed text-text-dark">
              <li>
                <span className="text-text-light">{t('Tạo thư mục:', 'Create a folder:')}</span>{' '}
                {t(
                  'tên thư mục và vị trí của nó trong cây đều nằm trong chỉ mục két đã mã hóa (AES-GCM). Server không thấy tên, cũng không thấy cây thư mục.',
                  'the folder name and its place in the tree both live inside the encrypted vault index (AES-GCM). The server sees neither the name nor the folder tree.'
                )}
              </li>
              <li>
                <span className="text-text-light">{t('Tải file:', 'Upload a file:')}</span>{' '}
                {t(
                  'file cắt khối 2MB → mỗi khối mã hóa bằng khóa riêng của file (IV riêng) → mới ghi xuống máy. Tên file, loại file (MIME) cũng nằm trong phần đã mã hóa.',
                  'the file is cut into 2MB chunks → each chunk is encrypted with the file’s own key (unique IV) → only then written to disk. The file name and type (MIME) are encrypted too.'
                )}
              </li>
              <li>
                <span className="text-text-light">{t('Xem lại:', 'View it again:')}</span>{' '}
                {t(
                  'giải mã trong RAM → tạo URL tạm → đóng là mất. Không có bản rõ nào nằm trên đĩa.',
                  'decrypted in RAM → temporary URL → gone when closed. No plaintext ever sits on disk.'
                )}
              </li>
              <li>
                <span className="text-text-light">{t('Mất Telegram:', 'Lose Telegram:')}</span>{' '}
                {t(
                  'đăng nhập acc mới → nhập 12 từ → cây thư mục + toàn bộ file mở lại, dữ liệu chưa từng rời dạng mã hóa.',
                  'sign in with a new account → enter the 12 words → the folder tree and every file open again; the data never left its encrypted form.'
                )}
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* chuyển thư mục sang chỗ khác */}
      {moveSrc && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-scrim p-4">
          <div className="w-full max-w-sm rounded-2xl border border-accent/35 bg-surface-main p-4 shadow-2xl">
            <div className="mb-1 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[0.95rem] font-semibold text-text-light">
                <FolderInput size={16} className="text-accent-light" /> {t('Chuyển thư mục', 'Move folder')}
              </div>
              <button
                onClick={() => setMoveSrc(null)}
                className="grid h-7 w-7 place-items-center rounded-lg text-text-dark/60 transition hover:text-text-light"
                title={t('Đóng', 'Close')}
              >
                <X size={14} />
              </button>
            </div>
            <p className="mb-2 text-[0.76rem] leading-relaxed text-text-dark">
              {t(
                `“${moveSrc.name}” sẽ thành thư mục con của chỗ bạn chọn. File và thư mục con bên trong đi theo, không mất gì.`,
                `“${moveSrc.name}” will become a subfolder of the place you pick. Files and subfolders inside move with it; nothing is lost.`
              )}
            </p>
            <div className="mb-3 max-h-64 space-y-1.5 overflow-auto pr-1">
              <button
                onClick={() => setMoveDest('root')}
                className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-[0.8rem] transition ${
                  moveDest === 'root'
                    ? 'border-primary/60 bg-primary/10 text-text-light'
                    : 'border-line bg-chip-faint text-text-dark hover:text-text-light'
                }`}
              >
                <Folder size={14} className="text-accent-main" /> {t('Gốc két (ra ngoài cùng)', 'Vault root (top level)')}
              </button>
              {moveTargets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setMoveDest(t.id)}
                  className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-[0.8rem] transition ${
                    moveDest === t.id
                      ? 'border-primary/60 bg-primary/10 text-text-light'
                      : 'border-line bg-chip-faint text-text-dark hover:text-text-light'
                  }`}
                >
                  <Folder size={14} className="shrink-0 text-accent-main" />
                  <span className="truncate">{t.path}</span>
                </button>
              ))}
              {moveTargets.length === 0 && (
                <p className="px-1 py-2 text-[0.74rem] text-text-dark/70">
                  {t('Chưa có thư mục nào khác để chuyển vào. Chỉ chuyển được ra gốc két.', 'There is no other folder to move into. It can only go to the vault root.')}
                </p>
              )}
            </div>
            <button
              onClick={doMoveFolder}
              className="mb-2 w-full rounded-xl bg-primary-main px-3 py-2.5 text-[0.84rem] font-semibold text-[#04120c]"
            >
              {t('Chuyển tới đây', 'Move here')}
            </button>
            <button
              onClick={() => setMoveSrc(null)}
              className="w-full rounded-xl border border-line px-3 py-2 text-[0.78rem] text-text-dark transition hover:text-text-light"
            >
              {t('Hủy', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* chuyển nhiều mục đã tick sang thư mục khác */}
      {bulkMoveOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-scrim p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[color:var(--c-blue-line)] bg-surface-main p-4 shadow-2xl">
            <div className="mb-1 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[0.95rem] font-semibold text-text-light">
                <FolderInput size={16} className="text-[color:var(--c-blue)]" />{' '}
                {t(`Di chuyển ${picked.length} mục`, `Move ${picked.length} item(s)`)}
              </div>
              <button
                onClick={() => setBulkMoveOpen(false)}
                className="grid h-7 w-7 place-items-center rounded-lg text-text-dark/60 transition hover:text-text-light"
                title={t('Đóng', 'Close')}
              >
                <X size={14} />
              </button>
            </div>
            <p className="mb-2 text-[0.76rem] leading-relaxed text-text-dark">
              {t(
                'Chọn thư mục đích. File, ghi chú và thư mục con bên trong đi theo, không mất gì, không mã hóa lại.',
                'Pick the destination folder. Files, notes and subfolders inside move along; nothing is lost or re-encrypted.'
              )}
            </p>
            <div className="mb-3 max-h-64 space-y-1.5 overflow-auto pr-1">
              <button
                onClick={() => setBulkDest('root')}
                className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-[0.8rem] transition ${
                  bulkDest === 'root'
                    ? 'border-primary/60 bg-primary/10 text-text-light'
                    : 'border-line bg-chip-faint text-text-dark hover:text-text-light'
                }`}
              >
                <Folder size={14} className="text-accent-main" /> {t('Gốc két (ra ngoài cùng)', 'Vault root (top level)')}
              </button>
              {bulkTargets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setBulkDest(t.id)}
                  className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-[0.8rem] transition ${
                    bulkDest === t.id
                      ? 'border-primary/60 bg-primary/10 text-text-light'
                      : 'border-line bg-chip-faint text-text-dark hover:text-text-light'
                  }`}
                >
                  <Folder size={14} className="shrink-0 text-accent-main" />
                  <span className="truncate">{t.path}</span>
                </button>
              ))}
              {bulkTargets.length === 0 && (
                <p className="px-1 py-2 text-[0.74rem] text-text-dark/70">
                  {t('Không còn thư mục nào khác để chuyển vào. Chỉ chuyển được ra gốc két.', 'There is no other folder to move into. Items can only go to the vault root.')}
                </p>
              )}
            </div>
            <button
              onClick={doBulkMove}
              className="mb-2 w-full rounded-xl bg-primary-main px-3 py-2.5 text-[0.84rem] font-semibold text-[color:var(--c-on-primary)]"
            >
              {t(`Chuyển ${picked.length} mục tới đây`, `Move ${picked.length} item(s) here`)}
            </button>
            <button
              onClick={() => setBulkMoveOpen(false)}
              className="w-full rounded-xl border border-line px-3 py-2 text-[0.78rem] text-text-dark transition hover:text-text-light"
            >
              {t('Hủy', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* chặn quên bấm gửi */}
      {leaveAsk && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-scrim p-4">
          <div className="w-full max-w-sm rounded-2xl border border-accent/35 bg-surface-main p-4 shadow-2xl">
            <div className="mb-1.5 flex items-center gap-1.5 text-[0.95rem] font-semibold text-text-light">
              <AlertTriangle size={16} className="text-accent-light" /> {t('Chưa gửi lên server', 'Not sent to the server yet')}
            </div>
            <p className="mb-1 text-[0.78rem] leading-relaxed text-text-dark">
              {addType === 'credential'
                ? t('Tài khoản đang gõ dở chưa được đưa vào hàng chờ.', 'The account you are typing has not been added to the queue.')
                : t('Ghi chú đang gõ dở chưa được đưa vào hàng chờ.', 'The note you are typing has not been added to the queue.')}
              {pending.length > 0 &&
                t(
                  ` ${pending.length} mục trong hàng chờ thì đã lưu nháp trên máy, không mất.`,
                  ` The ${pending.length} item(s) in the queue are saved as a local draft and won’t be lost.`
                )}
            </p>
            <p className="mb-3 text-[0.7rem] text-text-dark/70">
              {t('Rời đi bây giờ là mất phần chữ đang gõ dở.', 'Leaving now loses the text you are typing.')}
            </p>
            <button
              className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary-main px-3 py-2.5 text-[0.84rem] font-semibold text-[#04120c] disabled:opacity-60"
              disabled={!!busy}
              onClick={async () => {
                const run = leaveAsk.run;
                setLeaveAsk(null);
                await doSendAll();
                run();
              }}
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              {t('Gửi ngay rồi tiếp tục', 'Send now, then continue')}
            </button>
            <button
              className="mb-2 w-full rounded-xl border border-line px-3 py-2.5 text-[0.82rem] text-text-dark transition hover:text-text-light"
              onClick={() => {
                const run = leaveAsk.run;
                setNoteDraft('');
                setNoteTitle('');
                setFUser('');
                setFPass('');
                setFTotp('');
                setFGenOpen(false);
                setNoteOpen(false);
                setLeaveAsk(null);
                run();
              }}
            >
              {t('Bỏ chữ đang gõ', 'Discard the typed text')}
            </button>
            <button
              className="w-full rounded-xl px-3 py-2 text-[0.78rem] text-text-dark/70 transition hover:text-text-light"
              onClick={() => setLeaveAsk(null)}
            >
              {t('Ở lại trang này', 'Stay on this page')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
