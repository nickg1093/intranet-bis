import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {createOtpReference,inspectAssistedOtp,issueAssistedOtp,checkOtp,completeAssistedOtp,assistedOtpHistory} from '../src/services/assisted-otp.js';
import {recordRegistration,recordDelivery,listRegistrations,registrationEmailForReference,reviseRegistration,deleteRegistration,finishRegistration} from '../src/services/registration-attempts.js';
const now=Date.parse('2026-12-08T08:00:00Z');
function setup(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,matricola TEXT,nome TEXT,cognome TEXT,email TEXT,active INT,verified INT,approved_at TEXT,role TEXT);CREATE TABLE otps(id INTEGER PRIMARY KEY,email TEXT,code TEXT,type TEXT,payload TEXT,expires_at TEXT);CREATE TABLE assisted_otp_requests(otp_id INTEGER PRIMARY KEY REFERENCES otps(id) ON DELETE CASCADE,reference_hash TEXT UNIQUE,issued_at TEXT,attempts INT DEFAULT 0);CREATE TABLE assisted_otp_audit(id INTEGER PRIMARY KEY,actor_id INT,purpose TEXT,target_matricola TEXT,reference_hash TEXT UNIQUE,created_at TEXT,expires_at TEXT,completed_at TEXT);INSERT INTO users VALUES(1,'A','Admin','Test','admin@example.invalid',1,1,'ok','admin'),(2,'B','User','Test','user@example.invalid',1,1,'ok','member');");
 db.exec("CREATE TABLE registration_attempts(id INTEGER PRIMARY KEY,otp_id INTEGER UNIQUE REFERENCES otps(id) ON DELETE SET NULL,matricola TEXT,nome TEXT,cognome TEXT,email TEXT COLLATE NOCASE UNIQUE,created_at TEXT,last_send_at TEXT,delivery TEXT);");
 const put=(email,type,payload=null)=>{const r=db.prepare('INSERT INTO otps(email,code,type,payload,expires_at) VALUES(?,?,?,?,?)').run(email,'123456',type,payload,new Date(now+600000).toISOString());return {id:r.lastInsertRowid,reference:createOtpReference(db,r.lastInsertRowid)};};
 return {db,put};
}
test('assisted registration binds identity, replaces old code, logs no secret and is one-time',()=>{
 const {db,put}=setup();
 try{const {id,reference}=put('new@example.invalid','REGISTER',JSON.stringify({matricola:'C',nome:'New',cognome:'User',passwordHash:'never display'}));
  const person=inspectAssistedOtp(db,reference,now);assert.equal(person.matricola,'C');assert.equal(person.passwordHash,undefined);
  assert.throws(()=>issueAssistedOtp(db,2,reference,true,now),{status:403});
  assert.throws(()=>issueAssistedOtp(db,1,reference,false,now));
  const {code}=issueAssistedOtp(db,1,reference,true,now);assert.notEqual(code,'123456');
  assert.equal(checkOtp(db,'new@example.invalid','REGISTER','123456',now),null);
  assert.ok(checkOtp(db,'new@example.invalid','REGISTER',code,now));
  assert.throws(()=>issueAssistedOtp(db,1,reference,true,now),{status:404});
  const audit=db.prepare('SELECT * FROM assisted_otp_audit').get();assert.equal(audit.actor_id,1);assert.notEqual(audit.reference_hash,reference);assert.equal(JSON.stringify(audit).includes('never display'),false);
  completeAssistedOtp(db,id,now+1000);assert.equal(assistedOtpHistory(db)[0].completed_at,new Date(now+1000).toISOString());
  assert.equal(assistedOtpHistory(db)[0].target_matricola,'C');assert.equal(assistedOtpHistory(db)[0].reference_hash,undefined);
  db.prepare('DELETE FROM otps WHERE id=?').run(id);assert.equal(checkOtp(db,'new@example.invalid','REGISTER',code,now),null);
 }finally{db.close();}
});
test('profile requests cannot be self-issued, guessed, expired or brute forced',()=>{
 const {db,put}=setup();
 try{const a=put('admin@example.invalid','UPDATE_SECURITY');assert.throws(()=>issueAssistedOtp(db,1,a.reference,true,now),{status:403});
 const b=put('user@example.invalid','UPDATE_SECURITY');
 assert.throws(()=>inspectAssistedOtp(db,'0'.repeat(24),now),{status:404});
 assert.throws(()=>inspectAssistedOtp(db,b.reference,now+600001),{status:404});
 for(let i=0;i<5;i++)assert.equal(checkOtp(db,'user@example.invalid','UPDATE_SECURITY','000000',now),null);
 assert.equal(checkOtp(db,'user@example.invalid','UPDATE_SECURITY','123456',now),null);
 assert.throws(()=>issueAssistedOtp(db,1,b.reference,true,now),{status:404});
 }finally{db.close();}
});

