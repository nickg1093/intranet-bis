import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {initializeAuthorization,createAuthorization} from '../src/services/authorization-policy.js';
import {RULES} from '../src/services/authorization-catalog.js';

test('Six individual rules persist across restart; obsolete records remain intact but inactive',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ali-permissions-')),path=join(dir,'test.sqlite');
 let db;
 try{
  db=new Database(path);db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,professional_role TEXT,role TEXT,active INTEGER,verified INTEGER,approved_at TEXT);INSERT INTO users VALUES(1,'captain','admin',1,1,'yes'),(2,'sailor','member',1,1,'yes');");
  initializeAuthorization(db);
  db.exec("CREATE TABLE authorization_defaults(legacy TEXT);INSERT INTO authorization_defaults VALUES('preserve');CREATE TABLE authorization_mandates(legacy TEXT);INSERT INTO authorization_mandates VALUES('preserve');INSERT INTO authorization_exceptions VALUES(2,'assignments.change','*','allow');INSERT INTO authorization_exceptions VALUES(2,'calendar.history','*','deny');INSERT INTO authorization_events(revision,actor_id,target_type,target_key,capability,scope,previous_mode,next_mode,reason) VALUES(0,1,'exception','2','assignments.change','*','inherit','allow','legacy');");
  let a=createAuthorization(db,{privacy:()=>true});
  assert.equal(a.decide(2,'assignments.change').effective,false);
  const set=(key,mode)=>a.apply(1,{targetType:'exception',targetKey:2,capability:key,scope:'*',mode,revision:a.revision()});
  for(const r of RULES)set(r.id,'allow');
  const revision=a.revision();db.close();db=new Database(path);initializeAuthorization(db);a=createAuthorization(db,{privacy:()=>true});
  assert.equal(a.revision(),revision);
  for(const r of RULES){assert.equal(a.decide(2,r.id).mode,'allow');assert.equal(a.decide(2,r.id).effective,true);}
  for(const r of [...RULES].reverse())set(r.id,'deny');
  db.close();db=new Database(path);initializeAuthorization(db);a=createAuthorization(db,{privacy:()=>true});
  for(const r of RULES){assert.equal(a.decide(2,r.id).mode,'deny');assert.equal(a.decide(2,r.id).effective,false);set(r.id,'inherit');}
  db.close();db=new Database(path);initializeAuthorization(db);a=createAuthorization(db,{privacy:()=>true});
  assert.deepEqual(a.panel(1,{targetType:'exception',targetKey:2}).entries.map(x=>x.decision.requested),[false,false,false,false,false,true]);
  assert.equal(db.prepare('SELECT count(*) n FROM authorization_exceptions').get().n,2);
  assert.equal(db.prepare('SELECT count(*) n FROM authorization_events').get().n,19);
  assert.equal(db.prepare('SELECT legacy FROM authorization_defaults').get().legacy,'preserve');
  assert.equal(db.prepare('SELECT legacy FROM authorization_mandates').get().legacy,'preserve');
 }finally{if(db?.open)db.close();rmSync(dir,{recursive:true,force:true});}
});
