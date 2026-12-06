import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',before=process.env.REVIEW_BASELINE_URL,date='2026-11-24';
for(const url of [base,before].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1');
const output=path.resolve('work/machine-boat-browser');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),checks=[],files=[],sessions=new Map();
async function shot(page,name){const file=name+'.png';await page.screenshot({path:path.join(output,file),fullPage:false});files.push(file);}
async function session(url,width,theme,zoom,account='DEMO'){
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 const key=url+'|'+account;
 if(sessions.has(key))await context.addCookies(sessions.get(key));
 else {assert.equal((await context.request.post(url+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);sessions.set(key,await context.cookies());}
 const user=await (await context.request.get(url+'/api/auth/me')).json();
 assert.equal((await context.request.put(url+'/api/preferences/theme',{data:{account_id:user.id,theme}})).status(),200);
 const page=await context.newPage();page.setDefaultTimeout(15000);
 await page.goto(url+'/');await page.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);
 await page.locator('#ui-loading').waitFor({state:'hidden'});await page.evaluate(z=>document.documentElement.style.fontSize=z+'%',zoom);
 return {context,page};
}
async function assignments(page){
 await page.locator('[data-open-view="orari"]').click();await page.locator('#ui-loading').waitFor({state:'hidden'});await page.locator('#schedule-tab-assignments').click();
 await page.locator('#schedule-assignments-panel').waitFor({state:'visible'});
 await page.locator('#machine-service-date').fill('24/11/2026');await page.locator('#machine-service-date').dispatchEvent('change');
 await page.locator('#machine-assignments-list .machine-assignment-row').first().waitFor();
 await page.locator('#machine-assignments-status').filter({hasText:'24/11/2026'}).waitFor();
 await page.locator('#ui-loading').waitFor({state:'hidden'});
}
// Compare layout in CSS pixels, including scroll offsets and the actual final button.
async function geometry(page,id){
 return page.evaluate(id=>{
  const field=document.getElementById(id+'-trigger'),dialog=field.closest('dialog'),submit=document.getElementById(dialog?'machine-editor-submit':'machine-operational-confirm');
  const box=n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
  return {dialog:dialog?box(dialog):null,field:box(field),submit:box(submit),scroll:dialog?.scrollTop??window.scrollY,view:[innerWidth,innerHeight],value:document.getElementById(id).value};
 },id);
}
function unchanged(a,b,label){
 for(const k of ['dialog','field','submit','view'])if(a[k])assert.ok(a[k].every((v,i)=>Math.abs(v-b[k][i])<=1),label+' '+k+' '+JSON.stringify([a[k],b[k]]));
 assert.ok(Math.abs(a.scroll-b.scroll)<=1,label+' scroll '+a.scroll+' '+b.scroll);
 assert.equal(a.value,b.value,label+' value');
}
async function reachChoice(page,id){
 const trigger=page.locator('#'+id+'-trigger');
 // First reach the control as a user would. A locator.click() can silently
 // scroll an offscreen field AFTER the baseline, invalidating the measurement.
 await trigger.scrollIntoViewIfNeeded();
 await trigger.evaluate(n=>{
  const r=n.getBoundingClientRect(),d=n.closest('dialog'),dr=d?.getBoundingClientRect();
  const top=Math.max(0,dr?.top??0),bottom=Math.min(innerHeight,dr?.bottom??innerHeight);
  const target=(top+bottom)/2;
  const delta=r.top+r.height/2-target;
  if(d)d.scrollTop+=delta;else window.scrollBy({top:delta,behavior:'instant'});
 });
 await page.waitForFunction(id=>{const n=document.getElementById(id+'-trigger'),r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return x>0&&x<innerWidth&&y>0&&y<innerHeight&&n.contains(document.elementFromPoint(x,y));},id);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function choicePoint(page,id,key){
 const trigger=page.locator('#'+id+'-trigger');
 // A real reachable point is required; this helper does not scroll.
 const hit=await page.waitForFunction(id=>{
  const n=document.getElementById(id+'-trigger'),r=n.getBoundingClientRect(),loading=document.getElementById('ui-loading');
  if(loading&&!loading.hidden&&loading.getClientRects().length)return false;
  const left=Math.max(0,r.left),right=Math.min(innerWidth,r.right),top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom);
  if(right-left<2||bottom-top<2)return false;
  for(const fy of [.5,.25,.75])for(const fx of [.5,.25,.75]){
   const x=left+(right-left)*fx,y=top+(bottom-top)*fy;
   if(n.contains(document.elementFromPoint(x,y)))return {x,y};
  }
  return false;
 },id).catch(async e=>{
  const diagnostic=await trigger.evaluate(n=>{const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return {x,y,hit:hit?.outerHTML.slice(0,200),loading:document.getElementById('ui-loading')?.hidden,scroll:window.scrollY,viewport:[innerWidth,innerHeight]};});
  throw Error(key+' '+id+' unreachable: '+JSON.stringify(diagnostic),{cause:e});
 });
 const tap=await hit.jsonValue();await hit.dispose();return tap;
}
async function touchChoice(page,tap,key){
 if(key.startsWith('320-')||key.startsWith('390-'))await page.touchscreen.tap(tap.x,tap.y);else await page.mouse.click(tap.x,tap.y);
}
async function auditChoice(page,id,key,{back=false,search=false}={}){
 const panel=page.locator('#'+id+'-choices');
 // Keep the entire measured open/scroll/close cycle free of screenshot side effects.
 await reachChoice(page,id);const tap=await choicePoint(page,id,key);
 const before=await geometry(page,id);
 await touchChoice(page,tap,key);
 await panel.waitFor();await page.waitForFunction(id=>document.getElementById(id+'-trigger').getAttribute('aria-expanded')==='true',id);
 const during=await geometry(page,id);unchanged(before,during,key+' '+id+' open');
 const bounds=await panel.evaluate(p=>{const r=p.getBoundingClientRect(),d=p.closest('dialog')?.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,minLeft:Math.max(0,d?.left??0),maxRight:Math.min(innerWidth,d?.right??innerWidth),minTop:Math.max(0,d?.top??0),maxBottom:Math.min(innerHeight,d?.bottom??innerHeight),height:r.height,placement:p.dataset.placement};});
 assert.ok(bounds.height>0&&bounds.left>=bounds.minLeft-1&&bounds.right<=bounds.maxRight+1&&bounds.top>=bounds.minTop-1&&bounds.bottom<=bounds.maxBottom+1,key+' '+id+' bounds '+JSON.stringify(bounds));
 assert.ok(await panel.locator('[role=option]').evaluateAll(ns=>ns.every(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1&&n.getBoundingClientRect().height>=44)),key+' '+id+' readable');
 const list=panel.locator('[role=listbox]');
 const scrollable=await list.evaluate(n=>n.scrollHeight>n.clientHeight+1);
 if(scrollable){
  await list.evaluate(n=>{n.scrollTop=n.scrollHeight;});
  assert.ok(await list.evaluate(n=>n.scrollTop>0),key+' '+id+' list scroll');
  unchanged(before,await geometry(page,id),key+' '+id+' after list scroll');
  await list.evaluate(n=>{n.scrollTop=0;});
 }
 if(search){await panel.locator('input').fill('ZZ IMBARCAZIONE');assert.ok(await panel.locator('[role=option]').count());unchanged(before,await geometry(page,id),key+' '+id+' search');}
 if(back)await page.evaluate(()=>history.back());
 else if(id==='machine-operation'){
  // Click a visible point in the editor outside both the anchor and overlay.
  const point=await page.evaluate(id=>{const d=document.getElementById('machine-editor-dialog'),r=d.getBoundingClientRect(),p=document.getElementById(id+'-choices');for(let y=r.top+8;y<r.bottom-8;y+=12){const x=r.left+3,n=document.elementFromPoint(x,y);if(n&&d.contains(n)&&!p.contains(n)&&!n.closest('.shared-choice'))return {x,y};}return null;},id);
  assert.ok(point,'Outside dismissal point');
  if(key.startsWith('320-')||key.startsWith('390-'))await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);
 }else await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});await page.waitForFunction(()=>!history.state?.aliChoice);
 const after=await geometry(page,id);unchanged(before,after,key+' '+id+' closed');
 const maxDeltaPx=Math.max(...[during,after].flatMap(b=>['dialog','field','submit','view'].flatMap(k=>before[k]?before[k].map((v,i)=>Math.abs(v-b[k][i])):[])),Math.abs(before.scroll-during.scroll),Math.abs(before.scroll-after.scroll));
 // Capture the same two states in a second independent interaction. Re-establish
 // the closed field position after screenshot capture before opening it again.
 await reachChoice(page,id);const evidence=await geometry(page,id);
 await shot(page,'v127-'+key+'-'+id+'-chiuso');
 await reachChoice(page,id);const evidenceTap=await choicePoint(page,id,key);
 unchanged(evidence,await geometry(page,id),key+' '+id+' evidence alignment');
 await touchChoice(page,evidenceTap,key);await panel.waitFor();
 unchanged(evidence,await geometry(page,id),key+' '+id+' evidence open');
 await shot(page,'v127-'+key+'-'+id+'-aperto');
 await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});await page.waitForFunction(()=>!history.state?.aliChoice);
 return {id,key,before,during,after,maxDeltaPx,placement:bounds.placement,scrollable};
}
async function auditRows(page){
 const rows=await page.locator('#machine-assignments-list').evaluate(list=>{const p=list.getBoundingClientRect();return [...list.querySelectorAll('.machine-assignment-row')].map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,b:r.bottom,pw:p.width,commands:n.querySelectorAll('button[data-machine-plan]').length,overflow:n.scrollWidth-n.clientWidth};});});
 assert.ok(rows.length>1);
 assert.equal(await page.locator('#machine-assignments-list .machine-assignment-summary span').filter({hasText:'Barca prevista adesso:'}).count(),0);
 for(let i=0;i<rows.length;i++){const r=rows[i];assert.ok(Math.abs(r.w-r.pw)<=1&&r.commands===1&&r.overflow<=1,JSON.stringify(r));if(i)assert.ok(r.y>=rows[i-1].b-1&&Math.abs(r.x-rows[0].x)<=1,'One full-width machine per row');}
}

