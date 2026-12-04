import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const DL = '/tmp/zaka-dl';
fs.rmSync(DL, { recursive: true, force: true });
fs.mkdirSync(DL, { recursive: true });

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
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', {
  behavior: 'allow',
  downloadPath: DL,
  eventsEnabled: true,
});
await page.setViewport({ width: 430, height: 950, deviceScaleFactor: 2 });
await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(async () => {
  localStorage.clear();
  await new Promise((res) => {
    const r = indexedDB.deleteDatabase('ketkin.blobs.v1');
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
});
await page.reload({ waitUntil: 'networkidle2' });

const log = (s) => console.log('✓ ' + s);
const body = () => page.evaluate(() => document.body.innerText);
const hasText = (t, timeout = 25000) =>
  page.waitForFunction(
    (x) => document.body.innerText.toLowerCase().includes(x.toLowerCase()),
    { timeout },
    t
  );
const clickText = (t) =>
  page.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
    if (!el) throw new Error('không thấy nút: ' + x);
    el.click();
  }, t);
const sendBtnLabel = () =>
  page.evaluate(
    () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent.includes('hàng chờ') || b.textContent.includes('Gửi') && b.textContent.includes('server'))?.innerText.trim() ?? ''
  );

/* tạo két */
await hasText('Két kín của bạn');
await clickText('Tạo két mới');
await hasText('Đặt mật khẩu mở két');
const pw = await page.$$('input[type=password]');
await pw[0].type('matkhau123');
await pw[1].type('matkhau123');
await clickText('Tiếp tục');
await hasText('12 từ khóa dự phòng');
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 25000 });
log('tạo két xong');

/* 1. nút Ghi chú nằm cùng hàng với nút Tải file lên */
const rowButtons = await page.evaluate(() => {
  const up = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Tải file lên'));
  const note = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Ghi chú');
  if (!up || !note) return null;
  const a = up.getBoundingClientRect();
  const c = note.getBoundingClientRect();
  return { sameRow: Math.abs(a.top - c.top) < 6, noteLeft: c.left, upRight: a.right, gap: c.left - a.right };
});
if (!rowButtons || !rowButtons.sameRow) throw new Error('nút Ghi chú không nằm cùng hàng với Tải file lên: ' + JSON.stringify(rowButtons));
log('nút "Ghi chú" nằm ngang hàng, sát nút "Tải file lên" (gap ' + Math.round(rowButtons.gap) + 'px)');

/* 2. bấm Ghi chú -> hiện ô soạn (tiêu đề + nội dung) */
await clickText('Ghi chú');
await page.waitForSelector('#note-composer', { timeout: 8000 });
log('bấm Ghi chú → mở ô soạn ghi chú');

/* 3. nhập ghi chú + thêm vào hàng chờ (KHÔNG lên server) */
await (await page.$('#note-composer input')).type('Khách A — gọi lại');
await (await page.$('#note-composer textarea')).type('Hẹn thứ 5, chốt giá 12tr');
await clickText('Thêm ghi chú vào hàng chờ');
await page.waitForFunction(() => document.body.innerText.includes('mục chưa gửi'), { timeout: 8000 });
let txt = await body();
if (!txt.includes('Khách A — gọi lại')) throw new Error('ghi chú không nằm trong hàng chờ');
if (!txt.includes('0 file · 1 ghi chú')) throw new Error('hàng chờ không đếm đúng: ' + txt.slice(0, 400));
log('ghi chú nằm trong hàng chờ, chưa gửi (0 file · 1 ghi chú)');

/* 4. khóa két khi còn hàng chờ -> phải chặn lại hỏi */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().toLowerCase().includes('khóa'));
  b?.click();
});
await page.waitForFunction(() => document.body.innerText.includes('Chưa gửi lên server'), { timeout: 8000 });
log('còn hàng chờ mà bấm khóa → hiện hộp thoại chặn lại');
await clickText('Ở lại trang này');
await page.waitForFunction(() => !document.body.innerText.includes('Chưa gửi lên server'), { timeout: 8000 });

