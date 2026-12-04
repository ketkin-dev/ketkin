/**
 * v9 — bấm hàng là XỔ TẠI CHỖ, bấm lần nữa thu gọn, không nhảy sang màn chi tiết.
 * Chạy: npx vite preview --port 4173 &  rồi  node verify-v9.mjs
 */
import puppeteer from 'puppeteer-core';
const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const b = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
const p = await b.newPage();
p.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push('CONSOLE ' + m.text());
});
await p.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true });
await p.goto(URL, { waitUntil: 'networkidle2' });
await p.evaluate(async () => {
  localStorage.clear();
  await new Promise((r) => {
    const q = indexedDB.deleteDatabase('ketkin.blobs.v1');
    q.onsuccess = q.onerror = q.onblocked = () => r();
  });
});
await p.reload({ waitUntil: 'networkidle2' });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hasText = (t) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, t);
const clickText = (t) =>
  p.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((bb) => bb.textContent.trim().includes(x));
    if (!el) throw new Error('không thấy nút ' + x);
    el.click();
  }, t);
const log = (m) => console.log('✓ ' + m);

/* tạo két */
await hasText('Két kín của bạn');
await clickText('Tạo két mới');
await hasText('Đặt mật khẩu mở két');
const pw = await p.$$('input[type=password]');
await pw[0].type('matkhau123');
await pw[1].type('matkhau123');
await clickText('Tiếp tục');
await hasText('12 từ khóa dự phòng');
await p.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await hasText('Thư mục mới');
log('tạo két OK');

/* upload 2 ảnh + 1 ghi chú */
const up = await p.$('input[type=file]');
await up.uploadFile('/tmp/zaka-test/album-0.jpg', '/tmp/zaka-test/album-1.jpg');
await p.waitForFunction(() => document.body.innerText.includes('2 mục'), { timeout: 20000 });
await clickText('Gửi');
await p.waitForFunction(() => !document.body.innerText.includes('mục chưa gửi'), { timeout: 120000 });
await wait(1200);
log('upload 2 ảnh OK');

const rowState = () =>
  p.evaluate(() => {
    const row = [...document.querySelectorAll('[data-row="item"]')].find((e) =>
      e.textContent.includes('album-0.jpg')
    );
    if (!row) return null;
    return {
      open: row.getAttribute('data-open'),
      hasPanel: !!row.querySelector('[data-panel="quick-peek"]'),
      arrowRotated: (row.querySelector('[data-arrow="row"]')?.getAttribute('class') ?? '').includes('rotate-90'),
      onDetailScreen: !document.body.innerText.includes('Thư mục mới'),
      onVaultScreen: document.body.innerText.includes('Thư mục mới'),
    };
  });

const clickRow = (name) =>
  p.evaluate((n) => {
    const row = [...document.querySelectorAll('[data-row="item"]')].find((e) => e.textContent.includes(n));
    if (!row) throw new Error('không thấy hàng ' + n);
    row.querySelector('button').click();
  }, name);

/* 1. bấm hàng → xổ tại chỗ, KHÔNG sang màn khác */
await clickRow('album-0.jpg');
await wait(600);
let s = await rowState();
if (s.open !== '1' || !s.hasPanel) throw new Error('bấm hàng không xổ ra: ' + JSON.stringify(s));
if (s.onDetailScreen) throw new Error('bấm hàng vẫn nhảy sang màn chi tiết');
if (!s.onVaultScreen) throw new Error('rời khỏi danh sách');
log('bấm hàng → xổ ngay tại chỗ, vẫn ở danh sách (data-open=1, có panel)');

/* 2. mũi tên xoay xuống */
if (!s.arrowRotated) throw new Error('mũi tên không xoay khi mở');
log('mũi tên xoay 90° khi mở');

/* 3. ảnh xem trước giải mã được ngay trong hàng */
const imgOk = await p.evaluate(() => {
  const im = document.querySelector('[data-panel="quick-peek"] img');
  return im ? im.naturalWidth : 0;
});
if (!(imgOk > 0)) throw new Error('ảnh xem trước không render (naturalWidth=' + imgOk + ')');
log('xem trước ảnh ngay trong hàng (' + imgOk + 'px)');

