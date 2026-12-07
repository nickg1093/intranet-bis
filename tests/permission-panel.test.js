import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {authorization} from '../src/services/authorization-runtime.js';
import {RULES} from '../src/services/authorization-catalog.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';
import {makeDocumentFixture,PNG} from '../scripts/document-store-fixture.mjs';
import {setDocumentStoreForTest} from '../src/services/documents-store.js';
import {recordSwapConsent,swapPolicy,swapPolicyHash,recordContactConsent,contactPolicy,contactPolicyHash} from '../src/services/shift-swaps-privacy.service.js';
import {bundleEngine} from '../src/services/shift-swaps.service.js';
test('Eccezioni individuali v137: sei regole, default, API reali, pubblico, Cambi e reset',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T10:00:00Z')});
 const store=makeDocumentFixture().store;setDocumentStoreForTest(store);
 const ins=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,role,professional_role,verified,approved_at) VALUES(?,'Utente','Prova',?,?,?,? ,1,CURRENT_TIMESTAMP)");
 const add=(m,r,q)=>Number(ins.run(m,m+'@example.invalid',bcrypt.hashSync('PanelTest!8',4),r,q).lastInsertRowid);
 const admin=add('PADMIN','admin','captain'),member=add('PMEMBER','member','sailor'),inspector=add('PINSPECT','member','inspector'),captain=add('PCAPTAIN','member','captain'),sailorAdmin=add('PSADMIN','admin','sailor'),inspectorAdmin=add('PIADMIN','admin','inspector');
 grantFixturePrivacy(db);
 for(const id of [admin,member,captain,sailorAdmin]){
  recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);
  recordContactConsent(id,'accept',contactPolicy.version,contactPolicyHash);
 }
 const boat=Number(db.prepare("INSERT INTO boats(nome,portata_passeggeri) VALUES('QA permessi barca',50)").run().lastInsertRowid);
 const legacy=Number(db.prepare('INSERT INTO boat_chat_messages(boat_id,user_id,body) VALUES(?,?,?)').run(boat,captain,'MESSAGGIO C/I NON CONDIVISO').lastInsertRowid);
 await store.upload(0,{title:'Bozza QA non pubblicata',visible:false},PNG);
 await store.upload(1,{title:'Documento pubblico QA',visible:true},PNG);
 const hidden=(await store.list(true)).items.find(x=>!x.visible).id;
 const published=(await store.list(true)).items.find(x=>x.visible).id;
 const srv=createServer(app);await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
 try{
  const login=async matricola=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola,password:'PanelTest!8'})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
  const [a,m,i,c,sa,ia]=await Promise.all(['PADMIN','PMEMBER','PINSPECT','PCAPTAIN','PSADMIN','PIADMIN'].map(login));
  const root='/api/admin/permissions',path=id=>root+'?targetType=exception&targetKey='+id;
  const call=(cookie,path,body,method=body===undefined?'GET':'POST',headers={})=>fetch(base+path,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const read=async(cookie,path)=>{const r=await call(cookie,path);assert.equal(r.status,200,path);return r.json();};
  const change=(id,key,mode,extra={})=>({targetType:'exception',targetKey:id,capability:key,scope:'*',mode,revision:authorization.revision(),...extra});
  const rule=async(id,key,mode)=>{const r=await call(a,root,change(id,key,mode));assert.equal(r.status,200,key+': '+await r.text());};
  assert.equal((await call(m,path(member))).status,403);
  for(const [id,expected] of [[member,[false,false,false,false,false,true]],[admin,[true,true,true,true,true,true]],[inspector,[false,false,false,true,false,false]],[captain,[false,false,false,true,false,true]],[sailorAdmin,[true,true,true,false,false,true]],[inspectorAdmin,[true,true,true,true,true,false]]]){
   const initial=await read(a,path(id));
   assert.deepEqual(initial.entries.map(x=>x.id),RULES.map(x=>x.id));assert.equal(initial.entries.length,6);
   assert.deepEqual(initial.entries.map(x=>x.decision.requested),expected);
   assert.ok(initial.entries.every(x=>x.mode==='inherit'));
  }
  for(const key of ['calendar.history','swaps.edit_offer','swaps.board_extended','assignments.change','documents.read','admin.accounts','weather.read'])assert.equal((await call(a,root,change(member,key,'allow'))).status,400,key);
  assert.equal((await call(a,root,change(member,'assignments.operations','allow',{targetType:'default'}))).status,400);
  assert.equal((await call(a,root,change(member,'assignments.operations','allow',{scope:'1'}))).status,400);
  assert.equal((await call(a,root,change(admin,'assignments.operations','allow'))).status,403);
  for(const r of RULES){
   const id=r.id==='catalog.contribute'?inspector:r.id==='discussion.management'?captain:member;
   const payload=change(id,r.id,'allow');
   const pre=await (await call(a,root+'/preview',payload)).json();assert.equal(pre.before.effective,false,r.id);assert.equal(pre.after.effective,true,r.id);
   assert.equal((await call(a,root,payload)).status,200,r.id);
   assert.equal((await call(a,root,payload)).status,409);
   assert.equal(authorization.decide(id,r.id).effective,true,r.id);
   await rule(id,r.id,'deny');assert.equal(authorization.decide(id,r.id).effective,false,r.id);
   await rule(id,r.id,'inherit');assert.equal(authorization.decide(id,r.id).requested,false,r.id);
  }
  // Existing assignment role gate: one grant for all operational actions,
  // but no access to the independently restricted history.
  const day='2026-11-24',machine='/api/machine-boats';
  await rule(member,'assignments.operations','allow');
  const assignment=await read(m,machine+'?date='+day);
  for(const key of ['assign','change','correct','remove','copy','confirm'])assert.equal(assignment.permissions[key],true,key);
  assert.equal(assignment.permissions.history,false);
  assert.equal((await call(m,machine+'/changes?date='+day)).status,403);
  await rule(member,'assignments.audit','allow');assert.equal((await call(m,machine+'/changes?date='+day)).status,200);
  await rule(member,'assignments.operations','deny');assert.equal((await call(m,machine+'/copy-previous?date='+day)).status,403);
  assert.equal((await call(m,machine+'/changes?date='+day)).status,200);
  await rule(member,'assignments.audit','deny');assert.equal((await call(m,machine+'/changes?date='+day)).status,403);
  // Documents: grant permits managing a draft and making a real write; revoke
  // removes drafts and write access without changing public consultation.
  assert.equal((await call(m,'/api/documents/'+hidden+'/file')).status,404);
  await rule(member,'documents.manage','allow');
  assert.equal((await read(m,'/api/documents/access')).management_available,true);
  assert.equal((await call(m,'/documenti?gestione=1')).status,302);
  assert.equal((await call(m,'/api/documents/'+hidden+'/file')).status,200);
  const meta={'X-Documents-Revision':'2','X-Documents-Account':String(member)};
  assert.equal((await call(m,'/api/documents/'+hidden,{title:'Bozza modificata QA'},'PATCH',meta)).status,200);
  await rule(member,'documents.manage','deny');
  assert.equal((await read(m,'/api/documents/access')).management_available,false);
  assert.equal((await call(m,'/api/documents/'+hidden+'/file')).status,404);
  assert.equal((await call(m,'/api/documents/'+hidden,{title:'Non ammesso'},'PATCH',{'X-Documents-Revision':'3','X-Documents-Account':String(member)})).status,403);
  assert.equal((await call(m,'/api/documents/'+published+'/file')).status,200);
  // Discussion: audience is independent from permission. A sailor granted
  // access does not acquire the old C/I messages or their badge counts.
  await rule(member,'discussion.access','allow');
  const messages=await read(m,'/api/chat/messages?boat_id='+boat);
  assert.ok(!messages.items.some(x=>x.id===legacy));
  assert.equal((await read(m,'/api/chat/summary')).total,0);
  assert.ok(!(await read(m,'/api/notifications')).items.some(x=>x.category==='discussion'));
  const post=await call(m,'/api/chat/messages',{boat_id:boat,body:'MESSAGGIO QA PER IL PUBBLICO CONSENTITO'});assert.equal(post.status,201);
  const made=(await post.json()).id;
  assert.ok((await read(c,'/api/chat/messages?boat_id='+boat)).items.some(x=>x.id===made));
  assert.equal((await call(c,'/api/chat/messages/'+made,undefined,'DELETE')).status,403);
  await rule(captain,'discussion.management','allow');
  assert.equal((await call(c,'/api/chat/messages/'+made,undefined,'DELETE')).status,200);
  await rule(captain,'discussion.management','deny');
  assert.equal((await call(c,'/api/chat/messages/'+legacy,undefined,'DELETE')).status,403);
  assert.equal((await call(c,'/api/chat/watermark/verify',{token:'fake'})).status,403);
  await rule(member,'discussion.access','deny');
  assert.equal((await call(m,'/api/chat/messages?boat_id='+boat)).status,403);
  assert.ok(!(await read(m,'/api/notifications')).items.some(x=>x.category==='discussion'));
  // Existing contribution restriction: grant inspector only this action.
  const contribution={codice:'QAPERM138',linea:'QA',inizio:'06:00',fine:'12:00',ore_retribuite:'06:00'};
  await rule(inspector,'catalog.contribute','allow');
  assert.equal((await read(i,'/api/auth/me')).catalog_report,true);
  assert.equal((await call(i,'/api/shifts/catalog/reports',contribution)).status,200);
  await rule(inspector,'catalog.contribute','deny');
  assert.equal((await call(i,'/api/shifts/catalog/reports',contribution)).status,403);
  assert.equal((await call(m,'/api/shifts?from=2026-11-24&to=2026-11-25')).status,200);
  assert.equal((await call(m,'/api/favorites')).status,200);
  // Even all individual permissions together cannot change the immutable
  // cross-qualification constraints of board, roster, direct/bundle flows.
  for(const r of RULES)await rule(member,r.id,'allow');
  const p='/api/shift-swaps',rid=randomUUID();
  assert.equal((await call(c,p+'/requests',{id:rid,offer:{kind:'work',from:'2026-12-14',code:'LAA1'},wanted:{mode:'same'}})).status,200);
  assert.ok(!(await read(m,p)).board.some(x=>x.id===rid));
  assert.equal((await call(m,p+'/requests/'+rid)).status,404);
  assert.ok(!(await read(m,p+'/bundles/peers')).some(x=>x.key===bundleEngine.contactKey(captain)));
  const stamp=await read(m,p+'/consent'),headers={'X-Shift-Swap-Account':stamp.account_scope,'X-Shift-Swap-Access':stamp.access_revision};
  assert.equal((await call(m,p+'/bundles/peer/'+bundleEngine.contactKey(captain))).status,404);
  const tid=randomUUID(),proposal={id:tid,peer:bundleEngine.contactKey(captain),exchanges:[{own_date:'2026-12-14',other_date:'2026-12-14'}]};
  assert.equal((await call(m,p+'/bundles/preview',proposal,'POST',headers)).status,404);
  assert.notEqual((await call(m,p+'/bundles',{...proposal,operation_id:randomUUID(),review_token:'fake'},'POST',headers)).status,200);
  // A persisted invalid cross-qualification practice must also be inaccessible
  // to a participant, not just to someone who guesses a nonexistent ID.
  db.prepare("INSERT INTO shift_swap_threads(id,a_id,b_id,origin,revision,author_id,sender_id,status,exchanges_json) VALUES(?,?,?,'direct',1,?,?,'pending','[]')").run(tid,member,captain,captain,member);
  const shiftsBefore=db.prepare('SELECT * FROM personal_shifts ORDER BY id').all();
  assert.equal((await call(m,p+'/bundles/'+tid)).status,404);
  for(const suffix of ['/action','/calendar-preview','/calendar'])assert.equal((await call(m,p+'/bundles/'+tid+suffix,{revision:1,action:'accept'},'POST',headers)).status,404);
  assert.deepEqual(db.prepare('SELECT * FROM personal_shifts ORDER BY id').all(),shiftsBefore);
  assert.equal(db.prepare('SELECT status FROM shift_swap_threads WHERE id=?').get(tid).status,'pending');
  assert.equal((await call(m,p+'/bundles/'+tid+'/mail')).status,404);
  assert.equal((await read(i,p+'/consent')).eligible,false);
  const hist=await read(a,root+'/history?targetKey='+member);assert.ok(hist.items.length);assert.ok(hist.items.every(e=>e.target_key===String(member)&&e.actor_id===admin));
  assert.equal((await call(a,'/api/admin/users/'+member+'/reset',{})).status,200);
  assert.equal((await call(m,'/api/auth/me')).status,401);
  assert.equal(db.prepare('SELECT count(*) n FROM authorization_exceptions WHERE user_id=?').get(member).n,0);
  db.prepare('UPDATE users SET active=1,verified=1 WHERE id=?').run(member);
  assert.equal((await call(a,'/api/admin/users/'+member+'/approve',{professional_role:'sailor',role:'member'})).status,200);
  assert.equal((await call(m,'/api/auth/me')).status,401);
  console.log('INDIVIDUAL_PERMISSIONS_OK');
 }finally{setDocumentStoreForTest(null);await new Promise(r=>srv.close(r));}
});
