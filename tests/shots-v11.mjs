import puppeteer from 'puppeteer-core';
const URL = 'http://127.0.0.1:4173';
const b = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(theme, tag, full = true) {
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
    await new Promise((r) => {
      const q = indexedDB.deleteDatabase('ketkin.drafts.v1');
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
  }, theme);
  await p.reload({ waitUntil: 'networkidle2' });
  const hasText = (t) =>
    p.waitForFunction((x) => document.body.textContent.includes(x), { timeout: 20000 }, t);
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

  for (const n of ['Album cưới 2026', 'Hợp đồng 2026']) {
    await clickText('Thư mục mới');
    await p.waitForSelector('input[placeholder^="Ví dụ"]');
    await p.type('input[placeholder^="Ví dụ"]', n);
    await clickText('Tạo');
    await p.waitForFunction(() => !document.querySelector('input[placeholder^="Ví dụ"]'), {
      timeout: 10000,
    });
    await wait(200);
  }

  // thêm 2 ghi chú có thật trong thư mục
  for (const [title, body] of [
    ['Mã két sắt văn phòng', '4128 — đổi mỗi quý'],
    ['Thông tin khách quen', 'Chị Lan — 0903 xxx — hợp đồng 12 tháng'],
  ]) {
    await clickText('Ghi chú');
    await hasText('Ghi chú mới');
    await p.type('input[placeholder="Tiêu đề (không bắt buộc)"]', title);
    await p.type('textarea', body);
    await clickText('Thêm ghi chú vào hàng chờ');
    await wait(250);
  }
  await clickText('Gửi 2 mục lên server');
  await p.waitForFunction(() => !document.body.textContent.includes('mục chưa gửi'), {
    timeout: 60000,
  });
  await wait(900);

  await p.screenshot({ path: `/tmp/zaka-shot/v11-${tag}-1-danh-sach.png` });

  if (full) {
    // hộp thoại xác nhận xóa tài khoản
    await clickText('Xóa tài khoản');
    await hasText('Toàn bộ két');
    await wait(400);
    await p.screenshot({ path: `/tmp/zaka-shot/v11-${tag}-2-xoa-tai-khoan.png` });
    await clickText('Hủy');
    await wait(400);
  }

  // chế độ chọn + chip "Di chuyển tới…"
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find((d) =>
      d.className.includes('overflow-y-auto')
    );
    if (el) el.scrollTop = 0;
  });
  await clickText('Chọn');
  await wait(300);
  // mở rộng danh sách để thấy các mục
  await p.evaluate(() => document.querySelector('.vault-more')?.click());
  await wait(500);
  await p.evaluate(() => {
    [...document.querySelectorAll('[data-row="item"] input[type=checkbox]')]
      .slice(0, 2)
      .forEach((x) => x.click());
  });
  await wait(400);
  if (full) await p.screenshot({ path: `/tmp/zaka-shot/v11-${tag}-3-chon-di-chuyen.png` });

  await clickText('Di chuyển tới…');
  await hasText('Chọn thư mục đích');
  await wait(400);
  await p.screenshot({ path: `/tmp/zaka-shot/v11-${tag}-4-hop-di-chuyen.png` });

  await p.close();
}

await run('light', 'sang', true);
await run('dark', 'toi', false);
console.log('SHOTS_OK', JSON.stringify(errors));
await b.close();
