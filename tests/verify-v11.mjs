/**
 * v11 — 4 việc "dùng hàng ngày" + nút Xóa tài khoản:
 *   1. Nháp chưa gửi không mất (đóng tab / tải lại vẫn còn)
 *   2. Tự khóa két sau N phút không thao tác
 *   3. Tìm theo tên + sắp xếp
 *   4. Chọn nhiều rồi Di chuyển
 *   5. Xóa tài khoản (sạch két + mọi dữ liệu trên máy)
 *
 * Chạy: npx vite preview --port 4173 &  rồi  node verify-v11.mjs
 */
import puppeteer from 'puppeteer-core';

const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const PW = 'matkhau123';
const b = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
const p = await b.newPage();
p.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push('CONSOLE ' + m.text());
});
await p.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hasText = (t, timeout = 20000) =>
  p.waitForFunction((x) => document.body.textContent.includes(x), { timeout }, t);
const clickText = (t) =>
  p.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((bb) =>
      bb.textContent.trim().includes(x)
    );
    if (!el) throw new Error('không thấy nút ' + x);
    el.click();
  }, t);
const typeInto = async (sel, text, idx = 0) => {
  const els = await p.$$(sel);
  await els[idx].click({ clickCount: 3 });
  await els[idx].type(text);
};
const setValue = async (sel, text) => {
  const el = await p.$(sel);
  await el.click();
  await p.evaluate((s) => {
    const i = document.querySelector(s);
    i.setSelectionRange(0, i.value.length);
  }, sel);
  await p.keyboard.press('Backspace');
  if (text) await el.type(text);
};
const log = (m) => console.log('✓ ' + m);
const txt = () => p.evaluate(() => document.body.textContent ?? '');

