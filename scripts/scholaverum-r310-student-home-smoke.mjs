import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=(process.argv[2]||'http://127.0.0.1:10000').replace(/\/$/,'');
const browser=await chromium.launch({headless:true});
try{
 for(const [width,height] of [[1440,900],[390,844]]){
 const page=await browser.newPage({viewport:{width,height}});
 const errors=[],retired=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/scholark-v(?:100-home-cinematics|128-cinematic-studio|129-knowledge-planet|130-cosmic-worlds|133-cinematic-worlds|134-immersive-3d)\.js/.test(r.url()))retired.push(r.url())});
 await page.addInitScript(()=>localStorage.setItem('scholark_ui_language','en'));
 await page.goto(base+'/#home',{waitUntil:'domcontentloaded',timeout:45000});
 await page.waitForSelector('#v280-hero .study-desk',{state:'visible',timeout:45000});
 await page.waitForSelector('#v280-hero .study-active',{timeout:15000});
 assert.equal(await page.locator('#v280-editorial-home').count(),1);
 assert.equal(await page.locator('#v280-editorial-home canvas, #v280-editorial-home .v292-sphere-stage').count(),0);
 assert.equal(await page.locator('.v280-tool').count(),9);
 await page.locator('[data-study-pause]').click();
 assert.equal(await page.locator('[data-study-pause]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#v280-hero .study-bars i').first().evaluate(el=>getComputedStyle(el).animationPlayState),'paused');
 await page.locator('[data-study-pause]').click();
 await page.locator('#v280-tab-tutor').click();
 assert.equal(await page.locator('#v280-tab-tutor').getAttribute('aria-selected'),'true');
 await page.locator('#v280-tab-tutor').press('ArrowRight');
 assert.equal(await page.locator('#v280-tab-language').getAttribute('aria-selected'),'true');
 await page.waitForSelector('#v280-pricing-slot #v41-home-pricing .v41-plan',{state:'visible',timeout:45000});
 const prices=await page.locator('#v280-pricing-slot .v41-price').allTextContents();
 assert.deepEqual(prices.map(p=>p.replace(/\s+/g,' ').trim()),['$0 / month','$14.99 / month','$19.99 / month']);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=8));
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await page.locator('#v280-hero .study-bars i').first().evaluate(el=>getComputedStyle(el).animationName),'none');
 await page.locator('#v280-hero [data-v280-route="ai"]').click();
 await page.waitForFunction(()=>location.hash==='#ai'&&!document.body.classList.contains('v280-home-rebuild'),null,{timeout:25000});
 assert.equal(await page.locator('#v280-editorial-home .study-active').count(),0);
 await page.evaluate(()=>location.hash='#home');
 await page.waitForSelector('#v280-hero',{state:'visible',timeout:25000});
 assert.equal(await page.locator('#v280-hero').count(),1);
 assert.deepEqual(retired,[]);
 assert.deepEqual(errors,[]);
 await page.close();
 }
 console.log('PASS student homepage: motion, accessibility, legacy isolation, pricing and routes');
}finally{await browser.close()}
