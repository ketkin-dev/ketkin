/**
 * Thư mục lưu file đã giải mã (Telegram Desktop): chọn một lần, các lần sau lưu thẳng vào đó.
 *
 * Lưu "tay cầm" thư mục (FileSystemDirectoryHandle) trong một IndexedDB riêng, chỉ trên máy này.
 * Tay cầm không chứa nội dung két, chỉ là quyền trỏ tới thư mục người dùng đã chọn. Trình duyệt
 * vẫn giữ quyền ghi: mở lại app thì cần một cú bấm để cho phép lại (requestPermission).
 */

const DB = 'ketkin-savedir';
const STORE = 'h';
const KEY = 'dir';

type PermMode = { mode: 'readwrite' };
type PermHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: PermMode) => Promise<PermissionState>;
  requestPermission?: (o: PermMode) => Promise<PermissionState>;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = op(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function loadSaveDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const h = await run('readonly', (s) => s.get(KEY));
    return h && typeof h === 'object' && (h as FileSystemHandle).kind === 'directory' ? (h as FileSystemDirectoryHandle) : null;
  } catch {
    return null;
  }
}

export async function storeSaveDir(h: FileSystemDirectoryHandle): Promise<void> {
  try {
    await run('readwrite', (s) => s.put(h, KEY));
  } catch {
    /* không nhớ được thì lần sau hỏi lại — không sao */
  }
}

export async function forgetSaveDir(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY));
  } catch {
    /* bỏ qua */
  }
}

/** Đã được ghi vào thư mục này chưa; ask = true thì hỏi người dùng (phải gọi từ một cú bấm). */
export async function canWrite(h: FileSystemDirectoryHandle, ask: boolean): Promise<boolean> {
  const p = h as PermHandle;
  try {
    if ((await p.queryPermission?.({ mode: 'readwrite' })) === 'granted') return true;
    if (ask && p.requestPermission) return (await p.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    /* thư mục đã bị xóa / đổi tên… */
  }
  return false;
}