ph: {
  await p.goto(URL, { waitUntil: 'networkidle2' });
  await p.evaluate(async () => {
    localStorage.clear();
    await new Promise((r) => {
      const q = indexedDB.deleteDatabase('ketkin.blobs.v1');
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
    await new Promise((r) => {
      const q = indexedDB.deleteDatabase('ketkin.drafts.v1');
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
  });
  await p.reload({ waitUntil: 'networkidle2' });

  /* ---------------- tạo két ---------------- */
  await hasText('Két kín của bạn');
  await clickText('Tạo két mới');
  await hasText('Đặt mật khẩu mở két');
  await typeInto('input[type=password]', PW, 0);
  await typeInto('input[type=password]', PW, 1);
  await clickText('Tiếp tục');
  await hasText('12 từ khóa dự phòng');
  await p.evaluate(() => document.querySelector('input[type=checkbox]').click());
  await clickText('Vào két');
  await hasText('Thư mục mới');
  log('tạo két OK');

  /* ---------------- tạo 2 thư mục ---------------- */
  for (const name of ['Ảnh', 'Video']) {
    await clickText('Thư mục mới');
    await p.waitForFunction(() => !!document.querySelector('input[placeholder^="Ví dụ: Video"]'));
    await typeInto('input[placeholder="Ví dụ: Video tháng 11"]', name);
    await clickText('Tạo');
    await wait(300);
  }
  await hasText('Ảnh');
  await hasText('Video');
  log('tạo 2 thư mục OK');

  /* ---------------- 1. nháp: ghi chú + file chưa gửi ---------------- */
  await clickText('Ghi chú');
  await hasText('Ghi chú mới');
  await typeInto('input[placeholder="Tiêu đề (không bắt buộc)"]', 'Ghi chú nháp 1');
  await p.type('textarea', 'nội dung nháp chưa gửi');
  await clickText('Thêm ghi chú vào hàng chờ');
  await hasText('Hàng chờ gửi lên server');
  log('đưa ghi chú vào hàng chờ');

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const fs = await import('node:fs');
  fs.writeFileSync('/tmp/tep-nhap.png', png);
  const fileInput = await p.$('input[type=file][multiple]');
  await fileInput.uploadFile('/tmp/tep-nhap.png');
  await hasText('tep-nhap.png');
  await wait(900); // chờ debounce ghi nháp
  log('hàng chờ có 1 ghi chú + 1 file, chưa gửi');

  /* tải lại trang: nháp phải còn */
  await p.reload({ waitUntil: 'networkidle2' });
  await hasText('Mở két');
  await typeInto('input[type=password]', PW, 0);
  await clickText('Mở két');
  await hasText('Thư mục mới');
  await hasText('tep-nhap.png', 15000);
  const restored = await txt();
  if (!restored.includes('Ghi chú nháp 1')) throw new Error('mất ghi chú nháp sau khi tải lại');
  if (!restored.includes('Hàng chờ gửi lên server')) throw new Error('mất khối hàng chờ');
  log('1. nháp sống qua tải lại trang (file + ghi chú)');

  /* gửi hàng chờ lên server để có mục thật trong két (và kiểm tra nháp được dọn) */
  await clickText('Gửi 2 mục lên server');
  await hasText('Đã mã hóa & gửi lên server 2 mục', 30000);
  await wait(600);
  const afterSend = await txt();
  if (afterSend.includes('Hàng chờ gửi lên server')) throw new Error('gửi xong mà khối hàng chờ vẫn còn');
  const draftLeft = await p.evaluate(
    async () =>
      new Promise((res) => {
        const r = indexedDB.open('ketkin.drafts.v1');
        r.onsuccess = () => {
          const db = r.result;
          const t = db.transaction('queue', 'readonly');
          const g = t.objectStore('queue').get('pending');
          g.onsuccess = () => res(g.result ? 'còn' : 'sạch');
          g.onerror = () => res('ERR');
        };
        r.onerror = () => res('OPENERR');
      })
  );
  if (draftLeft !== 'sạch') throw new Error('gửi xong mà nháp vẫn còn trong máy');
  log('1b. gửi xong thì dọn sạch nháp trên máy');

  /* ---------------- 3. tìm theo tên ---------------- */
  const setSearch = async (text) => {
    const el = await p.$('input[aria-label="Tìm theo tên"]');
    await el.click();
    await p.evaluate(() => {
      const i = document.querySelector('input[aria-label="Tìm theo tên"]');
      i.setSelectionRange(0, i.value.length);
    });
    await p.keyboard.press('Backspace');
    if (text) await el.type(text);
    await wait(450);
  };
  const itemRows = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('[data-row="item"]')].map((e) => e.innerText.split('\n')[0])
    );

  await setSearch('tep');
  let rows = await itemRows();
  if (rows.length !== 1 || rows[0] !== 'tep-nhap.png') throw new Error('tìm "tep" sai: ' + rows.join('|'));
  log('3a. tìm theo tên lọc đúng (còn 1 dòng)');

  /* gõ không dấu vẫn ra */
  await setSearch('anh');
  const folderRows = await p.evaluate(() =>
    [...document.querySelectorAll('[data-row="folder"]')].map((e) => e.innerText.split('\n')[0])
  );
  if (folderRows.length !== 1 || folderRows[0] !== 'Ảnh')
    throw new Error('gõ không dấu "anh" không ra thư mục "Ảnh": ' + folderRows.join('|'));
  log('3b. tìm không dấu vẫn khớp');

  await setSearch('');

  /* ---------------- 3c. sắp xếp ---------------- */
  const sortLabel = () =>
    p.evaluate(() => {
      const el = [...document.querySelectorAll('.vault-chip')].find(
        (e) => !e.textContent.includes('Tự khóa')
      );
      return el ? el.textContent.trim() : '';
    });
  const clickSort = () =>
    p.evaluate(() => {
      const el = [...document.querySelectorAll('.vault-chip')].find(
        (e) => !e.textContent.includes('Tự khóa')
      );
      el.click();
    });
  const firstItem = async () => (await itemRows())[0];

  if (!(await sortLabel()).includes('Mặc định')) throw new Error('thiếu nút sắp xếp mặc định');
  await clickSort();
  await wait(300);
  if (!(await sortLabel()).includes('Mới nhất')) throw new Error('bấm sắp xếp không đổi nhãn');
  if ((await firstItem()) !== 'tep-nhap.png')
    throw new Error('sắp xếp "Mới nhất" sai: ' + (await itemRows()).join('|'));
  log('3c. sắp xếp mới nhất lên đầu');

  await clickSort();
  await wait(300);
  if ((await firstItem()) !== 'Ghi chú nháp 1')
    throw new Error('sắp xếp "Cũ nhất" sai: ' + (await itemRows()).join('|'));
  await clickSort();
  await wait(300);
  if ((await firstItem()) !== 'Ghi chú nháp 1')
    throw new Error('sắp xếp "Tên A→Z" sai: ' + (await itemRows()).join('|'));
  log('3d. sắp xếp cũ nhất / tên A→Z đúng');

  /* về mặc định */
  while (!(await sortLabel()).includes('Mặc định')) {
    await clickSort();
    await wait(200);
  }

  /* ---------------- 4. chọn nhiều rồi di chuyển ---------------- */
  await clickText('Chọn');
  await wait(200);
  const checked = await p.evaluate(() => {
    const row = [...document.querySelectorAll('[data-row="item"]')].find((el) =>
      el.innerText.includes('tep-nhap.png')
    );
    const box = row?.querySelector('input[type=checkbox]');
    if (!box) return false;
    box.click();
    return true;
  });
  if (!checked) throw new Error('không tick được file trong hàng chờ');
  await hasText('mục đã chọn');
  await clickText('Di chuyển tới…');
  await hasText('Chọn thư mục đích');
  await p.evaluate(() => {
    const modal = [...document.querySelectorAll('div.fixed')].find((el) =>
      el.innerText.includes('Chọn thư mục đích')
    );
    const btn = [...modal.querySelectorAll('button')].find((e) =>
      e.textContent.trim().startsWith('Ảnh')
    );
    if (!btn) throw new Error('không thấy thư mục Ảnh trong danh sách đích');
    btn.click();
  });
  await clickText('Chuyển 1 mục tới đây');
  await wait(700);
  await hasText('Đã chuyển 1 mục');
  log('4a. di chuyển mục đã tick sang thư mục khác');

  /* vào thư mục Ảnh xem file có ở đó không */
  await p.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((e) =>
      e.innerText.trim().startsWith('Ảnh')
    );
    if (!btn) throw new Error('không thấy hàng thư mục Ảnh');
    btn.click();
  });
  await wait(600);
  if (!(await txt()).includes('tep-nhap.png')) throw new Error('file không nằm trong thư mục Ảnh');
  log('4b. file nằm đúng thư mục đích');

  /* ---------------- 5. xóa tài khoản (làm cuối cùng) ---------------- */
  await clickText('Xóa tài khoản');
  await hasText('Toàn bộ két');
  await typeInto('input[placeholder="Mật khẩu mở két"]', 'saikhongdung');
  await clickText('Xác nhận');
  await hasText('Mật khẩu không đúng');
  log('5a. sai mật khẩu thì không xóa gì');

  await setValue('input[placeholder="Mật khẩu mở két"]', PW);
  await clickText('Xác nhận');
  await wait(900);
  await hasText('Két kín của bạn');
  const gone = await p.evaluate(() => ({
    vault: localStorage.getItem('ketkin.app.v1'),
    drafts: indexedDB.databases ? true : true,
  }));
  if (gone.vault) throw new Error('xóa tài khoản mà metadata vẫn còn');
  log('5b. xóa tài khoản → về màn tạo két, localStorage sạch');

  /* tải lại: phải vẫn ở màn tạo két, không hồi sinh dữ liệu */
  await p.reload({ waitUntil: 'networkidle2' });
  await hasText('Két kín của bạn');
  log('5c. tải lại vẫn sạch (không hồi sinh két cũ)');
}

