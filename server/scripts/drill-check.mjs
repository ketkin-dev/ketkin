#!/usr/bin/env node
/**
 * Diễn tập khôi phục (backup.sh drill, bước 4): so bản vừa khôi phục với dữ liệu đang chạy.
 *
 *   node drill-check.mjs <thư mục data khôi phục> <thư mục data đang chạy> <giờ chụp bản sao lưu, ms>
 *
 * - File không đổi kể từ lúc chụp (mtime ≤ giờ chụp, cùng kích thước) → mã băm SHA-256 phải giống
 *   hệt. Khác = bản sao lưu hỏng → mã thoát 1.
 * - File đổi / xóa / mới sau lúc chụp: bình thường (người dùng vẫn ghi), chỉ đếm.
 * - Mọi két (vaults/*.json), tài khoản (accounts/*.json), bản lưu két (vault-backups/…/*.json)
 *   trong bản khôi phục phải đọc được JSON; két phải có rev và chỉ mục (đã mã hóa).
 * Chỉ đọc, không ghi gì. Không in tên tài khoản hay nội dung — chỉ số đếm.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const [restored, live, snapArg] = process.argv.slice(2);
const snapMs = Number(snapArg);
if (!restored || !live || !Number.isFinite(snapMs)) {
  console.error('Dùng: node drill-check.mjs <data khôi phục> <data đang chạy> <giờ chụp ms>');
  process.exit(2);
}

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
}

const n = { files: 0, bytes: 0, same: 0, mismatch: 0, changedSince: 0, goneSince: 0, newSince: 0, tmp: 0 };
const seen = new Set();
const mismatches = [];

for await (const f of walk(restored)) {
  const rel = path.relative(restored, f);
  if (rel.endsWith('.tmp')) {
    n.tmp++;
    continue;
  }
  seen.add(rel);
  const rs = await stat(f);
  n.files++;
  n.bytes += rs.size;
  let ls;
  try {
    ls = await stat(path.join(live, rel));
  } catch (e) {
    if (e.code === 'ENOENT') {
      n.goneSince++;
      continue;
    }
    throw e;
  }
  // ghi sau lúc chụp (hoặc đang ghi dở lúc chụp — lệch 2 giây cho chắc) → không so được
  if (ls.mtimeMs > snapMs - 2000 || ls.size !== rs.size) {
    n.changedSince++;
    continue;
  }
  if ((await sha256(f)) === (await sha256(path.join(live, rel)))) n.same++;
  else {
    n.mismatch++;
    if (mismatches.length < 10) mismatches.push(rel.split(path.sep).slice(0, 1).join('/') + '/…'); // chỉ thư mục đầu, không lộ mã tài khoản
  }
}
for await (const f of walk(live)) {
  const rel = path.relative(live, f);
  if (!rel.endsWith('.tmp') && !seen.has(rel)) n.newSince++;
}

// JSON đọc được
const json = { vaults: 0, accounts: 0, backups: 0, bad: [] };
async function checkJson(sub, onOk) {
  for await (const f of walk(path.join(restored, sub))) {
    if (!f.endsWith('.json')) continue;
    try {
      onOk(JSON.parse(await readFile(f, 'utf8')));
    } catch (e) {
      json.bad.push(`${sub}/… (${e instanceof Error ? e.message.slice(0, 60) : 'lỗi'})`);
    }
  }
}
await checkJson('vaults', (v) => {
  // server chỉ thấy rev + chỉ mục đã mã hóa (index), như routes/vault.js nhận vào
  if (!v || !Number.isSafeInteger(v.rev) || v.rev < 1) throw new Error('thiếu rev');
  if (!v.index || typeof v.index !== 'object') throw new Error('thiếu index');
  json.vaults++;
});
await checkJson('accounts', (a) => {
  if (!a || typeof a.pub !== 'string') throw new Error('thiếu pub');
  json.accounts++;
});
await checkJson('vault-backups', () => {
  json.backups++;
});

const mb = (b) => `${(b / 1024 / 1024).toFixed(1)} MB`;
console.log(`file trong bản khôi phục: ${n.files} (${mb(n.bytes)})${n.tmp ? `, bỏ ${n.tmp} file .tmp` : ''}`);
console.log(`  giống hệt dữ liệu đang chạy (SHA-256): ${n.same}`);
console.log(`  đã đổi sau lúc chụp (bình thường): ${n.changedSince}`);
console.log(`  đã xóa sau lúc chụp (bình thường): ${n.goneSince}`);
console.log(`  file mới sau lúc chụp, chưa có trong bản này (bình thường): ${n.newSince}`);
console.log(`  KHÁC dù không đổi sau lúc chụp: ${n.mismatch}${mismatches.length ? ` — ${mismatches.join(', ')}` : ''}`);
console.log(`két đọc được: ${json.vaults}, tài khoản: ${json.accounts}, bản lưu két: ${json.backups}`);
if (json.bad.length) console.log(`JSON HỎNG: ${json.bad.length} — ${json.bad.slice(0, 10).join(', ')}`);

const ok = n.mismatch === 0 && json.bad.length === 0 && n.files > 0;
console.log(ok ? 'SO SÁNH: ĐẠT' : 'SO SÁNH: KHÔNG ĐẠT');
process.exit(ok ? 0 : 1);
