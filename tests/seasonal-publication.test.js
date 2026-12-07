import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {planSeasonal} from '../scripts/publish-seasonal.mjs';
import {summerZip,summerCsv} from './fixtures/seasonal-feed.js';
import {bootstrapCsvPackage,shiftTemplate} from '../src/services/shift-catalog.service.js';
import {createSeasonalReader} from '../src/services/seasonal-remote.js';
import {getDepartures,getMapData} from '../src/services/gtfs.service.js';
import {bootstrapArchive,archiveCacheStats} from '../src/services/gtfs-archive.js';
import {digest} from '../src/services/seasonal-gtfs.js';
import {serviceStart,secondsForService,veniceClock} from '../public/js/schedule-motion.js';
import {serviceInstant,machinePassageWindows,transitAlerts} from '../src/services/schedule-transit.service.js';
test('orologio GTFS: fuso dell’agenzia, DST e coda 25:00 del servizio precedente',()=>{
 assert.equal(new Date(serviceStart('2027-03-28')).toISOString(),'2027-03-27T22:00:00.000Z');
 assert.equal(new Date(serviceStart('2027-10-31')).toISOString(),'2027-10-30T23:00:00.000Z');
 const instant=serviceInstant('2027-04-30','25:00:00');
 assert.equal(secondsForService('2027-04-30',veniceClock(new Date(instant))),90000);
});
test('end-to-end: pubblicazione distinta, lettore reale con trasporto isolato, rifiuto e ripristino',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ali-seasonal-qa-')),seed=bootstrapCsvPackage.files;
 let reader,second,corruption=null;
 try{
  const args={root,files:seed,download:false,now:'2027-04-20T05:00:00Z'};
  const winter=await planSeasonal(args);
  assert.equal(winter.manifest.csvReport.status,'valid');
  const pending=await planSeasonal({...args,files:summerCsv(seed)});
  assert.equal(pending.manifest.csvReport.status,'waiting');
  assert.equal(pending.manifest.csv.id,winter.manifest.csv.id);
  const zip=summerZip(),summer=await planSeasonal({...args,zip});
  assert.equal(summer.manifest.feeds.length,2);
  assert.equal(summer.manifest.csv.id,winter.manifest.csv.id);
  const fetchFn=async url=>{
   const path=new URL(url).pathname.split('/contents/')[1];
   if(corruption?.kind==='manifest'&&path==='manifest.json'){
    const manifest=JSON.parse(readFileSync(join(root,path)));delete manifest.csv;
    return new Response(JSON.stringify(manifest));
   }
   if(corruption?.path===path){
    if(corruption.kind==='missing')return new Response('missing',{status:404});
    if(corruption.kind==='hash'){
     const bytes=Buffer.from(readFileSync(join(root,path)));bytes[0]^=1;return new Response(bytes);
    }
   }
   return new Response(readFileSync(join(root,path)));
  };
  reader=createSeasonalReader({fetchFn});
  assert.equal((await reader.refresh({force:true})).error,null);
  const old=getDepartures('2027-04-30'),next=getDepartures('2027-05-01');
  assert.equal(old.feedId,bootstrapArchive().feed.sourceHash);
  assert.equal(next.feedId,digest(zip));
  assert.equal(next.operationalStatus,'unavailable');
  assert.ok(old.trips.find(t=>t.id==='B_AERO_FERR_1').duties.some(d=>d.through==='06:51'));
  assert.equal(next.trips.find(t=>t.id==='B_AERO_FERR_1').duties.length,0);
  const scheduledWindows=machinePassageWindows(next.trips,next.serviceDate);
  assert.ok(scheduledWindows.some(w=>w.tripId==='R_NEW'&&w.kind==='corsa'));
  assert.ok(scheduledWindows.some(w=>w.tripId==='R_TAIL'&&w.from===serviceInstant('2027-05-01','24:30:00')));
  assert.ok(scheduledWindows.every(w=>w.kind==='corsa'&&!w.machine));
  const noOperational=transitAlerts([next],new Map(),{available:false},serviceInstant('2027-05-01','07:30:00'));
  assert.equal(noOperational.items.length,0);
  assert.ok(noOperational.unresolved>0);
  assert.deepEqual(next.routes.map(r=>r.longName),['Rossa']);
  assert.ok(old.trips.some(t=>t.duties.length));
  assert.ok(old.trips.some(t=>Number(t.terminus?.time?.split(':')[0])>=24));
  assert.ok(next.trips.some(t=>t.id==='R_TAIL'&&t.departureTime==='24:30:00'));
  assert.equal(getDepartures('2027-05-02').trips[0].id,'R_HOL');
  assert.equal(getDepartures('2027-05-03').available,true);
  assert.equal(getDepartures('2027-05-03').tripCount,0);
  assert.equal(getDepartures('2027-11-01').available,false);
  assert.equal(getMapData('2027-05-01').stops.S2.name,'Tronchetto nuovo pontile');
  assert.notEqual(getMapData('2027-04-30').feedId,getMapData('2027-05-01').feedId);
  assert.equal((await planSeasonal({...args,zip})).changed,false);
  const invalid=await planSeasonal({...args,files:summerCsv(seed,{bad:true})});
  assert.equal(invalid.manifest.csvReport.status,'error');
  assert.equal(invalid.manifest.csv.id,winter.manifest.csv.id);
  const good=await planSeasonal({...args,files:summerCsv(seed)});
  assert.equal(good.manifest.csvReport.status,'valid');
  assert.notEqual(good.manifest.csv.id,winter.manifest.csv.id);
  const oldRevision=reader.snapshot().revision;
  for(const kind of ['manifest','missing','hash']){
   corruption={kind,path:kind==='manifest'?null:good.manifest.csv.path};
   const rejected=await reader.refresh({force:true});
   assert.ok(rejected.error,'must reject '+kind);
   assert.equal(rejected.revision,oldRevision);
   assert.equal(getDepartures('2027-05-01').dataRevision,next.dataRevision);
   assert.equal(getDepartures('2027-05-01').operationalStatus,'unavailable');
   assert.equal(getDepartures('2027-04-30').feedId,old.feedId);
  }
  corruption=null;
  assert.equal((await reader.refresh({force:true})).revision,digest(readFileSync(join(root,'manifest.json'))));
  assert.equal(getDepartures('2027-05-01').trips.find(t=>t.id==='R_NEW').duties[0].code,'LRX1');
  assert.equal(shiftTemplate('LRX1','2027-05-01').turno_macchina,'LRX0');
  const operational=getDepartures('2027-05-01');
  const windows=machinePassageWindows(operational.trips,operational.serviceDate);
  assert.ok(windows.some(w=>w.tripId==='R_NEW'&&w.kind==='corsa'&&w.machine==='LRX0'));
  assert.ok(windows.some(w=>w.tripId==='R_NEW'&&w.kind==='vuoto_stimato'&&w.machine==='LRX0'));
  assert.ok(windows.some(w=>w.tripId==='R_NEXT'&&w.kind==='corsa'&&w.machine==='LRX0'));
  const reused=operational.trips.find(t=>t.id==='B_AERO_FERR_1');
  assert.deepEqual(reused.duties.map(d=>[d.code,d.from||null,d.through||null]),[['LRX2',null,'10:15'],['LRX3','10:15',null]]);
  assert.ok(getDepartures('2027-04-30').trips.find(t=>t.id==='B_AERO_FERR_1').duties.some(d=>d.through==='06:51'));
  assert.equal(getDepartures('2027-05-01').trips.find(t=>t.id==='A_SMAR_AERO_1').duties.length,0);
  assert.equal(getDepartures('2027-05-02').trips[0].duties.length,0);
  second=createSeasonalReader({fetchFn});
  assert.equal((await second.refresh({force:true})).error,null);
  assert.equal(getDepartures('2027-05-01').feedId,next.feedId);
  const fail=await planSeasonal({...args,files:summerCsv(seed),zip:Buffer.from('invalid')});
  assert.equal(fail.sourceFailed,true);assert.equal(fail.manifest.csv.id,good.manifest.csv.id);
  const outage=await planSeasonal({...args,files:summerCsv(seed),download:true,fetchFn:async()=>{throw Error('offline');}});
  assert.equal(outage.changed,false);
  const restored=await planSeasonal({...args,rollback:winter.manifest});
  assert.equal(restored.manifest.feeds.length,2);assert.equal(restored.manifest.csv.id,winter.manifest.csv.id);
  assert.equal((await second.refresh({force:true})).error,null);
  assert.equal(getDepartures('2027-05-01').available,false);
  assert.equal((await planSeasonal({...args,zip})).paused,true);
  assert.ok(archiveCacheStats().entries<=2);
  console.log('QA RSS MiB',Math.round(process.memoryUsage().rss/1024/1024));
 }finally{reader?.close();second?.close();rmSync(root,{recursive:true,force:true});}
});
