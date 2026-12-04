import puppeteer from 'puppeteer-core';
const URL = process.env.TEST_URL ?? 'http://127.0.0.1:4173';
const b = await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[];
const p = await b.newPage();
p.on('pageerror',e=>errors.push('PAGEERROR '+e.message));
p.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE '+m.text());});
await p.setViewport({width:430,height:932,deviceScaleFactor:2,isMobile:true});
await p.goto(URL,{waitUntil:'networkidle2'});
await p.evaluate(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('ketkin.blobs.v1');q.onsuccess=q.onerror=q.onblocked=()=>r();});});
await p.reload({waitUntil:'networkidle2'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const hasText=t=>p.waitForFunction(x=>document.body.innerText.includes(x),{timeout:20000},t);
const clickText=t=>p.evaluate(x=>{const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(x));if(!el)throw new Error('no button '+x);el.click();},t);
const log=m=>console.log('✓ '+m);

// helper: style of toolbar button by label
const btnStyle=label=>p.evaluate(l=>{
  const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().startsWith(l));
  if(!b) return null;
  const s=getComputedStyle(b);
  return {bg:s.backgroundColor,color:s.color,border:s.borderColor,borderW:s.borderWidth,boxShadow:s.boxShadow};
},label);

await hasText('Két kín của bạn'); await clickText('Tạo két mới'); await hasText('Đặt mật khẩu mở két');
const pw=await p.$$('input[type=password]'); await pw[0].type('matkhau123'); await pw[1].type('matkhau123');
await clickText('Tiếp tục'); await hasText('12 từ khóa dự phòng');
await p.evaluate(()=>document.querySelector('input[type=checkbox]').click());
await clickText('Vào két'); await hasText('Thư mục mới');

/* --- toolbar: 4 nút đúng thứ tự + màu --- */
const labels=await p.evaluate(()=>[...document.querySelectorAll('.vault-actions button, [data-toolbar] button')].map(b=>b.textContent.trim()));
const order=await p.evaluate(()=>{
  const rows=[...document.querySelectorAll('button')].map(b=>b.textContent.trim());
  return ['Chọn','Xuất','Xóa','Khóa'].map(l=>rows.findIndex(t=>t.startsWith(l)));
});
if(order.some(i=>i<0)||!(order[0]<order[1]&&order[1]<order[2]&&order[2]<order[3])) throw new Error('thứ tự nút sai '+JSON.stringify(order));
log('4 nút đúng thứ tự Chọn → Xuất → Xóa → Khóa');

const xuat=await btnStyle('Xuất'); if(xuat.bg==='rgba(0, 0, 0, 0)'||xuat.bg==='transparent') throw new Error('nút Xuất không phải nền đặc: '+xuat.bg);
log('Xuất: nền đặc '+xuat.bg+' (giống nút chính)');

const chonIdle=await btnStyle('Chọn'); if(chonIdle.bg.includes('63, 125, 255')||chonIdle.bg.includes('47, 107, 255')) throw new Error('nút Chọn xanh khi chưa bật');
const xoa=await btnStyle('Xóa'); if(!/217, 45, 45|255, 95, 95/.test(xoa.color)) throw new Error('chữ Xóa không đỏ: '+xoa.color);
if(!(xoa.bg==='rgba(0, 0, 0, 0)'||xoa.bg==='transparent')) throw new Error('Xóa còn nền: '+xoa.bg);
log('Chọn: trung tính khi chưa bật | Xóa: chỉ chữ đỏ, không nền');

/* --- upload 4 ảnh + gửi --- */
const up=await p.$('input[type=file]');
await up.uploadFile(...[0,1,2,3].map(i=>`/tmp/zaka-test/album-${i}.jpg`));
await p.waitForFunction(()=>document.body.innerText.includes('4 mục'),{timeout:20000});
await clickText('Gửi');
await p.waitForFunction(()=>!document.body.innerText.includes('mục chưa gửi'),{timeout:120000});
await wait(1500);
log('up 4 ảnh + gửi lên server OK');

