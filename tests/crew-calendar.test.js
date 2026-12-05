import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {createServer} from 'node:http';import path from 'node:path';import os from 'node:os';import bcrypt from 'bcryptjs';
test('crew: real Blu 06:51, authorization, conflicts, recurrence, midnight and single-role change',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'crew-calendar-'));
 Object.assign(process.env,{DB_PATH:path.join(dir,'test.sqlite'),NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',CREW_CALENDAR_ENABLED:'0',CREW_CALENDAR_APPROVED_VERSION:''});
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const {resolveCrew,calendarCrewRows,crewForRequest}=await import('../src/services/crew-calendar.service.js');
 const {getDepartures}=await import('../src/services/gtfs.service.js');
 const {shiftTemplate}=await import('../src/services/shift-catalog.service.js');
 const date='2026-11-24',tripId='B_AERO_FERR_1',trip=getDepartures(date).trips.find(t=>t.id===tripId);assert.ok(trip);
 assert.ok(trip.duties.some(d=>d.code==='LBA1'&&d.through==='06:51'));assert.ok(trip.duties.some(d=>d.code==='LBA2'&&d.from==='06:51'));
 const ids={},cookies={},insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,'member')");
 for(const [who,role]of [['A','captain'],['B','captain'],['M','sailor'],['N','sailor'],['I','inspector'],['X','other']]){
  ids[who]=Number(insert.run('CREW'+who,'Fixture',who,who+'@example.invalid',bcrypt.hashSync('Password!8',4),role).lastInsertRowid);
 }
 const add=(who,code,day=date,kind='work',start='03:15',end='14:10')=>db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note,extras_json) VALUES(?,?,?,?,?,?,390,'PRIVATE NOTE','{}')").run(ids[who],day,code,kind,start,end);
 add('A','LBA1');add('B','LBA2');add('M','LBA1');add('N','LBA2');
 const q={date,code:'LBA1',tripId,at:'06:51'};
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const call=(who,url,method='GET',body)=>fetch(base+url,{method,headers:{Cookie:cookies[who]||'','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const url='/api/crew?'+new URLSearchParams({date,code:'LBA1',trip:tripId,at:'06:51'});
 try{
  for(const who of Object.keys(ids)){const r=await call('', '/api/auth/login','POST',{matricola:'CREW'+who,password:'Password!8'});assert.equal(r.status,200);cookies[who]=r.headers.get('set-cookie').split(';')[0];}
  assert.equal((await call('I',url)).status,403);process.env.CREW_CALENDAR_ENABLED='1';assert.equal((await call('I',url)).status,403);
  process.env.CREW_CALENDAR_APPROVED_VERSION='crew-calendar-v1';
  const expected=crewForRequest(q).data;assert.ok(expected);
  for(const who of ['A','M','I']){const r=await call(who,url);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const data=await r.json();assert.deepEqual(data,expected);assert.doesNotMatch(JSON.stringify(data),/PRIVATE NOTE|matricola|email|user_id|extras_json|paid_minutes/);}
  assert.equal((await call('X',url)).status,403);assert.equal((await call('',url)).status,401);
  assert.equal(expected.handover.time,'06:51');assert.equal(expected.handover.roles.captain.leaves.cognome,'A');assert.equal(expected.handover.roles.captain.joins.cognome,'B');assert.equal(expected.handover.roles.sailor.leaves.cognome,'M');assert.equal(expected.handover.roles.sailor.joins.cognome,'N');
  assert.equal((await call('I',url.replace('06%3A51','06%3A52'))).status,404);
  db.prepare('DELETE FROM personal_shifts WHERE user_id=?').run(ids.N);
  assert.equal(crewForRequest(q).data.handover.roles.sailor.joins.state,'missing');
  add('N','LBA2',date,'vacation');assert.equal(crewForRequest(q).data.handover.roles.sailor.joins.state,'missing');
  const conflict=add('B','LBA1');assert.equal(crewForRequest(q).data.handover.roles.captain.leaves.state,'uncertain');db.prepare('DELETE FROM personal_shifts WHERE id=?').run(conflict.lastInsertRowid);
  db.prepare('UPDATE users SET active=0 WHERE id=?').run(ids.B);assert.equal(crewForRequest(q).data.handover.roles.captain.joins.state,'missing');assert.equal((await call('B',url)).status,401);
  const future='2026-11-25',series='crew-recurrence';
  db.prepare("INSERT INTO shift_recurrence_rules(series_id,user_id,start_date,interval_days,template_json,follow_catalog) VALUES(?,?,?,1,?,1)").run(series,ids.A,date,JSON.stringify({kind:'work',code:'LBA1',start_time:'03:15',end_time:'10:40',paid_minutes:415,note:'PRIVATE NOTE',extras_json:'{}'}));
  const count=()=>db.prepare('SELECT count(*) n FROM personal_shifts').get().n,before=count();
  const projected=calendarCrewRows(future).find(r=>r.user_id===ids.A);assert.equal(projected.code,'LBA1');assert.equal(projected.start_time,shiftTemplate('LBA1',future).inizio);assert.equal(count(),before);
  db.prepare('INSERT INTO shift_recurrence_exceptions(series_id,shift_date) VALUES(?,?)').run(series,future);assert.ok(!calendarCrewRows(future).some(r=>r.user_id===ids.A));assert.equal(count(),before);
  const synth={id:'night',routeId:'B',stops:[{name:'A',time:'23:50:00'},{name:'B',time:'24:30:00'}],terminus:{name:'C',time:'25:00:00'},duties:[{code:'X1',status:'tratto',through:'24:15'},{code:'X2',status:'tratto',from:'24:15'},{code:'X3',status:'intera'}]};
  const row=(id,code,role)=>({user_id:id,shift_date:date,code,kind:'work',professional_role:role,nome:'Fixture',cognome:id,start_time:'23:00',end_time:'02:00'});
  const data=resolveCrew({trip:synth,date,code:'X1',at:'24:15',template:()=>true,rows:[row('A','X1','captain'),row('B','X2','captain'),row('M','X3','sailor')]});
  assert.equal(data.handover.stopName,null);assert.equal(data.handover.roles.sailor.stays.cognome,'M');assert.equal(data.handover.roles.captain.joins.cognome,'B');assert.equal(data.segments[0].to,'24:15');
  const overlapping={...synth,id:'other-night',duties:[{code:'X4',status:'intera'}]};
  const clash=resolveCrew({trip:synth,date,code:'X1',template:()=>true,rows:[row('A','X1','captain'),row('A','X4','captain'),row('M','X3','sailor')],otherTrips:[overlapping]});
  assert.equal(clash.segments[0].roles.captain.state,'uncertain');assert.equal(clash.segments[0].roles.sailor.cognome,'M');
  synth.duties[0].status='cambio_da_verificare';assert.equal(resolveCrew({trip:synth,date,code:'X1',template:()=>true,rows:[]}).segments[0].roles.captain.state,'uncertain');
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
