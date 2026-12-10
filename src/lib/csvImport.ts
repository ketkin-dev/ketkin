/**
 * Nhập mật khẩu từ file CSV mà trình duyệt / app quản lý mật khẩu khác xuất ra. Đọc hoàn toàn trên
 * máy — file không được gửi đi đâu; tài khoản đọc được vào hàng chờ rồi mã hóa như khi thêm tay.
 *
 * Nhận ra cột theo tên ở dòng đầu (không phân biệt hoa thường), nên đọc được:
 *   Chrome / Edge / Brave / Opera   name,url,username,password,note
 *   Firefox                         url,username,password,httpRealm,formActionOrigin,guid,…
 *   Safari / iCloud (macOS)         Title,URL,Username,Password,Notes,OTPAuth
 *   Bitwarden                       folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp
 *   1Password                       Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes
 *   LastPass                        url,username,password,totp,extra,name,grouping,fav
 *   KeePass / KeePassXC             Group,Title,Username,Password,URL,Notes,TOTP,…
 *   Dashlane                        username,username2,username3,title,password,note,url,category,otpSecret
 * và file tự làm có các cột tương tự (vd "Tên, Trang web, Tài khoản, Mật khẩu, Ghi chú").
 *
 * Không có DOM: chạy được cả trong Node (scripts/test-csv-import.mjs).
 */
import { parseTotp, totpUri } from './totp.ts';

/** Tách CSV theo RFC 4180: dấu ngoặc kép, "" bên trong, xuống dòng trong ô, CRLF, BOM. */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  // bỏ dòng trống hoàn toàn
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Dấu phân cách: đếm trên dòng đầu (ngoài ngoặc kép) — phẩy, chấm phẩy hoặc tab. */
export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  let best = ',';
  let bestN = 0;
  for (const d of [',', ';', '\t']) {
    let n = 0;
    let q = false;
    for (const ch of first) {
      if (ch === '"') q = !q;
      else if (!q && ch === d) n++;
    }
    if (n > bestN) {
      best = d;
      bestN = n;
    }
  }
  return best;
}

type Field = 'title' | 'url' | 'user' | 'pass' | 'note' | 'totp' | 'type' | 'user2' | 'user3';

// tên cột (đã chuẩn hóa: chữ thường, bỏ dấu, bỏ khoảng trắng / gạch) → trường
const ALIASES: Record<Field, string[]> = {
  title: ['name', 'title', 'ten', 'tieude', 'account', 'item', 'itemname'],
  url: ['url', 'loginuri', 'uri', 'website', 'web', 'site', 'trangweb', 'diachi', 'link', 'loginurl', 'urls'],
  user: ['username', 'loginusername', 'login', 'user', 'email', 'tendangnhap', 'taikhoan', 'username1', 'userid'],
  pass: ['password', 'loginpassword', 'pass', 'matkhau', 'pwd'],
  note: ['note', 'notes', 'extra', 'comment', 'comments', 'ghichu', 'memo'],
  totp: ['totp', 'otpauth', 'logintotp', 'otp', 'otpsecret', 'otpurl', 'twofactorsecret'],
  type: ['type'],
  user2: ['username2'],
  user3: ['username3'],
};

function norm(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[\s_\-.]/g, '');
}

export type CsvSource =
  | 'Chrome'
  | 'Firefox'
  | 'Safari'
  | 'Bitwarden'
  | '1Password'
  | 'LastPass'
  | 'KeePass'
  | 'Dashlane'
  | 'CSV';

function guessSource(h: string[]): CsvSource {
  const has = (x: string) => h.includes(x);
  if (has('loginusername') && has('loginpassword')) return 'Bitwarden';
  if (has('httprealm') || has('formactionorigin')) return 'Firefox';
  if (has('username2') && has('otpsecret')) return 'Dashlane';
  if (has('grouping') && has('extra')) return 'LastPass';
  if (has('archived') && has('otpauth')) return '1Password';
  if (has('group') && has('title') && has('lastmodified')) return 'KeePass';
  if (has('otpauth') && has('title')) return 'Safari';
  if (h.join(',').startsWith('name,url,username,password')) return 'Chrome';
  return 'CSV';
}

