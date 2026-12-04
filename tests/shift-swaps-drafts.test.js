import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import bcrypt from 'bcryptjs';

test('Roster display preference stores only one validated non-personal enum',async()=>{
 const {readRosterView,writeRosterView}=await import('../public/js/roster-view-preference.js');
 const entries=new Map(),reads=[],writes=[];
 const storage={getItem(key){reads.push(key);return entries.get(key)??null;},setItem(key,value){writes.push([key,value]);entries.set(key,value);}};
 assert.equal(readRosterView(storage),'day');
 for(const mode of ['day','week','month']){assert.equal(writeRosterView(mode,storage),true);assert.equal(readRosterView(storage),mode);}
 const count=writes.length;
 for(const invalid of ['2026-12-08','LAA1','SECRET NOTE','month:123',null,undefined,{mode:'week',account:123},['month']])assert.equal(writeRosterView(invalid,storage),false);
 assert.equal(writes.length,count);
 assert.deepEqual([...entries],[['ali.swap.roster.mode','month']]);
 assert.ok(reads.every(key=>key==='ali.swap.roster.mode'));
 assert.deepEqual(writes,[['ali.swap.roster.mode','day'],['ali.swap.roster.mode','week'],['ali.swap.roster.mode','month']]);
 entries.set('ali.swap.roster.mode','invalid');assert.equal(readRosterView(storage),'day');
 const unavailable={getItem(){throw Error('Storage disabled');},setItem(){throw Error('Storage disabled');}};
 assert.equal(readRosterView(unavailable),'day');assert.equal(writeRosterView('week',unavailable),false);
});
test('Private account drafts and appearance: independent sessions, optimistic revision, publication and erasure',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T10:00:00Z')});
 const dir=await mkdtemp(path.join(os.tmpdir(),'swap-draft-'));
 Object.assign(process.env,{DB_PATH:path.join(dir,'test.db'),NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',SWAP_TEST_VACATION_PERIODS:'1'});
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const privacy=await import('../src/services/shift-swaps-privacy.service.js');
 const {policies,policyHash}=await import('../src/services/privacy.js');
 const users={};
 for(const label of ['A','B']){
  users[label]=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,'captain','Test')").run('SWDRAFT'+label,'Synthetic',label,'draft-'+label+'@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 }
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,p='/api/shift-swaps',cookies={};
 const call=(who,url,method='GET',body,headers={})=>fetch(base+url,{method,headers:{'Content-Type':'application/json',Cookie:cookies[who]||'',...headers},body:body===undefined?undefined:JSON.stringify(body)});
 const read=async(who,url)=>(await call(who,url)).json();
 const put=(who,revision,payload)=>call(who,p+'/draft','PUT',{revision,payload});
 const consent=(who,choice)=>call(who,p+'/consent','PUT',{choice,version:privacy.swapPolicy.version,hash:privacy.swapPolicyHash});
 const calendar=(who,choice)=>call(who,'/api/privacy','POST',{purpose:'calendar',choice,version:policies.calendar.version,policy_hash:policyHash('calendar')});
 try{
  for(const [session,account] of [['A','A'],['A2','A'],['B','B']]){
   const login=await call(session,'/api/auth/login','POST',{matricola:'SWDRAFT'+account,password:'Password!8'});
   assert.equal(login.status,200);cookies[session]=login.headers.get('set-cookie').split(';')[0];
  }
  const ui=await readFile(new URL('../public/js/shift-swaps-ui.js',import.meta.url),'utf8');
  assert.doesNotMatch(ui,/localStorage|sessionStorage|indexedDB/);
  assert.equal((await call('',p+'/draft')).status,401);
  assert.equal((await call('A',p+'/draft')).status,403);
  assert.equal((await read('A',p+'/consent')).theme,null);
  assert.equal((await call('A',p+'/appearance','PUT',{theme:'dark'})).status,200);
  assert.equal((await read('A2',p+'/consent')).theme,'dark');
  assert.equal((await read('B',p+'/consent')).theme,null);
  assert.equal((await call('A',p+'/appearance','PUT',{theme:'system'})).status,400);
  const scope=(await read('A',p+'/consent')).account_scope;
  assert.equal((await call('B',p+'/appearance','PUT',{theme:'light'},{'X-Shift-Swap-Account':scope})).status,409);
  for(const who of ['A','B'])assert.equal((await consent(who,'accept')).status,200);
  const request={offer:{kind:'work',from:'2026-12-08',code:'LAA1',note:'SECRET NOTE'},wanted:{mode:'same',note:'SECRET NOTE'},calendar:false,private_data:'SECRET NOTE'};
  assert.equal((await put('A',null,{...request,offer:{kind:'work',from:'2026-12-08',code:'invalid'}})).status,400);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_drafts').get().n,0);
  const first=await (await put('A',null,request)).json();assert.ok(first.draft.revision);
  const loaded=await read('A2',p+'/draft');assert.equal(loaded.draft.revision,first.draft.revision);
  assert.equal(loaded.draft.payload.offer.code,'LAA1');assert.doesNotMatch(JSON.stringify(loaded),/SECRET NOTE|review_token/);
  const response=await call('A',p+'/draft');assert.match(response.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await read('B',p+'/draft'),{draft:null});
  assert.equal((await read('B',p)).board.length,0);
  assert.equal((await read('B',p)).draft,null);
  assert.equal((await read('A',p)).draft.revision,first.draft.revision);
  assert.equal('payload' in (await read('A',p)).draft,false);
  assert.equal((await put('B',first.draft.revision,request)).status,409);
  assert.equal((await put('A2',null,request)).status,409);
  const second=await (await put('A2',first.draft.revision,{...request,wanted:{mode:'same',band:'morning'}})).json();
  assert.ok(second.draft.revision);assert.notEqual(second.draft.revision,first.draft.revision);
  assert.equal((await put('A',first.draft.revision,request)).status,409);
  assert.equal((await call('A',p+'/draft/discard','POST',{revision:first.draft.revision})).status,409);
  const current=(await read('A2',p+'/draft')).draft,body={...current.payload,id:randomUUID(),draft_revision:current.revision};
  const preview=await (await call('A',p+'/requests/preview','POST',body)).json();assert.ok(preview.review_token);
  assert.equal((await call('A',p+'/requests/preview','POST',{...body,draft_revision:first.draft.revision})).status,409);
  assert.equal((await call('A',p+'/requests','POST',{...body,draft_revision:first.draft.revision,review_token:preview.review_token})).status,409);
  assert.equal((await call('A',p+'/requests','POST',{...body,review_token:'stale'})).status,409);
  assert.equal((await read('A2',p+'/draft')).draft.revision,current.revision);
  assert.equal((await call('A',p+'/requests','POST',{...body,review_token:preview.review_token})).status,200);
  assert.equal((await call('A2',p+'/requests','POST',{...body,review_token:preview.review_token})).status,200);
  assert.deepEqual(await read('A2',p+'/draft'),{draft:null});
  assert.equal((await read('B',p)).board.length,1);
  const central=async who=>read(who,'/api/privacy');
  const centralChoice=async(who,purpose,choice,snapshot)=>{const s=snapshot||await central(who);return call(who,'/api/privacy','POST',{purpose,choice,version:s.policies[purpose].version,policy_hash:s.policies[purpose].hash,swap_access:s.swap_access});};
  const initial=await central('A');assert.equal(initial.state.shift_swaps.choice,'accept');assert.equal(initial.state.shift_swap_roster.available,false);assert.equal(initial.policies.shift_swaps.hash,privacy.swapPolicyHash);assert.equal(initial.policies.shift_swap_roster.hash,privacy.rosterPolicyHash);
  assert.equal((await centralChoice('A','shift_swap_roster','accept')).status,403);
  assert.equal((await centralChoice('B','shift_swaps','revoke',initial)).status,409);
  assert.equal((await centralChoice('B','shift_swaps','deny')).status,409);
  assert.equal((await centralChoice('B','shift_swaps','revoke')).status,200);assert.equal((await read('B',p+'/consent')).state.choice,'revoke');assert.equal((await call('B',p)).status,403);assert.equal((await centralChoice('B','shift_swaps','accept')).status,200);assert.equal((await read('B',p+'/consent')).state.choice,'accept');
  assert.equal(db.prepare("SELECT count(*) n FROM privacy_events WHERE purpose IN ('shift_swaps','shift_swap_roster')").get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_requests').get().n,1);
  // Calendar-linked drafts disappear on Calendar revocation; non-calendar drafts remain private.
  const beforeCalendar=(await read('A',p+'/consent')).access_revision;
  assert.equal((await calendar('A','accept')).status,200);
  const afterCalendar=(await read('A2',p+'/consent')).access_revision;
  assert.notEqual(beforeCalendar,afterCalendar);
  const staleCalendar=await call('A2',p+'/draft','GET',undefined,{'X-Shift-Swap-Account':scope,'X-Shift-Swap-Access':beforeCalendar});
  assert.equal(staleCalendar.status,409);assert.equal((await staleCalendar.json()).code,'SWAP_ACCESS_CHANGED');
  db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,'LAA1','work','06:15','12:45',390,'private calendar note')").run(users.A,'2026-12-10');
  const linked={offer:{kind:'work',from:'2026-12-10',code:'LAA1'},wanted:{mode:'same'},calendar:true};
  const ready=await central('A');assert.equal(ready.state.shift_swap_roster.available,true);assert.equal((await centralChoice('A','shift_swap_roster','accept',ready)).status,200);assert.equal((await read('A2',p+'/roster/state')).active,true);assert.equal((await centralChoice('A','shift_swap_roster','revoke',ready)).status,409);assert.equal((await centralChoice('A','shift_swap_roster','revoke')).status,200);assert.equal((await read('A2',p+'/roster/state')).active,false);assert.equal(db.prepare('SELECT count(*) n FROM personal_shifts WHERE user_id=?').get(users.A).n,1);
  const preference=(await central('A')).swap_access;assert.equal((await call('A','/api/privacy/swap-preferences','PUT',{matching:true,calendar_check:true,swap_access:preference})).status,200);assert.equal(Boolean((await read('A2',p)).preferences.matching),true);assert.equal((await central('A2')).swap_preferences.calendar_check,true);
  assert.equal((await centralChoice('A','shift_swap_roster','accept')).status,200);
  assert.equal((await put('A',null,linked)).status,200);
  assert.doesNotMatch(JSON.stringify(await read('A2',p+'/draft')),/private calendar note/);
  // Simulate unavailable calendar authorization without running the explicit revoke hook.
  db.prepare("DELETE FROM privacy_events WHERE user_id=? AND purpose='calendar'").run(users.A);
  const hidden=(await read('A2',p+'/draft')).draft;assert.equal(hidden.unavailable,true);assert.equal('payload' in hidden,false);
  assert.equal((await read('A',p)).draft.unavailable,true);
  assert.equal((await call('A2',p+'/draft/discard','POST',{revision:hidden.revision})).status,200);
  assert.equal((await calendar('A','accept')).status,200);
  assert.equal((await put('A',null,linked)).status,200);
  assert.equal((await calendar('A2','revoke')).status,200);
  assert.deepEqual(await read('A',p+'/draft'),{draft:null});
  assert.equal((await put('A',null,linked)).status,403);
  assert.equal((await put('A',null,{...request,offer:{kind:'work',from:'2026-12-11',code:'LAA1'}})).status,200);
  const exported=await read('A',p+'/export');assert.ok(exported.draft);assert.deepEqual(exported.appearance,{theme:'dark'});
  const stalePermissions=(await read('A',p+'/consent')).access_revision;
  assert.equal((await consent('A2','revoke')).status,200);
  assert.equal((await call('A',p+'/draft')).status,403);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_drafts').get().n,0);
  assert.equal((await read('A',p+'/consent')).theme,'dark');
  assert.equal((await read('A',p+'/export')).draft,null);
  assert.equal((await consent('A2','accept')).status,200);
  // A fast revoke/reaccept must never reuse the previous authorization snapshot.
  db.prepare("UPDATE shift_swap_consents SET created_at='2026-12-04 10:00:00' WHERE user_id=?").run(users.A);
  const fresh=(await read('A2',p+'/consent')).access_revision;
  assert.notEqual(stalePermissions,fresh);
  const denied=await call('A',p+'/requests','POST',{...request,id:randomUUID()},{'X-Shift-Swap-Account':scope,'X-Shift-Swap-Access':stalePermissions});
  assert.equal(denied.status,409);assert.equal((await denied.json()).code,'SWAP_ACCESS_CHANGED');
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_requests').get().n,0);
  assert.equal((await call('A2',p+'/draft','GET',undefined,{'X-Shift-Swap-Account':scope,'X-Shift-Swap-Access':fresh})).status,200);
  // Polling budget is shared between devices of one account and independent of normal API capacity.
  let allowed=0;
  while(allowed<241){
   const probe=await call(allowed%2?'A':'A2',p+'/consent');
   if(probe.status===429)break;
   assert.equal(probe.status,200);allowed++;
  }
  assert.ok(allowed>200&&allowed<240,'expected remaining consent-probe account budget');
  assert.equal((await call('A2',p+'/consent')).status,429);
  assert.equal((await call('A',p+'/consent')).status,429);
  assert.equal((await call('B',p+'/consent')).status,200);
  assert.equal((await call('A',p)).status,200);
  assert.equal((await call('A2',p+'/appearance','PUT',{theme:'light'})).status,200);

  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
