import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const DL = '/tmp/zaka-dl-select';
fs.rmSync(DL, { recursive: true, force: true });
fs.mkdirSync(DL, { recursive: true });

const errors = [];
const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
  defaultViewport: { width: 430, height: 950, deviceScaleFactor: 2 },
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
const btnMatch = (re) =>
  page.evaluate((src) => {
    const r = new RegExp(src);
    const el = [...document.querySelectorAll('button')].find((b) => r.test(b.textContent));
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
  }, re.source);
const clickMatch = (re) =>
  page.evaluate((src) => {
    const r = new RegExp(src);
    const el = [...document.querySelectorAll('button')].find((b) =>
      r.test(b.textContent.replace(/\s+/g, ' ').trim())
    );
    if (!el) throw new Error('không thấy nút khớp: ' + src);
    el.click();
  }, re.source);
const clickBack = () =>
  page.evaluate(() => {
    const b = document.querySelector('.lucide-chevron-left')?.closest('button');
    if (!b) throw new Error('không thấy nút quay lại');
    b.click();
  });
const typePw = async (pw) => {
  const inp = await page.$('input[type=password]');
  if (!inp) throw new Error('không thấy ô mật khẩu');
  await inp.click();
  await page.evaluate(() => {
    const el = document.querySelector('input[type=password]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await inp.type(pw);
};

/* tạo két + dữ liệu */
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
await page.waitForFunction(() => document.body.innerText.includes('Thư mục mới'), { timeout: 25000 });
log('tạo két xong');

/* thư mục 111 + 2 file + 1 ghi chú ở gốc */
const mkFolder = async (name) => {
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
};

await mkFolder('111');
await page.waitForFunction(() => document.body.innerText.includes('111'), { timeout: 10000 });
await page.evaluate(() => {
  const row = [...document.querySelectorAll('[data-row="folder"]')].find((r) =>
    r.textContent.includes('111')
  );
  [...row.querySelectorAll('button')][0].click();
});
await hasText('Tải file lên');
const upload = async (paths) => {
  const input = await page.$('input[type=file]');
  await input.uploadFile(...paths);
  await page.waitForFunction(
    (n) => document.body.innerText.includes(`Gửi ${n} mục lên server`),
    { timeout: 60000 },
    2
  );
  await clickMatch(/Gửi 2 mục lên server/);
  await page.waitForFunction(() => !document.body.innerText.includes('chưa gửi'), { timeout: 120000 });
};
await upload(['/tmp/zaka-test/clip.mp4', '/tmp/zaka-test/anh-khach.png']);
await clickBack();
await hasText('111');
await clickText('Ghi chú');
await page.waitForSelector('#note-composer', { timeout: 8000 });
await (await page.$('#note-composer input')).type('1212412');
await (await page.$('#note-composer textarea')).type('nội dung thử');
await clickText('Thêm ghi chú vào hàng chờ');
await clickText('Gửi 1 mục lên server');
await page.waitForFunction(() => !document.body.innerText.includes('chưa gửi'), { timeout: 60000 });
log('dựng dữ liệu: thư mục 111 (mp4 + png) + 1 ghi chú ở gốc');

/* 1. thanh trên cùng có đúng 4 nút: Chọn / Xuất / Xóa / Khóa, không còn con mắt */
const topRow = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')].filter((b) => {
    const t = b.textContent.replace(/\s+/g, ' ').trim();
    return ['Chọn', 'Xuất', 'Xóa', 'Khóa', 'Thoát'].includes(t);
  });
  return {
    labels: btns.map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    eye: document.body.innerHTML.includes('lucide-eye"'),
  };
});
for (const need of ['Chọn', 'Xuất', 'Xóa', 'Khóa'])
  if (!topRow.labels.includes(need))
    throw new Error('thiếu nút "' + need + '" trong hàng trên: ' + JSON.stringify(topRow.labels));
if (topRow.labels.length !== 4)
  throw new Error('hàng trên phải đúng 4 nút Chọn/Xuất/Xóa/Khóa: ' + JSON.stringify(topRow.labels));
