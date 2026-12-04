import puppeteer from 'puppeteer-core';

const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const errors = [];

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text() + ' @ ' + JSON.stringify(m.location()));
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 1280, height: 1000 });
await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(async () => {
  localStorage.clear();
  await new Promise((res) => {
    const r = indexedDB.deleteDatabase('ketkin.blobs.v1');
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
});
await page.reload({ waitUntil: 'networkidle2' });

const hasText = (t) =>
  page.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 25000 }, t);
const clickText = (t) =>
  page.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
    if (!el) throw new Error('không thấy nút: ' + x);
    el.click();
  }, t);
const log = (s) => console.log('✓ ' + s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- tạo két ---------- */
await hasText('Két kín của bạn');
await clickText('Tạo két mới');
await hasText('Đặt mật khẩu mở két');
const pwInputs = await page.$$('input[type=password]');
await pwInputs[0].type('matkhau123');
await pwInputs[1].type('matkhau123');
await clickText('Tiếp tục');
await hasText('12 từ khóa dự phòng');
const seed = await page.evaluate(() => {
  const t = document.body.innerText;
  const m = t.match(/([a-z]+ ){11}[a-z]+/);
  return m ? m[0] : '';
});
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), {
  timeout: 25000,
});
log('tạo két xong');

/* ---------- 4 thư mục ---------- */
for (const name of ['Album A', 'Album B', 'Album C', 'Album D']) {
  await clickText('Thư mục mới');
  await page.waitForSelector('input[placeholder^="Ví dụ"]', { timeout: 10000 });
  await page.click('input[placeholder^="Ví dụ"]');
  await page.type('input[placeholder^="Ví dụ"]', name);
  await clickText('Tạo');
  // danh sách gọn 3 dòng nên thư mục thứ 4 sẽ bị ẩn — chờ form đóng là đủ
  await page.waitForFunction(
    () => !document.querySelector('input[placeholder^="Ví dụ"]'),
    { timeout: 10000 }
  );
  await wait(200);
  console.log('  · tạo ' + name);
}
await wait(400);
log('tạo 4 thư mục');

/* ---------- upload 3 ảnh ---------- */
const up = await page.$('input[type=file]');
await up.uploadFile(
  '/tmp/zaka-test/pho-0.jpg',
  '/tmp/zaka-test/pho-1.jpg',
  '/tmp/zaka-test/pho-2.jpg'
);
await page.waitForFunction(() => document.body.innerText.includes('3 mục'), { timeout: 20000 });
await clickText('Gửi');
await page.waitForFunction(() => !document.body.innerText.includes('mục chưa gửi'), {
  timeout: 90000,
});
await wait(600);
log('upload 3 ảnh xong');

/* ---------- 1) danh sách gọn: 3 dòng + mũi tên ---------- */
const collapsed = await page.evaluate(() => {
  const body = document.body.innerText;
  const btns = [...document.querySelectorAll('button')].map((b) => b.textContent.trim());
  const rows = document.querySelectorAll('[data-row]').length;
  return {
    hasExpand: btns.some((b) => b.startsWith('Xổ ra')),
    expandLabel: btns.find((b) => b.startsWith('Xổ ra')) ?? '',
    rows,
    thumbs: document.querySelectorAll('img[src^="data:image"]').length,
    body,
  };
});
if (!collapsed.hasExpand) throw new Error('không thấy nút xổ ra: ' + collapsed.expandLabel);
if (!/Xổ ra 4 mục còn lại/.test(collapsed.expandLabel))
  throw new Error('nhãn sai: ' + collapsed.expandLabel);
if (collapsed.rows !== 3)
  throw new Error('phải hiện đúng 3 dòng, đang là ' + collapsed.rows);
log('mặc định chỉ 3 dòng, nút "Xổ ra 4 mục còn lại" (7 mục)');


await clickText('Xổ ra');
await wait(1500);
await clickText('Xuất');
await wait(1200);
await page.screenshot({ path: '/tmp/zaka-shot/export-inline-desktop.png' });

// bấm 1 nhãn để tick 1 file
await page.evaluate(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('pho-1.jpg')); b && b.click(); });
await wait(600);
await page.screenshot({ path: '/tmp/zaka-shot/export-inline-ticked.png' });

const m = await browser.newPage();
await m.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await m.goto(URL, { waitUntil: 'networkidle2' });
await m.evaluate(() => { localStorage.clear(); });
await m.reload({ waitUntil: 'networkidle2' });
await m.screenshot({ path: '/tmp/zaka-shot/export-inline-mobile-welcome.png' });
await browser.close();
console.log('SHOTS_OK');
