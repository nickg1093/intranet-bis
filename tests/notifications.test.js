import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';
import {policies,policyHash} from '../src/services/privacy.js';
test('Centro notifiche: account, ruoli, letture concorrenti, nuovi messaggi e attività indipendenti',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-05T12:00:00Z')});
 const ids={},cookies={};
 const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,professional_role,role,verified,approved_at) VALUES(?,'Test','Notifiche',?,?,?,?,1,?)");
 for(const [who,qualification,role] of [['NADMIN','captain','admin'],['NADMIN2','captain','admin'],['NCAP','captain','member'],['NSAIL','sailor','member'],['NWAIT','captain','member']]){
  ids[who]=Number(insert.run(who,who+'@example.invalid',bcrypt.hashSync('Password!8',4),qualification,role,who==='NWAIT'?null:'2026-12-01 10:00:00').lastInsertRowid);
 }
 grantFixturePrivacy(db);
 const boat=Number(db.prepare("INSERT INTO boats(nome,portata_passeggeri) VALUES('TEST-NOTIFICHE',10)").run().lastInsertRowid);
 const message=()=>Number(db.prepare('INSERT INTO boat_chat_messages(boat_id,user_id,body) VALUES(?,?,?)').run(boat,ids.NCAP,'TESTO PRIVATO DA NON MOSTRARE').lastInsertRowid);
 const first=message();
 db.prepare("INSERT INTO shift_catalog_reports(user_id,payload_json) VALUES(?,?)").run(ids.NSAIL,JSON.stringify({codice:'TEST9',note:'NOTA PRIVATA DA NON MOSTRARE'}));
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(who,url='/api/notifications',method='GET',body,headers={})=>{const res=await fetch(base+url,{method,headers:{Cookie:cookies[who]||'','Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:res.status,data:await res.json()};};
 const login=async(who,alias=who)=>{const res=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:who,password:'Password!8'})});assert.equal(res.status,200);cookies[alias]=res.headers.get('set-cookie').split(';')[0];};
 try{
  for(const who of ['NADMIN','NADMIN2','NCAP','NSAIL'])await login(who);await login('NADMIN','SECOND');
  assert.equal((await call('NONE')).status,401);
  const admin=(await call('NADMIN')).data,peer=(await call('NCAP')).data,sail=(await call('NSAIL')).data;
  const {publishedNotices}=await import('../src/services/notification-notices.js');
  const noticeKey='notice:crew-calendar-privacy-2026-12-05';
  assert.ok(!publishedNotices(new Date('2026-12-04T23:59:59Z')).some(n=>'notice:'+n.id===noticeKey));
  const notice=admin.items.filter(i=>i.key===noticeKey);assert.equal(notice.length,1);assert.equal(notice[0].target.section,'crew-calendar');assert.equal(notice[0].read,false);assert.equal(notice[0].home_shown,false);assert.match(notice[0].detail,/autorizzazione facoltativa/);assert.match(notice[0].detail,/abilitazione del servizio/);assert.match(notice[0].detail,/Calendario resta disponibile/);
  const claim=(who,account_id=ids.NADMIN,key=noticeKey)=>call(who,'/api/notifications/home-presentation','POST',{account_id,key});
  assert.equal((await claim('NCAP')).status,400);assert.equal((await claim('NONE')).status,401);assert.equal((await claim('NADMIN',ids.NADMIN,'notice:unknown')).data.item,null);
  const claimed=await Promise.all([claim('NADMIN'),claim('SECOND')]);assert.ok(claimed.every(x=>x.status===200));assert.equal(claimed.filter(x=>x.data.item).length,1);
  const presented=(await call('SECOND')).data;assert.equal(presented.unread,admin.unread);assert.equal(presented.items.filter(i=>i.key===noticeKey).length,1);assert.equal(presented.items.find(i=>i.key===noticeKey).home_shown,true);assert.equal(presented.items.find(i=>i.key===noticeKey).read,false);
  assert.equal((await claim('NADMIN')).data.item,null);await login('NADMIN','RELOGIN');assert.equal((await claim('RELOGIN')).data.item,null);assert.ok((await claim('NSAIL',ids.NSAIL)).data.item);
  assert.equal(db.prepare('SELECT count(*) n FROM notification_notice_presentations WHERE user_id=? AND notice_id=?').get(ids.NADMIN,noticeKey.slice(7)).n,1);
  assert.equal(db.prepare('SELECT count(*) n FROM notification_notice_reads WHERE user_id=? AND notice_id=?').get(ids.NADMIN,noticeKey.slice(7)).n,0);
  assert.ok(admin.categories.includes('admin'));assert.ok(!peer.categories.includes('admin'));assert.ok(!sail.categories.includes('discussion'));
  assert.ok(!peer.items.some(x=>x.category==='admin'));assert.ok(!sail.items.some(x=>x.category==='discussion'));
  assert.doesNotMatch(JSON.stringify(admin),/TESTO PRIVATO|NOTA PRIVATA|@example.invalid/);
  const registration=admin.items.find(x=>x.target.kind==='registration'&&x.target.id===ids.NWAIT);
  const report=admin.items.find(x=>x.target.kind==='catalog'&&x.detail==='TEST9');assert.ok(registration&&report);
  const discussion=admin.items.find(x=>x.target.kind==='discussion'&&x.target.id===boat);assert.equal(discussion.key,'discussion:'+boat+':'+first);
  const read=(who,keys,account_id=ids.NADMIN)=>call(who,'/api/notifications/read','POST',{account_id,keys});
  assert.equal((await read('NCAP',[registration.key])).status,400);
  assert.equal((await call('NCAP','/api/notifications','GET',undefined,{'X-Notification-Account':String(ids.NADMIN)})).status,409);
  assert.equal((await read('NCAP',[registration.key],ids.NCAP)).status,200);
  assert.equal(db.prepare('SELECT count(*) n FROM notification_admin_reads WHERE user_id=?').get(ids.NCAP).n,0);
  const second=message();
  const results=await Promise.all([read('NADMIN',[registration.key,report.key,discussion.key]),read('SECOND',[registration.key,report.key,discussion.key])]);assert.ok(results.every(x=>x.status===200));
  const synced=(await call('SECOND')).data;assert.ok(synced.items.find(x=>x.key===registration.key).read);assert.ok(synced.items.find(x=>x.key===report.key).read);
  assert.equal(synced.tasks.registration,admin.tasks.registration);assert.equal(synced.tasks.catalog,admin.tasks.catalog);
  assert.equal(synced.items.find(x=>x.target.kind==='discussion'&&x.target.id===boat).key,'discussion:'+boat+':'+second);assert.equal(synced.items.find(x=>x.target.kind==='discussion'&&x.target.id===boat).read,false);
  assert.equal((await call('NADMIN2')).data.items.find(x=>x.key===registration.key).read,false);
  const notices=synced.items.filter(x=>x.target.kind==='notice');if(notices.length){assert.equal((await read('NADMIN',notices.map(x=>x.key))).status,200);assert.ok((await call('SECOND')).data.items.filter(x=>x.target.kind==='notice').every(x=>x.read));}
  assert.equal((await call('NADMIN','/api/privacy','POST',{purpose:'discussion',choice:'revoke',version:policies.discussion.version,policy_hash:policyHash('discussion')})).status,200);
  assert.ok(!(await call('SECOND')).data.categories.includes('discussion'));
  assert.equal(db.prepare('SELECT count(*) n FROM user_discussion_reads WHERE user_id=?').get(ids.NADMIN).n,0);
 }finally{await new Promise(r=>server.close(r));}
});