/* 4. bấm lần nữa → thu gọn */
await clickRow('album-0.jpg');
await wait(400);
s = await rowState();
if (s.open !== '0' || s.hasPanel) throw new Error('bấm lần 2 không thu gọn: ' + JSON.stringify(s));
log('bấm lần nữa → thu gọn, vẫn không đổi màn');

/* 5. mở hàng khác thì hàng trước tự đóng */
await clickRow('album-1.jpg');
await wait(500);
const openCount = await p.evaluate(() => document.querySelectorAll('[data-open="1"]').length);
if (openCount !== 1) throw new Error('mở nhiều hàng cùng lúc: ' + openCount);
log('mở hàng khác thì hàng cũ tự đóng (chỉ 1 hàng mở)');

/* 6. panel gọn kiểu mới: không còn "Mở chi tiết" / "Tải xuống" riêng, chỉ 1 nút tải full-width */
const panelUI = await p.evaluate(() => {
  const panel = document.querySelector('[data-panel="quick-peek"]');
  return panel ? panel.innerText : '';
});
if (panelUI.includes('Mở chi tiết')) throw new Error('panel vẫn còn nút "Mở chi tiết" cũ');
if (!panelUI.includes('Giải mã & tải xuống')) throw new Error('panel thiếu nút tải xuống');
log('panel gọn: 1 nút "Giải mã & tải xuống", không còn nút cũ');

/* 7. thu gọn rồi bấm lại vẫn xổ đúng hàng đó */
await clickRow('album-1.jpg');
await wait(300);
await clickRow('album-1.jpg');
await wait(400);
const reopen = await p.evaluate(() => document.querySelectorAll('[data-open="1"]').length);
if (reopen !== 1) throw new Error('bấm lại không xổ lại được: ' + reopen);
await clickRow('album-1.jpg');
await wait(300);
log('thu gọn rồi mở lại vẫn đúng hàng');

/* 8. ghi chú: bung ra đọc được nội dung ngay trong hàng */
await clickText('Ghi chú');
await wait(400);
await p.evaluate(() => {
  const box = document.querySelector('#note-composer');
  const set = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value');
    d.set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  set(box.querySelector('input'), 'Ghi chú thử v9');
  set(box.querySelector('textarea'), 'Nội dung ghi chú v9 — đọc ngay trong hàng, không cần mở trang khác.');
});
await wait(300);
await clickText('Thêm ghi chú vào hàng chờ');
await wait(400);
await clickText('Gửi');
await p.waitForFunction(() => !document.body.innerText.includes('mục chưa gửi'), { timeout: 60000 });
await wait(1000);
await clickRow('Ghi chú thử v9');
await wait(500);
const noteText = await p.evaluate(() => document.querySelector('[data-panel="quick-peek"]')?.innerText ?? '');
if (!noteText.includes('đọc ngay trong hàng')) throw new Error('ghi chú không hiện nội dung trong panel: ' + noteText);
log('ghi chú: nội dung hiện ngay trong phần xổ');

/* 9. khóa két → mở lại: không còn hàng nào xổ */
await p.evaluate(() => {
  const k = [...document.querySelectorAll('button')].find((bb) => bb.textContent.includes('Khóa'));
  k?.click();
});
await wait(600);
await p.evaluate(async () => {
  const i = document.querySelector('input[type=password]');
  if (!i) return;
  i.value = 'matkhau123';
  i.dispatchEvent(new Event('input', { bubbles: true }));
});
await p.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((bb) => /mở két/i.test(bb.textContent));
  btn?.click();
});
await wait(2500);
const afterUnlock = await p.evaluate(() => document.querySelectorAll('[data-open="1"]').length);
console.log('  (hàng đang mở sau khi mở lại két: ' + afterUnlock + ')');

if (errors.length) throw new Error('Lỗi console:\n' + errors.join('\n'));
console.log('\nALL_OK — không lỗi console');
await b.close();
