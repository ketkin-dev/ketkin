#!/usr/bin/env node
// KetKin — kiểm tra một bản phát hành theo danh sách mã băm đã công bố.
// Không phụ thuộc thư viện nào, không cần cài đặt: chỉ Node >= 20. Cố ý ngắn để ai cũng đọc hết được.
//
//   node verify-release.mjs --manifest <file|https://…> --url https://app.example.com [--root <hex>]
//   node verify-release.mjs --manifest <file|https://…> --dir dist                     [--root <hex>]
//
//   --manifest  release-manifest.json lấy từ NƠI CÔNG BỐ (kho mã/nhật ký công khai),
//               KHÔNG lấy từ chính máy chủ đang kiểm tra. Mặc định: release/release-manifest.json
//   --root      root hash bạn đọc được ở nơi công bố độc lập (nên có — để chắc manifest không bị tráo)
//   --url       địa chỉ app đang chạy: tải từng file và so mã băm
//   --dir       thư mục build bạn tự dựng lại từ mã nguồn: so từng file, báo cả file thừa
//   --verbose   in cả từng file khớp (mặc định chỉ in file sai)
//
// Mã thoát: 0 = khớp hoàn toàn, 1 = có sai lệch, 2 = dùng sai tham số.

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? true : (all[i + 1] ?? true)]);
    return acc;
  }, [])
);
if (args.help || (!args.url && !args.dir)) {
  console.log('Dùng: node verify-release.mjs --manifest <file|url> (--url <app> | --dir <thư mục>) [--root <hex>]');
  process.exit(args.help ? 0 : 2);
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const byteOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const HEX64 = /^[0-9a-f]{64}$/;
let failed = 0;
const ok = (msg) => console.log(`  ĐÚNG  ${msg}`);
const bad = (msg) => (failed++, console.log(`  SAI   ${msg}`));
const note = (msg) => console.log(`  lưu ý ${msg}`);
let matched = 0; // file khớp: chỉ in từng dòng khi có --verbose
const okFile = (p) => (matched++, args.verbose && ok(p));

// ---------- 1. manifest: tự tính lại root, không tin trường root có sẵn ----------
const src = args.manifest && args.manifest !== true ? args.manifest : 'release/release-manifest.json';
const manifestText = /^https?:\/\//.test(src)
  ? await (await fetch(src, { cache: 'no-store', credentials: 'omit' })).text()
  : await readFile(src, 'utf8');
const manifest = JSON.parse(manifestText.replace(/^\uFEFF/, '')); // file lưu bằng Notepad/PowerShell hay kèm BOM
if (manifest.format !== 'ketkin-release/1' || !Array.isArray(manifest.files)) {
  console.error('Không phải manifest ketkin-release/1');
  process.exit(2);
}
const files = manifest.files;
const paths = files.map((f) => f.path);
const sorted = [...paths].sort(byteOrder);
const shapeOk =
  files.every((f) => typeof f.path === 'string' && HEX64.test(f.sha256) && Number.isInteger(f.bytes)) &&
  paths.every((p, i) => p === sorted[i] && p !== sorted[i - 1] && !p.startsWith('/') && !p.split('/').includes('..'));
const root = sha256(files.map((f) => `${f.sha256}  ${f.path}\n`).join(''));

console.log(`\nManifest: ${src}`);
console.log(`  phiên bản ${manifest.version}${manifest.commit ? `, commit ${manifest.commit}` : ''}, ${files.length} file`);
console.log(`  root tự tính: ${root}\n`);
if (!shapeOk) bad('manifest sai định dạng (đường dẫn trùng/không xếp thứ tự/có "..", hoặc mã băm không hợp lệ)');
if (root === manifest.root) ok('root trong manifest khớp danh sách file');
else bad(`root trong manifest (${manifest.root}) KHÔNG khớp danh sách file`);
if (typeof args.root === 'string') {
  if (args.root.toLowerCase() === root) ok('root khớp giá trị --root bạn đưa vào');
  else bad(`root KHÔNG khớp --root ${args.root}`);
} else note('không có --root: hãy so root ở trên với nơi công bố độc lập');

// ---------- 2a. so với thư mục build tự dựng ----------
if (typeof args.dir === 'string') {
  console.log(`\nThư mục: ${args.dir}`);
  const onDisk = (await readdir(args.dir, { withFileTypes: true, recursive: true }))
    .filter((d) => d.isFile())
    .map((d) => relative(args.dir, join(d.parentPath, d.name)).split(sep).join('/'))
    .sort(byteOrder);
  const want = new Map(files.map((f) => [f.path, f]));
  for (const p of onDisk) {
    const f = want.get(p);
    if (!f) {
      bad(`${p}: có trong thư mục nhưng KHÔNG có trong manifest`);
      continue;
    }
    want.delete(p);
    const buf = await readFile(join(args.dir, p));
    if (sha256(buf) === f.sha256 && buf.length === f.bytes) okFile(p);
    else bad(`${p}: mã băm khác (${buf.length} byte, mong đợi ${f.bytes})`);
  }
  for (const p of want.keys()) bad(`${p}: thiếu trong thư mục`);
}

// ---------- 2b. so với app đang chạy ----------
if (typeof args.url === 'string') {
  const base = new URL(args.url);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  console.log(`\nĐịa chỉ: ${base.href}`);
  if (base.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
    bad('không phải https — ai đứng giữa cũng sửa được file');
  }

  const get = async (path) => {
    const res = await fetch(new URL(path, base), { cache: 'no-store', credentials: 'omit', redirect: 'follow' });
    return { res, buf: Buffer.from(await res.arrayBuffer()) };
  };

  // index.html là thứ người dùng thật nhận khi mở địa chỉ gốc — kiểm tra cả "/" lẫn "/index.html"
  const entry = await get('');
  const idx = files.find((f) => f.path === 'index.html');
  const entryOk = !!idx && sha256(entry.buf) === idx.sha256;
  if (!idx) bad('manifest không có index.html');
  else if (entryOk) ok('/ (trang mở app) = index.html');
  else bad(`/ (trang mở app): mã băm khác index.html (${entry.res.status}, ${entry.buf.length} byte)`);
  if (entry.res.headers.get('set-cookie')) note('trang gốc đặt cookie — host tĩnh không nên có cookie (để không phân biệt được ai đang tải)');
  if (!/frame-ancestors/.test(entry.res.headers.get('content-security-policy') ?? '')) {
    note('chưa có header CSP frame-ancestors (xem RELEASE.md)');
  }

  // Trang gốc chưa phải bản này (thường là bản mới còn đang deploy) thì KHÔNG tải tiếp các file
  // assets/: tên của chúng chưa tồn tại, Cloudflare Pages trả index.html (HTTP 200) kèm header
  // "immutable" cho đường dẫn lạ, và bộ đệm Cloudflare có thể giữ bản trả nhầm đó cho người dùng
  // thật trong vùng ấy — app hỏng tới khi xóa bộ đệm.
  const queue = entryOk ? [...files] : [];
  if (!entryOk && idx) note('trang gốc chưa phải bản này: không tải các file còn lại (tránh làm hỏng bộ đệm Cloudflare)');
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let f; (f = queue.shift()); ) {
        try {
          const { res, buf } = await get(f.path);
          // 404.html là trang báo "không có trang này": host được phát nó kèm mã 404, miễn đúng từng byte
          if (!res.ok && !(f.path === '404.html' && res.status === 404)) bad(`${f.path}: HTTP ${res.status}`);
          else if (sha256(buf) === f.sha256 && buf.length === f.bytes) okFile(f.path);
          else if (f.path !== 'index.html' && sha256(buf) === idx?.sha256) {
            bad(`${f.path}: máy chủ trả index.html thay cho file này — bộ đệm Cloudflare giữ bản trả nhầm lúc file chưa có; xóa bộ đệm (Purge) đúng địa chỉ này`);
          } else bad(`${f.path}: mã băm khác (${buf.length} byte, mong đợi ${f.bytes})`);
        } catch (e) {
          bad(`${f.path}: không tải được (${e.message})`);
        }
      }
    })
  );
  note('chỉ chứng minh được những gì máy chủ trả cho LẦN TẢI NÀY từ máy bạn (xem "Giới hạn" trong RELEASE.md)');
}

if (args.url || args.dir) console.log(`  ${matched}/${files.length} file khớp mã băm`);
console.log(failed ? `\nKẾT QUẢ: ${failed} chỗ SAI — KHÔNG phải bản đã công bố.\n` : '\nKẾT QUẢ: khớp hoàn toàn.\n');
process.exit(failed ? 1 : 0);
