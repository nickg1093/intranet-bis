import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {authorization} from '../src/services/authorization-runtime.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';

test('Discussioni: perimetro A/B, storico autorizzato, pubblico storico protetto, concessione scrittura e revoca',async()=>{
 const ins=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,role,professional_role,verified,approved_at) VALUES(?,'Utente','Prova',?,?,?,? ,1,CURRENT_TIMESTAMP)");
 const admin=Number(ins.run('DADMIN','dadmin@example.invalid',bcrypt.hashSync('Discussion!8',4),'admin','captain').lastInsertRowid);
 const sailor=Number(ins.run('DSAILOR','dsailor@example.invalid',bcrypt.hashSync('Discussion!8',4),'member','sailor').lastInsertRowid);
 const author=Number(ins.run('DAUTHOR','dauthor@example.invalid',bcrypt.hashSync('Discussion!8',4),'member','captain').lastInsertRowid);
 grantFixturePrivacy(db);
 const boat=n=>Number(db.prepare('INSERT INTO boats(nome,portata_passeggeri) VALUES(?,10)').run(n).lastInsertRowid),A=boat('Barca A fittizia'),B=boat('Barca B fittizia');
 const post=db.prepare('INSERT INTO boat_chat_messages(boat_id,user_id,body,reply_to,audience_json) VALUES(?,?,?,?,?)');
 const legacy=Number(post.run(A,author,'TESTO LEGACY RISERVATO',null,'["captain","inspector"]').lastInsertRowid);
 // Fixture di pubblico già autorizzato: nessuna estensione reale né
 // simulazione di consenso in produzione. L'evento è obbligatorio per il nuovo pubblico.
 const event=db.prepare("INSERT INTO discussion_audience_events(message_id,qualification,actor_id,approval_reference,reason) VALUES(?,'sailor',?,'TEST-APPROVAL','Pubblico di prova autorizzato')");
 const shared=(boatId,body,reply=null)=>{const id=Number(post.run(boatId,author,body,reply,'["captain","inspector","sailor"]').lastInsertRowid);event.run(id,admin);return id;};
 const first=shared(A,'Storico A 0');
 for(let i=1;i<45;i++)shared(A,'Storico A '+i);
 const reply=shared(A,'Citazione protetta',legacy);
 const other=shared(B,'RISERVATO BARCA B');
 for(const key of ['discussion.read','discussion.history','discussion.publish','discussion.watermark','discussion.mark_read'])db.prepare("INSERT INTO authorization_mandates VALUES(?,'exceptions',?,'*')").run(admin,key);
 const rule=(key,mode,scope='*')=>authorization.apply(admin,{targetType:'exception',targetKey:sailor,capability:key,scope,mode,reason:'Collaudo perimetro con fixture',revision:authorization.revision()});
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:'DSAILOR',password:'Discussion!8'})});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const call=(path,method='GET',body)=>fetch(base+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const page=(b,more='')=>call('/api/chat/messages?boat_id='+b+more);
  assert.equal((await page(A)).status,403);
  rule('discussion.read','allow',String(A));
  assert.equal((await page(A)).status,403,'lettura senza filigrana non autorizzata');
  rule('discussion.watermark','allow');
  const current=await (await page(A)).json();assert.equal(current.items.length,40);assert.equal(current.nextBefore,null);
  assert.equal((await page(A,'&before='+current.items.at(-1).id)).status,403);
  assert.equal((await page(B)).status,403);
  assert.equal(current.items.find(m=>m.id===reply).reply_preview,null);
  assert.ok(current.items.every(m=>m.id!==legacy&&m.id!==other));
  rule('discussion.history','allow',String(A));
  const history=await (await page(A)).json(),older=await (await page(A,'&before='+history.nextBefore)).json();
  assert.ok(older.items.some(m=>m.id===first));assert.ok(![...history.items,...older.items].some(m=>m.id===legacy));
  assert.equal((await (await page(A,'&q=TESTO LEGACY')).json()).items.length,0);
  assert.equal((await call('/api/chat/messages','POST',{boat_id:A,body:'Non concesso'})).status,403);
  rule('discussion.publish','allow',String(A));
  assert.equal((await call('/api/chat/messages','POST',{boat_id:B,body:'Non concesso'})).status,403);
  const made=await call('/api/chat/messages','POST',{boat_id:A,body:'Pubblicazione autorizzata'});assert.equal(made.status,201);
  const madeId=(await made.json()).id;assert.deepEqual(JSON.parse(db.prepare('SELECT audience_json FROM boat_chat_messages WHERE id=?').get(madeId).audience_json),['captain','inspector']);
  assert.equal((await call('/api/chat/messages/'+madeId,'DELETE')).status,403);
  assert.equal(db.prepare('SELECT professional_role FROM users WHERE id=?').get(sailor).professional_role,'sailor');
  const snapshot=await (await call('/api/notifications')).json();assert.ok(snapshot.discussions.every(b=>b.id===A));assert.ok(snapshot.items.filter(x=>x.category==='discussion').every(x=>x.target.id===A));
  rule('discussion.read','inherit',String(A));
  assert.equal((await page(A)).status,403);
  const after=await (await call('/api/notifications')).json();assert.equal(after.discussions.length,0);assert.ok(!after.items.some(x=>x.category==='discussion'));
  assert.equal((await call('/api/chat/messages','POST',{boat_id:A,body:'Revocato'})).status,403);
  console.log('DISCUSSION_DELEGATION_OK: pubblico storico preservato, A/B, più pagine, citazioni, scrittura senza promozione, revoca');
 }finally{await new Promise(r=>server.close(r));}
});
