import {pickChoice} from './browser-choice.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';import path from 'node:path';import {chromium} from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',before=process.env.REVIEW_BASELINE_URL;
for(const url of [base,before].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1');
const output=path.resolve('work/crew-browser');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),captures=new Map(),failures=[];
let referenceBody=null;
const trip='B_AERO_FERR_1',date='2026-11-24',names=/Mario EsempioA|Andrea EsempioB|Luca EsempioM|Paolo EsempioN/;
async function shot(page,version,key,label){const file=version+'-'+key+'-'+label+'.png';await page.screenshot({path:path.join(output,file),fullPage:false});captures.set(version+'/'+key+'/'+label,file);}
async function session(url,width,theme,zoom,matricola){
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 assert.equal((await context.request.post(url+'/api/auth/login',{data:{matricola,password:'DemoPassword!8'}})).status(),200);
 const account=await (await context.request.get(url+'/api/auth/me')).json();
 assert.equal((await context.request.put(url+'/api/preferences/theme',{data:{account_id:account.id,theme}})).status(),200);
 const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(url+'/');await page.waitForFunction(m=>document.getElementById('prof-mat')?.textContent===m,matricola);await page.evaluate(z=>document.documentElement.style.fontSize=z+'%',zoom);await page.locator('#ui-loading').waitFor({state:'hidden'});return {context,page};
}
async function openCrew(page,button,version,key,label,internal=false){
 await button.scrollIntoViewIfNeeded();await button.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const y=await page.evaluate(()=>scrollY);
 const g=await button.evaluate(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {h:r.height,w:r.width,x:r.x,y:r.y,hit:hit===e||e.contains(hit),interceptor:hit?.id||hit?.className||hit?.tagName};});assert.ok(g.h>=44&&g.w>=44&&g.hit,label+' '+JSON.stringify(g));
 await button.click();const panel=page.locator('#crew-panel');await panel.waitFor();await panel.locator('#crew-result h3').first().waitFor();
 assert.equal(await page.locator('dialog[open]').count(),1);assert.equal(await panel.locator('h2').innerText(),'Equipaggio da calendario');
 const body=await panel.locator('#crew-result').innerText();assert.match(body,names);assert.ok(!/Nota fixture privata|example.invalid|Comandante|Marinaio/.test(body));
 assert.equal(await page.evaluate(()=>{const p=document.getElementById('crew-panel');return [...document.querySelectorAll('body *')].filter(e=>!p.contains(e)&&!e.contains(p)&&e.getClientRects().length&&e.childElementCount===0&&/Mario EsempioA|Andrea EsempioB|Luca EsempioM|Paolo EsempioN/.test(e.textContent)).length;}),0);
 await shot(page,version,key,label);await page.keyboard.press('Tab');assert.ok(await panel.evaluate(e=>e.contains(document.activeElement)));
 await page.goBack();await panel.waitFor({state:'hidden'});assert.equal(await page.locator('#crew-result').textContent(),'');
 assert.equal(await page.locator('dialog[open]').count(),internal?1:0);assert.ok(await button.evaluate(e=>e===document.activeElement));assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<=2);return body;
}
async function mapCase(version,url,width,theme,zoom,i){
 const strict=version==='dopo',key=width+'-'+theme+'-'+zoom,{context,page}=await session(url,width,theme,zoom,'QA'+String(i+1).padStart(2,'0'));
 try{
  const compare=strict&&key==='390-dark-100';
  if(compare)await page.route('**/api/machine-boats/alerts*',async route=>{const response=await route.fetch(),data=await response.json();const alert={kind:'corsa',tripId:trip,serviceDate:date,line:'B',machine:'LBA0',personnel:'LBA1 / LBA2',status:'unknown',from:date+'T05:30:00+01:00',to:date+'T06:00:00+01:00',location:'Transito fixture',boat:'Unità fixture',direction:'Fixture',threshold:null};await route.fulfill({response,json:{...data,items:[alert,...data.items],tripAlerts:[alert,...(data.tripAlerts||[])]}});});
  await page.locator('[data-open-view="orari"]').click();await page.locator('#schedule-tab-list').click();await page.locator('#gtfs-duty-filter option[value=LBA1]').waitFor({state:'attached'});
  await pickChoice(page,'gtfs-duty-filter','LBA1');const scope=page.locator('#gtfs-scope [data-scope=all]');if(await scope.count())await scope.click();else await page.locator('#gtfs-scope').click();
  const row=page.locator('#gtfs-list button[data-trip="'+trip+'"]').first();await row.waitFor();const entry=row.locator('..');
  if(strict){const code=entry.locator('button[data-crew-code=LBA1]').first();await code.waitFor();const body=await openCrew(page,code,version,key,'equipaggio-partenze');if(compare){referenceBody=body;assert.match(body,/Mario EsempioA/);assert.match(body,/Luca EsempioM/);assert.doesNotMatch(body,/Assegnazione da verificare|Equipaggio potenzialmente incompleto/);}}else{await row.scrollIntoViewIfNeeded();await shot(page,version,key,'equipaggio-partenze');}
  if(strict){
   const service=await (await context.request.get(url+'/api/gtfs/departures?date='+date)).json(),selected=service.trips.find(t=>t.id===trip);
   const [h,m,s]=selected.departureTime.split(':').map(Number);
   await page.evaluate(n=>globalThis.__qaSetClock(n),Date.parse(date+'T00:00:00+01:00')+(h*3600+m*60+s+60)*1000);
   const maps=[];page.on('request',r=>{if(/\/vendor\/leaflet|\/api\/gtfs\/map|tile\.openstreetmap/.test(r.url()))maps.push(r.url());});
   await row.click();const listRail=page.locator('#schedule-list-rail');await listRail.waitFor();
   assert.ok(await page.locator('#schedule-trip-dialog').evaluate(e=>e.matches(':modal')));
   assert.equal(await page.locator('#schedule-tab-list').getAttribute('aria-selected'),'true');
   assert.equal(await listRail.locator('.schedule-rail-actions').count(),0);
   assert.equal(await listRail.locator('.schedule-rail-vehicle use').getAttribute('href'),'/icons/sprite.svg#i-boat');
   await listRail.locator('.schedule-rail-vehicle').waitFor();
   const content=await listRail.locator('.schedule-rail-stop').allTextContents();
   const position=await listRail.locator('.schedule-rail-stop[aria-current=step]').textContent();
   await shot(page,version,key,'stessa-corsa-partenze');
   if(compare){
    const body=await openCrew(page,listRail.locator('button[data-crew-code=LBA1][data-crew-at="06:51"]').first(),version,key,'avvicendamento-partenze',true);
    assert.match(body,/Smonta/);assert.match(body,/Monta/);
   }
   assert.deepEqual(maps,[]);await listRail.locator('#schedule-list-rail-close').click();await listRail.waitFor({state:'hidden'});
   assert.ok(await row.evaluate(e=>document.activeElement===e));
   await page.locator('#schedule-tab-map').click();await page.locator('#ui-loading').waitFor({state:'hidden'});
   await page.locator('#schedule-map [data-trip-id="'+trip+'"][data-service-date="'+date+'"]').click();
   await page.locator('#schedule-rail').waitFor();
   assert.deepEqual(await page.locator('#schedule-rail .schedule-rail-stop').allTextContents(),content);
   assert.equal(await page.locator('#schedule-rail .schedule-rail-stop[aria-current=step]').textContent(),position);
   assert.equal(await page.locator('#schedule-rail-vehicle use').getAttribute('href'),'/icons/sprite.svg#i-boat');
   await page.locator('#schedule-rail-vehicle').evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));await shot(page,version,key,'stessa-corsa-mappa');
  }else{
   if(await page.locator('#schedule-trip-dialog').count()){
    const service=await (await context.request.get(url+'/api/gtfs/departures?date='+date)).json(),selected=service.trips.find(t=>t.id===trip),[h,m,s]=selected.departureTime.split(':').map(Number);
    await page.evaluate(n=>globalThis.__qaSetClock(n),Date.parse(date+'T00:00:00+01:00')+(h*3600+m*60+s+60)*1000);
    await row.click();await page.locator('#schedule-list-rail').waitFor();await page.locator('#schedule-list-rail-close').click();await page.locator('#schedule-list-rail').waitFor({state:'hidden'});
    await page.locator('#schedule-tab-map').click();await page.locator('#ui-loading').waitFor({state:'hidden'});await page.locator('#schedule-map [data-trip-id="'+trip+'"][data-service-date="'+date+'"]').click();
   }else await row.click();
   await page.locator('#schedule-rail').waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});
  }
  await page.locator('#schedule-map').scrollIntoViewIfNeeded();await shot(page,version,key,'mappa-mobile');
  if(strict){
   assert.equal(await page.locator('#gtfs-duty-filter').inputValue(),'LBA1');assert.ok(await page.locator('#gtfs-active-filters [data-clear-filter="gtfs-duty-filter"]').isVisible());
   await page.locator('#schedule-rail-center').click();
   if(compare){const body=await openCrew(page,page.locator('#schedule-rail-crew button[data-crew-code=LBA1]'),version,key,'equipaggio-mappa');assert.equal(body,referenceBody);}
   const change=page.locator('#schedule-rail button[data-crew-code=LBA1][data-crew-at="06:51"]').first();
   const hand=await openCrew(page,change,version,key,'avvicendamento');assert.match(hand,/06:51/);assert.match(hand,/Smonta\s+Mario EsempioA\s+Luca EsempioM/);assert.match(hand,/Monta\s+Andrea EsempioB\s+Paolo EsempioN/);
   await page.locator('#schedule-tab-list').click();assert.equal(await page.locator('#gtfs-duty-filter').inputValue(),'LBA1');
   await page.locator('#schedule-tab-map').click();await pickChoice(page,'gtfs-duty-filter','LBA2');
   assert.equal(await page.locator('#gtfs-duty-filter').inputValue(),'LBA2');
   await page.locator('#schedule-tab-transit').click();
   if(compare){const code=page.locator('#schedule-transit-alerts button[data-crew-trip="'+trip+'"][data-crew-code=LBA1]').first();await code.waitFor();assert.equal(await openCrew(page,code,version,key,'equipaggio-transiti'),referenceBody);
    await page.locator('#schedule-tab-map').click();await pickChoice(page,'gtfs-line-filter',{label:await page.locator('#gtfs-line-filter option').filter({hasText:/Arancio/i}).first().innerText()});
    await page.locator('#schedule-tab-transit').click();await page.locator('#schedule-transit-alerts button[data-trip="'+trip+'"]').first().click();await page.locator('#schedule-map-filter-status').waitFor();assert.match(await page.locator('#schedule-map-filter-status').innerText(),/esclusa dai filtri/);assert.ok(await page.locator('#schedule-rail').isHidden());
   }else{const code=page.locator('#schedule-transit-alerts button[data-crew-code]').first();if(await code.count()){await code.click();await page.locator('#crew-panel').waitFor();await page.keyboard.press('Escape');await page.locator('#crew-panel').waitFor({state:'hidden'});}}
   assert.ok(!(await page.locator('.schedule-view').innerText()).match(names));
   // Reopen a known trip, with the normal UI, and check close stays reachable.
   await page.locator('#schedule-tab-list').click();
   await pickChoice(page,'gtfs-line-filter','');
   await pickChoice(page,'gtfs-duty-filter','LBA1');
   const tripRow=page.locator('#gtfs-list button[data-trip="'+trip+'"]').first();
   if(await tripRow.count()){
    await tripRow.click();const rail=page.locator('#schedule-list-rail');await rail.waitFor();
    const close=rail.locator('#schedule-list-rail-close');
    await rail.locator('.schedule-rail-content').evaluate(n=>{n.scrollTop=n.scrollHeight;});
    const visible=await close.evaluate(n=>{const r=n.getBoundingClientRect(),p=n.closest('dialog').getBoundingClientRect();return r.width>=44&&r.height>=44&&r.top>=p.top-1&&r.bottom<=p.bottom+1&&r.right<=p.right+1&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===n;});
    assert.ok(visible,'Trip dismissal must remain reachable while scrolling');
    await shot(page,version,key,'chiusura-dettaglio-corsa');await close.click();await rail.waitFor({state:'hidden'});
   }
  }else{const hand=page.locator('#schedule-rail .schedule-handover').filter({hasText:'LBA1'}).first();await hand.scrollIntoViewIfNeeded();await shot(page,version,key,'avvicendamento');}
  console.log('CREW_MAP_MATRIX '+version+' '+key);
 }catch(e){failures.push({version,key,error:e.message});console.error('CREW_MAP_ERROR '+version+' '+key+' '+e.message);await shot(page,version,key,'errore').catch(()=>{});}finally{await context.close();}
}
async function calendarCase(version,url){
 const strict=version==='dopo',key='390-dark-100',{context,page}=await session(url,390,'dark',100,'CREWA');
 try{
  await page.locator('[data-open-view="turni"]').click();await page.locator('#shift-calendar [data-date="'+date+'"]').waitFor();await page.locator('#shift-calendar [data-date="'+date+'"] .shift-day-number').click();
  const detail=page.locator('#shift-preview-modal');await detail.waitFor();await detail.locator('.shift-run').first().waitFor();
  if(strict){const code=detail.locator('button[data-crew-trip="'+trip+'"][data-crew-code=LBA1][data-crew-at=""]').first();const target=code.locator('xpath=ancestor::details[1]');if(!await target.evaluate(e=>e.open))await target.locator('summary').click();assert.equal(await openCrew(page,code,version,key,'equipaggio-calendario',true),referenceBody);assert.ok(await detail.isVisible());}
  else {await detail.locator('.shift-run').first().locator('summary').click();await shot(page,version,key,'equipaggio-calendario');}
 }catch(e){failures.push({version,key:'calendar',error:e.message});console.error('CREW_CALENDAR_ERROR '+version+' '+e.message);}finally{await context.close();}
}
try{
 if(before){await mapCase('prima',before,390,'dark',100,0);await calendarCase('prima',before);}
 let i=0;for(const width of [320,390,430,1280])for(const theme of ['light','dark'])for(const zoom of [100,200])await mapCase('dopo',base,width,theme,zoom,i++);
 await calendarCase('dopo',base);
 const page=await browser.newPage({viewport:{width:812,height:900}});
 try{for(const [key,file]of captures){if(!key.startsWith('prima/'))continue;const suffix=key.slice(6),after=captures.get('dopo/'+suffix);if(!after)continue;const images=await Promise.all([file,after].map(n=>readFile(path.join(output,n)).then(b=>b.toString('base64'))));await page.setContent('<style>body{display:flex;gap:12px;margin:8px;font:16px system-ui}figure{margin:0}img{width:390px;height:844px}</style>'+images.map((s,i)=>'<figure><figcaption>'+(i?'Dopo':'Prima')+'</figcaption><img src="data:image/png;base64,'+s+'"></figure>').join(''));await page.screenshot({path:path.join(output,'affiancato-'+suffix.replaceAll('/','-')+'.png')});}}finally{await page.close();}
}finally{await writeFile(path.join(output,'results.json'),JSON.stringify({failures,files:[...captures.values()]},null,2));await browser.close();}
assert.deepEqual(failures,[]);console.log('CREW_BROWSER_OK');
