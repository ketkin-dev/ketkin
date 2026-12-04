import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:4173';
const OUT = '/tmp/zaka-shot';
fs.mkdirSync(OUT, { recursive: true });
const PW = 'matkhau123';
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hasText = (t, timeout = 30000) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t);
const clickText = (t) => p.evaluate((x) => {
  const el = [...document.querySelectorAll('button')].find((bb) => bb.textContent.trim().includes(x));
  if (!el) throw new Error('no button ' + x);
  el.click();
}, t);
const typeInto = async (sel, val, idx = 0) => {
  const els = await p.$$(sel);
  await els[idx].click({ clickCount: 3 });
  await els[idx].type(val);
};

await p.goto(URL, { waitUntil: 'networkidle2' });
await p.evaluate(async () => {
  localStorage.clear();
  for (const db of ['ketkin.blobs.v1', 'ketkin.drafts.v1'])
    await new Promise((r) => { const q = indexedDB.deleteDatabase(db); q.onsuccess = q.onerror = q.onblocked = () => r(); });
});
await p.reload({ waitUntil: 'networkidle2' });
await hasText('Két kín của bạn');
await clickText('Tạo két mới');
await hasText('Đặt mật khẩu mở két');
await typeInto('input[type=password]', PW, 0);
await typeInto('input[type=password]', PW, 1);
await clickText('Tiếp tục');
await hasText('12 từ khóa dự phòng');
await p.evaluate(() => document.querySelector('input[type=checkbox]').click());
await clickText('Vào két');
await hasText('Tải file lên');

const newFolder = async (name) => {
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('button')].find((bb) => (bb.getAttribute('title') || '').includes('Tạo thư mục') || bb.textContent.includes('Thư mục mới'));
    if (!el) throw new Error('no folder btn');
    el.click();
  });
  await wait(400);
  await typeInto('input[placeholder="Ví dụ: Video tháng 11"]', name, 0);
  await clickText('Tạo');
  await wait(700);
};
await newFolder('Anh');
await newFolder('Hop dong');
await newFolder('Video');

const openFolder = (name) => p.evaluate((x) => {
  const row = [...document.querySelectorAll('[data-row="folder"]')].find((e) => e.innerText.trim().includes(x));
  if (!row) throw new Error('no folder row ' + x);
  const btn = [...row.querySelectorAll('button')].find((b) => b.innerText.trim().includes(x));
  (btn || row.querySelector('button')).click();
}, name);
await openFolder('Anh');
await wait(800);
const up = await p.$('input[type=file][multiple]');
await up.uploadFile('/tmp/zaka-test/album-0.jpg', '/tmp/zaka-test/pho-0.jpg');
await hasText('Gửi 2 mục', 30000);
await clickText('Gửi 2 mục');
await hasText('Đã mã hóa & gửi lên server', 90000);
await wait(1500);
await p.evaluate(() => {
  const el = [...document.querySelectorAll('button')].find((bb) => (bb.getAttribute('aria-label') || bb.getAttribute('title') || '').includes('Về két') || bb.textContent.trim() === 'Két');
  el?.click();
});
await wait(900);

const shot = async (name) => { await wait(400); await p.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); };
await shot('v12-sang-1-danh-sach');

// o nhap trong khung thu muc moi
await p.evaluate(() => {
  const el = [...document.querySelectorAll('button')].find((bb) => (bb.getAttribute('title') || '').includes('Tạo thư mục'));
  el?.click();
});
await wait(600);
await shot('v12-sang-2-o-nhap');
const reloadUnlocked = async () => {
  await p.reload({ waitUntil: 'networkidle2' });
  await wait(800);
  await typeInto('input[type=password]', PW, 0);
  await p.keyboard.press('Enter');
  await hasText('Tải file lên', 30000);
  await wait(800);
};
await reloadUnlocked();

// tim ca ket tu goc
await typeInto('input[placeholder*="Tìm"]', 'pho', 0);
await wait(900);
await shot('v12-sang-3-tim-ca-ket');
await p.evaluate(() => { const i = document.querySelector('input[placeholder*="Tìm"]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(600);

// hop xoa
await clickText('Chọn');
await wait(500);
await p.evaluate(() => { document.querySelector('[data-row="item"] input[type=checkbox]')?.click(); });
await wait(500);
const danger = await p.$('.vault-action.is-danger');
await danger.click();
await wait(800);
await shot('v12-sang-4-hop-xoa');
await reloadUnlocked();
await clickText('Chọn');
await wait(400);
await clickText('Chọn');

// ban toi
for (const t of ['dark']) {
  await p.evaluate((x) => localStorage.setItem('ketkin.theme', x), t);
  await p.reload({ waitUntil: 'networkidle2' });
  await wait(800);
  await typeInto('input[type=password]', PW, 0);
  await p.keyboard.press('Enter');
  await hasText('Tải file lên', 30000);
  await wait(800);
  await shot('v12-toi-1-danh-sach');
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('button')].find((bb) => (bb.getAttribute('title') || '').includes('Tạo thư mục'));
    el?.click();
  });
  await wait(600);
  await shot('v12-toi-2-o-nhap');
}
await p.evaluate(() => {
  const el = [...document.querySelectorAll('button')].find((bb) => bb.textContent.trim().startsWith('Ghi chú') && bb.offsetParent);
  el?.click();
});
await wait(700);
await typeInto('input[placeholder*="Tiêu đề"]', 'Hop dong thue nha', 0);
await p.click('textarea');
await wait(300);
await typeInto('textarea', 'Thanh toan 12 trieu', 0);
await shot('v12-sang-2b-o-nhap-soan');
await p.evaluate(() => {
  const el = [...document.querySelectorAll('button')].find((bb) => bb.textContent.trim().startsWith('Ghi chú') && bb.offsetParent);
  el?.click();
});
await wait(300);


console.log('DONE');
await b.close();
