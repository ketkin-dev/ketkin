import puppeteer from 'puppeteer-core';
const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const errors = [];
const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(async () => {
  localStorage.clear();
  await new Promise((res) => { const r = indexedDB.deleteDatabase('ketkin.blobs.v1'); r.onsuccess = r.onerror = r.onblocked = () => res(); });
});
await page.reload({ waitUntil: 'networkidle2' });
const hasText = (t) => page.waitForFunction((x) => document.body.innerText.toLowerCase().includes(x.toLowerCase()), { timeout: 25000 }, t);
const clickText = (t) => page.evaluate((x) => {
  const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
  if (!el) throw new Error('khong thay nut: ' + x);
  el.click();
}, t);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await hasText('Két kín của bạn');
await clickText('Tạo két mới');
await hasText('Đặt mật khẩu mở két');
const pws = await page.$$('input[type=password]');
await pws[0].type('matkhau123');
await pws[1].type('matkhau123');
await clickText('Tiếp tục');
await hasText('12 từ khóa dự phòng');
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await page.waitForFunction(() => document.body.innerText.includes('Tải file lên'), { timeout: 30000 });
await clickText('Thư mục mới');
await page.waitForSelector('input[placeholder^="Ví dụ: Video"]', { timeout: 10000 });
await (await page.$('input[placeholder^="Ví dụ: Video"]')).type('Album khách');
await clickText('Tạo');
await wait(500);
await clickText('Album khách');
await wait(400);
await (await page.$('input[type=file]')).uploadFile('/tmp/zaka-test/pho-0.jpg', '/tmp/zaka-test/pho-1.jpg', '/tmp/zaka-test/pho-2.jpg');
await hasText('3 mục chưa gửi');
await clickText('Gửi 3 mục lên server');
await page.waitForFunction(() => document.body.innerText.includes('pho-0.jpg'), { timeout: 60000 });
await wait(800);
await clickText('Xuất');
await wait(900);
await page.screenshot({ path: '/tmp/zaka-shot/mobile-select.png' });
const over = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
console.log('OVERFLOW ' + JSON.stringify(over));
await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('pho-1.jpg')); b && b.click(); });
await wait(600);
await page.screenshot({ path: '/tmp/zaka-shot/mobile-select-ticked.png' });
console.log('ERRORS ' + JSON.stringify(errors));
await browser.close();
