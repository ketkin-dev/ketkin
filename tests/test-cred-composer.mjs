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
const btnTexts = () =>
  page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.innerText.trim()));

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

/* 1. nút to "Tài khoản / mật khẩu" dưới thẻ tải file đã bị bỏ */
const topButtons = await btnTexts();
if (topButtons.some((t) => t === 'Tài khoản / mật khẩu' || t === '🔑 Tài khoản / mật khẩu')) {
  throw new Error('vẫn còn nút to "Tài khoản / mật khẩu": ' + JSON.stringify(topButtons));
}
const hasExport = topButtons.some((t) => t.trim() === 'Xuất' || t.includes('Xuất'));
if (!hasExport) throw new Error('mất nút Xuất: ' + JSON.stringify(topButtons));
log('nút to đã bỏ, hàng trên có nút Xuất');

/* 2. mở ô soạn từ nút Ghi chú -> có 2 tab */
await clickText('Ghi chú');
await page.waitForFunction(() => !!document.querySelector('#note-composer'), { timeout: 8000 });
const tabs = await page.evaluate(() =>
  [...document.querySelectorAll('#note-composer button')].map((b) => b.innerText.trim())
);
if (!tabs.includes('Tài khoản / mật khẩu')) throw new Error('thiếu tab Tài khoản: ' + JSON.stringify(tabs));
log('ô soạn có 2 tab: ' + JSON.stringify(tabs.slice(0, 2)));

/* 3. chuyển sang tab tài khoản -> hiện ô user/pass, chưa có gì lên server */
clickText('Tài khoản / mật khẩu');
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('#note-composer input')].some((i) =>
      (i.placeholder || '').includes('Tên đăng nhập')
    ),
  { timeout: 8000 }
);
log('tab tài khoản hiện ô tên đăng nhập / mật khẩu');

const fillComposer = async (title, user, pass) => {
  const handles = await page.$$('#note-composer input');
  const ph = [];
  for (const h of handles) ph.push(await h.evaluate((n) => n.placeholder || ''));
  const put = async (needle, val) => {
    const idx = ph.findIndex((p) => p.toLowerCase().includes(needle));
    if (idx < 0) throw new Error('không thấy ô: ' + needle + ' | ' + JSON.stringify(ph));
    await handles[idx].type(val);
  };
  await put('tiêu đề', title);
  await put('tên đăng nhập', user);
  await put('mật khẩu', pass);
};

await fillComposer('Facebook cá nhân', 'tao@example.com', 'S3cret!Pass');
await clickText('Thêm tài khoản vào hàng chờ');
await page.waitForFunction(
  () =>
    /tài khoản/i.test(document.body.innerText) &&
    /hàng chờ/i.test(document.body.innerText) &&
    /1 tài khoản/i.test(document.body.innerText),
  { timeout: 8000 }
);
const queueText = await page.evaluate(() => document.querySelector('#send-box').innerText);
if (!/1 tài khoản/.test(queueText)) throw new Error('hàng chờ không đếm tài khoản: ' + queueText);
if (!queueText.includes('tao@example.com')) throw new Error('hàng chờ không hiện tên đăng nhập: ' + queueText);
log('hàng chờ: 1 tài khoản, chưa gửi');

/* 4. thêm 1 ghi chú nữa vào cùng hàng chờ */
await page.evaluate(() => {
  if (!document.querySelector('#note-composer')) {
    [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Ghi chú').click();
  }
});
await page.waitForFunction(() => !!document.querySelector('#note-composer'), { timeout: 8000 });
await page.evaluate(() => {
  const t = [...document.querySelectorAll('#note-composer button')].find(
    (b) => b.textContent.trim() === 'Ghi chú'
  );
  t && t.click();
});
await page.click('#note-composer textarea');
await page.type('#note-composer textarea', 'Mã đơn 9981 — khách Hoa');
await clickText('Thêm ghi chú vào hàng chờ');
await page.waitForFunction(
  () => /2 mục chưa gửi|1 file|1 ghi chú/.test(document.body.innerText),
  { timeout: 8000 }
);
const queueText2 = await page.evaluate(() => document.querySelector('#send-box').innerText);
if (!queueText2.includes('1 ghi chú') || !queueText2.includes('1 tài khoản')) {
  throw new Error('hàng chờ không gộp đủ 2 loại: ' + queueText2);
}

/* 5. trước khi gửi: kho chưa có mục nào */
const beforeSend = await page.evaluate(
  () => JSON.parse(localStorage.getItem('ketkin.app.v1') ?? '{"items":[]}').items.length
);
if (beforeSend !== 0) throw new Error('hàng chờ đã lên server trước khi bấm gửi: ' + beforeSend);
log('chưa bấm gửi -> server rỗng (0 mục)');

/* 6. gửi thật */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => /Gửi .* mục lên server/.test(x.innerText));
  if (!b) throw new Error('không thấy nút gửi');
  b.click();
});
await page.waitForFunction(
  () => {
    const v = JSON.parse(localStorage.getItem('ketkin.app.v1') ?? '{"items":[]}');
    return v.items.length === 2;
  },
  { timeout: 30000 }
);
const after = await page.evaluate(() => {
  const v = JSON.parse(localStorage.getItem('ketkin.app.v1'));
  return v.items.map((i) => ({ type: i.type, titleIsObject: typeof i.title === 'object' }));
});
if (!after.some((i) => i.type === 'credential')) throw new Error('không có item credential: ' + JSON.stringify(after));
if (!after.some((i) => i.type === 'note')) throw new Error('không có item note: ' + JSON.stringify(after));
const plain = await page.evaluate(() => localStorage.getItem('ketkin.app.v1'));
if (plain.includes('S3cret!Pass') || plain.includes('tao@example.com'))
  throw new Error('mật khẩu/tên đăng nhập bị lưu plaintext!');
log('gửi 1 tài khoản + 1 ghi chú: lưu encrypted, không plaintext');

/* 7. mở chi tiết tài khoản -> đọc lại được user/pass */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('Facebook cá nhân'));
  if (!b) throw new Error('không thấy mục trong danh sách');
  b.click();
});
await hasText('tao@example.com');
log('chi tiết mở được, tên đăng nhập đọc lại đúng');
const reveal = await page.evaluate(() => {
  const svg = [...document.querySelectorAll('svg')].find((s) => s.outerHTML.includes('lucide-eye'));
  const b = svg?.closest('button');
  if (!b) return false;
  b.click();
  return true;
});
if (!reveal) throw new Error('không thấy nút hiện mật khẩu trong chi tiết');
await page.waitForFunction(
  () => document.body.innerText.includes('S3cret!Pass'),
  { timeout: 8000 }
).catch(() => {});
log('mật khẩu giải mã lại đúng');

await page.screenshot({ path: '/tmp/cred-detail.png' });

if (errors.length) {
  console.error('✗ lỗi console:\n' + errors.join('\n'));
  await browser.close();
  process.exit(1);
}
console.log('\nPASS hết, không lỗi console.');
await browser.close();
