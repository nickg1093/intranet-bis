import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import bcrypt from 'bcryptjs';

test('Unico cambio: multi-scambio, revisioni, privacy, autorizzazione e aggiornamento atomico dei due calendari',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T10:00:00Z')});
 const dir=await mkdtemp(path.join(os.tmpdir(),'bundle-swaps-'));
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
 add('A','2026-12-08','LAA1','06:15','12:45',390,'NOTA PRIVATA A');
 add('A','2026-12-11','LAA2','10:15','18:10',445);
 add('A','2026-12-20','LAA1','06:15','12:45',390);
 rest('A','2026-12-22','comp_rest');
 add('B','2026-12-08','LAA2','10:15','18:10',445,'NOTA PRIVATA B');
 add('B','2026-12-11','LAA1','06:00','12:30',390);
 rest('B','2026-12-20','rest');
 add('B','2026-12-22','LAA2','10:15','18:10',445);
 add('B','2026-12-25','CODICE PERSONALE SEGRETO','10:00','16:00',360,'NOTA PRIVATA');
 add('C','2026-12-08','LAA2','10:15','18:10',445);
 add('D','2026-12-08','LAA2','10:15','18:10',445);
 // An independent public offer after the existing multi-calendar transaction.
 add('A','2026-12-28','LAA1','06:15','12:45',390);
 add('B','2026-12-28','LAA2','10:15','18:10',445);
 add('D','2026-12-28','LAA2','10:15','18:10',445);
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
  assert.equal((await call('',p+'/bundles')).status,401);
  assert.equal((await call('I',p+'/bundles')).status,403);
  assert.equal((await call('A',p+'/direct','POST',{})).status,410);
  assert.equal((await call('A',p+'/bundles/preview','POST',{})).status,409);
  assert.deepEqual(await read('A',p+'/bundles/peers'),[]);
  await contact('B','accept');await contact('C','accept');await contact('A','accept');
  const peers=await read('A',p+'/bundles/peers');assert.equal(peers.length,1);const peer=peers[0];assert.equal(peer.name,'Test B');assert.doesNotMatch(JSON.stringify(peers),/@example|matricola|user_id/);
  assert.deepEqual(await read('A',p+'/bundles/peer/'+peer.key),[]);
  assert.equal((await call('C',p+'/bundles/peer/'+peer.key)).status,404);
  assert.equal((await call('A',p+'/bundles/peer/'+bundleEngine.contactKey(ids.D))).status,404);
  const own=await read('A',p+'/bundles/calendar');assert.ok(own.some(x=>x.kind==='comp_rest'));assert.doesNotMatch(JSON.stringify(own),/NOTA PRIVATA|extras_json|series_id/);
  const offer=own.find(x=>x.from==='2026-12-08');assert.equal(normalizeWanted({target_date:'2026-12-08'},offer).mode,'same');assert.equal(normalizeWanted({target_date:'2026-12-22'},offer).mode,'rest');
  assert.deepEqual(calendarCrewRows('2026-12-08').filter(r=>r.code==='LAA1').map(r=>r.user_id),[ids.A]);
  const tid=randomUUID(),before=getRows(),input={id:tid,peer:peer.key,exchanges:[{own_date:'2026-12-08',other_date:'2026-12-08'},{own_date:'2026-12-11',other_date:'2026-12-11'},{own_date:'2026-12-20',other_date:'2026-12-22'}]};
  const bad={...input,exchanges:[input.exchanges[0],input.exchanges[0]]};assert.equal((await mutation('A','/bundles/preview',bad)).status,400);
  const first=await submit('A',input);assert.equal(first.saved.revision,1);assert.equal(first.saved.complete,false);assert.equal(first.saved.bucket,'active');
  assert.equal(first.review.exchanges[0].other,null);assert.doesNotMatch(JSON.stringify(first.review),/NOTA PRIVATA|SEGRETO|@example|source_json|stamp/);
  assert.equal((await check(mutation('A','/bundles',first.input))).id,tid);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_thread_revisions WHERE thread_id=?').get(tid).n,1);
  assert.equal((await call('D',p+'/bundles/'+tid)).status,404);
  assert.equal((await action('B',tid,1,'accept')).status,409);
  const incoming=await read('B',p+'/bundles/'+tid);assert.equal(incoming.bucket,'todo');assert.equal(incoming.mine_author,false);
  const second=await submit('B',{id:tid,thread_id:tid,revision:1,peer:incoming.peer.key,exchanges:incoming.exchanges.map(x=>({own_date:x.own_date,other_date:x.other_date}))});
  assert.equal(second.saved.revision,2);assert.equal(second.saved.complete,true);assert.ok(second.review.comparison.impact);assert.equal(second.saved.bucket,'active');assert.doesNotMatch(JSON.stringify(second.saved),/NOTA PRIVATA|SEGRETO|@example|stamp/);
  assert.equal((await action('A',tid,1,'accept')).status,409);assert.equal((await action('B',tid,2,'accept')).status,409);
  const practices=await read('A',p+'/practices?bucket=todo');assert.ok(practices.items.some(x=>x.bundle?.id===tid));
  const notifications=await read('A','/api/notifications');assert.ok(notifications.items.some(x=>x.target.id===tid&&x.title==='Controproposta ricevuta'));
  const accepted=await check(action('A',tid,2,'accept'));assert.equal(accepted.status,'agreed');assert.deepEqual(getRows(),before);
  assert.equal(accepted.sender_name,'Test A');
  const draft=await read('A',p+'/bundles/'+tid+'/mail');
  assert.equal(draft.to,'cambioturno@alilaguna.it');assert.equal(draft.cc,'');assert.equal(draft.subject,'Richiesta cambi turno | 3 cambi');
  assert.match(draft.body,/si richiedono i seguenti cambi turno con il collega Test B\./);
  assert.match(draft.body,/20\/12\/2026\r\nTest A: da LAA1 \(06:15–12:45\) a RC\r\nTest B: da R a LAA1/);
  assert.doesNotMatch(draft.body,/scambi|conferma|autorizzazione|NOTA PRIVATA|@example|in copia|del giorno successivo/);
  assert.equal((await call('B',p+'/bundles/'+tid+'/mail')).status,403);
  await check(action('B',tid,2,'cc_allow'));
  const withCC=await read('A',p+'/bundles/'+tid+'/mail');assert.equal(withCC.cc,'B@example.invalid');assert.match(withCC.body,/Test B, in copia\./);
  assert.deepEqual(getRows(),before);
  for(const old of ['mail_sent','company_yes','company_no'])assert.equal((await action('A',tid,2,old)).status,410);
  const optsA={'2026-12-08':{extras_auto:false,extras:{meal:0}}};
  const pa=await check(mutation('A','/bundles/'+tid+'/calendar-preview',{revision:2,options:optsA}));
  const request={revision:2,token:pa.token,options:optsA,email_confirmed:true};
  assert.equal(pa.days.length,4);assert.deepEqual(pa.days.map(d=>d.date),['2026-12-08','2026-12-11','2026-12-20','2026-12-22']);assert.doesNotMatch(JSON.stringify(pa.days),/NOTA PRIVATA|extras|@example/);
  assert.deepEqual(getRows(),before);
  assert.equal((await mutation('B','/bundles/'+tid+'/calendar-preview',{revision:2})).status,403);
  assert.equal((await mutation('B','/bundles/'+tid+'/calendar',request)).status,403);
  assert.equal((await mutation('A','/bundles/'+tid+'/calendar',{...request,email_confirmed:false})).status,400);
  assert.equal((await mutation('A','/bundles/'+tid+'/calendar',{...request,revision:1})).status,409);
  db.prepare("UPDATE personal_shifts SET paid_minutes=444 WHERE user_id=? AND shift_date='2026-12-08'").run(ids.B);
  const changedRows=getRows();assert.equal((await mutation('A','/bundles/'+tid+'/calendar',request)).status,409);assert.deepEqual(getRows(),changedRows);
  db.prepare("UPDATE personal_shifts SET paid_minutes=445 WHERE user_id=? AND shift_date='2026-12-08'").run(ids.B);
  assert.deepEqual(getRows(),before);
  // A pre-upgrade mail declaration and a private option saved by the peer.
  db.prepare("UPDATE shift_swap_threads SET status='approved',mail_sent=1,outcome_a='yes',outcome_b='yes',confirm_b=? WHERE id=?").run(JSON.stringify({token:'legacy',options:{'2026-12-08':{extras_auto:false,extras:{meal:1}}}}),tid);
  const old=await read('A',p+'/bundles/'+tid);assert.equal(old.mail_sent,true);assert.equal(old.status,'approved');assert.equal(old.bucket,'todo');
  assert.equal((await read('A',p+'/bundles/'+tid+'/mail')).cc,'B@example.invalid');assert.deepEqual(getRows(),before);
  const legacyPreview=await check(mutation('A','/bundles/'+tid+'/calendar-preview',{revision:2,options:optsA}));
  assert.deepEqual(legacyPreview.options,optsA);
  const finalRequest={...request,token:legacyPreview.token};
  db.exec('CREATE TRIGGER bundle_test_failure BEFORE UPDATE ON personal_shifts WHEN OLD.user_id='+ids.B+" AND OLD.shift_date='2026-12-11' BEGIN SELECT RAISE(ABORT,'fixture atomic failure'); END");
  assert.notEqual((await mutation('A','/bundles/'+tid+'/calendar',finalRequest)).status,200);
  assert.deepEqual(getRows(),before,'Failure on the second calendar must roll back every row');
  assert.equal((await read('A',p+'/bundles/'+tid)).status,'approved');
  db.exec('DROP TRIGGER bundle_test_failure');
  const done=await check(mutation('A','/bundles/'+tid+'/calendar',finalRequest));assert.equal(done.status,'completed');assert.equal(done.bucket,'closed');
  assert.equal((await read('B',p+'/bundles/'+tid)).status,'completed');
  const once=getRows();assert.equal((await check(mutation('A','/bundles/'+tid+'/calendar',finalRequest))).status,'completed');assert.deepEqual(getRows(),once);
  assert.equal(db.prepare("SELECT count(*) n FROM shift_swap_thread_events WHERE thread_id=? AND event_type='calendar_applied'").get(tid).n,1);
  assert.equal((await read('B','/api/notifications')).items.filter(x=>x.target.id===tid&&x.title==='Calendari aggiornati').length,1);
  const after=getRows(),at=(who,date)=>after.find(x=>x.user_id===ids[who]&&x.shift_date===date);
  assert.equal(at('A','2026-12-08').code,'LAA2');assert.equal(at('A','2026-12-08').paid_minutes,445);assert.equal(at('A','2026-12-08').note,'NOTA PRIVATA A');assert.equal(JSON.parse(at('A','2026-12-08').extras_json).meal,0);
  assert.deepEqual(calendarCrewRows('2026-12-08').filter(r=>r.code==='LAA1').map(r=>r.user_id),[ids.B]);
  assert.equal(at('B','2026-12-08').code,'LAA1');assert.equal(at('B','2026-12-08').note,'NOTA PRIVATA B');assert.equal(JSON.parse(at('B','2026-12-08').extras_json).meal,1);assert.equal(at('A','2026-12-20').kind,'comp_rest');assert.equal(at('B','2026-12-22').kind,'rest');
  assert.equal(at('A','2026-12-22').code,'LAA2');assert.equal(at('B','2026-12-20').code,'LAA1');assert.equal(at('B','2026-12-25').code,'CODICE PERSONALE SEGRETO');
  for(const who of ['A','B']){
   const month=await read(who,'/api/shifts?from=2026-12-01&to=2026-12-31&detail=1'),annual=await read(who,'/api/shifts/annual?year=2026');assert.deepEqual(annual.months.find(x=>x.date==='2026-12-01').totals,month.totals);
  }
  const exportA=await read('A',p+'/export');assert.equal(exportA.trattative[0].revisions.length,2);assert.doesNotMatch(JSON.stringify(exportA.trattative),/NOTA PRIVATA B|SEGRETO|@example|stamp/);
  // Board replies remain separate negotiations inside a single owner practice.
  const offerId=randomUUID(),publicDraft={id:offerId,offer:{kind:'work',from:'2026-12-28',code:'LAA1'},wanted:{mode:'same'},calendar:true};
  const publicPreview=await check(mutation('A','/requests/preview',publicDraft));
  await check(mutation('A','/requests',{...publicDraft,review_token:publicPreview.review_token}));
  const replies=[];
  for(const who of ['B','D']){
   const reply=await submit(who,{id:randomUUID(),offer_id:offerId,peer:bundleEngine.contactKey(ids.A),exchanges:[{own_date:'2026-12-28',other_date:'2026-12-28'}]});
   assert.equal(reply.saved.offer_id,offerId);assert.equal(reply.saved.origin,'board');assert.equal(reply.saved.sender,false);assert.equal(reply.saved.complete,true);
   replies.push(reply.saved.id);
   const privateList=await read(who,p+'/practices?bucket=active');
   assert.ok(privateList.items.some(x=>x.bundle?.id===reply.saved.id),'Responder sees own practice');
   assert.ok(!privateList.items.some(x=>x.request?.id===offerId),'Responder must not see the owner grouping');
  }
  const grouped=await read('A',p+'/practices?bucket=todo&date=2026-12-28');
  assert.equal(grouped.items.length,1);const group=grouped.items[0];
  assert.equal(group.id,offerId);assert.equal(group.request.id,offerId);
  assert.deepEqual(group.bundles.map(x=>x.id).sort(),[...replies].sort());
  assert.equal(new Set(group.bundles.map(x=>x.peer.key)).size,2);
  assert.ok(group.bundles.every(x=>x.sender&&x.bucket==='todo'&&x.offer_id===offerId));
  for(const replyId of replies){
   const focused=await read('A',p+'/practices?focus='+replyId);
   assert.equal(focused.bucket,'todo');assert.ok(focused.items.some(x=>x.id===offerId&&x.bundles.some(b=>b.id===replyId)));
  }
  const agreedBoard=await check(action('A',replies[1],1,'accept'));
  assert.equal(agreedBoard.status,'agreed');assert.equal(agreedBoard.sender_name,'Test A');const boardMail=await read('A',p+'/bundles/'+replies[1]+'/mail');assert.equal(boardMail.subject,'Richiesta cambio turno | 28/12/2026');assert.match(boardMail.body,/si richiede il cambio turno con il collega Test D\./);
  assert.equal((await read('B',p+'/bundles/'+replies[0])).status,'cancelled');
  const afterBoard=await read('A',p+'/practices?focus='+replies[1]);
  assert.ok(afterBoard.items.some(x=>x.id===offerId&&x.bundles.some(b=>b.id===replies[1])),'The original offer remains visible after acceptance');
  assert.deepEqual(getRows(),after,'Accepting a board negotiation must not change calendars');
  console.log('BOARD_GROUP_OK: two colleagues, one owner group, focus, separate replies and cancellation on acceptance');
  await contact('B','revoke');assert.equal((await read('A',p+'/bundles/peers')).length,0);assert.equal((await read('A',p+'/bundles/'+tid)).status,'completed');
  // A roster-visible colleague can be selected without a direct-directory opt-in.
  rosterChoice(ids.B,{choice:'accept',version:privacy.rosterPolicy.version,hash:privacy.rosterPolicyHash});
  const shared=await read('A',p+'/bundles/peer/'+peer.key);assert.ok(shared.some(x=>x.from==='2026-12-25'&&x.code==='FUORI CATALOGO'));assert.doesNotMatch(JSON.stringify(shared),/CODICE PERSONALE|NOTA PRIVATA/);
  const revoke=await read('B','/api/privacy'),policy=revoke.policies.shift_swaps;
  await check(call('B','/api/privacy','POST',{purpose:'shift_swaps',choice:'revoke',version:policy.version,policy_hash:policy.hash,swap_access:revoke.swap_access}));
  assert.equal((await call('A',p+'/bundles/'+tid)).status,404);assert.deepEqual(getRows(),after);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_thread_revisions WHERE thread_id=?').get(tid).n,0);
  // Existing open offer, sender assignment, and one final confirmation.
  assert.equal((await call('D',p+'/requests/'+offerId)).status,404);
  const oldBoard=replies[1];
  db.prepare("UPDATE shift_swap_threads SET mail_sent=1 WHERE id=?").run(oldBoard);
  const oldBoardView=await read('A',p+'/bundles/'+oldBoard);assert.equal(oldBoardView.mail_sent,true);assert.equal(oldBoardView.status,'agreed');
  const boardFinal=await check(mutation('A','/bundles/'+oldBoard+'/calendar-preview',{revision:1}));
  assert.equal((await check(mutation('A','/bundles/'+oldBoard+'/calendar',{revision:1,token:boardFinal.token,email_confirmed:true}))).status,'completed');
  assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-28'").get(ids.A).code,'LAA2');
  // Two dates count as ONE change, preserving each person's own R or RC.
  add('A','2027-01-08','LAA3','18:00','00:20',380);rest('A','2027-01-10','comp_rest');
  rest('D','2027-01-08','rest');add('D','2027-01-10','LAA1','06:15','12:45',390);
  await contact('D','accept');rosterChoice(ids.D,{choice:'accept',version:privacy.rosterPolicy.version,hash:privacy.rosterPolicyHash});
  const dayPair=await submit('A',{id:randomUUID(),peer:bundleEngine.contactKey(ids.D),exchanges:[{own_date:'2027-01-08',other_date:'2027-01-10'}]});
  assert.equal(dayPair.saved.complete,true);
  await check(action('D',dayPair.saved.id,1,'accept'));
  await check(action('D',dayPair.saved.id,1,'cc_allow'));
  const twoMail=await read('A',p+'/bundles/'+dayPair.saved.id+'/mail');
  assert.equal(twoMail.subject,'Richiesta cambio turno | 08 e 10/01/2027');
  assert.equal(twoMail.body,['Buongiorno,','','si richiede il cambio turno con il collega Test D, in copia.','','08/01/2027','Test A: da LAA3 (18:00–00:20) a RC','Test D: da R a LAA3 (18:00–00:20)','','10/01/2027','Test A: da RC a LAA1 (06:15–12:45)','Test D: da LAA1 (06:15–12:45) a R','','Grazie,','Test A'].join('\r\n'));
  const finalPair=await check(mutation('A','/bundles/'+dayPair.saved.id+'/calendar-preview',{revision:1}));
  assert.equal((await check(mutation('A','/bundles/'+dayPair.saved.id+'/calendar',{revision:1,token:finalPair.token,email_confirmed:true}))).status,'completed');
  console.log('SINGLE_TWO_DATES_MAIL_OK '+JSON.stringify(twoMail));
  // Reverse entry order and maximum length: twenty actual dates, separated by rest days.
  const dates=Array.from({length:20},(_,i)=>new Date(Date.UTC(2027,1,1+i*3)).toISOString().slice(0,10));
  for(const date of dates){add('A',date,'LAA1','06:15','12:45',390);add('D',date,'LAA2','10:15','18:10',445);}
  rosterChoice(ids.D,{choice:'accept',version:privacy.rosterPolicy.version,hash:privacy.rosterPolicyHash});
  syncAutoRoster(ids.D);
  const share=db.prepare("SELECT id FROM shift_swap_roster WHERE user_id=? AND shift_date=?").get(ids.D,dates[0]);
  const long=await submit('A',{id:randomUUID(),peer:bundleEngine.contactKey(ids.D),share_id:share.id,exchanges:dates.slice().reverse().map(date=>({own_date:date,other_date:date}))});
  assert.equal(long.saved.complete,true);assert.equal(long.saved.origin,'roster');
  await check(action('D',long.saved.id,1,'accept'));
  const longMail=await read('A',p+'/bundles/'+long.saved.id+'/mail');assert.equal(longMail.subject,'Richiesta cambi turno | 20 cambi');
  assert.deepEqual(longMail.body.split('\r\n').filter(l=>/^\d\d\/\d\d\/\d{4}$/.test(l)),dates.map(d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4)));
  const {buildMailDraftLink}=await import('../public/js/shift-swap-mail.js');
  assert.equal(new URL(buildMailDraftLink(longMail)).searchParams.get('body'),longMail.body);
  const longPreview=await check(mutation('A','/bundles/'+long.saved.id+'/calendar-preview',{revision:1}));
  assert.equal(longPreview.days.length,20);
  assert.equal((await check(mutation('A','/bundles/'+long.saved.id+'/calendar',{revision:1,token:longPreview.token,email_confirmed:true}))).status,'completed');
  console.log('MAX_PACKAGE_MAIL_OK '+JSON.stringify({count:20,mailtoLength:buildMailDraftLink(longMail).length}));
  console.log('BUNDLE_ATOMIC_OK: multi-date, compensation retained, stale revision, incomplete private proposal, ACL, authorized atomic rollback, calendar totals and erasure');
 }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
