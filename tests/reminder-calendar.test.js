import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';
import { repeatExamples } from '../public/js/shift-repeat.js';

test('esempi ripetizione: data di servizio, cambio mese e ora legale, limite incluso',()=>{
  assert.deepEqual(repeatExamples('2026-11-22',4,'2026-12-31'),['2026-11-22','2026-11-26','2026-11-30','2026-12-04']);
  assert.deepEqual(repeatExamples('2027-03-27',1,'2027-03-29'),['2027-03-27','2027-03-28','2027-03-29']);
  assert.deepEqual(repeatExamples('2026-11-22',0,null),[]);
  assert.deepEqual(repeatExamples('2026-02-30',1,null),[]);
  assert.deepEqual(repeatExamples('2026-11-22',1,'2026-11-21'),[]);
});

test('promemoria personali persistenti, isolati per account e separati dai consensi',async()=>{
  const {default:db}=await import('../src/config/database.js');
  const {default:app}=await import('../src/app.js');
  const {reminderVersions,reminderPreferences}=await import('../src/services/reminder-preferences.js');
  const ids=[];
  for(const matricola of ['NOTICE-A','NOTICE-B']) ids.push(db.prepare(`INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at)
    VALUES(?,'Prova','Promemoria',?,?,1,CURRENT_TIMESTAMP)`).run(matricola,`${matricola}@example.invalid`,bcrypt.hashSync('Password!8',4)).lastInsertRowid);
  const server=createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const call=(cookie,method='GET',body)=>fetch(base+'/api/auth/reminders',{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  try {
    assert.equal((await call('')).status,401);
    const cookies=[];
    for(const matricola of ['NOTICE-A','NOTICE-B']){
      const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola,password:'Password!8'})});
      assert.equal(response.status,200);cookies.push(response.headers.get('set-cookie').split(';')[0]);
    }
    assert.equal((await call(cookies[0],'PUT',{id:'access',version:reminderVersions.access,hidden:true})).status,200);
    assert.equal(reminderPreferences(ids[0]).access.hidden,true);
    assert.equal((await (await call(cookies[1])).json()).access.hidden,false);
    assert.equal((await call(cookies[0],'PUT',{id:'calendar',version:reminderVersions.access,hidden:true})).status,400);
    assert.equal((await call(cookies[0],'PUT',{id:'access',version:'old',hidden:true})).status,400);
    db.prepare("UPDATE user_notice_preferences SET version='old' WHERE user_id=?").run(ids[0]);
    assert.equal(reminderPreferences(ids[0]).access.hidden,false);
    assert.equal((await call(cookies[0],'PUT',{id:'discussion',version:reminderVersions.discussion,hidden:true})).status,200);
    assert.equal((await call(cookies[0],'DELETE')).status,200);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notice_preferences WHERE user_id=?').get(ids[0]).n,0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM privacy_events WHERE user_id=?').get(ids[0]).n,0);
    const {policies,policyHash}=await import('../src/services/privacy.js');
    db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(ids[0],'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
    db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,'2026-11-24','Turno libero','work','08:00','15:00',420,?)").run(ids[0],'Nota privata <testo>');
    const response=await fetch(base+'/api/shifts?from=2026-11-01&to=2026-11-30&detail=1',{headers:{Cookie:cookies[0]}});
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).daily_totals[0].notes,[{code:'Turno libero',text:'Nota privata <testo>'}]);
    const other=await fetch(base+'/api/shifts?from=2026-11-01&to=2026-11-30&detail=1',{headers:{Cookie:cookies[1]}});
    assert.equal(other.status,403);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
