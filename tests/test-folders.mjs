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
page.on('requestfailed', (r) => errors.push('reqfail: ' + r.url().slice(0, 90) + ' ' + r.failure()?.errorText));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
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
  const cell = document.querySelector('.grid-cols-3');
  return [...cell.children]
    .map((c) => c.querySelectorAll('span')[1]?.textContent?.trim())
    .filter(Boolean)
    .join(' ');
});
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 25000 });
log('vào két, thấy nút thư mục + tải file');

/* ---------- tạo 3 cấp thư mục ---------- */
async function newFolder(name) {
  await clickText('Thư mục mới');
  await page.waitForFunction(() => !!document.querySelector('input[placeholder^="Ví dụ: Video"]'), {
    timeout: 10000,
  });
  const inp = await page.$('input[placeholder^="Ví dụ: Video"]');
  await inp.type(name);
  await clickText('Tạo');
  await page.waitForFunction(
    (n) => [...document.querySelectorAll('button')].some((b) => b.textContent.includes(n)),
    { timeout: 15000 },
    name
  );
}

async function enter(name) {
  await clickText(name);
  await page.waitForFunction(
    (n) => document.querySelector('.truncate.text-center')?.innerText === n,
    { timeout: 15000 },
    name
  );
}

await newFolder('Video');
await enter('Video');
await newFolder('Video tháng 11');
await enter('Video tháng 11');
await newFolder('Ngày 5/11');
await enter('Ngày 5/11');
log('tạo được thư mục lồng nhau: Video / Video tháng 11 / Ngày 5/11');

const nested = await page.evaluate(() => {
  const header = document.querySelector('.truncate.text-center')?.innerText ?? '';
  const crumbs = [...document.querySelectorAll('button')]
    .map((b) => b.textContent.trim())
    .filter((t) => ['Két', 'Video', 'Video tháng 11', 'Ngày 5/11'].includes(t));
  return { header, crumbs };
});
if (nested.header !== 'Ngày 5/11') throw new Error('header sai: ' + nested.header);
if (!nested.crumbs.includes('Video tháng 11') || !nested.crumbs.includes('Két'))
  throw new Error('breadcrumb sai: ' + JSON.stringify(nested.crumbs));
log('đang ở thư mục "Ngày 5/11", breadcrumb đủ 4 cấp');

/* ---------- upload 3 file ---------- */
const input = await page.$('input[type=file]');
await input.uploadFile(
  '/tmp/zaka-test/test-image.png',
  '/tmp/zaka-test/test-video.mp4',
  '/tmp/zaka-test/test-note.txt'
);
await page.waitForFunction(() => document.body.innerText.includes('3 mục chưa gửi'), {
  timeout: 20000,
});
await clickText('Gửi');
await page.waitForFunction(() => !document.body.innerText.includes('chưa gửi'), { timeout: 60000 });
await page.waitForFunction(() => document.body.innerText.includes('test-image.png'), {
  timeout: 40000,
});
await hasText('test-video.mp4');
await hasText('test-note.txt');
log('upload ảnh + video + văn bản vào thư mục ngày 5/11 = OK');

/* ---------- mở ảnh: phải render thật ---------- */
await clickText('test-image.png');
await page.waitForFunction(
  () => {
    const img = document.querySelector('img[alt^="test-image"]');
    return !!img && img.complete && img.naturalWidth > 0;
  },
  { timeout: 30000 }
);
log('ảnh giải mã & hiển thị thật (naturalWidth > 0)');

/* ---------- video: có metadata ---------- */
await clickText('Đóng');
await page.waitForFunction(() => document.body.innerText.includes('test-video.mp4'), {
  timeout: 15000,
});
await clickText('test-video.mp4');
await page.waitForFunction(
  () => {
    const v = document.querySelector('video');
    return !!v && v.readyState >= 2 && v.videoWidth > 0;
  },
  { timeout: 40000 }
);
log('video giải mã & phát được (readyState >= 2, có videoWidth)');

/* ---------- text: nội dung đúng ---------- */
await clickText('Đóng');
await page.waitForFunction(() => document.body.innerText.includes('test-note.txt'), {
  timeout: 15000,
});
await clickText('test-note.txt');
await hasText('Day la van ban test.');
log('file văn bản: nội dung giải mã đúng');

