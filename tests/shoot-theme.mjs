import puppeteer from 'puppeteer-core';
const URL = 'http://127.0.0.1:4199/';
const browser = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true });
await page.goto(URL, { waitUntil: 'networkidle2' });
await new Promise(r=>setTimeout(r,800));
const theme1 = await page.evaluate(()=>document.documentElement.dataset.theme);
await page.screenshot({ path: '/tmp/zaka-shot/theme-light.png' });
// dark
await page.evaluate(()=>{ const b=document.querySelector('[data-testid="theme-toggle"]'); b.click(); });
await new Promise(r=>setTimeout(r,600));
const theme2 = await page.evaluate(()=>document.documentElement.dataset.theme);
await page.screenshot({ path: '/tmp/zaka-shot/theme-dark.png' });
console.log(JSON.stringify({theme1, theme2}));
await browser.close();
