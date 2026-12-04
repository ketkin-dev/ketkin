import puppeteer from 'puppeteer-core';

const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const errors = [];
let STEP = 'start';

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('[step ' + STEP + '] ' + m.text() + ' @ ' + JSON.stringify(m.location()));
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.setViewport({ width: 1280, height: 1100 });
await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(async () => {
  localStorage.clear();
  await new Promise((res) => {
    const r = indexedDB.deleteDatabase('ketkin.blobs.v1');
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
});
await page.reload({ waitUntil: 'networkidle2' });

const hasText = (t, timeout = 25000) =>
  page.waitForFunction((x) => document.body.innerText.toLowerCase().includes(x.toLowerCase()), { timeout }, t);
const noText = (t, timeout = 25000) =>
  page.waitForFunction((x) => !document.body.innerText.toLowerCase().includes(x.toLowerCase()), { timeout }, t);
const clickText = (t) =>
  page.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(x));
    if (!el) throw new Error('không thấy nút: ' + x);
    el.click();
  }, t);
const serverStruct = async () =>
  JSON.parse(await page.evaluate(() => document.querySelector('pre[data-server-view]')?.innerText ?? '{}'));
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
await page.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 25000 });
STEP = 'vao-ket';
log('vào két');

/* ---------- KHÔNG còn ô ghi chú thư mục ---------- */
if ((await page.evaluate(() => document.body.innerText)).includes('Ghi chú thư mục'))
  throw new Error('vẫn còn ô "Ghi chú thư mục"');
log('đã bỏ hẳn ô ghi chú thư mục');

/* ---------- tạo 2 thư mục để test chuyển thư mục ---------- */
for (const name of ['Khách A', 'Khách B']) {
  await clickText('Thư mục mới');
  await page.waitForFunction(() => !!document.querySelector('input[placeholder^="Ví dụ: Video"]'));
  await (await page.$('input[placeholder^="Ví dụ: Video"]')).type(name);
  await clickText('Tạo');
  await page.waitForFunction(
    (n) => [...document.querySelectorAll('button')].some((b) => b.textContent.includes(n)),
    { timeout: 15000 },
    name
  );
}
log('tạo 2 thư mục');

/* ---------- vào Khách A ---------- */
const openFolder = async (name) => {
  await page.evaluate((n) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(n));
    b?.click();
  }, name);
  await page.waitForFunction(
    (n) => document.querySelector('.truncate.text-center')?.innerText === n,
    { timeout: 15000 },
    name
  );
};
await openFolder('Khách A');

/* ---------- vùng gửi nằm ngay dưới nút Tải file lên ---------- */
const order = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')];
  const up = btns.find((b) => b.textContent.includes('Tải file lên'));
  const sendTitle = [...document.querySelectorAll('span')].find((s) =>
    s.textContent.trim().startsWith('Hàng chờ gửi lên server')
  );
  if (!up || !sendTitle) return null;
  return up.compareDocumentPosition(sendTitle) & Node.DOCUMENT_POSITION_FOLLOWING ? 'after' : 'before';
});
if (order !== 'after') throw new Error('vùng gửi không nằm ngay dưới nút Tải file lên: ' + order);
log('vùng gửi (file + văn bản) nằm ngay dưới nút "Tải file lên"');

/* ---------- chọn file: chưa gửi ---------- */
const input = await page.$('input[type=file]');
await input.uploadFile('/tmp/zaka-test/anh-khach.png', '/tmp/zaka-test/hop-dong.txt');
await hasText('2 mục chưa gửi');
await hasText('2 file · 0 ghi chú');
let s = await serverStruct();
if (s.items.length !== 0) throw new Error('chọn file đã gửi luôn: ' + s.items.length);
STEP = 'chon-file';
log('chọn 2 file → chưa gửi, server chưa nhận gì');

/* ---------- QUÊN BẤM GỬI: chuyển thư mục → phải chặn ---------- */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Két');
  b?.click();
});
await hasText('Chưa gửi lên server');
log('chuyển thư mục khi chưa gửi → hiện cảnh báo "Chưa gửi lên server"');

/* bấm "Ở lại" → vẫn còn hàng chờ */
await clickText('Ở lại trang này');
await noText('Chưa gửi lên server', 8000);
await hasText('2 mục chưa gửi');
log('chọn "Ở lại" → hàng chờ vẫn còn nguyên');

