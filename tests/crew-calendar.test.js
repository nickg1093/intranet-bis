import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {createServer} from 'node:http';import path from 'node:path';import os from 'node:os';import bcrypt from 'bcryptjs';
test('crew: real Blu 06:51, authorization, conflicts, recurrence, midnight, same qualification and identity-based handover',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-24T09:00:00Z')});
 const dir=await mkdtemp(path.join(os.tmpdir(),'crew-calendar-'));
 Object.assign(process.env,{DB_PATH:path.join(dir,'test.sqlite'),NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',CREW_CALENDAR_ENABLED:'0',CREW_CALENDAR_APPROVED_VERSION:''});
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const {policies,policyHash}=await import('../src/services/privacy.js');
 const {legalNotice}=await import('../src/services/legal-notice.js');
 assert.equal(legalNotice.version,'2026-12-05.6');assert.equal((legalNotice.html.match(/id="crew-calendar"/g)||[]).length,1);assert.equal(policies.crew_calendar.kind,'consent');assert.equal(policies.calendar.version,'2026-11-19.1');assert.equal(policies.operational.version,'2026-11-19.1');
 const {resolveCrew,calendarCrewRows,crewForRequest,crewTripInScope}=await import('../src/services/crew-calendar.service.js');
 const {getDepartures}=await import('../src/services/gtfs.service.js');
 const {shiftTemplate}=await import('../src/services/shift-catalog.service.js');
 const date='2026-11-24',tripId='B_AERO_FERR_1',trip=getDepartures(date).trips.find(t=>t.id===tripId);assert.ok(trip);
 assert.ok(trip.duties.some(d=>d.code==='LBA1'&&d.through==='06:51'));assert.ok(trip.duties.some(d=>d.code==='LBA2'&&d.from==='06:51'));
 const ids={},cookies={},insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,'member')");
 for(const [who,role]of [['A','captain'],['B','sailor'],['M','captain'],['N','sailor'],['I','inspector'],['X','other']]){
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
  for(const purpose of ['calendar','operational']){
   const historical={...policies[purpose],notice_version:'2026-12-05.2',notice_hash:'previous-document'};
   db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(ids.A,purpose,'accept',policies[purpose].version,policyHash(purpose),JSON.stringify(historical));
  }
  const privacyBefore=await (await call('A','/api/privacy')).json();assert.equal(privacyBefore.state.calendar.choice,'accept');assert.equal(privacyBefore.state.operational.choice,'accept');assert.equal((await call('A','/api/shifts?from='+date+'&to='+date)).status,200);
  const notice=await (await call('A','/api/privacy/notice')).json();assert.match(notice.html,/id="crew-calendar"/);assert.equal(notice.version,legalNotice.version);assert.equal((await call('A','/api/privacy','POST',{purpose:'crew-calendar',choice:'accept'})).status,400);
  assert.equal((await call('I',url)).status,403);process.env.CREW_CALENDAR_ENABLED='1';assert.equal((await call('I',url)).status,403);
  process.env.CREW_CALENDAR_APPROVED_VERSION='crew-calendar-v1';assert.equal((await call('I',url)).status,403);
  process.env.CREW_CALENDAR_APPROVED_VERSION='crew-calendar-v2';
  const decide=(who,choice,account_id=ids[who])=>call(who,'/api/privacy','POST',{purpose:'crew_calendar',choice,version:policies.crew_calendar.version,policy_hash:policyHash('crew_calendar'),account_id});
  assert.equal((await call('I',url)).status,200);assert.equal((await (await call('I',url)).json()).segments[0].people.length,0);
  assert.equal((await decide('B','accept')).status,403);assert.equal((await decide('A','accept',ids.B)).status,409);
  for(const who of ['B','M','N'])db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(ids[who],'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
  for(const who of ['A','B','M','N'])assert.equal((await decide(who,'accept')).status,200);
  assert.equal((await decide('I','accept')).status,403);assert.equal((await call('I',url.replace(date,'2026-11-25'))).status,403);assert.equal((await call('I',url.replace(date,'2026-11-22'))).status,403);
  assert.equal((await decide('M','revoke')).status,200);assert.deepEqual((await (await call('I',url)).json()).segments[0].people.map(p=>p.cognome),['A']);assert.equal(db.prepare('SELECT count(*) n FROM personal_shifts WHERE user_id=?').get(ids.M).n,1);assert.equal((await decide('M','accept')).status,200);
  const expected=crewForRequest(q).data;assert.ok(expected);
  for(const who of ['A','B','I']){const r=await call(who,url);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const data=await r.json();assert.deepEqual(data,expected);assert.doesNotMatch(JSON.stringify(data),/PRIVATE NOTE|matricola|email|user_id|extras_json|paid_minutes|professional_role|"roles?"|captain|sailor|Comandante|Marinaio/);}
  assert.equal((await call('X',url)).status,403);assert.equal((await call('',url)).status,401);
  const names=people=>people.map(p=>p.cognome);
  assert.equal(expected.handover.time,'06:51');assert.deepEqual(names(expected.handover.before.people),['A','M']);assert.deepEqual(names(expected.handover.after.people),['B','N']);assert.deepEqual(names(expected.handover.leaves),['A','M']);assert.deepEqual(names(expected.handover.joins),['B','N']);assert.deepEqual(expected.handover.stays,[]);assert.equal(expected.segments[0].state,'resolved');assert.deepEqual(names(expected.segments[0].people),['A','M']);
  assert.ok(expected.segments.every(s=>s.people.every(p=>Object.keys(p).sort().join(',')==='cognome,nome')));
  assert.equal((await call('I',url.replace('06%3A51','06%3A52'))).status,404);
  db.prepare('DELETE FROM personal_shifts WHERE user_id=?').run(ids.N);
  assert.equal(crewForRequest(q).data.handover.after.state,'incomplete');assert.deepEqual(names(crewForRequest(q).data.handover.joins),['B']);
  add('N','LBA2',date,'vacation');assert.equal(crewForRequest(q).data.handover.after.state,'incomplete');
  const extra=add('B','LBA1');const many=crewForRequest(q).data;assert.equal(many.segments[0].state,'multiple');assert.deepEqual(names(many.segments[0].people),['A','B','M']);assert.deepEqual(names(many.handover.stays),['B']);db.prepare('DELETE FROM personal_shifts WHERE id=?').run(extra.lastInsertRowid);
  db.prepare('UPDATE users SET active=0 WHERE id=?').run(ids.B);assert.equal(crewForRequest(q).data.handover.after.state,'missing');assert.deepEqual(crewForRequest(q).data.handover.after.people,[]);assert.deepEqual(names(crewForRequest(q).data.handover.leaves),['A','M']);assert.deepEqual(crewForRequest(q).data.handover.joins,[]);assert.equal((await call('B',url)).status,401);
  const future='2026-11-25',series='crew-recurrence';
  db.prepare("INSERT INTO shift_recurrence_rules(series_id,user_id,start_date,interval_days,template_json,follow_catalog) VALUES(?,?,?,1,?,1)").run(series,ids.A,date,JSON.stringify({kind:'work',code:'LBA1',start_time:'03:15',end_time:'10:40',paid_minutes:415,note:'PRIVATE NOTE',extras_json:'{}'}));
  const count=()=>db.prepare('SELECT count(*) n FROM personal_shifts').get().n,before=count();
  const projected=calendarCrewRows(future).find(r=>r.user_id===ids.A);assert.equal(projected.code,'LBA1');assert.equal(projected.start_time,shiftTemplate('LBA1',future).inizio);assert.equal(count(),before);
  db.prepare('INSERT INTO shift_recurrence_exceptions(series_id,shift_date) VALUES(?,?)').run(series,future);assert.ok(!calendarCrewRows(future).some(r=>r.user_id===ids.A));assert.equal(count(),before);
  const synth={id:'night',routeId:'B',stops:[{name:'A',time:'23:50:00'},{name:'B',time:'24:30:00'}],terminus:{name:'C',time:'25:00:00'},duties:[{code:'X1',status:'tratto',through:'24:15'},{code:'X2',status:'tratto',from:'24:15'},{code:'X3',status:'intera'}]};
  assert.equal(crewTripInScope(date,synth,new Date('2026-11-24T23:15:00Z')),true);assert.equal(crewTripInScope(date,synth,new Date('2026-11-25T00:00:00Z')),false);
  const row=(id,code,role)=>({user_id:id,shift_date:date,code,kind:'work',professional_role:role,nome:'Fixture',cognome:id,start_time:'23:00',end_time:'02:00'});
  const data=resolveCrew({trip:synth,date,code:'X1',at:'24:15',template:()=>true,rows:[row('A','X1','captain'),row('B','X2','captain'),row('M','X3','sailor')]});
  assert.equal(data.handover.stopName,null);assert.deepEqual(names(data.handover.stays),['M']);assert.deepEqual(names(data.handover.leaves),['A']);assert.deepEqual(names(data.handover.joins),['B']);assert.equal(data.segments[0].to,'24:15');
  const duplicate=resolveCrew({trip:synth,date,code:'X1',at:'24:15',template:()=>true,rows:[row('A','X1','captain'),row('A','X3','captain'),row('M','X3','captain')]});assert.deepEqual(names(duplicate.segments[0].people),['A','M']);assert.deepEqual(names(duplicate.handover.stays),['A','M']);assert.equal(duplicate.handover.leaves.length,0);
  // Homonyms are two distinct accounts, not one apparent person.
  const homonyms=resolveCrew({trip:synth,date,code:'X1',template:()=>true,rows:[row('A','X1','captain'),{...row('B','X1','captain'),cognome:'A'}]});assert.equal(homonyms.segments[0].people.length,2);
  const overlapping={...synth,id:'other-night',duties:[{code:'X4',status:'intera'}]};
  const clash=resolveCrew({trip:synth,date,code:'X1',template:()=>true,rows:[row('A','X1','captain'),row('A','X4','captain'),row('M','X3','sailor')],otherTrips:[overlapping]});
  assert.equal(clash.segments[0].state,'uncertain');assert.deepEqual(names(clash.segments[0].people),['M']);
  const clashChange=resolveCrew({trip:synth,date,code:'X1',at:'24:15',template:()=>true,rows:[row('A','X1','captain'),row('A','X4','captain'),row('A','X2','captain'),row('M','X3','sailor')],otherTrips:[overlapping]});assert.equal(clashChange.handover.state,'uncertain');assert.deepEqual(clashChange.handover.leaves,[]);assert.deepEqual(clashChange.handover.joins,[]);assert.deepEqual(names(clashChange.handover.stays),['M']);
  synth.duties[0].status='cambio_da_verificare';const uncertain=resolveCrew({trip:synth,date,code:'X1',at:'24:15',template:()=>true,rows:[row('A','X1','captain'),row('B','X2','captain')]});assert.equal(uncertain.segments[0].state,'uncertain');assert.deepEqual(uncertain.segments[0].people,[]);assert.equal(uncertain.handover.state,'uncertain');assert.deepEqual(uncertain.handover.joins,[]);
  const revoked=await call('A','/api/privacy','POST',{purpose:'calendar',choice:'revoke',version:policies.calendar.version,policy_hash:policyHash('calendar')});assert.equal(revoked.status,200);assert.equal((await revoked.json()).state.crew_calendar.choice,'revoke');assert.ok(!calendarCrewRows(date).some(r=>r.user_id===ids.A));
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