/* 5. thêm 2 file vào cùng hàng chờ */
await (await page.$('input[type=file]')).uploadFile('/tmp/zaka-test/clip.mp4', '/tmp/zaka-test/hop-dong.txt');
await page.waitForFunction(() => document.body.innerText.includes('3 mục chưa gửi'), { timeout: 15000 });
const label = await sendBtnLabel();
if (!label.includes('3 mục')) throw new Error('nhãn nút gửi phải là 3 mục, thấy: ' + label);
log('file + ghi chú chung 1 hàng chờ → nút "' + label + '"');

/* 6. bấm gửi: cả 3 mục lên server một lượt */
await clickText('Gửi 3 mục lên server');
await page.waitForFunction(() => !document.body.innerText.includes('chưa gửi'), { timeout: 90000 });
txt = await body();
if (!txt.includes('clip.mp4')) throw new Error('clip.mp4 không có trong thư mục');
if (!txt.includes('Khách A — gọi lại')) throw new Error('ghi chú không được lưu');
if (!txt.includes('hop-dong.txt')) throw new Error('hop-dong.txt không có trong thư mục');
log('gửi 1 lần: 2 file + 1 ghi chú cùng được mã hóa & lưu');

/* 7. dữ liệu lưu xuống máy: chỉ ciphertext, không lộ nội dung ghi chú */
const stored = await page.evaluate(() => localStorage.getItem('ketkin.app.v1') ?? '');
if (stored.includes('Hẹn thứ 5, chốt giá 12tr')) throw new Error('bản lưu lộ nội dung ghi chú!');
if (stored.includes('clip.mp4')) throw new Error('bản lưu lộ tên file!');
if (!stored.includes('"iv"')) throw new Error('không thấy ciphertext trong bản lưu');
log('bản lưu trên máy: chỉ ciphertext (ct/iv), không lộ tên file hay nội dung ghi chú');

/* 8. xuất dữ liệu: chọn video -> phải ra .mp4, không phải .txt */
await clickText('Xuất');
await hasText('Đã chọn 0 mục', 8000);
await page.evaluate(() => {
  const all = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Chọn tất cả'));
  all?.click();
});
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('button')].some((b) =>
      /^Xuất\s*3$/.test(b.textContent.replace(/\s+/g, ' ').trim())
    ),
  { timeout: 8000 }
);
const rowsTxt = await body();
if (!/mp4/.test(rowsTxt)) throw new Error('dòng video không hiện định dạng mp4: ' + rowsTxt.slice(0, 500));
log('màn xuất hiện dòng video kèm nhãn "mp4"');

await page.evaluate(() => {
  [...document.querySelectorAll('button')]
    .find((b) => /^Xuất\s*3$/.test(b.textContent.replace(/\s+/g, ' ').trim()))
    .click();
});
await page.waitForFunction(() => !!document.querySelector('input[type=password]'), { timeout: 8000 });
await (await page.$('input[type=password]')).type('matkhau123');
await clickText('Xác nhận');
await new Promise((r) => setTimeout(r, 8000));
const files = fs.readdirSync(DL).filter((f) => !f.endsWith('.crdownload'));
console.log('   file tải về: ' + JSON.stringify(files));
if (!files.some((f) => f.endsWith('.mp4'))) throw new Error('video KHÔNG xuất ra .mp4, thấy: ' + files.join(', '));
if (!files.some((f) => f.endsWith('.txt') && f.includes('ghi-chu'))) throw new Error('thiếu file .txt cho ghi chú');
const mp4 = files.find((f) => f.endsWith('.mp4'));
let size = 0;
for (let i = 0; i < 40; i++) {
  size = fs.statSync(DL + '/' + mp4).size;
  if (size >= 1000) break;
  await new Promise((r) => setTimeout(r, 500));
}
if (size < 1000) throw new Error('file mp4 xuất ra rỗng: ' + size + 'B');
log('xuất dữ liệu: video ra "' + mp4 + '" (' + size + 'B), ghi chú ra .txt riêng — không bọc video vào .txt');

await page.screenshot({ path: '/tmp/zaka-shot/vault-queue.png', fullPage: false });

if (errors.length) {
  console.log('✗ lỗi console:\n' + errors.join('\n'));
  await browser.close();
  process.exit(1);
}
console.log('✓ không có lỗi console');
await browser.close();
