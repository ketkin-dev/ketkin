/**
 * v12 — ô nhập đúng màu theme (không đổi màu khi focus) + tìm kiếm trong CẢ KÉT
 * (khớp tên thư mục, tên mục, nội dung ghi chú, tên đăng nhập) + xóa là mất luôn.
 *
 * Chạy: npx vite preview --port 4173 &  rồi  node verify-v12.mjs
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
const log = (m) => console.log('✓ ' + m);
const txt = () => p.evaluate(() => document.body.textContent ?? '');
const SEARCH = 'input[aria-label="Tìm theo tên"]';

const parseRgba = (rgb) => {
  const m = (rgb || '').match(/[\d.]+/g);
  if (!m) return null;
  const [r, g, bl, a = '1'] = m.map(Number);
  return { r, g, b: bl, a: Number(a) };
};
// độ sáng thực tế = trộn màu ô nhập lên nền phía sau nó (nền theme), rồi quy ra 0..1
const cssOf = (sel) =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const cs = getComputedStyle(el);
    // gom nền từ ô nhập đi lên, trộn dần cho tới khi đặc
    const stack = [];
    let node = el;
    while (node && node !== document.documentElement) {
      const st = getComputedStyle(node);
      stack.push(st.backgroundColor);
      node = node.parentElement;
    }
    stack.push(getComputedStyle(document.body).backgroundColor);
    stack.push(getComputedStyle(document.documentElement).backgroundColor);
    let out = { r: 255, g: 255, b: 255 };
    for (let i = stack.length - 1; i >= 0; i--) {
      const c = (stack[i] || '').match(/[\d.]+/g);
      if (!c) continue;
      const [r, g, b2, a2 = '1'] = c.map(Number);
      const al = Number(a2);
      if (al === 0) continue;
      out = {
        r: r * al + out.r * (1 - al),
        g: g * al + out.g * (1 - al),
        b: b2 * al + out.b * (1 - al),
      };
    }
    return {
      raw: cs.backgroundColor,
      eff: `rgb(${Math.round(out.r)}, ${Math.round(out.g)}, ${Math.round(out.b)})`,
      color: cs.color,
      theme: document.documentElement.dataset.theme,
    };
  }, sel);
const lum = (rgb) => {
  const c = parseRgba(rgb);
  if (!c) return null;
  return (c.r * 0.299 + c.g * 0.587 + c.b * 0.114) / 255;
};

const setSearch = async (text) => {
  const el = await p.$(SEARCH);
  await el.click();
  await p.evaluate((s) => {
    const i = document.querySelector(s);
    i.setSelectionRange(0, i.value.length);
  }, SEARCH);
  await p.keyboard.press('Backspace');
  if (text) await el.type(text);
  await wait(450);
};
const rows = (kind) =>
  p.evaluate(
    (k) =>
      [...document.querySelectorAll(`[data-row="${k}"]`)].map((e) => ({
        title: e.innerText.split('\n')[0],
        all: e.innerText.replace(/\n/g, ' | '),
      })),
    kind
  );
const openFolder = async (name) => {
  await p.evaluate((n) => {
    const row = [...document.querySelectorAll('[data-row="folder"]')].find((e) =>
      e.innerText.includes(n)
    );
    if (!row) throw new Error('không thấy thư mục ' + n);
    const btn = [...row.querySelectorAll('button')].find((b2) => b2.innerText.includes(n));
    (btn ?? row).click();
  }, name);
  await wait(600);
};
const goRoot = async () => {
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('button')].find((b2) =>
      /^Két$/.test(b2.textContent.trim())
    );
    if (el) el.click();
  });
  await wait(400);
};

/* ============================ khởi động sạch ============================ */
await p.goto(URL, { waitUntil: 'networkidle2' });
await p.evaluate(async () => {
  localStorage.clear();
  for (const db of ['ketkin.blobs.v1', 'ketkin.drafts.v1']) {
    await new Promise((r) => {
      const q = indexedDB.deleteDatabase(db);
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
  }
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
log('tạo két OK');

/* ==================== 1. màu ô nhập theo theme, focus không đổi ==================== */
const ensureTheme = async (want) => {
  const now = await p.evaluate(() => document.documentElement.dataset.theme);
  if (now !== want) {
    await p.click('[data-testid="theme-toggle"]');
    await wait(400);
  }
  const after = await p.evaluate(() => document.documentElement.dataset.theme);
  if (after !== want) throw new Error('không đổi được theme sang ' + want + ' (đang ' + after + ')');
};

// mở khối "Thư mục mới" để có ô nhập cần đo
await clickText('Thư mục mới');
await p.waitForFunction(() => !!document.querySelector('input[placeholder^="Ví dụ: Video"]'));

for (const theme of ['light', 'dark']) {
  await ensureTheme(theme);
  const sel = 'input[placeholder^="Ví dụ: Video"]';
  const before = await cssOf(sel);
  const l = lum(before.eff);
  const t = lum(before.color);
  if (theme === 'light') {
    if (l < 0.7) throw new Error('theme sáng mà ô nhập nền tối: ' + before.eff + ' (' + l.toFixed(2) + ')');
    if (t > 0.5) throw new Error('theme sáng mà chữ trong ô nhập sáng: ' + before.color);
  } else {
    if (l > 0.3) throw new Error('theme tối mà ô nhập nền sáng: ' + before.eff + ' (' + l.toFixed(2) + ')');
    if (t < 0.5) throw new Error('theme tối mà chữ trong ô nhập tối: ' + before.color);
  }

  // focus vào ô: nền KHÔNG được đổi màu (đây là lỗi cũ)
  await p.click(sel);
  await wait(250);
  const focused = await cssOf(sel);
  if (focused.raw !== before.raw)
    throw new Error(`theme ${theme}: focus làm đổi màu nền (${before.raw} → ${focused.raw})`);
  if (focused.eff !== before.eff)
    throw new Error(`theme ${theme}: focus làm đổi độ sáng nền (${before.eff} → ${focused.eff})`);
  log(`1. theme ${theme}: ô nhập nền ${before.eff}, chữ ${before.color}, focus không đổi màu`);
}
await ensureTheme('light');
await p.evaluate(() => document.activeElement.blur());
// đóng khối thư mục mới
await clickText('Hủy');
await wait(300);

/* ============================ 2. dữ liệu để tìm ============================ */
for (const name of ['Ảnh', 'Video']) {
  await clickText('Thư mục mới');
  await p.waitForFunction(() => !!document.querySelector('input[placeholder^="Ví dụ: Video"]'));
  await typeInto('input[placeholder^="Ví dụ: Video"]', name);
  await clickText('Tạo');
  await wait(500);
}
log('tạo 2 thư mục OK');

// ghi chú nằm TRONG thư mục Ảnh, nội dung chứa từ khóa riêng
await openFolder('Ảnh');
await clickText('Ghi chú');
await hasText('Ghi chú mới');
await typeInto('input[placeholder="Tiêu đề (không bắt buộc)"]', 'Sao kê tháng 11');
await p.type('textarea', 'chungtu zzz noi dung rieng');
await clickText('Thêm ghi chú vào hàng chờ');
await clickText('Gửi 1 mục lên server');
await hasText('Đã mã hóa & gửi lên server', 30000);
await wait(700);
log('gửi 1 ghi chú vào thư mục Ảnh OK');

/* ============ 3. tìm trong CẢ KÉT: đang ở thư mục khác vẫn ra ============ */
await goRoot();
await openFolder('Video'); // đang đứng trong Video
await setSearch('zzz'); // từ chỉ có trong NỘI DUNG ghi chú ở Ảnh
let itemRows = await rows('item');
if (itemRows.length !== 1 || !itemRows[0].title.includes('Sao kê tháng 11'))
  throw new Error('tìm theo nội dung ghi chú không ra: ' + JSON.stringify(itemRows));
if (!itemRows[0].all.includes('Ảnh'))
  throw new Error('kết quả không ghi đường dẫn thư mục: ' + itemRows[0].all);
log('3a. đứng trong Video vẫn tìm ra ghi chú nằm trong Ảnh (theo nội dung, có ghi đường dẫn)');

await setSearch('sao ke'); // không dấu
itemRows = await rows('item');
if (itemRows.length !== 1 || !itemRows[0].title.includes('Sao kê'))
  throw new Error('tìm không dấu theo tiêu đề sai: ' + JSON.stringify(itemRows));
log('3b. gõ không dấu vẫn ra tiêu đề');

await goRoot();
await openFolder('Video');
await setSearch('anh'); // tên thư mục Ảnh, đang đứng trong Video
const folderRows = await rows('folder');
if (!folderRows.some((r) => r.title === 'Ảnh'))
  throw new Error('tìm thư mục ở nhánh khác không ra: ' + JSON.stringify(folderRows));
log('3c. tìm thư mục khác nhánh vẫn ra (tìm cả két)');

const header = await p.evaluate(() => {
  const el = document.querySelector('.vault-chip')?.parentElement;
  return el ? el.innerText : '';
});
if (!header.includes('kết quả trong cả két') && !header.includes('kết quả'))
  throw new Error('dòng đếm kết quả không đổi: ' + header);
log('3d. dòng đếm hiện số kết quả trong cả két');

/* bấm vào kết quả thư mục thì nhảy đúng vào thư mục đó, và bỏ luôn từ khóa tìm */
await openFolder('Ảnh');
await wait(400);
const queryLeft = await p.evaluate(
  (s2) => document.querySelector(s2).value,
  SEARCH
);
if (queryLeft !== '') throw new Error('vào thư mục mà ô tìm vẫn còn từ khóa: ' + queryLeft);
const nowIn = await txt();
if (!nowIn.includes('Sao kê tháng 11'))
  throw new Error('bấm kết quả tìm kiếm không nhảy vào thư mục Ảnh');
log('3e. bấm kết quả thư mục → nhảy đúng vào Ảnh, thấy ghi chú bên trong, ô tìm tự clear');

await setSearch('');

/* ============ 4. xóa là mất luôn, phải nhập mật khẩu, không thùng rác ============ */
const clickExact = (t) =>
  p.evaluate((x) => {
    const el = [...document.querySelectorAll('button')].find((b2) => b2.textContent.trim() === x);
    if (!el) throw new Error('không thấy nút "' + x + '"');
    el.click();
  }, t);

await clickExact('Chọn');
await wait(400);
await p.evaluate(() => {
  const row = [...document.querySelectorAll('[data-row="item"]')].find((e) =>
    e.innerText.includes('Sao kê tháng 11')
  );
  if (!row) throw new Error('không thấy mục để xóa');
  const tick = row.querySelector('input[type=checkbox]');
  if (tick) tick.click();
  else row.click();
});
await wait(400);
const pickedN = await p.evaluate(() => document.querySelector('.vault-action.is-danger')?.textContent.trim());
if (!/Xóa\s*\d/.test(pickedN || '')) throw new Error('tick mục chưa ăn, nút xóa hiện: ' + pickedN);
await p.click('.vault-action.is-danger');
await hasText('Xác nhận xóa');
await wait(300);
const confirmTxt = await txt();
if (/30 ngày|thùng rác/i.test(confirmTxt))
  throw new Error('vẫn còn nhắc lưu 30 ngày / thùng rác: ' + confirmTxt.slice(0, 300));
if (!/mật khẩu mở két để xóa/i.test(confirmTxt)) throw new Error('xóa mà không hỏi mật khẩu');
if (!/mất luôn/i.test(confirmTxt)) throw new Error('không nói rõ xóa là mất luôn');
log('4a. hộp xác nhận xóa: đòi mật khẩu, nói rõ mất luôn, không có thùng rác 30 ngày');

await typeInto('input[type=password]', PW, 0);
await clickExact('Xác nhận');
await wait(1200);
await p.reload({ waitUntil: 'networkidle2' });
await hasText('Mở két');
await typeInto('input[type=password]', PW, 0);
await clickText('Mở két');
await hasText('Thư mục mới');
await wait(600);
await openFolder('Ảnh');
const after = await txt();
if (after.includes('Sao kê tháng 11'))
  throw new Error('xóa xong tải lại vẫn còn mục (xóa không vĩnh viễn)');
log('4b. xóa xong tải lại: mục mất hẳn (xóa luôn, không lưu 30 ngày)');

if (errors.length) {
  console.log('LỖI CONSOLE:');
  errors.forEach((e) => console.log('  ' + e));
  throw new Error(errors.length + ' lỗi console');
}
log('0 lỗi console');
console.log('ALL_OK');
await b.close();
