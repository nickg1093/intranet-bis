import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import db from '../src/config/database.js';
import { encodeArchive, decodeArchive } from '../src/services/github-store.js';
import { saveMeteoObservations } from '../src/services/meteo-history.service.js';
import { readStoredTideData, getTideData } from '../src/services/tide.service.js';
import { readStoredMeteo, getMeteoSnapshot } from '../src/services/meteo-snapshot.service.js';
import { drainAndPersist } from '../src/services/graceful-shutdown.js';
import { paintWatermark, fingerprint } from '../public/js/report-watermark.js';
import { bindChartPointer, clearChartPointer } from '../public/js/chart-pointer.js';

test('snapshot cifrato: storico, previsione e timestamp sopravvivono in un processo nuovo senza rete', async () => {
  const now=Date.now(), recent=new Date(now-5*60_000).toISOString();
  process.env.DATA_ENCRYPTION_KEY=Buffer.alloc(32,23).toString('base64');
  process.env.VEPORTO_ENABLED='true';
  const rows=[5,10].map(minutes=>({source:'veporto',metric:'visibilita',station:'San Servolo',
    observedAt:new Date(now-minutes*60_000).toISOString(),value:800}));
  assert.equal(saveMeteoObservations(rows,now).inserted,2);
  assert.equal(saveMeteoObservations(rows,now).inserted,0);
  assert.equal(saveMeteoObservations([{...rows[0],observedAt:'not-a-date'}, {...rows[0],observedAt:new Date(now+3600_000).toISOString()}],now).inserted,0);
  db.prepare('INSERT INTO tide_observations(observed_at,value_cm) VALUES(?,?)').run(recent,63);
  const forecast=[3,9].map((hours,index)=>({DATA_PREVISIONE:new Date(now-3600_000).toISOString(),
    DATA_ESTREMALE:new Date(now+hours*3600_000).toISOString(),VALORE:index?'25':'90',TIPO_ESTREMALE:index?'min':'max'}));
  db.prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)').run('tide_forecast_official_v1',JSON.stringify(forecast));
  const directory=await mkdtemp(path.join(os.tmpdir(),'intranet-restart-'));
  try {
    const snapshot=path.join(directory,'snapshot.sqlite'), restored=path.join(directory,'restored.sqlite');
    await db.backup(snapshot);
    const archive=encodeArchive(await readFile(snapshot)); await writeFile(restored,decodeArchive(archive));
    const root=new URL('../',import.meta.url).href;
    const script=`const {readStoredMeteo}=await import(${JSON.stringify(root+'src/services/meteo-snapshot.service.js')});
      const {readStoredTideData}=await import(${JSON.stringify(root+'src/services/tide.service.js')});
      const {getMeteoHistory}=await import(${JSON.stringify(root+'src/services/meteo-history.service.js')});
      globalThis.fetch=()=>{throw Error('NO NETWORK');};
      console.log(JSON.stringify({meteo:readStoredMeteo(),tide:readStoredTideData(),history:getMeteoHistory({metric:'visibilita',station:'San Servolo',hours:3})}));`;
    const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',env:{...process.env,DB_PATH:restored,GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',NODE_ENV:'test'},timeout:15000});
    assert.equal(child.status,0,child.stderr);
    const output=JSON.parse(child.stdout);
    assert.equal(output.history.points.length,2);
    assert.equal(output.meteo.stazioni[0].visibilita,800);
    assert.equal(output.meteo.stazioni[0].restored,true);
    assert.equal(output.tide.livello_attuale,63);
    assert.equal(output.tide.forecast_cached,true);
    assert.ok(output.tide.punti.some(point=>point.tipo==='previsione'));
    assert.equal(output.tide.restored,true);
  } finally { await rm(directory,{recursive:true,force:true}); }
});

