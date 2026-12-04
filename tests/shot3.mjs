import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto('http://127.0.0.1:4173', { waitUntil: 'networkidle2' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: '/tmp/zaka-shot/welcome2.png' });

const click = (t) => p.evaluate((x) => {
  const el = [...document.querySelectorAll('button')].find((n) => n.textContent.includes(x));
  if (!el) throw new Error('no btn ' + x); el.click();
}, t);
await click('Tạo két mới');
const ins = await p.$$('input[type=password]');
await ins[0].type('matkhau123'); await ins[1].type('matkhau123');
await click('Tiếp tục');
await p.waitForFunction(() => document.body.innerText.includes('12 từ khóa dự phòng'));
const seed = await p.evaluate(() => [...document.querySelector('.grid-cols-3').children].map(c => c.querySelectorAll('span')[1].textContent).join(' '));
await p.evaluate(() => document.querySelector('input[type=checkbox]').click());
await click('Vào két');
await p.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.includes('Thêm mục')), { timeout: 25000 });

for (const [t, u, n] of [['Facebook','me@example.com','abc123xyz'], ['Ngân hàng VCB','0938xxxxxx','SieuMatKhau!']]) {
  await click('Thêm mục');
  await p.waitForFunction(() => document.body.innerText.includes('TIÊU ĐỀ') || document.body.innerText.includes('Tiêu đề'));
  await click('Tài khoản / mật khẩu');
  await new Promise(r => setTimeout(r, 200));
  const t0 = await p.$$('input');
  await t0[0].type(t);
  await new Promise(r => setTimeout(r, 100));
  const t1 = await p.$$('input');
  await t1[1].type(u);
  const t2 = await p.$$('input');
  await t2[2].type(n);
  await click('Mã hóa & lưu');
  await p.waitForFunction((x) => document.body.innerText.includes(x) && [...document.querySelectorAll('button')].some(b=>b.textContent.includes('Thêm mục')), { timeout: 25000 }, t);
}
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: '/tmp/zaka-shot/vault2.png' });
await b.close();
console.log('ok', seed.split(' ').length);