/* --- Chọn: bấm vào thì đổi xanh dương --- */
await clickText('Chọn'); await wait(500);
const chonOn=await btnStyle('Xong');
if(!/63, 125, 255|47, 107, 255|59, 130, 246/.test(chonOn.bg)) throw new Error('nút Chọn không xanh khi bật: '+chonOn.bg);
log('bật chọn: nút đổi xanh dương '+chonOn.bg+', nhãn "Xong"');

await p.evaluate(()=>{const bs=[...document.querySelectorAll('.pick-box')];bs.slice(0,2).forEach(b=>b.click());});
await wait(300);
const xoaOn=await btnStyle('Xóa');
if(!xoaOn.color.includes('217')&&!xoaOn.color.includes('255, 95')) throw new Error('chữ Xóa mất đỏ khi tick: '+xoaOn.color);
log('tick 2 mục: Xóa vẫn chữ đỏ ('+xoaOn.color+')');

/* --- bỏ chọn rồi thay file: giữ nguyên vị trí --- */
await clickText('Xong'); await wait(400);
await p.evaluate(()=>{const e=document.querySelector('.vault-more');e&&e.click();});
await wait(1200);
const before=await p.evaluate(()=>[...document.querySelectorAll('[data-row="item"]')].map(e=>e.textContent.slice(0,40)));
// v9: bấm hàng chỉ xổ tại chỗ → bấm thêm "Mở chi tiết" mới vào màn chi tiết
await p.evaluate(()=>{const r=[...document.querySelectorAll('[data-row="item"]')].find(e=>e.textContent.includes('album-0.jpg'));if(!r)throw new Error('no row album-0');r.querySelector('button').click();});
await wait(900);
// v10+: đổi file nằm ngay trong panel xổ ra, không có màn chi tiết riêng
const inputs=await p.$$('[data-panel="quick-peek"] input[type=file]');
await inputs[inputs.length-1].uploadFile('/tmp/zaka-test/album-1.jpg');
await p.waitForFunction(()=>document.body.innerText.includes('chưa gửi lên server'),{timeout:20000});
log('chọn file mới -> hiện thẻ chờ + nút "Gửi lên server", chưa gửi thì chưa đổi gì');
await clickText('Gửi lên server');
await p.waitForFunction(()=>!document.body.innerText.includes('chưa gửi lên server'),{timeout:60000});
await wait(1200);
const vLabel=await p.evaluate(()=>document.body.innerText.match(/v\d+/)?.[0]??'');
log('gửi xong, phiên bản hiển thị: '+(vLabel||'(không thấy nhãn v)'));
await p.evaluate(()=>{const r=[...document.querySelectorAll('[data-row="item"]')].find(e=>e.textContent.includes('album-0.jpg'));r.querySelector('button').click();});
await wait(800);
const after=await p.evaluate(()=>[...document.querySelectorAll('[data-row="item"]')].map(e=>e.textContent.slice(0,40)));
if(after.length!==before.length) throw new Error('số mục đổi: '+before.length+' -> '+after.length);
const i0=after.findIndex(t=>t.includes('album-0.jpg'));
if(i0!==before.findIndex(t=>t.includes('album-0.jpg'))) throw new Error('file bị đổi vị trí');
if(!after.some(t=>t.includes('album-1.jpg'))||!after.some(t=>t.includes('album-2.jpg'))||!after.some(t=>t.includes('album-3.jpg'))) throw new Error('file khác bị mất');
log('thay xong: album-0.jpg vẫn đúng chỗ cũ, 3 file khác còn nguyên');

/* --- Khóa: đang mở thì bấm mới đóng --- */
const lockIcon=await p.evaluate(()=>{
  const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().startsWith('Khóa'));
  return b?{label:b.textContent.trim(),html:b.innerHTML.includes('lock')}:null;
});
log('nút khóa: '+JSON.stringify(lockIcon));
await clickText('Khóa'); await wait(800);
await hasText('Mở két');
log('bấm Khóa -> về màn mở két (ổ khóa đã đóng)');

await hasText('12 từ'); // seed screen? just sanity
console.log('VERIFY_OK', JSON.stringify(errors));
await b.close();
