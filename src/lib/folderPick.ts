/**
 * Tải cả thư mục lên: lấy danh sách file kèm đường dẫn thư mục tương đối (vd "Ảnh/2024"),
 * từ hộp chọn thư mục (<input webkitdirectory>) hoặc từ kéo-thả thư mục trên máy tính.
 * Chỉ đọc file trên máy — chưa mã hóa, chưa gửi gì đi.
 */

export type PickedFile = { file: File; dir: string };

export class TooManyFiles extends Error {
  constructor() {
    super('too many files');
  }
}

/** Tối đa bấy nhiêu file cho một lần thêm thư mục — quá thì chia nhỏ ra. */
export const MAX_FOLDER_FILES = 1000;

/** File rác hệ điều hành tự sinh trong thư mục — không đưa vào két. */
export function isJunkFile(name: string): boolean {
  const n = name.toLowerCase();
  return n === '.ds_store' || n === 'thumbs.db' || n === 'desktop.ini' || n.startsWith('._');
}

/** "a//b/./c/" → "a/b/c"; bỏ "..", đoạn rỗng. */
export function cleanDir(path: string): string {
  return path
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .join('/');
}

function dirOf(relPath: string): string {
  const parts = relPath.split('/');
  parts.pop();
  return cleanDir(parts.join('/'));
}

/** Hộp chọn thư mục: mỗi file có webkitRelativePath dạng "TênThưMục/con/file.ext". */
export function fromFolderInput(files: FileList | File[]): PickedFile[] {
  return Array.from(files)
    .filter((f) => !isJunkFile(f.name))
    .map((f) => ({ file: f, dir: dirOf(f.webkitRelativePath || '') }));
}

/** Trình duyệt có hộp chọn cả thư mục không (iPhone / iPad: không; Telegram điện thoại: không). */
export function canPickFolder(mobileTelegram: boolean): boolean {
  if (mobileTelegram || typeof document === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return false;
  return 'webkitdirectory' in HTMLInputElement.prototype;
}

function readAll(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  // readEntries trả từng đợt (Chrome: 100 mục / lần) — gọi tới khi rỗng
  return new Promise((resolve, reject) => {
    const out: FileSystemEntry[] = [];
    const next = () =>
      reader.readEntries((batch) => {
        if (!batch.length) return resolve(out);
        out.push(...batch);
        next();
      }, reject);
    next();
  });
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/**
 * Kéo-thả: nếu có thư mục trong đồ được thả → đi hết cây thư mục, trả file kèm đường dẫn.
 * Không có thư mục nào → null (người gọi xử lý như thả file thường).
 * Phải gọi NGAY trong sự kiện drop: danh sách mục chỉ đọc được trước lần await đầu tiên.
 * Đếm quá `limit` file thì dừng sớm và ném lỗi TooManyFiles.
 */
export async function fromDrop(dt: DataTransfer, limit = MAX_FOLDER_FILES): Promise<PickedFile[] | null> {
  const entries = Array.from(dt.items ?? [])
    .filter((i) => i.kind === 'file')
    .map((i) => (typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null));
  if (!entries.some((e) => e?.isDirectory)) return null;

  const out: PickedFile[] = [];
  const walk = async (entry: FileSystemEntry, dir: string): Promise<void> => {
    if (entry.isFile) {
      if (isJunkFile(entry.name)) return;
      if (out.length >= limit) throw new TooManyFiles();
      out.push({ file: await entryFile(entry as FileSystemFileEntry), dir });
      return;
    }
    if (entry.isDirectory) {
      const sub = cleanDir(dir ? `${dir}/${entry.name}` : entry.name);
      for (const child of await readAll((entry as FileSystemDirectoryEntry).createReader())) {
        await walk(child, sub);
      }
    }
  };
  for (const e of entries) if (e) await walk(e, '');
  return out;
}
