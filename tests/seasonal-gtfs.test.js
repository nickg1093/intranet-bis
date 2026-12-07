import test from 'node:test';
import assert from 'node:assert/strict';
import {bootstrapArchive,archiveView,archiveCacheStats} from '../src/services/gtfs-archive.js';
import {activeServiceIds,addFeed,describeFeed,feedCoverage,selectDescriptor,digest,tripSignature} from '../src/services/seasonal-gtfs.js';
const {manifest,feed}=bootstrapArchive();
const next=(from='20270501',through='20271031',tag='next')=>{
 const f=structuredClone(feed);f.sourceHash=digest(tag);f.feedInfo={...f.feedInfo,version:tag,startDate:from,endDate:through};
 for(const c of Object.values(f.calendar)){c.startDate=from;c.endDate=through;}
 return f;
};
const desc=f=>describeFeed(f,JSON.stringify(f));
test('bootstrap conserva esattamente il periodo documentato e distingue assenza di feed',()=>{
 assert.equal(manifest.selections[0].from,'2026-10-28');
 assert.equal(manifest.selections[0].through,'2027-04-30');
 assert.equal(archiveView().select('2026-10-27'),null);
 assert.equal(archiveView().select('2027-04-30').feed.sourceHash,feed.sourceHash);
});
test('stagione futura e coda del servizio precedente restano versioni distinte',()=>{
 const f=next(),m=addFeed(manifest,desc(f));
 assert.equal(selectDescriptor(m,'2027-04-30').feedId,feed.sourceHash);
 assert.equal(selectDescriptor(m,'2027-05-01').feedId,f.sourceHash);
 assert.equal(selectDescriptor(m,'2027-11-01'),null);
 assert.deepEqual(addFeed(m,desc(f)),m);
});
test('decorrenza ufficiale successiva risolve sovrapposizione solo nel proprio intervallo',()=>{
 const f=next('20270420','20271031'),m=addFeed(manifest,desc(f));
 assert.equal(selectDescriptor(m,'2027-04-19').feedId,feed.sourceHash);
 assert.equal(selectDescriptor(m,'2027-04-20').feedId,f.sourceHash);
});
test('revisione ambigua non cambia periodi verificati; approvazione esplicita solo nel periodo indicato',()=>{
 const f=next('20261028','20270531'),m=addFeed(manifest,desc(f));
 assert.equal(selectDescriptor(m,'2027-04-30').feedId,feed.sourceHash);
 assert.equal(selectDescriptor(m,'2027-05-01').feedId,f.sourceHash);
 assert.equal(m.conflicts.length,1);
 const reviewed=addFeed(m,desc(f),{approval:{feedId:f.sourceHash,from:'2027-04-01',through:'2027-05-31'}});
 assert.equal(selectDescriptor(reviewed,'2027-03-31').feedId,feed.sourceHash);
 assert.equal(selectDescriptor(reviewed,'2027-04-01').feedId,f.sourceHash);
});
test('calendar_dates aggiunge e rimuove servizi, anche senza calendar.txt',()=>{
 const f=next();f.calendarDates={WD:{20270502:2},HOL:{20270502:1}};
 assert.deepEqual([...activeServiceIds(f,'2027-05-02')],['HOL']);
 assert.deepEqual([...activeServiceIds(f,'2027-05-03')],['WD']);
 f.calendar={};assert.equal(feedCoverage(f).from,'2027-05-02');
 assert.equal(feedCoverage(f).through,'2027-05-02');
});
test('ID riutilizzato con geometria/orario/linea cambiati non è firma equivalente',()=>{
 const id=Object.keys(feed.trips)[0],f=structuredClone(feed);
 f.departures.find(r=>r.tripId===id).time='08:59:00';
 assert.notEqual(tripSignature(feed,id),tripSignature(f,id));
 assert.ok(archiveCacheStats().entries<=3);
});


test('download ufficiale segue solo redirect HTTPS esplicitamente autorizzati',async()=>{
 const {downloadZip}=await import('../src/services/gtfs-normalize.js');
 const origin='https://alilaguna.it/attuale/alilaguna.zip',www='https://www.alilaguna.it/attuale/alilaguna.zip',storage='https://storage.googleapis.com/alilagunaweb/attuale/alilaguna.zip';
 const calls=[];
 const result=await downloadZip(async(url,opts)=>{
  calls.push(url);assert.equal(opts.redirect,'manual');
  if(url===origin)return new Response(null,{status:308,headers:{location:www}});
  if(url===www)return new Response(null,{status:308,headers:{location:storage}});
  assert.equal(url,storage);return new Response(Uint8Array.from([80,75,1,2]));
 });
 assert.deepEqual(calls,[origin,www,storage]);assert.deepEqual([...result],[80,75,1,2]);
 for(const target of ['http://www.alilaguna.it/attuale/alilaguna.zip','https://storage.googleapis.com/other/attuale/alilaguna.zip','https://storage.googleapis.com/alilagunaweb/other.zip','https://example.invalid/attuale/alilaguna.zip',storage+'?changed=true']){
  const seen=[];
  await assert.rejects(downloadZip(async url=>{seen.push(url);return new Response(null,{status:308,headers:{location:target}});}),/Fonte GTFS non verificata/);
  assert.deepEqual(seen,[origin]);
 }
 await assert.rejects(downloadZip(async()=>new Response(null,{status:308,headers:{location:origin}})),/Reindirizzamento GTFS non valido/);
});
