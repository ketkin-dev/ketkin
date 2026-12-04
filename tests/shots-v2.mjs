import puppeteer from 'puppeteer-core';
const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const b = await puppeteer.launch({ executablePath:'/usr/local/bin/chromium', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage']});
const p = await b.newPage();
const errors=[];
p.on('pageerror', e=>errors.push('PAGEERROR '+e.message));
p.on('console', m=>{ if(m.type()==='error') errors.push('CONSOLE '+m.text()); });
await p.setViewport({width:430,height:932,deviceScaleFactor:2,isMobile:true});
await p.goto(URL,{waitUntil:'networkidle2'});
await p.evaluate(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('ketkin.blobs.v1');q.onsuccess=q.onerror=q.onblocked=()=>r();});});
await p.reload({waitUntil:'networkidle2'});
const hasText=t=>p.waitForFunction(x=>document.body.innerText.includes(x),{timeout:20000},t);
const clickText=t=>p.evaluate(x=>{const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(x));if(!el)throw new Error('no '+x);el.click();},t);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const shot=async n=>{await wait(400);await p.screenshot({path:`/tmp/zaka-shot/${n}.png`});};

await hasText('Két kín của bạn'); await clickText('Tạo két mới'); await hasText('Đặt mật khẩu mở két');
const pw=await p.$$('input[type=password]'); await pw[0].type('matkhau123'); await pw[1].type('matkhau123');
await clickText('Tiếp tục'); await hasText('12 từ khóa dự phòng');
await p.evaluate(()=>document.querySelector('input[type=checkbox]').click());
await clickText('Vào két'); await hasText('Thư mục mới');
for (const n of ['Album cưới 2026','Retouch khách','Chọn lọc']) {
  await clickText('Thư mục mới');
  await p.waitForSelector('input[placeholder^="Ví dụ"]');
  await p.click('input[placeholder^="Ví dụ"]');
  await p.type('input[placeholder^="Ví dụ"]', n);
  await clickText('Tạo');
  await p.waitForFunction(()=>!document.querySelector('input[placeholder^="Ví dụ"]'),{timeout:10000});
  await wait(150);
}
const up=await p.$('input[type=file]');
await up.uploadFile(...[0,1,2,3,4,5].map(i=>`/tmp/zaka-test/album-${i}.jpg`));
await p.waitForFunction(()=>document.body.innerText.includes('6 mục'),{timeout:20000});
await clickText('Gửi');
await p.waitForFunction(()=>!document.body.innerText.includes('mục chưa gửi'),{timeout:120000});
await wait(1500);
await shot('v2-toolbar');
await clickText('Chọn');
await wait(500);
await shot('v2-select-on');
// tick 2 items (checkbox in rows)
await p.evaluate(()=>{const bs=[...document.querySelectorAll('.pick-box')];bs.slice(0,2).forEach(b=>b.click());});
await wait(300);
await shot('v2-select-picked');
await clickText('Chọn'); // turn off
await wait(500);
await clickText('Xổ ra');
await wait(1200);
// open a file detail by clicking the row
await p.evaluate(()=>{const r=[...document.querySelectorAll('[data-row="item"]')].find(e=>e.textContent.includes('album-0.jpg'));if(!r)throw new Error('no row album-0');r.querySelector('button').click();});
await wait(3500);
await shot('v2-detail');
// stage a replacement
const inputs = await p.$$('input[type=file]');
await inputs[inputs.length-1].uploadFile('/tmp/zaka-test/album-1.jpg');
await wait(600);
await shot('v2-replace-staged');
// lock state check: go back, click Khóa
await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>/Đóng|Quay lại|Về|Xong/.test(x.textContent));if(!b)throw new Error('no close');b.click();});
await wait(400);
await clickText('Khóa');
await wait(600);
await shot('v2-locked');
console.log('SHOTS_OK', JSON.stringify(errors));
await b.close();
