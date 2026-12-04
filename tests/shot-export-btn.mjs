import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const OUT = '/tmp/zaka-shot';
fs.mkdirSync(OUT, { recursive: true });

const b = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(width, height, tag) {
  const p = await b.newPage();
  await p.setViewport({ width, height, deviceScaleFactor: 2, isMobile: width < 500 });
  await p.goto(URL, { waitUntil: 'networkidle2' });
  await p.evaluate(async () => {
    localStorage.clear();
    await new Promise((r) => {
      const q = indexedDB.deleteDatabase('ketkin.blobs.v1');
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
  });
  await p.reload({ waitUntil: 'networkidle2' });
  const hasText = (t) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, t);
  const clickText = (t) =>
    p.evaluate((x) => {
      const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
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

  for (const n of ['111', 'Khách A', 'Video tháng 11', 'Gốc']) {
    await clickText('Thư mục mới');
    await p.waitForSelector('input[placeholder^="Ví dụ"]');
    await p.click('input[placeholder^="Ví dụ"]');
    await p.type('input[placeholder^="Ví dụ"]', n);
    await clickText('Tạo');
    await p.waitForFunction(() => !document.querySelector('input[placeholder^="Ví dụ"]'), { timeout: 10000 });
    await wait(120);
  }
  // vào 1 thư mục để thấy thanh trên đúng như ảnh khách gửi
  await clickText('111');
  await wait(500);
  await p.screenshot({ path: `${OUT}/btn-export-${tag}.png` });

  const box = await p.evaluate(() => {
    const bars = [...document.querySelectorAll('div')].filter((d) =>
      d.textContent?.includes('thư mục con') && d.textContent?.includes('mục')
    );
    const bx = document.querySelector('button[title^="Xuất dữ liệu"]')?.getBoundingClientRect();
    const kh = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Khóa')?.getBoundingClientRect();
    return { bx: bx ? { l: Math.round(bx.left), r: Math.round(bx.right), t: Math.round(bx.top) } : null, kh: kh ? { l: Math.round(kh.left), r: Math.round(kh.right) } : null, vw: window.innerWidth };
  });
  console.log(tag, JSON.stringify(box));

  await clickText('Xuất');
  await p.waitForFunction(() => document.body.innerText.includes('Đã chọn'), { timeout: 8000 });
  await wait(300);
  await p.screenshot({ path: `${OUT}/export-pick-${tag}.png` });
  await p.close();
}

await run(360, 800, '360');
await run(390, 844, '390');
console.log('SHOTS_OK');
await b.close();
