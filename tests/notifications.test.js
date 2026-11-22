import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';

test('notifiche private: preferenze, chat, risposte, admin, turno, lettura e revoca',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'intranet-notices-'));
  process.env.DB_PATH=path.join(directory,'notices.db');
  process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';process.env.NODE_ENV='test';
  delete process.env.VAPID_PUBLIC_KEY;delete process.env.VAPID_PRIVATE_KEY;
  const {default:db}=await import('../src/config/database.js');
  const {default:app}=await import('../src/app.js');
  const {grantFixturePrivacy}=await import('../scripts/privacy-test-fixture.mjs');
  const {notifyPendingRegistration,notifyMachineChanged}=await import('../src/services/notification.service.js');
  const pwd=bcrypt.hashSync('TestPass12345!',10);
  const people=[
    ['NOTICEADMIN','admin','captain',true],
    ['NOTICEAUTHOR','member','captain',true],
    ['NOTICEREADER','member','captain',true],
    ['NOTICEOTHER','member','captain',true],
    ['NOTICESAILOR','member','sailor',true],
    ['NOTICENEW','member','sailor',false]
  ];
  const ids={};
  for(const [matricola,role,qualification,approved] of people){
    const record=db.prepare('INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,role,professional_role,approved_at) VALUES (?,?,?,?,?,1,?,?,?)')
      .run(matricola,'Test',matricola,matricola.toLowerCase()+'@example.invalid',pwd,role,qualification,
        approved?'2026-11-01 00:00:00':null);
    ids[matricola]=Number(record.lastInsertRowid);
  }
  const boat=Number(db.prepare('INSERT INTO boats(nome,portata_passeggeri) VALUES (?,?)').run('Barca notifiche',80).lastInsertRowid);
  db.prepare('INSERT INTO boat_favorites(user_id,boat_id) VALUES (?,?)').run(ids.NOTICEREADER,boat);
  grantFixturePrivacy(db);
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const call=(endpoint,method='GET',body,cookie='')=>fetch(base+endpoint,{
    method,headers:{'Content-Type':'application/json',Cookie:cookie},body:body&&JSON.stringify(body)
  });
  const login=async matricola=>(await call('/api/auth/login','POST',
    {matricola,password:'TestPass12345!'})).headers.get('set-cookie').split(';')[0];
  try{
    const admin=await login('NOTICEADMIN'),author=await login('NOTICEAUTHOR'),
      reader=await login('NOTICEREADER'),other=await login('NOTICEOTHER'),sailor=await login('NOTICESAILOR');
    assert.equal((await call('/api/notifications')).status,401);
    const initial=await(await call('/api/notifications/settings','GET',null,reader)).json();
    assert.equal(initial.preferences.chat_scope,'favorites');
    assert.equal(initial.preferences.chat_replies,1);
    assert.equal(initial.preferences.machine_changes,0);
    assert.equal((await call('/api/notifications/settings','PUT',{chat_scope:'oops'},reader)).status,400);
    const posted=await call('/api/chat/messages','POST',{boat_id:boat,body:'Prova richiesta manutenzione'},author);
    assert.equal(posted.status,201);
    const msgId=(await posted.json()).id;
    let list=await(await call('/api/notifications','GET',null,reader)).json();
    assert.equal(list.unread,1);
    assert.equal(list.items[0].event_type,'chat');
    assert.equal(list.boatUnread[0].boat_id,boat);
    assert.equal((await(await call('/api/notifications','GET',null,other)).json()).unread,0);
    assert.equal((await(await call('/api/notifications','GET',null,sailor)).json()).unread,0);
    assert.equal((await(await call('/api/notifications','GET',null,author)).json()).unread,0);
    await call('/api/notifications/settings','PUT',{
      chat_replies:1,chat_scope:'none',machine_changes:1,admin_registrations:0
    },author);
    const replyRes=await call('/api/chat/messages','POST',{
      boat_id:boat,body:'Ricevuto grazie',reply_to:msgId
    },reader);
    assert.equal(replyRes.status,201);
    list=await(await call('/api/notifications','GET',null,author)).json();
    assert.equal(list.unread,1);
    assert.equal(list.items[0].event_type,'reply');
    assert.equal(list.items[0].boat_id,boat);
    assert.equal((await call('/api/notifications/boat/'+boat+'/read','POST',{},author)).status,200);
    assert.equal((await(await call('/api/notifications','GET',null,author)).json()).unread,0);
    const adminNotices=notifyPendingRegistration({userId:ids.NOTICENEW});
    assert.equal(adminNotices,1);
    assert.equal(notifyPendingRegistration({userId:ids.NOTICENEW}),0,'stesso evento non crea duplicati');
    assert.equal((await(await call('/api/notifications','GET',null,admin)).json()).items[0].event_type,'registration');
    await call('/api/notifications/settings','PUT',{
      chat_replies:1,chat_scope:'favorites',machine_changes:1,admin_registrations:0
    },reader);
    assert.ok(notifyMachineChanged({actorId:ids.NOTICEADMIN,date:'2026-11-23',eventKey:'machine:987'})>=2);
    const updated=await(await call('/api/notifications','GET',null,reader)).json();
    assert.equal(updated.items[0].event_type,'machine');
    assert.equal((await call('/api/notifications/read-all','POST',{},reader)).status,200);
    assert.equal((await(await call('/api/notifications','GET',null,reader)).json()).unread,0);
    assert.equal((await call('/api/notifications/read','DELETE',null,reader)).status,200);
    const final=await(await call('/api/notifications','GET',null,reader)).json();
    assert.equal(final.items.length,0);
    const {policies,policyHash}=await import('../src/services/privacy.js');
    assert.equal((await call('/api/privacy','POST',{
      purpose:'discussion',choice:'revoke',version:policies.discussion.version,
      policy_hash:policyHash('discussion')
    },reader)).status,200);
    const settings=await(await call('/api/notifications/settings','GET',null,reader)).json();
    assert.equal(settings.preferences.chat_scope,'none');
    assert.equal(settings.preferences.chat_replies,0);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    db.close();
    await rm(directory,{recursive:true,force:true});
  }
});