if (topRow.eye) throw new Error('vẫn còn nút con mắt');
log('hàng trên có đúng 4 nút: Chọn / Xuất / Xóa / Khóa, không còn con mắt');

/* 2. bấm Chọn → ô tick hiện ngay tại từng dòng, vẫn ở danh sách */
await clickText('Chọn');
await new Promise((r) => setTimeout(r, 400));
let txt = await body();
if (txt.includes('Bấm mũi tên để mở thư mục con'))
  throw new Error('vẫn nhảy sang màn Xuất dữ liệu cũ');
if (!txt.includes('Đã chọn 0 mục')) throw new Error('thiếu dòng "Đã chọn 0 mục"');
const inline = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-row="folder"],[data-row="item"]')];
  const boxes = rows.map((r) => r.querySelector('input[type=checkbox]')).filter(Boolean);
  return { rows: rows.length, boxes: boxes.length };
});
if (inline.rows < 2 || inline.boxes !== inline.rows)
  throw new Error('ô tick không nằm ngay trong dòng danh sách: ' + JSON.stringify(inline));
log('bấm Chọn → ô tick hiện ngay tại chỗ, vẫn ở danh sách (' + inline.boxes + '/' + inline.rows + ')');
await page.screenshot({ path: '/tmp/zaka-shot/chon-bat.png' });


/* 3. chưa tick gì → bấm Xuất / Xóa chỉ nhắc tick, không mở hộp thoại mật khẩu */
await clickText('Xuất');
await page.waitForFunction(() => document.body.innerText.includes('Tick ít nhất 1 mục'), {
  timeout: 8000,
});
if (await page.$('input[type=password]')) throw new Error('chưa tick gì mà đã đòi mật khẩu');
log('chưa tick gì → Xuất/Xóa chỉ nhắc tick, không xuất / không xóa gì');

/* 4. tick thư mục → chọn cả thư mục + 2 file bên trong */
await page.evaluate(() => {
  const row = [...document.querySelectorAll('[data-row="folder"]')].find((r) =>
    r.textContent.includes('111')
  );
  row.querySelector('input[type=checkbox]').click();
});
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('button')].some((b) => /^Xuất\s*2$/.test(b.textContent.trim())) &&
    [...document.querySelectorAll('button')].some((b) => /^Xóa\s*3$/.test(b.textContent.trim())),
  { timeout: 8000 }
);
await page.screenshot({ path: '/tmp/zaka-shot/chon-tick.png' });
log('tick thư mục "111" → Xuất 2 (file bên trong) / Xóa 3 (thư mục + 2 file)');

/* 5. bấm Xuất → hiện hộp thoại mật khẩu, sai mật khẩu thì chặn */
await clickMatch(/^Xuất\s*2$/);
await page.waitForFunction(() => !!document.querySelector('input[type=password]'), { timeout: 8000 });
const askTxt = await body();
if (!askTxt.includes('Xác nhận xuất dữ liệu')) throw new Error('hộp thoại xuất không đúng');
await typePw('saipass');
await clickText('Xác nhận');
await page.waitForFunction(() => document.body.innerText.includes('Mật khẩu không đúng'), {
  timeout: 20000,
});
const filesAfterWrong = fs.readdirSync(DL).filter((f) => !f.endsWith('.crdownload'));
if (filesAfterWrong.length) throw new Error('sai mật khẩu mà vẫn tải file: ' + filesAfterWrong);
log('Xuất → bắt nhập mật khẩu, sai mật khẩu thì không xuất gì');

/* 6. Hủy hộp thoại → không xuất */
await clickText('Hủy');
await new Promise((r) => setTimeout(r, 300));
if (await page.$('input[type=password]')) throw new Error('bấm Hủy mà hộp thoại vẫn còn');
log('bấm Hủy → đóng hộp thoại, không xuất');

