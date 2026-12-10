/**
 * Bộ đếm ẩn danh cho link nguồn (quảng cáo) và phễu người dùng mới.
 *
 *   POST /api/stats/open  { src: "fb" }                → 204   mở app từ link có nguồn
 *   POST /api/stats/step  { step: "vault", src: "fb" } → 204   một bước của phễu (STEPS)
 *
 * CHỈ cộng một con số theo (nguồn, ngày) — mỗi bước một file. Không lưu tài khoản, ID Telegram,
 * IP hay giờ; không gắn với két của ai. Không có đường nào đọc số liệu qua mạng — xem trên VPS
 * bằng `node scripts/stats.mjs`. App tự chỉ gửi 1 lần cho mỗi nguồn / mỗi bước trên mỗi máy.
 * /step nhận cả thân text/plain (navigator.sendBeacon — không cần hỏi CORS trước).
 */
import express from 'express';
import fsp from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.js';
import { rateLimit } from '../rateLimit.js';

export const SRC_RE = /^[a-z0-9_]{1,24}$/;
/**
 * Các bước của phễu, theo thứ tự:
 *   web   — mở trang giới thiệu ketkin.app (trình duyệt)
 *   cta   — bấm nút mở KetKin trong Telegram trên trang giới thiệu
 *   app   — vào màn két lần đầu trên máy đó (Telegram, hoặc trình duyệt sau trang giới thiệu)
 *   vault — tạo két mới xong
 *   item  — lưu được ghi chú / mật khẩu / file đầu tiên
 *   d1    — vào lại màn két đúng ngày hôm sau (theo giờ UTC) ngày vào lần đầu
 */
export const STEPS = ['web', 'cta', 'app', 'vault', 'item', 'd1'];
/** nguồn khi người dùng vào thẳng, không qua link có nguồn */
export const DIRECT = 'truc_tiep';
// tên trùng thuộc tính sẵn có của object JS (__proto__, constructor…): từ chối — dùng làm khóa
// object thường là sửa được prototype chung của cả tiến trình server (prototype pollution)
const reserved = (src) => src in Object.prototype || src === 'prototype';
const bag = () => Object.create(null);
// không để ai lấp đầy file bằng hàng nghìn tên nguồn bịa: quá số này thì gộp vào "khac"
const MAX_SOURCES = 200;
const KEEP_DAYS = 400;

const dir = () => join(config.dataDir, 'stats');
export const statsFile = () => join(dir(), 'opens.json');
export const stepFile = (step) => join(dir(), `step-${step}.json`);

/** Một bộ đếm { [nguồn]: { [YYYY-MM-DD]: số lượt } } ghi ở `file` — object KHÔNG có prototype. */
function counter(file) {
  const counts = bag();
  let dirty = false;
  const loaded = fsp
    .readFile(file, 'utf8')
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

  return {
    async add(raw) {
      await loaded;
      const src = Object.hasOwn(counts, raw) || Object.keys(counts).length < MAX_SOURCES ? raw : 'khac';
      const day = new Date().toISOString().slice(0, 10);
      const days = (counts[src] ??= bag());
      days[day] = (days[day] || 0) + 1;
      dirty = true;
    },
    async flush() {
      if (!dirty) return;
      dirty = false;
      // bỏ ngày quá cũ
      const oldest = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
      for (const days of Object.values(counts)) for (const d of Object.keys(days)) if (d < oldest) delete days[d];
      await fsp.mkdir(dir(), { recursive: true });
      const tmp = `${file}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(counts));
      await fsp.rename(tmp, file); // cùng filesystem → atomic
    },
  };
}

const opens = counter(statsFile());
const steps = Object.fromEntries(STEPS.map((s) => [s, counter(stepFile(s))]));
const all = [opens, ...Object.values(steps)];

const flushAll = () => Promise.all(all.map((c) => c.flush().catch((e) => console.error('stats flush', e?.message ?? e))));
setInterval(flushAll, 60_000).unref();
// tắt server (systemd restart) thì ghi nốt phần chưa lưu
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => {
    flushAll().finally(() => process.exit(0));
  });
}

const okSrc = (s) => SRC_RE.test(s) && !reserved(s);

const router = express.Router();

router.post('/open', rateLimit({ windowMs: 60_000, max: 10 }), express.json({ limit: '1kb' }), async (req, res) => {
  const raw = typeof req.body?.src === 'string' ? req.body.src.toLowerCase() : '';
  if (!okSrc(raw)) return res.status(400).json({ error: 'bad src' });
  await opens.add(raw);
  res.status(204).end();
});

router.post('/step', rateLimit({ windowMs: 60_000, max: 10 }), express.text({ type: () => true, limit: '1kb' }), async (req, res) => {
  let body = {};
  try {
    body = JSON.parse(typeof req.body === 'string' ? req.body : '');
  } catch {
    /* thân hỏng → kiểm dưới */
  }
  const step = typeof body?.step === 'string' ? body.step : '';
  const raw = typeof body?.src === 'string' && body.src ? body.src.toLowerCase() : DIRECT;
  if (!STEPS.includes(step) || !okSrc(raw)) return res.status(400).json({ error: 'bad step' });
  await steps[step].add(raw);
  res.status(204).end();
});

export default router;
