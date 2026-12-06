/**
 * Đếm số lượt mở KetKin theo link nguồn (quảng cáo): t.me/KetKinAppBot?startapp=fb, ketkin.app/?src=fb.
 *
 *   POST /api/stats/open  { src: "fb" }  → 204
 *
 * CHỈ cộng một con số theo (nguồn, ngày). Không lưu tài khoản, ID Telegram, IP hay giờ mở; không
 * gắn với két của ai. Không có đường nào đọc số liệu qua mạng — xem trên VPS bằng
 * `node scripts/stats.mjs`. App tự chỉ gửi 1 lần cho mỗi nguồn trên mỗi máy.
 */
import express from 'express';
import fsp from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';

const SRC_RE = /^[a-z0-9_]{1,24}$/;
// tên trùng thuộc tính sẵn có của object JS (__proto__, constructor…): từ chối — dùng làm khóa
// object thường là sửa được prototype chung của cả tiến trình server (prototype pollution)
const reserved = (src) => src in Object.prototype || src === 'prototype';
const bag = () => Object.create(null);
// không để ai lấp đầy file bằng hàng nghìn tên nguồn bịa: quá số này thì gộp vào "khac"
const MAX_SOURCES = 200;
const KEEP_DAYS = 400;

const dir = () => join(config.dataDir, 'stats');
export const statsFile = () => join(dir(), 'opens.json');

/** { [nguồn]: { [YYYY-MM-DD]: số lượt } } — object KHÔNG có prototype */
let counts = bag();
let dirty = false;

const loaded = fsp
  .readFile(statsFile(), 'utf8')
  .then((s) => {
    const v = JSON.parse(s);
    if (!v || typeof v !== 'object') return;
    for (const [src, days] of Object.entries(v)) {
      if (!SRC_RE.test(src) || reserved(src) || !days || typeof days !== 'object') continue;
      counts[src] = bag();
      for (const [d, n] of Object.entries(days)) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isSafeInteger(n)) counts[src][d] = n;
    }
  })
  .catch(() => {
    /* chưa có số liệu */
  });

async function flush() {
  if (!dirty) return;
  dirty = false;
  // bỏ ngày quá cũ
  const oldest = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const days of Object.values(counts)) for (const d of Object.keys(days)) if (d < oldest) delete days[d];
  await fsp.mkdir(dir(), { recursive: true });
  const tmp = `${statsFile()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(counts));
  await fsp.rename(tmp, statsFile()); // cùng filesystem → atomic
}
setInterval(() => flush().catch((e) => console.error('stats flush', e?.message ?? e)), 60_000).unref();
// tắt server (systemd restart) thì ghi nốt phần chưa lưu
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => {
    flush()
      .catch(() => {})
      .finally(() => process.exit(0));
  });
}

const router = express.Router();

router.post('/open', rateLimit({ windowMs: 60_000, max: 10 }), express.json({ limit: '1kb' }), async (req, res) => {
  const raw = typeof req.body?.src === 'string' ? req.body.src.toLowerCase() : '';
  if (!SRC_RE.test(raw) || reserved(raw)) return res.status(400).json({ error: 'bad src' });
  await loaded;
  const src = Object.hasOwn(counts, raw) || Object.keys(counts).length < MAX_SOURCES ? raw : 'khac';
  const day = new Date().toISOString().slice(0, 10);
  const days = (counts[src] ??= bag());
  days[day] = (days[day] || 0) + 1;
  dirty = true;
  res.status(204).end();
});

export default router;