const geometryChecks=[];
try{
 if(before){
  const {context,page}=await session(before,390,'light',100);
  try{
   await page.locator('[data-open-view="flotta"]').click();await page.locator('#fleet-vessel').waitFor();await shot(page,'prima-flotta');
   await page.locator('#btn-back').click();await page.locator('#dashboard').waitFor();
   await assignments(page);await shot(page,'prima-assegnazioni');await page.locator('button[data-machine-plan]').first().click();await page.locator('#machine-editor-dialog').waitFor();await page.locator('#machine-boat option').nth(1).waitFor({state:'attached'});await shot(page,'prima-editor-v126');
  }finally{await context.close();}
 }
 let changed=false;
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const key=width+'-'+theme+'-'+zoom,{context,page}=await session(base,width,theme,zoom,'BOATQA');
  try{
   await page.locator('[data-open-view="flotta"]').click();await page.locator('#fleet-vessel').waitFor();
   assert.equal(await page.locator('#vessel-query').isVisible(),true);await shot(page,'dopo-'+key+'-flotta');
   await page.locator('#btn-back').click();await page.locator('#dashboard').waitFor();
   await assignments(page);await auditRows(page);await page.locator('#machine-operational-add summary').click();geometryChecks.push(await auditChoice(page,'machine-operational-code',key,{back:true}));await shot(page,'dopo-'+key+'-assegnazioni');
   const data=await (await context.request.get(base+'/api/machine-boats?date='+date)).json(),p=data.plans.find(p=>p.hasAssignments&&!p.ambiguous);
   assert.ok(p);const button=page.locator('button[data-machine-plan="'+p.machine+'"]');await button.scrollIntoViewIfNeeded();await button.click();
   const dialog=page.locator('#machine-editor-dialog');await dialog.waitFor();await dialog.locator('#machine-boat option').nth(1).waitFor({state:'attached'});
   assert.equal(await dialog.locator('#machine-assignments-form').isVisible(),true,'Administrator must see editing controls');
   assert.equal(await dialog.locator('#machine-anchor-kind').inputValue(),'departure');
   assert.equal(await dialog.locator('#machine-anchor-trigger').isVisible(),true,'All departure choices must be accessible');
   assert.deepEqual(await dialog.locator('#machine-anchor-kind option').evaluateAll(ns=>ns.map(n=>n.value)),['initial','departure']);
   for(const id of ['machine-operation','machine-anchor-kind','machine-anchor','machine-boat'])geometryChecks.push(await auditChoice(page,id,key,{back:id==='machine-anchor',search:id==='machine-boat'}));
   await dialog.locator('#machine-operation-trigger').click();await dialog.locator('#machine-operation-choices [data-value=correct]').click();await page.waitForFunction(()=>!history.state?.aliChoice);
   geometryChecks.push(await auditChoice(page,'machine-target',key,{back:true}));
   await dialog.locator('#machine-operation-trigger').click();await dialog.locator('#machine-operation-choices [data-value=add]').click();await page.waitForFunction(()=>!history.state?.aliChoice);
   const departureTrigger=dialog.locator('#machine-anchor-trigger');
   if(width<500)await departureTrigger.tap();else {await departureTrigger.focus();await page.keyboard.press('ArrowDown');}
   const open=dialog.locator('#machine-anchor-choices');await open.waitFor();
   await open.locator('button').first().waitFor();
   assert.ok(await open.locator('button').evaluateAll(ns=>ns.every(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1&&n.getBoundingClientRect().height>=44&&getComputedStyle(n).whiteSpace==='normal')),'Departure options must wrap and be fully readable');
   await shot(page,'dopo-'+key+'-partenze-aperte');
   await page.keyboard.press('End');const selected=await page.evaluate(()=>document.activeElement?.textContent);
   await page.keyboard.press('Enter');await open.waitFor({state:'hidden'});
   assert.equal(await departureTrigger.locator('.shared-choice-value').innerText(),selected);
   assert.ok(await departureTrigger.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1));
   await departureTrigger.click();await open.waitFor();await page.keyboard.press('Escape');await open.waitFor({state:'hidden'});assert.equal(await dialog.isVisible(),true);
   assert.equal(await page.locator('dialog[open]').count(),1);
   const overflow=await dialog.evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,window:document.documentElement.scrollWidth,viewport:innerWidth}));
   assert.ok(overflow.scroll<=overflow.client+1&&overflow.window<=overflow.viewport+1,JSON.stringify(overflow));
   await shot(page,'dopo-'+key+'-finestra');
   if(!changed&&width===390&&theme==='light'&&zoom===100){
    const plan=await (await context.request.get(base+'/api/machine-boats/'+p.machine+'/plan?date='+date)).json();
    const schedule=await (await context.request.get(base+'/api/gtfs/departures?date='+date)).json();
    const expected=schedule.trips.filter(t=>t.machineShift===p.machine&&!t.machineAmbiguous).map(t=>t.id).sort();
    const options=await dialog.locator('#machine-anchor option[value]:not([value=""])').evaluateAll(nodes=>nodes.map(o=>({value:JSON.parse(o.value),label:o.textContent,group:o.parentElement.label})));
    assert.deepEqual(options.map(o=>o.value.trip_id).sort(),expected,'Every trip of the machine shift must be selectable, including elapsed departures');
    assert.ok(options.every(o=>o.value.kind==='departure'&&o.label.includes('→')&&!o.label.includes(o.value.trip_id)));
    assert.equal(await dialog.locator('#machine-anchor-count').innerText(),expected.length+' '+(expected.length===1?'partenza programmata':'partenze programmate')+' · intero servizio');
    for(const group of new Set(options.map(o=>o.group))){
      const times=options.filter(o=>o.group===group).map(o=>plan.options.find(p=>p.trip_id===o.value.trip_id&&p.kind==='departure').second);
      assert.deepEqual(times,times.slice().sort((a,b)=>a-b));
    }
    const departure=plan.options.find(o=>o.kind==='departure'&&o.second>plan.from),other=data.boats.find(b=>b.id!==plan.bands[0].boat_id);assert.ok(departure&&other);
    await dialog.locator('#machine-anchor-trigger').click();
    await dialog.locator('#machine-anchor-choices button').evaluateAll((nodes,value)=>nodes.find(n=>n.dataset.value===value)?.click(),JSON.stringify({kind:'departure',trip_id:departure.trip_id,stop_sequence:departure.stop_sequence}));
    await dialog.locator('#machine-boat-trigger').click();
    await dialog.locator('#machine-boat-choices input').fill(other.nome);
    await dialog.locator('#machine-boat-choices button').filter({hasText:other.nome}).first().click();await dialog.locator('#machine-editor-submit').click();
    await dialog.locator('#machine-editor-preview').waitFor();await shot(page,'dopo-anteprima-cambio');
    await dialog.locator('#machine-editor-confirm').click();await dialog.waitFor({state:'hidden'});
    const after=await (await context.request.get(base+'/api/machine-boats/'+p.machine+'/plan?date='+date)).json();
    assert.equal(after.bands.find(b=>b.from===departure.second).boat_id,other.id);assert.equal(after.bands[0].boat_id,plan.bands[0].boat_id);
    const summary=button.locator('..').locator('.machine-assignment-summary span');await summary.filter({hasText:'(1 modifica)'}).waitFor();assert.ok(!(await summary.innerText()).includes('Barca prevista adesso:'));await shot(page,'dopo-conteggio-modifiche');
    changed=true;
   }else{await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});}
   assert.ok(await button.evaluate(e=>e===document.activeElement));
   checks.push(key);
  }finally{await context.close();}
 }
 assert.ok(changed);
 const {context,page}=await session(base,390,'light',100,'BOATREAD');
 try{
  await assignments(page);assert.equal(await page.locator('#machine-copy-previous').isHidden(),true);
  await page.locator('button[data-machine-plan]').first().click();await page.locator('#machine-editor-dialog').waitFor();
  await page.locator('#machine-editor-bands p').first().waitFor();assert.equal(await page.locator('#machine-assignments-form').isHidden(),true);
 }finally{await context.close();}
 // Exercise the map timer with a preserved historical, fixture-only stop anchor.
 const markerSession=await session(base,390,'dark',100,'BOATQA');
 try{
  const {context,page}=markerSession;
  const data=await (await context.request.get(base+'/api/machine-boats?date='+date)).json();
  const schedule=await (await context.request.get(base+'/api/gtfs/departures?date='+date)).json();
  const toSeconds=t=>t.split(':').reduce((n,x,i)=>n+Number(x)*[3600,60,1][i],0);
  let sample=null;
  for(const plan of data.plans.filter(p=>p.hasAssignments&&!p.ambiguous)){
   const current=await (await context.request.get(base+'/api/machine-boats/'+plan.machine+'/plan?date='+date)).json();
   const legacyOptions=schedule.trips.filter(t=>t.machineShift===plan.machine).flatMap(t=>t.stops.slice(1).map(s=>({kind:'stop',trip_id:t.id,stop_sequence:s.sequence,second:toSeconds(s.time)})));
   for(const anchor of legacyOptions.filter(o=>o.second<86400)){
    const trip=schedule.trips.find(t=>t.id===anchor.trip_id);
    const previous=current.bands.find(b=>b.verified&&b.boat_id&&b.from<anchor.second&&anchor.second<b.to);
    if(!trip||!previous||anchor.second<=toSeconds(trip.departureTime)||anchor.second>=toSeconds(trip.terminus?.time||trip.stops.at(-1).time))continue;
    const boat=data.boats.find(b=>b.id!==previous.boat_id);if(boat){sample={current,anchor,previous,boat,trip};break;}
   }
   if(sample)break;
  }
  assert.ok(sample,'Synthetic fixture must have a mid-trip stop suitable for a vessel change');
  const {current,anchor,previous,boat,trip}=sample;
  const rejected=await context.request.put(base+'/api/machine-boats/'+current.machine+'/plan',{data:{service_date:date,revision:current.revision,operation:'add',start:{kind:'stop',trip_id:anchor.trip_id,stop_sequence:anchor.stop_sequence},boat_id:boat.id,confirmed:true}});
  assert.equal(rejected.status(),400);
  const saved=await context.request.put(base+'/__qa/legacy-machine-change',{data:{service_date:date,machine_code:current.machine,trip_id:anchor.trip_id,stop_sequence:anchor.stop_sequence,boat_id:boat.id}});
  assert.equal(saved.status(),200);
  const localMidnight=Date.parse(date+'T00:00:00+01:00');
  await page.evaluate(ms=>globalThis.__qaSetClock(ms),localMidnight+(anchor.second-1)*1000);
  await page.locator('[data-open-view="orari"]').click();await page.locator('#ui-loading').waitFor({state:'hidden'});
  await page.locator('#schedule-tab-map').click();await page.locator('#ui-loading').waitFor({state:'hidden'});
  const marker=page.locator('.schedule-marker-wrap[data-trip-id="'+trip.id+'"][data-service-date="'+date+'"] strong');
  await marker.waitFor();
  assert.equal(await marker.innerText(),previous.nome);await shot(page,'mappa-prima-del-cambio');
  await page.evaluate(ms=>globalThis.__qaSetClock(ms),localMidnight+anchor.second*1000);
  await page.waitForFunction(({id,date,name})=>[...document.querySelectorAll('.schedule-marker-wrap')].some(e=>e.dataset.tripId===id&&e.dataset.serviceDate===date&&e.querySelector('strong')?.textContent===name),{id:trip.id,date,name:boat.nome},{timeout:20000});
  assert.equal(await marker.innerText(),boat.nome);await shot(page,'mappa-dopo-il-cambio');
  checks.push('marker preserves historical programmed stop and updates without reload');
 }finally{await markerSession.context.close();}
 // New no-GTFS flow, real confirmation via the authenticated UI.
 const manualSession=await session(base,390,'light',100,'BOATQA');
 try{
  const {context,page}=manualSession;await assignments(page);
  await page.locator('#machine-operational-add summary').click();await page.locator('#machine-operational-code-trigger').click();
  await page.locator('#machine-operational-code-choices button').filter({hasText:'DIB0'}).click();
  await page.locator('#machine-operational-confirm').click();
  await page.locator('.ui-confirm-actions button').last().click();
  const button=page.locator('button[data-machine-plan="DIB0"]');await button.waitFor();await button.click();
  const dialog=page.locator('#machine-editor-dialog');
  await dialog.locator('#machine-boat-trigger').waitFor();
  assert.deepEqual(await dialog.locator('#machine-anchor-kind option').evaluateAll(ns=>ns.map(n=>n.value)),['initial','time']);
  assert.equal(await dialog.locator('#machine-anchor-kind').inputValue(),'initial');
  const data=await (await context.request.get(base+'/api/machine-boats?date='+date)).json();
  const a=data.boats[0],b=data.boats.find(b=>b.nome.startsWith('ZZ IMBARCAZIONE'));assert.ok(b);
  async function pickBoat(boat){
   await dialog.locator('#machine-boat-trigger').click();await dialog.locator('#machine-boat-choices input').fill(boat.nome);
   await dialog.locator('#machine-boat-choices button').filter({hasText:boat.nome}).first().click();
  }
  await pickBoat(a);await dialog.locator('#machine-editor-submit').click();await dialog.locator('#machine-editor-confirm').waitFor();
  await dialog.locator('#machine-editor-confirm').click();await dialog.waitFor({state:'hidden'});
  await button.click();await dialog.locator('#machine-time').waitFor();
  await dialog.locator('#machine-time').fill('14:30');await dialog.locator('#machine-time').dispatchEvent('change');
  await pickBoat(b);await dialog.locator('#machine-editor-submit').click();await dialog.locator('#machine-editor-preview').waitFor();
  assert.match(await dialog.locator('#machine-editor-preview').innerText(),/Fino alle 14:30/);await shot(page,'manuale-anteprima-1430');
  await dialog.locator('#machine-editor-confirm').click();await dialog.waitFor({state:'hidden'});
  const p=await (await context.request.get(base+'/api/machine-boats/DIB0/plan?date='+date)).json();
  assert.deepEqual(p.bands.map(b=>[b.from,b.boat_id]),[[0,a.id],[52200,b.id]]);
  await button.click();await dialog.locator('#machine-editor-bands p').first().waitFor();await shot(page,'manuale-fasce');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  // Screenshot of the concrete December 6 transit cases with fixture tide.
  const instant=Date.parse('2026-12-06T08:25:00+01:00');
  await context.request.put(base+'/__qa/scenario',{data:{transitNow:instant,level:100}});
  await page.locator('#schedule-tab-transit').click();
  await page.locator('#schedule-transit-alerts .schedule-alert-item[data-kind="vuoto_stimato"]').first().waitFor();
  await shot(page,'transiti-06-12-vuoti');
  checks.push('manual operational confirmation and 14:30 change; December 6 transits');
 }finally{await manualSession.context.close();}

 // Check the manual path at every requested size, theme and text zoom.
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const key=width+'-'+theme+'-'+zoom,{context,page}=await session(base,width,theme,zoom,'BOATQA');
  try{
   await assignments(page);await page.locator('button[data-machine-plan="DIB0"]').click();
   const dialog=page.locator('#machine-editor-dialog');await dialog.locator('#machine-time').waitFor();
   const timeTrigger=dialog.locator('#machine-time-fields .shift-picker-trigger');
   if(width<500)await timeTrigger.tap();else await timeTrigger.click();
   const timePanel=dialog.locator('#picker-machine-time');await timePanel.waitFor();
   assert.ok(await timePanel.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'Time picker must fit');
   await shot(page,'manuale-'+key+'-orario-aperto');
   const hours=timePanel.locator('.shift-picker-times').first().getByRole('button',{name:'14',exact:true});
   const minutes=timePanel.locator('.shift-picker-times').last().getByRole('button',{name:'30',exact:true});
   if(width<500){await hours.tap();await minutes.tap();}else{await hours.click();await minutes.click();}
   await timePanel.locator('.shift-picker-commit').click();assert.equal(await dialog.locator('#machine-time').inputValue(),'14:30');
   const boatTrigger=dialog.locator('#machine-boat-trigger');
   if(width<500)await boatTrigger.tap();else {await boatTrigger.focus();await page.keyboard.press('ArrowDown');}
   const boatPanel=dialog.locator('#machine-boat-choices');await boatPanel.waitFor();await boatPanel.locator('input').fill('ZZ IMBARCAZIONE');
   const option=boatPanel.locator('button').first();await option.waitFor();
   assert.ok(await option.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1&&n.getBoundingClientRect().height>=44),'Long boat name must fit');
   await shot(page,'manuale-'+key+'-barca-aperta');
   await option.focus();await page.keyboard.press('Enter');await boatPanel.waitFor({state:'hidden'});
   assert.match(await boatTrigger.innerText(),/DENOMINAZIONE MOLTO LUNGA/);
   assert.ok(await boatTrigger.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1),'Selected long boat name must fit');
   await shot(page,'manuale-'+key+'-barca-selezionata');
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   checks.push('manual-'+key);
  }finally{await context.close();}
 }

 console.log('CHOICE_GEOMETRY_OK '+JSON.stringify({checks:geometryChecks.length,maxDeltaPx:Math.max(...geometryChecks.map(c=>c.maxDeltaPx)),placements:[...new Set(geometryChecks.map(c=>c.placement))]}));
 console.log('MACHINE_BOAT_BROWSER_OK '+JSON.stringify(checks));
}finally{await writeFile(path.join(output,'results.json'),JSON.stringify({checks,files,geometryChecks},null,2));await browser.close();}
