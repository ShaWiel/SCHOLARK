import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

// Exercise the real cadence policy independently of the browser/GPU speed.
const rendererSource=readFileSync(new URL('../scholark-v134-immersive-3d.js',import.meta.url),'utf8');
const pacingStart=rendererSource.indexOf('function frameInterval('),pacingEnd=rendererSource.indexOf('function tick(',pacingStart);
assert.ok(pacingStart>=0&&pacingEnd>pacingStart);
const frameInterval=vm.runInNewContext(rendererSource.slice(pacingStart,pacingEnd)+'\nframeInterval');
assert.equal(frameInterval(false,16,2,1),33,'responsive desktop gets smoother cadence');
assert.equal(frameInterval(false,55,3,1),99,'slow frame delivery backs off rendering');
assert.equal(frameInterval(true,16,2,1),68,'mobile retains a conservative render budget');
assert.equal(frameInterval(false,16,2,4),58,'multiple visible scenes share the frame budget');
assert.equal(frameInterval(false,150,100,1),150,'backoff remains bounded');

const base=(process.argv[2]||'http://127.0.0.1:10000').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1});
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log('R307 BROWSER LOG',m.type(),m.text().slice(0,900))});
 await page.goto(base+'/#home',{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForTimeout(6000);
 console.log('R307 PRECHECK',JSON.stringify(await page.evaluate(()=>({body:document.body?.className,root:!!document.querySelector('#v280-editorial-home'),loader:!!window.__SCHOLAVERUM_R307_3D__,state:window.__SCHOLAVERUM_R307_3D__?.state?.(),css:!!document.querySelector('#scholaverum-r307-3d-style'),webgl2:!!document.createElement('canvas').getContext('webgl2'),scripts:[...document.querySelectorAll('script[src]')].filter(x=>x.src.includes('v134')).map(x=>x.src)}))));
 await page.waitForFunction(()=>document.body?.classList.contains('v280-home-rebuild')&&
   window.__SCHOLAVERUM_R307_3D__?.state().scenes>=8 &&
   document.querySelector('#scholaverum-r307-3d-style'),null,{timeout:60000});
 await page.waitForFunction(()=>!!document.querySelector('#v280-hero .v299-logo, #v280-hero img[src*="scholaverum-official-"]'),null,{timeout:60000});
 await page.waitForTimeout(950);
 let status=await page.evaluate(()=>({
   version:window.__SCHOLAVERUM_R307_3D__.version,
   state:window.__SCHOLAVERUM_R307_3D__.state(),
   surfaces:document.querySelectorAll('.v307-gpu').length,
   gallery:document.querySelectorAll('.v298-feature-graphic > .v307-gpu').length,
   duo:document.querySelectorAll('.v280-panel-graphic > .v307-gpu').length,
   theater:!!document.querySelector('#v280-demo > .v307-theater-world'),
   hero:!!document.querySelector('#v280-hero > .v307-cosmic-background'),
   officialLogo:!!document.querySelector('#v280-hero .v299-logo, #v280-hero img[src*="scholaverum-official-"]'),
   tools:document.querySelectorAll('.v280-tool').length,
   toolSculptures:document.querySelectorAll('.v307-tool-sculpture').length,
   toolRoutes:[...document.querySelectorAll('.v307-tool-open')].map(n=>n.dataset.v280Route),
   dock:document.querySelectorAll('.v306-journey').length,
   pricing:document.querySelectorAll('#v41-home-pricing .v41-plan').length,
   stylesheet:[...document.styleSheets].some(s=>s.href?.includes('v134-immersive-3d.css')),
   introBackground:getComputedStyle(document.querySelector('#v280-intro')).backgroundImage,
   toolkitBackground:getComputedStyle(document.querySelector('#v280-tools')).backgroundImage,
   overflow:document.documentElement.scrollWidth-innerWidth
 }));
 console.log('R307 IMMERSIVE INITIAL',JSON.stringify(status));
 console.log('R307 HERO BRAND DIAGNOSTIC',JSON.stringify(await page.evaluate(()=>({heroCount:document.querySelectorAll('#v280-hero').length,artHtml:document.querySelector('#v280-hero .v280-hero-art')?.outerHTML.slice(0,1100),heroImageSrcs:[...document.querySelectorAll('#v280-hero img')].map(n=>n.getAttribute('src')).slice(0,8),otherBrand:[...document.querySelectorAll('[class*=v299-logo],[class*=v292-sphere],img[src*=official]')].slice(0,12).map(n=>n.tagName+':'+n.className+':'+n.getAttribute('src'))}))));
 // r308 specifically validates that the former flat hero planet is replaced
 // by the true 3D surface and the official brand remains on top.
 const gpuAvailable=await page.evaluate(()=>!!document.createElement('canvas').getContext('webgl2'));
 if(gpuAvailable){
  await page.waitForFunction(()=>document.querySelector('#v280-hero')?.dataset.v308Planet==='celestial-homeworld',null,{timeout:15000});
  const celestial=await page.evaluate(()=>({
   renderer:window.__SCHOLAVERUM_R307_3D__?.state?.().planet,
   legacyVisibility:getComputedStyle(document.querySelector('.v299-planet-canvas')).visibility,
   orbVisibility:getComputedStyle(document.querySelector('.v301-front-orbs-canvas')).visibility,
   mark:!!document.querySelector('#v280-hero .v299-logo'),
   shader:document.querySelector('#v280-hero .v307-cosmic-background')?.dataset.scene
  }));
  assert.equal(celestial.renderer,'celestial-homeworld','new physically illuminated 3D hero scene active');
  assert.equal(celestial.legacyVisibility,'hidden','2D planet cannot obscure real 3D scene');
  assert.equal(celestial.orbVisibility,'hidden','legacy orbs cannot cover physical satellites');
  assert.ok(celestial.mark,'official SCHOLAVERUM crest preserved on the 3D world');
  assert.equal(celestial.shader,'cosmos');
  // r309 acceptance contract: a real compiled 3D planet and eclipse path,
  // not a cosmetic CSS overlay; the orbital shader must remain GPU driven.
  const photoreal=await page.evaluate(()=>{
   const canvas=document.querySelector('#v280-hero > .v307-cosmic-background');
   const gl=canvas?.getContext('webgl2'),program=gl?.getParameter(gl.CURRENT_PROGRAM);
   const eclipse=program?gl.getUniformLocation(program,'introProgress'):null;
   const detail=program?gl.getUniformLocation(program,'quality'):null;
   return{
    version:window.__SCHOLAVERUM_R307_3D__?.state?.().heroVersion,
    linked:!!program&&gl.getProgramParameter(program,gl.LINK_STATUS),
    eclipseUniform:!!eclipse,
    qualityUniform:!!detail,
    eclipseProgress:eclipse?gl.getUniform(program,eclipse):null,
    quality:detail?gl.getUniform(program,detail):null
   };
  });
  assert.equal(photoreal.version,'photoreal-eclipse','r309 new planet/eclipsing shader is active');
  assert.ok(photoreal.linked&&photoreal.eclipseUniform&&photoreal.qualityUniform,
   'r309 has a linked physically rendered 3D world and independently animated eclipse uniforms');
  assert.ok(photoreal.quality>0.65,'desktop should use high-detail planet materials');
  const r309Source=await(await page.request.get(base+'/scholark-v134-immersive-3d.js')).text();
  assert.match(r309Source,/vec3 heroWorld\(/,'r309 rich planet shader ships in the production bundle');
  assert.match(r309Source,/float craterField\(/,'r309 cratered independent moons ship in the bundle');
  assert.match(r309Source,/float eclipseVisibility=/,'r309 3D eclipse travels through the hero renderer');
  await page.evaluate(()=>window.__SCHOLAVERUM_R299_PLANET__?.skip?.());
  await page.waitForTimeout(280);
  const skipped=await page.evaluate(()=>{
   const gl=document.querySelector('#v280-hero > .v307-cosmic-background')?.getContext('webgl2');
   const prog=gl?.getParameter(gl.CURRENT_PROGRAM);
   const pos=prog?gl.getUniformLocation(prog,'introProgress'):null;
   return pos?gl.getUniform(prog,pos):null;
  });
  assert.ok(skipped>=11.9,'skipping the eclipse must restore the normal 3D planet immediately');

 }
 assert.equal(status.version,'r307-webgl-universe');
 assert.equal(status.surfaces,8,'hero + four illustrated features + theater + two full panels');
 assert.equal(status.gallery,4,'all four feature gallery cards have a distinct WebGL stage');
 assert.equal(status.duo,2,'language and school discovery panels receive 3D scenes');
 assert.ok(status.hero&&status.theater,'hero and feature theater have GPU backgrounds');
 assert.ok(status.officialLogo,'approved official SCHOLAVERUM logo must remain');
 assert.equal(status.tools,6,'all six toolkit cards must remain');
 assert.equal(status.toolSculptures,6,'every toolkit feature gets its own dimensional sculpture');
 assert.deepEqual(status.toolRoutes,['ai','tutor','planner','flashcards','progress','schools'],'all toolkit routes open actual feature screens');
 assert.equal(status.dock,4,'all four first-screen navigation buttons must remain');
 assert.ok(status.pricing>=2,'pricing must not disappear');
 assert.ok(status.stylesheet,'r307 CSS must load, never show r306-only homepage');
 assert.match(status.introBackground,/gradient/i,'intro is reimagined with a dimensional background');
 assert.match(status.toolkitBackground,/gradient/i,'toolkit is part of the immersive universe');
 assert.ok(status.overflow<=8,'desktop must have no horizontal overflow');

 // A localized gallery replacement must not rebuild the hero or the other GPU scenes.
 const repair=await page.evaluate(()=>{
   const runtime=window.__SCHOLAVERUM_R307_3D__;
   const hero=document.querySelector('#v280-hero > .v307-gpu');
   const gallery=[...document.querySelectorAll('.v298-feature-graphic > .v307-gpu')];
   const old=gallery[0],host=old.parentElement;
   old.remove();
   runtime.mount();
   return {heroRetained:hero===document.querySelector('#v280-hero > .v307-gpu'),neighborRetained:gallery[1]===document.querySelectorAll('.v298-feature-graphic > .v307-gpu')[1],repaired:!!host.querySelector(':scope > canvas.v307-gpu')&&host.querySelector(':scope > canvas.v307-gpu')!==old,scenes:runtime.state().scenes,count:document.querySelectorAll('.v307-gpu').length};
 });
 assert.deepEqual(repair,{heroRetained:true,neighborRetained:true,repaired:true,scenes:8,count:8},'incremental scene repair preserves unaffected canvas identities');
 // Account dialogs should preempt decorative frame work and resume normally when closed.
 await page.waitForFunction(()=>!!window.__SCHOLARK_LAUNCH__?.privacy&&!!window.__SCHOLAVERUM_R299_PLANET__&&!!window.__SCHOLAVERUM_R300_COSMOS__,null,{timeout:15000});
 const paused=await page.evaluate(()=>{
   window.__SCHOLARK_LAUNCH__.privacy();
   const frameCounts=()=>({planet:window.__SCHOLAVERUM_R299_PLANET__.state().renderedFrames,cosmos:window.__SCHOLAVERUM_R300_COSMOS__.state().frames});
   const before=frameCounts();
   return new Promise(resolve=>setTimeout(()=>resolve({before,after:frameCounts(),open:document.querySelector('#v116-dialog')?.classList.contains('open'),animation:getComputedStyle(document.querySelector('#v280-editorial-home')).animationPlayState}),350));
 });
 assert.ok(paused.open,'privacy dialog remains open');
 assert.deepEqual(paused.after,paused.before,'decorative planet and cosmic rendering must pause during privacy interaction');
 assert.equal(paused.animation,'paused','background animation pauses under account modal');
 await page.locator('#v116-dialog [data-v116-close]').click();
 await page.waitForFunction(()=>!document.querySelector('#v116-dialog')?.classList.contains('open'),null,{timeout:5000,polling:100});
 await page.locator('#v280-theater').scrollIntoViewIfNeeded();
 await page.waitForTimeout(800);
 await page.locator('[data-v280-tab="schools"]').click();
 await page.waitForFunction(()=>document.querySelector('#v280-app-preview')?.dataset.scene==='schools');
 const theater=await page.evaluate(()=>({
  scene:document.querySelector('#v280-app-preview')?.dataset.scene,
  bg:document.querySelector('#v280-demo .v307-theater-world')?.dataset.scene,
  runtime:window.__SCHOLAVERUM_R307_3D__.state()
 }));
 assert.equal(theater.scene,'schools','3D theater must track real school search tab');
 assert.equal(theater.bg,'theater','GPU stage must be the live selected-feature renderer');
 await ctx.close();

 const mobile=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:'reduce'});
 const mp=await mobile.newPage();mp.on('pageerror',e=>errors.push(e.message));
 await mp.goto(base+'/#home',{waitUntil:'domcontentloaded',timeout:60000});
 await mp.waitForFunction(()=>window.__SCHOLAVERUM_R307_3D__?.state().scenes===8,null,{timeout:60000});
 const m=await mp.evaluate(()=>({
  overflow:document.documentElement.scrollWidth-innerWidth,
  scenes:window.__SCHOLAVERUM_R307_3D__.state().scenes,
  reduced:window.__SCHOLAVERUM_R307_3D__.state().reduced,
  dockCols:getComputedStyle(document.querySelector('.v306-hero-dock')).gridTemplateColumns.split(' ').length,
  toolsCols:getComputedStyle(document.querySelector('.v280-tools')).gridTemplateColumns.split(' ').length
 }));
 assert.ok(m.overflow<=8,'no mobile horizontal overflow '+JSON.stringify(m));
 assert.equal(m.scenes,8);
 assert.equal(m.reduced,true,'reduced motion should render still GPU frames');
 assert.equal(m.dockCols,2);
 assert.equal(m.toolsCols,1);
 await mobile.close();
 assert.deepEqual(errors,[],'no JS page errors');
 console.log('PASS r307: 8 WebGL2-capable stages, full homepage theme, feature routing, logo, pricing, mobile and reduced motion');
}finally{await browser.close()}
