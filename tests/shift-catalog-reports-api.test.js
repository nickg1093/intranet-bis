// Real HTTP authorization and persistence on a disposable SQLite database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';

test('Catalog contributions: role checks, moderation, CSV and encrypted restore',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'catalog-api-'));
 Object.assign(process.env,{DB_PATH:path.join(dir,'source.db'),NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:''});
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const {policies,policyHash}=await import('../src/services/privacy.js');
 const {swapPolicy,swapPolicyHash,recordSwapConsent}=await import('../src/services/shift-swaps-privacy.service.js');
 const {encodeArchive,decodeArchive}=await import('../src/services/github-store.js');
 const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,?)");
 const ids={};for(const [who,role] of [['MEM','member'],['ADMIN','admin'],['PEER','member']]){
  ids[who]=insert.run('CR'+who,'Test',who,who+'@example.invalid',bcrypt.hashSync('Password!8',4),'captain',role).lastInsertRowid;
  recordSwapConsent(ids[who],'accept',swapPolicy.version,swapPolicyHash);
  for(const purpose of role==='admin'?['calendar','administrative']:['calendar'])db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(ids[who],purpose,'accept',policies[purpose].version,policyHash(purpose),JSON.stringify(policies[purpose]));
 }
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port,cookies={};
 const call=(who,p,method='GET',body)=>fetch(url+p,{method,headers:{'Content-Type':'application/json',Cookie:cookies[who]||''},body:body===undefined?undefined:JSON.stringify(body)});
 const submit='/api/shifts/catalog/reports',admin='/api/admin/catalog/reports',csv='/api/admin/catalog/approved.csv';
 const turn={linea:'Arancio',codice:'ZZTEST99',inizio:'06:00',fine:'12:30',ore_retribuite:'06:30',valido_dal:'2026-12-05',valido_al:'2027-04-30',note:'NOTA-PRIVATA',extras:{meal:1}};
 const catalog=async who=>(await (await call(who,'/api/shifts/catalog')).json()).items;
 try{
  for(const who of Object.keys(ids)){const login=await call(who,'/api/auth/login','POST',{matricola:'CR'+who,password:'Password!8'});assert.equal(login.status,200);cookies[who]=login.headers.get('set-cookie').split(';')[0];}
  assert.equal((await call('',submit,'POST',turn)).status,401);
  assert.equal((await call('MEM',admin)).status,403);
  assert.equal((await call('MEM',csv)).status,403);
  const responses=await Promise.all([call('MEM',submit,'POST',turn),call('MEM',submit,'POST',turn)]);assert.deepEqual(responses.map(r=>r.status),[200,200]);
  const [first,second]=await Promise.all(responses.map(r=>r.json()));assert.equal(first.id,second.id);
  assert.equal((await catalog('PEER')).some(t=>t.codice===turn.codice),false);
  assert.equal((await call('MEM',admin+'/'+first.id,'POST',{action:'approve',turn})).status,403);
  const listing=await (await call('ADMIN',admin)).json();assert.equal(listing.length,1);assert.doesNotMatch(JSON.stringify(listing),/NOTA-PRIVATA|MEM@example|extras/);
  assert.equal((await call('ADMIN',admin+'/'+first.id,'POST',{action:'approve',turn:{...turn,codice:'LAA1'}})).status,409);
  assert.equal((await call('ADMIN',admin+'/'+first.id,'POST',{action:'approve',turn:{...turn,valido_al:'2026-01-01'}})).status,400);
  const decisions=await Promise.all([call('ADMIN',admin+'/'+first.id,'POST',{action:'approve',turn:{...turn,valido_al:''}}),call('ADMIN',admin+'/'+first.id,'POST',{action:'approve',turn:{...turn,valido_al:''}})]);assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
  assert.equal((await catalog('PEER')).filter(t=>t.codice===turn.codice).length,1);
  const swapCatalog=await (await call('PEER','/api/shift-swaps/catalog')).json();assert.ok(swapCatalog.some(t=>t.code===turn.codice&&t.start==='06:00'));
  const published=await call('ADMIN',csv);assert.equal(published.status,200);const body=await published.text();assert.match(body,/Arancio;ZZTEST99;06:00;12:30;06:30/);assert.doesNotMatch(body,/NOTA-PRIVATA|MEM@example/);
  assert.equal(db.prepare('SELECT user_id FROM shift_catalog_reports WHERE id=?').get(first.id).user_id,null);
  const pending=await (await call('MEM',submit,'POST',{...turn,codice:'ZZTEST98'})).json();
  const rejected=await (await call('MEM',submit,'POST',{...turn,codice:'ZZTEST97'})).json();
  assert.equal((await call('ADMIN',admin+'/'+rejected.id,'POST',{action:'reject'})).status,200);
  assert.equal((await catalog('PEER')).some(t=>t.codice==='ZZTEST97'),false);
  const own=await (await call('MEM','/api/privacy/export')).json();assert.ok(own.catalog_reports.some(x=>x.id===pending.id));assert.ok(!own.catalog_reports.some(x=>x.id===first.id));
  const snapshot=path.join(dir,'snapshot.db'),restored=path.join(dir,'restored.db');await db.backup(snapshot);
  process.env.DATA_ENCRYPTION_KEY=randomBytes(32).toString('base64');
  const bytes=await readFile(snapshot),archive=encodeArchive(bytes);assert.equal(archive.includes(Buffer.from('SQLite format 3')),false);await writeFile(restored,decodeArchive(archive));
  const child=`import assert from 'node:assert/strict'; const {default:db}=await import('./src/config/database.js'); await import('./src/services/shift-catalog-reports.service.js');const {shiftTemplate}=await import('./src/services/shift-catalog.service.js');assert.equal(shiftTemplate('ZZTEST99','2026-12-06').inizio,'06:00');assert.equal(shiftTemplate('ZZTEST98','2026-12-06'),null);assert.equal(shiftTemplate('ZZTEST97','2026-12-06'),null);assert.equal(db.pragma('integrity_check')[0].integrity_check,'ok');db.close();`;
  execFileSync(process.execPath,['--input-type=module','-e',child],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,DB_PATH:restored,GITHUB_TOKEN:'',GITHUB_DATA_REPO:''},timeout:30000});
  assert.equal((await call('MEM','/api/privacy','POST',{purpose:'calendar',choice:'revoke',version:policies.calendar.version,policy_hash:policyHash('calendar')})).status,200);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_catalog_reports WHERE user_id=?').get(ids.MEM).n,0);
  assert.equal((await catalog('PEER')).some(t=>t.codice===turn.codice),true);
 }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
