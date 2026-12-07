import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {authorization} from '../src/services/authorization-runtime.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';

test('Flotta e Preferiti: elenco distinto da scheda, perimetro e revoca in sessione',async()=>{
 const ins=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,role,professional_role,verified,approved_at) VALUES(?,'Utente','Test',?,?,?,? ,1,CURRENT_TIMESTAMP)");
 const admin=Number(ins.run('FLEETADMIN','fleetadmin@example.invalid',bcrypt.hashSync('FleetTest!8',4),'admin','captain').lastInsertRowid);
 const member=Number(ins.run('FLEETMEMBER','fleetmember@example.invalid',bcrypt.hashSync('FleetTest!8',4),'member','sailor').lastInsertRowid);
 grantFixturePrivacy(db);
 const add=db.prepare("INSERT INTO boats(nome,targa,portata_passeggeri) VALUES(?,?,?)");
 const a=Number(add.run('Test A','TEST-A',41).lastInsertRowid), b=Number(add.run('Test B','TEST-B',52).lastInsertRowid);
 for(const key of ['fleet.list','fleet.detail','favorites.read','favorites.write'])db.prepare("INSERT INTO authorization_mandates VALUES(?,'exceptions',?,'*')").run(admin,key);
 const change=(capability,mode,scope='*')=>authorization.apply(admin,{targetType:'exception',targetKey:member,capability,scope,mode,reason:'Prova flotta su account fittizio',revision:authorization.revision()});
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:'FLEETMEMBER',password:'FleetTest!8'})});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const call=(path,method='GET')=>fetch(base+path,{method,headers:{Cookie:cookie}});
  const list=async()=>await (await call('/api/boats')).json();
  assert.equal((await list()).find(x=>x.id===a).targa,'TEST-A');
  assert.equal((await call('/api/favorites/'+a,'PUT')).status,204);
  change('fleet.list','deny');change('fleet.list','allow',String(a));change('fleet.detail','deny');
  assert.deepEqual(await list(),[{id:a,nome:'Test A',detail_available:false}]);
  assert.equal((await call('/api/boats/'+a)).status,403);
  assert.equal((await call('/api/boats/'+b)).status,403);
  assert.equal((await call('/api/favorites/'+b,'PUT')).status,403);
  change('fleet.detail','allow',String(a));assert.equal((await list())[0].targa,'TEST-A');
  change('favorites.write','deny');assert.equal((await call('/api/favorites/'+a,'DELETE')).status,403);
  change('favorites.read','deny');assert.equal((await call('/api/favorites')).status,403);
  change('favorites.read','inherit');change('favorites.write','inherit');
  assert.equal((await call('/api/favorites')).status,200);
  change('fleet.list','inherit',String(a));assert.deepEqual(await list(),[]);
  assert.deepEqual(await (await call('/api/favorites')).json(),[]);
  assert.equal((await call('/api/boats/'+a)).status,403);
  change('fleet.list','inherit');change('fleet.detail','inherit');change('fleet.detail','inherit',String(a));
  assert.equal((await list()).find(x=>x.id===b).targa,'TEST-B');
  assert.equal((await call('/api/favorites/'+a,'DELETE')).status,204);
  console.log('FLEET_DELEGATION_OK: elenco minimo, dettaglio, preferiti, perimetro, revoca ed ereditarietà');
 }finally{await new Promise(r=>server.close(r));}
});
