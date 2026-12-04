// Real AES-GCM/SQLite snapshot and restoration through the production store,
// with a completely mocked GitHub transport and synthetic accounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

test('Cambio: authenticated encrypted backup, clean restore, competing writer and revocation',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T10:00:00Z')});
 const dir=await mkdtemp(path.join(os.tmpdir(),'swap-encrypted-restore-'));
 const sourcePath=path.join(dir,'source.db'),restorePath=path.join(dir,'restored.db'),stalePath=path.join(dir,'stale.db'),cleanPath=path.join(dir,'after-revocation.db');
 Object.assign(process.env,{DB_PATH:sourcePath,NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:''});
 const {default:db}=await import('../src/config/database.js');
 const service=await import('../src/services/shift-swaps.service.js');
 const privacy=await import('../src/services/shift-swaps-privacy.service.js');
 const {policies,policyHash}=await import('../src/services/privacy.js');
 const {createGitHubStore,decodeArchive}=await import('../src/services/github-store.js');
 const {swapSchemaObjects}=await import('../src/config/shift-swaps-schema.js');
 const key=randomBytes(32).toString('base64'),repo='synthetic/cambio-restore';
 Object.assign(process.env,{DATA_ENCRYPTION_KEY:key,GITHUB_TOKEN:'synthetic-no-network',GITHUB_DATA_REPO:repo});
 const branch='intranet-encrypted-data',root='/repos/'+repo;
 let remoteSha=null,head='initial-head',seq=0,detached=0,puts=0;
 const blobs=new Map(),commits=new Map([[head,{tree:{sha:'initial-tree'},parents:[]}]]);
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  const u=new URL(String(url));assert.equal(u.origin,'https://api.github.com');assert.ok(u.pathname.startsWith(root+'/'),'network must remain synthetic');
  const endpoint=u.pathname.slice(root.length),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;
  if(endpoint==='/git/ref/heads/'+branch&&method==='GET')return json({object:{sha:head}});
  if(endpoint==='/contents/state/database.enc'&&method==='GET'){
   assert.equal(u.searchParams.get('ref'),branch);
   return remoteSha?json({sha:remoteSha,size:blobs.get(remoteSha).length}):json({message:'Not found'},404);
  }
  if(endpoint.startsWith('/git/blobs/')&&method==='GET'){
   const blob=blobs.get(endpoint.split('/').at(-1));assert.ok(blob);return json({content:blob.toString('base64')});
  }
  if(endpoint==='/contents/state/database.enc'&&method==='PUT'){
   assert.equal(body.branch,branch);assert.equal(body.sha||null,remoteSha);
   const archive=Buffer.from(body.content,'base64');
   remoteSha=createHash('sha1').update(archive).digest('hex');blobs.set(remoteSha,archive);
   const next='commit-'+(++seq);commits.set(next,{tree:{sha:'tree-'+seq},parents:[head]});head=next;puts++;
   return json({content:{sha:remoteSha}},201);
  }
  if(endpoint.startsWith('/git/commits/')&&method==='GET'){const c=commits.get(endpoint.split('/').at(-1));assert.ok(c);return json(c);}
  if(endpoint==='/git/commits'&&method==='POST'){
   assert.deepEqual(body.parents,[]);assert.equal(body.tree,commits.get(head).tree.sha);
   const sha='root-'+(++seq);commits.set(sha,{tree:{sha:body.tree},parents:[]});return json({sha},201);
  }
  if(endpoint==='/git/refs/heads/'+branch&&method==='PATCH'){
   assert.equal(body.force,true);assert.ok(commits.has(body.sha));head=body.sha;detached++;return json({object:{sha:head}});
  }
  throw Error('Unexpected mocked endpoint '+method+' '+endpoint);
 });
 const inspect=file=>{
  const check=new Database(file,{readonly:true,fileMustExist:true});
  try{
   assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
   assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(),[]);
   const objects=new Set(check.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','index')").all().map(r=>r.name));
   assert.ok(swapSchemaObjects.every(x=>objects.has(x)));
   const id=check.prepare("SELECT id FROM users WHERE matricola='SWRESTORE'").get().id;
   return {
    id,theme:check.prepare('SELECT theme FROM shift_swap_appearance WHERE user_id=?').get(id)?.theme,
    draft:check.prepare('SELECT revision,payload_json FROM shift_swap_drafts WHERE user_id=?').get(id),
    shares:check.prepare('SELECT count(*) n FROM shift_swap_roster WHERE user_id=?').get(id).n,
    recovery:check.prepare('SELECT count(*) n FROM shift_swap_recovery WHERE user_id=?').get(id).n,
    receipts:check.prepare('SELECT count(*) n FROM shift_swap_roster_receipts WHERE user_id=?').get(id).n,
    calendar:check.prepare('SELECT count(*) n FROM personal_shifts WHERE user_id=?').get(id).n,
    cleanup:check.prepare("SELECT count(*) n FROM privacy_erasure_jobs WHERE user_id=? AND state='provider_cleanup_required'").get(id).n
   };
  }finally{check.close();}
 };
 const persist=async(store,connection,file)=>{const persisted={current:0};await store.persistDatabase(connection,()=>1,persisted,v=>{persisted.current=v;},file);assert.equal(persisted.current,1);};
 try{
  const id=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES('SWRESTORE','Synthetic','Restore','restore@example.invalid','not-a-password',1,CURRENT_TIMESTAMP,'captain','Test')").run().lastInsertRowid;
  db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
  privacy.recordSwapConsent(id,'accept',privacy.swapPolicy.version,privacy.swapPolicyHash);
  privacy.recordRosterConsent(id,'accept',privacy.rosterPolicy.version,privacy.rosterPolicyHash);
  db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,'LAA1','work','06:15','12:45',390,'synthetic-private-note')").run(id,'2026-12-08');
  service.setAccountTheme(id,{theme:'dark'});
  const draft=service.saveDraft(id,{revision:null,payload:{offer:{kind:'work',from:'2026-12-08',code:'LAA1'},wanted:{mode:'same'},calendar:true}}).draft;
  const operation=randomUUID(),date='2026-12-08';
  service.registerRecovery(id,{id:operation,kind:'share'});
  const preview=service.previewRosterRange(id,{from:date,to:date}),payload={from:date,to:date,dates:[date],token:preview.token,operation_id:operation};
  assert.deepEqual(service.recordRosterOperation(id,'share',payload,null,()=>service.shareRosterRange(id,payload)),{shared:1,already:0});
  const writer=createGitHubStore();
  assert.equal(await writer.restore(path.join(dir,'nonexistent-remote.db')),false);
  await persist(writer,db,sourcePath);assert.equal(puts,1);
  const archive=await writer.getEncryptedArchive();assert.equal(archive.subarray(0,8).toString(),'BISENC01');
  assert.equal(archive.includes(Buffer.from('SQLite format 3')),false);assert.equal(archive.includes(Buffer.from('synthetic-private-note')),false);
  const corrupted=Buffer.from(archive);corrupted[corrupted.length-1]^=1;assert.throws(()=>decodeArchive(corrupted));
  const archivePath=path.join(dir,'synthetic.enc');await writeFile(archivePath,archive,{mode:0o600});
  const cli=execFileSync(process.execPath,['scripts/verify-backup.mjs',archivePath,'--require-cambi'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,GITHUB_TOKEN:'',GITHUB_DATA_REPO:''},encoding:'utf8',timeout:30000});
  assert.match(cli,/integrità SQLite e chiavi esterne OK, schema Cambi completo/);
  const reader=createGitHubStore();assert.equal(await reader.restore(restorePath),true);
  assert.deepEqual(await readFile(restorePath),decodeArchive(archive));
  const restored=inspect(restorePath);
  assert.equal(restored.theme,'dark');assert.equal(restored.draft.revision,draft.revision);assert.equal(restored.shares,1);assert.equal(restored.recovery,1);assert.equal(restored.receipts,1);assert.equal(restored.calendar,1);
  assert.doesNotMatch(restored.draft.payload_json,/synthetic-private-note/);
  const child=`
   import assert from 'node:assert/strict';
   const fixed=Date.parse('2026-12-04T10:00:00Z'),NativeDate=Date;globalThis.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};
   const {default:db}=await import('./src/config/database.js');
   const s=await import('./src/services/shift-swaps.service.js');
   const id=db.prepare("SELECT id FROM users WHERE matricola='SWRESTORE'").get().id;
   assert.equal(s.getDraft(id).draft.revision,process.env.SWRESTORE_DRAFT);
   assert.equal(s.accountTheme(id),'dark');
   assert.deepEqual(s.accountRecovery(id).items,[{id:process.env.SWRESTORE_OPERATION,recorded:true,type:'roster',kind:'share',status:'recorded'}]);
   assert.deepEqual(s.recordRosterOperation(id,'share',JSON.parse(process.env.SWRESTORE_PAYLOAD),null,()=>{throw Error('replay must not write');}),{shared:1,already:0});
   db.close();
  `;
  execFileSync(process.execPath,['--input-type=module','-e',child],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,DB_PATH:restorePath,GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',SWRESTORE_DRAFT:draft.revision,SWRESTORE_OPERATION:operation,SWRESTORE_PAYLOAD:JSON.stringify(payload)},timeout:30000});
  const stale=createGitHubStore();assert.equal(await stale.restore(stalePath),true);
  // Revocation and cleanup are persisted to the synthetic remote through the real store.
  privacy.recordRosterConsent(id,'revoke',privacy.rosterPolicy.version,privacy.rosterPolicyHash);
  privacy.recordSwapConsent(id,'revoke',privacy.swapPolicy.version,privacy.swapPolicyHash);
  await persist(writer,db,sourcePath);assert.equal(detached,1);assert.equal(puts,3);
  assert.equal(await createGitHubStore().restore(cleanPath),true);
  const clean=inspect(cleanPath);assert.equal(clean.theme,'dark');assert.equal(clean.draft,undefined);assert.equal(clean.shares,0);assert.equal(clean.recovery,0);assert.equal(clean.receipts,0);assert.equal(clean.calendar,1);assert.ok(clean.cleanup>=1);
  // An older live instance cannot overwrite the newer archive.
  const staleDb=new Database(stalePath);
  try{const before=puts;await assert.rejects(persist(stale,staleDb,stalePath),e=>e.status===409);assert.equal(puts,before);}finally{staleDb.close();}
 }finally{db.close();await rm(dir,{recursive:true,force:true});}
});