/* ---------- QUÊN BẤM GỬI: bấm Khóa → cũng phải chặn ---------- */
await clickText('Khóa');
await hasText('Chưa gửi lên server');
STEP = 'khoa-chua-gui';
log('bấm Khóa khi chưa gửi → cũng bị chặn');

/* ---------- chọn "Gửi ngay rồi tiếp tục" ---------- */
await clickText('Gửi ngay rồi tiếp tục');
await page.waitForFunction(() => document.body.innerText.includes('Mở két'), { timeout: 60000 });
s = await serverStruct();
if (s.items.length !== 2) throw new Error('gửi ngay xong phải có 2 item, thấy: ' + s.items.length);
if (serverHas(s, 'anh-khach.png')) throw new Error('server thấy tên file');
STEP = 'gui-ngay';
log('"Gửi ngay rồi tiếp tục" → 2 file được mã hóa & lưu, két khóa luôn, server không thấy tên');

/* ---------- mở lại bằng mật khẩu ---------- */
await hasText('Mở két');
const pwUnlock = await page.$('input[type=password]');
await pwUnlock.type('matkhau123');
await clickText('Mở két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 30000 });
await openFolder('Khách A');
await hasText('anh-khach.png');
STEP = 'mo-lai';
log('khóa rồi mở lại → file vẫn nguyên');

/* ---------- ghi chú + file chung một hàng chờ, một nút gửi ---------- */
await (await page.$('input[type=file]')).uploadFile('/tmp/zaka-test/vid.mp4');
await hasText('1 mục chưa gửi');
await clickText('Ghi chú');
await page.waitForSelector('#note-composer', { timeout: 8000 });
await (await page.$('#note-composer input')).type('Mã đơn 8812');
await (await page.$('#note-composer textarea')).type('Khách đặt 3 thùng, giao thứ 5. SĐT 0901234567');
await clickText('Thêm ghi chú vào hàng chờ');
await hasText('2 mục chưa gửi');
await hasText('1 file · 1 ghi chú');
await clickText('Gửi 2 mục lên server');
await page.waitForFunction(() => document.body.innerText.includes('vid.mp4'), { timeout: 60000 });
await hasText('Mã đơn 8812');
await noText('chưa gửi', 30000);
s = await serverStruct();
if (s.items.length !== 4) throw new Error('phải có 4 item, thấy: ' + s.items.length);
if (serverHas(s, 'Mã đơn 8812') || serverHas(s, '0901234567') || serverHas(s, 'vid.mp4'))
  throw new Error('server thấy plaintext');
log('1 nút gửi: file + ghi chú lên cùng lúc, server chỉ thấy ciphertext');

/* ---------- đang gõ ghi chú chưa thêm vào hàng chờ mà bấm Khóa: cũng cảnh báo ---------- */
await clickText('Ghi chú');
await page.waitForSelector('#note-composer', { timeout: 8000 });
await (await page.$('#note-composer textarea')).type('chua bam gui');
await clickText('Khóa');
await hasText('Chưa gửi lên server');
STEP = 'van-ban';
log('chỉ gõ văn bản rồi khóa → cũng cảnh báo (không mất chữ oan)');

/* ---------- "Bỏ, không gửi" ---------- */
await clickText('Bỏ, không gửi');
await page.waitForFunction(() => document.body.innerText.includes('Mở két'), { timeout: 30000 });
await (await page.$('input[type=password]')).type('matkhau123');
await clickText('Mở két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 30000 });
await noText('chưa gửi', 30000);
const cleared = await page.evaluate(() => {
  const ta = document.querySelector('#note-composer textarea');
  const queued = [...document.querySelectorAll('span')].some((s) =>
    s.textContent.includes('mục chưa gửi')
  );
  return { draft: ta ? ta.value : '(closed)', queued };
});
if (cleared.draft !== '(closed)' && cleared.draft !== '')
  throw new Error('"Bỏ" xong mà ô ghi chú vẫn còn: ' + cleared.draft);
if (cleared.queued) throw new Error('"Bỏ" xong mà hàng chờ vẫn còn');
STEP = 'bo-khong-gui';
log('"Bỏ, không gửi" → khóa két, bản nháp bị bỏ, mở lại sạch');

await page.screenshot({ path: '/tmp/zaka-shot/send-box.png', fullPage: true });

if (errors.length) {
  console.log('✗ lỗi console:');
  errors.forEach((e) => console.log('   ' + e));
  await browser.close();
  process.exit(1);
} else {
  console.log('✓ không có lỗi console');
}

await browser.close();

function serverHas(struct, needle) {
  return JSON.stringify(struct).includes(needle);
}