export interface ImportedCred {
  title: string;
  user: string;
  pass: string;
  note: string;
  totp: string; // otpauth://… đã chuẩn hóa, '' = không có
}

export interface CsvImportResult {
  source: CsvSource;
  creds: ImportedCred[];
  /** dòng bị bỏ: không có cả tên đăng nhập lẫn mật khẩu, hoặc không phải mục đăng nhập */
  skipped: number;
  /** trùng nhau ngay trong file (cùng tên, tên đăng nhập, mật khẩu) — chỉ giữ 1 */
  duplicatesInFile: number;
}

export class CsvImportError extends Error {
  readonly kind: 'empty' | 'no-columns' | 'too-big';
  constructor(kind: 'empty' | 'no-columns' | 'too-big', message: string) {
    super(message);
    this.kind = kind;
  }
}

export const MAX_IMPORT_ROWS = 10_000;

function hostOf(url: string): string {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Đọc cả file CSV → danh sách tài khoản. Ném CsvImportError khi không đọc được. */
export function importCsv(text: string, labels = { site: 'Trang', badTotp: 'Mã 2 lớp (không đọc được)' }): CsvImportResult {
  if (!text.trim()) throw new CsvImportError('empty', 'empty');
  const rows = parseCsv(text, detectDelimiter(text));
  if (rows.length < 2) throw new CsvImportError('empty', 'empty');
  if (rows.length - 1 > MAX_IMPORT_ROWS) throw new CsvImportError('too-big', String(rows.length - 1));

  const header = rows[0].map(norm);
  const col: Partial<Record<Field, number>> = {};
  for (const f of Object.keys(ALIASES) as Field[]) {
    // ưu tiên đúng thứ tự alias (vd Bitwarden có cả "name" và "login_username")
    for (const a of ALIASES[f]) {
      const i = header.indexOf(a);
      if (i >= 0) {
        col[f] = i;
        break;
      }
    }
  }
  if (col.pass === undefined || (col.user === undefined && col.title === undefined && col.url === undefined)) {
    throw new CsvImportError('no-columns', header.join(','));
  }

  const get = (r: string[], f: Field) => (col[f] === undefined ? '' : (r[col[f] as number] ?? '').trim());
  const creds: ImportedCred[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let duplicatesInFile = 0;

  for (const r of rows.slice(1)) {
    const type = get(r, 'type').toLowerCase();
    // Bitwarden: chỉ lấy mục đăng nhập (bỏ ghi chú, thẻ, danh tính)
    if (type && type !== 'login') {
      skipped++;
      continue;
    }
    const url = get(r, 'url');
    const user = get(r, 'user') || get(r, 'user2') || get(r, 'user3');
    // mật khẩu giữ nguyên (kể cả dấu cách đầu / cuối) — chỉ bỏ \r thừa
    const pass = col.pass === undefined ? '' : (r[col.pass] ?? '').replace(/\r/g, '');
    if (!user && !pass) {
      skipped++;
      continue;
    }
    const title = (get(r, 'title') || hostOf(url) || url || user).slice(0, 200);
    const notes: string[] = [];
    if (url) notes.push(`${labels.site}: ${url}`);
    const rawNote = get(r, 'note');
    if (rawNote) notes.push(rawNote);

    let totp = '';
    const rawTotp = get(r, 'totp');
    if (rawTotp) {
      const cfg = parseTotp(rawTotp);
      // khóa base32 trơn (Bitwarden, KeePass) không có nhãn → lấy tên mục
      if (cfg) totp = totpUri(cfg.label || cfg.issuer ? cfg : { ...cfg, label: title });
      else notes.push(`${labels.badTotp}: ${rawTotp}`);
    }

    const key = credKey(title, user, pass);
    if (seen.has(key)) {
      duplicatesInFile++;
      continue;
    }
    seen.add(key);
    creds.push({ title, user, pass, note: notes.join('\n'), totp });
  }
  return { source: guessSource(header), creds, skipped, duplicatesInFile };
}

/** Khóa so trùng với mục đã có trong két: cùng tên đăng nhập + mật khẩu + (tên mục hoặc trang). */
export function credKey(title: string, user: string, pass: string): string {
  return `${title.trim().toLowerCase()}\u0000${user}\u0000${pass}`;
}