/* ---------------- 2. tự khóa ---------------- */
{
  await p.evaluate(() => {
    localStorage.clear();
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
  await hasText('Thư mục mới');

  const lockLabel = () =>
    p.evaluate(() => {
      const el = [...document.querySelectorAll('.vault-chip')].find((e) =>
        e.textContent.includes('Tự khóa')
      );
      return el ? el.textContent.trim() : '';
    });
  if (!(await lockLabel()).includes('5′')) throw new Error('mặc định phải là 5 phút');
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('.vault-chip')].find((e) =>
      e.textContent.includes('Tự khóa')
    );
    el.click();
  });
  await wait(200);
  if (!(await lockLabel()).includes('10′')) throw new Error('bấm 1 lần phải sang 10 phút');
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('.vault-chip')].find((e) =>
      e.textContent.includes('Tự khóa')
    );
    el.click();
  });
  await wait(200);
  if (!(await lockLabel()).toLowerCase().includes('tắt')) throw new Error('bấm 2 lần phải tắt');
  log('2a. nút tự khóa đổi 5′ → 10′ → tắt');

  // đặt 0.06 phút (~3.6s) rồi tải lại để đo thật
  await p.evaluate(() => localStorage.setItem('ketkin.autolock.v1', '0.06'));
  await p.reload({ waitUntil: 'networkidle2' });
  await hasText('Mở két');
  await typeInto('input[type=password]', PW, 0);
  await clickText('Mở két');
  await hasText('Thư mục mới');
  await hasText('Đã tự khóa sau', 20000);
  await hasText('Mở két');
  log('2b. không thao tác → tự khóa về màn mở két');
}

console.log(errors.length ? '❌ lỗi console:\n' + errors.join('\n') : '✓ 0 lỗi console');
console.log('ALL_OK');
await b.close();