test('misure vecchie restano consultabili ma non autorizzano transiti; METAR conserva la propria validità', () => {
  const later=Date.now()+40*60_000;
  assert.equal(readStoredTideData(later).available,false);
  assert.equal(readStoredMeteo(later).stazioni[0].stale,true);
  saveMeteoObservations([{source:'metar',metric:'vento',station:'LIPZ · Marco Polo',observedAt:new Date(later-50*60_000).toISOString(),value:12,gust:20,direction:90}],later);
  assert.equal(readStoredMeteo(later).metar.stazioni[0].stale,false);
  assert.ok(readStoredTideData(later).punti.some(point=>point.tipo==='osservazione'));
  assert.ok(readStoredTideData(later).punti.filter(point=>point.tipo==='previsione').every(point=>Date.parse(point.time)>=Date.now()+3*3600_000-1000));
});

test('chiusura ordinata: persiste dopo aver fermato e atteso i collector', async () => {
  const calls=[];
  const server={close(callback){calls.push('close');queueMicrotask(()=>callback());},closeIdleConnections(){}};
  await drainAndPersist(server,[async()=>{await Promise.resolve();calls.push('collector done');}],async()=>calls.push('persist'));
  assert.deepEqual(calls,['close','collector done','persist']);
  await assert.rejects(drainAndPersist(server,[],async()=>{throw Error('storage unavailable');}),/storage unavailable/);
});

test('la prima risposta di marea e sensori non attende fonti lente quando esiste lo storico',async()=>{
  const original=global.fetch;let release,timer;
  const held=new Promise(resolve=>{release=resolve;});
  global.fetch=async()=>{await held;throw Error('Fonte di prova non disponibile');};
  try {
    const results=await Promise.race([Promise.all([getMeteoSnapshot(),getTideData()]),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('La risposta ha atteso la rete')),500);})]);
    assert.equal(results[0].stazioni[0].restored,true);assert.equal(results[1].restored,true);
  } finally {
    clearTimeout(timer);release();await getTideData({force:true});global.fetch=original;
  }
});

test('il gesto verticale lascia scorrere la pagina; tap, trascinamento orizzontale e hover consultano il grafico', () => {
  const svg=new EventTarget();svg.focus=()=>{};const inspected=[];
  const pointer=(type,x,y,kind='touch')=>{const event=new Event(type,{cancelable:true});Object.assign(event,{clientX:x,clientY:y,pointerType:kind,button:0});svg.dispatchEvent(event);return event;};
  bindChartPointer(svg,event=>inspected.push(event.clientX));
  pointer('pointerdown',10,10);pointer('pointermove',12,55);pointer('pointerup',12,60);
  assert.equal(inspected.length,0);
  const tap=pointer('pointerdown',20,20);pointer('pointerup',20,20);
  assert.equal(tap.defaultPrevented,false);assert.deepEqual(inspected,[20]);
  pointer('pointerdown',20,20);pointer('pointermove',80,23);pointer('pointerup',80,23);
  assert.ok(inspected.includes(80));pointer('pointermove',90,30,'mouse');assert.equal(inspected.at(-1),90);
  clearChartPointer(svg);pointer('pointermove',110,30,'mouse');assert.equal(inspected.at(-1),90);
});

test('filigrana: riferimento leggibile, geometria variata e fingerprint dipendente dal token',async()=>{
  const identity={nome:'Nome',cognome:'Prova',email:'example@example.invalid',matricola:'TEST42',code:'1234567890abcdef',issued:'2026-11-22T12:00:00Z'};
  const draw=bytes=>{
    const calls=[]; const ctx={save(){},restore(){},translate(...v){calls.push(['translate',...v]);},rotate(...v){calls.push(['rotate',...v]);},fillRect(...v){calls.push(['rect',...v]);},fillText(...v){calls.push(['text',...v]);}};
    paintWatermark(ctx,360,300,identity,bytes,true);return calls;
  };
  const original=draw(await fingerprint('session A')),other=draw(await fingerprint('session B'));
  assert.notDeepEqual(original,other);
  assert.ok(original.some(call=>call[0]==='text'&&call[1].includes('Mat. TEST42')&&call[1].includes('1234567890ab')));
});

