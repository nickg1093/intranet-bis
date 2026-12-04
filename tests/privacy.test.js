import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';
test('scelte privacy versionate, rifiuto parziale, revoca e calendario generico',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'privacy-test-'));
  process.env.DB_PATH=path.join(dir,'test.db');process.env.NODE_ENV='test';process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';
  const {default:db}=await import('../src/config/database.js');
  const {default:app}=await import('../src/app.js');
  const {policies,policyHash,privacyState}=await import('../src/services/privacy.js');
  const user=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role) VALUES('PRIVATE','Nome','Prova','private@example.invalid',?,1,CURRENT_TIMESTAMP,'captain')").run(bcrypt.hashSync('Password!8',10)).lastInsertRowid;
  const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;let cookie='';
  const call=(url,method='GET',body)=>fetch(base+url,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined});
  const decide=(purpose,choice)=>call('/api/privacy','POST',{purpose,choice,version:policies[purpose].version,policy_hash:policyHash(purpose)});
  try{
    const legacy = {...policies.calendar, version:'2026-11-22.1',notice_version:'2026-11-22.1',notice_hash:'old-document'};
    const add = db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)');
    add.run(user,'calendar','accept',legacy.version,'old-hash',JSON.stringify(legacy));
    assert.equal(privacyState(user).calendar.choice,'accept');
    // A newer rejection under another document must never resurrect acceptance.
    add.run(user,'calendar','revoke','newer-notice','other-hash',JSON.stringify(legacy));
    assert.equal(privacyState(user).calendar.choice,'revoke');
    const login=await call('/api/auth/login','POST',{matricola:'PRIVATE',password:'Password!8'});cookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await call('/api/shifts?from=2026-11-01&to=2026-11-30')).status,403);
    assert.equal((await decide('calendar','deny')).status,200);
    assert.equal((await decide('operational','accept')).status,200);
    assert.equal((await call('/api/boats')).status,200);
    assert.equal((await call('/api/chat/messages')).status,403);
    assert.equal((await decide('calendar','accept')).status,200);
    assert.equal((await call('/api/shifts','POST',{shift_date:'2026-11-20',kind:'absence'})).status,201);
    assert.equal((await call('/api/shifts','POST',{shift_date:'2026-11-21',kind:'sickness'})).status,400);
    assert.equal((await decide('calendar','deny')).status,409);
    const exported=await (await call('/api/privacy/export')).json();assert.equal(exported.calendar.length,1);
    assert.equal(exported.privacy.find(event=>event.policy_hash==='old-hash').policy_text,JSON.stringify(legacy));
    assert.equal((await decide('calendar','revoke')).status,200);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM personal_shifts WHERE user_id=?').get(user).n,0);
    assert.equal((await call('/api/shifts?from=2026-11-01&to=2026-11-30')).status,403);
    const proof=db.prepare("SELECT * FROM privacy_events WHERE user_id=? AND purpose='calendar' ORDER BY id DESC LIMIT 1").get(user);
    assert.equal(proof.choice,'revoke');assert.equal(proof.policy_hash,policyHash('calendar'));assert.equal(JSON.parse(proof.policy_text).text,policies.calendar.text);
    assert.equal((await call('/api/privacy','POST',{purpose:'calendar',choice:'accept',version:'old'})).status,400);
  }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