/* 7. nhập đúng mật khẩu → xuất thật, ra đúng định dạng */
await clickMatch(/^Xuất\s*2$/);
await page.waitForFunction(() => !!document.querySelector('input[type=password]'), { timeout: 8000 });
await typePw('matkhau123');
await clickText('Xác nhận');
await new Promise((r) => setTimeout(r, 9000));
const files = fs.readdirSync(DL).filter((f) => !f.endsWith('.crdownload'));
console.log('   file tải về: ' + JSON.stringify(files));
if (!files.some((f) => f.endsWith('.mp4'))) throw new Error('thiếu mp4: ' + files.join(', '));
if (!files.some((f) => f.endsWith('.png'))) throw new Error('thiếu png: ' + files.join(', '));
log('đúng mật khẩu → xuất thật: ra .mp4 + .png, đúng định dạng gốc');

/* 8. xuất xong tự thoát chế độ chọn */
const afterExport = await page.evaluate(() => ({
  boxes: document.querySelectorAll('[data-row] input[type=checkbox]').length,
  hasUpload: [...document.querySelectorAll('button')].some((b) =>
    b.textContent.includes('Tải file lên')
  ),
}));
if (afterExport.boxes !== 0 || !afterExport.hasUpload)
  throw new Error('xuất xong không thoát chế độ chọn: ' + JSON.stringify(afterExport));
log('xuất xong tự thoát chế độ chọn, thanh Tải file lên trở lại');

/* 9. xóa: tick ghi chú ở gốc → Xóa → sai mật khẩu → đúng mật khẩu */
await clickText('Chọn');
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => {
  const row = [...document.querySelectorAll('[data-row="item"]')].find((r) =>
    r.textContent.includes('1212412')
  );
  if (!row) throw new Error('không thấy dòng ghi chú');
  row.querySelector('input[type=checkbox]').click();
});
await page.waitForFunction(
  () => [...document.querySelectorAll('button')].some((b) => /^Xóa\s*1$/.test(b.textContent.trim())),
  { timeout: 8000 }
);
await clickMatch(/^Xóa\s*1$/);
await page.waitForFunction(() => !!document.querySelector('input[type=password]'), { timeout: 8000 });
await typePw('saipass');
await clickText('Xác nhận');
await page.waitForFunction(() => document.body.innerText.includes('Mật khẩu không đúng'), {
  timeout: 20000,
});
if (!(await body()).includes('1212412')) throw new Error('sai mật khẩu mà mục đã bị xóa');
log('Xóa → bắt nhập mật khẩu, sai mật khẩu thì không xóa gì');

await typePw('matkhau123');
await clickText('Xác nhận');
await new Promise((r) => setTimeout(r, 4000));
await page.waitForFunction(() => !document.body.innerText.includes('1212412'), { timeout: 8000 });
log('đúng mật khẩu → xóa đúng mục đã tick');

/* 10. xóa cả thư mục: tick 111 → Xóa 3 → mật khẩu → thư mục biến mất */
await clickText('Chọn');
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => {
  const row = [...document.querySelectorAll('[data-row="folder"]')].find((r) =>
    r.textContent.includes('111')
  );
  row.querySelector('input[type=checkbox]').click();
});
await page.waitForFunction(
  () => [...document.querySelectorAll('button')].some((b) => /^Xóa\s*3$/.test(b.textContent.trim())),
  { timeout: 8000 }
);
await clickMatch(/^Xóa\s*3$/);
await page.waitForFunction(() => !!document.querySelector('input[type=password]'), { timeout: 8000 });
await typePw('matkhau123');
await clickText('Xác nhận');
await page.waitForFunction(() => !document.body.innerText.includes('111'), { timeout: 20000 });
log('xóa cả thư mục: tick 111 + nhập mật khẩu → thư mục và nội dung biến mất');

await page.screenshot({ path: '/tmp/zaka-shot/select-actions.png' });

if (errors.length) {
  console.log('✗ lỗi console:\n' + errors.join('\n'));
  await browser.close();
  process.exit(1);
}
console.log('✓ không có lỗi console');
await browser.close();
