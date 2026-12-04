import puppeteer from 'puppeteer-core';

const URL = 'http://127.0.0.1:4173';
const errors = [];

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.setViewport({ width: 1280, height: 1000 });
await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle2' });

const hasText = (t) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, t);
const waitBtn = (t) =>
  page.waitForFunction(
    (x) => [...document.querySelectorAll('button')].some((b) => b.textContent.includes(x)),
    { timeout: 25000 },
    t
  );
const clickText = (t) =>
  page.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
    if (!el) throw new Error('không thấy nút: ' + x);
    el.click();
  }, t);
const log = (s) => console.log('✓ ' + s);

await hasText('Két kín của bạn');
log('mở trang, thấy màn hình chào');

await clickText('Tạo két mới');
await hasText('Đặt mật khẩu mở két');
const pwInputs = await page.$$('input[type=password]');
await pwInputs[0].type('matkhau123');
await pwInputs[1].type('matkhau123');
await clickText('Tiếp tục');
await hasText('12 từ khóa dự phòng');
log('tạo két → hiện 12 từ');

const seed = await page.evaluate(() => {
  const cell = document.querySelector('.grid-cols-3');
  return [...cell.children]
    .map((c) => c.querySelectorAll('span')[1]?.textContent?.trim())
    .filter(Boolean)
    .join(' ');
});
if (seed.split(' ').length !== 12) throw new Error('seed không đủ 12 từ: ' + seed);
log('seed 12 từ: ' + seed);

await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await waitBtn('Thêm mục');
log('vào két được (PBKDF2 600k chạy trên máy)');

await waitBtn('Thêm mục');
await clickText('Thêm mục');
await hasText('Tiêu đề');
const inputs = await page.$$('input');
await inputs[0].type('Đơn hàng khách A');
const ta = await page.$('textarea');
await ta.type('Giao 20 thùng, thu 12 triệu. SĐT 09xx.');
await clickText('Mã hóa & lưu');
await page.waitForFunction(() => document.querySelectorAll('button').length > 0 && document.body.innerText.includes('Đơn hàng khách A'), { timeout: 25000 });
log('lưu mục mới, thấy trong danh sách');

const serverText = await page.evaluate(() => document.querySelector('pre')?.innerText ?? '');
if (!serverText.includes('title_enc')) throw new Error('panel server trống');
if (serverText.includes('Đơn hàng khách A')) throw new Error('RÒ RỈ: plaintext nằm trong dữ liệu server');
log('panel server: có ciphertext, KHÔNG có plaintext/title');

await page.screenshot({ path: '/tmp/zaka-shot/desktop.png' });

await clickText('Khóa');
await hasText('Mở két');
await clickText('12 từ khóa');
const seedInput = await page.$('textarea');
await seedInput.type(seed);
await clickText('Mở két');
await hasText('Đơn hàng khách A');
log('khóa → mở lại bằng seed = OK');

// export
await clickText('Xuất dữ liệu');
await hasText('Chọn mục cần xuất');
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
log('màn export hiện đúng mục');

// mobile view
const mob = await browser.newPage();
mob.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
await mob.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await mob.goto(URL, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await mob.screenshot({ path: '/tmp/zaka-shot/mobile.png' });
log('chụp mobile xong');

if (errors.length) {
  console.log('CONSOLE ERRORS:\n' + errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('ALL_OK — không có lỗi console');
}
await browser.close();
