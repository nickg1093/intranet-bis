// Regression for first access and history on the isolated review fixture.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {pickChoice} from './browser-choice.mjs';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',before=process.env.REVIEW_BASELINE_URL;
for(const url of [base,before].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1');
const output='work/navigation-audit-browser';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const results=[],contexts=[],sessions=new Map();
async function session(url,account,width=390,theme='light',zoom=100){
 const key=url+'|'+account;
 const context=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block',storageState:sessions.get(key)});contexts.push(context);
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 // Each viewport gets a fresh browser context, but not a fresh login.
 if(!sessions.has(key)){
  assert.equal((await context.request.post(url+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);
  sessions.set(key,await context.storageState());
 }
 const page=await context.newPage();page.setDefaultTimeout(15000);
 await page.goto(url+'/');await page.waitForFunction(account=>document.getElementById('prof-mat')?.textContent===account,account);
 await page.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});
 return {context,page};
}
const shot=(p,name)=>p.screenshot({path:output+'/'+name+'.png',fullPage:false});
async function open(p,view){await p.locator('[data-open-view="'+view+'"]').click();await p.locator('[data-view="'+view+'"]').waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});}
async function countDialogs(p){return p.locator('[role=dialog]:visible,dialog[open]:visible').count();}
async function chooseGeometry(p,id,label){
 const trigger=p.locator('#'+id+'-trigger');
 // Center the field before the click (Playwright may otherwise auto-scroll
 // partially visible controls underneath the sticky header at 200%).
 await trigger.evaluate(n=>n.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const ids=[id+'-trigger','gtfs-scope','gtfs-stop-filter','tide-chart-heading','shift-paid'];
 const snapshot=ids=>({scrollX:window.scrollX,scrollY:window.scrollY,positions:ids.map(id=>document.getElementById(id)).filter(n=>n?.getClientRects().length).map(n=>({id:n.id,x:n.getBoundingClientRect().x,y:n.getBoundingClientRect().y,w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height}))});
 await trigger.evaluate((n,ids)=>{n.addEventListener('click',()=>{window.__geometryBefore={scrollX:window.scrollX,scrollY:window.scrollY,positions:ids.map(id=>document.getElementById(id)).filter(n=>n?.getClientRects().length).map(n=>({id:n.id,x:n.getBoundingClientRect().x,y:n.getBoundingClientRect().y,w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height}))};},{capture:true,once:true});},ids);
 await trigger.click();await p.locator('#'+id+'-choices').waitFor();
 const first=await p.evaluate(()=>window.__geometryBefore),after=await p.evaluate(snapshot,ids);
 assert.equal(after.positions.length,first.positions.length);
 for(const k of ['scrollX','scrollY'])assert.ok(Math.abs(first[k]-after[k])<=1,label+' '+id+' '+k+' '+JSON.stringify({first,after}));
 for(let i=0;i<first.positions.length;i++)for(const k of ['x','y','w','h'])assert.ok(Math.abs(first.positions[i][k]-after.positions[i][k])<=1,label+' '+id+' '+k+' '+JSON.stringify({first,after}));
 await p.keyboard.press('Escape');await p.locator('#'+id+'-choices').waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);
 results.push(label+' '+id+' stable');
}
try{
 if(before){
  const {page}=await session(before,'FRESHQA');
  await page.locator('#access-notice').waitFor();
  // Baseline screenshots are documentary, not an assertion that the old bug always reproduces.
  await shot(page,'prima-accesso');results.push('baseline first access visible dialogs: '+await countDialogs(page));
 }
 {
  const {page,context}=await session(base,'FRESHQA');
  // Force the actual operational API to require acknowledgement; no fake privacy events.
  await page.evaluate(()=>void fetch('/api/boats'));
  await page.locator('#access-notice').waitFor();assert.equal(await countDialogs(page),1);
  await page.locator('#access-notice-dismiss').check();
  await page.locator('#access-notice a').click();
  await page.locator('#reminder-legal-title').waitFor();assert.equal(await countDialogs(page),1);
  await page.locator('#access-notice [data-legal-content] h1').waitFor();
  await shot(page,'dopo-accesso-informativa');
  await page.getByRole('button',{name:'Torna alla scelta'}).click();assert.ok(await page.locator('#access-notice-dismiss').isChecked());
  await page.locator('#access-notice-ok').click();
  await page.locator('.privacy-screen:visible').first().waitFor();
  assert.equal(await countDialogs(page),1);assert.match(await page.locator('.privacy-screen:visible').innerText(),/Presa visione/);
  await shot(page,'dopo-presa-visione');
  await page.getByRole('button',{name:'Leggi l’informativa completa',exact:true}).click();
  await page.locator('#privacy-full-title').waitFor();assert.equal(await countDialogs(page),1);
  await page.getByRole('button',{name:'Chiudi informativa',exact:true}).click();
  await page.getByRole('button',{name:'Ho letto e compreso',exact:true}).click();
  await page.locator('.privacy-screen:visible').waitFor({state:'hidden'});
  await page.locator('[data-open-view="turni"]').click();
  await page.getByRole('button',{name:'Non attivare questa funzione',exact:true}).click();
  await page.waitForURL(url=>!url.searchParams.has('view'));await page.locator('#dashboard').waitFor();assert.equal(new URL(page.url()).searchParams.get('view'),null);
  const state=await (await context.request.get(base+'/api/privacy')).json();assert.equal(state.state.operational.choice,'accept');assert.equal(state.state.calendar.choice,'deny');
  results.push('first access sequential, reversible notice and optional calendar refusal');
 }
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const label=width+'-'+theme+'-'+zoom,{page}=await session(base,'DEMO',width,theme,zoom);console.log('NAVIGATION_MATRIX '+label);
  const feed=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/gtfs/departures');
  await open(page,'orari');const response=await feed;assert.equal(response.status(),200,label+' GTFS response');assert.equal((await response.json()).available,true,label+' GTFS availability');await page.locator('#schedule-tab-list').click();
  await page.locator('#gtfs-line-filter option').nth(1).waitFor({state:'attached'});
  await page.locator('#gtfs-filter-toggle').click();await page.locator('#gtfs-filter-dialog').waitFor();
  for(const id of ['gtfs-line-filter','gtfs-machine-filter','gtfs-duty-filter'])await chooseGeometry(page,id,label);
  await page.keyboard.press('Escape');await page.locator('#gtfs-filter-dialog').waitFor({state:'hidden'});assert.equal(await page.locator('#gtfs-filter-toggle').evaluate(n=>n===document.activeElement),true);
  const line=await page.locator('#gtfs-line-filter option').nth(1).getAttribute('value');
  await pickChoice(page,'gtfs-line-filter',line);await page.locator('#gtfs-scope [data-scope=all]').click();
  assert.ok(await page.locator('#gtfs-scope [data-scope=all]').evaluate(n=>n.getBoundingClientRect().height>=44));
  const row=page.locator('#gtfs-list button[data-trip]').first();await row.waitFor();await row.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));const trip=await row.getAttribute('data-trip');
  const listRail=page.locator('#schedule-list-rail');
   const scroll=await page.evaluate(()=>scrollY);
   await row.click();await listRail.waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});
   assert.equal(await page.locator('#schedule-tab-list').getAttribute('aria-selected'),'true');
   await listRail.locator('#schedule-list-rail-close').click();await listRail.waitFor({state:'hidden'});
   await page.waitForFunction(trip=>document.activeElement?.dataset.trip===trip,trip);
   assert.ok(Math.abs(await page.evaluate(()=>scrollY)-scroll)<=2);
   assert.equal(await page.locator('#gtfs-line-filter').inputValue(),line);
   await row.click();await listRail.waitFor();await page.goBack();await listRail.waitFor({state:'hidden'});
   await row.click();await listRail.waitFor();await page.keyboard.press('Escape');await listRail.waitFor({state:'hidden'});
   await page.locator('#schedule-list-panel').waitFor();
   await shot(page,'dopo-'+label+'-ritorno-partenze');
  await page.locator('#btn-home').click();await page.locator('#dashboard').waitFor();
  await open(page,'marea');await chooseGeometry(page,'tide-interval',label);
  await pickChoice(page,'tide-interval','48');assert.equal(await page.locator('#tide-interval').inputValue(),'48');
  await shot(page,'dopo-'+label+'-marea');
  // The footer opens a real page with an index; use two anchors before returning.
  await page.locator('.legal-footer a').click();await page.locator('#legal-return').waitFor();
  await page.locator('.legal-index a').nth(1).click();await page.locator('.legal-index a').nth(2).click();
  await page.locator('#legal-return').filter({hasText:'Torna all’app'}).click();
  await page.locator('[data-view="marea"]').waitFor();assert.equal(new URL(page.url()).searchParams.get('view'),'marea');
  results.push(label+' history and legal return');
  await page.context().close();
 }
 console.log('NAVIGATION_AUDIT_BROWSER_OK '+JSON.stringify(results));
}finally{await writeFile(output+'/results.json',JSON.stringify(results,null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
