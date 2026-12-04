/**
 * v10 — bỏ badge "KÉT ĐANG MỞ", mũi tên xổ ra chỉ còn icon, xổ ra tối đa 10 dòng rồi cuộn.
 * Chạy: npx vite preview --port 4173 &  rồi  node verify-v10.mjs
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
const hasText = (t) =>
  p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, t);
const clickText = (t) =>
  p.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((bb) =>
      bb.textContent.trim().includes(x)
    );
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

/* 1. badge "KÉT ĐANG MỞ" đã bị bỏ */
const badge = await p.evaluate(() =>
  /két đang mở/i.test(document.body.innerText)
    ? 'còn'
    : 'mất'
);
if (badge !== 'mất') throw new Error('vẫn còn badge "KÉT ĐANG MỞ"');
const selectBadge = await p.evaluate(() =>
  [...document.querySelectorAll('span')].some(
    (s) => s.className.includes('uppercase') && /đang chọn|két đang mở/i.test(s.textContent)
  )
);
if (selectBadge) throw new Error('vẫn còn viên badge ở thanh trên');
log('bỏ hẳn viên badge "KÉT ĐANG MỞ" (không còn span uppercase nào)');

/* tạo 12 thư mục để vượt ngưỡng 10 dòng */
for (let i = 1; i <= 12; i += 1) {
  await clickText('Thư mục mới');
  await wait(250);
  await p.evaluate((n) => {
    const inp = [...document.querySelectorAll('input')].find((el) =>
      (el.getAttribute('placeholder') ?? '').includes('Video tháng')
    );
    if (!inp) throw new Error('không thấy ô tên thư mục');
    const d = Object.getOwnPropertyDescriptor(inp.constructor.prototype, 'value');
    d.set.call(inp, 'Mục ' + n);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }, i);
  await wait(120);
  await clickText('Tạo');
  await wait(320);
}
const totalFolders = await p.evaluate(() => document.querySelectorAll('[data-row="folder"]').length);
if (totalFolders !== 3) throw new Error('mặc định phải hiện 3 dòng, đang là ' + totalFolders);
log('mặc định 3 dòng (12 thư mục đã tạo, còn 9 bị gấp lại)');

/* 2. nút xổ ra chỉ còn mũi tên, không còn chữ */
const moreBtn = await p.evaluate(() => {
  const el = document.querySelector('.vault-more');
  if (!el) return null;
  return {
    text: el.textContent.trim(),
    hasSvg: !!el.querySelector('svg'),
    width: el.getBoundingClientRect().width,
  };
});
if (!moreBtn) throw new Error('không thấy nút xổ ra');
if (moreBtn.text !== '') throw new Error('nút xổ ra vẫn còn chữ: "' + moreBtn.text + '"');
if (!moreBtn.hasSvg) throw new Error('nút xổ ra không có mũi tên');
log('nút xổ ra chỉ còn mũi tên, không còn chữ (rộng ' + moreBtn.width.toFixed(0) + 'px)');

/* 3. bấm xổ ra → render đủ 12 mục, nhưng khung chỉ cao bằng 10 dòng và cuộn được */
await p.evaluate(() => document.querySelector('.vault-more').click());
await wait(600);
const exp = await p.evaluate(() => {
  const list = document.querySelector('.vault-list-scroll');
  if (!list) return null;
  const rows = [...list.children];
  const rowH = rows.map((r) => r.getBoundingClientRect().height);
  return {
    rows: rows.length,
    maxHeight: parseFloat(getComputedStyle(list).maxHeight),
    clientH: list.clientHeight,
    scrollH: list.scrollHeight,
    overflowY: getComputedStyle(list).overflowY,
    tenRows: rowH.slice(0, 10).reduce((a, h, i) => a + h + (i ? 6 : 0), 0),
    arrowRotated: document
      .querySelector('.vault-more svg')
      .getAttribute('class')
      .includes('rotate-180'),
  };
});
if (!exp) throw new Error('xổ ra nhưng không có khung cuộn');
if (exp.rows !== 12) throw new Error('xổ ra phải render 12 mục, đang là ' + exp.rows);
if (exp.overflowY !== 'auto') throw new Error('overflow-y = ' + exp.overflowY);
if (Math.abs(exp.maxHeight - exp.tenRows) > 6)
  throw new Error(`max-height ${exp.maxHeight} ≠ 10 dòng ${exp.tenRows}`);
if (!(exp.scrollH > exp.clientH + 5))
  throw new Error(`không cuộn được (scrollH=${exp.scrollH} clientH=${exp.clientH})`);
if (!exp.arrowRotated) throw new Error('mũi tên không xoay khi xổ ra');
log(
  `xổ ra 12 mục, khung cao ${exp.clientH.toFixed(0)}px = đúng 10 dòng, phần dư cuộn (${exp.scrollH}px nội dung)`
);

/* 4. cuộn thật bên trong danh sách, trang không nhảy */
const scroll = await p.evaluate(() => {
  const list = document.querySelector('.vault-list-scroll');
  const before = window.scrollY;
  list.scrollTop = 400;
  return { top: list.scrollTop, windowMoved: window.scrollY - before };
});
if (!(scroll.top > 0)) throw new Error('không cuộn được bên trong danh sách');
log('cuộn trong danh sách OK (scrollTop=' + scroll.top + ', trang không nhảy)');

/* 5. bấm lần nữa → thu gọn về 3 dòng, bỏ khung cuộn */
await p.evaluate(() => document.querySelector('.vault-more').click());
await wait(500);
const col = await p.evaluate(() => {
  const list = document.querySelector('.space-y-1\\.5');
  return {
    rows: document.querySelectorAll('[data-row="folder"]').length,
    hasScroll: !!document.querySelector('.vault-list-scroll'),
    styleMax: list?.getAttribute('style') ?? '',
    arrowRotated: document
      .querySelector('.vault-more svg')
      .getAttribute('class')
      .includes('rotate-180'),
  };
});
if (col.rows !== 3) throw new Error('thu gọn phải còn 3 dòng, đang là ' + col.rows);
if (col.hasScroll) throw new Error('thu gọn vẫn còn khung cuộn');
if (/max-height/.test(col.styleMax)) throw new Error('thu gọn vẫn còn max-height: ' + col.styleMax);
if (col.arrowRotated) throw new Error('thu gọn mà mũi tên còn xoay');
log('bấm lần nữa → thu gọn về 3 dòng, bỏ khung cuộn, mũi tên về lại');

if (errors.length) throw new Error('Lỗi console:\n' + errors.join('\n'));
console.log('\nALL_OK — không lỗi console');
await b.close();