test('pending registration correction is bound to the exact request, rotates code without extending expiration and exposes metadata only',()=>{
 const {db,put}=setup();
 try{
  const p={matricola:'C',nome:'Collega',cognome:'Prova',email:'typo@example.invalid',passwordHash:'never expose'};
  const x=put(p.email,'REGISTER',JSON.stringify(p));recordRegistration(db,x.id,p,now);recordDelivery(db,x.id,'123456',false);
  const a=listRegistrations(db,now)[0];assert.equal(a.delivery,'unconfirmed');assert.equal(a.usable,1);assert.equal(a.email,p.email);assert.ok(!JSON.stringify(a).includes('never expose'));assert.equal(a.code,undefined);assert.equal(a.reference_hash,undefined);
  assert.throws(()=>reviseRegistration(db,a.id,{reference:x.reference,confirmed:false,email:'correct@example.invalid'},now),{status:400});
  assert.throws(()=>reviseRegistration(db,a.id,{reference:'0'.repeat(24),confirmed:true,email:'correct@example.invalid'},now),{status:409});
  assert.throws(()=>reviseRegistration(db,a.id,{reference:x.reference,confirmed:true,email:'user@example.invalid'},now),{status:409});
  assert.throws(()=>reviseRegistration(db,a.id,{reference:x.reference,confirmed:true,email:p.email},now),{status:429});
  const revised=reviseRegistration(db,a.id,{reference:x.reference,confirmed:true,email:'correct@example.invalid'},now+1000);
  assert.notEqual(revised.code,'123456');assert.equal(revised.expires_at,a.expires_at);assert.equal(registrationEmailForReference(db,x.reference,now+1000),'correct@example.invalid');
  recordDelivery(db,x.id,'123456',true);assert.equal(listRegistrations(db,now+1000)[0].delivery,'pending');
  recordDelivery(db,x.id,revised.code,false);assert.equal(listRegistrations(db,now+1000)[0].delivery,'unconfirmed');
  assert.equal(checkOtp(db,p.email,'REGISTER',revised.code,now+1000),null);assert.ok(checkOtp(db,revised.email,'REGISTER',revised.code,now+1000));
  assert.throws(()=>issueAssistedOtp(db,1,x.reference,true,now+1000,a.id+100),{status:409});
  assert.equal(listRegistrations(db,now+600001)[0].usable,0);assert.equal(listRegistrations(db,now+7*86400000).length,0);
  assert.throws(()=>reviseRegistration(db,a.id,{reference:x.reference,confirmed:true,email:'late@example.invalid'},now+600001),{status:409});
  deleteRegistration(db,a.id);assert.equal(listRegistrations(db,now).length,0);assert.equal(registrationEmailForReference(db,x.reference,now),null);
 }finally{db.close();}
});
test('completed registration removes all unfinished attempts for the same matricola, not other people',()=>{
 const {db,put}=setup();
 try{
  for(const [matricola,email] of [['C','first@example.invalid'],['C','second@example.invalid'],['D','other@example.invalid']]){
   const p={matricola,nome:'Collega',cognome:'Prova',email};const x=put(email,'REGISTER',JSON.stringify(p));recordRegistration(db,x.id,p,now);
  }
  finishRegistration(db,'C');assert.deepEqual(listRegistrations(db,now).map(x=>x.matricola),['D']);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM otps WHERE type='REGISTER'").get().n,1);
 }finally{db.close();}
});
