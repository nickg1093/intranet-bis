import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const base='http://127.0.0.1:3135',out=process.env.QA_SEASONAL_SW==='1'?'work/seasonal/browser-sw':'work/seasonal/browser';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:process.env.QA_SEASONAL_SW==='1'?'allow':'block'});
await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
const p=await c.newPage();p.setDefaultTimeout(20000);
const checks=[],errors=[];p.on('pageerror',e=>errors.push(String(e)));
const loading=()=>p.locator('#ui-loading').waitFor({state:'hidden'});
const shot=async n=>p.screenshot({path:out+'/'+n+'.png',fullPage:true});
const json=async url=>{const r=await c.request.get(base+url);assert.equal(r.status(),200);return r.json();};
const chooseDate=async date=>{
 const wait=p.waitForResponse(r=>r.url().includes('/api/gtfs/departures?date='+date)&&r.status()===200);
 await p.locator('#gtfs-service-date').fill(date);await p.locator('#gtfs-service-date').dispatchEvent('change');
 await wait;await loading();
};
try{
 assert.equal((await c.request.post(base+'/api/auth/login',{data:{matricola:'DEMO',password:'DemoPassword!8'}})).status(),200);
 const before=await json('/__qa/seasonal/state');
 await p.goto(base+'/');await p.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='DEMO');
 if(process.env.QA_SEASONAL_SW==='1'){
  await p.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.ok(await p.evaluate(async()=>{const keys=await caches.keys();return keys.some(k=>k.startsWith('intranet-nav-'));}));
  checks.push('Service worker attivo e cache popolata');
 }
 await p.locator('[data-open-view="orari"]').click();await loading();
 await p.locator('#schedule-tab-list').click();
 await p.locator('#gtfs-service-date').waitFor();await shot('01-inverno');
 await chooseDate('2027-05-01');
 await p.locator('#gtfs-source-state').filter({hasText:'Associazioni operative non ancora disponibili'}).waitFor();
 assert.equal(await p.locator('#gtfs-line-filter option[value="R"]').count(),1);
 await p.locator('#gtfs-list button[data-trip="R_NEW"]').waitFor();await shot('02-estate-senza-csv');
 checks.push('Partenze e linea Rossa senza CSV');
 await p.locator('#gtfs-list button[data-trip="R_NEW"]').click();await loading();
 await p.locator('#schedule-rail').waitFor();await p.locator('#schedule-rail').filter({hasText:'Tronchetto nuovo pontile'}).waitFor();
 await shot('03-mappa-senza-csv');checks.push('Mappa e fermate della nuova versione');
 await p.locator('#schedule-rail-close').click();await p.locator('#schedule-tab-assignments').click();
 await p.locator('#machine-service-date').fill('01/05/2027');await p.locator('#machine-service-date').dispatchEvent('change');await loading();
 await shot('04-assegnazioni-senza-csv');
 assert.equal((await json('/api/gtfs/departures?date=2027-05-01')).operationalStatus,'unavailable');
 const applied=await (await c.request.put(base+'/__qa/seasonal',{data:{}})).json();assert.equal(applied.status,'valid');assert.equal(applied.reader.error,null);assert.deepEqual(applied.state,before);
 await p.reload();await p.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='DEMO');await loading();
 if(await p.locator('[data-open-view="orari"]').isVisible()){await p.locator('[data-open-view="orari"]').click();await loading();}
 await p.locator('#schedule-tab-list').click();await chooseDate('2027-05-01');
 await p.locator('#gtfs-list').filter({hasText:'LRX1'}).waitFor();await shot('05-estate-csv-validi');
 const next=await json('/api/gtfs/departures?date=2027-05-01');
 assert.equal(next.trips.find(t=>t.id==='R_NEW').duties[0].code,'LRX1');
 const other=await c.request.get(base+'/api/crew?date=2027-05-01&trip=R_NEW&code=LRX1');assert.equal(other.status(),403);
 checks.push('CSV applicati e privacy equipaggio invariata');
 await p.locator('#schedule-tab-assignments').click();
 await p.locator('#machine-service-date').fill('01/05/2027');await p.locator('#machine-service-date').dispatchEvent('change');
 await p.locator('button[data-machine-plan="LRX0"]').waitFor();await loading();await shot('06-assegnazioni-csv-validi');
 checks.push('Assegnazioni della stagione nuova');
 await p.locator('#schedule-tab-transit').click();await p.locator('#schedule-transit-panel').waitFor();await shot('07-transiti');
 await p.locator('#schedule-tab-list').click();await chooseDate('2026-11-24');await p.locator('#gtfs-line-filter option[value="A"]').waitFor({state:'attached'});await shot('08-ritorno-inverno');
 assert.equal(await p.locator('#gtfs-line-filter option[value="R"]').count(),0);
 assert.deepEqual(await json('/__qa/seasonal/state'),before);checks.push('Storico e dati salvati immutati');
 assert.deepEqual(errors,[]);
 console.log(checks);
}finally{await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));await browser.close();}