/* ---------- server panel: không lộ plaintext ---------- */
const serverText = await page.evaluate(
  () => document.querySelector('pre[data-server-view]')?.innerText ?? ''
);
for (const leak of ['test-image.png', 'test-video.mp4', 'Video tháng 11', 'Ngày 5/11']) {
  if (serverText.includes(leak)) throw new Error('RÒ RỈ plaintext trong dữ liệu server: ' + leak);
}
if (!serverText.includes('name_enc')) throw new Error('server view thiếu name_enc');
if (!serverText.includes('parent_id')) throw new Error('server view thiếu parent_id');
log('server view: có name_enc + parent_id, KHÔNG lộ tên thư mục/tên file');

const struct = JSON.parse(serverText);
if (!struct.folders || struct.folders.length !== 3) throw new Error('sai số thư mục: ' + struct.folders?.length);
if (struct.folders.filter((f) => f.parent_id).length !== 2) throw new Error('parent_id liên kết sai');
if (struct.items.length !== 3) throw new Error('sai số item: ' + struct.items.length);
if (struct.items.some((i) => !i.chunks)) throw new Error('file thiếu chunks');
log('cây 3 thư mục + 3 file, mỗi file có chunks (khối)');

await page.screenshot({ path: '/tmp/zaka-shot/folder-detail.png' });

/* ---------- khóa → mở bằng seed → dữ liệu còn nguyên ---------- */
await clickText('Đóng');
await page.waitForFunction(() => document.body.innerText.includes('Ngày 5/11'), { timeout: 15000 });
await clickText('Khóa');
await hasText('Mở két');
await clickText('12 từ khóa');
const seedInput = await page.$('textarea');
await seedInput.type(seed);
await clickText('Mở két');
await new Promise((r) => setTimeout(r, 1200));
if (false) console.log('DBG screen:', await page.evaluate(() => document.body.innerText.slice(0, 700)));
if (false) console.log('DBG buttons:', await page.evaluate(() => [...document.querySelectorAll('button')].map(b=>b.textContent.trim()).join(' | ')));
await clickText('Video');
await page.waitForFunction(() => document.body.innerText.includes('Video tháng 11'), { timeout: 15000 });
await clickText('Video tháng 11');
await page.waitForFunction(() => document.body.innerText.includes('Ngày 5/11'), { timeout: 15000 });
await clickText('Ngày 5/11');
await page.waitForFunction(() => document.body.innerText.includes('test-image.png'), { timeout: 20000 });
log('khóa → mở bằng seed → cây thư mục + file vẫn còn nguyên');

await page.screenshot({ path: '/tmp/zaka-shot/desktop.png' });

/* ---------- xóa thư mục cha phải xóa cả cây ---------- */
page.on('dialog', (d) => d.accept());
await page.evaluate(() => {
  const root = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Két');
  if (root) root.click();
});
await new Promise((r) => setTimeout(r, 600));
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button[title="Xóa thư mục"]')][0];
  if (!btn) throw new Error('không thấy nút xóa thư mục');
  btn.click();
});
await page.waitForFunction(() => !!document.querySelector('input[type=password]'), { timeout: 10000 });
await (await page.$('input[type=password]')).type('matkhau123');
await clickText('Xác nhận');
await page.waitForFunction(() => !document.body.innerText.includes('mục bên trong'), {
  timeout: 15000,
});
const after = JSON.parse(
  await page.evaluate(() => document.querySelector('pre[data-server-view]').innerText)
);
if (after.folders.length !== 0 || after.items.length !== 0)
  throw new Error('xóa cây thất bại: ' + JSON.stringify({ f: after.folders.length, i: after.items.length }));
log('xóa thư mục cha → xóa sạch cả 3 cấp + 3 file');

/* ---------- mobile ---------- */
const mob = await browser.newPage();
mob.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
await mob.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await mob.goto(URL, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1500));
await mob.screenshot({ path: '/tmp/zaka-shot/mobile.png' });
log('chụp mobile xong');

if (errors.length) {
  console.log('CONSOLE ERRORS:\n' + errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('ALL_OK — không có lỗi console');
}
await browser.close();
