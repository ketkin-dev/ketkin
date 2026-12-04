import puppeteer from 'puppeteer-core';
const URL = 'http://127.0.0.1:4173';
const b = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(theme, tag) {
  const p = await b.newPage();
  p.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push('CONSOLE ' + m.text());
  });
  await p.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true });
  await p.goto(URL, { waitUntil: 'networkidle2' });
  await p.evaluate(async (t) => {
    localStorage.clear();
    localStorage.setItem('ketkin.theme', t);
    await new Promise((r) => {
      const q = indexedDB.deleteDatabase('ketkin.blobs.v1');
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
  }, theme);
  await p.reload({ waitUntil: 'networkidle2' });
  const hasText = (t) =>
    p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, t);
  const clickText = (t) =>
    p.evaluate((x) => {
      const el = [...document.querySelectorAll('button')].find((bb) =>
        bb.textContent.trim().includes(x)
      );
      if (!el) throw new Error('no ' + x);
      el.click();
    }, t);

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

  const names = [
    'Album cưới 2026',
    'Retouch khách',
    'Hợp đồng 2026',
    'Video tháng 11',
    'Ảnh gốc RAW',
    'Hoá đơn',
    'Bản nháp',
    'Khách quen',
    'Thuế',
    'In ấn',
    'Lưu trữ 2025',
    'Tài khoản',
  ];
  for (const n of names) {
    await clickText('Thư mục mới');
    await p.waitForSelector('input[placeholder^="Ví dụ"]');
    await p.type('input[placeholder^="Ví dụ"]', n);
    await clickText('Tạo');
    await p.waitForFunction(() => !document.querySelector('input[placeholder^="Ví dụ"]'), {
      timeout: 10000,
    });
    await wait(180);
  }

  await wait(500);
  await p.screenshot({ path: `/tmp/zaka-shot/v10-${tag}-1-gon.png` });
  await p.evaluate(() => document.querySelector('.vault-more').click());
  await wait(900);
  await p.evaluate(() => {
    const l = document.querySelector('.vault-list-scroll');
    l.scrollTop = 120;
  });
  await wait(400);
  await p.screenshot({ path: `/tmp/zaka-shot/v10-${tag}-2-xo-ra-cuon.png` });
  await p.close();
}

await run('light', 'sang');
await run('dark', 'toi');
console.log('SHOTS_OK', JSON.stringify(errors));
await b.close();
