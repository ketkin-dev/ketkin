import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p = await b.newPage();
await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:4173',{waitUntil:'networkidle2'});
await p.evaluate(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('ketkin.blobs.v1');q.onsuccess=q.onerror=q.onblocked=()=>r();});});
await p.reload({waitUntil:'networkidle2'});
const click=async t=>{await p.evaluate(x=>{const el=[...document.querySelectorAll('button')].find(b=>b.textContent.includes(x)); if(!el) throw new Error('no '+x); el.click();},t);};
await p.waitForFunction(()=>document.body.innerText.includes('Két kín'),{timeout:20000});
await click('Tạo két mới');
await p.waitForFunction(()=>document.querySelectorAll('input[type=password]').length===2);
const pw=await p.$$('input[type=password]'); await pw[0].type('matkhau123'); await pw[1].type('matkhau123');
await click('Tiếp tục');
await p.waitForFunction(()=>document.body.innerText.includes('12 từ khóa'),{timeout:20000});
await p.evaluate(()=>document.querySelector('input[type=checkbox]').click());
await click('Vào két');
await p.waitForFunction(()=>document.body.innerText.includes('Thư mục mới'),{timeout:25000});
async function newFolder(name){
  await click('Thư mục mới');
  await p.waitForFunction(()=>!!document.querySelector('input[placeholder^="Ví dụ: Video"]'));
  const i=await p.$('input[placeholder^="Ví dụ: Video"]'); await i.type(name);
  await p.evaluate(()=>{const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Tạo'); el.click();});
  await p.waitForFunction(n=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes(n)),{timeout:15000},name);
}
async function enter(name){
  await click(name);
  await p.waitForFunction(n=>document.querySelector('.truncate.text-center')?.innerText===n,{timeout:15000},name);
}
await newFolder('Video');
await newFolder('Video tháng 11');
await newFolder('Hình ảnh gia đình');
await newFolder('Hợp đồng 2026');
await enter('Video tháng 11');
await newFolder('Ngày 5/11');
await enter('Ngày 5/11');
const inp=await p.$('input[type=file]');
await inp.uploadFile('/tmp/zaka-test/test-image.png','/tmp/zaka-test/test-video.mp4','/tmp/zaka-test/test-note.txt');
await p.waitForFunction(()=>document.body.innerText.includes('test-video.mp4'),{timeout:40000});
await new Promise(r=>setTimeout(r,800));
await p.screenshot({path:'/tmp/zaka-shot/mobile-files.png'});
await click('test-video.mp4');
await p.waitForFunction(()=>{const v=document.querySelector('video');return !!v&&v.readyState>=2&&v.videoWidth>0;},{timeout:40000});
await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:'/tmp/zaka-shot/mobile-video.png'});
console.log('OK shots');
await b.close();
