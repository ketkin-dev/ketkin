import puppeteer from 'puppeteer-core';

const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 430, height: 1000, deviceScaleFactor: 2 });
await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(async () => {
  localStorage.clear();
  await new Promise((res) => {
    const r = indexedDB.deleteDatabase('ketkin.blobs.v1');
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
});
await page.reload({ waitUntil: 'networkidle2' });

const clickText = (t) =>
  page.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
    if (!el) throw new Error('không thấy nút: ' + x);
    el.click();
  }, t);

await page.waitForFunction(() => document.body.innerText.includes('Tạo két mới'), { timeout: 25000 });
await clickText('Tạo két mới');
await page.waitForSelector('input[type=password]');
const pw = await page.$$('input[type=password]');
await pw[0].type('matkhau123');
await pw[1].type('matkhau123');
await clickText('Tiếp tục');
await page.waitForFunction(() => document.body.innerText.includes('12 từ khóa dự phòng'), { timeout: 25000 });
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 25000 });

/* 1 file trong hàng chờ + mở ô ghi chú */
await (await page.$('input[type=file]')).uploadFile('/tmp/zaka-test/clip.mp4', '/tmp/zaka-test/hop-dong.txt');
await page.waitForFunction(() => document.body.innerText.includes('2 mục chưa gửi'), { timeout: 20000 });
await clickText('Ghi chú');
await page.waitForSelector('#note-composer');
await (await page.$('#note-composer input')).type('Khách A — gọi lại');
await (await page.$('#note-composer textarea')).type('Hẹn thứ 5, chốt giá 12tr. SĐT 0901234567');
await clickText('Thêm ghi chú vào hàng chờ');
await page.waitForFunction(() => document.body.innerText.includes('3 mục chưa gửi'), { timeout: 15000 });
await page.screenshot({ path: '/tmp/zaka-shot/queue-note.png', fullPage: true });

/* gửi hết rồi mở màn xuất */
await clickText('Gửi 3 mục lên server');
await page.waitForFunction(() => !document.body.innerText.includes('mục chưa gửi'), { timeout: 90000 });
await clickText('Xuất dữ liệu');
await page.waitForFunction(() => document.body.innerText.includes('Bấm mũi tên'), { timeout: 15000 });
await clickText('Chọn tất cả');
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: '/tmp/zaka-shot/export-list.png', fullPage: true });
await browser.close();
console.log('shots ok');
