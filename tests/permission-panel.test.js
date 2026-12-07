import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {authorization} from '../src/services/authorization-runtime.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';

test('Pannello HTTP: mandato distinto, anteprima effettiva, concessione, conflitto, revoca e ripristino',async()=>{
 const ins=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,role,professional_role,verified,approved_at) VALUES(?,'Utente','Prova',?,?,?,? ,1,CURRENT_TIMESTAMP)");
 const add=(m,r,q)=>Number(ins.run(m,m+'@example.invalid',bcrypt.hashSync('PanelTest!8',4),r,q).lastInsertRowid);
 const admin=add('PADMIN','admin','captain'),member=add('PMEMBER','member','sailor'),other=add('POTHER','admin','captain');
 grantFixturePrivacy(db);
 for(const op of ['defaults','exceptions','audit'])db.prepare("INSERT INTO authorization_mandates VALUES(?,?,?,'*')").run(admin,op,'assignments.change');
 const srv=createServer(app);await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
 try{
  const login=async matricola=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola,password:'PanelTest!8'})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
  const [a,m,o]=await Promise.all(['PADMIN','PMEMBER','POTHER'].map(login));
  const root='/api/admin/permissions',path=root+'?targetType=exception&targetKey='+member;
  const call=(cookie,path,body)=>fetch(base+path,{headers:{Cookie:cookie,'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
  assert.equal((await call(m,path)).status,403);assert.equal((await call(o,path)).status,403);
  const initial=await (await call(a,path)).json();assert.equal(initial.entries.length,1);assert.equal(initial.entries[0].decision.effective,false);
  const body={targetType:'exception',targetKey:member,capability:'assignments.change',scope:'*',mode:'allow',reason:'Concessione di prova dal pannello',revision:initial.revision};
  const pre=await (await call(a,root+'/preview',body)).json();assert.equal(pre.before.effective,false);assert.equal(pre.after.effective,true);assert.equal(pre.accounts,1);assert.equal(authorization.revision(),initial.revision);
  assert.equal((await call(a,root,{...body,targetKey:admin})).status,403);
  assert.equal((await call(a,root,{...body,capability:'swaps.board_extended'})).status,400);
  const saved=await (await call(a,root,body)).json();assert.equal(saved.changed,true);
  assert.equal((await call(a,root,body)).status,409);
  assert.equal((await call(a,root+'/preview',body)).status,409);
  assert.equal((await (await call(m,'/api/machine-boats?date=2026-11-24')).json()).permissions.change,true);
  const profile={...body,targetType:'default',targetKey:'sailor:member',revision:saved.revision};
  const impact=await (await call(a,root+'/preview',profile)).json();assert.equal(impact.accounts,0);assert.equal(impact.exceptionsUnchanged,1);
  const denied=await (await call(a,root,{...body,mode:'deny',revision:saved.revision})).json();
  assert.equal((await (await call(m,'/api/machine-boats?date=2026-11-24')).json()).permissions.change,false);
  const hist=await (await call(a,root+'/history')).json();assert.equal(hist.items.length,2);assert.equal(hist.items[0].actor_id,admin);
  const restored=await (await call(a,root+'/restore',{eventId:denied.eventId,revision:denied.revision,reason:'Ripristino di prova'})).json();assert.equal(restored.changed,true);
  assert.equal((await (await call(m,'/api/machine-boats?date=2026-11-24')).json()).permissions.change,true);
  assert.equal((await call(a,root+'/restore',{eventId:saved.eventId,revision:restored.revision,reason:'Ripristino iniziale'})).status,200);
  assert.equal((await (await call(m,'/api/machine-boats?date=2026-11-24')).json()).permissions.change,false);
  assert.equal(db.prepare('SELECT professional_role,role FROM users WHERE id=?').get(member).role,'member');
  // A legacy administrator without a mandate cannot remove the last actual manager.
  const mutation=(cookie,path,method,data)=>fetch(base+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(data||{})});
  const accounts='/api/admin/users/';
  assert.equal((await mutation(a,accounts+admin,'PATCH',{professional_role:'sailor'})).status,403);
  assert.equal((await mutation(o,accounts+admin,'PATCH',{role:'member'})).status,409);
  assert.equal((await mutation(o,accounts+admin+'/reset','POST')).status,409);
  assert.equal((await mutation(o,accounts+admin,'DELETE')).status,409);
  assert.equal(db.prepare('SELECT role,active FROM users WHERE id=?').get(admin).active,1);
  // A partial mandate is not a substitute for the only remaining default manager.
  db.prepare("INSERT INTO authorization_mandates VALUES(?,'exceptions',?,'*')").run(other,'assignments.change');
  assert.equal((await mutation(o,accounts+admin,'PATCH',{role:'member'})).status,409);
  db.prepare('DELETE FROM authorization_mandates WHERE actor_id=?').run(other);
  // Reset preserves the identity and audit but must not preserve old authority.
  const again=await call(a,root,{...body,revision:authorization.revision()});assert.equal(again.status,200);
  db.prepare("INSERT INTO authorization_mandates VALUES(?,'audit',?,'*')").run(member,'assignments.change');
  const beforeReset=authorization.revision();
  assert.equal((await mutation(a,accounts+member+'/reset','POST')).status,200);
  assert.ok(authorization.revision()>beforeReset);
  assert.equal(db.prepare('SELECT count(*) n FROM authorization_exceptions WHERE user_id=?').get(member).n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM authorization_mandates WHERE actor_id=?').get(member).n,0);
  assert.equal((await call(m,'/api/auth/me')).status,401);
  const lifecycle=await (await call(a,root+'/history')).json();
  const removed=lifecycle.items.find(e=>e.target_type==='mandate:audit'&&e.target_key===String(member));
  assert.ok(removed);assert.equal(removed.restorable,false);
  assert.equal((await call(a,root+'/restore',{eventId:removed.id,revision:authorization.revision(),reason:'Ripristino mandato non ammesso'})).status,409);
  // Simulate the already verified account at the approval boundary; no email is sent.
  db.prepare('UPDATE users SET active=1,verified=1 WHERE id=?').run(member);
  assert.equal((await mutation(a,accounts+member+'/approve','POST',{professional_role:'sailor',role:'member'})).status,200);
  assert.equal(authorization.decide(member,'assignments.change').effective,false);
  assert.equal((await call(m,'/api/auth/me')).status,401,'A reset JWT must remain invalid after reapproval');
  assert.equal(db.prepare('SELECT count(*) n FROM authorization_mandates WHERE actor_id=?').get(member).n,0);
  console.log('PERMISSION_ACCOUNT_LIFECYCLE_OK');
  console.log('PERMISSION_PANEL_HTTP_OK');
 }finally{await new Promise(r=>srv.close(r));}
});
