import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
test('GTFS 06/12/2026: all nine empty passages use verified temporal boats, not passenger bounds',async()=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'ali-empty-passages-'));
 process.env.DB_PATH=path.join(directory,'test.db');process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';process.env.NODE_ENV='test';
 const {default:db}=await import('../src/config/database.js');
 try{
  const {getDepartures}=await import('../src/services/gtfs.service.js');
  const {machinePlans,passageBoat}=await import('../src/services/machine-boat-plans.js');
  const {machinePassageWindows,serviceInstant,evaluatePassage,transitAlerts}=await import('../src/services/schedule-transit.service.js');
  const {machineContext,serviceTime}=await import('../src/services/machine-boat-bands.js');
  const date='2026-12-06',schedule=getDepartures(date);assert.ok(schedule.available);
  const admin=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,role) VALUES('EMPTYTEST','Test','Vuoti','empty@example.invalid','synthetic',1,'admin')").run().lastInsertRowid;
  const boat=(name,threshold)=>Number(db.prepare('INSERT INTO boats(nome,portata_passeggeri,soglia_tronchetto,soglia_guglie) VALUES(?,100,?,?)').run(name,threshold,threshold).lastInsertRowid);
  const low=boat('QA soglia 70',70),high=boat('QA soglia 100',100);
  const initial=db.prepare('INSERT INTO machine_boats(service_date,machine_code,boat_id,updated_by) VALUES(?,?,?,?)');
  const windows=machinePassageWindows(schedule.trips,date).filter(w=>w.kind==='vuoto_stimato');
  const outer=windows.filter(w=>{const c=machineContext(schedule,w.machine);return c&&(w.to<=serviceInstant(date,serviceTime(c.from))||w.from>=serviceInstant(date,serviceTime(c.to)));});
  const internal=windows.filter(w=>!outer.includes(w));
  const targets=[['LBF0','08:31','08:45'],['LBG0','09:31','09:45'],['LBB0','20:13','20:27']];
  for(const [code,from,to] of targets)assert.ok(outer.some(w=>w.machine===code&&w.from===serviceInstant(date,from)&&w.to===serviceInstant(date,to)),code+' expected window absent');
  assert.equal(internal.length,6,JSON.stringify(internal.map(w=>[w.machine,w.direction,new Date(w.from).toISOString()])));
  for(const code of new Set(windows.map(w=>w.machine)))initial.run(date,code,low,admin);
  const tideFor=w=>{const now=w.from-5*60000,end=w.to+10*60000;return {now,tide:{available:true,livello_attuale:85,updated_at:new Date(now).toISOString(),forecast_available:true,forecast_updated_at:new Date(now).toISOString(),forecast_covered_until:new Date(end).toISOString(),punti:Array.from({length:Math.ceil((end-now)/300000)},(_,i)=>({tipo:'previsione',time:new Date(now+(i+1)*300000).toISOString(),valore:85}))}};};
  for(const w of [...outer,...internal]){
   const state=machinePlans(date,schedule),assigned=passageBoat(state,w);assert.equal(assigned?.id,low,JSON.stringify(w));
   const {now,tide}=tideFor(w),field=w.location==='Guglie'?'soglia_guglie':'soglia_tronchetto';
   assert.equal(evaluatePassage(w,tide,assigned[field],now),'blocked');
   const summary=transitAlerts([schedule],window=>passageBoat(state,window),tide,now);
   assert.ok(summary.items.some(i=>i.kind===w.kind&&i.machine===w.machine&&i.from===w.from&&i.location===w.location&&i.status==='blocked'),JSON.stringify(w));
  }
  db.prepare('UPDATE machine_boats SET boat_id=? WHERE service_date=?').run(high,date);
  for(const w of windows){const {now,tide}=tideFor(w),assigned=passageBoat(machinePlans(date,schedule),w);assert.equal(assigned?.id,high);assert.equal(evaluatePassage(w,tide,assigned[w.location==='Guglie'?'soglia_guglie':'soglia_tronchetto'],now),'allowed');}
  const w=internal.find(w=>{const c=machineContext(schedule,w.machine),mid=(w.from+w.to)/2;return c.trips.every(t=>mid<=serviceInstant(date,serviceTime(t.from))||mid>=serviceInstant(date,serviceTime(t.to)));});assert.ok(w,'Internal transfer with historical time anchor needed');
  const second=Math.floor(((w.from+w.to)/2-Date.parse(date+'T00:00:00+01:00'))/1000);
  db.prepare("INSERT INTO machine_boat_changes(service_date,machine_code,from_second,boat_id,anchor_kind,anchor_time,updated_by) VALUES(?,?,?,?,'time',?,?)").run(date,w.machine,second,low,serviceTime(second),admin);
  const state=machinePlans(date,schedule),result=passageBoat(state,w);assert.equal(result.assignmentUnresolved,true);
  const {now,tide}=tideFor(w);const summary=transitAlerts([schedule],window=>passageBoat(state,window),tide,now);
  assert.ok(summary.items.some(i=>i.machine===w.machine&&i.from===w.from&&i.assignmentUnresolved&&i.status==='unknown'));
  db.prepare('UPDATE machine_boat_changes SET boat_id=NULL WHERE service_date=? AND machine_code=?').run(date,w.machine);
  assert.equal(passageBoat(machinePlans(date,schedule),w).assignmentUnresolved,true);
  const first=outer.find(w=>w.machine==='LBF0');
  db.prepare('DELETE FROM machine_boats WHERE service_date=? AND machine_code=?').run(date,first.machine);
  assert.equal(passageBoat(machinePlans(date,schedule),first),null);
  assert.equal(passageBoat(machinePlans('2026-12-07'),first).assignmentUnresolved,true);
 }finally{db.close();await rm(directory,{recursive:true,force:true});}
});
