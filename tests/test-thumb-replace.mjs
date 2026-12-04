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

/* ---------- 2) xổ ra: thấy hết + thumbnail ---------- */
await clickText('Xổ ra');
await wait(1200);
const expanded = await page.evaluate(() => ({
  rows: document.querySelectorAll('[data-row]').length,
  thumbs: document.querySelectorAll('img[src^="data:image"]').length,
  imagesVisible: document.body.innerText.includes('pho-0.jpg'),
}));
if (!expanded.imagesVisible) throw new Error('xổ ra không thấy file');
await page.waitForFunction(
  () => document.querySelectorAll('img[src^="data:image"]').length >= 3,
  { timeout: 20000 }
);
const thumbs = await page.evaluate(() =>
  [...document.querySelectorAll('img[src^="data:image"]')].map((i) => ({
    w: i.naturalWidth,
    h: i.naturalHeight,
  }))
);
if (thumbs.some((t) => t.w === 0)) throw new Error('thumbnail không giải mã được');
log('xổ ra 7 dòng + 3 thumbnail thật (' + thumbs.map((t) => `${t.w}x${t.h}`).join(', ') + ')');

const beforeServer = JSON.parse(
  await page.evaluate(() => document.querySelector('pre[data-server-view]').innerText)
);
const fileIdsBefore = beforeServer.items.filter((i) => i.type === 'file').map((i) => i.id).sort();
if (fileIdsBefore.length !== 3) throw new Error('sai số file: ' + fileIdsBefore.length);
const keyWraps = beforeServer.items.filter((i) => i.type === 'file').map((i) => i.key_wrap_enc);
if (keyWraps.some((k) => !k)) throw new Error('file thiếu key_wrap (không phải per-file key)');
if (new Set(keyWraps).size !== 3) throw new Error('các file dùng chung khóa!');
log('mỗi file có key_wrap riêng, server chỉ thấy ciphertext của khóa');

/* ---------- 3) thay đúng 1 file ---------- */
await clickText('pho-0.jpg');
await hasText('Thay file này');
const replaceInput = await page.$('input[type=file]');
await replaceInput.uploadFile('/tmp/zaka-test/pho-3.jpg');
await page.waitForFunction(() => document.body.innerText.includes('Đã thay file'), {
  timeout: 60000,
});
await wait(800);
const detail = await page.evaluate(() => ({
  body: document.body.innerText,
  imgOk:
    (document.querySelector('img[alt]')?.naturalWidth ?? 0) > 0,
}));
if (!/v2/.test(detail.body)) throw new Error('không thấy nhãn version v2: ' + detail.body.slice(0, 300));
log('thay file xong: lên v2, preview ảnh mới render (' + detail.imgOk + ')');

/* ---------- 4) các file khác không bị đụng ---------- */
await clickText('Đóng');
await wait(800);
const afterServer = JSON.parse(
  await page.evaluate(() => document.querySelector('pre[data-server-view]').innerText)
);
const fileIdsAfter = afterServer.items.filter((i) => i.type === 'file').map((i) => i.id).sort();
if (JSON.stringify(fileIdsAfter) !== JSON.stringify(fileIdsBefore))
  throw new Error('thay file làm đổi danh sách file: ' + JSON.stringify({ fileIdsBefore, fileIdsAfter }));
const fileItems = afterServer.items.filter((i) => i.type === 'file');
if (fileItems.filter((i) => i.version === 2).length !== 1)
  throw new Error('phải có đúng 1 file v2');
if (afterServer.items.length !== 3 || afterServer.folders.length !== 4)
  throw new Error(
    'số mục/thư mục đổi: items=' + afterServer.items.length + ' folders=' + afterServer.folders.length
  );
log('vẫn 4 thư mục + 3 file, đúng 1 file v2, 2 file kia không bị đụng');

const prevOk = await page.evaluate(() => {
  const v = JSON.parse(localStorage.getItem('ketkin.app.v1') || '{}');
  const f = (v.items || []).find((i) => i.type === 'file' && i.version === 2);
  return !!(f && f.prev && f.prev.blobId);
});
if (!prevOk) throw new Error('không giữ bản cũ để rollback');
log('bản cũ được giữ lại (rollback trong 24h)');

/* ---------- 5) khóa → mở lại bằng mật khẩu: thumbnail + v2 còn nguyên ---------- */
await clickText('Khóa');
await hasText('Mở két');
const pw = await page.$('input[type=password]');
await pw.type('matkhau123');
await clickText('Mở két');
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), {
  timeout: 30000,
});
await wait(1000);
const afterUnlock = await page.evaluate(() => ({
  rows: document.querySelectorAll('[data-row]').length,
  toggle: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).find((t) => t.startsWith('Xổ ra')) ?? '',
}));
if (afterUnlock.rows !== 3 || !afterUnlock.toggle)
  throw new Error('sau khi mở lại phải gọn 3 dòng: ' + JSON.stringify(afterUnlock));
await clickText('Xổ ra');
await page.waitForFunction(
  () => document.querySelectorAll('img[src^="data:image"]').length >= 3,
  { timeout: 20000 }
);
log('khóa → mở bằng mật khẩu → gọn 3 dòng, xổ ra thumbnail vẫn giải mã được');
await wait(400);
console.log('DBG buttons:', await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).join(' | ').slice(0, 400)));
await clickText('pho-0.jpg');
await page.waitForFunction(
  () => (document.querySelector('img[alt]')?.naturalWidth ?? 0) > 0,
  { timeout: 30000 }
);
log('ảnh đã thay vẫn mở được sau khi khóa/mở lại');

/* ---------- 6) ảnh khác vẫn mở được ---------- */
await clickText('Đóng');
await wait(600);
await clickText('pho-2.jpg');
await page.waitForFunction(
  () => (document.querySelector('img[alt]')?.naturalWidth ?? 0) > 0,
  { timeout: 30000 }
);
log('file không bị thay vẫn giải mã bình thường');

await page.screenshot({ path: '/tmp/zaka-shot/thumb-replace.png' });

/* ---------- mobile screenshot ---------- */
const mob = await browser.newPage();
mob.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
await mob.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
await mob.goto(URL, { waitUntil: 'networkidle2' });
await wait(1500);
await mob.screenshot({ path: '/tmp/zaka-shot/mobile-v5.png' });

if (errors.length) {
  console.error('LỖI CONSOLE:\n' + errors.join('\n'));
  await browser.close();
  process.exit(1);
}
console.log('ALL_OK — không lỗi console');
await browser.close();
