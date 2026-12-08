// Documentation-only browser capture, isolated fixture. No external traffic or production credentials.
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,copyFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {pickChoice} from './browser-choice.mjs';
const base='http://127.0.0.1:3135',out='work/control-audit-browser';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const results=[],captures=[],errors=[];
const theme='light',date='2026-11-24';
const wait=async p=>{await p.locator('#ui-loading').waitFor({state:'hidden',timeout:15000}).catch(()=>{});await p.waitForTimeout(300);};
async function shot(p,n,selectors=[],full=false){
 await wait(p);
 const points=[];
 for(const selector of selectors){
  const el=p.locator(selector).first();
  if(await el.isVisible().catch(()=>false)){
   const r=await el.boundingBox();const s=await p.evaluate(()=>({x:scrollX,y:scrollY}));
   if(r)points.push({selector,x:r.x+(full?s.x:0),y:r.y+(full?s.y:0),width:r.width,height:r.height,text:(await el.innerText().catch(()=>'' )).slice(0,200)});
  }
 }
 await p.screenshot({path:out+'/'+n+'.png',fullPage:full,animations:'disabled'});
 captures.push({file:n+'.png',points,theme,full,account:p.account});
}
async function session(account){
 const c=await browser.newContext({viewport:{width:430,height:1000},deviceScaleFactor:1,isMobile:true,hasTouch:true,colorScheme:theme,serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const login=await c.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}});assert.equal(login.status(),200);
 const profile=await (await c.request.get(base+'/api/auth/me')).json();
 assert.equal((await c.request.put(base+'/api/preferences/theme',{data:{account_id:profile.id,theme}})).status(),200);
 const p=await c.newPage();p.account=account;p.setDefaultTimeout(12000);
 await p.goto(base+'/');await p.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);await wait(p);
 assert.notEqual(await p.evaluate(()=>document.documentElement.dataset.theme),'dark');
 return {c,p};
}
async function request(c,url,method='GET',data){const r=await c.request.fetch(base+url,{method,data});assert.ok(r.ok(),url+' '+r.status()+' '+await r.text());return r.json();}
async function view(p,name){await p.goto(base+'/?view='+name);await p.locator('.app-view[data-view="'+name+'"]').waitFor();await wait(p);}
async function home(p){await p.goto(base+'/');await wait(p);}
async function check(label,fn,p){try{await fn();results.push({label,pass:true});}catch(e){errors.push({label,error:String(e),stack:e.stack});console.error(label,e);if(p)await shot(p,'failure-'+label).catch(()=>{});}}
async function setField(p,id,value){const f=p.locator('#'+id);await f.fill(value);await f.dispatchEvent('change');}
try{
 const {p,c}=await session('DEMO3');
 await check('calendar-seed-insert-summary',async()=>{
  // The actual API persists every demo event and computes totals with the production engine.
  const patterns=[
  ['2026-11-02','2026-11-23','LAA1','work','06:15','12:45',390,'#285fc1'],
  ['2026-11-03','2026-11-24','LAA2','work','10:15','18:10',445,'#7c3aed'],
  ['2026-11-04','2026-11-18','LBA1','work','03:15','10:40',415,'#0e7490'],
  ['2026-11-05','2026-11-26','R','rest','00:00','00:00',0,'#d9f2df'],
  ['2026-11-06','2026-11-27','LBA2','work','06:45','14:10',425,'#ea580c'],
  ['2026-11-07','2026-11-28','LAA1','work','06:15','12:45',390,'#285fc1'],
  ['2026-11-08','2026-11-29','RC','comp_rest','00:00','00:00',0,'#bde6d1']];
  for(const [shift_date,until,code,kind,start_time,end_time,paid_minutes,color] of patterns)await request(c,'/api/shifts','POST',{shift_date,until,interval_days:7,code,kind,start_time,end_time,paid_minutes,color,extras_auto:true});
  await view(p,'turni');
  const day=p.locator('[data-date="2026-11-25"] .shift-day-number');await day.waitFor();
  await shot(p,'U01-calendario-inizio',['[data-date="2026-11-25"] .shift-day-number','#shift-add'],true);
  await day.click();await p.locator('#shift-preview-modal[open]').waitFor();
  await shot(p,'U02-giorno-vuoto',['#shift-detail button']);
  await p.getByRole('button',{name:'Aggiungi turno',exact:true}).click();
  await p.locator('#shift-pane-editor').waitFor();
  await p.waitForFunction(()=>!document.getElementById('shift-code').disabled);
  await p.locator('#shift-code').fill('QADOC');await p.keyboard.press('Escape');
  await p.locator('#shift-start').click();
  await setField(p,'shift-start','06:00');await setField(p,'shift-end','12:30');await setField(p,'shift-paid','06:15');
  const extras=await p.locator('[data-extra-id]:visible').all();if(extras.length)await extras[0].check();
  await shot(p,'U03-compilato',['#shift-date','#shift-code','#shift-start','#shift-end','#shift-paid'],true);
  const submit=p.locator('#shift-form [type=submit]');await submit.scrollIntoViewIfNeeded();
  await shot(p,'U04-salva',['#shift-form [type=submit]']);
  await submit.click();await p.locator('#shift-review-modal').waitFor();
  await shot(p,'U05-controlla',['#shift-review-confirm']);
  await p.locator('#shift-review-confirm').click();await p.locator('#shift-pane-calendar').waitFor();await wait(p);
  const chip=p.locator('[data-date="2026-11-25"] .shift-chip').filter({hasText:'QADOC'});await chip.waitFor();
  await shot(p,'U06-calendario-salvato',['[data-date="2026-11-25"] .shift-chip'],true);
  await chip.click();await p.locator('#shift-preview-modal[open]').waitFor();await wait(p);
  const detail=await p.locator('#shift-detail').innerText();assert.match(detail,/06:00.*12:30/s);assert.match(detail,/6 ore e 15 minuti/);
  await shot(p,'U07-dettaglio-salvato',['#shift-preview-date','#shift-detail']);
  await p.locator('#shift-preview-close').click();await p.locator('#shift-tab-summary').click();await p.locator('#shift-pane-summary').waitFor();await wait(p);
  const month=await request(c,'/api/shifts?from=2026-11-01&to=2026-11-30&detail=1');
  const row=month.items.find(x=>x.shift_date==='2026-11-25'&&x.code==='QADOC');assert.ok(row);assert.equal(row.paid_minutes,375);assert.equal(row.start_time,'06:00');assert.equal(row.end_time,'12:30');assert.ok(new Set(month.items.map(x=>x.shift_date)).size>=21);
  await writeFile(out+'/calendar-totals.json',JSON.stringify({count:month.items.length,totals:month.totals,daily:month.daily_totals.find(x=>x.date==='2026-11-25'),saved:row},null,2));
  await shot(p,'U08-riepilogo',['#shift-tab-summary','.shift-total'],true);
  await p.locator('.shift-total').first().click();await p.locator('#shift-summary-modal').waitFor();
  const dayRow=p.locator('.shift-summary-dialog-row').filter({hasText:'25/11/2026'}).first();await dayRow.scrollIntoViewIfNeeded();
  await shot(p,'U09-dettaglio-ore',['.shift-summary-dialog-row:has-text("25/11/2026")']);
  await p.locator('#shift-summary-dialog-close').click();
  const paidRow=p.locator('.shift-total').filter({hasText:'Ore retribuite'}).first();
  if(await paidRow.isVisible()){await paidRow.click();await p.locator('#shift-summary-modal').waitFor();await p.locator('.shift-summary-dialog-row').filter({hasText:'25/11/2026'}).first().scrollIntoViewIfNeeded();await shot(p,'U10-dettaglio-retribuite',['.shift-summary-dialog-row:has-text("25/11/2026")']);await p.locator('#shift-summary-dialog-close').click();}
 },p);
 await check('transiti',async()=>{await view(p,'orari');await p.locator('#schedule-tab-transit').click();await wait(p);await p.locator('.schedule-alert-item').first().waitFor();await shot(p,'U11-transiti',['.schedule-alert-item'],true);},p);
 await check('crew',async()=>{
  await view(p,'orari');await p.locator('#schedule-tab-list').click();await p.locator('#gtfs-scope [data-scope=all]').click();
  await pickChoice(p,'gtfs-line-filter','B');await shot(p,'U12-partenze',['#gtfs-filter-toggle'],true);
  const schedule=await request(c,'/api/gtfs/departures?date='+date);
  const sample=schedule.trips.find(t=>t.id==='B_AERO_FERR_1')||schedule.trips.find(t=>t.duties?.length>1);
  assert.ok(sample);const b=p.locator('#gtfs-list button[data-trip="'+sample.id+'"]').first();await b.click();await p.locator('#schedule-trip-dialog[open]').waitFor();
  await shot(p,'U13-corsa',['.schedule-rail-head-main','.schedule-rail-stop'],false);
  const hand=p.locator('#schedule-list-rail .schedule-rail-stop').filter({hasText:/Monta|Smonta/}).first();if(await hand.count()){await hand.scrollIntoViewIfNeeded();await shot(p,'U14-avvicendamento',['#schedule-list-rail .schedule-rail-stop:has-text("Monta")']);}
  await p.locator('#schedule-list-rail-close').click();
 },p);
 await check('flotta-discussione',async()=>{
  await view(p,'flotta');await p.locator('#vessel-query').fill('ALILAGUNA 2');await p.locator('#vessel-suggestions button').first().click();await wait(p);await shot(p,'U15-flotta',['#vessel-query'],true);
  await p.locator('#fleet-tab-reports').click();await wait(p);await shot(p,'U16-discussione',[],true);
 },p);
 await check('meteo',async()=>{await view(p,'visibilita');await shot(p,'U17-visibilita',['#meteo-tab-visibilita'],true);await p.locator('#meteo-tab-vento').click();await shot(p,'U18-vento',['#meteo-tab-vento'],true);},p);
 await c.close();
 const a=await session('DEMO');const ap=a.p,ac=a.c;
 async function assignments(d){await view(ap,'orari');await ap.locator('#schedule-tab-assignments').click();await ap.locator('#machine-service-date').fill(d.split('-').reverse().join('/'));await ap.locator('#machine-service-date').dispatchEvent('change');await ap.locator('#machine-assignments-list .machine-assignment-row').first().waitFor();await wait(ap);}
 async function chooseBoat(name){await ap.locator('#machine-boat-trigger').click();await ap.locator('#machine-boat-choices input').fill(name);await ap.locator('#machine-boat-choices button').filter({hasText:name}).first().click();await ap.locator('#machine-boat-choices').waitFor({state:'hidden'});}
 await check('admin-change',async()=>{
  await assignments(date);
  const data=await request(ac,'/api/machine-boats?date='+date);
  const plan=data.plans.find(x=>x.machine==='LAA0'&&x.hasAssignments)||data.plans.find(x=>x.hasAssignments&&!x.ambiguous);assert.ok(plan);
  const machine=plan.machine,btn=ap.locator('button[data-machine-plan="'+machine+'"]');
  await btn.scrollIntoViewIfNeeded();await shot(ap,'A01-assegnazioni',['#machine-service-date','button[data-machine-plan="'+machine+'"]'],true);
  await btn.click();await ap.locator('#machine-editor-dialog[open]').waitFor();await ap.locator('#machine-boat option').nth(1).waitFor({state:'attached'});
  const before=await request(ac,'/api/machine-boats/'+machine+'/plan?date='+date);
  const options=before.options.filter(o=>o.kind==='departure').sort((x,y)=>x.second-y.second);
  const departure=options.find(o=>o.second>before.from&&o.second===35100)||options.find(o=>o.second>options[0].second);assert.ok(departure);
  const prior=options.filter(o=>o.second<departure.second).at(-1);assert.ok(prior);
  const initial=data.boats.find(b=>b.id===before.bands[0].boat_id);const next=data.boats.find(b=>b.nome==='102'&&b.id!==initial.id)||data.boats.find(b=>b.id!==initial.id);assert.ok(next);
  await pickChoice(ap,'machine-operation','add');await pickChoice(ap,'machine-anchor-kind','departure');
  await ap.locator('#machine-anchor-trigger').click();const opts=ap.locator('#machine-anchor-choices');
  await opts.waitFor();const val=JSON.stringify({kind:'departure',trip_id:departure.trip_id,stop_sequence:departure.stop_sequence});
  const item=opts.locator('button[data-value='+JSON.stringify(val)+']');await item.scrollIntoViewIfNeeded();await shot(ap,'A02-partenza',['#machine-anchor-choices button[data-value='+JSON.stringify(val)+']']);await item.click();
  await chooseBoat(next.nome);
  await shot(ap,'A03-compilato',['#machine-anchor-trigger','#machine-boat-trigger','#machine-editor-submit']);
  await ap.locator('#machine-editor-submit').click();await ap.locator('#machine-editor-preview').waitFor();
  await shot(ap,'A04-anteprima',['#machine-editor-preview','#machine-editor-confirm']);
  await ap.locator('#machine-editor-confirm').click();await ap.locator('#machine-editor-dialog').waitFor({state:'hidden'});await wait(ap);
  const after=await request(ac,'/api/machine-boats/'+machine+'/plan?date='+date);
  assert.equal(after.bands.find(b=>b.from===departure.second).boat_id,next.id);assert.equal(after.bands[0].boat_id,initial.id);
  await shot(ap,'A05-assegnato',['button[data-machine-plan="'+machine+'"]'],true);
  await ap.locator('#schedule-tab-list').click();await ap.locator('#gtfs-scope [data-scope=all]').click();await pickChoice(ap,'gtfs-machine-filter',machine);await wait(ap);
  for(const [n,opt,boat] of [['A06-corsa-prima',prior,initial],['A07-corsa-dopo',departure,next]]){
   const b=ap.locator('#gtfs-list button[data-trip="'+opt.trip_id+'"]').first();await b.click();await ap.locator('#schedule-trip-dialog[open]').waitFor();await wait(ap);const rail=ap.locator('#schedule-list-rail');const text=await rail.innerText();assert.ok(text.includes(boat.nome),n+' '+text.slice(0,400));await shot(ap,n,['#schedule-list-rail .schedule-rail-head-main']);await ap.locator('#schedule-list-rail-close').click();
  }
  await writeFile(out+'/boat-change.json',JSON.stringify({date,machine,prior,departure,initial:initial.nome,next:next.nome,bands:after.bands},null,2));
 },ap);
 await check('admin-initial',async()=>{
  const d='2026-11-23';await assignments(d);const data=await request(ac,'/api/machine-boats?date='+d);const plan=data.plans.find(x=>!x.hasAssignments&&!x.ambiguous);assert.ok(plan);const btn=ap.locator('button[data-machine-plan="'+plan.machine+'"]');await btn.scrollIntoViewIfNeeded();await shot(ap,'A08-inizio-elenco',['button[data-machine-plan="'+plan.machine+'"]'],true);await btn.click();await ap.locator('#machine-editor-dialog[open]').waitFor();await ap.locator('#machine-boat option').nth(1).waitFor({state:'attached'});await pickChoice(ap,'machine-anchor-kind','initial');const b=data.boats.find(x=>x.nome==='ALILAGUNA 2')||data.boats[0];await chooseBoat(b.nome);await shot(ap,'A09-inizio-editor',['#machine-anchor-kind-trigger','#machine-boat-trigger','#machine-editor-submit']);await ap.locator('#machine-editor-submit').click();await ap.locator('#machine-editor-preview').waitFor();await shot(ap,'A10-inizio-anteprima',['#machine-editor-confirm']);await ap.locator('#machine-editor-confirm').click();await ap.locator('#machine-editor-dialog').waitFor({state:'hidden'});await wait(ap);const after=await request(ac,'/api/machine-boats/'+plan.machine+'/plan?date='+d);assert.equal(after.bands[0].boat_id,b.id);await shot(ap,'A11-inizio-risultato',['button[data-machine-plan="'+plan.machine+'"]'],true);
 },ap);
 await ac.close();
 await copyFile('public/icons/app-icon.svg',out+'/logo.svg');await copyFile('public/icons/sprite.svg',out+'/sprite.svg');
}finally{await writeFile(out+'/documentation-results.json',JSON.stringify({reference:'85f223db2bb1c508d35b8ad063778f90807f8f30',theme,captures,results,errors},null,2));await browser.close();}
if(errors.length)process.exitCode=1;
