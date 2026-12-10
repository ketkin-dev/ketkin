/**
 * Xem số người dùng, số lượt mở KetKin theo link nguồn (quảng cáo) và phễu người dùng mới
 * (mở web → bấm sang Telegram → mở app → tạo két → lưu món đầu tiên). Chạy trên VPS:
 *
 *   cd /opt/ketkin/app/server && node scripts/stats.mjs        # 7 ngày gần nhất
 *   node scripts/stats.mjs 30                                  # 30 ngày gần nhất
 *
 * Link nguồn: t.me/KetKinAppBot?startapp=<nguồn>  hoặc  https://ketkin.app/?src=<nguồn>
 * (nguồn: chữ thường a-z, số, dấu _, tối đa 24 ký tự — vd fb, tiktok, nhom_abc).
 * Mỗi máy chỉ được đếm 1 lần cho mỗi nguồn / mỗi bước phễu. Server ghi xuống đĩa mỗi phút → số có thể trễ ~1 phút.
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
const { statsFile, stepFile, STEPS } = await import('../src/routes/stats.js');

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

const since = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
const readCounts = async (file) => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
};

// ---- lượt mở theo link nguồn ----
const counts = await readCounts(statsFile());
if (!counts) console.log('LINK NGUỒN: chưa có lượt mở nào.');
else {
  console.log('LINK NGUỒN (mỗi máy đếm 1 lần cho mỗi nguồn)');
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
}
console.log('');

// ---- phễu: mỗi máy đếm 1 lần cho mỗi bước ----
// Nguồn "w_fb" (từ web ?src=fb bấm sang Telegram) gộp vào "fb": web/cta đếm ở trình duyệt với
// tên fb, các bước trong Telegram mang tên w_fb — gộp lại mới ra một dòng cho kênh fb.
const channel = (src) => (src.startsWith('w_') ? src.slice(2) : src);
const funnel = {}; // kênh → bước → số lượt trong khoảng ngày
// D1: lượt "d1" của ngày D ứng với lượt "app" (lần đầu) của ngày D-1 → mẫu số là "app" trong
// khoảng lùi 1 ngày (bỏ hôm nay: người mới hôm nay chưa tới ngày hôm sau)
const today = new Date().toISOString().slice(0, 10);
const prevSince = new Date(Date.parse(since) - 86400_000).toISOString().slice(0, 10);
for (const step of STEPS) {
  const c = (await readCounts(stepFile(step))) ?? {};
  for (const [src, byDay] of Object.entries(c)) {
    const sum = (ok) => Object.entries(byDay).reduce((s, [d, v]) => (ok(d) ? s + v : s), 0);
    const n = sum((d) => d >= since);
    const prev = step === 'app' ? sum((d) => d >= prevSince && d < today) : 0;
    if (!n && !prev) continue;
    const ch = (funnel[channel(src)] ??= {});
    ch[step] = (ch[step] || 0) + n;
    if (prev) ch.appPrev = (ch.appPrev || 0) + prev;
  }
}
const chans = Object.keys(funnel).sort((a, b) => (funnel[b].app || 0) - (funnel[a].app || 0));
if (!chans.length) {
  console.log(`PHỄU: chưa có số liệu trong ${days} ngày.`);
  process.exit(0);
}
const LABEL = { web: 'web', cta: 'bấm', app: 'mở app', vault: 'tạo két', item: 'lưu', d1: 'hôm sau' };
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
console.log(`PHỄU ${days} NGÀY (mỗi máy 1 lần mỗi bước; web/bấm chỉ tính người vào bằng trình duyệt;
  D1 = quay lại hôm sau / mở app lần đầu của ngày trước đó)`);
const cw = Math.max(9, ...chans.map((c) => c.length));
const head = [...STEPS.map((s) => LABEL[s]), 'két/app', 'lưu/app', 'D1'];
console.log(`${'kênh'.padEnd(cw)}${head.map((h) => h.padStart(9)).join('')}`);
const line = (name, f) =>
  console.log(
    `${name.padEnd(cw)}${[...STEPS.map((s) => String(f[s] || 0)), pct(f.vault || 0, f.app || 0), pct(f.item || 0, f.app || 0), pct(f.d1 || 0, f.appPrev || 0)]
      .map((v) => v.padStart(9))
      .join('')}`
  );
const total = {};
for (const c of chans) {
  line(c, funnel[c]);
  for (const s of [...STEPS, 'appPrev']) total[s] = (total[s] || 0) + (funnel[c][s] || 0);
}
line('cộng', total);
process.exit(0);
