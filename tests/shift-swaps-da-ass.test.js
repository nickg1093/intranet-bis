import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import bcrypt from 'bcryptjs';

test('DA ASS: calendario, Bacheca, Prospetto, proposta diretta, R/RC, revisione e transazione',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T10:00:00Z')});
 const dir=await mkdtemp(path.join(os.tmpdir(),'da-ass-'));
 Object.assign(process.env,{DB_PATH:path.join(dir,'test.db'),NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:''});
 delete process.env.SWAP_TEST_LEGACY_API;
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const privacy=await import('../src/services/shift-swaps-privacy.service.js');
 const {policies,policyHash}=await import('../src/services/privacy.js');
 const {normalizeWanted}=await import('../src/services/shift-matching.service.js');
 const {bundleEngine,rosterChoice,syncAutoRoster}=await import('../src/services/shift-swaps.service.js');
 const {calendarCrewRows}=await import('../src/services/crew-calendar.service.js');
 const ids={},cookies={},p='/api/shift-swaps';
 const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,?,?)");
 for(const [who,role,admin] of [['A','captain','member'],['B','captain','member'],['C','sailor','admin'],['D','captain','member'],['I','inspector','member']]){
  ids[who]=Number(insert.run('BUNDLE'+who,'Test',who,who+'@example.invalid',bcrypt.hashSync('Password!8',4),role,admin,'Fixture').lastInsertRowid);
  db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(ids[who],'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
  db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(ids[who],'crew_calendar','accept',policies.crew_calendar.version,policyHash('crew_calendar'),JSON.stringify(policies.crew_calendar));
  privacy.recordSwapConsent(ids[who],'accept',privacy.swapPolicy.version,privacy.swapPolicyHash);
 }
 const shift=db.prepare('INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,?,?,?,?,?,?)');
 const add=(who,date,code,start,end,paid,note='')=>shift.run(ids[who],date,code,'work',start,end,paid,note);
 const rest=(who,date,kind)=>shift.run(ids[who],date,kind==='comp_rest'?'Riposo compensativo':'Riposo',kind,'00:00','00:00',0,'NOTA PRIVATA');
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(who,url,method='GET',body,headers={})=>{const res=await fetch(base+url,{method,headers:{'Content-Type':'application/json',Cookie:cookies[who]||'',...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:res.status,data:await res.json()};};
 const read=async(who,url)=>{const r=await call(who,url);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const mutation=async(who,url,body)=>{const c=await read(who,p+'/consent');return call(who,p+url,'POST',body,{'X-Shift-Swap-Account':c.account_scope,'X-Shift-Swap-Access':c.access_revision});};
 const check=async promise=>{const r=await promise;assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const contact=async(who,choice)=>{const s=await read(who,'/api/privacy'),policy=s.policies.shift_swap_contact;return check(call(who,'/api/privacy','POST',{purpose:'shift_swap_contact',choice,version:policy.version,policy_hash:policy.hash,swap_access:s.swap_access}));};
 const submit=async(who,body)=>{const review=await check(mutation(who,'/bundles/preview',body));const input={...body,operation_id:randomUUID(),review_token:review.review_token};return {review,input,saved:await check(mutation(who,'/bundles',input))};};
 const getRows=()=>db.prepare('SELECT user_id,shift_date,kind,code,start_time,end_time,paid_minutes,note,extras_json,series_id FROM personal_shifts WHERE user_id IN (?,?) ORDER BY user_id,shift_date').all(ids.A,ids.B);
 const action=(who,tid,revision,action)=>mutation(who,'/bundles/'+tid+'/action',{revision,action});
 try{
  for(const who of Object.keys(ids)){
   const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:'BUNDLE'+who,password:'Password!8'})});assert.equal(r.status,200);cookies[who]=r.headers.get('set-cookie').split(';')[0];
  }

  const pending={kind:'work',code:'DA ASS',start_time:null,end_time:null,paid_minutes:null};
  const real={kind:'work',code:'LAA2',start_time:'10:15',end_time:'18:10',paid_minutes:445};
  const put=async(who,date,data)=>{const r=await call(who,'/api/shifts','POST',{shift_date:date,...data});assert.equal(r.status,201,JSON.stringify(r.data));};
  const at=(who,date)=>db.prepare('SELECT * FROM personal_shifts WHERE user_id=? AND shift_date=?').get(ids[who],date);
  const assertPending=(row)=>{assert.equal(row.kind,'work');assert.equal(row.code,'DA ASS');for(const key of ['start_time','end_time','paid_minutes'])assert.equal(row[key],null);};
  await contact('A','accept');await contact('B','accept');await contact('C','accept');
  for(const date of ['2026-12-08','2026-12-12','2026-12-16','2026-12-20','2026-12-24'])await put('A',date,pending);
  for(const date of ['2026-12-08','2026-12-12','2026-12-16','2026-12-24','2026-12-22'])await put('B',date,real);
  rest('A','2026-12-22','comp_rest');rest('B','2026-12-20','rest');
  assertPending(at('A','2026-12-08'));
  assert.equal((await call('A','/api/shifts','POST',{shift_date:'2026-12-28',...pending,code:'LAA1'})).status,400);
  const month=await read('A','/api/shifts?from=2026-12-01&to=2026-12-31&detail=1');
  assert.equal(month.totals.unassigned_days,5);assert.equal(month.totals.paid_total,0);
  const {normalizeOffer,wantedMatches}=await import('../src/services/shift-matching.service.js');
  const offer=normalizeOffer({kind:'work',from:'2026-12-08',code:'DA ASS'});
  assertPending(offer);
  const ordinary=normalizeOffer({kind:'work',from:'2026-12-08',code:'LAA2'});
  assert.equal(wantedMatches(ordinary,{mode:'same',start:'06:00'},offer),false);
  assert.equal(wantedMatches(ordinary,{mode:'same'},offer),true);
  const {formatOfferAnnouncement}=await import('../public/js/shift-swap-mail.js');
  assert.match(formatOfferAnnouncement(offer,{mode:'same'},'https://example.invalid'),/DA ASS \(orario da assegnare\)/);
  assert.ok(!(await read('A',p+'/bundles/peers')).some(x=>x.key===bundleEngine.contactKey(ids.C)));
  for(const who of ['A','B'])rosterChoice(ids[who],{choice:'accept',version:privacy.rosterPolicy.version,hash:privacy.rosterPolicyHash});
  const peer=bundleEngine.contactKey(ids.B),keyA=bundleEngine.contactKey(ids.A);
  const finish=async(sender,receiver,tid,revision)=>{await check(action(receiver,tid,revision,'accept'));const mail=await read(sender,p+'/bundles/'+tid+'/mail');assert.match(mail.body,/DA ASS \(orario da assegnare\)/);assert.doesNotMatch(mail.body,/null|conferma/);const review=await check(mutation(sender,'/bundles/'+tid+'/calendar-preview',{revision}));assert.equal((await check(mutation(sender,'/bundles/'+tid+'/calendar',{revision,token:review.token,email_confirmed:true}))).status,'completed');};
  const same=date=>({own_date:date,other_date:date});
  const direct=await submit('A',{id:randomUUID(),peer,exchanges:[same('2026-12-08'),{own_date:'2026-12-20',other_date:'2026-12-22'}]});
  await finish('A','B',direct.saved.id,1);
  assertPending(at('B','2026-12-08'));assert.equal(at('A','2026-12-08').code,'LAA2');
  assert.equal(at('A','2026-12-20').kind,'comp_rest');assert.equal(at('B','2026-12-22').kind,'rest');assertPending(at('B','2026-12-20'));
  const boardId=randomUUID(),draft={id:boardId,offer:{kind:'work',from:'2026-12-12',code:'DA ASS'},wanted:{mode:'same'},calendar:true};
  const preview=await check(mutation('A','/requests/preview',draft));await check(mutation('A','/requests',{...draft,review_token:preview.review_token}));
  const board=await submit('B',{id:randomUUID(),offer_id:boardId,peer:keyA,exchanges:[same('2026-12-12')]});
  await finish('A','A',board.saved.id,1);
  assertPending(at('B','2026-12-12'));
  syncAutoRoster(ids.A);
  const share=db.prepare('SELECT id FROM shift_swap_roster WHERE user_id=? AND shift_date=?').get(ids.A,'2026-12-16');
  const roster=await submit('B',{id:randomUUID(),peer:keyA,share_id:share.id,exchanges:[same('2026-12-16')]});
  await finish('B','A',roster.saved.id,1);assertPending(at('B','2026-12-16'));
  const stale=await submit('A',{id:randomUUID(),peer,exchanges:[same('2026-12-24')]});await check(action('B',stale.saved.id,1,'accept'));
  const final=await check(mutation('A','/bundles/'+stale.saved.id+'/calendar-preview',{revision:1}));
  const old=at('A','2026-12-24');
  const updated=await call('A','/api/shifts/'+old.id,'PUT',{...real,code:'LAA1',shift_date:old.shift_date,scope:'single'});assert.equal(updated.status,200,JSON.stringify(updated.data));
  assert.equal(at('A','2026-12-24').id,old.id);
  const snapshot=getRows();assert.equal((await mutation('A','/bundles/'+stale.saved.id+'/calendar',{revision:1,token:final.token,email_confirmed:true})).status,409);assert.deepEqual(getRows(),snapshot);
  assert.equal((await read('A',p+'/bundles/'+stale.saved.id)).assignment_changed,true);
  await check(action('A',stale.saved.id,1,'cancel'));
  console.log('DA_ASS_SERVER_OK');
 }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
