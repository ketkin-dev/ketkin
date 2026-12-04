import puppeteer from 'puppeteer-core';
const URL='http://127.0.0.1:4173';
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[];
async function wire(p){p.on('pageerror',e=>errors.push('PAGEERROR '+e.message));p.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE '+m.text());});}
const wait=ms=>new Promise(r=>setTimeout(r,ms));

async function setup(p){
  await p.goto(URL,{waitUntil:'networkidle2'});
  await p.evaluate(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('ketkin.blobs.v1');q.onsuccess=q.onerror=q.onblocked=()=>r();});});
  await p.reload({waitUntil:'networkidle2'});
  const hasText=t=>p.waitForFunction(x=>document.body.innerText.includes(x),{timeout:20000},t);
  const clickText=t=>p.evaluate(x=>{const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(x));if(!el)throw new Error('no '+x);el.click();},t);
  await hasText('Két kín của bạn'); await clickText('Tạo két mới'); await hasText('Đặt mật khẩu mở két');
  const pw=await p.$$('input[type=password]'); await pw[0].type('matkhau123'); await pw[1].type('matkhau123');
  await clickText('Tiếp tục'); await hasText('12 từ khóa dự phòng');
  await p.evaluate(()=>document.querySelector('input[type=checkbox]').click());
  await clickText('Vào két'); await hasText('Thư mục mới');
  await clickText('Thư mục mới');
  await p.waitForSelector('input[placeholder^="Ví dụ"]');
  await p.type('input[placeholder^="Ví dụ"]','Album cưới 2026');
  await clickText('Tạo');
  await p.waitForFunction(()=>!document.querySelector('input[placeholder^="Ví dụ"]'),{timeout:10000});
  const up=await p.$('input[type=file]');
  await up.uploadFile(...[0,1,2,3,4,5].map(i=>`/tmp/zaka-test/album-${i}.jpg`));
  await p.waitForFunction(()=>document.body.innerText.includes('6 mục'),{timeout:20000});
  await clickText('Gửi');
  await p.waitForFunction(()=>!document.body.innerText.includes('mục chưa gửi'),{timeout:120000});
  await wait(1500);
  return {clickText,hasText};
}

/* light theme, mobile */
const p1=await b.newPage(); await wire(p1);
await p1.setViewport({width:430,height:932,deviceScaleFactor:2,isMobile:true});
const {clickText}=await setup(p1);
// toggle theme to light using the header theme button
const themeToggled=await p1.evaluate(()=>{
  const cands=[...document.querySelectorAll('button')].filter(b=>/Sáng|Tối|theme|🌙|☀|Mặt/i.test(b.textContent+b.getAttribute('aria-label')+b.title));
  if(cands[0]){cands[0].click();return true;}
  // fallback: set attribute on html
  document.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme')==='dark'?'light':'light');
  return false;
});
console.log('theme button', themeToggled);
await wait(700);
await p1.screenshot({path:'/tmp/zaka-shot/v2-light-toolbar.png'});
await clickText('Chọn'); await wait(500);
await p1.evaluate(()=>{const bs=[...document.querySelectorAll('.pick-box')];bs.slice(0,2).forEach(b=>b.click());});
await wait(300);
await p1.screenshot({path:'/tmp/zaka-shot/v2-light-select.png'});
await p1.close();

/* desktop 1280 */
const p2=await b.newPage(); await wire(p2);
await p2.setViewport({width:1280,height:900,deviceScaleFactor:1});
await setup(p2);
await wait(500);
await p2.screenshot({path:'/tmp/zaka-shot/v2-desktop.png'});
await p2.evaluate(()=>{const r=[...document.querySelectorAll('[data-row="item"]')].find(e=>e.textContent.includes('album-0.jpg'));if(r)r.querySelector('button').click();});
await wait(3500);
await p2.screenshot({path:'/tmp/zaka-shot/v2-desktop-detail.png'});
console.log('SHOTS2_OK', JSON.stringify(errors));
await b.close();
