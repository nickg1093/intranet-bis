import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {authorization} from '../src/services/authorization-runtime.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';

test('Autorizzazioni HTTP: decisione aggiornata alla richiesta successiva, anche su URL diretto',async()=>{
 const ins=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,role,professional_role,verified,approved_at) VALUES(?,'Utente','Test',?,?,?,? ,1,CURRENT_TIMESTAMP)");
 const admin=Number(ins.run('AUTHADMIN','authadmin@example.invalid',bcrypt.hashSync('AuthTest!8',4),'admin','captain').lastInsertRowid);
 const member=Number(ins.run('AUTHMEMBER','authmember@example.invalid',bcrypt.hashSync('AuthTest!8',4),'member','sailor').lastInsertRowid);
 grantFixturePrivacy(db);
 // Gli account di test vengono creati dopo l'avvio del modulo. Il mandato
 // viene inserito soltanto nella fixture, non attribuito dal ruolo a runtime.
 db.prepare("INSERT INTO authorization_mandates VALUES(?,'exceptions','ordinances.open','*')").run(admin);
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:'AUTHMEMBER',password:'AuthTest!8'})});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const get=path=>fetch(base+path,{redirect:'manual',headers:{Cookie:cookie,Accept:'text/html'}});
  const apply=mode=>authorization.apply(admin,{targetType:'exception',targetKey:member,capability:'ordinances.open',scope:'*',mode,reason:'Prova di revoca su sessione aperta',revision:authorization.revision()});
  const first=await get('/ordinanze');assert.equal(first.status,200);assert.match(first.headers.get('cache-control'),/no-store/);
  apply('deny');const denied=await get('/ordinanze');assert.equal(denied.status,403);assert.equal((await denied.json()).code,'CAPABILITY_DENIED');
  assert.equal(denied.headers.get('x-authorization-revision'),String(authorization.revision()));
  apply('inherit');assert.equal((await get('/ordinanze')).status,200);
 }finally{await new Promise(r=>server.close(r));}
});
