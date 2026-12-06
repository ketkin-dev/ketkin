/**
 * Xem số người dùng và số lượt mở KetKin theo link nguồn (quảng cáo). Chạy trên VPS:
 *
 *   cd /opt/ketkin/app/server && node scripts/stats.mjs        # 7 ngày gần nhất
 *   node scripts/stats.mjs 30                                  # 30 ngày gần nhất
 *
 * Link nguồn: t.me/KetKinAppBot?startapp=<nguồn>  hoặc  https://ketkin.app/?src=<nguồn>
 * (nguồn: chữ thường a-z, số, dấu _, tối đa 24 ký tự — vd fb, tiktok, nhom_abc).
 * Mỗi máy chỉ được đếm 1 lần cho mỗi nguồn. Server ghi xuống đĩa mỗi phút → số có thể trễ ~1 phút.
 * Đọc cấu hình từ /etc/ketkin/server.env (đổi bằng ENV_FILE=...); dữ liệu ở /opt/ketkin/data
 * (đổi bằng DATA_DIR=... hoặc KETKIN_DATA_DIR=...).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: process.env.ENV_FILE || '/etc/ketkin/server.env' });
// server.env trên VPS thường không ghi DATA_DIR (systemd đặt riêng cho dịch vụ) → mặc định đúng chỗ
// dịch vụ ghi, giống backup.sh / audit-vps.sh; KHÔNG để rơi về ./data (thư mục khác, số sai).
if (!process.env.DATA_DIR) process.env.DATA_DIR = process.env.KETKIN_DATA_DIR || '/opt/ketkin/data';
const { config } = await import('../src/config.js');
const { statsFile } = await import('../src/routes/stats.js');

const days = Math.max(1, Math.min(400, Number(process.argv[2]) || 7));
const cutoff = Date.now() - days * 86400_000;

// ---- người dùng: chỉ dùng dữ liệu server vốn có (ngày tạo tài khoản, lúc két được ghi lần cuối) ----
async function times(dir, pick) {
  const out = [];
  for (const n of await fs.readdir(path.join(config.dataDir, dir)).catch(() => [])) {
    if (!n.endsWith('.json')) continue;
    const t = await pick(path.join(config.dataDir, dir, n)).catch(() => 0);
    out.push(t);
  }
  return out;
}
const created = await times('accounts', async (f) => Number(JSON.parse(await fs.readFile(f, 'utf8')).createdAt) || 0);
const written = await times('vaults', async (f) => (await fs.stat(f)).mtimeMs);
console.log(`Thư mục dữ liệu: ${config.dataDir}
`);
console.log('NGƯỜI DÙNG (mỗi két = 1 tài khoản)');
const row = (label, n) => console.log(`  ${label.padEnd(28)}${n}`);
row('tổng số két', created.length);
row(`két mới trong ${days} ngày`, created.filter((t) => t >= cutoff).length);
row(`két có ghi trong ${days} ngày`, written.filter((t) => t >= cutoff).length);
console.log('');

// ---- lượt mở theo link nguồn ----
let counts = {};
try {
  counts = JSON.parse(await fs.readFile(statsFile(), 'utf8'));
} catch {
  console.log('LINK NGUỒN: chưa có lượt mở nào.');
  process.exit(0);
}
console.log('LINK NGUỒN (mỗi máy đếm 1 lần cho mỗi nguồn)');

const since = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
const rows = Object.entries(counts)
  .map(([src, byDay]) => {
    const vals = Object.entries(byDay);
    return {
      src,
      recent: vals.filter(([d]) => d >= since).reduce((s, [, n]) => s + n, 0),
      total: vals.reduce((s, [, n]) => s + n, 0),
    };
  })
  .sort((a, b) => b.recent - a.recent || b.total - a.total);

const w = Math.max(6, ...rows.map((r) => r.src.length));
console.log(`${'nguồn'.padEnd(w)}  ${`${days} ngày`.padStart(8)}  ${'tất cả'.padStart(8)}`);
for (const r of rows) console.log(`${r.src.padEnd(w)}  ${String(r.recent).padStart(8)}  ${String(r.total).padStart(8)}`);
const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
console.log(`${'cộng'.padEnd(w)}  ${String(sum('recent')).padStart(8)}  ${String(sum('total')).padStart(8)}`);
process.exit(0);
