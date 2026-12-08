// Real browser on disposable candidate and baseline, with synthetic chat transport.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',before=process.env.REVIEW_BASELINE_URL;
for(const url of [base,before].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1');
const output='work/residual-ux-browser';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const sessions=new Map(),results=[],contexts=[];
const shot=(p,name)=>p.screenshot({path:output+'/'+name+'.png',fullPage:false});
async function session(url,width,theme,zoom){
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500,serviceWorkers:'block',storageState:sessions.get(url)});contexts.push(context);
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 if(!sessions.has(url)){const response=await context.request.post(url+'/api/auth/login',{data:{matricola:'DEMO',password:'DemoPassword!8'}});assert.equal(response.status(),200);sessions.set(url,await context.storageState());}
 const p=await context.newPage();p.setDefaultTimeout(15000);await p.goto(url+'/');await p.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='DEMO');await p.locator('#ui-loading').waitFor({state:'hidden'});
 await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});return {context,p};
}
async function open(p,view){await p.locator('[data-open-view="'+view+'"]').click();await p.locator('[data-view="'+view+'"]').waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});}
async function home(p){await p.locator('#btn-home').click();await p.locator('#dashboard').waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});}
async function discussion(p,label,strict){
 let items=[],posts=[],release,started;const waiting=new Promise(r=>started=r);
 await p.route('**/api/chat/messages*',async route=>{
  if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);started();await new Promise(r=>release=r);items.unshift({id:990001,user_id:999,author:'QA dimostrazione',body:body.body,reply_to:body.reply_to,reply_preview:'Test risposta',created_at:'2026-11-24 09:00:00'});return route.fulfill({status:201,json:{id:990001}});}
  return route.fulfill({json:{items:[...items],nextBefore:null,authorization_revision:0,permissions:{read:true,history:true,publish:true,reply:true,moderate:true,mark_read:true}}});
 });
 await open(p,'flotta');await p.locator('#fleet-tab-reports').click();await p.waitForFunction(()=>document.querySelector('#discussion-boat')?.options.length>1);await p.locator('#ui-loading').waitFor({state:'hidden'});
 assert.ok(await p.locator('#discussion-compose').isHidden());
 const id=await p.locator('#discussion-boat option').nth(1).getAttribute('value');
 await p.locator('#discussion-boat').evaluate((n,id)=>{n.value=id;n.dispatchEvent(new Event('change',{bubbles:true}));},id);
 const compose=p.locator('#discussion-compose'),input=p.locator('#discussion-text'),send=p.locator('#discussion-send');await compose.waitFor();await input.scrollIntoViewIfNeeded();
 const measure=()=>compose.evaluate(n=>{const i=n.querySelector('textarea'),b=n.querySelector('[type=submit]'),r=x=>{const a=x.getBoundingClientRect();return {w:a.width,h:a.height,x:a.x,y:a.y,overflow:x.scrollWidth-x.clientWidth}};return {form:r(n),field:r(i),button:r(b),whiteSpace:getComputedStyle(b).whiteSpace,audience:[...n.querySelectorAll('p')].filter(p=>/Visibile/.test(p.textContent)).length,status:document.querySelector('#discussion-status').textContent};});
 const m=await measure();results.push({label,discussion:m});await shot(p,label+'-discussione');
 if(!strict)return;
 assert.ok(m.field.w>=m.form.w-2&&m.button.h>=44&&m.whiteSpace==='nowrap',JSON.stringify(m));
 assert.equal(m.audience,1);assert.ok(!/Visibile/.test(m.status));assert.match(m.status,/Nessun messaggio/);
 if(await p.evaluate(()=>innerWidth)>600)assert.ok(m.button.w<m.field.w);
 await input.fill('Test dimostrativo lungo. '.repeat(24));await p.waitForFunction(()=>{const n=document.getElementById('discussion-text');return n.scrollHeight<=n.clientHeight+1;});await shot(p,label+'-messaggio-lungo');
 await input.focus();await p.keyboard.press('Tab');assert.equal(await send.evaluate(n=>n===document.activeElement),true);
 const sendClick=send.click();await waiting;await sendClick;assert.equal(await send.isDisabled(),true);assert.equal(await input.isDisabled(),true);await shot(p,label+'-invio');release();
 await p.locator('#discussion-log [data-id="990001"]').waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});assert.equal(await input.inputValue(),'');assert.equal(posts.length,1);assert.equal(posts[0].reply_to,null);await p.waitForFunction(()=>!document.getElementById('discussion-send')?.disabled);
 await p.locator('#discussion-log').getByRole('button',{name:'Rispondi',exact:true}).click();await p.locator('#discussion-reply').waitFor();assert.equal(await input.evaluate(n=>n===document.activeElement),true);
 await p.locator('#discussion-reply-cancel').click();await p.locator('#discussion-reply').waitFor({state:'hidden'});assert.equal(posts.length,1);
}
async function departures(p,label,strict){
 await home(p);await open(p,'orari');await p.locator('#schedule-tab-list').click();await p.locator('#gtfs-line-filter option').nth(1).waitFor({state:'attached'});
 if(strict){await p.locator('#gtfs-filter-toggle').click();await p.locator('#gtfs-filter-dialog').waitFor();}
 const ids=['gtfs-line-filter','gtfs-machine-filter','gtfs-duty-filter'].map(s=>s+'-trigger');
 const geo=()=>p.evaluate(ids=>({scroll:scrollY,items:ids.map(id=>{const n=document.getElementById(id),r=n.getBoundingClientRect(),l=n.closest('.field').querySelector('label').getBoundingClientRect();return {id,x:r.x,y:r.y,w:r.width,h:r.height,labelY:l.y,overflow:n.scrollWidth-n.clientWidth};}),list:document.getElementById('gtfs-list').getBoundingClientRect().y}),ids);
 const a=await geo();results.push({label,departures:a});if(strict){await shot(p,label+'-filtri');}else{if(await p.locator('#gtfs-filter-dialog').isVisible())await p.locator('#gtfs-filter-close').click();await p.locator('#gtfs-scope').scrollIntoViewIfNeeded();await shot(p,label+'-partenze');return;}
 for(const n of a.items){assert.ok(n.h>=44&&n.overflow<=1,JSON.stringify(n));}
 for(let i=0;i<a.items.length;i++)for(let j=i+1;j<a.items.length;j++){const x=a.items[i],y=a.items[j];if(Math.abs(x.labelY-y.labelY)<2){assert.ok(Math.abs(x.y-y.y)<=1&&Math.abs(x.h-y.h)<=1,JSON.stringify({x,y}));}else if(await p.evaluate(()=>innerWidth)<=600)assert.ok(Math.abs(x.x-y.x)<=1&&Math.abs(x.w-y.w)<=1);}
 for(const id of ids){const t=p.locator('#'+id);await t.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));await t.evaluate(n=>n.focus({preventScroll:true}));const g=await geo();await p.keyboard.press('ArrowDown');const panel=p.locator('#'+id.replace('-trigger','-choices'));await panel.waitFor();const h=await geo();assert.ok(Math.abs(g.scroll-h.scroll)<=1&&Math.abs(g.list-h.list)<=1,JSON.stringify({g,h}));for(let i=0;i<g.items.length;i++)for(const k of ['x','y','w','h'])assert.ok(Math.abs(g.items[i][k]-h.items[i][k])<=1,JSON.stringify({g,h}));await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);assert.equal(await t.evaluate(n=>n===document.activeElement),true);}
 await p.locator('#gtfs-filter-close').click();await p.locator('#gtfs-filter-dialog').waitFor({state:'hidden'});await p.locator('#gtfs-scope').scrollIntoViewIfNeeded();await shot(p,label+'-partenze');
 const now=p.locator('#gtfs-scope [data-scope=now]'),all=p.locator('#gtfs-scope [data-scope=all]');assert.equal(await now.getAttribute('aria-pressed'),'true');await all.click();assert.equal(await all.getAttribute('aria-pressed'),'true');assert.equal(await now.getAttribute('aria-pressed'),'false');assert.ok(await all.locator('svg').evaluate(n=>getComputedStyle(n).visibility==='visible'));
 const row=p.locator('#gtfs-list button[data-trip]').first();await row.waitFor();await row.scrollIntoViewIfNeeded();console.log('DEPARTURE_VIEWPORT '+label+' '+JSON.stringify(await p.evaluate(()=>({inner:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,visual:visualViewport.width,overflow:[...document.querySelectorAll('#schedule-list-panel *')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().right>visualViewport.width+1).slice(0,8).map(n=>({id:n.id,cls:n.className,right:n.getBoundingClientRect().right}))}))));await row.click();const rail=p.locator('#schedule-list-rail');await rail.waitFor();assert.equal(await p.locator('#schedule-tab-list').getAttribute('aria-selected'),'true');assert.ok(await p.locator('#schedule-trip-dialog').evaluate(n=>n.matches(':modal')));const close=p.locator('#schedule-list-rail-close');try{await close.click();}catch(e){console.error('TRIP_CLOSE_GEOMETRY '+label+' '+JSON.stringify(await close.evaluate(n=>{const r=n.getBoundingClientRect(),d=n.closest('dialog').getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {button:r.toJSON(),dialog:d.toJSON(),hit:hit?.id,viewport:{width:visualViewport.width,height:visualViewport.height,offsetTop:visualViewport.offsetTop,offsetLeft:visualViewport.offsetLeft,scale:visualViewport.scale},scrollY:window.scrollY};})));await shot(p,label+'-chiusura-errore');throw e;}await rail.waitFor({state:'hidden'});await p.locator('#schedule-list-panel').waitFor();assert.ok(await row.evaluate(n=>n===document.activeElement));await row.click();await rail.waitFor();await p.goBack();await rail.waitFor({state:'hidden'});assert.equal(await p.locator('#schedule-tab-list').getAttribute('aria-selected'),'true');assert.equal(await all.getAttribute('aria-pressed'),'true');await now.click();assert.equal(await now.getAttribute('aria-pressed'),'true');
}
async function swaps(p,label,strict,width){
 await home(p);await p.locator('#home-cambi').click();await p.locator('#swap-main').waitFor();const filter=p.locator('#swap-filter-toggle');await filter.click();const sheet=p.locator('.swap-sheet-dialog');await sheet.waitFor();const t=p.locator('#swap-filter-kind-trigger');await t.scrollIntoViewIfNeeded();await t.click();// The baseline can already include the v130 shared-choice control.
 const panel=p.locator(strict?'#swap-filter-kind-choices':'#swap-filter-kind-options:visible, #swap-filter-kind-choices:visible');await panel.waitFor();await shot(p,label+'-filtri-aperti');
 await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});if(strict)await p.waitForFunction(()=>!history.state?.aliChoice);
 const focus=await p.evaluate(()=>document.activeElement?.id||document.activeElement?.tagName);results.push({label,swapEscapeFocus:focus});await shot(p,label+'-filtri-escape');
 if(!strict)return;
 assert.equal(focus,'swap-filter-kind-trigger');assert.ok(await sheet.isVisible());
 for(const key of ['month','kind','line'])assert.ok(await p.locator('#swap-filter-'+key+'-trigger').evaluate(n=>n.classList.contains('shared-choice-trigger')));
 await p.keyboard.press('ArrowDown');await panel.waitFor();await p.keyboard.press('End');await p.keyboard.press('Enter');await panel.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);assert.equal(await p.locator('#swap-filter-kind').inputValue(),'rest');assert.equal(await t.evaluate(n=>n===document.activeElement),true);
 if(width<500)await t.tap();else await t.click();await panel.waitFor();await p.keyboard.press('Tab');await panel.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);assert.ok(await sheet.evaluate(n=>n.contains(document.activeElement)));
 await p.locator('#swap-clear-filters').click();assert.equal(await p.locator('#swap-filter-kind').inputValue(),'');assert.equal(await t.locator('.shared-choice-value').innerText(),'Tutte');
 await t.click();await panel.waitFor();await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);await p.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});await p.waitForFunction(()=>document.activeElement?.id==='swap-filter-toggle');
}
try{
 if(before){const {p,context}=await session(before,390,'light',100);try{await discussion(p,'prima-390-light-100',false);await departures(p,'prima-390-light-100',false);await swaps(p,'prima-390-light-100',false,390);}finally{await context.close();}}
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){const label='dopo-'+width+'-'+theme+'-'+zoom,{p,context}=await session(base,width,theme,zoom);try{await discussion(p,label,true);await departures(p,label,true);await swaps(p,label,true,width);console.log('RESIDUAL_MATRIX_OK '+label);}finally{await context.close();}}
 console.log('RESIDUAL_UX_BROWSER_OK '+JSON.stringify(results));
}finally{await writeFile(output+'/results.json',JSON.stringify(results,null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