test('API: informative versionate, revoca precedente, cache e parser senza dettagli riservati',async()=>{
  const {default:app}=await import('../src/app.js');
  const {policies,policyHash}=await import('../src/services/privacy.js');
  const {legalNoticeHash}=await import('../src/services/legal-notice.js');
  const {default:bcrypt}=await import('bcryptjs');
  const user=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role) VALUES('HARDENING','Test','Utente','test@example.invalid',?,1,CURRENT_TIMESTAMP,'captain')").run(bcrypt.hashSync('TestPass!8',10)).lastInsertRowid;
  db.prepare("INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,'calendar','accept','old','old','{}')").run(user);
  db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes) VALUES(?,'2026-11-22','Assenza generica','absence','','',0)").run(user);
  const server=createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:'HARDENING',password:'TestPass!8'})});
    const headers={'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0]};
    assert.match(login.headers.get('cache-control'),/no-store/);
    assert.match(login.headers.get('permissions-policy'),/display-capture=\(\)/);
    assert.match(login.headers.get('content-security-policy'),/worker-src 'self'/);
    const status=await (await fetch(base+'/api/privacy',{headers})).json();
    assert.equal((await fetch(base+'/api/privacy',{method:'POST',headers,body:JSON.stringify({purpose:'calendar',choice:'accept',version:policies.calendar.version,policy_hash:'old-document'})})).status,400);
    assert.equal(status.state.calendar.choice,'unset');assert.equal(status.state.calendar.previous_choice,'accept');assert.equal(status.state.calendar.has_data,true);
    const notice=await (await fetch(base+'/api/privacy/notice',{headers})).json();assert.equal(notice.hash,legalNoticeHash);assert.ok(notice.html.includes('122'));
    const choose=choice=>fetch(base+'/api/privacy',{method:'POST',headers,body:JSON.stringify({purpose:'calendar',choice,version:policies.calendar.version,policy_hash:policyHash('calendar')})});
    assert.equal((await choose('deny')).status,409);assert.equal((await choose('revoke')).status,200);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM personal_shifts WHERE user_id=?').get(user).n,0);
    const proof=db.prepare('SELECT * FROM privacy_events WHERE user_id=? ORDER BY id DESC LIMIT 1').get(user);
    assert.equal(proof.policy_hash,policyHash('calendar'));assert.equal(JSON.parse(proof.policy_text).notice_hash,legalNoticeHash);
    const exported=await (await fetch(base+'/api/privacy/export',{headers})).json();assert.equal(exported.notices[0].hash,legalNoticeHash);
    const boat=db.prepare("INSERT INTO boats(nome,portata_passeggeri) VALUES('Test Revoca',20)").run().lastInsertRowid;
    db.prepare('INSERT INTO boat_chat_messages(boat_id,user_id,body) VALUES(?,?,?)').run(boat,user,'Testo di prova da rimuovere');
    db.prepare("UPDATE users SET professional_role='sailor' WHERE id=?").run(user);
    const revoke=await fetch(base+'/api/privacy',{method:'POST',headers,body:JSON.stringify({purpose:'discussion',choice:'revoke',version:policies.discussion.version,policy_hash:policyHash('discussion')})});
    assert.equal(revoke.status,200);assert.equal(db.prepare('SELECT body FROM boat_chat_messages WHERE user_id=?').get(user).body,'');
    for (const [body,statusCode] of [['{"bad":',400],[JSON.stringify({value:'x'.repeat(34000)}),413]]) {
      const response=await fetch(base+'/api/auth/login',{method:'POST',headers,body});
      assert.equal(response.status,statusCode);assert.match(response.headers.get('content-type'),/application\/json/);
      const text=await response.text();assert.ok(!text.includes('SyntaxError'));assert.ok(!text.includes(' at '));
    }
    assert.equal((await fetch(base+'/.env')).status,401);
    assert.equal((await fetch(base+'/js/report-watermark.js')).status,401);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
